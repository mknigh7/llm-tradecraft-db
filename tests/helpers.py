from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.enums import AliasSource, BehaviorClassification, Confidence
from llm_tradecraft_db.db.models import (
    AttackVersion,
    AttributionRun,
    Behavior,
    BehaviorMention,
    Entity,
    EntityAlias,
    Extraction,
    Figure,
    Report,
    Technique,
)
from llm_tradecraft_db.storage.blobs import PostgresBlobStore


def confirm(report: Report, markdown: str) -> None:
    report.confirmed_markdown = markdown
    report.line_count = len(markdown.splitlines())
    report.confirmed_at = datetime.now(UTC)


def check_deferred_constraints(session: Session) -> None:
    """Run the checks that otherwise wait for commit."""
    session.flush()
    session.execute(text("SET CONSTRAINTS ALL IMMEDIATE"))
    session.execute(text("SET CONSTRAINTS ALL DEFERRED"))


@contextmanager
def rejected(session: Session, match: str) -> Iterator[None]:
    """Expect the enclosed changes to violate a constraint, at flush or at commit.

    The changes are rolled back and the test transaction stays usable.
    """
    try:
        with pytest.raises(IntegrityError, match=match), session.begin_nested():
            yield
            session.flush()
            session.execute(text("SET CONSTRAINTS ALL IMMEDIATE"))
    finally:
        session.execute(text("SET CONSTRAINTS ALL DEFERRED"))


def make_report(session: Session, filename: str = "a.pdf") -> Report:
    report = Report(filename=filename)
    confirm(report, "line one\nline two\nline three")
    blob_hash = PostgresBlobStore(session).put(b"image", "image/png")
    report.figures.append(Figure(ordinal=1, original_hash=blob_hash))
    session.add(report)
    session.flush()
    return report


def make_extraction(session: Session, report: Report, job_id: int | None = None) -> Extraction:
    extraction = Extraction(
        document={"behaviors": [], "limitations": []},
        prompt_version="p1",
        schema_version="s1",
        model_alias="extraction",
        model_id="provider.model-v1",
        job_id=job_id,
    )
    report.extractions.append(extraction)
    session.flush()
    return extraction


def make_behavior(session: Session, extraction: Extraction, ordinal: int = 1) -> Behavior:
    behavior = Behavior(
        ordinal=ordinal,
        statement="The actor created a scheduled task for persistence.",
        classification=BehaviorClassification.REPORT_SUPPORTED,
        confidence=Confidence.HIGH,
    )
    extraction.behaviors.append(behavior)
    session.flush()
    return behavior


def attribute(
    session: Session, extraction: Extraction, links: list[tuple[int, int]] | None = None
) -> AttributionRun:
    """An attribution run over the extraction, with (behavior ID, mention
    ID) links."""
    run = AttributionRun(
        extraction_id=extraction.id,
        report_id=extraction.report_id,
        prompt_version="a1",
        model_alias="extraction",
        model_id="provider.model-v1",
    )
    session.add(run)
    session.flush()
    session.add_all(
        BehaviorMention(
            behavior_id=behavior_id,
            mention_id=mention_id,
            extraction_id=extraction.id,
            attribution_run_id=run.id,
        )
        for behavior_id, mention_id in links or []
    )
    session.flush()
    return run


def count(session: Session, model: type) -> int:
    return session.scalar(select(func.count()).select_from(model))


def make_version(session: Session, version: str = "16.1") -> AttackVersion:
    attack_version = AttackVersion(version=version)
    session.add(attack_version)
    session.flush()
    return attack_version


def make_technique(
    session: Session, attack_version: AttackVersion, attack_id: str = "T1053", **fields: object
) -> Technique:
    technique = Technique(
        attack_version_id=attack_version.id,
        attack_id=attack_id,
        stix_id=f"attack-pattern--{attack_id}",
        name=f"Technique {attack_id}",
        **fields,
    )
    session.add(technique)
    session.flush()
    return technique


def make_entity(session: Session, kind: str, name: str, **fields: object) -> Entity:
    entity = Entity(kind=kind, name=name, **fields)
    entity.aliases.append(EntityAlias(alias=name, source=AliasSource.OPERATOR))
    session.add(entity)
    session.flush()
    return entity
