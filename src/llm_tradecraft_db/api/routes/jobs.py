"""Job status, and the operator's cancel and retry (design 6.9)."""

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from llm_tradecraft_db.api import errors
from llm_tradecraft_db.api.deps import (
    MAX_ID,
    AuthenticatedRoute,
    Operator,
    RowId,
    SessionDep,
    Submitter,
)
from llm_tradecraft_db.api.params import PAGE_SIZE, Before, Limit
from llm_tradecraft_db.db.enums import JobKind, JobState
from llm_tradecraft_db.db.models import Job
from llm_tradecraft_db.jobs import queue

router = APIRouter(
    tags=["jobs"],
    route_class=AuthenticatedRoute,
    responses=errors.responses(401, 403, 422, 429),
)

# How long cancel and retry wait for the job's row. A worker holds it for
# the moment in which it stores a job's results.
LOCK_WAIT_SECONDS = 5.0


class ImportSummary(BaseModel):
    """What an ATT&CK import stored. An import can succeed and still leave
    entities or aliases out; the warnings say which."""

    techniques: int
    entities_seeded: bool = Field(
        description="False when a newer release was already imported: entities come from "
        "the newest release only, so this import left them as they were."
    )
    entities_created: int | None = Field(description="Null when entities were not seeded.")
    entities_updated: int | None
    aliases_added: int | None
    aliases_removed: int | None
    warnings_total: int
    warnings: list[str] = Field(
        description="What the import skipped or changed that an operator may need to know, "
        "one line each, naming entities and aliases. The first 100; `warnings_total` counts all."
    )


class JobOut(BaseModel):
    """A job's status. Its parameters and run metadata are internal and left
    out, but for the release, campaign or feed item it works on and an import's
    summary."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    kind: JobKind
    state: JobState
    report_id: int | None
    attack_version: str | None = Field(
        description="For an ATT&CK import or remap: the release it works on. Null for other kinds."
    )
    campaign_id: int | None = Field(
        description="For a brief draft: the campaign it is for. Null for other kinds."
    )
    feed_item_id: int | None = Field(
        description="For a feed triage: the feed item it judges, which is what "
        "`POST /feed-items/{id}/retriage` takes; retrying the job itself is refused. "
        "The item is deleted with its feed. Null for other kinds."
    )
    import_summary: ImportSummary | None = Field(
        description="For an ATT&CK import that succeeded: what it stored and its warnings. "
        "Null for other kinds and other states."
    )
    attempts: int = Field(description="Attempts started, the current one included.")
    error: str | None = Field(
        description="The latest failure. A queued job that has one is waiting to be retried."
    )
    created_at: datetime
    run_after: datetime = Field(description="A queued job is not started before this time.")
    started_at: datetime | None = Field(description="When the latest attempt started.")
    heartbeat_at: datetime | None = Field(
        description="When the worker last reported on a running job."
    )
    finished_at: datetime | None


@router.get("/jobs", operation_id="list_jobs")
def list_jobs(
    session: SessionDep,
    principal: Operator,
    state: JobState | None = None,
    kind: JobKind | None = None,
    report_id: Annotated[int | None, Query(ge=1, le=MAX_ID)] = None,
    before: Before = None,
    limit: Limit = PAGE_SIZE,
) -> list[JobOut]:
    """Jobs, newest first. Page by passing the last ID seen as `before`."""
    query = select(Job).order_by(Job.id.desc()).limit(limit)
    if state is not None:
        query = query.where(Job.state == state)
    if kind is not None:
        query = query.where(Job.kind == kind)
    if report_id is not None:
        query = query.where(Job.report_id == report_id)
    if before is not None:
        query = query.where(Job.id < before)
    return [JobOut.model_validate(job) for job in session.scalars(query)]


@router.get("/jobs/{job_id}", operation_id="get_job", responses=errors.responses(404))
def get_job(job_id: RowId, session: SessionDep, principal: Submitter) -> JobOut:
    """Job status. A job is deleted with its report, after which this is not found."""
    job = session.get(Job, job_id)
    if job is None:
        raise errors.not_found("Job")
    return JobOut.model_validate(job)


@router.post(
    "/jobs/{job_id}/cancel", operation_id="cancel_job", responses=errors.responses(404, 409, 503)
)
def cancel_job(job_id: RowId, session: SessionDep, principal: Operator) -> JobOut:
    """Cancel a queued or running job.

    A running job stops within a few seconds and stores nothing. A report
    that was waiting on the job becomes `failed` until the job is retried.
    Cancelling a cancelled job succeeds and changes nothing; a job that has
    already finished cannot be cancelled.
    """
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    try:
        job = queue.cancel(session, job_id, actor=principal.prefix)
    except queue.JobConflict as conflict:
        raise errors.conflict(str(conflict)) from None
    if job is None:
        raise errors.not_found("Job")
    session.commit()
    session.refresh(job)
    return JobOut.model_validate(job)


@router.post(
    "/jobs/{job_id}/retry",
    operation_id="retry_job",
    status_code=202,
    responses=errors.responses(404, 409, 503),
)
def retry_job(job_id: RowId, session: SessionDep, principal: Operator) -> JobOut:
    """Queue a new job that repeats a failed or cancelled one. Returns the new job.

    The old job stays as a record. For a report's job, it must be the
    report's latest, and a `failed` report goes back to being processed.
    Repeating this request queues the work again. A feed triage is not
    retried here (409): its `feed_item_id` is judged again with
    `POST /feed-items/{id}/retriage`.
    """
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    try:
        job = queue.retry(session, job_id, actor=principal.prefix)
    except queue.JobConflict as conflict:
        raise errors.conflict(str(conflict)) from None
    if job is None:
        raise errors.not_found("Job")
    session.commit()
    session.refresh(job)
    return JobOut.model_validate(job)
