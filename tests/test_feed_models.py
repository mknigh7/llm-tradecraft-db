"""The feed intake tables and the two job kinds (design 6.12)."""

import pytest
from helpers import rejected
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.enums import (
    FeedDecision,
    FeedItemState,
    FeedKind,
    JobKind,
    JobState,
    ReviewMode,
)
from llm_tradecraft_db.db.models import Feed, FeedItem, Job, Report
from llm_tradecraft_db.jobs import queue


def make_feed(session: Session, name: str = "Vendor", **columns: object) -> Feed:
    columns.setdefault("url", f"https://{name.lower()}.example/feed.xml")
    columns.setdefault("kind", FeedKind.PRIMARY)
    feed = Feed(name=name, **columns)
    session.add(feed)
    session.flush()
    return feed


def make_item(session: Session, feed: Feed, guid: str = "a", **columns: object) -> FeedItem:
    link = columns.pop("link", f"https://{feed.name.lower()}.example/{guid}")
    columns.setdefault("normalized_url", link)
    item = FeedItem(feed_id=feed.id, guid=guid, link=link, **columns)
    session.add(item)
    session.flush()
    return item


def make_report(session: Session) -> Report:
    report = Report(source_url="https://vendor.example/a")
    session.add(report)
    session.flush()
    return report


# Feeds


def test_a_feed_has_the_defaults(session: Session) -> None:
    feed = make_feed(session)
    session.refresh(feed)
    assert (feed.enabled, feed.auto_confirm, feed.poll_minutes, feed.backfill_limit) == (
        True,
        False,
        240,
        5,
    )
    assert (feed.next_poll_at, feed.last_error, feed.consecutive_failures) == (None, None, 0)


def test_two_feeds_with_one_name_are_refused(session: Session) -> None:
    make_feed(session, "Vendor")
    with rejected(session, "uq_feed_name"):
        make_feed(session, "Vendor", url="https://other.example/feed.xml")


def test_two_feeds_with_one_url_are_refused(session: Session) -> None:
    feed = make_feed(session, "Vendor")
    with rejected(session, "uq_feed_url"):
        make_feed(session, "Other", url=feed.url)


def test_an_aggregator_that_confirms_automatically_is_refused(session: Session) -> None:
    with rejected(session, "ck_feed_aggregator_not_auto"):
        make_feed(session, kind=FeedKind.AGGREGATOR, auto_confirm=True)
    make_feed(session, "News", kind=FeedKind.AGGREGATOR)
    make_feed(session, "Research", kind=FeedKind.PRIMARY, auto_confirm=True)


def test_a_feed_kind_outside_its_set_is_refused(session: Session) -> None:
    with rejected(session, '"ck_feed_kind"'):
        make_feed(session, kind="newsletter")


# Items


def test_an_item_is_new_until_something_is_decided(session: Session) -> None:
    item = make_item(session, make_feed(session))
    session.refresh(item)
    assert (item.state, item.decision, item.report_id) == (FeedItemState.NEW, None, None)
    assert item.discovered_at is not None


def test_an_item_state_outside_its_set_is_refused(session: Session) -> None:
    feed = make_feed(session)
    with rejected(session, "ck_feed_item_state"):
        make_item(session, feed, state="followed")


def test_a_decision_outside_its_set_is_refused(session: Session) -> None:
    feed = make_feed(session)
    with rejected(session, "ck_feed_item_decision"):
        make_item(session, feed, decision="follow")
    for decision in FeedDecision:
        make_item(session, feed, guid=decision.value, decision=decision)


def test_two_items_of_one_feed_with_one_guid_are_refused(session: Session) -> None:
    feed = make_feed(session)
    make_item(session, feed, "a")
    with rejected(session, "uq_feed_item_feed_id_guid"):
        make_item(session, feed, "a", link="https://vendor.example/another")


def test_two_items_of_different_feeds_with_one_normalized_url_are_refused(
    session: Session,
) -> None:
    first, second = make_feed(session, "Vendor"), make_feed(session, "News")
    item = make_item(session, first, "a")
    with rejected(session, "uq_feed_item_normalized_url"):
        make_item(session, second, "b", link=item.link)


def test_two_items_of_different_feeds_with_one_guid_and_different_urls_are_stored(
    session: Session,
) -> None:
    first, second = make_feed(session, "Vendor"), make_feed(session, "News")
    make_item(session, first, "1")
    make_item(session, second, "1")


def test_two_items_can_point_at_one_report(session: Session) -> None:
    feed, report = make_feed(session), make_report(session)
    make_item(session, feed, "a", report_id=report.id, state=FeedItemState.INGESTED)
    make_item(session, feed, "b", report_id=report.id, state=FeedItemState.DUPLICATE)


def test_an_item_outlives_its_report(session: Session) -> None:
    feed, report = make_feed(session), make_report(session)
    item = make_item(session, feed, report_id=report.id, state=FeedItemState.INGESTED)
    session.delete(report)
    session.flush()
    session.refresh(item)
    assert (item.state, item.report_id) == (FeedItemState.INGESTED, None)


# Reports


def test_a_new_report_is_reviewed_by_an_operator(session: Session) -> None:
    report = make_report(session)
    session.refresh(report)
    assert report.review_mode == ReviewMode.OPERATOR
    assert (report.normalized_source_url, report.normalized_url) == (None, None)


def test_a_review_mode_outside_its_set_is_refused(session: Session) -> None:
    with rejected(session, "ck_report_review_mode"):
        session.add(Report(filename="a.pdf", review_mode="model"))


# Jobs

ACTIVE_KEYS = [(JobKind.FEED_POLL, "feed_id"), (JobKind.FEED_TRIAGE, "feed_item_id")]


@pytest.mark.parametrize("kind", [JobKind.FEED_POLL, JobKind.FEED_TRIAGE])
def test_a_feed_job_with_a_report_is_refused(session: Session, kind: JobKind) -> None:
    report = make_report(session)
    with pytest.raises(ValueError, match="has no report"):
        queue.enqueue(session, kind=kind, payload={"feed_id": 1}, report_id=report.id)
    with rejected(session, "ck_job_reportless_kind"):
        session.add(Job(kind=kind, report_id=report.id))


@pytest.mark.parametrize(("kind", "key"), ACTIVE_KEYS)
def test_a_second_active_job_for_one_key_is_refused(
    session: Session, kind: JobKind, key: str
) -> None:
    queue.enqueue(session, kind=kind, payload={key: 7})
    with pytest.raises(queue.ActiveJobExists):
        queue.enqueue(session, kind=kind, payload={key: 7})
    # The session is still usable: only the insert was rolled back.
    assert session.query(Job).count() == 1


@pytest.mark.parametrize(("kind", "key"), ACTIVE_KEYS)
def test_a_job_for_the_key_is_stored_once_the_first_has_succeeded(
    session: Session, kind: JobKind, key: str
) -> None:
    first = queue.enqueue(session, kind=kind, payload={key: 7})
    first.state = JobState.SUCCEEDED
    session.flush()
    queue.enqueue(session, kind=kind, payload={key: 7})


@pytest.mark.parametrize(("kind", "key"), ACTIVE_KEYS)
def test_jobs_for_two_keys_are_both_stored(session: Session, kind: JobKind, key: str) -> None:
    queue.enqueue(session, kind=kind, payload={key: 7})
    queue.enqueue(session, kind=kind, payload={key: 8})


def test_a_poll_and_a_triage_with_the_same_number_do_not_collide(session: Session) -> None:
    queue.enqueue(session, kind=JobKind.FEED_POLL, payload={"feed_id": 7})
    queue.enqueue(session, kind=JobKind.FEED_TRIAGE, payload={"feed_item_id": 7})
