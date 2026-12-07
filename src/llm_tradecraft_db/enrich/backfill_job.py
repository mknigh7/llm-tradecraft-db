"""The embedding backfill job: published reports get the vectors they lack
under the model the embedding alias now names (design 7.1a).

A report lacks them when it was published before indexing existed, or
when the alias was pointed at another model. Vectors of other models are
left in place, so a search keeps working while a new model is filled in.

The job belongs to no report. One job looks at a fixed number of reports
in ID order and queues the next, so a long corpus is many short jobs.
"""

from dataclasses import dataclass, field

from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from llm_tradecraft_db.config import get_settings
from llm_tradecraft_db.db.enums import JobKind, ReportState
from llm_tradecraft_db.db.models import Behavior, Embedding, Job, Report, ReportSection
from llm_tradecraft_db.db.models.intake import ACTIVE_JOB_STATES
from llm_tradecraft_db.db.models.search import EMBEDDING_DIMENSION
from llm_tradecraft_db.enrich import embedding_models, sections
from llm_tradecraft_db.enrich.embedding_models import PROBE
from llm_tradecraft_db.enrich.index_job import BATCH, CALL_SECONDS, MAX_CHARACTERS, section_text
from llm_tradecraft_db.jobs import queue
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure, RetryLater
from llm_tradecraft_db.jobs.handlers import Handler, JobContext
from llm_tradecraft_db.jobs.queue import NextJob, Outcome
from llm_tradecraft_db.llm import client

REPORTS_PER_JOB = 20
DEADLINE_SECONDS = 1800.0
# Held while a backfill is queued, so that two requests at once cannot both
# find none and each start one: no index covers a job without a report.
_QUEUE_LOCK = 4_815_162_343


class BackfillPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Reports up to this ID were looked at by the jobs before this one.
    after_report_id: int = 0


@dataclass(frozen=True)
class Candidate:
    report_id: int
    extraction_id: int
    # Set when the report has no sections yet: they are made from this.
    markdown: str | None
    # The stored sections, as ID and the text to embed.
    sections: list[tuple[int, str]]
    # The active extraction's behaviors, as ID and statement.
    behaviors: list[tuple[int, str]]
    # Which models each unit has a vector from, by section or behavior ID.
    section_models: dict[int, set[str]]
    behavior_models: dict[int, set[str]]


@dataclass(frozen=True)
class Inputs:
    candidates: list[Candidate]
    # The embedding models that are registered, by ID.
    registered: frozenset[str]


@dataclass(frozen=True)
class Filled:
    report_id: int
    extraction_id: int
    # Sections to create, each with its vector; empty when they exist.
    new_sections: list[tuple[sections.Section, list[float]]] = field(default_factory=list)
    section_vectors: dict[int, list[float]] = field(default_factory=dict)
    behavior_vectors: dict[int, list[float]] = field(default_factory=dict)


@dataclass(frozen=True)
class Backfilled:
    filled: list[Filled]
    model_id: str | None
    # The last report looked at, if the batch was full and more may follow.
    more_after: int | None


def read(session: Session, context: JobContext) -> Inputs:
    reports = session.scalars(
        select(Report)
        .where(
            Report.id > context.payload.after_report_id,
            Report.state == ReportState.READY,
            Report.active_extraction_id.is_not(None),
        )
        .order_by(Report.id)
        .limit(REPORTS_PER_JOB)
    ).all()
    candidates = []
    for report in reports:
        stored = session.execute(
            select(ReportSection)
            .where(ReportSection.report_id == report.id)
            .order_by(ReportSection.ordinal)
        ).scalars()
        section_texts = [(row.id, section_text(row)) for row in stored]
        behaviors = [
            tuple(row)
            for row in session.execute(
                select(Behavior.id, Behavior.statement)
                .where(Behavior.extraction_id == report.active_extraction_id)
                .order_by(Behavior.ordinal)
            )
        ]
        section_models: dict[int, set[str]] = {}
        behavior_models: dict[int, set[str]] = {}
        for section_id, behavior_id, model_id in session.execute(
            select(Embedding.report_section_id, Embedding.behavior_id, Embedding.model_id).where(
                Embedding.report_section_id.in_([row_id for row_id, _ in section_texts])
                | Embedding.behavior_id.in_([row_id for row_id, _ in behaviors])
            )
        ):
            if section_id is not None:
                section_models.setdefault(section_id, set()).add(model_id)
            else:
                behavior_models.setdefault(behavior_id, set()).add(model_id)
        candidates.append(
            Candidate(
                report_id=report.id,
                extraction_id=report.active_extraction_id,
                markdown=None if section_texts else report.confirmed_markdown,
                sections=section_texts,
                behaviors=behaviors,
                section_models=section_models,
                behavior_models=behavior_models,
            )
        )
    return Inputs(candidates=candidates, registered=embedding_models.registered(session))


def work(context: JobContext) -> Backfilled:
    inputs: Inputs = context.inputs
    candidates = inputs.candidates
    alias = get_settings().model_embedding
    context.metadata.update(model_alias=alias, reports=len(candidates), requests=0, input_tokens=0)
    if not candidates:
        return Backfilled(filled=[], model_id=None, more_after=None)

    def embed(texts: list[str]) -> client.Embeddings:
        answer = client.embed(
            alias=alias,
            texts=[text[:MAX_CHARACTERS] for text in texts],
            input_type="search_document",
            dimension=EMBEDDING_DIMENSION,
            timeout=CALL_SECONDS,
        )
        context.metadata["requests"] += 1
        context.metadata["input_tokens"] += answer.input_tokens or 0
        return answer

    model_id = embed([PROBE]).model_id
    context.metadata["model_id"] = model_id
    # A model without a vector index would be stored and never found.
    if model_id not in inputs.registered:
        raise PermanentFailure(FailureCode.EMBEDDING_MODEL_NOT_INDEXED)

    filled = []
    for candidate in candidates:
        split = sections.split(candidate.markdown) if candidate.markdown else []
        missing_sections = [
            (section_id, text)
            for section_id, text in candidate.sections
            if model_id not in candidate.section_models.get(section_id, ())
        ]
        missing_behaviors = [
            (behavior_id, statement)
            for behavior_id, statement in candidate.behaviors
            if model_id not in candidate.behavior_models.get(behavior_id, ())
        ]
        texts = [section_text(section) for section in split]
        texts += [text for _, text in missing_sections]
        texts += [statement for _, statement in missing_behaviors]
        if not texts:
            continue
        vectors: list[list[float]] = []
        for start in range(0, len(texts), BATCH):
            answer = embed(texts[start : start + BATCH])
            # The alias was repointed while the job ran: start again.
            if answer.model_id != model_id:
                raise RetryLater(FailureCode.MODEL_CHANGED)
            vectors += answer.vectors
        after_new = len(split) + len(missing_sections)
        filled.append(
            Filled(
                report_id=candidate.report_id,
                extraction_id=candidate.extraction_id,
                new_sections=list(zip(split, vectors[: len(split)])),
                section_vectors={
                    section_id: vector
                    for (section_id, _), vector in zip(
                        missing_sections, vectors[len(split) : after_new]
                    )
                },
                behavior_vectors={
                    behavior_id: vector
                    for (behavior_id, _), vector in zip(missing_behaviors, vectors[after_new:])
                },
            )
        )
    return Backfilled(
        filled=filled,
        model_id=model_id,
        more_after=candidates[-1].report_id if len(candidates) == REPORTS_PER_JOB else None,
    )


def store(session: Session, context: JobContext, result: Backfilled) -> Outcome:
    written = skipped = 0
    # Before anything is written: the model may have been dropped since the
    # job read which ones are registered, and is not dropped from here on.
    if result.model_id is not None and not embedding_models.hold(session, result.model_id):
        raise PermanentFailure(FailureCode.EMBEDDING_MODEL_NOT_INDEXED)

    def add(vectors: dict[int, list[float]], column: str) -> int:
        if not vectors:
            return 0
        # Another job may have written the same vector since this one read.
        added = session.execute(
            insert(Embedding)
            .values(
                [
                    {
                        column: unit_id,
                        "model_id": result.model_id,
                        "dimension": EMBEDDING_DIMENSION,
                        "embedding": vector,
                    }
                    for unit_id, vector in vectors.items()
                ]
            )
            .on_conflict_do_nothing()
            .returning(Embedding.id)
        ).all()
        return len(added)

    for item in result.filled:
        # The job holds no report, so each is locked here, without waiting:
        # a wait while the job's row is held would stop its heartbeats.
        report = session.scalar(
            select(Report)
            .where(Report.id == item.report_id)
            .with_for_update(skip_locked=True)
            .execution_options(populate_existing=True)
        )
        if (
            report is None
            or report.state != ReportState.READY
            or report.active_extraction_id != item.extraction_id
        ):
            # Busy, deleted, or extracted again; the next request finds it.
            skipped += 1
            continue
        existing = set(
            session.scalars(select(ReportSection.id).where(ReportSection.report_id == report.id))
        )
        if (item.new_sections and existing) or not existing.issuperset(item.section_vectors):
            # Indexed by another job in the meantime.
            skipped += 1
            continue
        section_vectors = dict(item.section_vectors)
        for ordinal, (section, vector) in enumerate(item.new_sections, start=1):
            row = ReportSection(
                report_id=report.id,
                ordinal=ordinal,
                heading=section.heading,
                start_line=section.start_line,
                end_line=section.end_line,
                text=section.text,
            )
            session.add(row)
            session.flush()
            section_vectors[row.id] = vector
        written += add(section_vectors, "report_section_id")
        written += add(item.behavior_vectors, "behavior_id")
    context.metadata.update(filled=len(result.filled) - skipped, skipped=skipped, vectors=written)
    if result.more_after is None:
        return Outcome()
    return Outcome(
        next_job=NextJob(JobKind.EMBEDDING_BACKFILL, {"after_report_id": result.more_after})
    )


def queue_backfill(session: Session, *, created_by: str | None, wait_seconds: float) -> Job | None:
    """Queue the first job of a backfill, or return None when one is queued
    or running already. The caller commits.
    """
    queue.bound_waits(session, wait_seconds)
    session.execute(select(func.pg_advisory_xact_lock(_QUEUE_LOCK)))
    running = session.scalar(
        select(Job.id).where(
            Job.kind == JobKind.EMBEDDING_BACKFILL, Job.state.in_(ACTIVE_JOB_STATES)
        )
    )
    if running is not None:
        return None
    return queue.enqueue(
        session,
        kind=JobKind.EMBEDDING_BACKFILL,
        payload={"after_report_id": 0},
        created_by=created_by,
    )


HANDLER = Handler(
    payload=BackfillPayload,
    read=read,
    work=work,
    store=store,
    deadline_seconds=DEADLINE_SECONDS,
)
