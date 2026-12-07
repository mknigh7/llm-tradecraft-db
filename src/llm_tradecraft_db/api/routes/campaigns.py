"""Our emulation campaigns, what is linked to them, and the briefs drafted
for them (design 5.3, 8.1, 8.2, 9)."""

from datetime import date, datetime
from typing import Annotated, Self

from fastapi import APIRouter, Body
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from llm_tradecraft_db import audit
from llm_tradecraft_db.api import errors
from llm_tradecraft_db.api.deps import (
    MAX_ID,
    BoundedBodyRoute,
    Operator,
    Reader,
    RowId,
    SessionDep,
)
from llm_tradecraft_db.api.params import (
    PAGE_SIZE,
    Before,
    Limit,
    Line,
    Notes,
    TextFilter,
    checked,
    contains,
)
from llm_tradecraft_db.api.routes.curation import TagIn, tag_for
from llm_tradecraft_db.api.routes.evidence import NOTICE, BehaviorOut, behaviors_out
from llm_tradecraft_db.api.routes.jobs import JobOut
from llm_tradecraft_db.api.routes.reports import LatestJob, ReportSummary, TagOut, summaries
from llm_tradecraft_db.briefs import job as brief_job
from llm_tradecraft_db.db.enums import CampaignStatus, JobKind
from llm_tradecraft_db.db.models import (
    Behavior,
    Brief,
    BriefBehavior,
    BriefSource,
    BriefTag,
    CampaignBehavior,
    CampaignReport,
    EmulationCampaign,
    Job,
    Report,
    Tag,
)
from llm_tradecraft_db.db.models.intake import ACTIVE_JOB_STATES
from llm_tradecraft_db.ingest import review
from llm_tradecraft_db.jobs import queue

router = APIRouter(
    route_class=BoundedBodyRoute,
    responses=errors.responses(401, 403, 422, 429),
)

LOCK_WAIT_SECONDS = 5.0
# The most reports a draft can be narrowed to by name.
MAX_SOURCES = 200


# Campaigns


class CampaignOut(BaseModel):
    id: int
    name: str
    period_start: date
    period_end: date
    objective: str | None
    status: CampaignStatus
    reports: int = Field(description="Reports linked to the campaign.")
    behaviors: int = Field(description="Behaviors linked to it, superseded ones included.")
    briefs: int = Field(description="Brief versions drafted for it.")
    created_at: datetime
    updated_at: datetime


class LinkedBehavior(BehaviorOut):
    superseded: bool = Field(
        description="The behavior is of evidence its report no longer publishes: the "
        "report was extracted again. Link the behavior that replaces it."
    )
    linked_at: datetime


class CampaignReportOut(BaseModel):
    report: ReportSummary
    linked_at: datetime
    behaviors: list[LinkedBehavior] = Field(
        description="Current ones first, each group in the report's order."
    )


class CampaignDetail(CampaignOut):
    linked: list[CampaignReportOut] = Field(description="Newest report first.")
    latest_draft_job: LatestJob | None = Field(
        description="The newest job that drafts a brief for the campaign, whatever its state."
    )


class CampaignIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Line
    period_start: date
    period_end: date = Field(description="Not before `period_start`.")
    objective: Notes | None = None
    status: CampaignStatus = CampaignStatus.PLANNED

    @model_validator(mode="after")
    def ordered(self) -> Self:
        if self.period_end < self.period_start:
            raise ValueError("period_end is before period_start")
        return self


class CampaignPatch(BaseModel):
    """Fields left out are not changed. `objective` given as null is cleared."""

    model_config = ConfigDict(extra="forbid")

    name: Line | None = None
    period_start: date | None = None
    period_end: date | None = None
    objective: Notes | None = None
    status: CampaignStatus | None = None


class LinkIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    linked: bool = Field(description="True links; false unlinks.")


class ReportLink(BaseModel):
    campaign_id: int
    report_id: int
    linked: bool


class BehaviorLink(ReportLink):
    behavior_id: int


def _count(model: type, column) -> object:
    return (
        select(func.count())
        .select_from(model)
        .where(column == EmulationCampaign.id)
        .scalar_subquery()
    )


_COUNTS = (
    _count(CampaignReport, CampaignReport.campaign_id),
    _count(CampaignBehavior, CampaignBehavior.campaign_id),
    _count(Brief, Brief.campaign_id),
)


def _campaign_out(campaign: EmulationCampaign, reports: int, behaviors: int, briefs: int):
    return CampaignOut(
        id=campaign.id,
        name=campaign.name,
        period_start=campaign.period_start,
        period_end=campaign.period_end,
        objective=campaign.objective,
        status=campaign.status,
        reports=reports,
        behaviors=behaviors,
        briefs=briefs,
        created_at=campaign.created_at,
        updated_at=campaign.updated_at,
    )


def _counted(session: Session, campaign: EmulationCampaign) -> CampaignOut:
    counts = session.execute(select(*_COUNTS).where(EmulationCampaign.id == campaign.id)).one()
    return _campaign_out(campaign, *counts)


def _stored(session: Session) -> None:
    try:
        session.flush()
    except IntegrityError:
        raise errors.conflict("Another campaign has that name.", field="name") from None


def _campaign(session: Session, campaign_id: int, lock: bool = False) -> EmulationCampaign:
    if lock:
        queue.bound_waits(session, LOCK_WAIT_SECONDS)
    campaign = session.get(EmulationCampaign, campaign_id, with_for_update=lock)
    if campaign is None:
        raise errors.not_found("Campaign")
    return campaign


def _locked_report(session: Session, report_id: int) -> Report:
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    report = review.lock_report(session, report_id)
    if report is None:
        raise errors.not_found("Report")
    return report


def _draft_jobs(campaign_id: int):
    return select(Job).where(
        Job.kind == JobKind.BRIEF_DRAFT,
        Job.report_id.is_(None),
        Job.payload["campaign_id"].as_integer() == campaign_id,
    )


@router.get("/campaigns", operation_id="list_campaigns", tags=["campaigns"])
def list_campaigns(
    session: SessionDep,
    principal: Reader,
    q: TextFilter = None,
    status: CampaignStatus | None = None,
    before: Before = None,
    limit: Limit = PAGE_SIZE,
) -> list[CampaignOut]:
    """Campaigns, newest first, with counts of what is linked. `q` matches the name."""
    q = checked(q)
    query = select(EmulationCampaign, *_COUNTS).order_by(EmulationCampaign.id.desc()).limit(limit)
    if q is not None:
        query = query.where(contains(EmulationCampaign.name, q))
    if status is not None:
        query = query.where(EmulationCampaign.status == status)
    if before is not None:
        query = query.where(EmulationCampaign.id < before)
    return [_campaign_out(campaign, *counts) for campaign, *counts in session.execute(query)]


@router.get(
    "/campaigns/{campaign_id}",
    operation_id="get_campaign",
    tags=["campaigns"],
    responses=errors.responses(404),
)
def get_campaign(campaign_id: RowId, session: SessionDep, principal: Reader) -> CampaignDetail:
    """A campaign with its linked reports and, under each, the behaviors of
    that report chosen for emulation. Unpaged."""
    campaign = _campaign(session, campaign_id)
    rows = session.execute(
        select(Report, CampaignReport.created_at)
        .join(CampaignReport, CampaignReport.report_id == Report.id)
        .where(CampaignReport.campaign_id == campaign.id)
        .order_by(Report.id.desc())
    ).all()
    reports = [report for report, _ in rows]
    chosen = session.execute(
        select(Behavior, CampaignBehavior.created_at)
        .join(CampaignBehavior, CampaignBehavior.behavior_id == Behavior.id)
        .where(CampaignBehavior.campaign_id == campaign.id)
        .order_by(Behavior.extraction_id.desc(), Behavior.ordinal)
    ).all()
    active = {report.id: report.active_extraction_id for report in reports}
    served = behaviors_out(session, [behavior for behavior, _ in chosen])
    by_report: dict[int, list[LinkedBehavior]] = {}
    for (behavior, linked_at), out in zip(chosen, served, strict=True):
        if behavior.report_id not in active:
            continue  # its report was linked after the reports were read
        by_report.setdefault(behavior.report_id, []).append(
            LinkedBehavior(
                **out.model_dump(),
                superseded=behavior.extraction_id != active[behavior.report_id],
                linked_at=linked_at,
            )
        )
    for behaviors in by_report.values():
        behaviors.sort(key=lambda behavior: behavior.superseded)
    latest = session.scalars(_draft_jobs(campaign.id).order_by(Job.id.desc()).limit(1)).first()
    return CampaignDetail(
        **_counted(session, campaign).model_dump(),
        linked=[
            CampaignReportOut(
                report=summary, linked_at=linked_at, behaviors=by_report.get(report.id, [])
            )
            for (report, linked_at), summary in zip(rows, summaries(session, reports), strict=True)
        ],
        latest_draft_job=LatestJob.model_validate(latest) if latest else None,
    )


@router.post(
    "/campaigns",
    operation_id="create_campaign",
    status_code=201,
    tags=["campaigns"],
    responses=errors.responses(409),
)
def create_campaign(body: CampaignIn, session: SessionDep, principal: Operator) -> CampaignOut:
    """Create an emulation campaign, to link reports and behaviors to."""
    campaign = EmulationCampaign(**body.model_dump(), created_by_key_prefix=principal.prefix)
    session.add(campaign)
    _stored(session)
    audit.record(
        session,
        actor=principal.prefix,
        action="campaign.create",
        target_type="emulation_campaign",
        target_id=campaign.id,
    )
    session.commit()
    session.refresh(campaign)
    return _campaign_out(campaign, 0, 0, 0)


@router.patch(
    "/campaigns/{campaign_id}",
    operation_id="update_campaign",
    tags=["campaigns"],
    responses=errors.responses(404, 409, 503),
)
def update_campaign(
    campaign_id: RowId, body: CampaignPatch, session: SessionDep, principal: Operator
) -> CampaignOut:
    """Change a campaign's name, period, objective, or status. Any status
    can follow any other. Briefs already drafted are not changed."""
    campaign = _campaign(session, campaign_id, lock=True)
    changed = sorted(body.model_fields_set)
    for column in changed:
        value = getattr(body, column)
        if value is None and column != "objective":
            raise errors.invalid(f"A campaign has a {column}.")
        setattr(campaign, column, value)
    if campaign.period_end < campaign.period_start:
        raise errors.invalid("period_end is before period_start.")
    _stored(session)
    audit.record(
        session,
        actor=principal.prefix,
        action="campaign.update",
        target_type="emulation_campaign",
        target_id=campaign.id,
        detail={"fields": changed},
    )
    session.commit()
    session.refresh(campaign)
    return _counted(session, campaign)


# Links


@router.put(
    "/campaigns/{campaign_id}/reports/{report_id}",
    operation_id="link_campaign_report",
    tags=["campaigns"],
    responses=errors.responses(404, 503),
)
def link_campaign_report(
    campaign_id: RowId, report_id: RowId, body: LinkIn, session: SessionDep, principal: Operator
) -> ReportLink:
    """Link a report to a campaign, or unlink it. A report in any state can
    be linked. Unlinking also unlinks the report's behaviors; briefs
    already drafted keep what they refer to. Repeating a request changes
    nothing."""
    campaign = _campaign(session, campaign_id)
    report = _locked_report(session, report_id)
    link = (CampaignReport.campaign_id == campaign.id, CampaignReport.report_id == report.id)
    detail: dict[str, int] = {"report_id": report.id}
    if body.linked:
        changed = session.execute(
            insert(CampaignReport)
            .values(
                campaign_id=campaign.id, report_id=report.id, linked_by_key_prefix=principal.prefix
            )
            .on_conflict_do_nothing()
            .returning(CampaignReport.report_id)
        ).first()
    else:
        detail["behaviors"] = session.scalar(
            select(func.count())
            .select_from(CampaignBehavior)
            .where(
                CampaignBehavior.campaign_id == campaign.id,
                CampaignBehavior.report_id == report.id,
            )
        )
        changed = session.execute(delete(CampaignReport).where(*link)).rowcount
    if changed:
        audit.record(
            session,
            actor=principal.prefix,
            action="campaign.report.link" if body.linked else "campaign.report.unlink",
            target_type="emulation_campaign",
            target_id=campaign.id,
            detail=detail,
        )
    session.commit()
    return ReportLink(campaign_id=campaign_id, report_id=report_id, linked=body.linked)


@router.put(
    "/campaigns/{campaign_id}/behaviors/{behavior_id}",
    operation_id="link_campaign_behavior",
    tags=["campaigns"],
    responses=errors.responses(404, 409, 503),
)
def link_campaign_behavior(
    campaign_id: RowId, behavior_id: RowId, body: LinkIn, session: SessionDep, principal: Operator
) -> BehaviorLink:
    """Choose a behavior for emulation in a campaign, or take it out.

    Its report must be linked to the campaign first, and only a behavior of
    the report's published evidence can be linked. To replace a superseded
    link, unlink the old behavior and link the new one.
    """
    campaign = _campaign(session, campaign_id)
    behavior = session.get(Behavior, behavior_id)
    if behavior is None:
        raise errors.not_found("Behavior")
    report = _locked_report(session, behavior.report_id)
    link = (
        CampaignBehavior.campaign_id == campaign.id,
        CampaignBehavior.behavior_id == behavior.id,
    )
    if body.linked:
        if behavior.extraction_id != report.active_extraction_id:
            raise errors.conflict("The behavior belongs to evidence that is not published.")
        report_linked = session.scalar(
            select(CampaignReport.report_id).where(
                CampaignReport.campaign_id == campaign.id, CampaignReport.report_id == report.id
            )
        )
        if report_linked is None:
            raise errors.conflict("Link the behavior's report to the campaign first.")
        changed = session.execute(
            insert(CampaignBehavior)
            .values(
                campaign_id=campaign.id,
                behavior_id=behavior.id,
                report_id=report.id,
                linked_by_key_prefix=principal.prefix,
            )
            .on_conflict_do_nothing()
            .returning(CampaignBehavior.behavior_id)
        ).first()
    else:
        changed = session.execute(delete(CampaignBehavior).where(*link)).rowcount
    if changed:
        audit.record(
            session,
            actor=principal.prefix,
            action="campaign.behavior.link" if body.linked else "campaign.behavior.unlink",
            target_type="emulation_campaign",
            target_id=campaign.id,
            detail={"report_id": report.id, "behavior_id": behavior.id},
        )
    session.commit()
    return BehaviorLink(
        campaign_id=campaign_id, report_id=report.id, behavior_id=behavior_id, linked=body.linked
    )


# Briefs


class BriefCampaign(BaseModel):
    id: int
    name: str


class BriefListed(BaseModel):
    id: int
    version: int = Field(description="Counts from 1 within the campaign.")
    created_at: datetime
    prompt_version: str
    model_alias: str
    model_id: str
    job_id: int | None = Field(description="The job that drafted it.")
    sources: int = Field(description="Reports it was drafted from.")
    behaviors: int = Field(description="Behaviors it refers to.")


class BriefSourceOut(BaseModel):
    report_id: int = Field(description="The report's ID when the brief was drafted.")
    title: str | None = Field(description="Its title then.")
    deleted: bool = Field(description="The report has been deleted since.")


class BriefBehaviorOut(BaseModel):
    behavior_id: int = Field(description="The ID the brief's steps use.")
    report_id: int
    deleted: bool = Field(description="The behavior went with its report.")
    superseded: bool = Field(
        description="The report was extracted again, so this is no longer what it publishes."
    )
    behavior: BehaviorOut | None = Field(
        description="The behavior as it is now, with its citations. Null once deleted."
    )


class BriefOut(BriefListed):
    """One version of a campaign's brief. It is never changed; a new draft
    is a new version."""

    campaign: BriefCampaign
    latest: bool = Field(description="No newer version exists.")
    notice: str
    content: brief_job.Content
    source_reports: list[BriefSourceOut]
    referenced_behaviors: list[BriefBehaviorOut]
    tags: list[TagOut] = Field(description="The ID is what removing a tag takes.")


class BriefRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    report_ids: Annotated[
        list[Annotated[int, Field(ge=1, le=MAX_ID)]] | None,
        Field(min_length=1, max_length=MAX_SOURCES),
    ] = Field(
        default=None,
        description="Draft from these linked reports only. Left out: from all of them.",
    )


BRIEF_NOTICE = (
    "A brief is a model's outline, drafted from behaviors that are themselves a "
    "model's reading of untrusted reports. " + NOTICE
)


def _listed(brief: Brief, sources: int, behaviors: int) -> dict:
    return {
        "id": brief.id,
        "version": brief.version,
        "created_at": brief.created_at,
        "prompt_version": brief.prompt_version,
        "model_alias": brief.model_alias,
        "model_id": brief.model_id,
        "job_id": brief.job_id,
        "sources": sources,
        "behaviors": behaviors,
    }


_SOURCES = (
    select(func.count())
    .select_from(BriefSource)
    .where(BriefSource.brief_id == Brief.id)
    .scalar_subquery()
)
_BEHAVIORS = (
    select(func.count())
    .select_from(BriefBehavior)
    .where(BriefBehavior.brief_id == Brief.id)
    .scalar_subquery()
)


def _brief_tags(session: Session, brief_id: int) -> list[TagOut]:
    rows = session.scalars(
        select(Tag)
        .join(BriefTag, BriefTag.tag_id == Tag.id)
        .where(BriefTag.brief_id == brief_id)
        .order_by(Tag.key, Tag.value.nulls_first(), Tag.id)
    )
    return [TagOut.model_validate(row) for row in rows]


@router.get(
    "/campaigns/{campaign_id}/briefs",
    operation_id="list_campaign_briefs",
    tags=["briefs"],
    responses=errors.responses(404),
)
def list_campaign_briefs(
    campaign_id: RowId, session: SessionDep, principal: Reader
) -> list[BriefListed]:
    """Every version of a campaign's brief, newest first. A draft that is
    still running is not here: see the campaign's `latest_draft_job`."""
    campaign = _campaign(session, campaign_id)
    rows = session.execute(
        select(Brief, _SOURCES, _BEHAVIORS)
        .where(Brief.campaign_id == campaign.id)
        .order_by(Brief.version.desc())
    )
    return [BriefListed(**_listed(brief, *counts)) for brief, *counts in rows]


class TaggedBrief(BriefListed):
    campaign: BriefCampaign


@router.get(
    "/tags/{tag_id}/briefs",
    operation_id="list_tag_briefs",
    tags=["tags"],
    responses=errors.responses(404),
)
def list_tag_briefs(
    tag_id: RowId,
    session: SessionDep,
    principal: Reader,
    before: Before = None,
    limit: Limit = PAGE_SIZE,
) -> list[TaggedBrief]:
    """Briefs that carry a tag, newest first. `GET /tags` gives the tag's ID."""
    if session.get(Tag, tag_id) is None:
        raise errors.not_found("Tag")
    query = (
        select(Brief, EmulationCampaign.name, _SOURCES, _BEHAVIORS)
        .join(BriefTag, BriefTag.brief_id == Brief.id)
        .join(EmulationCampaign, EmulationCampaign.id == Brief.campaign_id)
        .where(BriefTag.tag_id == tag_id)
        .order_by(Brief.id.desc())
        .limit(limit)
    )
    if before is not None:
        query = query.where(Brief.id < before)
    return [
        TaggedBrief(
            **_listed(brief, *counts), campaign=BriefCampaign(id=brief.campaign_id, name=name)
        )
        for brief, name, *counts in session.execute(query)
    ]


@router.get(
    "/briefs/{brief_id}", operation_id="get_brief", tags=["briefs"], responses=errors.responses(404)
)
def get_brief(brief_id: RowId, session: SessionDep, principal: Reader) -> BriefOut:
    """A brief: the outline as drafted, the reports it was drafted from, and
    the behaviors its steps refer to as they are now.

    A step names behaviors by ID; `referenced_behaviors` has each one with
    its statement and citations, or says that it was deleted with its
    report or superseded by a new extraction.
    """
    brief = session.get(Brief, brief_id)
    if brief is None:
        raise errors.not_found("Brief")
    campaign = session.get(EmulationCampaign, brief.campaign_id)
    newest = session.scalar(select(func.max(Brief.version)).where(Brief.campaign_id == campaign.id))
    sources = session.scalars(
        select(BriefSource)
        .where(BriefSource.brief_id == brief.id)
        .order_by(BriefSource.report_id_snapshot)
    ).all()
    source_report = {source.id: source.report_id_snapshot for source in sources}
    references = session.scalars(
        select(BriefBehavior)
        .where(BriefBehavior.brief_id == brief.id)
        .order_by(BriefBehavior.behavior_id_snapshot)
    ).all()
    live = session.scalars(
        select(Behavior)
        .where(Behavior.id.in_([row.behavior_id for row in references if row.behavior_id]))
        .order_by(Behavior.id)
    ).all()
    served = dict(zip([row.id for row in live], behaviors_out(session, live), strict=True))
    current = set(
        session.scalars(
            select(Behavior.id)
            .join(Report, Report.active_extraction_id == Behavior.extraction_id)
            .where(Behavior.id.in_(served))
        )
    )
    return BriefOut(
        **_listed(brief, len(sources), len(references)),
        campaign=BriefCampaign(id=campaign.id, name=campaign.name),
        latest=brief.version == newest,
        notice=BRIEF_NOTICE,
        content=brief_job.Content.model_validate(brief.content),
        source_reports=[
            BriefSourceOut(
                report_id=source.report_id_snapshot,
                title=source.report_title,
                deleted=source.report_id is None,
            )
            for source in sources
        ],
        referenced_behaviors=[
            BriefBehaviorOut(
                behavior_id=row.behavior_id_snapshot,
                report_id=source_report[row.brief_source_id],
                deleted=row.behavior_id is None,
                superseded=row.behavior_id is not None and row.behavior_id not in current,
                behavior=served.get(row.behavior_id),
            )
            for row in references
        ],
        tags=_brief_tags(session, brief.id),
    )


@router.post(
    "/campaigns/{campaign_id}/briefs",
    operation_id="draft_brief",
    tags=["briefs"],
    status_code=202,
    responses=errors.responses(404, 409, 503),
)
def draft_brief(
    campaign_id: RowId,
    session: SessionDep,
    principal: Operator,
    body: Annotated[BriefRequest | None, Body()] = None,
) -> JobOut:
    """Draft a new version of the campaign's brief from its linked
    behaviors. Returns the drafting job.

    Only behaviors of published evidence are used; superseded links are
    left out. When the job succeeds the new version is in the campaign's
    list of briefs. A draft that repeats a domain, an IP address, a URL, or
    an email address is not kept: the job is tried again and then fails.
    One draft per campaign runs at a time.
    """
    # Held to the commit, so two requests cannot both find no draft running.
    campaign = _campaign(session, campaign_id, lock=True)
    linked = set(
        session.scalars(
            select(CampaignReport.report_id).where(CampaignReport.campaign_id == campaign.id)
        )
    )
    chosen = linked if body is None or body.report_ids is None else set(body.report_ids)
    if not chosen <= linked:
        raise errors.invalid("report_ids names a report that is not linked to the campaign.")
    usable = session.scalar(
        select(func.count()).select_from(
            brief_job.linked_behaviors(campaign.id, sorted(chosen)).subquery()
        )
    )
    if not usable:
        raise errors.conflict(
            "No behavior of published evidence is linked to the campaign in these reports."
        )
    if usable > brief_job.MAX_BEHAVIORS:
        raise errors.conflict(
            f"More than {brief_job.MAX_BEHAVIORS} behaviors are linked in these reports. "
            "Draft from fewer reports."
        )
    running = session.scalar(
        _draft_jobs(campaign.id).where(Job.state.in_(ACTIVE_JOB_STATES)).with_only_columns(Job.id)
    )
    if running is not None:
        raise errors.conflict("A brief is already being drafted for the campaign.")
    payload = {"campaign_id": campaign.id, "report_ids": sorted(chosen)}
    job = queue.enqueue(
        session, kind=JobKind.BRIEF_DRAFT, payload=payload, created_by=principal.prefix
    )
    audit.record(
        session,
        actor=principal.prefix,
        action="campaign.brief.draft",
        target_type="emulation_campaign",
        target_id=campaign.id,
        detail={"job_id": job.id, "report_ids": payload["report_ids"]},
    )
    session.commit()
    session.refresh(job)
    return JobOut.model_validate(job)


# Brief tags


@router.post(
    "/briefs/{brief_id}/tags",
    operation_id="add_brief_tag",
    tags=["tags"],
    responses=errors.responses(404),
)
def add_brief_tag(
    brief_id: RowId, body: TagIn, session: SessionDep, principal: Operator
) -> list[TagOut]:
    """Apply a tag to a brief, creating the tag if it is new. Returns the
    brief's tags. Applying a tag twice changes nothing."""
    if session.get(Brief, brief_id) is None:
        raise errors.not_found("Brief")
    tag_id = tag_for(session, body)
    applied = session.execute(
        insert(BriefTag)
        .values(brief_id=brief_id, tag_id=tag_id, applied_by_key_prefix=principal.prefix)
        .on_conflict_do_nothing()
        .returning(BriefTag.tag_id)
    ).first()
    if applied is not None:
        audit.record(
            session,
            actor=principal.prefix,
            action="brief.tag.add",
            target_type="brief",
            target_id=brief_id,
            detail={"tag_id": tag_id},
        )
    session.commit()
    return _brief_tags(session, brief_id)


@router.delete(
    "/briefs/{brief_id}/tags/{tag_id}",
    operation_id="remove_brief_tag",
    status_code=204,
    tags=["tags"],
    responses=errors.responses(404),
)
def remove_brief_tag(
    brief_id: RowId, tag_id: RowId, session: SessionDep, principal: Operator
) -> None:
    """Take a tag off a brief. The tag itself stays."""
    removed = session.execute(
        delete(BriefTag).where(BriefTag.brief_id == brief_id, BriefTag.tag_id == tag_id)
    )
    if not removed.rowcount:
        raise errors.not_found("Tag on this brief")
    audit.record(
        session,
        actor=principal.prefix,
        action="brief.tag.remove",
        target_type="brief",
        target_id=brief_id,
        detail={"tag_id": tag_id},
    )
    session.commit()
