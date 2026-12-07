"""The scheduler's pass (design 6.12): quick, one at a time, and without a
fetch or a model call. It only queues the jobs the worker then runs:

1. a poll for each enabled feed that is due;
2. triage jobs for new items, within the daily budget and the in-flight limit;
3. it marks an item failed when its triage job failed or was cancelled.

Lock order: the tick takes its advisory lock, then locks feed rows and
item rows that nothing else holds, and inserts jobs. It never locks an
existing job row and never takes a URL lock.
"""

from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, aliased

from llm_tradecraft_db.audit import FEED_ACTOR
from llm_tradecraft_db.config import Settings
from llm_tradecraft_db.db.enums import FeedItemState, JobKind, JobState
from llm_tradecraft_db.db.models import Feed, FeedItem, Job
from llm_tradecraft_db.db.models.intake import ACTIVE_JOB_STATES
from llm_tradecraft_db.jobs import queue
from llm_tradecraft_db.jobs.failures import FailureCode, error_text

# Key of the advisory lock that lets one tick run at a time. An operator's
# retriage takes it too (`items.retriage`): both count the triage jobs in
# flight before they add one.
TICK_LOCK = 4_715_002


@dataclass
class TickResult:
    # `feeds_enabled` is off: nothing was read and nothing queued.
    disabled: bool = False
    # Another tick was running.
    skipped: bool = False
    polls: int = 0
    # Triage jobs queued for new items.
    triage: int = 0
    # Items marked failed because their triage job failed or was cancelled.
    failed: int = 0


def _queue_polls(session: Session) -> int:
    """A poll for every enabled feed that is due and has none queued or running."""
    due = session.scalars(
        select(Feed)
        .where(Feed.enabled, or_(Feed.next_poll_at.is_(None), Feed.next_poll_at <= func.now()))
        .order_by(Feed.next_poll_at.nulls_first(), Feed.id)
        # A feed whose row is locked is having a poll stored right now.
        .with_for_update(skip_locked=True)
    ).all()
    queued = 0
    for feed in due:
        try:
            queue.enqueue(
                session,
                kind=JobKind.FEED_POLL,
                payload={"feed_id": feed.id},
                created_by=FEED_ACTOR,
            )
        except queue.ActiveJobExists:
            continue
        # Moved forward now, so a feed that fails waits a full interval too.
        feed.next_poll_at = func.now() + timedelta(minutes=feed.poll_minutes)
        queued += 1
    return queued


def _fail_items(session: Session) -> int:
    """An item whose triage job failed or was cancelled is `failed`, with
    the job's code, so that an operator can move it on. The job's row is
    read, not locked."""
    job = aliased(Job)
    rows = session.execute(
        select(FeedItem, job.state, job.error)
        .outerjoin(job, job.id == FeedItem.triage_job_id)
        .where(
            FeedItem.state == FeedItemState.TRIAGING,
            or_(job.id.is_(None), job.state.in_((JobState.FAILED, JobState.CANCELLED))),
        )
        .order_by(FeedItem.id)
        .with_for_update(of=FeedItem, skip_locked=True)
    ).all()
    for item, state, error in rows:
        item.state = FeedItemState.FAILED
        if state == JobState.FAILED and error:
            item.error = error
        else:
            # Cancelled, or the job's row is gone.
            code = FailureCode.CANCELLED if state == JobState.CANCELLED else FailureCode.INTERNAL
            item.error = error_text(code)
    return len(rows)


def _hand_out(session: Session, settings: Settings) -> int:
    """Triage jobs for new items, newest first, within the budget of a day
    and the number that may be queued or running at once."""
    triage = Job.kind == JobKind.FEED_TRIAGE
    in_a_day = session.scalar(
        select(func.count()).where(triage, Job.created_at > func.now() - timedelta(hours=24))
    )
    in_flight = session.scalar(select(func.count()).where(triage, Job.state.in_(ACTIVE_JOB_STATES)))
    room = min(
        settings.feed_triage_daily_limit - in_a_day,
        settings.feed_triage_max_in_flight - in_flight,
    )
    if room <= 0:
        return 0
    items = session.scalars(
        select(FeedItem)
        .where(FeedItem.state == FeedItemState.NEW)
        .order_by(FeedItem.published_at.desc().nulls_last(), FeedItem.id)
        .limit(room)
        .with_for_update(skip_locked=True)
    ).all()
    queued = 0
    for item in items:
        try:
            job = queue.enqueue(
                session,
                kind=JobKind.FEED_TRIAGE,
                payload={"feed_item_id": item.id},
                created_by=FEED_ACTOR,
            )
        except queue.ActiveJobExists:
            continue
        item.state = FeedItemState.TRIAGING
        item.triage_job_id = job.id
        item.error = None
        queued += 1
    return queued


def tick(session: Session, settings: Settings) -> TickResult:
    """One pass, in the caller's transaction. The caller commits."""
    if not settings.feeds_enabled:
        return TickResult(disabled=True)
    if not session.scalar(select(func.pg_try_advisory_xact_lock(TICK_LOCK))):
        return TickResult(skipped=True)
    polls = _queue_polls(session)
    # Failed items first: they free no budget, but the order keeps an item
    # from being counted as in flight and failed in one pass.
    failed = _fail_items(session)
    return TickResult(polls=polls, triage=_hand_out(session, settings), failed=failed)
