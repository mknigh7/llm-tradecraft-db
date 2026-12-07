"""What the feed intake tests share.

Every feed test uses `feed_settings`, so nothing in `.env` reaches a test,
and `web`, so no test can reach the network.
"""

from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from datetime import timedelta
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from llm_tradecraft_db.config import Settings, get_settings
from llm_tradecraft_db.db.enums import FeedKind, JobKind
from llm_tradecraft_db.db.models import Feed, FeedItem, Job
from llm_tradecraft_db.feeds import source
from llm_tradecraft_db.feeds import tick as feed_tick
from llm_tradecraft_db.feeds.tick import TickResult
from llm_tradecraft_db.ingest import capture
from llm_tradecraft_db.ingest import job as ingest_job
from llm_tradecraft_db.ingest.fetch import Fetched
from llm_tradecraft_db.ingest.urls import normalize
from llm_tradecraft_db.jobs import queue
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure
from llm_tradecraft_db.jobs.registry import HANDLERS
from llm_tradecraft_db.jobs.worker import run_claim

FIXTURES = Path(__file__).parent / "fixtures" / "feeds"

# The defaults of config.py (design 6.12), except that feeds are enabled.
FEED_DEFAULTS = {
    "feeds_enabled": "true",
    "feed_max_bytes": str(5 * 1024 * 1024),
    "feed_max_new_items_per_poll": "20",
    "feed_triage_daily_limit": "50",
    "feed_triage_max_in_flight": "4",
    "model_triage": "triage",
    "triage_max_input_characters": "60000",
    "feed_auto_confirm": "true",
    "feed_auto_confirm_min_confidence": "high",
    "feed_auto_min_markdown_characters": "2000",
    "feed_auto_figure_min_side": "200",
    "feed_auto_max_figures": "30",
    "feed_review_queue": "true",
    "feed_check_concurrency": "2",
}


def fixture_bytes(name: str) -> bytes:
    return (FIXTURES / name).read_bytes()


@pytest.fixture
def feed_settings(monkeypatch: pytest.MonkeyPatch) -> Iterator[Callable[..., None]]:
    """Pin every feed setting to its default; returns a function that
    changes settings for the one test."""

    def change(**settings: object) -> None:
        for name, value in settings.items():
            assert name in FEED_DEFAULTS, name
            text = str(value).lower() if isinstance(value, bool) else str(value)
            monkeypatch.setenv(name.upper(), text)
        get_settings.cache_clear()

    for name, value in FEED_DEFAULTS.items():
        monkeypatch.setenv(name.upper(), value)
    get_settings.cache_clear()
    yield change
    get_settings.cache_clear()


@dataclass(frozen=True)
class Page:
    body: bytes
    content_type: str | None = "text/html"
    # Where the body came from after redirects; the address asked for if None.
    final_url: str | None = None


@dataclass
class Web:
    """The pages a test serves, and the addresses that were asked for."""

    pages: dict[str, Page | Exception] = field(default_factory=dict)
    asked: list[str] = field(default_factory=list)

    def serve(self, url: str, name: str, content_type: str = "application/rss+xml") -> None:
        """Serve a fixture file at an address."""
        self.pages[url] = Page(fixture_bytes(name), content_type)

    def fetch(self, url: str, *, max_bytes: int, **_: object) -> Fetched:
        self.asked.append(url)
        if url not in self.pages:
            raise AssertionError(f"a test asked for an address it does not serve: {url}")
        page = self.pages[url]
        if isinstance(page, Exception):
            raise page
        if len(page.body) > max_bytes:
            raise PermanentFailure(FailureCode.TOO_LARGE)
        return Fetched(
            body=page.body,
            url=page.final_url or url,
            content_type=page.content_type,
            redirects=0 if page.final_url in (None, url) else 1,
        )


@pytest.fixture
def web(monkeypatch: pytest.MonkeyPatch) -> Web:
    """Replace `fetch` wherever the feed code looks it up."""
    served = Web()
    monkeypatch.setattr(source, "fetch", served.fetch)
    monkeypatch.setattr(ingest_job, "fetch", served.fetch)
    monkeypatch.setattr(capture, "fetch", served.fetch)
    return served


# Rows and jobs, for the tests that commit.

FEED_URL = "https://vendor.example/feed.xml"


def add_feed(committed: sessionmaker[Session], name: str = "Vendor", **columns: object) -> int:
    columns.setdefault("url", f"https://{name.lower()}.example/feed.xml")
    columns.setdefault("kind", FeedKind.PRIMARY)
    with committed() as session:
        feed = Feed(name=name, **columns)
        session.add(feed)
        session.commit()
        return feed.id


def add_item(
    committed: sessionmaker[Session], feed_id: int, guid: str = "a", **columns: object
) -> int:
    link = columns.pop("link", f"https://vendor.example/blog/{guid}")
    columns.setdefault("normalized_url", normalize(link))
    with committed() as session:
        item = FeedItem(feed_id=feed_id, guid=guid, link=link, **columns)
        session.add(item)
        session.commit()
        return item.id


def get_feed(committed: sessionmaker[Session], feed_id: int) -> Feed:
    with committed() as session:
        return session.get(Feed, feed_id)


def items(committed: sessionmaker[Session], feed_id: int | None = None) -> list[FeedItem]:
    """Items in the order they were stored."""
    with committed() as session:
        query = select(FeedItem).order_by(FeedItem.id)
        if feed_id is not None:
            query = query.where(FeedItem.feed_id == feed_id)
        return list(session.scalars(query))


def jobs(committed: sessionmaker[Session], kind: JobKind | None = None) -> list[Job]:
    with committed() as session:
        query = select(Job).order_by(Job.id)
        if kind is not None:
            query = query.where(Job.kind == kind)
        return list(session.scalars(query))


def tick(committed: sessionmaker[Session]) -> TickResult:
    """One pass of the scheduler, committed."""
    with committed() as session:
        result = feed_tick.tick(session, Settings())
        session.commit()
        return result


def run_one(committed: sessionmaker[Session]) -> JobKind | None:
    """Claim the oldest queued job, whenever it is due, and run it as a
    worker's child would."""
    with committed() as session:
        # Due whatever the clock says, in the order the jobs were made.
        for job in session.scalars(select(Job).where(Job.state == "queued")):
            job.run_after = job.created_at - timedelta(days=1)
        session.commit()
        claim = queue.claim(session, worker="test", kinds=list(HANDLERS))
        session.commit()
    if claim is None:
        return None
    run_claim(committed, claim, HANDLERS, Settings())
    return claim.kind


def run_jobs(committed: sessionmaker[Session], limit: int = 50) -> list[JobKind]:
    """Run jobs until none is queued; the kinds, in the order they ran."""
    kinds: list[JobKind] = []
    while (kind := run_one(committed)) is not None:
        kinds.append(kind)
        assert len(kinds) <= limit, "the jobs do not come to an end"
    return kinds


def rss_feed(*entries: tuple[str, str, str | None], host: str = "vendor.example") -> bytes:
    """An RSS feed of (guid, path, pubDate) entries, as written."""
    body = "".join(
        f"<item><title>Post {guid}</title><link>https://{host}{path}</link>"
        f'<guid isPermaLink="false">{guid}</guid>'
        + (f"<pubDate>{date}</pubDate>" if date else "")
        + "</item>"
        for guid, path, date in entries
    )
    return f'<rss version="2.0"><channel><title>T</title>{body}</channel></rss>'.encode()


def dated(numbers: range, host: str = "vendor.example") -> bytes:
    """A feed of posts `/blog/N`, each a day newer than the one before."""
    return rss_feed(
        *(
            (f"post-{number}", f"/blog/{number}", f"{number:02d} Oct 2026 10:00:00 GMT")
            for number in numbers
        ),
        host=host,
    )


def get_item(committed: sessionmaker[Session], item_id: int) -> FeedItem:
    with committed() as session:
        return session.get(FeedItem, item_id)


def verdict(**fields: object) -> dict:
    """A complete, valid answer of the triage model."""
    return {
        "scope": "in_scope",
        "confidence": "high",
        "article_kind": "primary_research",
        "reasons": ["It shows the commands the actor ran."],
        "summary": "A loader that persists with a scheduled task.",
        "behaviors": ["The actor created a scheduled task that ran the loader at logon."],
        "names": ["Example Loader"],
        **fields,
    }
