"""The figure capture job: fetch or render every image the confirmed text
refers to, and store each as a figure (design 6.10)."""

import time
from collections import Counter
from dataclasses import dataclass

from pydantic import BaseModel, ConfigDict
from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from llm_tradecraft_db import audit
from llm_tradecraft_db.audit import FEED_ACTOR
from llm_tradecraft_db.config import get_settings
from llm_tradecraft_db.db.enums import (
    FigureRelevance,
    JobKind,
    RelevanceSource,
    ReportState,
    ReviewMode,
)
from llm_tradecraft_db.db.models import Figure, Report
from llm_tradecraft_db.ingest import figures, review
from llm_tradecraft_db.ingest.detect import DocumentType
from llm_tradecraft_db.ingest.fetch import fetch
from llm_tradecraft_db.ingest.figures import Normalized, Reference, ReferenceKind, Unusable
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure, RetryLater
from llm_tradecraft_db.jobs.handlers import Handler, JobContext
from llm_tradecraft_db.jobs.queue import LeaseLost, NextJob, Outcome
from llm_tradecraft_db.storage.blobs import PostgresBlobStore

MEMORY_BYTES = 4 * 1024**3
DEADLINE_SECONDS = 900.0
MAX_ATTEMPTS = 3
MAX_REFERENCES = 100
# Everything the job keeps: originals and our copies together.
MAX_KEPT_BYTES = 512 * 1024 * 1024
IMAGE_FETCH_SECONDS = 30.0
# After this long the job stops and counts what it did not reach, well
# inside the deadline at which it would be killed with nothing stored.
WORK_SECONDS = 600.0
MAX_RENDER_PIXELS = 16_000_000


class CapturePayload(BaseModel):
    """Empty: the report's confirmed text says what to capture."""

    model_config = ConfigDict(extra="forbid")


@dataclass(frozen=True)
class Inputs:
    markdown: str
    # The report's own bytes, only for a PDF whose text has figure regions.
    pdf: bytes | None


@dataclass(frozen=True)
class Captured:
    anchor_line: int
    caption: str | None
    source_url: str | None
    original: bytes
    original_type: str
    image: Normalized


@dataclass(frozen=True)
class Capture:
    references: int
    figures: list[Captured]


def read(session: Session, context: JobContext) -> Inputs:
    report = session.get(Report, context.report_id)
    if report is None:
        raise LeaseLost  # deleted, and its jobs with it
    markdown = report.confirmed_markdown
    if markdown is None:
        raise PermanentFailure(FailureCode.INTERNAL)
    pdf = None
    if (
        report.mime_type == DocumentType.PDF
        and report.content_hash is not None
        and "pdf-figure:" in markdown
    ):
        pdf = PostgresBlobStore(session).get(report.content_hash)
    return Inputs(markdown=markdown, pdf=pdf)


def _render(target: str, pdf: bytes | None) -> Normalized:
    """A region of the report's own PDF. The reference is text an operator
    could edit, so every part of it is checked."""
    import reportpdf

    if pdf is None:
        raise Unusable("invalid_reference")  # not a PDF report
    try:
        reference = reportpdf.parse_figure_reference(target)
        image = reportpdf.render_region(
            pdf,
            reference.page,
            reference.box,
            max_pixels=MAX_RENDER_PIXELS,
            max_side=figures.MAX_SIDE,
        )
    except ValueError:
        # Malformed, a page that does not exist, or a box outside its page.
        raise Unusable("invalid_reference") from None
    except reportpdf.LimitExceeded:
        raise Unusable("too_large") from None
    except reportpdf.Error:
        raise Unusable("not_an_image") from None
    return figures.encode_rendering(image)


def _capture(
    reference: Reference, inputs: Inputs, seconds: float, last_attempt: bool
) -> tuple[bytes, str, Normalized | None]:
    """The original bytes and their type, with our copy when it is already made."""
    if reference.kind == ReferenceKind.PDF:
        rendered = _render(reference.target, inputs.pdf)
        # A region has no bytes of its own: the rendering is the original.
        return rendered.data, figures.STORED, rendered
    if reference.kind == ReferenceKind.DATA:
        return figures.decode_data_reference(reference.target), "", None
    if reference.kind != ReferenceKind.URL:
        raise Unusable("unsupported_reference")
    try:
        fetched = fetch(reference.target, max_bytes=figures.MAX_IMAGE_BYTES, total_seconds=seconds)
    except PermanentFailure as failure:
        raise Unusable(failure.code.value) from None
    except RetryLater:
        if last_attempt:
            # A host that stays down does not fail the report.
            raise Unusable("unreachable") from None
        raise
    return fetched.body, "", None


def work(context: JobContext) -> Capture:
    inputs: Inputs = context.inputs
    references = figures.discover(inputs.markdown)
    last_attempt = context.attempt >= MAX_ATTEMPTS
    started = time.monotonic()
    skipped: Counter[str] = Counter()
    captured: list[Captured] = []
    seen: set[str] = set()
    kept = duplicates = 0
    for index, reference in enumerate(references):
        if index >= MAX_REFERENCES:
            skipped["over_limit"] += 1
            continue
        left = WORK_SECONDS - (time.monotonic() - started)
        if left <= 0:
            skipped["not_reached"] += 1
            continue
        try:
            original, original_type, image = _capture(
                reference, inputs, min(IMAGE_FETCH_SECONDS, left), last_attempt
            )
            identity = figures.digest(original)
            if identity in seen:
                duplicates += 1
                continue
            if image is None:
                image = figures.normalize(original)
                original_type = image.mime_type
                if image.data == original:
                    # Kept once, as it is stored once.
                    original = image.data
        except Unusable as unusable:
            skipped[unusable.reason] += 1
            continue
        size = len(original) + (0 if image.data is original else len(image.data))
        if kept + size > MAX_KEPT_BYTES:
            skipped["over_budget"] += 1
            continue
        kept += size
        seen.add(identity)
        captured.append(
            Captured(
                anchor_line=reference.line,
                caption=reference.caption,
                source_url=reference.target if reference.kind == ReferenceKind.URL else None,
                original=original,
                original_type=original_type,
                image=image,
            )
        )
    context.metadata.update(
        references=len(references),
        captured=len(captured),
        duplicates=duplicates,
        skipped=dict(sorted(skipped.items())),
        bytes=kept,
    )
    return Capture(references=len(references), figures=captured)


def store(session: Session, context: JobContext, result: Capture) -> Outcome:
    # Locked by the runner before this is called.
    report = session.get(Report, context.report_id, populate_existing=True)
    if report.state != ReportState.CAPTURING_FIGURES or session.scalar(
        select(exists().where(Figure.report_id == report.id))
    ):
        raise PermanentFailure(FailureCode.INTERNAL)
    settings = get_settings()
    # A report that was confirmed with no human step has its figures chosen
    # the same way (design 6.12), unless there are too many to trust that.
    automatic = (
        report.review_mode == ReviewMode.AUTOMATIC
        and len(result.figures) <= settings.feed_auto_max_figures
    )
    blobs = PostgresBlobStore(session)
    stored: list[Figure] = []
    # Ordinals follow document order and are never renumbered.
    for ordinal, captured in enumerate(result.figures, start=1):
        small = captured.image.small
        relevance = FigureRelevance.IRRELEVANT if small else FigureRelevance.UNDECIDED
        if automatic:
            side = min(captured.image.width, captured.image.height)
            relevance = (
                FigureRelevance.IRRELEVANT
                if side < settings.feed_auto_figure_min_side
                else FigureRelevance.RELEVANT
            )
        figure = Figure(
            report_id=report.id,
            ordinal=ordinal,
            original_hash=blobs.put(captured.original, captured.original_type),
            image_hash=blobs.put(captured.image.data, figures.STORED),
            source_url=captured.source_url,
            width=captured.image.width,
            height=captured.image.height,
            caption=captured.caption,
            anchor_line=captured.anchor_line,
            relevance=relevance,
            relevance_source=(
                None if relevance == FigureRelevance.UNDECIDED else RelevanceSource.HEURISTIC
            ),
        )
        session.add(figure)
        stored.append(figure)
    if automatic:
        session.flush()
        relevant = [figure.id for figure in stored if figure.relevance == FigureRelevance.RELEVANT]
        audit.record(
            session,
            actor=FEED_ACTOR,
            action="report.figures.auto",
            target_type="report",
            target_id=report.id,
            detail={"figures": len(stored), "relevant": len(relevant)},
        )
        return Outcome(
            report_state=ReportState.ENRICHING, next_job=review.first_model_stage(relevant)
        )
    if result.references == 0:
        # Nothing for an operator to look at.
        return Outcome(report_state=ReportState.ENRICHING, next_job=NextJob(JobKind.EXTRACTION))
    return Outcome(report_state=ReportState.AWAITING_FIGURE_SELECTION)


HANDLER = Handler(
    payload=CapturePayload,
    read=read,
    work=work,
    store=store,
    max_attempts=MAX_ATTEMPTS,
    deadline_seconds=DEADLINE_SECONDS,
    memory_bytes=MEMORY_BYTES,
)
