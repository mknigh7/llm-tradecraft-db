"""Names decided by a model, for the tests of the job that asks one
(design 6.4): the settings, a policy, and entities to offer."""

import pytest
from sqlalchemy.orm import Session, sessionmaker

from llm_tradecraft_db.config import get_settings
from llm_tradecraft_db.db.models import Entity, EntityAlias, Report
from llm_tradecraft_db.names import policy as names_policy

Committed = sessionmaker[Session]

POLICY = "An entity is a name somebody would search the library by.\n"
DEFAULTS = {
    "name_decisions_enabled": "true",
    "model_names": "triage",
    "name_max_per_job": "40",
    "name_auto_decide": "false",
    "name_max_new_per_report": "15",
}


@pytest.fixture
def names(monkeypatch: pytest.MonkeyPatch):
    """Names are decided by a model here, with every setting of it at its
    default; returns a function that changes settings for the one test."""

    def change(**settings: object) -> None:
        for name, value in settings.items():
            assert name in DEFAULTS, name
            text = str(value).lower() if isinstance(value, bool) else str(value)
            monkeypatch.setenv(name.upper(), text)
        get_settings.cache_clear()

    for name, value in DEFAULTS.items():
        monkeypatch.setenv(name.upper(), value)
    get_settings.cache_clear()
    yield change
    get_settings.cache_clear()


def set_policy(committed: Committed, text: str = POLICY) -> int:
    with committed() as session:
        policy = names_policy.set_policy(session, text, actor="test")
        session.commit()
        return policy.id


@pytest.fixture
def policy(committed: Committed) -> int:
    return set_policy(committed)


@pytest.fixture
def known(committed: Committed):
    """Makes entities to offer, and takes them away afterwards."""

    def make(kind: str, name: str, *aliases: str) -> int:
        with committed() as session:
            entity = Entity(kind=kind, name=name)
            session.add(entity)
            session.flush()
            session.add_all(
                EntityAlias(entity_id=entity.id, kind=kind, alias=alias, source="operator")
                for alias in (name, *aliases)
            )
            session.commit()
            return entity.id

    yield make
    with committed() as session:
        session.query(Report).delete()
        session.query(Entity).delete()
        session.commit()
