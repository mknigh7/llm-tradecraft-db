"""A report's captured figures and the operator's selection of them (design 6.10)."""

from typing import Annotated, Literal

from fastapi import APIRouter, Path, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from llm_tradecraft_db.api import errors
from llm_tradecraft_db.api.deps import BoundedBodyRoute, Operator, Reader, RowId, SessionDep
from llm_tradecraft_db.api.routes.jobs import JobOut
from llm_tradecraft_db.api.routes.reports import LOCK_WAIT_SECONDS, ReportOut, SubmissionOut
from llm_tradecraft_db.db.enums import FigureRelevance, JobKind, JobState, RelevanceSource
from llm_tradecraft_db.db.models import Figure, Job, Report
from llm_tradecraft_db.ingest import review
from llm_tradecraft_db.ingest.figures import STORED_TYPES
from llm_tradecraft_db.jobs import queue
from llm_tradecraft_db.storage.blobs import BlobNotFound, PostgresBlobStore

router = APIRouter(
    tags=["figures"],
    route_class=BoundedBodyRoute,
    responses=errors.responses(401, 403, 422, 429),
)

Ordinal = Annotated[int, Path(ge=1, le=2**31 - 1)]


class FigureOut(BaseModel):
    """A captured image. Cited as `F{ordinal}` within its report."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    ordinal: int
    anchor_line: int | None = Field(
        description="The line of the confirmed text the figure's reference is on."
    )
    caption: str | None = Field(description="The reference's alt text: the author's claim.")
    source_url: str | None = Field(description="Where the image was fetched from, if it was.")
    width: int | None
    height: int | None
    relevance: FigureRelevance
    relevance_source: RelevanceSource | None


class FigureDetail(FigureOut):
    """A figure with what the vision model made of it. Both texts are a
    model's reading of an image from an untrusted report."""

    description: str | None = Field(description="Null unless the figure was enriched.")
    ocr_text: str | None = Field(description="The text in the image, as transcribed.")


class CaptureCounts(BaseModel):
    """What the capture job found in the confirmed text."""

    references: int = Field(description="Image references found.")
    captured: int
    duplicates: int = Field(description="References to an image already captured.")
    skipped: dict[str, int] = Field(description="References not captured, by reason.")


class FigureList(BaseModel):
    figures: list[FigureOut]
    capture: CaptureCounts | None = Field(description="Null until capture has succeeded.")


class RelevanceIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    relevance: Literal[FigureRelevance.RELEVANT, FigureRelevance.IRRELEVANT]


def _count(value: object) -> int:
    return value if isinstance(value, int) and not isinstance(value, bool) else 0


def _counts(metadata: dict | None) -> CaptureCounts | None:
    if metadata is None:
        return None
    skipped = metadata.get("skipped")
    return CaptureCounts(
        references=_count(metadata.get("references")),
        captured=_count(metadata.get("captured")),
        duplicates=_count(metadata.get("duplicates")),
        skipped={
            str(reason): _count(number)
            for reason, number in (skipped.items() if isinstance(skipped, dict) else ())
        },
    )


@router.get(
    "/reports/{report_id}/figures",
    operation_id="list_report_figures",
    responses=errors.responses(404),
)
def list_report_figures(report_id: RowId, session: SessionDep, principal: Reader) -> FigureList:
    """A report's figures in document order, with what the capture found and skipped."""
    if session.get(Report, report_id) is None:
        raise errors.not_found("Report")
    figures = session.scalars(
        select(Figure).where(Figure.report_id == report_id).order_by(Figure.ordinal)
    ).all()
    metadata = session.scalar(
        select(Job.run_metadata)
        .where(
            Job.report_id == report_id,
            Job.kind == JobKind.FIGURE_CAPTURE,
            Job.state == JobState.SUCCEEDED,
        )
        .order_by(Job.id.desc())
        .limit(1)
    )
    return FigureList(
        figures=[FigureOut.model_validate(figure) for figure in figures],
        capture=_counts(metadata),
    )


@router.get(
    "/reports/{report_id}/figures/{ordinal}",
    operation_id="get_report_figure",
    responses=errors.responses(404),
)
def get_report_figure(
    report_id: RowId, ordinal: Ordinal, session: SessionDep, principal: Reader
) -> FigureDetail:
    """One figure, by the number it is cited with (`F3` is 3), with its
    description and the text read from it. The image is at `.../image`."""
    figure = session.scalar(
        select(Figure).where(Figure.report_id == report_id, Figure.ordinal == ordinal)
    )
    if figure is None:
        raise errors.not_found("Figure")
    return FigureDetail.model_validate(figure)


@router.get(
    "/reports/{report_id}/figures/{ordinal}/image",
    operation_id="get_report_figure_image",
    responses={200: {"content": {"image/webp": {}, "image/png": {}}}, **errors.responses(404)},
    response_class=Response,
)
def get_report_figure_image(
    report_id: RowId, ordinal: Ordinal, session: SessionDep, principal: Reader
) -> Response:
    """The figure as a picture made by this service, never the bytes as fetched.

    A WebP; a PNG for a figure captured before figures were kept as WebP."""
    image_hash = session.scalar(
        select(Figure.image_hash).where(Figure.report_id == report_id, Figure.ordinal == ordinal)
    )
    if image_hash is None:
        raise errors.not_found("Figure")
    try:
        data, media_type = PostgresBlobStore(session).get_typed(image_hash)
    except BlobNotFound:
        raise errors.not_found("Figure") from None
    if media_type not in STORED_TYPES:
        # Not a copy of our making, whatever the row says.
        raise errors.not_found("Figure")
    return Response(
        content=data,
        media_type=media_type,
        # Not kept by the browser: a stored copy would outlast the key, and a
        # figure's number can come to mean another picture after a recapture.
        headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"},
    )


@router.put(
    "/reports/{report_id}/figures/{ordinal}",
    operation_id="set_report_figure_relevance",
    responses=errors.responses(404, 409, 413, 503),
)
def set_report_figure_relevance(
    report_id: RowId, ordinal: Ordinal, body: RelevanceIn, session: SessionDep, principal: Operator
) -> FigureOut:
    """Mark a figure relevant or irrelevant, while the report awaits figure selection."""
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    try:
        figure = review.set_relevance(
            session,
            report_id,
            ordinal,
            relevance=FigureRelevance(body.relevance),
            actor=principal.prefix,
        )
    except review.ReviewConflict as conflict:
        raise errors.conflict(str(conflict)) from None
    if figure is None:
        raise errors.not_found("Figure")
    session.commit()
    return FigureOut.model_validate(figure)


@router.post(
    "/reports/{report_id}/figures/confirm",
    operation_id="confirm_report_figures",
    status_code=202,
    responses=errors.responses(404, 409, 503),
)
def confirm_report_figures(
    report_id: RowId, session: SessionDep, principal: Operator
) -> SubmissionOut:
    """End figure selection. Every figure must be decided.

    Queues the enrichment of the relevant figures, or extraction when none
    is relevant. The selection cannot be changed afterwards.
    """
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    try:
        confirmed = review.confirm_figures(session, report_id, actor=principal.prefix)
    except review.ReviewConflict as conflict:
        raise errors.conflict(str(conflict)) from None
    if confirmed is None:
        raise errors.not_found("Report")
    report, job = confirmed
    session.commit()
    session.refresh(report)
    session.refresh(job)
    return SubmissionOut(report=ReportOut.model_validate(report), job=JobOut.model_validate(job))
