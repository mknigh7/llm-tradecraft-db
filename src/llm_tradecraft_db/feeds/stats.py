"""What each feed brought in, week by week (design 6.12).

Counted from the feed items. A week starts on Monday, 00:00 UTC, and an
item belongs to the week it was found in. An article has one item,
whichever feed showed it first, so a feed that repeats another's articles
counts fewer than it shows.
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy import Date, cast, func, select
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.enums import FeedDecision, FeedItemState
from llm_tradecraft_db.db.models import FeedItem

# What became of an item, by its state. Every state has one outcome, so a
# week's outcomes add up to its items.
OUTCOMES = {
    FeedItemState.NEW: "waiting",
    FeedItemState.TRIAGING: "waiting",
    # The item that created a report is the ingested one (design 6.12).
    FeedItemState.INGESTED: "reports",
    FeedItemState.OUT_OF_SCOPE: "out_of_scope",
    FeedItemState.DUPLICATE: "duplicate",
    FeedItemState.SKIPPED: "skipped",
    FeedItemState.FAILED: "failed",
}
# How a report came to be made, by the item's decision.
MADE_BY = {
    FeedDecision.AUTO: "auto",
    FeedDecision.REVIEW: "review",
    FeedDecision.OPERATOR: "operator",
}


@dataclass
class Week:
    """One feed's items of one week."""

    week: date
    items: int = 0
    reports: int = 0
    # Of `reports`. A report whose item records no decision is in neither.
    auto: int = 0
    review: int = 0
    operator: int = 0
    out_of_scope: int = 0
    duplicate: int = 0
    skipped: int = 0
    failed: int = 0
    waiting: int = 0
    input_tokens: int = 0
    output_tokens: int = 0


def monday(now: datetime) -> datetime:
    """The start of the week `now` is in: Monday, 00:00 UTC."""
    today = now.astimezone(UTC).date()
    return datetime.combine(today - timedelta(days=today.weekday()), time.min, tzinfo=UTC)


def since(now: datetime, weeks: int) -> datetime:
    """The start of the first of `weeks` weeks, the last being the one `now` is in."""
    return monday(now) - timedelta(weeks=weeks - 1)


def weekly(
    session: Session, *, now: datetime, weeks: int, feed_id: int | None = None
) -> dict[int, list[Week]]:
    """For each feed, the weeks in which it found items, oldest first.

    Covers `weeks` whole weeks, the last being the one `now` is in. A feed
    or a week with no item is not listed.
    """
    # Truncated in UTC whatever the session's time zone is.
    week = cast(func.date_trunc("week", func.timezone("UTC", FeedItem.discovered_at)), Date)
    query = (
        select(
            FeedItem.feed_id,
            week,
            FeedItem.state,
            FeedItem.decision,
            func.count(),
            func.coalesce(func.sum(FeedItem.input_tokens), 0),
            func.coalesce(func.sum(FeedItem.output_tokens), 0),
        )
        .where(
            FeedItem.discovered_at >= since(now, weeks),
            FeedItem.discovered_at < monday(now) + timedelta(weeks=1),
        )
        .group_by(FeedItem.feed_id, week, FeedItem.state, FeedItem.decision)
        .order_by(FeedItem.feed_id, week)
    )
    if feed_id is not None:
        query = query.where(FeedItem.feed_id == feed_id)
    found: dict[int, list[Week]] = {}
    for feed, start, state, decision, items, input_tokens, output_tokens in session.execute(query):
        listed = found.setdefault(feed, [])
        if not listed or listed[-1].week != start:
            listed.append(Week(week=start))
        counted = listed[-1]
        counted.items += items
        counted.input_tokens += input_tokens
        counted.output_tokens += output_tokens
        outcome = OUTCOMES[FeedItemState(state)]
        setattr(counted, outcome, getattr(counted, outcome) + items)
        if outcome == "reports" and decision in MADE_BY:
            made_by = MADE_BY[FeedDecision(decision)]
            setattr(counted, made_by, getattr(counted, made_by) + items)
    return found
