"""`llm-tradecraft-admin feeds`: feeds, the feed file, and the scope."""

import hashlib
from pathlib import Path

from feeds import Page
from sqlalchemy import select
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.models import AuditLog, Feed, FeedItem, TriageScope
from llm_tradecraft_db.jobs.failures import MESSAGES, FailureCode, PermanentFailure

URL = "https://vendor.example/feed.xml"
ADD = ("feeds", "add", "--name", "Vendor", "--url", URL, "--kind", "primary")


def feeds(session: Session) -> list[Feed]:
    session.expire_all()
    return list(session.scalars(select(Feed).order_by(Feed.id)))


def audit_rows(session: Session) -> list[tuple[str, str]]:
    rows = session.scalars(select(AuditLog).order_by(AuditLog.id))
    return [(row.key_prefix, row.action) for row in rows]


def scopes(session: Session) -> list[TriageScope]:
    session.expire_all()
    return list(session.scalars(select(TriageScope).order_by(TriageScope.id)))


FILE = """\
[[feed]]
name = "Vendor"
url = "https://vendor.example/feed.xml"
kind = "primary"
auto_confirm = true
notes = "Vendor Labs"

[[feed]]
name = "News"
url = "https://news.example/rss"
kind = "aggregator"
poll_minutes = 30
backfill_limit = 3
"""


def write(tmp_path: Path, content: str) -> str:
    path = tmp_path / "feeds.toml"
    path.write_text(content)
    return str(path)


# add, list, enable, disable


def test_add_stores_a_feed_with_the_defaults(run_cli, session: Session, feed_settings) -> None:
    code, out, err = run_cli(*ADD)
    assert (code, err) == (0, "")
    assert "Vendor" in out
    (feed,) = feeds(session)
    assert (feed.name, feed.url, feed.kind) == ("Vendor", URL, "primary")
    assert (feed.enabled, feed.auto_confirm, feed.poll_minutes, feed.backfill_limit) == (
        True,
        False,
        240,
        5,
    )
    assert (feed.next_poll_at, feed.notes) == (None, None)
    assert audit_rows(session) == [("admin-cli", "feed.create")]


def test_add_refuses_a_name_or_a_url_that_is_taken(
    run_cli, session: Session, feed_settings
) -> None:
    assert run_cli(*ADD)[0] == 0
    code, _, err = run_cli(*ADD[:5], "https://other.example/feed", *ADD[6:])
    assert code == 1 and "name" in err
    code, _, err = run_cli("feeds", "add", "--name", "Other", "--url", URL, "--kind", "primary")
    assert code == 1 and "URL" in err
    assert [feed.name for feed in feeds(session)] == ["Vendor"]
    assert audit_rows(session) == [("admin-cli", "feed.create")]


def test_add_refuses_an_address_that_is_not_fetched(
    run_cli, session: Session, feed_settings
) -> None:
    code, _, err = run_cli(
        "feeds", "add", "--name", "Vendor", "--url", "ftp://x.example/feed", "--kind", "primary"
    )
    assert code == 1 and "http" in err and "x.example" not in err
    assert feeds(session) == []


def test_add_refuses_an_aggregator_that_confirms_automatically(
    run_cli, session: Session, feed_settings
) -> None:
    code, _, err = run_cli(
        "feeds", "add", "--name", "News", "--url", URL, "--kind", "aggregator", "--auto-confirm"
    )
    assert code == 1 and "aggregator" in err
    assert feeds(session) == []


def test_list_shows_each_feed(run_cli, session: Session, feed_settings, tmp_path: Path) -> None:
    assert run_cli("feeds", "list") == (0, "No feed is stored.\n", "")
    assert run_cli("feeds", "import", write(tmp_path, FILE))[0] == 0
    assert run_cli("feeds", "disable", "News")[0] == 0
    code, out, _ = run_cli("feeds", "list")
    vendor, news = out.splitlines()
    assert code == 0
    assert "Vendor" in vendor and "primary" in vendor and "enabled" in vendor
    assert "News" in news and "aggregator" in news and "disabled" in news


def test_disable_and_enable_change_the_flag(run_cli, session: Session, feed_settings) -> None:
    run_cli(*ADD)
    assert run_cli("feeds", "disable", "Vendor")[0] == 0
    assert feeds(session)[0].enabled is False
    assert run_cli("feeds", "enable", "Vendor")[0] == 0
    assert feeds(session)[0].enabled is True
    code, _, err = run_cli("feeds", "enable", "Nobody")
    assert code == 1 and "Nobody" in err
    assert audit_rows(session) == [
        ("admin-cli", "feed.create"),
        ("admin-cli", "feed.disable"),
        ("admin-cli", "feed.enable"),
    ]


def test_delete_removes_a_feed_with_its_items(run_cli, session: Session, feed_settings) -> None:
    run_cli(*ADD)
    run_cli(
        "feeds", "add", "--name", "Other", "--url", "https://other.example/rss", "--kind", "primary"
    )
    vendor, other = feeds(session)
    for feed, guid in ((vendor, "a"), (vendor, "b"), (other, "c")):
        link = f"https://{feed.name.lower()}.example/blog/{guid}"
        session.add(FeedItem(feed_id=feed.id, guid=guid, link=link, normalized_url=link))
    session.flush()
    code, out, err = run_cli("feeds", "delete", "Vendor")
    assert (code, err) == (0, "")
    assert out == "Deleted Vendor with 2 items. Reports made from it stay.\n"
    assert [feed.name for feed in feeds(session)] == ["Other"]
    assert [item.guid for item in session.scalars(select(FeedItem))] == ["c"]
    code, out, err = run_cli("feeds", "delete", "Vendor")
    assert (code, out, err) == (1, "", "error: no feed is named Vendor\n")
    assert audit_rows(session)[-1] == ("admin-cli", "feed.delete")


# import


def test_import_twice_leaves_the_same_feeds(
    run_cli, session: Session, feed_settings, tmp_path: Path
) -> None:
    path = write(tmp_path, FILE)
    code, out, _ = run_cli("feeds", "import", path)
    assert code == 0 and "2 created" in out
    first = [(feed.id, feed.name, feed.kind, feed.auto_confirm) for feed in feeds(session)]
    assert first == [
        (first[0][0], "Vendor", "primary", True),
        (first[1][0], "News", "aggregator", False),
    ]
    news = feeds(session)[1]
    assert (news.poll_minutes, news.backfill_limit, feeds(session)[0].notes) == (
        30,
        3,
        "Vendor Labs",
    )
    code, out, _ = run_cli("feeds", "import", path)
    assert code == 0 and "0 created" in out and "0 changed" in out
    assert [(feed.id, feed.name, feed.kind, feed.auto_confirm) for feed in feeds(session)] == first


def test_import_updates_a_feed_and_leaves_it_disabled(
    run_cli, session: Session, feed_settings, tmp_path: Path
) -> None:
    run_cli("feeds", "import", write(tmp_path, FILE))
    run_cli("feeds", "disable", "News")
    changed = FILE.replace("poll_minutes = 30", "poll_minutes = 45\nenabled = true")
    code, out, _ = run_cli("feeds", "import", write(tmp_path, changed))
    assert code == 0 and "1 changed" in out
    news = feeds(session)[1]
    assert (news.poll_minutes, news.enabled) == (45, False)


def test_import_stores_nothing_when_one_entry_is_invalid(
    run_cli, session: Session, feed_settings, tmp_path: Path
) -> None:
    bad = FILE + "auto_confirm = true\n"
    code, _, err = run_cli("feeds", "import", write(tmp_path, bad))
    assert code == 1
    assert "entry 2 (News)" in err and "aggregator" in err
    assert feeds(session) == []
    assert audit_rows(session) == []


def test_import_stores_nothing_when_an_entry_takes_another_feeds_url(
    run_cli, session: Session, feed_settings, tmp_path: Path
) -> None:
    run_cli(
        "feeds", "add", "--name", "Old", "--url", "https://news.example/rss", "--kind", "primary"
    )
    code, _, err = run_cli("feeds", "import", write(tmp_path, FILE))
    assert code == 1 and "entry 2 (News)" in err
    assert [feed.name for feed in feeds(session)] == ["Old"]


# test


def test_test_prints_the_items_and_stores_nothing(
    run_cli, session: Session, feed_settings, web
) -> None:
    web.serve(URL, "rss2.xml")
    code, out, err = run_cli("feeds", "test", URL)
    assert (code, err) == (0, "")
    items = [line for line in out.splitlines() if line.startswith("2026-")]
    assert len(items) == 3
    assert "https://vendor.example/blog/b" in items[0]
    assert web.asked == [URL]
    assert feeds(session) == []
    assert session.scalars(select(FeedItem)).all() == []


def test_test_reports_a_fetch_that_fails(run_cli, feed_settings, web) -> None:
    web.pages[URL] = PermanentFailure(FailureCode.FETCH_STATUS)
    code, out, err = run_cli("feeds", "test", URL)
    assert (code, out) == (1, "")
    assert err == f"error: {MESSAGES[FailureCode.FETCH_STATUS]}\n"


def test_test_reports_a_page_that_is_not_a_feed(run_cli, feed_settings, web) -> None:
    web.pages[URL] = Page(b"<html><body>MARKER page</body></html>")
    code, out, err = run_cli("feeds", "test", URL)
    assert (code, out) == (1, "")
    assert err == f"error: {MESSAGES[FailureCode.FEED_INVALID]}\n"


# scope


def test_scope_show_prints_the_seed_scope(run_cli, session: Session, feed_settings) -> None:
    (seed,) = scopes(session)
    code, out, _ = run_cli("feeds", "scope", "show")
    assert code == 0
    assert f"Scope {seed.id}" in out and seed.sha256 in out and "migration" in out
    assert seed.text.strip() in out
    assert seed.text.startswith("In scope. The report shows how an attacker operated")
    assert run_cli("feeds", "scope", "show", "--text") == (0, seed.text, "")


def test_scope_set_adds_the_active_scope(
    run_cli, session: Session, feed_settings, tmp_path: Path
) -> None:
    path = tmp_path / "scope.txt"
    path.write_text("In scope: everything about loaders.\r\nOut of scope: the rest.\n")
    code, out, _ = run_cli("feeds", "scope", "set", str(path))
    seed, new = scopes(session)
    assert code == 0 and f"Scope {new.id}" in out
    assert new.text == "In scope: everything about loaders.\nOut of scope: the rest.\n"
    assert new.sha256 == hashlib.sha256(new.text.encode()).hexdigest()
    assert (seed.created_by, new.created_by) == ("migration", "admin-cli")
    assert "everything about loaders" in run_cli("feeds", "scope", "show")[1]
    assert audit_rows(session) == [("admin-cli", "triage_scope.set")]


def test_scope_set_with_the_active_text_changes_nothing(
    run_cli, session: Session, feed_settings, tmp_path: Path
) -> None:
    path = tmp_path / "scope.txt"
    path.write_text(scopes(session)[0].text)
    code, out, _ = run_cli("feeds", "scope", "set", str(path))
    assert code == 0 and "unchanged" in out
    assert len(scopes(session)) == 1


def test_scope_set_refuses_an_empty_file(
    run_cli, session: Session, feed_settings, tmp_path: Path
) -> None:
    path = tmp_path / "scope.txt"
    path.write_text(" \n")
    code, _, err = run_cli("feeds", "scope", "set", str(path))
    assert code == 1 and "empty" in err
    assert len(scopes(session)) == 1


def test_test_refuses_an_address_that_is_not_fetched(run_cli, feed_settings, web) -> None:
    code, out, err = run_cli("feeds", "test", "ftp://x.example/feed")
    assert (code, out) == (1, "") and "http" in err and "x.example" not in err
    assert web.asked == []


def test_test_resolves_links_against_the_address_a_redirect_led_to(
    run_cli, feed_settings, web
) -> None:
    body = b'<rss version="2.0"><channel><item><link>story</link></item></channel></rss>'
    web.pages[URL] = Page(body, "application/rss+xml", final_url="https://news.example/blog/rss")
    code, out, _ = run_cli("feeds", "test", URL)
    assert code == 0 and "https://news.example/blog/story" in out


def test_import_refuses_a_control_character_in_a_url_or_in_notes(
    run_cli, session: Session, feed_settings, tmp_path: Path
) -> None:
    for line in ('url = "https://vendor.example/feed\\u007f"', 'notes = "red\\u001b[31m"'):
        entry = FILE.split("[[feed]]")[1]
        if line.startswith("url"):
            entry = entry.replace('url = "https://vendor.example/feed.xml"', line)
        else:
            entry = entry.replace('notes = "Vendor Labs"', line)
        code, _, err = run_cli("feeds", "import", write(tmp_path, "[[feed]]" + entry))
        assert code == 1 and "entry 1 (Vendor)" in err, line
    assert feeds(session) == []
