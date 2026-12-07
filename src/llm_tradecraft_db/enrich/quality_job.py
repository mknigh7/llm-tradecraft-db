"""The quality scoring job, which also publishes: it scores how much
reproducible detail an extraction found, and in the same transaction makes
that extraction the report's active one (design 6.6, 6.8, 6.9).

It is the last stage, so it is where the chain ends. No model and
nothing slow: all of it happens in the storing transaction. Where a model
is asked about names (design 6.4), the job that does it is queued here,
for the report that is ready by then.
"""

from typing import Any

from pydantic import BaseModel, ConfigDict
from sqlalchemy import delete, exists, func, select
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.enums import (
    BehaviorClassification,
    FigureRelevance,
    ReportState,
    TechnicalDetailKind,
)
from llm_tradecraft_db.db.models import (
    Behavior,
    BehaviorSource,
    Embedding,
    Extraction,
    Figure,
    MappingRun,
    Report,
    ReportSection,
    TechnicalDetail,
)
from llm_tradecraft_db.ingest import text as text_rules
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure
from llm_tradecraft_db.jobs.handlers import Handler, JobContext
from llm_tradecraft_db.jobs.queue import Outcome
from llm_tradecraft_db.names import job as name_job

SCORE_VERSION = "quality-1"

# Each part: its weight in the score, and the count at which it is full.
# More than that adds nothing, so one long list cannot carry a report.
PARTS = {
    "technical_details": (0.30, 15),
    "commands": (0.25, 5),
    "supported_behaviors": (0.25, 15),
    "figures": (0.10, 3),
    "cited_text": (0.10, 0.25),
}
COMMAND_KINDS = (TechnicalDetailKind.COMMAND_LINE, TechnicalDetailKind.SCRIPT)


class QualityPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    extraction_id: int


def work(context: JobContext) -> None:
    return None


def score(
    *,
    details: dict[str, int],
    supported_behaviors: int,
    inferred_behaviors: int,
    figures: int,
    cited_lines: int,
    text_lines: int,
) -> tuple[float, dict[str, Any]]:
    """The score, from 0 to 1, and how it came about.

    - technical_details: how many reproducible details were found.
    - commands: how many of them are command lines or scripts.
    - supported_behaviors: behaviors the report states. Inferred ones are
      counted in the breakdown and add nothing.
    - figures: relevant figures a model could describe.
    - cited_text: the share of the report's non-blank lines that evidence
      cites, which is low for a report that is mostly background.
    """
    values = {
        "technical_details": sum(details.values()),
        "commands": sum(details.get(kind, 0) for kind in COMMAND_KINDS),
        "supported_behaviors": supported_behaviors,
        "figures": figures,
        "cited_text": round(cited_lines / text_lines, 4) if text_lines else 0.0,
    }
    parts: dict[str, Any] = {}
    total = 0.0
    for name, (weight, full) in PARTS.items():
        part = min(values[name] / full, 1.0)
        total += weight * part
        parts[name] = {"value": values[name], "full_at": full, "weight": weight}
        parts[name]["score"] = round(part, 4)
    total = round(min(total, 1.0), 4)
    return total, {
        "version": SCORE_VERSION,
        "score": total,
        "parts": parts,
        "counts": {
            "technical_details_by_kind": dict(sorted(details.items())),
            "supported_behaviors": supported_behaviors,
            "inferred_behaviors": inferred_behaviors,
            "cited_lines": cited_lines,
            "text_lines": text_lines,
        },
    }


def _measure(session: Session, report: Report, extraction: Extraction) -> dict[str, Any]:
    details = dict(
        session.execute(
            select(TechnicalDetail.kind, func.count())
            .where(TechnicalDetail.extraction_id == extraction.id)
            .group_by(TechnicalDetail.kind)
        ).all()
    )
    behaviors = dict(
        session.execute(
            select(Behavior.classification, func.count())
            .where(Behavior.extraction_id == extraction.id)
            .group_by(Behavior.classification)
        ).all()
    )
    figures = session.scalar(
        select(func.count())
        .select_from(Figure)
        .where(
            Figure.report_id == report.id,
            Figure.relevance == FigureRelevance.RELEVANT,
            Figure.description.is_not(None),
        )
    )
    lines = text_rules.lines(report.confirmed_markdown)
    text = {number for number, line in enumerate(lines, start=1) if line.strip()}
    cited: set[int] = set()
    ranges = [
        select(BehaviorSource.start_line, BehaviorSource.end_line)
        .join(Behavior, Behavior.id == BehaviorSource.behavior_id)
        .where(Behavior.extraction_id == extraction.id, BehaviorSource.start_line.is_not(None)),
        select(TechnicalDetail.start_line, TechnicalDetail.end_line).where(
            TechnicalDetail.extraction_id == extraction.id, TechnicalDetail.start_line.is_not(None)
        ),
    ]
    for query in ranges:
        for start, end in session.execute(query):
            cited.update(range(start, min(end, len(lines)) + 1))
    return {
        "details": details,
        "supported_behaviors": behaviors.get(BehaviorClassification.REPORT_SUPPORTED, 0),
        "inferred_behaviors": behaviors.get(BehaviorClassification.INFERRED, 0),
        "figures": figures,
        "cited_lines": len(cited & text),
        "text_lines": len(text),
    }


def store(session: Session, context: JobContext, result: None) -> Outcome:
    # Locked by the runner before this is called.
    report = session.get(Report, context.report_id, populate_existing=True)
    extraction = session.get(Extraction, context.payload.extraction_id)
    if (
        report.state not in (ReportState.ENRICHING, ReportState.READY)
        or extraction is None
        or extraction.report_id != report.id
        # The active extraction is the most recent one (design 6.8).
        or (report.active_extraction_id or 0) > extraction.id
    ):
        raise PermanentFailure(FailureCode.INTERNAL)
    # Nothing is published half-built: behaviors must have been mapped.
    has_behaviors = select(exists().where(Behavior.extraction_id == extraction.id))
    was_mapped = select(exists().where(MappingRun.extraction_id == extraction.id))
    if session.scalar(has_behaviors) and not session.scalar(was_mapped):
        raise PermanentFailure(FailureCode.INTERNAL)
    # Nor unsearchable: the report must have been indexed.
    if not session.scalar(select(exists().where(ReportSection.report_id == report.id))):
        raise PermanentFailure(FailureCode.INTERNAL)

    total, breakdown = score(**_measure(session, report, extraction))
    context.metadata.update(
        score_version=SCORE_VERSION,
        score=total,
        extraction_id=extraction.id,
        replaced_extraction_id=(
            report.active_extraction_id if report.active_extraction_id != extraction.id else None
        ),
    )
    # Publication: the score and the evidence it describes appear together.
    report.quality_score = total
    report.quality_breakdown = breakdown
    report.active_extraction_id = extraction.id
    # Embeddings are kept for active evidence only (design 6.8).
    session.execute(
        delete(Embedding).where(
            Embedding.behavior_id.in_(
                select(Behavior.id).where(
                    Behavior.report_id == report.id, Behavior.extraction_id != extraction.id
                )
            )
        )
    )
    # Outside the chain: the report is ready whatever becomes of this job.
    return Outcome(
        report_state=ReportState.READY, next_job=name_job.job_for(session, extraction.id)
    )


HANDLER = Handler(payload=QualityPayload, work=work, store=store)
