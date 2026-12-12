"""The feed endpoints (design 6.12): the feeds, a check of an address, the
weekly counts, what an operator does to an item, and what a report and a
job say of the feed item they came from."""

import threading
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from feeds import (
    Page,
    add_feed,
    add_item,
    dated,
    get_feed,
    get_item,
    items,
    jobs,
    run_jobs,
    tick,
    verdict,
)
from sqlalchemy import select, text
from sqlalchemy.orm import Session, sessionmaker
from test_ingest_convert import ARTICLE
from test_job_queue import in_thread
from test_review_api import actions

from llm_tradecraft_db.api.routes import feeds as feed_routes
from llm_tradecraft_db.db.enums import JobKind
from llm_tradecraft_db.db.models import AuditLog, Feed, FeedItem, Job, Report
from llm_tradecraft_db.feeds import items as feed_items
from llm_tradecraft_db.feeds import source, stats, triage_job
from llm_tradecraft_db.feeds.tick import TICK_LOCK
from llm_tradecraft_db.ingest.fetch import TOTAL_SECONDS
from llm_tradecraft_db.ingest.urls import normalize
from llm_tradecraft_db.jobs.failures import MESSAGES, FailureCode, PermanentFailure

Committed = sessionmaker[Session]

URL = "https://vendor.example/feed.xml"
LATER = datetime(2100, 1, 1, tzinfo=UTC)


def audit_details(committed: Committed, action: str) -> list[dict]:
    with committed() as session:
        rows = session.scalars(
            select(AuditLog).where(AuditLog.action == action).order_by(AuditLog.id)
        )
        return [row.detail for row in rows]


# The feeds


def test_feeds_are_listed_with_the_settings_they_stand_under(
    make_client, keys, committed: Committed, feed_settings
) -> None:
    address = "https://vendor.example/feed.xml?token=SECRET"
    vendor = add_feed(committed, url=address, notes="Vendor Labs", last_error="fetch_status: x")
    news = add_feed(committed, "News", kind="aggregator", enabled=False, poll_minutes=30)
    found = datetime(2026, 11, 10, 9, 0, tzinfo=UTC)
    add_item(committed, vendor, "a", discovered_at=found)
    add_item(committed, vendor, "b", discovered_at=found - timedelta(days=3))
    client = make_client(feeds_enabled=True, feed_auto_confirm=False, feed_review_queue=True)

    body = client.get("/feeds", headers=keys["operator"]).json()
    assert body["intake"] == {"feeds_enabled": True, "auto_confirm": False, "review_queue": True}
    first, second = body["feeds"]
    assert (first["id"], first["name"], first["kind"], first["items"]) == (
        vendor,
        "Vendor",
        "primary",
        2,
    )
    assert (first["host"], first["url"]) == ("vendor.example", address)
    assert (first["enabled"], first["auto_confirm"], first["poll_minutes"]) == (True, False, 240)
    assert (first["notes"], first["last_error"], first["next_poll_at"]) == (
        "Vendor Labs",
        "fetch_status: x",
        None,
    )
    # The newest of its items, by when it was found; none for a feed that has shown nothing.
    assert datetime.fromisoformat(first["last_item_at"]) == found
    assert (second["id"], second["kind"], second["enabled"], second["items"]) == (
        news,
        "aggregator",
        False,
        0,
    )
    assert second["last_item_at"] is None
    assert client.get(f"/feeds/{vendor}", headers=keys["operator"]).json() == first

    # A reader sees the feeds, without an address that may carry a token.
    for role in ("reader", "submitter"):
        listed = client.get("/feeds", headers=keys[role])
        assert "SECRET" not in listed.text
        assert listed.json()["feeds"][0] == first | {"url": None}
        one = client.get(f"/feeds/{vendor}", headers=keys[role])
        assert one.json() == first | {"url": None}
    assert client.get("/feeds/999999", headers=keys["reader"]).status_code == 404
    assert client.get("/feeds").status_code == 401
    off = make_client(feeds_enabled=False, feed_auto_confirm=True, feed_review_queue=False)
    assert off.get("/feeds", headers=keys["reader"]).json()["intake"] == {
        "feeds_enabled": False,
        "auto_confirm": True,
        "review_queue": False,
    }


def test_a_feed_is_added(client: TestClient, keys, committed: Committed, feed_settings) -> None:
    body = {"name": "Vendor", "url": URL, "kind": "primary"}
    assert client.post("/feeds", headers=keys["submitter"], json=body).status_code == 403
    created = client.post("/feeds", headers=keys["operator"], json=body)
    assert created.status_code == 201, created.text
    made = created.json()
    assert (made["name"], made["url"], made["host"], made["items"]) == (
        "Vendor",
        URL,
        "vendor.example",
        0,
    )
    assert (
        made["enabled"],
        made["auto_confirm"],
        made["poll_minutes"],
        made["backfill_limit"],
    ) == (
        True,
        False,
        240,
        5,
    )
    # Stored, not only answered.
    stored = get_feed(committed, made["id"])
    assert (stored.name, stored.url, stored.kind, stored.next_poll_at) == (
        "Vendor",
        URL,
        "primary",
        None,
    )

    for field, change, message in (
        ("name", {"url": "https://other.example/feed"}, "A feed with that name exists."),
        ("url", {"name": "Other"}, "Another feed has that URL."),
    ):
        taken = client.post("/feeds", headers=keys["operator"], json=body | change)
        assert (taken.status_code, taken.json()["error"]["code"]) == (409, "conflict")
        assert taken.json()["error"]["fields"] == [{"field": f"body.{field}", "message": message}]

    full = {
        "name": "News",
        "url": "https://news.example/rss",
        "kind": "aggregator",
        "poll_minutes": 30,
        "backfill_limit": 0,
        "enabled": False,
        "notes": "Summaries.",
    }
    news = client.post("/feeds", headers=keys["operator"], json=full).json()
    assert {name: news[name] for name in full} == full
    for refused in (
        full | {"name": "Auto", "url": "https://a.example/rss", "auto_confirm": True},
        body | {"name": "Port", "url": "https://vendor.example:8443/feed"},
        body | {"name": "File", "url": "file:///etc/passwd"},
        body | {"name": "Often", "url": "https://b.example/rss", "poll_minutes": 0},
        body | {"name": "Rare", "url": "https://c.example/rss", "poll_minutes": 10081},
        body | {"name": "Deep", "url": "https://d.example/rss", "backfill_limit": 501},
        body | {"name": " padded", "url": "https://e.example/rss"},
        body | {"name": "Extra", "url": "https://f.example/rss", "owner": "us"},
        {"name": "No kind", "url": "https://g.example/rss"},
    ):
        answer = client.post("/feeds", headers=keys["operator"], json=refused)
        assert answer.status_code == 422, refused
        # What was refused is never repeated.
        assert refused["url"] not in answer.text
    assert actions(committed) == ["feed.create", "feed.create"]
    assert audit_details(committed, "feed.create")[0] == {
        "name": "Vendor",
        "kind": "primary",
        "auto_confirm": False,
    }


def test_a_feed_is_changed(client: TestClient, keys, committed: Committed, feed_settings) -> None:
    feed_id = add_feed(committed, url=URL, next_poll_at=LATER, notes="Old.")
    path = f"/feeds/{feed_id}"
    assert client.patch(path, headers=keys["submitter"], json={}).status_code == 403
    assert client.patch("/feeds/999999", headers=keys["operator"], json={}).status_code == 404

    edited = client.patch(
        path,
        headers=keys["operator"],
        json={"poll_minutes": 1440, "backfill_limit": 0, "auto_confirm": True},
    )
    assert edited.status_code == 200, edited.text
    assert (
        edited.json()["poll_minutes"],
        edited.json()["backfill_limit"],
        edited.json()["auto_confirm"],
    ) == (1440, 0, True)
    stored = get_feed(committed, feed_id)
    assert (stored.poll_minutes, stored.backfill_limit, stored.auto_confirm) == (1440, 0, True)
    # The read that was planned stays where it was.
    assert stored.next_poll_at == LATER

    disabled = client.patch(path, headers=keys["operator"], json={"enabled": False, "notes": None})
    assert (disabled.json()["enabled"], disabled.json()["notes"]) == (False, None)
    stored = get_feed(committed, feed_id)
    assert (stored.enabled, stored.notes, stored.poll_minutes) == (False, None, 1440)

    # Nothing given, or what is stored already: nothing is changed or recorded.
    for same in ({}, {"enabled": False, "poll_minutes": 1440, "notes": None}):
        assert client.patch(path, headers=keys["operator"], json=same).status_code == 200
    enabled = client.patch(path, headers=keys["operator"], json={"enabled": True, "notes": "New."})
    assert (enabled.json()["enabled"], enabled.json()["notes"]) == (True, "New.")

    for refused in (
        {"enabled": None},
        {"auto_confirm": None},
        {"poll_minutes": None},
        {"backfill_limit": None},
        {"poll_minutes": 0},
        {"poll_minutes": 10081},
        {"backfill_limit": -1},
        {"backfill_limit": 501},
        {"notes": "x" * 2001},
        {"notes": "a\x07b"},
        {"name": "Renamed"},
        {"url": "https://other.example/feed"},
        {"kind": "aggregator"},
    ):
        answer = client.patch(path, headers=keys["operator"], json=refused)
        assert answer.status_code == 422, refused
    assert actions(committed) == [
        "feed.update",
        "feed.disable",
        "feed.update",
        "feed.enable",
        "feed.update",
    ]
    assert audit_details(committed, "feed.update") == [
        {"name": "Vendor", "changed": ["auto_confirm", "backfill_limit", "poll_minutes"]},
        {"name": "Vendor", "changed": ["notes"]},
        {"name": "Vendor", "changed": ["notes"]},
    ]


def test_an_aggregator_is_never_set_to_confirm_automatically(
    client: TestClient, keys, committed: Committed, feed_settings
) -> None:
    feed_id = add_feed(committed, "News", kind="aggregator")
    path = f"/feeds/{feed_id}"
    refused = client.patch(path, headers=keys["operator"], json={"auto_confirm": True})
    assert (refused.status_code, refused.json()["error"]["code"]) == (422, "invalid_request")
    assert "aggregator" in refused.json()["error"]["message"]
    # Saying what is so already is no change, and comes with another one.
    saved = client.patch(
        path, headers=keys["operator"], json={"auto_confirm": False, "enabled": False}
    )
    assert (saved.status_code, saved.json()["enabled"]) == (200, False)
    stored = get_feed(committed, feed_id)
    assert (stored.auto_confirm, stored.enabled) == (False, False)
    assert actions(committed) == ["feed.disable"]


def test_a_deleted_feed_takes_its_items_and_leaves_its_reports(
    client: TestClient, keys, committed: Committed, feed_settings
) -> None:
    feed_id = add_feed(committed, url=URL)
    other = add_feed(committed, "Other")
    with committed() as session:
        report = Report(source_url="https://vendor.example/blog/a", created_by_key_prefix="feed")
        session.add(report)
        session.commit()
        report_id = report.id
    add_item(committed, feed_id, "a", state="ingested", decision="review", report_id=report_id)
    add_item(committed, feed_id, "b", state="out_of_scope", decision="reject", verdict=verdict())
    kept = add_item(committed, other, "c", link="https://other.example/blog/c")

    path = f"/feeds/{feed_id}"
    assert client.delete(path, headers=keys["submitter"]).status_code == 403
    deleted = client.delete(path, headers=keys["operator"])
    assert (deleted.status_code, deleted.content) == (204, b"")
    assert get_feed(committed, feed_id) is None
    assert [item.id for item in items(committed)] == [kept]
    with committed() as session:
        assert session.get(Report, report_id) is not None
    assert client.delete(path, headers=keys["operator"]).status_code == 404
    assert client.get(path, headers=keys["reader"]).status_code == 404
    assert actions(committed) == ["feed.delete"]
    assert audit_details(committed, "feed.delete") == [{"name": "Vendor", "items": 2}]
    with committed() as session:
        row = session.scalar(select(AuditLog).where(AuditLog.action == "feed.delete"))
        assert (row.target_type, row.target_id) == ("feed", feed_id)

    # The name and the address are free again.
    again = client.post(
        "/feeds", headers=keys["operator"], json={"name": "Vendor", "url": URL, "kind": "primary"}
    )
    assert again.status_code == 201, again.text


def test_a_poll_queued_for_a_feed_that_is_then_deleted_writes_nothing(
    client: TestClient, keys, committed: Committed, feed_settings, web
) -> None:
    feed_id = add_feed(committed, url=URL)
    tick(committed)
    assert [job.kind for job in jobs(committed)] == [JobKind.FEED_POLL]
    assert client.delete(f"/feeds/{feed_id}", headers=keys["operator"]).status_code == 204
    assert run_jobs(committed) == [JobKind.FEED_POLL]
    (job,) = jobs(committed)
    assert (job.state, job.error) == ("succeeded", None)
    # The feed was not fetched for nothing.
    assert web.asked == []
    assert items(committed) == []


def test_a_triage_under_way_when_its_feed_is_deleted_writes_nothing(
    client: TestClient, keys, committed: Committed, feed_settings, web, model, monkeypatch
) -> None:
    feed_id = add_feed(committed, url=URL, next_poll_at=LATER)
    link = "https://vendor.example/blog/a"
    web.pages[link] = Page(ARTICLE.encode(), "text/html; charset=utf-8")
    add_item(committed, feed_id, "a", link=link)
    model.answers.append(verdict())
    check = triage_job.check

    def check_then_delete(answer: object):
        deleted = client.delete(f"/feeds/{feed_id}", headers=keys["operator"])
        assert deleted.status_code == 204, deleted.text
        return check(answer)

    monkeypatch.setattr(triage_job, "check", check_then_delete)
    tick(committed)
    assert run_jobs(committed) == [JobKind.FEED_TRIAGE]
    (job,) = jobs(committed, JobKind.FEED_TRIAGE)
    assert (job.state, job.error, job.run_metadata.get("discarded")) == ("succeeded", None, True)
    assert items(committed) == []
    with committed() as session:
        assert session.scalars(select(Report)).all() == []
        assert session.scalars(select(Feed)).all() == []


def test_a_write_gives_up_on_a_feed_that_is_held(
    client: TestClient, keys, committed: Committed, feed_settings, monkeypatch
) -> None:
    monkeypatch.setattr(feed_routes, "LOCK_WAIT_SECONDS", 0.2)
    feed_id = add_feed(committed, url=URL)
    path = f"/feeds/{feed_id}"
    with committed() as holder:
        # As a poll that stores its entries holds the feed, and an import a name.
        holder.execute(select(Feed).where(Feed.id == feed_id).with_for_update())
        holder.add(Feed(name="News", url="https://news.example/rss", kind="aggregator"))
        holder.flush()
        news = {"name": "News", "url": "https://other.example/rss", "kind": "aggregator"}
        for answer in (
            client.patch(path, headers=keys["operator"], json={"enabled": False}),
            client.delete(path, headers=keys["operator"]),
            client.post("/feeds", headers=keys["operator"], json=news),
        ):
            assert (answer.status_code, answer.json()["error"]["code"]) == (503, "unavailable")
        holder.rollback()
    assert get_feed(committed, feed_id).enabled is True
    assert client.post("/feeds", headers=keys["operator"], json=news).status_code == 201
    assert actions(committed) == ["feed.create"]


# Checking an address


def test_a_check_says_what_the_feed_holds_and_stores_nothing(
    client: TestClient, keys, committed: Committed, feed_settings, web
) -> None:
    web.serve(URL, "rss2.xml")
    body = {"url": URL}
    assert client.post("/feeds/check", headers=keys["submitter"], json=body).status_code == 403
    assert client.post("/feeds/check", json=body).status_code == 401
    assert web.asked == []
    checked = client.post("/feeds/check", headers=keys["operator"], json=body)
    assert checked.status_code == 200, checked.text
    found = checked.json()
    assert (found["failure"], found["entries"], found["left_out"], found["dated"]) == (
        None,
        3,
        0,
        3,
    )
    assert (found["oldest_published_at"], found["newest_published_at"]) == (
        "2026-11-09T08:30:00Z",
        "2026-11-11T13:00:00Z",
    )
    assert [entry["link"] for entry in found["newest"]] == [
        "https://vendor.example/blog/b",
        "https://vendor.example/blog/c?utm_source=rss",
        "https://vendor.example/blog/a",
    ]
    assert found["newest"][2] == {
        "title": "Older post about a loader",
        "link": "https://vendor.example/blog/a",
        "published_at": "2026-11-09T08:30:00Z",
    }
    assert web.asked == [URL]
    with committed() as session:
        assert session.scalars(select(Feed)).all() == []
    assert items(committed) == []
    assert actions(committed) == []


def test_a_check_of_what_is_no_feed_answers_with_the_failure(
    client: TestClient, keys, feed_settings, web
) -> None:
    web.pages[URL] = Page(b"<html><body>MARKER page</body></html>")
    other = "https://vendor.example/gone.xml"
    web.pages[other] = PermanentFailure(FailureCode.FETCH_STATUS)
    for address, code in ((URL, FailureCode.FEED_INVALID), (other, FailureCode.FETCH_STATUS)):
        checked = client.post("/feeds/check", headers=keys["operator"], json={"url": address})
        assert checked.status_code == 200, checked.text
        assert checked.json() == {
            "failure": {"code": code.value, "message": MESSAGES[code]},
            "entries": 0,
            "left_out": 0,
            "dated": 0,
            "oldest_published_at": None,
            "newest_published_at": None,
            "newest": [],
        }
        assert "MARKER" not in checked.text

    for refused in (
        "https://vendor.example:8443/feed.xml",
        "file:///etc/passwd",
        "http://user:secret@vendor.example/feed.xml",
        "https://vendor.example/a b",
        "",
    ):
        answer = client.post("/feeds/check", headers=keys["operator"], json={"url": refused})
        assert answer.status_code == 422, refused
        assert not refused or refused not in answer.text
    extra = client.post("/feeds/check", headers=keys["operator"], json={"url": URL, "name": "x"})
    assert extra.status_code == 422
    # Only what could be read as an address was asked for.
    assert web.asked == [URL, other]


def test_a_check_shows_the_newest_twenty_and_counts_them_all(
    client: TestClient, keys, feed_settings, web, run_cli
) -> None:
    web.pages[URL] = Page(dated(range(1, 22)), "application/rss+xml")
    found = client.post("/feeds/check", headers=keys["operator"], json={"url": URL}).json()
    assert (found["entries"], found["dated"], len(found["newest"])) == (21, 21, 20)
    assert (found["oldest_published_at"], found["newest_published_at"]) == (
        "2026-10-01T10:00:00Z",
        "2026-10-21T10:00:00Z",
    )
    assert found["newest"][0]["link"] == "https://vendor.example/blog/21"
    assert found["newest"][-1]["link"] == "https://vendor.example/blog/2"
    # The command on the host prints every entry, as it did.
    code, out, _ = run_cli("feeds", "test", URL)
    assert code == 0
    assert len([line for line in out.splitlines() if line.startswith("2026-")]) == 21


def test_a_check_has_less_time_than_a_poll(
    client: TestClient, keys, committed: Committed, feed_settings, web, run_cli, monkeypatch
) -> None:
    web.serve(URL, "rss2.xml")
    limits: list[object] = []

    def fetch(url: str, **arguments: object):
        limits.append(arguments.get("total_seconds"))
        return web.fetch(url, **arguments)

    monkeypatch.setattr(source, "fetch", fetch)
    assert client.post("/feeds/check", headers=keys["operator"], json={"url": URL}).json()[
        "entries"
    ]
    assert run_cli("feeds", "test", URL)[0] == 0
    feed_settings(feed_triage_daily_limit=0)
    add_feed(committed, url=URL)
    tick(committed)
    assert run_jobs(committed) == [JobKind.FEED_POLL]
    # The check, the command on the host, and a poll.
    assert limits == [20.0, TOTAL_SECONDS, TOTAL_SECONDS]


def test_no_more_checks_run_at_once_than_may(
    make_client, keys, feed_settings, web, monkeypatch
) -> None:
    client = make_client(feed_check_concurrency=1)
    web.serve(URL, "rss2.xml")
    fetching, go_on = threading.Event(), threading.Event()

    def fetch(url: str, **arguments: object):
        fetching.set()
        # Held here with the one permit, but not for ever: if a second
        # check waited for the permit, the test would fail, not hang.
        go_on.wait(10)
        return web.fetch(url, **arguments)

    monkeypatch.setattr(source, "fetch", fetch)
    thread, first = in_thread(
        lambda: client.post("/feeds/check", headers=keys["operator"], json={"url": URL})
    )
    try:
        assert fetching.wait(10)
        second = client.post("/feeds/check", headers=keys["operator"], json={"url": URL})
        assert (second.status_code, second.json()["error"]["code"]) == (503, "unavailable")
        # Refused before anything was fetched.
        assert web.asked == []
    finally:
        go_on.set()
        thread.join(20)
    assert (first["value"].status_code, first["value"].json()["entries"]) == (200, 3)
    # The permit comes back after a check, and after one that failed.
    web.pages[URL] = PermanentFailure(FailureCode.NETWORK)
    failed = client.post("/feeds/check", headers=keys["operator"], json={"url": URL})
    assert failed.json()["failure"]["code"] == "network"
    web.serve(URL, "rss2.xml")
    again = client.post("/feeds/check", headers=keys["operator"], json={"url": URL})
    assert (again.status_code, again.json()["entries"]) == (200, 3)
    assert web.asked == [URL, URL, URL]
    none = make_client(feed_check_concurrency=0)
    assert none.post("/feeds/check", headers=keys["operator"], json={"url": URL}).status_code == 503


# The weekly counts


def test_the_weekly_counts_are_served_for_every_feed_or_for_one(
    client: TestClient, keys, committed: Committed, feed_settings
) -> None:
    now = datetime.now(UTC)
    vendor = add_feed(committed, url=URL)
    news = add_feed(committed, "News", kind="aggregator")
    add_feed(committed, "Quiet")
    add_item(committed, vendor, "a", state="ingested", decision="auto", input_tokens=100)
    add_item(committed, vendor, "b", state="out_of_scope", decision="reject", output_tokens=7)
    add_item(committed, vendor, "c", state="ingested", discovered_at=now - timedelta(weeks=2))
    add_item(committed, vendor, "old", state="failed", discovered_at=now - timedelta(weeks=20))
    add_item(committed, news, "n", link="https://news.example/n")

    this_week = stats.monday(now).date()
    body = client.get("/feeds/stats", headers=keys["reader"]).json()
    assert (body["since"], body["weeks"]) == (stats.since(now, 13).date().isoformat(), 13)
    first, second = body["feeds"]
    assert (first["feed_id"], second["feed_id"]) == (vendor, news)
    before, current = first["weeks"]
    assert before["week"] == (this_week - timedelta(weeks=2)).isoformat()
    assert (before["items"], before["reports"], before["auto"], before["review"]) == (1, 1, 0, 0)
    assert current == {
        "week": this_week.isoformat(),
        "items": 2,
        "reports": 1,
        "auto": 1,
        "review": 0,
        "operator": 0,
        "out_of_scope": 1,
        "duplicate": 0,
        "skipped": 0,
        "failed": 0,
        "waiting": 0,
        "input_tokens": 100,
        "output_tokens": 7,
    }
    assert [(week["items"], week["waiting"]) for week in second["weeks"]] == [(1, 1)]

    one = client.get(f"/feeds/stats?weeks=1&feed_id={vendor}", headers=keys["reader"]).json()
    assert (one["since"], one["weeks"]) == (this_week.isoformat(), 1)
    assert one["feeds"] == [{"feed_id": vendor, "weeks": [current]}]
    longer = client.get("/feeds/stats?weeks=53", headers=keys["reader"]).json()
    assert [week["failed"] for week in longer["feeds"][0]["weeks"]] == [1, 0, 0]
    assert client.get("/feeds/stats?feed_id=999999", headers=keys["reader"]).json()["feeds"] == []
    for refused in ("weeks=0", "weeks=54", "weeks=x", "feed_id=0"):
        assert client.get(f"/feeds/stats?{refused}", headers=keys["reader"]).status_code == 422
    assert client.get("/feeds/stats").status_code == 401


# Feed items


def report_at(committed: Committed, link: str, **columns: object) -> int:
    with committed() as session:
        report = Report(
            source_url=link,
            normalized_source_url=normalize(link),
            created_by_key_prefix="feed-intake",
            **columns,
        )
        session.add(report)
        session.commit()
        return report.id


def test_items_are_listed_with_the_verdict_and_the_report(
    client: TestClient, keys, committed: Committed, feed_settings
) -> None:
    vendor = add_feed(committed, url=URL)
    news = add_feed(committed, "News", kind="aggregator")
    made = report_at(committed, "https://vendor.example/blog/a", title="A loader")
    gone = report_at(committed, "https://vendor.example/blog/gone")
    day = datetime(2026, 11, 10, 9, 0, tzinfo=UTC)
    first = add_item(
        committed,
        vendor,
        "a",
        title="A loader",
        published_at=day,
        state="ingested",
        decision="auto",
        report_id=made,
        verdict=verdict(),
        prompt_version="triage-1",
        model_alias="triage",
        model_id="provider/model-1",
        input_tokens=100,
        output_tokens=20,
        triaged_at=day,
    )
    rejected = add_item(
        committed,
        vendor,
        "b",
        published_at=day + timedelta(days=1),
        state="out_of_scope",
        decision="reject",
        verdict=verdict(scope="out_of_scope"),
        model_alias="triage",
    )
    undated = add_item(committed, vendor, "c", state="failed", error="fetch_status: x")
    # A verdict that is not one, and a report that was deleted since.
    odd = add_item(
        committed,
        news,
        "n",
        link="https://news.example/n",
        published_at=day + timedelta(days=2),
        state="ingested",
        decision="review",
        report_id=gone,
        verdict={"scope": "perhaps"},
    )
    with committed() as session:
        session.delete(session.get(Report, gone))
        session.commit()

    for role in ("reader", "submitter"):
        assert client.get("/feed-items", headers=keys[role]).status_code == 403
    assert client.get("/feed-items").status_code == 401
    body = client.get("/feed-items", headers=keys["operator"]).json()
    assert body["total"] == 4
    # The newest article first; one without a date last.
    assert [item["id"] for item in body["items"]] == [odd, rejected, first, undated]
    listed = {item["id"]: item for item in body["items"]}
    assert listed[first] == {
        "id": first,
        "feed_id": vendor,
        "feed_name": "Vendor",
        "title": "A loader",
        "link": "https://vendor.example/blog/a",
        "published_at": "2026-11-10T09:00:00Z",
        "discovered_at": listed[first]["discovered_at"],
        "state": "ingested",
        "decision": "auto",
        "error": None,
        "verdict": verdict(),
        "scope_id": None,
        "prompt_version": "triage-1",
        "model": "provider/model-1",
        "triaged_at": "2026-11-10T09:00:00Z",
        "input_tokens": 100,
        "output_tokens": 20,
        "triage_job_id": None,
        "report": {
            "id": made,
            "title": "A loader",
            "state": "ingesting",
            "review_mode": "operator",
        },
    }
    assert (listed[rejected]["verdict"]["scope"], listed[rejected]["model"]) == (
        "out_of_scope",
        "triage",
    )
    assert (listed[rejected]["report"], listed[undated]["error"]) == (None, "fetch_status: x")
    assert (listed[odd]["feed_name"], listed[odd]["verdict"], listed[odd]["report"]) == (
        "News",
        None,
        None,
    )

    def found(query: str) -> tuple[int, list[int]]:
        answer = client.get(f"/feed-items?{query}", headers=keys["operator"]).json()
        return answer["total"], [item["id"] for item in answer["items"]]

    assert found(f"feed_id={vendor}") == (3, [rejected, first, undated])
    assert found("state=ingested") == (2, [odd, first])
    assert found(f"state=ingested&feed_id={news}") == (1, [odd])
    assert found("decision=reject") == (1, [rejected])
    assert found("feed_id=999999") == (0, [])
    assert found("limit=2") == (4, [odd, rejected])
    assert found("limit=2&offset=2") == (4, [first, undated])
    assert found("offset=4") == (4, [])
    for refused in (
        "state=lost",
        "decision=maybe",
        "limit=0",
        "limit=201",
        "offset=-1",
        "feed_id=0",
    ):
        assert client.get(f"/feed-items?{refused}", headers=keys["operator"]).status_code == 422


def test_an_operator_makes_a_report_of_an_item(
    client: TestClient, keys, committed: Committed, feed_settings
) -> None:
    feed_id = add_feed(committed, url=URL)
    item_id = add_item(committed, feed_id, "a", state="out_of_scope", decision="reject")
    path = f"/feed-items/{item_id}/submit"
    assert client.post(path, headers=keys["submitter"]).status_code == 403
    assert client.post("/feed-items/999999/submit", headers=keys["operator"]).status_code == 404

    answer = client.post(path, headers=keys["operator"])
    assert answer.status_code == 202, answer.text
    item, job = answer.json()["item"], answer.json()["job"]
    assert (item["id"], item["state"], item["decision"]) == (item_id, "ingested", "operator")
    assert (item["report"]["state"], item["report"]["review_mode"]) == ("ingesting", "operator")
    assert (job["kind"], job["state"], job["report_id"]) == (
        "ingest",
        "queued",
        item["report"]["id"],
    )
    # Stored: the item, the report and its job.
    stored = get_item(committed, item_id)
    assert (stored.state, stored.decision, stored.report_id) == (
        "ingested",
        "operator",
        item["report"]["id"],
    )
    with committed() as session:
        report = session.get(Report, item["report"]["id"])
        assert report.source_url == "https://vendor.example/blog/a"
    assert [(made.id, made.kind) for made in jobs(committed)] == [(job["id"], "ingest")]

    # Once is enough.
    again = client.post(path, headers=keys["operator"])
    assert (again.status_code, again.json()["error"]["code"]) == (409, "conflict")
    assert actions(committed) == ["report.feed_submit", "feed_item.submit"]


def test_an_item_whose_article_is_a_report_already_becomes_its_duplicate(
    client: TestClient, keys, committed: Committed, feed_settings
) -> None:
    feed_id = add_feed(committed, url=URL)
    existing = report_at(committed, "https://vendor.example/blog/a", title="Submitted by hand")
    item_id = add_item(committed, feed_id, "a", state="failed", error="fetch_status: x")
    answer = client.post(f"/feed-items/{item_id}/submit", headers=keys["operator"])
    assert answer.status_code == 200, answer.text
    body = answer.json()
    assert body["job"] is None
    assert (body["item"]["state"], body["item"]["decision"], body["item"]["error"]) == (
        "duplicate",
        "operator",
        None,
    )
    assert body["item"]["report"] == {
        "id": existing,
        "title": "Submitted by hand",
        "state": "ingesting",
        "review_mode": "operator",
    }
    stored = get_item(committed, item_id)
    assert (stored.state, stored.report_id) == ("duplicate", existing)
    assert jobs(committed) == []
    assert actions(committed) == ["feed_item.submit"]


def test_an_operator_has_an_item_judged_again(
    make_client, keys, committed: Committed, feed_settings
) -> None:
    client = make_client(feed_triage_max_in_flight=1)
    # The service's setting, not the environment's, is the limit.
    feed_settings(feed_triage_max_in_flight=4)
    feed_id = add_feed(committed, url=URL, next_poll_at=LATER)
    first = add_item(committed, feed_id, "a", state="failed", error="fetch_status: x")
    second = add_item(committed, feed_id, "b", state="out_of_scope", decision="reject")
    waiting = add_item(committed, feed_id, "c")
    path = f"/feed-items/{first}/retriage"
    assert client.post(path, headers=keys["submitter"]).status_code == 403
    assert client.post("/feed-items/999999/retriage", headers=keys["operator"]).status_code == 404
    refused = client.post(f"/feed-items/{waiting}/retriage", headers=keys["operator"])
    assert (refused.status_code, refused.json()["error"]["code"]) == (409, "conflict")

    answer = client.post(path, headers=keys["operator"])
    assert answer.status_code == 202, answer.text
    item, job = answer.json()["item"], answer.json()["job"]
    assert (item["state"], item["decision"], item["error"], item["triage_job_id"]) == (
        "triaging",
        None,
        None,
        job["id"],
    )
    assert (job["kind"], job["state"], job["report_id"]) == ("feed_triage", "queued", None)
    stored = get_item(committed, first)
    assert (stored.state, stored.triage_job_id) == ("triaging", job["id"])
    assert [made.id for made in jobs(committed, JobKind.FEED_TRIAGE)] == [job["id"]]

    # The one place among the jobs in flight is taken.
    full = client.post(f"/feed-items/{second}/retriage", headers=keys["operator"])
    assert (full.status_code, full.json()["error"]["code"]) == (409, "conflict")
    assert "FEED_TRIAGE_MAX_IN_FLIGHT" in full.json()["error"]["message"]
    assert get_item(committed, second).state == "out_of_scope"
    assert len(jobs(committed, JobKind.FEED_TRIAGE)) == 1
    assert actions(committed) == ["feed_item.retriage"]


def wait_for_the_tick_lock(committed: Committed) -> None:
    """Wait until a connection to this database is waiting for the tick's
    advisory lock. Asked on a connection of its own each time, so that a
    connection opened after the first look is seen."""
    waiting = text(
        "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND NOT granted "
        "AND database = (SELECT oid FROM pg_database WHERE datname = current_database()) "
        "AND classid = 0 AND objid = :key"
    )
    for _ in range(200):
        with committed() as session:
            if session.scalar(waiting, {"key": TICK_LOCK}):
                return
        threading.Event().wait(0.02)
    raise AssertionError("nothing is waiting for the tick's lock")


def test_two_requests_to_judge_again_cannot_both_take_the_last_place(
    make_client, keys, committed: Committed, feed_settings
) -> None:
    client = make_client(feed_triage_max_in_flight=1)
    feed_id = add_feed(committed, url=URL, next_poll_at=LATER)
    first = add_item(committed, feed_id, "a", state="failed")
    second = add_item(committed, feed_id, "b", state="failed")
    with committed() as holder:
        # One has counted the jobs in flight and queued its own, and has not
        # committed; the other must not count before that one is done.
        assert feed_items.retriage(holder, first, actor="ltdb_op", limit=1) is not None
        thread, waiter = in_thread(
            lambda: client.post(f"/feed-items/{second}/retriage", headers=keys["operator"])
        )
        try:
            wait_for_the_tick_lock(committed)
        finally:
            holder.commit()
            thread.join(20)
    answer = waiter["value"]
    assert (answer.status_code, answer.json()["error"]["code"]) == (409, "conflict")
    assert "FEED_TRIAGE_MAX_IN_FLIGHT" in answer.json()["error"]["message"]
    assert len(jobs(committed, JobKind.FEED_TRIAGE)) == 1
    assert (get_item(committed, first).state, get_item(committed, second).state) == (
        "triaging",
        "failed",
    )


def test_judging_again_and_the_tick_count_the_jobs_in_flight_one_at_a_time(
    client: TestClient, keys, committed: Committed, feed_settings, monkeypatch
) -> None:
    monkeypatch.setattr(feed_routes, "LOCK_WAIT_SECONDS", 0.2)
    feed_id = add_feed(committed, url=URL, next_poll_at=LATER)
    item_id = add_item(committed, feed_id, "a", state="failed")
    other = add_item(committed, feed_id, "b", state="failed")
    with committed() as holder:
        # A request that has counted the jobs and has not committed yet.
        assert feed_items.retriage(holder, other, actor="ltdb_op") is not None
        # A tick leaves its pass out, as it does for another tick.
        assert tick(committed).skipped
        # A second request waits its turn, and gives up when that is long.
        waited = client.post(f"/feed-items/{item_id}/retriage", headers=keys["operator"])
        assert (waited.status_code, waited.json()["error"]["code"]) == (503, "unavailable")
        holder.rollback()
    assert not tick(committed).skipped
    answer = client.post(f"/feed-items/{item_id}/retriage", headers=keys["operator"])
    assert answer.status_code == 202, answer.text


# The report side


def test_a_report_says_which_feed_item_made_it(
    client: TestClient, keys, committed: Committed, feed_settings
) -> None:
    vendor = add_feed(committed, url=URL)
    news = add_feed(committed, "News", kind="aggregator")
    made = report_at(committed, "https://vendor.example/blog/a", review_mode="automatic")
    judged = verdict(scope="in_scope")
    maker = add_item(
        committed, vendor, "a", state="ingested", decision="auto", report_id=made, verdict=judged
    )
    # Another feed showed the same article later: its item is the report's
    # duplicate, not what made it.
    add_item(
        committed,
        news,
        "again",
        link="https://news.example/a",
        state="duplicate",
        report_id=made,
    )
    submitted = client.post(
        "/reports/url", headers=keys["submitter"], json={"url": "https://other.example/post"}
    ).json()["report"]
    assert submitted["review_mode"] == "operator"

    detail = client.get(f"/reports/{made}", headers=keys["operator"]).json()
    assert detail["review_mode"] == "automatic"
    assert detail["intake"] == {
        "feed_id": vendor,
        "feed_name": "Vendor",
        "feed_item_id": maker,
        "decision": "auto",
        "verdict": judged,
    }
    # The verdict is a model's words, and the operator's to read.
    for role in ("reader", "submitter"):
        seen = client.get(f"/reports/{made}", headers=keys[role]).json()["intake"]
        assert (seen["feed_name"], seen["decision"], seen["verdict"]) == ("Vendor", "auto", None)
    mine = client.get(f"/reports/{submitted['id']}", headers=keys["operator"]).json()
    assert (mine["review_mode"], mine["intake"]) == ("operator", None)

    # A stored verdict that does not fit is served as none.
    with committed() as session:
        session.get(FeedItem, maker).verdict = {"scope": "in_scope"}
        session.commit()
    odd = client.get(f"/reports/{made}", headers=keys["operator"])
    assert (odd.status_code, odd.json()["intake"]["verdict"]) == (200, None)

    # The items go with their feed; the report stays, and says how it was confirmed.
    assert client.delete(f"/feeds/{vendor}", headers=keys["operator"]).status_code == 204
    left = client.get(f"/reports/{made}", headers=keys["operator"]).json()
    assert (left["review_mode"], left["intake"]) == ("automatic", None)


def test_reports_are_listed_by_how_they_were_confirmed(
    client: TestClient, keys, committed: Committed
) -> None:
    automatic = report_at(committed, "https://vendor.example/blog/a", review_mode="automatic")
    by_hand = report_at(committed, "https://vendor.example/blog/b")
    later = report_at(committed, "https://vendor.example/blog/c", review_mode="automatic")

    def listed(query: str) -> list[tuple[int, str]]:
        answer = client.get(f"/reports{query}", headers=keys["reader"])
        assert answer.status_code == 200, answer.text
        return [(report["id"], report["review_mode"]) for report in answer.json()]

    assert listed("") == [(later, "automatic"), (by_hand, "operator"), (automatic, "automatic")]
    assert listed("?review_mode=automatic") == [(later, "automatic"), (automatic, "automatic")]
    assert listed("?review_mode=operator") == [(by_hand, "operator")]
    assert listed(f"?review_mode=automatic&before={later}") == [(automatic, "automatic")]
    assert listed("?review_mode=automatic&state=ready") == []
    assert client.get("/reports?review_mode=nobody", headers=keys["reader"]).status_code == 422


def test_manual_triage_can_recover_without_the_scheduler(
    committed: Committed, make_client, keys, feed_settings, web
) -> None:
    feed_settings(feeds_enabled=False)
    client = make_client(feeds_enabled=False)
    headers = keys["operator"]
    item_id = add_item(committed, add_feed(committed), state="out_of_scope")
    item = f"/feed-items/{item_id}"
    queued = client.post(f"{item}/retriage", headers=headers)
    assert queued.status_code == 202
    job_id = queued.json()["job"]["id"]
    assert client.post(f"/jobs/{job_id}/cancel", headers=headers).status_code == 200
    assert get_item(committed, item_id).state == "failed"
    assert client.post(f"{item}/retriage", headers=headers).status_code == 202
    web.pages[get_item(committed, item_id).link] = PermanentFailure(FailureCode.FETCH_STATUS)
    assert run_jobs(committed) == [JobKind.FEED_TRIAGE]
    assert get_item(committed, item_id).state == "failed"
    assert client.post(f"{item}/submit", headers=headers).status_code == 202


def test_a_failed_triage_job_names_its_item_which_is_judged_again(
    client: TestClient, keys, committed: Committed, feed_settings
) -> None:
    feed_id = add_feed(committed, url=URL, next_poll_at=LATER)
    item_id = add_item(committed, feed_id, "a", state="failed", error="fetch_status: x")
    with committed() as session:
        session.add(Job(kind=JobKind.FEED_POLL, payload={"feed_id": feed_id}, state="failed"))
        failed = Job(kind=JobKind.FEED_TRIAGE, payload={"feed_item_id": item_id}, state="failed")
        session.add(failed)
        session.flush()
        session.get(FeedItem, item_id).triage_job_id = failed.id
        session.commit()
        failed_id = failed.id

    triage, poll = client.get("/jobs", headers=keys["operator"]).json()
    assert (triage["id"], triage["kind"], triage["feed_item_id"]) == (
        failed_id,
        "feed_triage",
        item_id,
    )
    assert (poll["kind"], poll["feed_item_id"]) == ("feed_poll", None)
    one = client.get(f"/jobs/{failed_id}", headers=keys["submitter"]).json()
    assert one["feed_item_id"] == item_id

    # The job itself is not retried, and the refusal says what is.
    refused = client.post(f"/jobs/{failed_id}/retry", headers=keys["operator"])
    assert refused.status_code == 409
    assert "POST /feed-items/{id}/retriage" in refused.json()["error"]["message"]

    again = client.post(f"/feed-items/{triage['feed_item_id']}/retriage", headers=keys["operator"])
    assert again.status_code == 202, again.text
    job = again.json()["job"]
    assert (job["kind"], job["state"], job["feed_item_id"]) == ("feed_triage", "queued", item_id)
    assert job["id"] != failed_id
    assert get_item(committed, item_id).triage_job_id == job["id"]
