"""The database role the application runs as (design 10.1).

The account that owns the tables is a superuser in the Compose database:
it makes the database, runs the migrations, and takes and restores the
dumps. The API, the worker and the scheduler do none of that, and the
worker parses documents from the internet. They connect as a second role
that can read and write the rows and nothing else: no table is made or
dropped by it, no file of the server is read, no program is run.

`llm-tradecraft-admin db app-role` makes the role, or puts it right, as
the owner. It is run once after the first migration and again after a
restore; tables made by later migrations are the role's to use without
it, through the owner's default privileges.
"""

import re

from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

APP_ROLE = "llm_tradecraft_app"

_ROLE_NAME = re.compile(r"[a-z_][a-z0-9_]{0,62}")
_ROWS = "SELECT, INSERT, UPDATE, DELETE"


class RoleError(ValueError):
    """The role cannot be made as asked."""


def grant_app_role(session: Session, role: str, password: str) -> bool:
    """Make the application's role, or put an existing one right: its
    password, what it is not, and what it may do in this database. True if
    the role was made. The caller commits."""
    if not _ROLE_NAME.fullmatch(role):
        raise RoleError("the role's name must be lower-case letters, digits and underscores")
    if not password:
        raise RoleError("the role needs a password (APP_DATABASE_PASSWORD)")
    if "\x00" in password:
        raise RoleError("the password has a character a password cannot have")
    owner, database = session.execute(text("SELECT current_user, current_database()")).one()
    if role == owner:
        raise RoleError(
            f"{role} is the account this command runs as, which owns the tables; "
            "the application's role is another one"
        )
    exists = session.scalar(text("SELECT 1 FROM pg_roles WHERE rolname = :role"), {"role": role})
    # The password leaves this process hashed, as the server would store
    # it: a statement that fails is quoted in the error and in the server's
    # log, and neither may hold the password.
    connection = session.connection().connection.driver_connection
    hashed = connection.pgconn.encrypt_password(password.encode(), role.encode()).decode()
    verb = "ALTER" if exists else "CREATE"
    try:
        # The server quotes the name and the hash itself.
        statement = session.scalar(
            text(
                "SELECT format('%s ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE"
                " NOREPLICATION NOBYPASSRLS PASSWORD %L',"
                " CAST(:verb AS text), CAST(:role AS text), CAST(:hashed AS text))"
            ),
            {"verb": verb, "role": role, "hashed": hashed},
        )
        session.execute(text(statement.replace(":", r"\:")))
    except DBAPIError as error:
        diagnosis = getattr(getattr(error.orig, "diag", None), "message_primary", None)
        raise RoleError(
            f"the database refused to {'change' if exists else 'make'} the role"
            f" ({diagnosis or 'no reason given'}); run the command as the account"
            " that owns the tables"
        ) from None

    def run(statement: str) -> None:
        session.execute(text(statement.format(role=role, database=database)))

    # Whatever it was given here before goes first, so that the role has
    # what follows and no more.
    run("REVOKE ALL ON ALL TABLES IN SCHEMA public FROM {role}")
    run("REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM {role}")
    run("REVOKE ALL ON SCHEMA public FROM {role}")
    run('GRANT CONNECT ON DATABASE "{database}" TO {role}')
    run("GRANT USAGE ON SCHEMA public TO {role}")
    run(f"GRANT {_ROWS} ON ALL TABLES IN SCHEMA public TO {{role}}")
    run("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO {role}")
    # Tables and sequences that later migrations make, as this account.
    run(f"ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT {_ROWS} ON TABLES TO {{role}}")
    run("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO {role}")
    # Which migration the database is at is the owner's to say. The
    # application reads it before it starts.
    if session.scalar(text("SELECT to_regclass('public.alembic_version')")) is not None:
        run("REVOKE ALL ON alembic_version FROM {role}")
        run("GRANT SELECT ON alembic_version TO {role}")
    return not exists
