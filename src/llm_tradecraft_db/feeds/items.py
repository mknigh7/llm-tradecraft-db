"""What an operator does to one feed item, and how an article is found
among the reports (design 6.12).

Each function works inside the caller's transaction and never commits.
Lock order: a URL lock, then the item's row. `retriage` takes the tick's
advisory lock before the item's row, as the tick does.
"""

from collections.abc import Iterable

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from llm_tradecraft_db import audit
from llm_tradecraft_db.config import get_settings
from llm_tradecraft_db.db.enums import FeedDecision, FeedItemState, JobKind
from llm_tradecraft_db.db.models import FeedItem, Job, Report
from llm_tradecraft_db.db.models.intake import ACTIVE_JOB_STATES
from llm_tradecraft_db.feeds.tick import TICK_LOCK
from llm_tradecraft_db.ingest import intake, urls
from llm_tradecraft_db.jobs import queue

# The states an operator can move an item on from.
SETTLED = (FeedItemState.OUT_OF_SCOPE, FeedItemState.FAILED)


class ItemConflict(Exception):
    """The item's state does not allow the action; the message is for the operator."""


def find_report(session: Session, addresses: Iterable[str | None]) -> int | None:
    """The oldest report made from one of the normalized addresses, by the
    address it was submitted with or the one its content came from."""
    wanted = sorted({address for address in addresses if address is not None})
    if not wanted:
        return None
    return session.scalar(
        select(Report.id)
        .where(or_(Report.normalized_url.in_(wanted), Report.normalized_source_url.in_(wanted)))
        .order_by(Report.id)
        .limit(1)
    )


def _lock(session: Session, item_id: int) -> FeedItem | None:
    return session.scalar(
        select(FeedItem)
        .where(FeedItem.id == item_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


def retriage(
    session: Session, item_id: int, *, actor: str, limit: int | None = None
) -> tuple[FeedItem, Job] | None:
    """Have a failed or rejected item judged again, by a new job.

    None if there is no such item. The old job stays as history. This, not
    `queue.retry`, is how a triage is tried again: the item has to point at
    the job that judges it. Refused while as many triage jobs are queued or
    running as may be at once: `limit`, or `FEED_TRIAGE_MAX_IN_FLIGHT` when
    none is given.
    """
    # Held to the end of the transaction, so that counting the jobs in
    # flight and adding one is a single step: two requests, or a request
    # and a tick, cannot both take the last place. A tick that finds the
    # lock held skips its pass.
    session.execute(select(func.pg_advisory_xact_lock(TICK_LOCK)))
    item = _lock(session, item_id)
    if item is None:
        return None
    if item.state not in SETTLED:
        raise ItemConflict(
            f"Only a failed or out-of-scope item can be judged again; this one is {item.state}."
        )
    # The daily budget never refuses an operator, but no more triage jobs
    # are queued or running at once than the tick itself would allow.
    if limit is None:
        limit = get_settings().feed_triage_max_in_flight
    in_flight = session.scalar(
        select(func.count()).where(
            Job.kind == JobKind.FEED_TRIAGE, Job.state.in_(ACTIVE_JOB_STATES)
        )
    )
    if in_flight >= limit:
        raise ItemConflict(
            f"{in_flight} triage jobs are queued or running, the most allowed at once "
            "(FEED_TRIAGE_MAX_IN_FLIGHT). Try again when one has finished."
        )
    try:
        job = queue.enqueue(
            session,
            kind=JobKind.FEED_TRIAGE,
            payload={"feed_item_id": item.id},
            created_by=actor,
        )
    except queue.ActiveJobExists:
        raise ItemConflict("The item already has a queued or running triage job.") from None
    was = item.state
    item.state = FeedItemState.TRIAGING
    item.triage_job_id = job.id
    item.decision = None
    item.error = None
    audit.record(
        session,
        actor=actor,
        action="feed_item.retriage",
        target_type="feed_item",
        target_id=item.id,
        detail={"was": was, "job_id": job.id},
    )
    return item, job


def submit(session: Session, item_id: int, *, actor: str) -> tuple[FeedItem, Job | None] | None:
    """Make a report of an item that triage left out or failed on.

    None if there is no such item. If its article is a report already, the
    item becomes a duplicate of that report and the job returned is None.
    Otherwise a report is created from the item's link with an ingest job,
    as a URL submission creates one, and waits for an operator's review.
    """
    address = session.scalar(select(FeedItem.normalized_url).where(FeedItem.id == item_id))
    if address is None:
        return None
    urls.lock(session, [address])
    item = _lock(session, item_id)
    if item is None:
        return None
    if item.state not in SETTLED or item.report_id is not None:
        raise ItemConflict(
            "Only a failed or out-of-scope item with no report can be submitted; "
            f"this one is {item.state}."
        )
    was = item.state
    item.decision = FeedDecision.OPERATOR
    item.error = None
    existing = find_report(session, [item.normalized_url])
    if existing is not None:
        item.state = FeedItemState.DUPLICATE
        item.report_id = existing
        job = None
    else:
        report, job = intake.create(
            session,
            actor=actor,
            operation="feed_submit",
            build=lambda _: Report(source_url=item.link, normalized_source_url=item.normalized_url),
            detail={"feed_item_id": item.id},
        )
        item.state = FeedItemState.INGESTED
        item.report_id = report.id
    audit.record(
        session,
        actor=actor,
        action="feed_item.submit",
        target_type="feed_item",
        target_id=item.id,
        detail={"was": was, "report_id": item.report_id, "duplicate": job is None},
    )
    return item, job
