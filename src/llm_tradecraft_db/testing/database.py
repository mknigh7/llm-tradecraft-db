"""Which database the test stack uses, and the check that it is that one.

The address is derived in one place, here, from the application's own
settings: the same server and account as the configured database, with the
database name replaced. `deploy/e2e/stack.sh` passes it on by environment.

Run with:
    python -m llm_tradecraft_db.testing.database url              for this host
    python -m llm_tradecraft_db.testing.database url --container  for the API container
    python -m llm_tradecraft_db.testing.database create           make it if absent
    python -m llm_tradecraft_db.testing.database role             make the API
                                                                  container's role
    python -m llm_tradecraft_db.testing.database name             ask the configured
                                                                  database its name

`url` prints an address with its password, for a script to capture into a
variable. Nothing else prints one.
"""

import argparse
import re
import sys
from collections.abc import Callable

from sqlalchemy import Connection, create_engine, make_url, text
from sqlalchemy.engine import URL
from sqlalchemy.orm import Session

from llm_tradecraft_db.config import get_settings
from llm_tradecraft_db.db.roles import grant_app_role

E2E_DATABASE = "llm_tradecraft_e2e"
E2E_SUFFIX = "_e2e"
# The database service of compose.yaml, as a container on its network sees it.
CONTAINER_HOST = "db"
CONTAINER_PORT = 5432
# The role the test stack's API connects as: made like the application's
# (db/roles.py), but another one. Roles and their passwords belong to the
# server, which the test database shares with the development one, so the
# stack must not make or change the role the development services use. It
# is given the test database alone. Its password is no secret: the server
# listens on the loopback address and the role can read no other database.
E2E_APP_ROLE = "llm_tradecraft_e2e_app"
E2E_APP_PASSWORD = "llm_tradecraft_e2e_app"


class WrongDatabase(RuntimeError):
    """The database is not one the test stack may write to."""


def is_e2e(name: str | None) -> bool:
    return bool(name) and name.endswith(E2E_SUFFIX)


def e2e_url(*, container: bool = False) -> URL:
    """The test database's address, from the application's settings. The
    container's is the API's, which connects as a role of rows only, as
    the API of compose.yaml does."""
    url = make_url(get_settings().database_url).set(database=E2E_DATABASE)
    if container:
        url = url.set(
            host=CONTAINER_HOST,
            port=CONTAINER_PORT,
            username=E2E_APP_ROLE,
            password=E2E_APP_PASSWORD,
        )
    return url


def require_allowed(
    url: URL | str, connection: Connection, allowed: Callable[[str | None], bool] = is_e2e
) -> str:
    """Raise unless both the address and the connection itself name a
    database that may be written to. Returns the name."""
    named = make_url(url).database
    if not allowed(named):
        raise WrongDatabase(
            f"refused: the address names the database {named!r}, "
            f"and only one whose name ends in {E2E_SUFFIX!r} is written to"
        )
    actual = connection.scalar(text("SELECT current_database()"))
    if not allowed(actual) or actual != named:
        raise WrongDatabase(
            f"refused: the connection is to the database {actual!r}, not to {named!r}"
        )
    return actual


def create_if_absent() -> bool:
    """Create the test database beside the configured one. True if it was made."""
    if not re.fullmatch(r"[a-z_][a-z0-9_]*", E2E_DATABASE) or not is_e2e(E2E_DATABASE):
        raise WrongDatabase("refused: not a name of a test database")
    # Administrative statements run on the maintenance database.
    admin = create_engine(e2e_url().set(database="postgres"), isolation_level="AUTOCOMMIT")
    try:
        with admin.connect() as connection:
            exists = connection.scalar(
                text("SELECT 1 FROM pg_database WHERE datname = :name"), {"name": E2E_DATABASE}
            )
            if not exists:
                connection.execute(text(f"CREATE DATABASE {E2E_DATABASE}"))
            return not exists
    finally:
        admin.dispose()


def grant_e2e_role() -> None:
    """Make the test stack's role and give it the test database."""
    engine = create_engine(e2e_url())
    try:
        with Session(engine) as session:
            require_allowed(engine.url, session.connection())
            grant_app_role(session, E2E_APP_ROLE, E2E_APP_PASSWORD)
            session.commit()
    finally:
        engine.dispose()


def configured_name() -> str:
    """The name the configured database gives itself: what the application
    in this process would read and write."""
    engine = create_engine(get_settings().database_url)
    try:
        with engine.connect() as connection:
            return connection.scalar(text("SELECT current_database()"))
    finally:
        engine.dispose()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="The test stack's database.")
    commands = parser.add_subparsers(dest="command", required=True)
    url = commands.add_parser("url", help="print the address, password included")
    url.add_argument("--container", action="store_true", help="as the API container reaches it")
    commands.add_parser("create", help="create the database if it is absent")
    commands.add_parser("role", help="make the role the API container connects as")
    commands.add_parser("name", help="print the configured database's own name")
    arguments = parser.parse_args(argv)
    if arguments.command == "url":
        print(e2e_url(container=arguments.container).render_as_string(hide_password=False))
    elif arguments.command == "create":
        made = create_if_absent()
        print(f"{E2E_DATABASE}: {'created' if made else 'already there'}", file=sys.stderr)
    elif arguments.command == "role":
        grant_e2e_role()
    else:
        print(configured_name())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
