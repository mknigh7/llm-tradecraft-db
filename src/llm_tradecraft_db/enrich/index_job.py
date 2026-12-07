"""The indexing job: the report's confirmed text is split into sections,
and each section and each behavior of the extraction gets an embedding
(design 7.1, 7.1a).

The full-text columns need nothing from this job: the database generates
them. It runs before publication, so a report is searchable from the moment
it is `ready`.
"""

from dataclasses import dataclass

from pydantic import BaseModel, ConfigDict
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from llm_tradecraft_db.config import get_settings
from llm_tradecraft_db.db.enums import JobKind, ReportState
from llm_tradecraft_db.db.models import Behavior, Embedding, Extraction, Report, ReportSection
from llm_tradecraft_db.db.models.search import EMBEDDING_DIMENSION
from llm_tradecraft_db.enrich import embedding_models, sections
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure, RetryLater
from llm_tradecraft_db.jobs.handlers import Handler, JobContext
from llm_tradecraft_db.jobs.queue import LeaseLost, NextJob, Outcome
from llm_tradecraft_db.llm import client

# Texts in one request, and the most of one text that is sent. A section is
# longer than that only when it is a single very long line.
BATCH = 32
MAX_CHARACTERS = 8000
CALL_SECONDS = 120.0
DEADLINE_SECONDS = 1800.0


class IndexPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    extraction_id: int


@dataclass(frozen=True)
class Inputs:
    markdown: str
    # Behavior ID and statement.
    behaviors: list[tuple[int, str]]
    # The embedding models that are registered, by ID.
    registered: frozenset[str]


@dataclass(frozen=True)
class Indexed:
    sections: list[sections.Section]
    section_vectors: list[list[float]]
    behavior_vectors: dict[int, list[float]]
    model_id: str


def read(session: Session, context: JobContext) -> Inputs:
    report = session.get(Report, context.report_id)
    if report is None:
        raise LeaseLost  # deleted, and its jobs with it
    extraction = session.get(Extraction, context.payload.extraction_id)
    if extraction is None or extraction.report_id != report.id or not report.confirmed_markdown:
        raise PermanentFailure(FailureCode.INVALID_PAYLOAD)
    behaviors = session.execute(
        select(Behavior.id, Behavior.statement)
        .where(Behavior.extraction_id == extraction.id)
        .order_by(Behavior.ordinal)
    ).all()
    return Inputs(
        markdown=report.confirmed_markdown,
        behaviors=[tuple(row) for row in behaviors],
        registered=embedding_models.registered(session),
    )


def section_text(section: sections.Section) -> str:
    """A section as the embedding model sees it: under its heading."""
    return f"{section.heading}\n\n{section.text}" if section.heading else section.text


def work(context: JobContext) -> Indexed:
    inputs: Inputs = context.inputs
    alias = get_settings().model_embedding
    split = sections.split(inputs.markdown)
    texts = [section_text(section) for section in split]
    texts += [statement for _, statement in inputs.behaviors]
    vectors: list[list[float]] = []
    model_id: str | None = None
    tokens = 0
    context.metadata.update(
        model_alias=alias, sections=len(split), behaviors=len(inputs.behaviors), requests=0
    )
    for start in range(0, len(texts), BATCH):
        answer = client.embed(
            alias=alias,
            texts=[text[:MAX_CHARACTERS] for text in texts[start : start + BATCH]],
            input_type="search_document",
            dimension=EMBEDDING_DIMENSION,
            timeout=CALL_SECONDS,
        )
        # One model for the whole report: vectors of two models are not
        # comparable, and a search reads one model's vectors.
        if model_id is not None and answer.model_id != model_id:
            raise RetryLater(FailureCode.MODEL_CHANGED)
        model_id = answer.model_id
        context.metadata["model_id"] = model_id
        # A model without a vector index would be stored and never found.
        if model_id not in inputs.registered:
            raise PermanentFailure(FailureCode.EMBEDDING_MODEL_NOT_INDEXED)
        vectors += answer.vectors
        tokens += answer.input_tokens or 0
        context.metadata["input_tokens"] = tokens
        context.metadata["requests"] += 1
    return Indexed(
        sections=split,
        section_vectors=vectors[: len(split)],
        behavior_vectors={
            behavior_id: vector
            for (behavior_id, _), vector in zip(inputs.behaviors, vectors[len(split) :])
        },
        model_id=model_id or "",
    )


def store(session: Session, context: JobContext, result: Indexed) -> Outcome:
    # Locked by the runner before this is called.
    report = session.get(Report, context.report_id, populate_existing=True)
    extraction = session.get(Extraction, context.payload.extraction_id)
    if (
        report.state not in (ReportState.ENRICHING, ReportState.READY)
        or extraction is None
        or extraction.report_id != report.id
    ):
        raise PermanentFailure(FailureCode.INTERNAL)
    # Before anything is written: the model may have been dropped since the
    # job read which ones are registered, and is not dropped from here on.
    # A report with nothing to embed asked no model and names none.
    vectors = result.section_vectors or result.behavior_vectors
    if vectors and not embedding_models.hold(session, result.model_id):
        raise PermanentFailure(FailureCode.EMBEDDING_MODEL_NOT_INDEXED)

    def embedding(vector: list[float], **unit: int) -> Embedding:
        return Embedding(
            model_id=result.model_id, dimension=EMBEDDING_DIMENSION, embedding=vector, **unit
        )

    # The confirmed text never changes, so the sections of an earlier run
    # are the same ones; they are replaced, and their embeddings with them,
    # so the report has one set whatever model made the earlier one.
    session.execute(delete(ReportSection).where(ReportSection.report_id == report.id))
    rows = [
        ReportSection(
            report_id=report.id,
            ordinal=ordinal,
            heading=section.heading,
            start_line=section.start_line,
            end_line=section.end_line,
            text=section.text,
        )
        for ordinal, section in enumerate(result.sections, start=1)
    ]
    session.add_all(rows)
    session.flush()
    session.add_all(
        embedding(vector, report_section_id=row.id)
        for row, vector in zip(rows, result.section_vectors)
    )
    session.execute(
        delete(Embedding).where(Embedding.behavior_id.in_(list(result.behavior_vectors)))
    )
    session.add_all(
        embedding(vector, behavior_id=behavior_id)
        for behavior_id, vector in result.behavior_vectors.items()
    )
    session.flush()
    return Outcome(next_job=NextJob(JobKind.QUALITY_SCORING, {"extraction_id": extraction.id}))


HANDLER = Handler(
    payload=IndexPayload,
    read=read,
    work=work,
    store=store,
    deadline_seconds=DEADLINE_SECONDS,
)
