"""What each feed brought in, by week (design 6.12, `feeds/stats.py`)."""

from dataclasses import asdict
from datetime import UTC, date, datetime, timedelta, timezone
from itertools import count

from sqlalchemy import text
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.models import Feed, FeedItem
from llm_tradecraft_db.feeds import stats

# A Wednesday. Its week starts on Monday the 16th.
NOW = datetime(2026, 11, 18, 12, 0, tzinfo=UTC)
MONDAY = datetime(2026, 11, 16, tzinfo=UTC)
SECOND = timedelta(seconds=1)
_numbers = count()


def feed(session: Session, name: str = "Vendor") -> int:
    made = Feed(name=name, url=f"https://{name.lower()}.example/feed.xml", kind="primary")
    session.add(made)
    session.flush()
    return made.id


def item(session: Session, feed_id: int, found: datetime, **columns: object) -> None:
    number = next(_numbers)
    link = f"https://vendor.example/blog/{feed_id}-{number}"
    session.add(
        FeedItem(
            feed_id=feed_id,
            guid=str(number),
            link=link,
            normalized_url=link,
            discovered_at=found,
            **columns,
        )
    )
    session.flush()


def counts(week: stats.Week) -> dict:
    """The counts of a week that are not zero."""
    return {name: value for name, value in asdict(week).items() if value and name != "week"}


def test_a_week_starts_on_monday_in_utc() -> None:
    assert stats.monday(NOW) == MONDAY
    assert stats.monday(MONDAY) == MONDAY
    assert stats.monday(MONDAY - SECOND) == MONDAY - timedelta(weeks=1)
    # Half past midnight on Monday in UTC, said as Sunday afternoon further west.
    west = (MONDAY + timedelta(minutes=30)).astimezone(timezone(timedelta(hours=-8)))
    assert (west.weekday(), stats.monday(west)) == (6, MONDAY)
    assert stats.since(NOW, 1) == MONDAY
    assert stats.since(NOW, 13) == datetime(2026, 8, 24, tzinfo=UTC)


def test_an_item_counts_in_the_week_it_was_found_whatever_the_sessions_time_zone(
    session: Session,
) -> None:
    feed_id = feed(session)
    item(session, feed_id, MONDAY - SECOND)
    item(session, feed_id, MONDAY)
    item(session, feed_id, MONDAY + timedelta(days=7) - SECOND)
    # Next week's, which a clock that runs ahead could have written.
    item(session, feed_id, MONDAY + timedelta(days=7))
    session.execute(text("SET LOCAL TIME ZONE 'America/Los_Angeles'"))
    for now in (MONDAY, NOW, MONDAY + timedelta(days=7) - SECOND):
        (week,) = stats.weekly(session, now=now, weeks=1)[feed_id]
        assert (week.week, week.items) == (date(2026, 11, 16), 2)
    before, this = stats.weekly(session, now=NOW, weeks=2)[feed_id]
    assert (before.week, before.items) == (date(2026, 11, 9), 1)
    assert (this.week, this.items) == (date(2026, 11, 16), 2)
    # A second earlier it was the week before, and that week had one item.
    (week,) = stats.weekly(session, now=MONDAY - SECOND, weeks=1)[feed_id]
    assert (week.week, week.items) == (date(2026, 11, 9), 1)


def test_every_item_has_one_outcome(session: Session) -> None:
    feed_id = feed(session)
    found = MONDAY + timedelta(days=1)
    for columns in (
        {"state": "new"},
        {"state": "triaging"},
        {"state": "ingested", "decision": "auto", "input_tokens": 100, "output_tokens": 20},
        {"state": "ingested", "decision": "auto", "input_tokens": 50, "output_tokens": 5},
        {"state": "ingested", "decision": "review", "input_tokens": 1, "output_tokens": 1},
        {"state": "ingested", "decision": "operator"},
        # A report with no decision recorded is a report all the same.
        {"state": "ingested"},
        {"state": "out_of_scope", "decision": "reject", "input_tokens": 10, "output_tokens": 2},
        # Left out because the review queue is off.
        {"state": "out_of_scope", "decision": "review"},
        # An operator submitted it, and its article was a report already.
        {"state": "duplicate", "decision": "operator"},
        {"state": "duplicate"},
        {"state": "skipped"},
        {"state": "failed"},
    ):
        item(session, feed_id, found, **columns)
    (week,) = stats.weekly(session, now=NOW, weeks=13)[feed_id]
    assert counts(week) == {
        "items": 13,
        "reports": 5,
        "auto": 2,
        "review": 1,
        "operator": 1,
        "out_of_scope": 2,
        "duplicate": 2,
        "skipped": 1,
        "failed": 1,
        "waiting": 2,
        "input_tokens": 161,
        "output_tokens": 28,
    }
    outcomes = ("reports", "out_of_scope", "duplicate", "skipped", "failed", "waiting")
    assert sum(getattr(week, name) for name in outcomes) == week.items


def test_feeds_and_weeks_are_listed_apart_and_only_where_items_are(session: Session) -> None:
    vendor, news, quiet = feed(session), feed(session, "News"), feed(session, "Quiet")
    item(session, vendor, MONDAY - timedelta(weeks=12), state="ingested", decision="review")
    item(session, vendor, MONDAY - timedelta(weeks=3, days=-2), state="skipped")
    item(session, vendor, NOW, state="out_of_scope", decision="reject")
    item(session, news, NOW, state="failed")
    # Older than the thirteen weeks.
    item(session, news, MONDAY - timedelta(weeks=12) - SECOND, state="ingested", decision="auto")
    found = stats.weekly(session, now=NOW, weeks=13)
    assert list(found) == [vendor, news]
    assert quiet not in found
    assert [(week.week, counts(week)) for week in found[vendor]] == [
        (date(2026, 8, 24), {"items": 1, "reports": 1, "review": 1}),
        (date(2026, 10, 26), {"items": 1, "skipped": 1}),
        (date(2026, 11, 16), {"items": 1, "out_of_scope": 1}),
    ]
    assert [(week.week, counts(week)) for week in found[news]] == [
        (date(2026, 11, 16), {"items": 1, "failed": 1})
    ]
    assert list(stats.weekly(session, now=NOW, weeks=13, feed_id=news)) == [news]
    assert stats.weekly(session, now=NOW, weeks=13, feed_id=quiet) == {}
    assert stats.weekly(session, now=NOW, weeks=4)[vendor][0].week == date(2026, 10, 26)
