from alembic import context
from sqlalchemy import create_engine

from llm_tradecraft_db.config import get_settings
from llm_tradecraft_db.db import models  # noqa: F401  (registers tables)
from llm_tradecraft_db.db.base import Base
from llm_tradecraft_db.db.models.search import EMBEDDING_INDEX_PREFIX

config = context.config
target_metadata = Base.metadata


def database_url() -> str:
    return config.get_main_option("sqlalchemy.url") or get_settings().database_url


def include_name(name: str | None, type_: str, parent_names: dict) -> bool:
    # The vector index of each embedding model is made at run time, not by
    # the models' metadata; a comparison leaves them be.
    return not (type_ == "index" and (name or "").startswith(EMBEDDING_INDEX_PREFIX))


def run_migrations_offline() -> None:
    context.configure(url=database_url(), target_metadata=target_metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    engine = create_engine(database_url())
    with engine.connect() as connection:
        context.configure(
            connection=connection, target_metadata=target_metadata, include_name=include_name
        )
        with context.begin_transaction():
            context.run_migrations()
    engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
