"""The normalization job: an extraction's document becomes behavior,
citation, technical detail, and mention rows (design 6.1).

No model and nothing slow: all of it happens in the storing transaction.
"""

from pydantic import BaseModel, ConfigDict
from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.enums import JobKind, ReportState
from llm_tradecraft_db.db.models import (
    AttackVersion,
    Behavior,
    BehaviorSource,
    EntityMention,
    Extraction,
    Figure,
    Report,
    TechnicalDetail,
)
from llm_tradecraft_db.enrich.evidence import Detail, Document, Source
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure
from llm_tradecraft_db.jobs.handlers import Handler, JobContext
from llm_tradecraft_db.jobs.queue import NextJob, Outcome


class NormalizationPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    extraction_id: int


def work(context: JobContext) -> None:
    return None


def store(session: Session, context: JobContext, result: None) -> Outcome:
    # Locked by the runner before this is called.
    report = session.get(Report, context.report_id, populate_existing=True)
    extraction = session.get(Extraction, context.payload.extraction_id)
    if (
        report.state not in (ReportState.ENRICHING, ReportState.READY)
        or extraction is None
        or extraction.report_id != report.id
        or session.scalar(select(exists().where(Behavior.extraction_id == extraction.id)))
        or session.scalar(select(exists().where(TechnicalDetail.extraction_id == extraction.id)))
        or session.scalar(select(exists().where(EntityMention.extraction_id == extraction.id)))
    ):
        raise PermanentFailure(FailureCode.INTERNAL)
    # The release the mapping stage will use, fixed now (design 6.9).
    release = session.scalar(select(AttackVersion.version).where(AttackVersion.is_current))
    if release is None:
        raise PermanentFailure(FailureCode.ATTACK_NOT_IMPORTED)
    document = Document.model_validate(extraction.document)
    figures = {
        ordinal: figure_id
        for ordinal, figure_id in session.execute(
            select(Figure.ordinal, Figure.id).where(Figure.report_id == report.id)
        )
    }

    def location(source: Source) -> dict[str, int | None]:
        if source.figure is not None:
            if source.figure not in figures:
                raise PermanentFailure(FailureCode.INTERNAL)
            return {"figure_id": figures[source.figure]}
        if source.end_line > report.line_count:
            raise PermanentFailure(FailureCode.INTERNAL)
        return {"start_line": source.start_line, "end_line": source.end_line}

    def detail(item: Detail, behavior: Behavior | None) -> TechnicalDetail:
        return TechnicalDetail(
            extraction_id=extraction.id,
            report_id=report.id,
            behavior_id=behavior.id if behavior else None,
            kind=item.kind,
            value=item.value,
            platform=item.platform,
            privilege_required=item.privilege_required,
            **location(item.source),
        )

    details = 0
    for ordinal, item in enumerate(document.behaviors, start=1):
        behavior = Behavior(
            extraction_id=extraction.id,
            report_id=report.id,
            ordinal=ordinal,
            statement=item.statement,
            classification=item.classification,
            confidence=item.confidence,
            uncertainties=item.uncertainties,
        )
        session.add(behavior)
        session.flush()
        session.add_all(
            BehaviorSource(behavior_id=behavior.id, report_id=report.id, **location(source))
            for source in item.sources
        )
        session.add_all(detail(entry, behavior) for entry in item.technical_details)
        details += len(item.technical_details)
    session.add_all(detail(entry, None) for entry in document.technical_details)
    session.add_all(
        EntityMention(
            extraction_id=extraction.id,
            report_id=report.id,
            surface_text=mention.name,
            entity_kind=mention.kind,
            **location(mention.source),
        )
        for mention in document.entities
    )
    session.flush()
    context.metadata.update(
        behaviors=len(document.behaviors),
        technical_details=details + len(document.technical_details),
        mentions=len(document.entities),
    )
    return Outcome(
        next_job=NextJob(
            JobKind.TECHNIQUE_MAPPING,
            {"extraction_id": extraction.id, "attack_version": release},
        )
    )


HANDLER = Handler(payload=NormalizationPayload, work=work, store=store)
