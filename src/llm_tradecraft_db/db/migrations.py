"""Compare the database's schema version with the newest migration."""

import logging
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import Engine, text

# The migrations live beside `src` in the source tree, which is how the
# project is installed (editable, by `uv sync`).
PROJECT_ROOT = Path(__file__).resolve().parents[3]


logger = logging.getLogger(__name__)


class SchemaVersionError(RuntimeError):
    pass


def _config() -> Config:
    config = Config(PROJECT_ROOT / "alembic.ini")
    config.set_main_option("script_location", str(PROJECT_ROOT / "migrations"))
    return config


def head_revision() -> str:
    head = ScriptDirectory.from_config(_config()).get_current_head()
    if head is None:
        raise SchemaVersionError("no migrations found")
    return head


def current_revision(engine: Engine) -> str | None:
    with engine.connect() as connection:
        return MigrationContext.configure(connection).get_current_revision()


def upgrade(engine: Engine) -> tuple[str | None, str]:
    """Bring the database to the newest migration, as `alembic upgrade head`
    does. Returns the migration it was at and the one it is at now. Run as
    the account that owns the tables, with the application stopped."""
    before = current_revision(engine)
    config = _config()
    # The address the engine has, not one read again from the settings.
    # Alembic's configuration reads a % as the start of a variable.
    address = engine.url.render_as_string(hide_password=False)
    config.set_main_option("sqlalchemy.url", address.replace("%", "%%"))
    command.upgrade(config, "head")
    return before, head_revision()


def require_head(engine: Engine) -> None:
    """Raise unless the database is at the newest migration."""
    current, head = current_revision(engine), head_revision()
    if current != head:
        raise SchemaVersionError(
            f"the database is at migration {current or 'none'} but the code needs {head}; "
            "run `llm-tradecraft-admin db migrate`"
        )
    warn_if_superuser(engine)


def warn_if_superuser(engine: Engine) -> None:
    """Say so when the application is connected as a superuser. That is how
    the source tree runs it in development, with the owner's address; a
    deployment's services connect as the application's role (db/roles.py)."""
    with engine.connect() as connection:
        superuser = connection.scalar(
            text("SELECT rolsuper FROM pg_roles WHERE rolname = current_user")
        )
    if superuser:
        logger.warning(
            "connected to the database as a superuser; a deployment connects as the "
            "application's role (`llm-tradecraft-admin db app-role`)"
        )
