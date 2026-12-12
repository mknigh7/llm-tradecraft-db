"""Every change to a `job` row (design 6.9).

The functions work inside the caller's transaction and never commit.

Two rules hold throughout. A write made for a claim applies only while the
job is running under that claim's `lease_token`, so a worker whose job was
reclaimed or cancelled can change nothing. And a transaction that touches a
report and its job locks the report first: deleting a report locks it and
then its jobs, so the opposite order could deadlock.
"""

import random
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import timedelta
from typing import Any

from sqlalchemy import func, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from llm_tradecraft_db import audit
from llm_tradecraft_db.config import Settings
from llm_tradecraft_db.db.enums import FeedItemState, JobKind, JobState, ReportState
from llm_tradecraft_db.db.models import FeedItem, Job, Report
from llm_tradecraft_db.db.models.intake import ACTIVE_JOB_STATES, REPORTLESS_JOB_KINDS
from llm_tradecraft_db.jobs.failures import FailureCode, error_text

# The state a failed report returns to when a job of this kind is retried:
# the one it was in while that kind ran (design 6.1).
PROCESSING_STATE = {
    JobKind.INGEST: ReportState.INGESTING,
    JobKind.FIGURE_CAPTURE: ReportState.CAPTURING_FIGURES,
}


class LeaseLost(Exception):
    """The job is no longer running under this claim. Nothing may be written for it."""


class ActiveJobExists(Exception):
    """The report, the feed or the feed item already has a queued or running job."""


# The partial unique indexes that allow one active job: per report, per
# feed for a poll, and per feed item for a triage.
ACTIVE_JOB_INDEXES = frozenset(
    {"uq_job_report_active", "uq_job_feed_poll_active", "uq_job_feed_triage_active"}
)
_BACKFILL_LOCK = 4_815_162_343


class JobConflict(Exception):
    """The job's state does not allow the action; the message is for the caller."""


@dataclass(frozen=True)
class Claim:
    """One worker's hold on one job, from a claim until its outcome."""

    job_id: int
    lease_token: int
    kind: JobKind
    report_id: int | None
    attempts: int
    payload: dict[str, Any]


@dataclass(frozen=True)
class NextJob:
    kind: JobKind
    payload: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class Outcome:
    """What a successful job changes besides its own results."""

    # The state the report moves to. A stage that hands over to an operator
    # sets the waiting state here and queues nothing.
    report_state: ReportState | None = None
    # Queued in the transaction that marks this job succeeded.
    next_job: NextJob | None = None


def bound_waits(session: Session, seconds: float) -> None:
    """Give up on a lock, in this transaction, after this long."""
    session.execute(
        text("SELECT set_config('lock_timeout', :value, true)"),
        {"value": f"{max(1, int(seconds * 1000))}ms"},
    )


def backfill_active(session: Session) -> bool:
    """Serialize starts and retries until commit. A batch hands off to its
    successor in one transaction, so no gap is visible between batches."""
    session.execute(select(func.pg_advisory_xact_lock(_BACKFILL_LOCK)))
    return (
        session.scalar(
            select(Job.id).where(
                Job.kind == JobKind.EMBEDDING_BACKFILL, Job.state.in_(ACTIVE_JOB_STATES)
            )
        )
        is not None
    )


def enqueue(
    session: Session,
    *,
    kind: JobKind,
    payload: dict[str, Any] | None = None,
    report_id: int | None = None,
    created_by: str | None = None,
) -> Job:
    """Add a queued job. The caller holds the report's row lock, if there is a report."""
    if (report_id is None) != (kind in REPORTLESS_JOB_KINDS):
        raise ValueError(f"a {kind} job {'has no' if report_id else 'needs a'} report")
    job = Job(
        kind=kind, payload=payload or {}, report_id=report_id, created_by_key_prefix=created_by
    )
    try:
        with session.begin_nested():
            session.add(job)
            session.flush()
    except IntegrityError as error:
        diagnostics = getattr(error.orig, "diag", None)
        if getattr(diagnostics, "constraint_name", None) in ACTIVE_JOB_INDEXES:
            raise ActiveJobExists from None
        raise
    return job


def claim(session: Session, *, worker: str, kinds: Sequence[JobKind]) -> Claim | None:
    """Take the oldest job that is due, or return None. Commit before working on it."""
    due = (
        select(Job.id)
        .where(Job.state == JobState.QUEUED, Job.run_after <= func.now(), Job.kind.in_(kinds))
        .order_by(Job.run_after, Job.id)
        .limit(1)
        .with_for_update(skip_locked=True)
        .scalar_subquery()
    )
    row = session.execute(
        update(Job)
        .where(Job.id == due)
        .values(
            state=JobState.RUNNING,
            attempts=Job.attempts + 1,
            lease_token=Job.lease_token + 1,
            claimed_by=worker,
            started_at=func.now(),
            heartbeat_at=func.now(),
            finished_at=None,
            run_metadata={},
        )
        .returning(Job.id, Job.lease_token, Job.kind, Job.report_id, Job.attempts, Job.payload)
    ).one_or_none()
    if row is None:
        return None
    return Claim(
        job_id=row.id,
        lease_token=row.lease_token,
        kind=JobKind(row.kind),
        report_id=row.report_id,
        attempts=row.attempts,
        payload=row.payload,
    )


def heartbeat(session: Session, claim: Claim) -> bool:
    """Extend the lease. False means the claim is lost."""
    result = session.execute(
        update(Job)
        .where(
            Job.id == claim.job_id,
            Job.state == JobState.RUNNING,
            Job.lease_token == claim.lease_token,
        )
        .values(heartbeat_at=func.now())
    )
    return result.rowcount == 1


def _lock_report(session: Session, report_id: int | None) -> bool:
    """Lock the job's report, if it has one. False means the report is gone."""
    if report_id is None:
        return True
    return (
        session.scalar(select(Report.id).where(Report.id == report_id).with_for_update())
        is not None
    )


def fence(session: Session, claim: Claim) -> Job:
    """Lock the job for this claim's outcome, or raise LeaseLost.

    Call it before anything else is written in the transaction. Everything
    written after it commits only if the claim still held at this point.
    """
    if not _lock_report(session, claim.report_id):
        raise LeaseLost
    job = session.scalar(
        select(Job)
        .where(
            Job.id == claim.job_id,
            Job.state == JobState.RUNNING,
            Job.lease_token == claim.lease_token,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if job is None:
        raise LeaseLost
    return job


def succeed(session: Session, job: Job, outcome: Outcome, metadata: dict[str, Any]) -> Job | None:
    """Mark a fenced job succeeded and apply its outcome. Returns the next job, if any."""
    job.state = JobState.SUCCEEDED
    job.finished_at = func.now()
    job.error = None
    job.run_metadata = metadata
    if outcome.report_state is not None and job.report_id is not None:
        report = session.get(Report, job.report_id, populate_existing=True)
        report.state = outcome.report_state
    # This job stops being the report's active one before the next is
    # inserted; the index on active jobs allows one.
    session.flush()
    if outcome.next_job is None:
        return None
    following = outcome.next_job
    return enqueue(
        session,
        kind=following.kind,
        payload=following.payload,
        report_id=None if following.kind in REPORTLESS_JOB_KINDS else job.report_id,
        created_by=job.created_by_key_prefix,
    )


def _block_dependents(session: Session, job: Job, code: FailureCode) -> None:
    """A terminal failure or cancellation leaves its item or report waiting on a retry.

    Not a `ready` report: jobs on one are re-extraction and remapping, and
    it keeps serving the evidence it had.
    """
    if job.kind == JobKind.FEED_TRIAGE:
        # Operators can ask for triage even when the scheduler is stopped.
        # Only the item still waiting on this job follows it into failure.
        session.execute(
            update(FeedItem)
            .where(FeedItem.triage_job_id == job.id, FeedItem.state == FeedItemState.TRIAGING)
            .values(state=FeedItemState.FAILED, error=error_text(code))
        )
        return
    if job.report_id is None:
        return
    report = session.get(Report, job.report_id, populate_existing=True)
    if report.state != ReportState.READY:
        report.state = ReportState.FAILED


def fail(
    session: Session, job: Job, code: FailureCode, metadata: dict[str, Any] | None = None
) -> None:
    """End a locked job as failed."""
    job.state = JobState.FAILED
    job.finished_at = func.now()
    job.error = error_text(code)
    job.run_metadata = metadata or {}
    _block_dependents(session, job, code)


def retry_or_fail(
    session: Session,
    job: Job,
    code: FailureCode,
    *,
    max_attempts: int,
    delay: float,
    metadata: dict[str, Any] | None = None,
) -> None:
    """Queue a locked job again after `delay` seconds, or fail it if its attempts are used up."""
    if job.attempts >= max_attempts:
        fail(session, job, code, metadata)
        return
    job.state = JobState.QUEUED
    job.run_after = func.now() + timedelta(seconds=delay)
    job.error = error_text(code)
    job.run_metadata = metadata or {}
    job.claimed_by = None
    job.heartbeat_at = None


def release(session: Session, job: Job) -> None:
    """Hand a fenced job back at a graceful stop, without charging the attempt."""
    job.state = JobState.QUEUED
    job.attempts = max(job.attempts - 1, 0)
    job.run_after = func.now()
    job.claimed_by = None
    job.heartbeat_at = None


def backoff(settings: Settings, attempts: int, requested: float | None = None) -> float:
    """Seconds to wait before the next attempt."""
    if requested is not None:
        # A wait the provider asked for is not shortened by jitter.
        return min(requested, settings.job_retry_max_requested_seconds)
    delay = settings.job_retry_base_seconds * 2 ** max(attempts - 1, 0)
    return min(delay, settings.job_retry_cap_seconds) * random.uniform(0.75, 1.0)


def stale_claims(
    session: Session, *, kinds: Sequence[JobKind], lease_seconds: float, limit: int
) -> list[Claim]:
    """Running jobs whose heartbeat is older than the lease. Takes no locks.

    Being listed only makes a job a candidate: `lock_stale` decides.
    """
    rows = session.execute(
        select(Job.id, Job.lease_token, Job.kind, Job.report_id, Job.attempts)
        .where(
            Job.state == JobState.RUNNING,
            Job.kind.in_(kinds),
            Job.heartbeat_at < func.now() - timedelta(seconds=lease_seconds),
        )
        .order_by(Job.heartbeat_at)
        .limit(limit)
    ).all()
    return [
        Claim(row.id, row.lease_token, JobKind(row.kind), row.report_id, row.attempts, {})
        for row in rows
    ]


def lock_stale(session: Session, claim: Claim, *, lease_seconds: float) -> Job | None:
    """Lock a stale job to revoke its claim, or return None if it is not stale now.

    The job is checked again under the lock: it may have heartbeated,
    finished, or been reclaimed since it was listed. A row that is locked,
    by a heartbeat or an outcome being written, is skipped.
    """
    if not _lock_report(session, claim.report_id):
        return None
    return session.scalar(
        select(Job)
        .where(
            Job.id == claim.job_id,
            Job.state == JobState.RUNNING,
            Job.lease_token == claim.lease_token,
            Job.heartbeat_at < func.now() - timedelta(seconds=lease_seconds),
        )
        .with_for_update(skip_locked=True)
        .execution_options(populate_existing=True)
    )


def _lock_for_action(session: Session, job_id: int) -> Job | None:
    """Lock a job, and its report first, for an operator's action."""
    report_id = session.execute(select(Job.report_id).where(Job.id == job_id)).one_or_none()
    if report_id is None or not _lock_report(session, report_id[0]):
        return None
    return session.scalar(
        select(Job)
        .where(Job.id == job_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


def cancel(session: Session, job_id: int, *, actor: str) -> Job | None:
    """Cancel a queued or running job. Returns None if there is no such job.

    A running job's worker finds out at its next heartbeat and stops the
    work; until then the work continues but can store nothing. Cancelling a
    cancelled job changes nothing. A job that already finished raises
    JobConflict: what it stored stays.
    """
    job = _lock_for_action(session, job_id)
    if job is None or job.state == JobState.CANCELLED:
        return job
    if job.state not in ACTIVE_JOB_STATES:
        raise JobConflict("The job has already finished.")
    previous = job.state
    job.state = JobState.CANCELLED
    job.finished_at = func.now()
    _block_dependents(session, job, FailureCode.CANCELLED)
    audit.record(
        session,
        actor=actor,
        action="job.cancel",
        target_type="job",
        target_id=job.id,
        detail={"kind": job.kind, "was": previous},
    )
    return job


def retry(session: Session, job_id: int, *, actor: str) -> Job | None:
    """Queue a new job with a failed or cancelled job's kind and payload.

    Returns the new job, or None if there is no such job. The old row stays
    as history. For a report's job, it must be the report's latest and the
    report must be waiting on it.
    """
    old = _lock_for_action(session, job_id)
    if old is None:
        return None
    if old.state not in (JobState.FAILED, JobState.CANCELLED):
        raise JobConflict("Only a failed or cancelled job can be retried.")
    kind = JobKind(old.kind)
    if kind == JobKind.EMBEDDING_BACKFILL and backfill_active(session):
        raise JobConflict("A backfill is already queued or running.")
    if kind == JobKind.FEED_TRIAGE:
        # The item points at the job that judges it. A copy of the job
        # would leave it pointing at this one, and failed again.
        raise JobConflict(
            "A feed triage job is not retried by itself. Have its feed item judged "
            "again instead: `POST /feed-items/{id}/retriage`, or "
            "`llm-tradecraft-admin feeds retriage ID`."
        )
    if old.report_id is not None:
        latest = session.scalar(select(func.max(Job.id)).where(Job.report_id == old.report_id))
        if latest != old.id:
            raise JobConflict("The report has a newer job; retry that one.")
        report = session.get(Report, old.report_id, populate_existing=True)
        if report.state == ReportState.FAILED:
            state = PROCESSING_STATE.get(kind, ReportState.ENRICHING)
            confirmed = session.scalar(
                select(Report.confirmed_markdown.is_not(None)).where(Report.id == report.id)
            )
            if state != ReportState.INGESTING and not confirmed:
                raise JobConflict("The report's text is not confirmed, so this stage cannot run.")
            report.state = state
        elif report.state != ReportState.READY:
            raise JobConflict("The report is not waiting on a retry.")
    try:
        new = enqueue(
            session,
            kind=kind,
            payload=dict(old.payload),
            report_id=old.report_id,
            created_by=actor,
        )
    except ActiveJobExists:
        raise JobConflict(
            "The report already has a queued or running job."
            if old.report_id is not None
            else "A job for the same feed is already queued or running."
        ) from None
    audit.record(
        session,
        actor=actor,
        action="job.retry",
        target_type="job",
        target_id=new.id,
        detail={"kind": new.kind, "retry_of": old.id},
    )
    return new
