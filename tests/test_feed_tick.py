"""The scheduler's pass (design 6.12), part 1: which feeds get a poll."""

from datetime import UTC, datetime, timedelta

from feeds import Page, add_feed, dated, get_feed, jobs, run_jobs, tick
from sqlalchemy import create_engine
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, sessionmaker

from llm_tradecraft_db import cli
from llm_tradecraft_db.config import Settings, get_settings
from llm_tradecraft_db.db.enums import JobKind
from llm_tradecraft_db.db.models import Feed
from llm_tradecraft_db.feeds import tick as feed_tick
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure

URL = "https://vendor.example/feed.xml"
PAST = datetime(2026, 1, 1, tzinfo=UTC)

Committed = sessionmaker[Session]


def test_a_due_feed_gets_one_poll(committed: Committed, feed_settings) -> None:
    feed_id = add_feed(committed, url=URL, next_poll_at=PAST, poll_minutes=45)
    before = datetime.now(UTC)
    result = tick(committed)
    assert (result.polls, result.disabled, result.skipped) == (1, False, False)
    (job,) = jobs(committed)
    assert (job.kind, job.state, job.payload) == ("feed_poll", "queued", {"feed_id": feed_id})
    assert (job.created_by_key_prefix, job.report_id) == ("feed-intake", None)
    due = get_feed(committed, feed_id).next_poll_at
    assert timedelta(minutes=44) < due - before < timedelta(minutes=46)


def test_a_second_tick_straight_after_queues_nothing(committed: Committed, feed_settings) -> None:
    add_feed(committed, url=URL, next_poll_at=PAST)
    assert tick(committed).polls == 1
    assert tick(committed).polls == 0
    assert len(jobs(committed)) == 1


def test_a_new_feed_is_polled_by_the_first_tick(committed: Committed, feed_settings) -> None:
    feed_id = add_feed(committed, url=URL)
    assert get_feed(committed, feed_id).next_poll_at is None
    assert tick(committed).polls == 1


def test_a_disabled_feed_is_not_polled(committed: Committed, feed_settings) -> None:
    add_feed(committed, url=URL, next_poll_at=PAST, enabled=False)
    assert tick(committed).polls == 0
    assert jobs(committed) == []


def test_nothing_is_queued_while_feeds_are_disabled(
    committed: Committed, feed_settings, capsys, monkeypatch
) -> None:
    feed_id = add_feed(committed, url=URL, next_poll_at=PAST)
    feed_settings(feeds_enabled=False)
    result = tick(committed)
    assert (result.disabled, result.polls) == (True, 0)
    assert jobs(committed) == []
    assert get_feed(committed, feed_id).next_poll_at == PAST

    # No database at all: not one that can be reached, and not even an
    # address that can be read.
    unreachable = sessionmaker(create_engine("postgresql+psycopg://nobody@127.0.0.1:1/none"))
    assert cli.main(["feeds", "tick"], session_factory=unreachable) == 0
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://nobody@127.0.0.1:port/none")
    get_settings.cache_clear()
    assert cli.main(["feeds", "tick"]) == 0
    captured = capsys.readouterr()
    assert captured.err == ""
    disabled = "Feed intake is disabled (FEEDS_ENABLED is false). Nothing was queued.\n"
    assert captured.out == disabled * 2


def test_a_due_feed_with_a_queued_poll_gets_no_second_one(
    committed: Committed, feed_settings
) -> None:
    feed_id = add_feed(committed, url=URL)
    tick(committed)
    with committed() as session:
        session.get(Feed, feed_id).next_poll_at = PAST
        session.commit()
    result = tick(committed)
    assert result.polls == 0
    assert len(jobs(committed)) == 1
    # Still due: the next tick after the poll has run queues the next one.
    assert get_feed(committed, feed_id).next_poll_at == PAST


def test_a_feed_whose_poll_failed_waits_a_full_interval(
    committed: Committed, web, feed_settings
) -> None:
    feed_id = add_feed(committed, url=URL)
    web.pages[URL] = PermanentFailure(FailureCode.FETCH_STATUS)
    tick(committed)
    assert run_jobs(committed) == [JobKind.FEED_POLL]
    feed = get_feed(committed, feed_id)
    assert feed.consecutive_failures == 1
    assert feed.next_poll_at > datetime.now(UTC) + timedelta(minutes=55)
    assert tick(committed).polls == 0
    assert len(jobs(committed)) == 1


def test_a_second_tick_is_skipped_while_the_first_holds_the_lock(
    committed: Committed, feed_settings
) -> None:
    add_feed(committed, url=URL)
    with committed() as first:
        held = feed_tick.tick(first, Settings())
        assert (held.polls, held.skipped) == (1, False)
        # The first tick has not committed: the second returns at once.
        other = tick(committed)
        assert (other.skipped, other.polls) == (True, 0)
        first.commit()
    assert len(jobs(committed)) == 1
    assert tick(committed).skipped is False


def test_items_lists_what_a_poll_stored(committed: Committed, web, feed_settings, capsys) -> None:
    add_feed(committed, url=URL, backfill_limit=2)
    web.pages[URL] = Page(dated(range(1, 5)), "application/rss+xml")
    assert cli.main(["feeds", "tick"], session_factory=committed) == 0
    assert capsys.readouterr().out.startswith("Queued 1 poll")
    run_jobs(committed)
    assert cli.main(["feeds", "items", "--state", "new"], session_factory=committed) == 0
    lines = capsys.readouterr().out.splitlines()
    assert len(lines) == 2
    assert "Post post-4" in lines[0] and "new" in lines[0] and "Vendor" in lines[0]
    assert "Post post-3" in lines[1]
    assert (
        cli.main(["feeds", "items", "--feed", "Vendor", "--limit", "3"], session_factory=committed)
        == 0
    )
    assert len(capsys.readouterr().out.splitlines()) == 3
    assert cli.main(["feeds", "items", "--feed", "Nobody"], session_factory=committed) == 1
    assert "Nobody" in capsys.readouterr().err


def test_a_tick_that_cannot_reach_the_database_says_so_without_its_address(
    feed_settings, capsys
) -> None:
    unreachable = sessionmaker(create_engine("postgresql+psycopg://nobody:secret@127.0.0.1:1/none"))
    assert cli.main(["feeds", "tick"], session_factory=unreachable) == 1
    captured = capsys.readouterr()
    assert captured.err == "error: the database could not be used (OperationalError)\n"
    assert "secret" not in captured.out + captured.err


def test_a_tick_whose_commit_fails_reports_nothing_as_queued(
    committed: Committed, feed_settings, capsys
) -> None:
    add_feed(committed, url=URL)

    class FailingCommit(Session):
        def commit(self) -> None:
            self.rollback()
            raise OperationalError("COMMIT", {}, Exception("connection to host db.internal lost"))

    factory = sessionmaker(committed.kw["bind"], class_=FailingCommit)
    assert cli.main(["feeds", "tick"], session_factory=factory) == 1
    captured = capsys.readouterr()
    assert captured.out == ""
    assert captured.err == "error: the database could not be used (OperationalError)\n"
    assert jobs(committed) == []


def test_a_poll_that_ran_late_and_failed_still_waits_a_full_interval(
    committed: Committed, web, feed_settings
) -> None:
    feed_id = add_feed(committed, url=URL)
    web.pages[URL] = PermanentFailure(FailureCode.FETCH_STATUS)
    tick(committed)
    # The worker was down for longer than the interval: the feed is due again.
    with committed() as session:
        session.get(Feed, feed_id).next_poll_at = PAST
        session.commit()
    assert run_jobs(committed) == [JobKind.FEED_POLL]
    assert get_feed(committed, feed_id).next_poll_at > datetime.now(UTC) + timedelta(minutes=55)
    assert tick(committed).polls == 0


def test_a_database_address_that_cannot_be_read_is_not_printed(
    feed_settings, capsys, monkeypatch
) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://user:pa@ss:word@db:5432/x")
    get_settings.cache_clear()
    assert cli.main(["feeds", "tick"]) == 1
    captured = capsys.readouterr()
    assert captured.err == "error: the database address (DATABASE_URL) is not valid\n"
    assert "word" not in captured.out + captured.err
