from typing import Any

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker

from llm_tradecraft_db.config import get_settings


def make_engine(url: str | None = None, **options: Any) -> Engine:
    return create_engine(url or get_settings().database_url, **options)


def make_session_factory(engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(engine, expire_on_commit=False)
