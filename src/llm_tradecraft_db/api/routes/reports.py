"""Report intake, review, confirmation, and deletion (design 6.10)."""

import hashlib
import re
from datetime import date, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Header, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import exists, func, or_, select

from llm_tradecraft_db import audit
from llm_tradecraft_db.api import errors
from llm_tradecraft_db.api.deps import (
    ROLE_RANK,
    BoundedBodyRoute,
    Operator,
    Principal,
    Reader,
    RowId,
    SessionDep,
    Submitter,
    UploadRoute,
)
from llm_tradecraft_db.api.params import one_line as _one_line
from llm_tradecraft_db.api.routes.jobs import JobOut
from llm_tradecraft_db.db.enums import (
    ApiKeyRole,
    CampaignStatus,
    FeedDecision,
    FeedItemState,
    JobKind,
    JobState,
    ReportState,
    ReviewMode,
)
from llm_tradecraft_db.db.models import (
    Behavior,
    BehaviorTechnique,
    CampaignBehavior,
    CampaignReport,
    Cluster,
    EmulationCampaign,
    Feed,
    FeedItem,
    Job,
    Report,
    ReportTag,
    Tag,
)
from llm_tradecraft_db.feeds.verdict import Verdict, stored_verdict
from llm_tradecraft_db.ingest import intake, review, urls
from llm_tradecraft_db.ingest import text as text_rules
from llm_tradecraft_db.ingest.fetch import MAX_URL_LENGTH, check_url
from llm_tradecraft_db.ingest.urls import normalize
from llm_tradecraft_db.jobs import queue
from llm_tradecraft_db.search import query as search_query
from llm_tradecraft_db.storage.blobs import BlobNotFound, PostgresBlobStore

_COMMON = errors.responses(401, 403, 422, 429)
router = APIRouter(tags=["reports"], route_class=BoundedBodyRoute, responses=_COMMON)
upload_router = APIRouter(tags=["reports"], route_class=UploadRoute, responses=_COMMON)

# How long a write waits for the report's row. A worker holds it for the
# moment in which it stores a job's results.
LOCK_WAIT_SECONDS = 5.0
MAX_TITLE = 500
MAX_PUBLISHER = 200
MAX_FILENAME = 255
PAGE_SIZE = 50
MAX_TITLE_FILTER = 200
# Other reports listed on a report's detail: duplicates, and campaigns.
MAX_RELATED = 50

Title = Annotated[str | None, Field(default=None, min_length=1, max_length=MAX_TITLE)]
Publisher = Annotated[str | None, Field(default=None, min_length=1, max_length=MAX_PUBLISHER)]
IdempotencyKey = Annotated[
    str | None,
    Header(
        alias="Idempotency-Key",
        pattern=r"^[\x21-\x7e]{1,200}$",
        description=(
            "Chosen by the client. A request repeated with the same key and the "
            "same content returns the report the first one created."
        ),
    ),
]


class ReportOut(BaseModel):
    """A report's metadata and where it is in the pipeline."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    state: ReportState
    title: str | None
    publisher: str | None
    published_on: date | None
    source_url: str | None
    final_url: str | None = Field(description="Where the content came from, after redirects.")
    filename: str | None
    mime_type: str | None
    content_hash: str | None = Field(description="SHA-256 of the original bytes.")
    draft_revision: int
    line_count: int | None = Field(description="Lines of the confirmed text.")
    cluster_id: int | None
    review_mode: ReviewMode = Field(
        description="Who confirmed the text, or will: an `operator`, or `automatic` "
        "for an article a feed brought in and the service confirmed with no person's "
        "step (design 6.12). The figures of an `automatic` report are chosen the "
        "same way unless there are too many, and then wait for an operator."
    )
    confirmed_at: datetime | None
    ingested_at: datetime
    updated_at: datetime


class LatestJob(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    kind: JobKind
    state: JobState
    error: str | None


class ReportSummary(ReportOut):
    """A report as lists show it."""

    latest_job: LatestJob | None = Field(
        description="The report's newest job, whatever its state. Stages follow one "
        "another, so this is what to watch while a report is being processed."
    )
    quality: float | None = Field(
        description="The operator's override, else the computed score. Null before scoring."
    )
    actors: list[str] = Field(
        description="Names of the actors the report has behaviors of; for a report whose "
        "behaviors no model has attributed, of the actors it names."
    )


class ClusterRef(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str


class CampaignRef(BaseModel):
    id: int
    name: str
    status: CampaignStatus
    behaviors: int = Field(
        description="Behaviors of this report linked to the campaign that are current."
    )
    superseded_behaviors: int = Field(
        description="Linked behaviors from an extraction that is no longer the active one."
    )


class DuplicateRef(BaseModel):
    """Another report of the same article. At least one of the two is true."""

    id: int
    state: ReportState
    title: str | None
    ingested_at: datetime
    same_content: bool = Field(
        description="Made from exactly the same original bytes (`content_hash`)."
    )
    same_url: bool = Field(
        description="Its content came from the same address, after redirects and "
        "with both addresses brought into one form."
    )


class ReportIntake(BaseModel):
    """The feed item that made a report, and what the triage model said of
    its article."""

    feed_id: int
    feed_name: str
    feed_item_id: int
    decision: FeedDecision | None = Field(
        description="What was decided from the verdict, or `operator` for an item an "
        "operator made a report of."
    )
    verdict: Verdict | None = Field(
        description="The triage model's verdict. For an operator key only: it is a "
        "model's words about the article, like a draft. Null for other keys, and "
        "for an article that was never judged."
    )


class TagOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    key: str
    value: str | None


class EvidenceCounts(BaseModel):
    behaviors: int
    technical_details: int
    commands: int = Field(description="Technical details that are command lines or scripts.")
    figures: int = Field(description="Figures marked relevant.")


class ReportDetail(ReportSummary):
    active_extraction_id: int | None = Field(
        description="The extraction whose evidence is served. Null until the report is ready."
    )
    quality_score: float | None = Field(description="The computed score.")
    quality_breakdown: dict[str, Any] | None = Field(description="How the score came about.")
    quality_override: float | None
    summary: EvidenceCounts | None = Field(
        description="What the active extraction holds. Null without one."
    )
    techniques: list[str] = Field(description="ATT&CK IDs mapped to the report's behaviors.")
    cluster: ClusterRef | None
    tags: list[TagOut] = Field(description="The ID is what removing a tag takes.")
    campaigns: list[CampaignRef]
    duplicates: list[DuplicateRef] = Field(
        description="Other reports of the same article: made from exactly the same "
        "original bytes, or with content that came from the same address. Each says "
        "which. The first 50, oldest first."
    )
    intake: ReportIntake | None = Field(
        description="For a report a feed item made: the feed, the item and the verdict. "
        "Null for a report that was submitted, and once the feed is deleted."
    )


class SubmissionOut(BaseModel):
    report: ReportOut
    job: JobOut


class UrlSubmission(BaseModel):
    model_config = ConfigDict(extra="forbid")

    url: str = Field(min_length=1, max_length=MAX_URL_LENGTH)
    title: Title
    publisher: Publisher
    published_on: date | None = None

    @field_validator("url")
    @classmethod
    def _fetchable(cls, value: str) -> str:
        check_url(value)  # its message never repeats the value
        return value

    _text = field_validator("title", "publisher")(_one_line)


class DraftOut(BaseModel):
    revision: int
    markdown: str


class DraftIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision: int = Field(ge=0, description="The revision this text was edited from.")
    markdown: str


class ConvertedOut(BaseModel):
    markdown: str


class ConfirmIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision: int = Field(ge=0, description="The draft revision being confirmed.")


class ReportPatch(BaseModel):
    """Fields left out are not changed; a field given as null is cleared."""

    model_config = ConfigDict(extra="forbid")

    title: Title
    publisher: Publisher
    published_on: date | None = None
    quality_override: Annotated[float | None, Field(ge=0, le=1, allow_inf_nan=False)] = Field(
        default=None,
        description="A score from 0 to 1 used in place of the computed one; null removes it.",
    )

    _text = field_validator("title", "publisher")(_one_line)


def _submission(result: intake.Submission, response: Response) -> SubmissionOut:
    if result.replayed:
        response.status_code = 200
    return SubmissionOut(
        report=ReportOut.model_validate(result.report), job=JobOut.model_validate(result.job)
    )


def _submit(session, principal, **arguments) -> intake.Submission:
    try:
        return intake.submit(session, actor=principal.prefix, **arguments)
    except intake.KeyReused:
        raise errors.conflict(
            "That idempotency key was already used for a different request."
        ) from None
    except intake.ReceiptGone:
        raise errors.conflict(
            "A request with that idempotency key was in progress. Try again."
        ) from None


@router.post(
    "/reports/url",
    operation_id="submit_report_url",
    status_code=202,
    responses={200: {"model": SubmissionOut}, **errors.responses(409, 413)},
)
def submit_report_url(
    body: UrlSubmission,
    response: Response,
    session: SessionDep,
    principal: Submitter,
    idempotency_key: IdempotencyKey = None,
) -> SubmissionOut:
    """Submit a report by its address. Returns the report and its ingest job.

    A worker fetches and converts the page; the report then waits for an
    operator's review. A page that builds its text with JavaScript converts
    badly: save it as a PDF and upload that. Answers 200, not 202, when the
    idempotency key shows the request was already made.
    """
    fields = body.model_dump(mode="json")
    # Held until the report is committed: a feed triage that is deciding
    # about the same address then sees this report, or this request waits
    # for that one's (design 6.12).
    urls.lock(session, [normalize(body.url)])
    result = _submit(
        session,
        principal,
        operation="submit_url",
        key=idempotency_key,
        fields=fields,
        build=lambda _: Report(
            source_url=body.url,
            normalized_source_url=normalize(body.url),
            title=body.title,
            publisher=body.publisher,
            published_on=body.published_on,
        ),
        # The address is on the report; the audit row does not repeat it.
        detail={},
    )
    return _submission(result, response)


def _filename(value: str) -> str:
    if not value.isprintable() or "/" in value or "\\" in value or value in (".", ".."):
        raise errors.invalid("The filename must be a plain file name, without a path.")
    return value


@upload_router.post(
    "/reports/upload",
    operation_id="submit_report_upload",
    status_code=202,
    responses={200: {"model": SubmissionOut}, **errors.responses(408, 409, 413, 503)},
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "application/octet-stream": {"schema": {"type": "string", "format": "binary"}}
            },
        }
    },
)
def submit_report_upload(
    request: Request,
    response: Response,
    session: SessionDep,
    principal: Submitter,
    filename: Annotated[str, Query(min_length=1, max_length=MAX_FILENAME)],
    title: Annotated[str | None, Query(min_length=1, max_length=MAX_TITLE)] = None,
    publisher: Annotated[str | None, Query(min_length=1, max_length=MAX_PUBLISHER)] = None,
    published_on: date | None = None,
    idempotency_key: IdempotencyKey = None,
) -> SubmissionOut:
    """Submit a report as a file: the request body is the file itself.

    HTML, PDF, plain text, or Markdown, up to 100 MiB. Returns the report
    and its ingest job. Answers 200, not 202, when the idempotency key
    shows the request was already made.
    """
    data: bytes = request.state.upload
    if not data:
        raise errors.invalid("The request body is empty.")
    filename = _filename(filename)
    for value in (title, publisher):
        try:
            _one_line(value)
        except ValueError:
            raise errors.invalid("The title and publisher must each be one line of text.") from None
    declared = request.headers.get("Content-Type")

    def build(session) -> Report:
        content_hash = PostgresBlobStore(session).put(data, "application/octet-stream")
        return Report(
            filename=filename,
            mime_type=declared[:200] if declared else None,
            content_hash=content_hash,
            title=title,
            publisher=publisher,
            published_on=published_on,
        )

    result = _submit(
        session,
        principal,
        operation="submit_upload",
        key=idempotency_key,
        fields={
            "sha256": hashlib.sha256(data).hexdigest(),
            "filename": filename,
            "title": title,
            "publisher": publisher,
            "published_on": published_on,
        },
        build=build,
        detail={"bytes": len(data)},
    )
    return _submission(result, response)


@router.get("/reports", operation_id="list_reports")
def list_reports(
    session: SessionDep,
    principal: Reader,
    state: ReportState | None = None,
    before: Annotated[
        int | None, Query(ge=1, description="Only reports with an ID below this one.")
    ] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = PAGE_SIZE,
    q: Annotated[
        str | None,
        Query(
            max_length=MAX_TITLE_FILTER,
            description="Only reports whose title or publisher contains this text, "
            "ignoring case. For picking a report by name; `POST /search` is the search.",
        ),
    ] = None,
    needs_review: Annotated[
        bool,
        Query(description="Only reports with a technique mapping flagged for review."),
    ] = False,
    review_mode: Annotated[
        ReviewMode | None,
        Query(
            description="Only reports confirmed this way: `automatic` lists those "
            "that no person confirmed."
        ),
    ] = None,
) -> list[ReportSummary]:
    """Reports, newest first. Page by passing the last ID seen as `before`."""
    query = select(Report).order_by(Report.id.desc()).limit(limit)
    if state is not None:
        query = query.where(Report.state == state)
    if review_mode is not None:
        query = query.where(Report.review_mode == review_mode)
    if before is not None:
        query = query.where(Report.id < before)
    if q:
        if "\x00" in q:
            raise errors.invalid("q must not contain a NUL character.")
        query = query.where(
            or_(
                Report.title.icontains(q, autoescape=True),
                Report.publisher.icontains(q, autoescape=True),
            )
        )
    if needs_review:
        query = query.where(
            exists().where(
                BehaviorTechnique.extraction_id == Report.active_extraction_id,
                BehaviorTechnique.is_active,
                BehaviorTechnique.needs_review,
            )
        )
    return summaries(session, session.scalars(query).all())


def summaries(session, reports: list[Report]) -> list[ReportSummary]:
    ids = [report.id for report in reports]
    latest = {
        job.report_id: job
        for job in session.execute(
            select(Job.id, Job.kind, Job.state, Job.error, Job.report_id).where(
                Job.id.in_(
                    select(func.max(Job.id)).where(Job.report_id.in_(ids)).group_by(Job.report_id)
                )
            )
        )
    }
    actors = search_query.actor_names(session, ids)
    return [
        ReportSummary(
            **ReportOut.model_validate(report).model_dump(),
            latest_job=latest.get(report.id),
            quality=_quality(report),
            actors=actors.get(report.id, [])[: search_query.MAX_LISTED],
        )
        for report in reports
    ]


def _quality(report: Report) -> float | None:
    if report.quality_override is not None:
        return report.quality_override
    return report.quality_score


def _campaigns(session, report: Report) -> list[CampaignRef]:
    current = func.count().filter(Behavior.extraction_id == report.active_extraction_id)
    linked = (
        select(CampaignBehavior.campaign_id, current.label("current"), func.count().label("all"))
        .join(Behavior, Behavior.id == CampaignBehavior.behavior_id)
        .where(CampaignBehavior.report_id == report.id)
        .group_by(CampaignBehavior.campaign_id)
        .subquery()
    )
    rows = session.execute(
        select(EmulationCampaign, linked.c.current, linked.c.all)
        .join(CampaignReport, CampaignReport.campaign_id == EmulationCampaign.id)
        .outerjoin(linked, linked.c.campaign_id == EmulationCampaign.id)
        .where(CampaignReport.report_id == report.id)
        .order_by(EmulationCampaign.id.desc())
        .limit(MAX_RELATED)
    )
    return [
        CampaignRef(
            id=campaign.id,
            name=campaign.name,
            status=campaign.status,
            behaviors=current or 0,
            superseded_behaviors=(every or 0) - (current or 0),
        )
        for campaign, current, every in rows
    ]


def report_tags(session, report_id: int) -> list[TagOut]:
    rows = session.scalars(
        select(Tag)
        .join(ReportTag, ReportTag.tag_id == Tag.id)
        .where(ReportTag.report_id == report_id)
        .order_by(Tag.key, Tag.value.nulls_first(), Tag.id)
    )
    return [TagOut.model_validate(row) for row in rows]


def _duplicates(session, report: Report) -> list[DuplicateRef]:
    """Other reports of the same original bytes, or whose content came from
    the same address (design 6.12)."""
    same = []
    if report.content_hash is not None:
        same.append(Report.content_hash == report.content_hash)
    if report.normalized_url is not None:
        same.append(Report.normalized_url == report.normalized_url)
    if not same:
        return []
    others = session.scalars(
        select(Report)
        .where(or_(*same), Report.id != report.id)
        .order_by(Report.id)
        .limit(MAX_RELATED)
    )
    return [
        DuplicateRef(
            id=other.id,
            state=other.state,
            title=other.title,
            ingested_at=other.ingested_at,
            same_content=report.content_hash is not None
            and other.content_hash == report.content_hash,
            same_url=report.normalized_url is not None
            and other.normalized_url == report.normalized_url,
        )
        for other in others
    ]


def _intake(session, report: Report, principal: Principal) -> ReportIntake | None:
    """The feed item that made the report: the one whose state is `ingested`
    (an item whose article was a report already is its `duplicate`)."""
    found = session.execute(
        select(FeedItem, Feed.name)
        .join(Feed, Feed.id == FeedItem.feed_id)
        .where(FeedItem.report_id == report.id, FeedItem.state == FeedItemState.INGESTED)
        .order_by(FeedItem.id)
        .limit(1)
    ).first()
    if found is None:
        return None
    item, feed_name = found
    operator = ROLE_RANK[principal.role] >= ROLE_RANK[ApiKeyRole.OPERATOR]
    return ReportIntake(
        feed_id=item.feed_id,
        feed_name=feed_name,
        feed_item_id=item.id,
        decision=item.decision,
        verdict=stored_verdict(item.verdict) if operator else None,
    )


def _get(session, report_id: int) -> Report:
    report = session.get(Report, report_id)
    if report is None:
        raise errors.not_found("Report")
    return report


@router.get("/reports/{report_id}", operation_id="get_report", responses=errors.responses(404))
def get_report(report_id: RowId, session: SessionDep, principal: Reader) -> ReportDetail:
    """A report's metadata and state, its newest job, and a summary of its evidence.

    The evidence itself is at `/reports/{id}/evidence`, the text at
    `/reports/{id}/source`.
    """
    report = _get(session, report_id)
    (summary,) = summaries(session, [report])
    hit = search_query.Hit(report=report, quality=0.0, score=None, snippets=[])
    search_query.describe(session, [hit])
    cluster = session.get(Cluster, report.cluster_id) if report.cluster_id else None
    return ReportDetail(
        **summary.model_dump(),
        active_extraction_id=report.active_extraction_id,
        quality_score=report.quality_score,
        quality_breakdown=report.quality_breakdown,
        quality_override=report.quality_override,
        summary=EvidenceCounts(**hit.counts) if report.active_extraction_id else None,
        techniques=hit.techniques,
        cluster=ClusterRef.model_validate(cluster) if cluster else None,
        tags=report_tags(session, report.id),
        campaigns=_campaigns(session, report),
        duplicates=_duplicates(session, report),
        intake=_intake(session, report, principal),
    )


@router.patch("/reports/{report_id}", operation_id="update_report", responses=errors.responses(404))
def update_report(
    report_id: RowId, body: ReportPatch, session: SessionDep, principal: Operator
) -> ReportOut:
    """Edit a report's title, publisher, and publication date, or set a
    quality score in place of the computed one."""
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    report = review.lock_report(session, report_id)
    if report is None:
        raise errors.not_found("Report")
    changed = sorted(body.model_fields_set)
    for column in changed:
        setattr(report, column, getattr(body, column))
    audit.record(
        session,
        actor=principal.prefix,
        action="report.update",
        target_type="report",
        target_id=report.id,
        detail={"fields": changed},
    )
    session.commit()
    session.refresh(report)
    return ReportOut.model_validate(report)


@router.get(
    "/reports/{report_id}/draft",
    operation_id="get_report_draft",
    responses=errors.responses(404, 409),
)
def get_report_draft(report_id: RowId, session: SessionDep, principal: Operator) -> DraftOut:
    """The text under review, with the revision to name when saving or confirming."""
    report = _get(session, report_id)
    if report.draft_markdown is None:
        raise errors.conflict("The report has not been converted yet.")
    return DraftOut(revision=report.draft_revision, markdown=report.draft_markdown)


@router.get(
    "/reports/{report_id}/converted",
    operation_id="get_report_converted",
    responses=errors.responses(404, 409),
)
def get_report_converted(
    report_id: RowId, session: SessionDep, principal: Operator
) -> ConvertedOut:
    """The converter's output, unchanged by edits, to compare a draft against."""
    report = _get(session, report_id)
    if report.converted_markdown is None:
        raise errors.conflict("The report has not been converted yet.")
    return ConvertedOut(markdown=report.converted_markdown)


_UNSAFE_IN_FILENAME = re.compile(r"[^A-Za-z0-9._-]+")


@router.get(
    "/reports/{report_id}/original",
    operation_id="get_report_original",
    responses={
        200: {"content": {"application/octet-stream": {}}},
        **errors.responses(404, 409),
    },
    response_class=Response,
)
def get_report_original(report_id: RowId, session: SessionDep, principal: Operator) -> Response:
    """The original bytes, as a download.

    Always sent as an attachment of a generic type: the content is whatever
    the source served, and a browser must never render it.
    """
    report = _get(session, report_id)
    if report.content_hash is None:
        raise errors.conflict("The report has not been fetched yet.")
    try:
        data = PostgresBlobStore(session).get(report.content_hash)
    except BlobNotFound:
        raise errors.not_found("Report") from None
    name = _UNSAFE_IN_FILENAME.sub("_", report.filename or "").strip("._") or "original"
    return Response(
        content=data,
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": f'attachment; filename="report-{report.id}-{name[:100]}"',
            "X-Content-Type-Options": "nosniff",
        },
    )


def _text_error(error: text_rules.TextError) -> errors.ApiError:
    where = f" (line {error.line})" if error.line is not None else ""
    return errors.invalid(f"{error.problem}{where}")


@router.put(
    "/reports/{report_id}/draft",
    operation_id="save_report_draft",
    responses=errors.responses(404, 409, 413, 503),
)
def save_report_draft(
    report_id: RowId, body: DraftIn, session: SessionDep, principal: Operator
) -> DraftOut:
    """Replace the draft of a report that is awaiting review.

    The text is stored exactly as sent, apart from line ends becoming `\\n`.
    Control characters other than tab, and Unicode line separators, are
    refused, because a line of this text is what a citation points at.
    """
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    try:
        report = review.save_draft(
            session,
            report_id,
            revision=body.revision,
            markdown=body.markdown,
            actor=principal.prefix,
        )
    except review.ReviewConflict as conflict:
        raise errors.conflict(str(conflict)) from None
    except text_rules.TextError as error:
        raise _text_error(error) from None
    if report is None:
        raise errors.not_found("Report")
    session.commit()
    return DraftOut(revision=report.draft_revision, markdown=report.draft_markdown)


@router.post(
    "/reports/{report_id}/confirm",
    operation_id="confirm_report",
    status_code=202,
    responses=errors.responses(404, 409, 503),
)
def confirm_report(
    report_id: RowId, body: ConfirmIn, session: SessionDep, principal: Operator
) -> SubmissionOut:
    """Confirm the draft. Its text is frozen from here on and figure capture is queued.

    Every citation is a line range into the confirmed text, so this cannot
    be undone or repeated.
    """
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    try:
        confirmed = review.confirm(
            session, report_id, revision=body.revision, actor=principal.prefix
        )
    except review.ReviewConflict as conflict:
        raise errors.conflict(str(conflict)) from None
    except text_rules.TextError as error:
        raise _text_error(error) from None
    if confirmed is None:
        raise errors.not_found("Report")
    report, job = confirmed
    session.commit()
    session.refresh(report)
    session.refresh(job)
    return SubmissionOut(report=ReportOut.model_validate(report), job=JobOut.model_validate(job))


@router.delete(
    "/reports/{report_id}",
    operation_id="delete_report",
    status_code=204,
    responses=errors.responses(404, 503),
)
def delete_report(report_id: RowId, session: SessionDep, principal: Operator) -> None:
    """Delete a report with everything derived from it. A running job of the report is stopped."""
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    if not review.delete(session, report_id, actor=principal.prefix):
        raise errors.not_found("Report")
    session.commit()
