"""The feed poll job (design 6.12): what one poll stores and what it leaves."""

import pytest
from feeds import (
    Page,
    add_feed,
    add_item,
    dated,
    get_feed,
    items,
    jobs,
    run_jobs,
    tick,
)
from sqlalchemy import delete
from sqlalchemy.orm import Session, sessionmaker
from test_job_queue import in_thread, wait_until_blocked

from llm_tradecraft_db.db.enums import JobKind
from llm_tradecraft_db.db.models import Feed
from llm_tradecraft_db.feeds import poll_job
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure, RetryLater, error_text
from llm_tradecraft_db.jobs.handlers import DEFAULT_REGISTRY, load_registry

URL = "https://vendor.example/feed.xml"
RSS = "application/rss+xml"

Committed = sessionmaker[Session]


@pytest.fixture(autouse=True)
def polls_only(feed_settings) -> None:
    """No triage budget: these tests are about polls, and the tick would
    otherwise hand the new items out to be judged."""
    feed_settings(feed_triage_daily_limit=0)


def poll(committed: Committed) -> dict:
    """Queue the polls that are due, run them, and return the last one's metadata."""
    with committed() as session:
        # Due again, whatever the last tick decided.
        for feed in session.query(Feed):
            feed.next_poll_at = None
        session.commit()
    tick(committed)
    assert run_jobs(committed) == [JobKind.FEED_POLL]
    job = jobs(committed, JobKind.FEED_POLL)[-1]
    assert (job.state, job.error) == ("succeeded", None)
    return job.run_metadata


def states(committed: Committed, feed_id: int | None = None) -> list[tuple[str, str]]:
    return [(item.guid, item.state) for item in items(committed, feed_id)]


def test_a_first_poll_judges_the_newest_and_skips_the_rest(
    committed: Committed, web, feed_settings
) -> None:
    feed_id = add_feed(committed, url=URL, backfill_limit=5)
    web.pages[URL] = Page(dated(range(1, 9)), RSS)
    metadata = poll(committed)
    # Stored newest first: posts 8 to 4 are judged, 3 to 1 are not.
    assert states(committed) == [(f"post-{n}", "new") for n in (8, 7, 6, 5, 4)] + [
        (f"post-{n}", "skipped") for n in (3, 2, 1)
    ]
    feed = get_feed(committed, feed_id)
    assert feed.last_success_at is not None and feed.last_polled_at is not None
    assert (feed.consecutive_failures, feed.last_error) == (0, None)
    assert feed.body_hash is not None and len(feed.body_hash) == 64
    assert {name: metadata[name] for name in ("entries", "inserted", "skipped")} == {
        "entries": 8,
        "inserted": 5,
        "skipped": 3,
    }
    assert (metadata["duplicates"], metadata["left_out"], metadata["unchanged"]) == (0, 0, False)
    first = items(committed)[0]
    assert (first.link, first.normalized_url) == (
        "https://vendor.example/blog/8",
        "https://vendor.example/blog/8",
    )
    assert (first.title, first.published_at.day) == ("Post post-8", 8)
    assert web.asked == [URL]


def test_the_same_bytes_again_store_nothing(committed: Committed, web, feed_settings) -> None:
    feed_id = add_feed(committed, url=URL)
    web.pages[URL] = Page(dated(range(1, 9)), RSS)
    poll(committed)
    before = get_feed(committed, feed_id)
    metadata = poll(committed)
    after = get_feed(committed, feed_id)
    assert metadata["unchanged"] is True and "inserted" not in metadata
    assert len(items(committed)) == 8
    assert after.last_polled_at > before.last_polled_at
    assert after.last_success_at > before.last_success_at
    assert after.body_hash == before.body_hash


def test_a_later_poll_stores_the_entries_that_are_new(
    committed: Committed, web, feed_settings
) -> None:
    add_feed(committed, url=URL, backfill_limit=5)
    web.pages[URL] = Page(dated(range(1, 9)), RSS)
    poll(committed)
    web.pages[URL] = Page(dated(range(1, 11)), RSS)
    metadata = poll(committed)
    assert len(items(committed)) == 10
    assert states(committed)[8:] == [("post-10", "new"), ("post-9", "new")]
    assert (metadata["entries"], metadata["inserted"], metadata["skipped"]) == (10, 2, 0)
    assert metadata["duplicates"] == 0


def test_a_later_poll_stores_no_more_than_the_limit(
    committed: Committed, web, feed_settings
) -> None:
    feed_id = add_feed(committed, url=URL, backfill_limit=1)
    web.pages[URL] = Page(dated(range(1, 2)), RSS)
    poll(committed)
    web.pages[URL] = Page(dated(range(1, 32)), RSS)
    metadata = poll(committed)
    assert (metadata["inserted"], metadata["over_limit"]) == (20, 10)
    # The newest twenty: posts 31 down to 12.
    assert [guid for guid, _ in states(committed)[1:]] == [f"post-{n}" for n in range(31, 11, -1)]
    assert all(state == "new" for _, state in states(committed))
    # The rest are read at the next poll although the bytes are the same.
    assert get_feed(committed, feed_id).body_hash is None
    metadata = poll(committed)
    assert (metadata["inserted"], metadata["over_limit"]) == (10, 0)
    assert len(items(committed)) == 31


def test_an_article_another_feed_has_shown_is_a_duplicate(
    committed: Committed, web, feed_settings
) -> None:
    first = add_feed(committed, "Vendor", url=URL)
    second = add_feed(committed, "News", url="https://news.example/rss")
    add_item(committed, first, "post-1", link="https://vendor.example/blog/1")
    with committed() as session:
        session.get(Feed, first).enabled = False
        session.commit()
    web.pages["https://news.example/rss"] = Page(
        b'<rss version="2.0"><channel>'
        b"<item><guid>n-1</guid><link>https://Vendor.example/blog/1/?utm_source=news</link></item>"
        b"<item><guid>n-2</guid><link>https://news.example/own</link></item>"
        b"</channel></rss>",
        RSS,
    )
    metadata = poll(committed)
    assert states(committed, second) == [("n-2", "new")]
    assert (metadata["duplicates"], metadata["inserted"]) == (1, 1)
    assert len(items(committed)) == 2


def test_a_fetch_that_fails_is_written_on_the_feed(
    committed: Committed, web, feed_settings
) -> None:
    feed_id = add_feed(committed, url=URL)
    web.pages[URL] = PermanentFailure(FailureCode.FETCH_STATUS)
    metadata = poll(committed)
    feed = get_feed(committed, feed_id)
    assert feed.last_error == error_text(FailureCode.FETCH_STATUS)
    assert (feed.consecutive_failures, feed.last_success_at) == (1, None)
    assert feed.last_polled_at is not None
    assert metadata["failure"] == "fetch_status"
    assert items(committed) == []
    # A failure that would pass is a result too, not a retry of the job.
    web.pages[URL] = RetryLater(FailureCode.FETCH_FAILED)
    poll(committed)
    feed = get_feed(committed, feed_id)
    assert (feed.consecutive_failures, feed.last_error) == (
        2,
        error_text(FailureCode.FETCH_FAILED),
    )


def test_a_page_that_is_not_a_feed_is_written_on_the_feed(
    committed: Committed, web, feed_settings
) -> None:
    feed_id = add_feed(committed, url=URL)
    web.pages[URL] = Page(b"<html><body>MARKER</body></html>")
    metadata = poll(committed)
    feed = get_feed(committed, feed_id)
    assert feed.last_error == error_text(FailureCode.FEED_INVALID)
    assert (feed.consecutive_failures, feed.body_hash) == (1, None)
    assert metadata["failure"] == "feed_invalid"
    assert "MARKER" not in str(metadata) + feed.last_error
    assert items(committed) == []


def test_a_good_poll_clears_the_failure(committed: Committed, web, feed_settings) -> None:
    feed_id = add_feed(committed, url=URL, backfill_limit=5)
    web.pages[URL] = PermanentFailure(FailureCode.FETCH_STATUS)
    poll(committed)
    web.pages[URL] = Page(dated(range(1, 9)), RSS)
    poll(committed)
    feed = get_feed(committed, feed_id)
    assert (feed.last_error, feed.consecutive_failures) == (None, 0)
    # The feed's first good poll is still its first: the backfill rule applies.
    assert [state for _, state in states(committed)].count("new") == 5


def test_a_feed_deleted_before_the_store_writes_nothing(
    committed: Committed, web, feed_settings, monkeypatch
) -> None:
    feed_id = add_feed(committed, url=URL)
    web.pages[URL] = Page(dated(range(1, 9)), RSS)
    parse = poll_job.parse

    def parse_then_delete(*arguments):
        with committed() as session:
            session.execute(delete(Feed).where(Feed.id == feed_id))
            session.commit()
        return parse(*arguments)

    monkeypatch.setattr(poll_job, "parse", parse_then_delete)
    tick(committed)
    assert run_jobs(committed) == [JobKind.FEED_POLL]
    (job,) = jobs(committed)
    assert (job.state, job.error, job.run_metadata.get("discarded")) == ("succeeded", None, True)
    assert items(committed) == []


def test_a_feed_disabled_or_moved_before_the_store_writes_nothing(
    committed: Committed, web, feed_settings, monkeypatch
) -> None:
    feed_id = add_feed(committed, url=URL)
    web.pages[URL] = Page(dated(range(1, 9)), RSS)
    parse = poll_job.parse
    changes = [{"enabled": False}, {"enabled": True, "url": "https://vendor.example/new.xml"}]

    def parse_then_change(*arguments):
        with committed() as session:
            for name, value in changes.pop(0).items():
                setattr(session.get(Feed, feed_id), name, value)
            session.commit()
        return parse(*arguments)

    monkeypatch.setattr(poll_job, "parse", parse_then_change)
    for _ in range(2):
        with committed() as session:
            session.get(Feed, feed_id).next_poll_at = None
            session.get(Feed, feed_id).enabled = True
            session.commit()
        tick(committed)
        assert run_jobs(committed) == [JobKind.FEED_POLL]
        job = jobs(committed)[-1]
        assert (job.state, job.run_metadata.get("discarded")) == ("succeeded", True)
    feed = get_feed(committed, feed_id)
    assert (feed.last_polled_at, feed.last_success_at, feed.body_hash) == (None, None, None)
    assert items(committed) == []


def test_a_feed_disabled_before_its_poll_runs_is_not_fetched(
    committed: Committed, web, feed_settings
) -> None:
    feed_id = add_feed(committed, url=URL)
    tick(committed)
    with committed() as session:
        session.get(Feed, feed_id).enabled = False
        session.commit()
    assert run_jobs(committed) == [JobKind.FEED_POLL]
    assert web.asked == []
    assert jobs(committed)[0].state == "succeeded"


def test_the_registry_has_a_handler_for_polls() -> None:
    assert load_registry(DEFAULT_REGISTRY)[JobKind.FEED_POLL] is poll_job.HANDLER


def test_polls_store_one_at_a_time(committed: Committed, web, feed_settings) -> None:
    # Two feeds that list the same articles in different orders would
    # otherwise insert them in different orders and wait for each other.
    add_feed(committed, url=URL)
    web.pages[URL] = Page(dated(range(1, 4)), RSS)
    tick(committed)
    with committed() as other, committed() as watcher:
        poll_job.serialize(other)
        thread, result = in_thread(lambda: run_jobs(committed))
        wait_until_blocked(watcher)
        assert items(committed) == []
        other.commit()
        thread.join(timeout=10)
    assert result == {"value": [JobKind.FEED_POLL]}
    assert len(items(committed)) == 3
