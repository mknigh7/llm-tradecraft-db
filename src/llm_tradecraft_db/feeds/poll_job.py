"""The feed poll job: download one feed and store the entries that are new
(design 6.12).

A poll that fails is a result, not a failed job: the failure is written on
the feed, and the feed waits a full interval for its next poll, which the
tick had already scheduled when it queued this one.
"""

import hashlib
from dataclasses import dataclass
from datetime import timedelta

from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from llm_tradecraft_db.config import get_settings
from llm_tradecraft_db.db.enums import FeedItemState
from llm_tradecraft_db.db.models import Feed, FeedItem
from llm_tradecraft_db.feeds import source
from llm_tradecraft_db.feeds.parse import Entry, FeedError, Parsed, parse
from llm_tradecraft_db.ingest.urls import normalize
from llm_tradecraft_db.jobs.failures import FailureCode, JobFailure, error_text
from llm_tradecraft_db.jobs.handlers import Handler, JobContext
from llm_tradecraft_db.jobs.queue import Outcome

MEMORY_BYTES = 4 * 1024**3
DEADLINE_SECONDS = 180.0
# Key of the advisory lock under which a poll stores its entries. Two feeds
# that list the same articles would otherwise insert them in different
# orders and wait for each other.
_STORE_LOCK = 4_715_003


class PollPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    feed_id: int


@dataclass(frozen=True)
class Source:
    url: str
    # SHA-256 of the body last parsed.
    body_hash: str | None


@dataclass(frozen=True)
class Polled:
    # Why nothing was read, if nothing was.
    failure: FailureCode | None = None
    body_hash: str | None = None
    # None when the body is the one last parsed.
    parsed: Parsed | None = None


def read(session: Session, context: JobContext) -> Source | None:
    feed = session.get(Feed, context.payload.feed_id)
    # A feed that was deleted or disabled since the tick is not fetched.
    if feed is None or not feed.enabled:
        return None
    return Source(url=feed.url, body_hash=feed.body_hash)


def work(context: JobContext) -> Polled | None:
    feed: Source | None = context.inputs
    if feed is None:
        return None
    try:
        fetched = source.download(feed.url, get_settings())
    except JobFailure as failure:
        return Polled(failure=failure.code)
    context.metadata.update(bytes=len(fetched.body), redirects=fetched.redirects)
    digest = hashlib.sha256(fetched.body).hexdigest()
    if digest == feed.body_hash:
        return Polled(body_hash=digest)
    try:
        # Relative links are resolved against where the feed came from.
        return Polled(body_hash=digest, parsed=parse(fetched.body, fetched.url))
    except FeedError as error:
        return Polled(failure=error.code)


def _known(session: Session, feed_id: int, entries: list[Entry]) -> tuple[set[str], set[str]]:
    """Of the entries: the guids this feed has shown before, and the
    addresses that are an item already, of this feed or another."""
    guids = session.scalars(
        select(FeedItem.guid).where(
            FeedItem.feed_id == feed_id, FeedItem.guid.in_([entry.guid for entry in entries])
        )
    ).all()
    urls = session.scalars(
        select(FeedItem.normalized_url).where(
            FeedItem.normalized_url.in_(
                [url for entry in entries if (url := normalize(entry.link)) is not None]
            )
        )
    ).all()
    return set(guids), set(urls)


def _insert(session: Session, feed_id: int, entry: Entry, url: str, state: FeedItemState) -> bool:
    """Add an item. False when one with its guid or its address exists."""
    inserted = session.execute(
        insert(FeedItem)
        .values(
            feed_id=feed_id,
            guid=entry.guid,
            link=entry.link,
            normalized_url=url,
            title=entry.title,
            summary=entry.summary,
            published_at=entry.published_at,
            state=state,
        )
        .on_conflict_do_nothing()
        .returning(FeedItem.id)
    ).scalar()
    return inserted is not None


def _store_entries(
    session: Session, feed: Feed, parsed: Parsed, *, first: bool, limit: int
) -> dict[str, int]:
    """Insert the entries the feed has not shown before, newest first.

    A first poll judges only the newest `backfill_limit` and stores the rest
    as skipped. A later poll stores at most `limit` and leaves the rest for
    the next one.
    """
    counts = {"inserted": 0, "skipped": 0, "duplicates": 0, "over_limit": 0}
    left_out = parsed.left_out
    seen, taken = _known(session, feed.id, parsed.items)
    for entry in parsed.items:
        if entry.guid in seen:
            continue
        url = normalize(entry.link)
        if url is None:
            left_out += 1
            continue
        if url in taken:
            counts["duplicates"] += 1
            continue
        if first:
            state = (
                FeedItemState.NEW
                if counts["inserted"] < feed.backfill_limit
                else FeedItemState.SKIPPED
            )
        elif counts["inserted"] >= limit:
            counts["over_limit"] += 1
            continue
        else:
            state = FeedItemState.NEW
        if not _insert(session, feed.id, entry, url, state):
            # Polls store one at a time, so nothing else adds an item
            # between the lookup and here; counted all the same.
            counts["duplicates"] += 1
            continue
        taken.add(url)
        counts["inserted" if state == FeedItemState.NEW else "skipped"] += 1
    return {"entries": len(parsed.items) + parsed.left_out, **counts, "left_out": left_out}


def serialize(session: Session) -> None:
    """One poll stores at a time. Taken before the job's row is locked, so
    that waiting here does not hold up the worker's heartbeats."""
    session.execute(select(func.pg_advisory_xact_lock(_STORE_LOCK)))


def store(session: Session, context: JobContext, result: Polled | None) -> Outcome | None:
    feed = session.scalar(select(Feed).where(Feed.id == context.payload.feed_id).with_for_update())
    inputs: Source | None = context.inputs
    # Deleted, disabled, or given another address since it was read: what
    # was fetched is not this feed's any more, and nothing is written.
    if (
        feed is None
        or result is None
        or inputs is None
        or not feed.enabled
        or feed.url != inputs.url
    ):
        context.metadata["discarded"] = True
        return None
    feed.last_polled_at = func.now()
    if result.failure is not None:
        feed.last_error = error_text(result.failure)
        feed.consecutive_failures = feed.consecutive_failures + 1
        # A full interval from now, also when this poll ran long after the
        # tick that queued it and the feed is due again already.
        feed.next_poll_at = func.greatest(
            Feed.next_poll_at, func.now() + timedelta(minutes=feed.poll_minutes)
        )
        context.metadata["failure"] = result.failure.value
        return None
    first = feed.last_success_at is None
    feed.last_error = None
    feed.consecutive_failures = 0
    feed.last_success_at = func.now()
    if result.parsed is None:
        context.metadata["unchanged"] = True
        return None
    counts = _store_entries(
        session,
        feed,
        result.parsed,
        first=first,
        limit=get_settings().feed_max_new_items_per_poll,
    )
    # Entries left for the next poll are read again even if the body is the same.
    feed.body_hash = None if counts["over_limit"] else result.body_hash
    context.metadata.update(counts, unchanged=False)
    return None


HANDLER = Handler(
    payload=PollPayload,
    read=read,
    work=work,
    store=store,
    before_fence=serialize,
    deadline_seconds=DEADLINE_SECONDS,
    memory_bytes=MEMORY_BYTES,
)
