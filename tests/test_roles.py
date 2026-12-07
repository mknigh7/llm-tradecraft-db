"""The role the application connects as: `llm-tradecraft-admin db app-role`."""

import logging
import uuid
from collections.abc import Iterator

import pytest
from sqlalchemy import Engine, create_engine, make_url, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session, sessionmaker

from llm_tradecraft_db.config import get_settings
from llm_tradecraft_db.db.migrations import require_head
from llm_tradecraft_db.db.roles import RoleError, grant_app_role

# Everything a password may have that a statement could trip over.
PASSWORD = "p%s:w'\"\\ d$1 %(x)s;--"


@pytest.fixture
def role(engine: Engine) -> Iterator[str]:
    """A name for a role, which is dropped afterwards if it was made. Roles
    belong to the server, not to the scratch database."""
    name = f"llm_tradecraft_test_app_{uuid.uuid4().hex[:10]}"
    yield name
    with engine.begin() as connection:
        if connection.scalar(text("SELECT 1 FROM pg_roles WHERE rolname = :n"), {"n": name}):
            connection.execute(text(f"DROP OWNED BY {name}"))
            connection.execute(text(f"DROP ROLE {name}"))


def as_role(engine: Engine, role: str, password: str) -> Engine:
    return create_engine(engine.url.set(username=role, password=password))


def refused(connection, statement: str) -> bool:
    try:
        with connection.begin_nested():
            connection.execute(text(statement))
    except DBAPIError:
        return True
    return False


def test_the_role_reads_and_writes_rows_and_nothing_else(
    engine: Engine, committed: sessionmaker[Session], role: str
) -> None:
    with committed() as session:
        assert grant_app_role(session, role, PASSWORD) is True
        session.commit()
    application = as_role(engine, role, PASSWORD)
    try:
        with application.connect() as connection:
            assert connection.scalar(text("SELECT current_user")) == role
            assert (
                connection.scalar(
                    text("SELECT rolsuper FROM pg_roles WHERE rolname = :r"), {"r": role}
                )
                is False
            )
            # Rows, a sequence with them, and the migration it reads at start.
            connection.execute(text("INSERT INTO tag (key, value) VALUES ('role-test', 'x')"))
            assert connection.scalar(text("SELECT count(*) FROM tag WHERE key = 'role-test'")) == 1
            connection.execute(text("UPDATE tag SET value = 'y' WHERE key = 'role-test'"))
            connection.execute(text("DELETE FROM tag WHERE key = 'role-test'"))
            assert connection.scalar(text("SELECT version_num FROM alembic_version"))
            # The search's setting of pgvector, which any role may make.
            connection.execute(text("SET LOCAL hnsw.iterative_scan = strict_order"))

            assert refused(connection, "CREATE TABLE made_by_the_application (id int)")
            assert refused(connection, "DROP TABLE tag")
            assert refused(connection, "TRUNCATE tag")
            assert refused(connection, "ALTER TABLE tag ADD COLUMN more text")
            assert refused(connection, "UPDATE alembic_version SET version_num = 'none'")
            assert refused(connection, "COPY tag TO PROGRAM 'true'")
            assert refused(connection, "COPY tag TO '/tmp/tags'")
            assert refused(connection, "SELECT pg_read_file('/etc/passwd')")
            assert refused(connection, "CREATE ROLE another_one")
            assert refused(connection, "CREATE DATABASE another_one")
            connection.rollback()
    finally:
        application.dispose()


def test_a_table_made_afterwards_is_the_roles_to_use(
    engine: Engine, committed: sessionmaker[Session], role: str
) -> None:
    """A later migration makes a table as the owner; the command is not run again."""
    with committed() as session:
        grant_app_role(session, role, PASSWORD)
        session.commit()
    table = f"later_{uuid.uuid4().hex[:8]}"
    with engine.begin() as connection:
        connection.execute(text(f"CREATE TABLE {table} (id serial PRIMARY KEY, word text)"))
    application = as_role(engine, role, PASSWORD)
    try:
        with application.begin() as connection:
            connection.execute(text(f"INSERT INTO {table} (word) VALUES ('one')"))
            assert connection.scalar(text(f"SELECT count(*) FROM {table}")) == 1
    finally:
        application.dispose()
        with engine.begin() as connection:
            connection.execute(text(f"DROP TABLE {table}"))


def test_running_it_again_changes_the_password_and_takes_back_what_was_added(
    engine: Engine, committed: sessionmaker[Session], role: str
) -> None:
    with committed() as session:
        grant_app_role(session, role, "first")
        session.commit()
    with engine.begin() as connection:
        connection.execute(text(f"ALTER ROLE {role} SUPERUSER CREATEDB"))
        connection.execute(text(f"GRANT ALL ON ALL TABLES IN SCHEMA public TO {role}"))
        connection.execute(text(f"GRANT ALL ON SCHEMA public TO {role}"))
    with committed() as session:
        assert grant_app_role(session, role, PASSWORD) is False
        session.commit()
    with engine.connect() as connection:
        assert connection.execute(
            text("SELECT rolsuper, rolcreatedb, rolcanlogin FROM pg_roles WHERE rolname = :r"),
            {"r": role},
        ).one() == (False, False, True)
        # What it was given by hand since is gone again.
        assert connection.execute(
            text(
                "SELECT has_table_privilege(:r, 'tag', 'TRUNCATE'),"
                " has_table_privilege(:r, 'alembic_version', 'TRUNCATE'),"
                " has_schema_privilege(:r, 'public', 'CREATE'),"
                " has_table_privilege(:r, 'tag', 'INSERT'),"
                " has_table_privilege(:r, 'alembic_version', 'SELECT')"
            ),
            {"r": role},
        ).one() == (False, False, False, True, True)
    old = as_role(engine, role, "first")
    try:
        with pytest.raises(DBAPIError), old.connect():
            pass
    finally:
        old.dispose()
    new = as_role(engine, role, PASSWORD)
    try:
        with new.connect() as connection:
            assert connection.scalar(text("SELECT 1")) == 1
    finally:
        new.dispose()


@pytest.mark.parametrize("name", ["", "Robert'); DROP TABLE tag;--", "with space", "x" * 64])
def test_a_name_that_is_not_a_roles_is_refused(session: Session, name: str) -> None:
    with pytest.raises(RoleError):
        grant_app_role(session, name, PASSWORD)


def test_the_owner_is_not_made_the_applications_role(session: Session) -> None:
    owner = session.scalar(text("SELECT current_user"))
    with pytest.raises(RoleError, match="owns the tables"):
        grant_app_role(session, owner, PASSWORD)
    assert session.scalar(
        text("SELECT rolsuper FROM pg_roles WHERE rolname = :r"), {"r": owner}
    ) == session.scalar(text("SELECT rolsuper FROM pg_roles WHERE rolname = current_user"))


def test_a_role_with_no_password_is_refused(session: Session, role: str) -> None:
    with pytest.raises(RoleError, match="password"):
        grant_app_role(session, role, "")


def test_the_command_makes_the_role_and_says_so(run_cli, session: Session, role: str) -> None:
    code, out, err = run_cli("db", "app-role", "--role", role)
    assert code == 0, err
    database = make_url(session.get_bind().engine.url).database
    assert out == (
        f"Made the role {role}: it reads and writes the rows of {database} and nothing else.\n"
    )
    assert get_settings().app_database_password not in out
    code, out, _ = run_cli("db", "app-role", "--role", role)
    assert code == 0 and out.startswith("Put right the role")
    owner = session.scalar(text("SELECT current_user"))
    code, _, err = run_cli("db", "app-role", "--role", owner)
    assert code == 1 and "owns the tables" in err


def test_an_account_that_may_not_make_roles_is_told_so_without_the_password(
    engine: Engine, committed: sessionmaker[Session], role: str
) -> None:
    with committed() as session:
        grant_app_role(session, role, PASSWORD)
        session.commit()
    application = as_role(engine, role, PASSWORD)
    try:
        with Session(application) as session:
            with pytest.raises(RoleError, match="permission denied") as refusal:
                grant_app_role(session, role + "_2", "a-secret-password")
            assert "a-secret-password" not in str(refusal.value)
            assert refusal.value.__cause__ is None
    finally:
        application.dispose()


def test_the_password_is_not_sent_in_the_clear(
    engine: Engine, committed: sessionmaker[Session], role: str
) -> None:
    with committed() as session:
        grant_app_role(session, role, "a-secret-password")
        session.commit()
    with engine.connect() as connection:
        stored = connection.scalar(
            text("SELECT rolpassword FROM pg_authid WHERE rolname = :r"), {"r": role}
        )
    assert stored.startswith("SCRAM-SHA-256$") and "a-secret-password" not in stored


def test_the_application_says_when_it_is_connected_as_a_superuser(
    engine: Engine, committed: sessionmaker[Session], role: str, caplog: pytest.LogCaptureFixture
) -> None:
    with committed() as session:
        grant_app_role(session, role, PASSWORD)
        session.commit()
    with caplog.at_level(logging.WARNING):
        require_head(engine)
    assert "as a superuser" in caplog.text
    caplog.clear()
    application = as_role(engine, role, PASSWORD)
    try:
        with caplog.at_level(logging.WARNING):
            # And as its own role it starts, and says nothing.
            require_head(application)
    finally:
        application.dispose()
    assert caplog.text == ""
