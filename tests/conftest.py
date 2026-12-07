"""Test harness. Runs against a real Postgres (see compose.yaml).

A scratch database with a unique name is created, migrated with Alembic, and
dropped afterwards, so concurrent runs do not collide. That holds for the
processes of one run too (`pytest -n 6 --dist loadfile`, pytest-xdist): each
is a session of its own, with its own database.
Each test runs inside a transaction that is rolled back. The API tests are
the exception: the API commits on its own connections, so they use the
`committed` fixture and the rows they leave are deleted afterwards.
"""

import os
import uuid
from collections.abc import Iterator
from contextlib import contextmanager

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, make_url, text
from sqlalchemy.orm import Session, sessionmaker

from llm_tradecraft_db import cli, keys
from llm_tradecraft_db.api.app import create_app
from llm_tradecraft_db.config import Settings, get_settings
from llm_tradecraft_db.db.enums import ApiKeyRole
from llm_tradecraft_db.db.models import ApiKey
from llm_tradecraft_db.db.roles import grant_app_role

# The published report most API tests read, what the feed tests share, and
# the stand-in for the model.
pytest_plugins = ["published", "feeds", "model_stub", "name_decisions"]


def alembic_config(url: str) -> Config:
    config = Config("alembic.ini")
    config.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    return config


@contextmanager
def scratch_database() -> Iterator[str]:
    """Create an empty database, yield its URL, and drop it afterwards."""
    base = make_url(os.environ.get("TEST_DATABASE_URL") or get_settings().database_url)
    name = f"llm_tradecraft_test_{uuid.uuid4().hex[:12]}"
    # Administrative statements run on the maintenance database.
    admin = create_engine(base.set(database="postgres"), isolation_level="AUTOCOMMIT")
    try:
        with admin.connect() as connection:
            connection.execute(text(f"CREATE DATABASE {name}"))
        try:
            yield base.set(database=name).render_as_string(hide_password=False)
        finally:
            with admin.connect() as connection:
                connection.execute(text(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)"))
    finally:
        admin.dispose()


@pytest.fixture(scope="session")
def database_url() -> Iterator[str]:
    with scratch_database() as url:
        yield url


@pytest.fixture(scope="session")
def engine(database_url: str) -> Iterator[Engine]:
    config = alembic_config(database_url)
    # Round trip, so every downgrade is exercised too.
    command.upgrade(config, "head")
    command.downgrade(config, "base")
    command.upgrade(config, "head")
    if not os.environ.get("TEST_AS_APP_ROLE"):
        engine = create_engine(database_url)
        yield engine
        engine.dispose()
        return
    # With TEST_AS_APP_ROLE=1 the tests' engine connects as a role made the
    # way the application's is (db/roles.py), so a statement of the
    # application that the role may not make fails here. Tests that do the
    # owner's work through this engine fail too; the run is for reading
    # what was refused, not for a pass.
    role = f"llm_tradecraft_test_app_{uuid.uuid4().hex[:10]}"
    owner = create_engine(database_url)
    with Session(owner) as session:
        grant_app_role(session, role, "test")
        session.commit()
    engine = create_engine(make_url(database_url).set(username=role, password="test"))
    yield engine
    engine.dispose()
    with owner.begin() as connection:
        connection.execute(text(f"DROP OWNED BY {role}"))
    # The scratch database goes after this; the role itself with it.
    with owner.begin() as connection:
        connection.execute(text(f"DROP ROLE {role}"))
    owner.dispose()


@pytest.fixture
def session(engine: Engine) -> Iterator[Session]:
    with engine.connect() as connection:
        transaction = connection.begin()
        with Session(connection, join_transaction_mode="create_savepoint") as session:
            yield session
        transaction.rollback()


@pytest.fixture
def run_cli(session: Session, capsys: pytest.CaptureFixture[str]):
    # Commits inside the command release savepoints of the test transaction.
    factory = sessionmaker(bind=session.connection(), join_transaction_mode="create_savepoint")

    def run(*argv: str) -> tuple[int, str, str]:
        code = cli.main(argv, session_factory=factory)
        captured = capsys.readouterr()
        return code, captured.out, captured.err

    return run


@pytest.fixture
def committed(engine: Engine) -> Iterator[sessionmaker[Session]]:
    """A session factory whose commits are real, as the API's are.

    Each session is its own connection, so a test reads back what the API
    committed and nothing else. Only tables no other test relies on being
    empty-on-rollback are cleared: the ones the API and job tests write.
    """
    yield sessionmaker(engine, expire_on_commit=False)
    with engine.begin() as connection:
        connection.execute(text("DELETE FROM feed_item"))
        connection.execute(text("DELETE FROM feed"))
        connection.execute(text("DELETE FROM triage_scope WHERE created_by <> 'migration'"))
        connection.execute(text("DELETE FROM report"))
        connection.execute(text("DELETE FROM rejected_name"))
        connection.execute(text("DELETE FROM names_policy"))
        connection.execute(text("DELETE FROM blob"))
        connection.execute(text("DELETE FROM job"))
        connection.execute(text("DELETE FROM api_key"))
        connection.execute(text("DELETE FROM audit_log"))


@pytest.fixture
def make_client(engine: Engine, committed: sessionmaker[Session]) -> Iterator:
    """Build an API over the scratch database, with settings overrides."""
    clients: list[TestClient] = []

    def make(**overrides: object) -> TestClient:
        # The client raises any exception that leaves the application; none should.
        client = TestClient(create_app(Settings(**overrides), engine=engine))
        client.__enter__()  # runs startup
        clients.append(client)
        return client

    yield make
    for client in clients:
        client.__exit__(None, None, None)


@pytest.fixture
def client(make_client) -> TestClient:
    return make_client()


@pytest.fixture
def make_key(committed: sessionmaker[Session]):
    """Create and commit an API key; returns its row and the key."""

    def make(role: ApiKeyRole = ApiKeyRole.OPERATOR, **columns: object) -> tuple[ApiKey, str]:
        with committed() as session:
            row, key = keys.create_key(
                session,
                name=columns.pop("name", f"test {role}"),
                role=role,
                expires_at=columns.pop("expires_at", None),
                actor="test",
            )
            for column, value in columns.items():
                setattr(row, column, value)
            session.commit()
            return row, key

    return make


def bearer(key: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {key}"}
