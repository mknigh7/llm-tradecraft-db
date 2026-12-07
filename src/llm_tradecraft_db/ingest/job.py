"""The ingest job: fetch if needed, detect the type, convert (design 6.10)."""

from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.enums import ReportState
from llm_tradecraft_db.db.models import Report
from llm_tradecraft_db.ingest.convert import Converted, convert
from llm_tradecraft_db.ingest.detect import detect, parse_content_type
from llm_tradecraft_db.ingest.fetch import fetch
from llm_tradecraft_db.ingest.urls import normalize
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure
from llm_tradecraft_db.jobs.handlers import Handler, JobContext
from llm_tradecraft_db.jobs.queue import LeaseLost, Outcome
from llm_tradecraft_db.storage.blobs import MAX_BLOB_BYTES, PostgresBlobStore

MEMORY_BYTES = 4 * 1024**3
DEADLINE_SECONDS = 300.0


class IngestPayload(BaseModel):
    """Empty: the report row says where its content comes from."""

    model_config = ConfigDict(extra="forbid")


@dataclass(frozen=True)
class Source:
    url: str | None
    filename: str | None
    declared_type: str | None
    # An upload's bytes; None for a report that is fetched.
    data: bytes | None


@dataclass(frozen=True)
class Ingested:
    converted: Converted
    mime_type: str
    # Set only for a fetched report: its bytes and where they came from.
    fetched: bytes | None
    final_url: str | None


def read(session: Session, context: JobContext) -> Source:
    report = session.get(Report, context.report_id)
    if report is None:
        raise LeaseLost  # deleted, and its jobs with it
    data = None
    if report.content_hash is not None:
        data = PostgresBlobStore(session).get(report.content_hash)
    elif report.source_url is None:
        raise PermanentFailure(FailureCode.INTERNAL)
    return Source(
        url=report.source_url, filename=report.filename, declared_type=report.mime_type, data=data
    )


def acquire(source: Source, metadata: dict[str, Any]) -> Ingested:
    """Fetch if needed, detect the type and convert. No database.

    `metadata` gets the counts a job records: no URL and no text. The feed
    triage job uses this too, before any report exists (design 6.12).
    """
    fetched = final_url = None
    if source.data is None:
        response = fetch(source.url, max_bytes=MAX_BLOB_BYTES)
        data = fetched = response.body
        final_url = response.url
        declared_type, charset = parse_content_type(response.content_type)
        metadata["redirects"] = response.redirects
    else:
        data = source.data
        declared_type, charset = parse_content_type(source.declared_type)
    metadata["bytes"] = len(data)
    kind = detect(data, declared_type, source.filename)
    if kind is None:
        raise PermanentFailure(FailureCode.UNSUPPORTED_TYPE)
    metadata["type"] = kind.value
    converted = convert(kind, data, charset=charset, base_url=final_url)
    metadata.update(
        converter=converted.converter,
        markdown_characters=len(converted.markdown),
        **converted.counts,
    )
    return Ingested(converted=converted, mime_type=kind.value, fetched=fetched, final_url=final_url)


def work(context: JobContext) -> Ingested:
    return acquire(context.inputs, context.metadata)


def apply_ingested(session: Session, report: Report, result: Ingested) -> None:
    """Write on the report what was fetched and converted: the blob, where
    it came from, the text as converted and as the first draft, and what
    the page says about itself. The caller sets the report's state."""
    if result.fetched is not None and report.content_hash is None:
        report.content_hash = PostgresBlobStore(session).put(result.fetched, result.mime_type)
        report.final_url = result.final_url
    # Where the content came from, for finding the page again (design 6.12).
    report.normalized_url = normalize(
        report.final_url if report.final_url is not None else report.source_url
    )
    report.mime_type = result.mime_type
    report.converted_markdown = result.converted.markdown
    report.draft_markdown = result.converted.markdown
    report.draft_revision = report.draft_revision + 1
    # What the page says about itself, only where nobody has said otherwise
    # in the meantime.
    for column in ("title", "publisher", "published_on"):
        if getattr(report, column) is None:
            setattr(report, column, getattr(result.converted, column))


def store(session: Session, context: JobContext, result: Ingested) -> Outcome:
    # Locked by the runner before this is called.
    report = session.get(Report, context.report_id, populate_existing=True)
    if report.state != ReportState.INGESTING:
        raise PermanentFailure(FailureCode.INTERNAL)
    apply_ingested(session, report, result)
    return Outcome(report_state=ReportState.AWAITING_REVIEW)


HANDLER = Handler(
    payload=IngestPayload,
    read=read,
    work=work,
    store=store,
    deadline_seconds=DEADLINE_SECONDS,
    memory_bytes=MEMORY_BYTES,
)
