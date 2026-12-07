"""What an operator does to feeds and to the triage scope (design 6.12).

Used by `llm-tradecraft-admin feeds`. Every function works inside the
caller's transaction and never commits.
"""

import hashlib
import tomllib
from pathlib import Path
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator, model_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from llm_tradecraft_db import audit
from llm_tradecraft_db.db.enums import FeedKind
from llm_tradecraft_db.db.models import Feed, FeedItem, TriageScope
from llm_tradecraft_db.ingest import text as text_rules
from llm_tradecraft_db.ingest.fetch import MAX_URL_LENGTH, check_url

MAX_NAME = 200
MAX_NOTES = 2000
MAX_POLL_MINUTES = 7 * 24 * 60
MAX_BACKFILL = 500
MAX_FEEDS = 1000
# The scope is part of every triage request.
MAX_SCOPE_CHARACTERS = 20_000
# What an import may change on a feed that exists. `enabled` is not among
# them: a feed an operator disabled stays disabled.
UPDATED = ("url", "kind", "auto_confirm", "poll_minutes", "backfill_limit", "notes")
# What `update` may change on one feed. Its URL and kind are an import's
# to change, and its name is what an import knows it by: never changed.
CHANGEABLE = ("enabled", "auto_confirm", "poll_minutes", "backfill_limit", "notes")


class FeedProblem(Exception):
    """A feed or a scope could not be stored as asked; the message is for the operator."""

    def __init__(self, message: str, field: str | None = None) -> None:
        super().__init__(message)
        # The field whose value is taken by another feed, when that is the problem.
        self.field = field


def fetchable(value: str) -> str:
    """A feed's address, if it has a form this service fetches."""
    check_url(value)  # its message never repeats the value
    if not value.isprintable():
        raise ValueError("the URL contains a character that cannot be printed")
    return value


class FeedSpec(BaseModel):
    """A feed as `feeds add` and a feed file describe it."""

    model_config = ConfigDict(extra="forbid")

    name: Annotated[str, Field(min_length=1, max_length=MAX_NAME)]
    url: Annotated[str, Field(min_length=1, max_length=MAX_URL_LENGTH)]
    kind: FeedKind
    auto_confirm: bool = False
    poll_minutes: Annotated[int, Field(ge=1, le=MAX_POLL_MINUTES)] = 240
    backfill_limit: Annotated[int, Field(ge=0, le=MAX_BACKFILL)] = 5
    # Used only when the feed is new.
    enabled: bool = True
    notes: Annotated[str | None, Field(max_length=MAX_NOTES)] = None

    @field_validator("name")
    @classmethod
    def _one_line(cls, value: str) -> str:
        if value != value.strip() or not value.isprintable():
            raise ValueError("must be one line of printable text without surrounding spaces")
        return value

    @field_validator("url")
    @classmethod
    def _fetchable(cls, value: str) -> str:
        return fetchable(value)

    @field_validator("notes")
    @classmethod
    def _storable(cls, value: str | None) -> str | None:
        if value is not None and text_rules.clean(value) != text_rules.unify_newlines(value):
            raise ValueError("must not contain a control character")
        return value or None

    @model_validator(mode="after")
    def _aggregators_wait_for_review(self) -> FeedSpec:
        if self.kind == FeedKind.AGGREGATOR and self.auto_confirm:
            raise ValueError("an aggregator cannot have auto_confirm: its articles wait in review")
        return self


def _problems(error: ValidationError) -> str:
    """What is wrong with a spec, without the values that were given."""
    found = []
    for problem in error.errors(include_input=False, include_url=False):
        where = ".".join(str(part) for part in problem["loc"])
        message = problem["msg"].removeprefix("Value error, ")
        found.append(f"{where}: {message}" if where else message)
    return "; ".join(found)


def spec(**fields: Any) -> FeedSpec:
    try:
        return FeedSpec(**fields)
    except ValidationError as error:
        raise FeedProblem(_problems(error)) from None


def _entry_name(number: int, entry: object) -> str:
    name = entry.get("name") if isinstance(entry, dict) else None
    shown = f" ({name})" if isinstance(name, str) and name.isprintable() and len(name) <= 80 else ""
    return f"entry {number}{shown}"


def parse_file(content: str) -> list[FeedSpec]:
    """The feeds of a feed file's text. One invalid entry refuses the file."""
    try:
        document = tomllib.loads(content)
    except tomllib.TOMLDecodeError as error:
        raise FeedProblem(f"the file is not valid TOML: {error}") from None
    entries = document.get("feed")
    if set(document) - {"feed"} or not isinstance(entries, list) or not entries:
        raise FeedProblem("the file must hold [[feed]] entries and nothing else")
    if len(entries) > MAX_FEEDS:
        raise FeedProblem(f"the file holds more than {MAX_FEEDS} feeds")
    specs: list[FeedSpec] = []
    names: set[str] = set()
    urls: set[str] = set()
    for number, entry in enumerate(entries, start=1):
        where = _entry_name(number, entry)
        if not isinstance(entry, dict):
            raise FeedProblem(f"{where}: not a table")
        try:
            found = FeedSpec(**entry)
        except ValidationError as error:
            raise FeedProblem(f"{where}: {_problems(error)}") from None
        if found.name in names:
            raise FeedProblem(f"{where}: the name is used by an earlier entry")
        if found.url in urls:
            raise FeedProblem(f"{where}: the URL is used by an earlier entry")
        names.add(found.name)
        urls.add(found.url)
        specs.append(found)
    return specs


def load_file(path: Path) -> list[FeedSpec]:
    try:
        content = path.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        raise FeedProblem("the file is not UTF-8 text") from None
    return parse_file(content)


def _conflict(error: IntegrityError) -> FeedProblem:
    constraint = getattr(getattr(error.orig, "diag", None), "constraint_name", None)
    if constraint == "uq_feed_name":
        return FeedProblem("a feed with that name exists", field="name")
    if constraint == "uq_feed_url":
        return FeedProblem("another feed has that URL", field="url")
    raise error


def add(session: Session, found: FeedSpec, *, actor: str) -> Feed:
    """Store a new feed. Refused when its name or its URL is taken."""
    feed = Feed(**found.model_dump())
    try:
        with session.begin_nested():
            session.add(feed)
            session.flush()
    except IntegrityError as error:
        raise _conflict(error) from None
    audit.record(
        session,
        actor=actor,
        action="feed.create",
        target_type="feed",
        target_id=feed.id,
        detail={"name": feed.name, "kind": feed.kind, "auto_confirm": feed.auto_confirm},
    )
    return feed


def by_name(session: Session, name: str, *, lock: bool = False) -> Feed | None:
    query = select(Feed).where(Feed.name == name)
    return session.scalar(query.with_for_update() if lock else query)


def by_id(session: Session, feed_id: int, *, lock: bool = False) -> Feed | None:
    query = select(Feed).where(Feed.id == feed_id).execution_options(populate_existing=True)
    return session.scalar(query.with_for_update() if lock else query)


def set_enabled(session: Session, name: str, enabled: bool, *, actor: str) -> Feed | None:
    """Enable or disable a feed. None if there is no such feed."""
    feed = by_name(session, name, lock=True)
    if feed is None:
        return None
    if feed.enabled != enabled:
        feed.enabled = enabled
        audit.record(
            session,
            actor=actor,
            action="feed.enable" if enabled else "feed.disable",
            target_type="feed",
            target_id=feed.id,
            detail={"name": feed.name},
        )
    return feed


def update(session: Session, feed_id: int, changes: dict[str, Any], *, actor: str) -> Feed | None:
    """Change settings of one feed. None if there is no such feed.

    `changes` holds only what is to change, of `CHANGEABLE`. The feed as it
    would be afterwards is checked as a new feed is, so the limits and the
    rule for aggregators are the same here. The read already planned stays:
    a new interval counts from the next read.
    """
    if set(changes) - set(CHANGEABLE):
        raise ValueError("update changes only what CHANGEABLE names")
    feed = by_id(session, feed_id, lock=True)
    if feed is None:
        return None
    stored = {name: getattr(feed, name) for name in FeedSpec.model_fields}
    wanted = spec(**stored | changes)
    differing = sorted(name for name in changes if getattr(feed, name) != getattr(wanted, name))
    for name in differing:
        setattr(feed, name, getattr(wanted, name))
    if "enabled" in differing:
        audit.record(
            session,
            actor=actor,
            action="feed.enable" if feed.enabled else "feed.disable",
            target_type="feed",
            target_id=feed.id,
            detail={"name": feed.name},
        )
    settings = [name for name in differing if name != "enabled"]
    if settings:
        audit.record(
            session,
            actor=actor,
            action="feed.update",
            target_type="feed",
            target_id=feed.id,
            detail={"name": feed.name, "changed": settings},
        )
    return feed


def delete(session: Session, feed_id: int, *, actor: str) -> int | None:
    """Delete a feed with its items and the verdicts on them. Returns how
    many items went with it, or None if there is no such feed.

    The reports made from its items stay. A poll or a triage under way
    finds its row gone and writes nothing. The items were also the record
    that an article was seen: one that another feed shows later is judged
    again.
    """
    feed = by_id(session, feed_id, lock=True)
    if feed is None:
        return None
    # Counted under the feed's lock: a poll that stores items holds it too.
    items = session.scalar(
        select(func.count()).select_from(FeedItem).where(FeedItem.feed_id == feed.id)
    )
    name = feed.name
    session.delete(feed)
    session.flush()
    audit.record(
        session,
        actor=actor,
        action="feed.delete",
        target_type="feed",
        target_id=feed_id,
        detail={"name": name, "items": items},
    )
    return items


def import_feeds(session: Session, specs: list[FeedSpec], *, actor: str) -> tuple[int, int]:
    """Create the feeds that are new and update the others, matched by name.

    Returns how many were created and how many changed. Raises FeedProblem,
    naming the entry, when one cannot be stored; the caller then rolls back,
    so an import stores all of its entries or none.
    """
    created = changed = 0
    for number, found in enumerate(specs, start=1):
        where = f"entry {number} ({found.name}): "
        feed = by_name(session, found.name, lock=True)
        if feed is None:
            try:
                add(session, found, actor=actor)
            except FeedProblem as problem:
                raise FeedProblem(where + str(problem)) from None
            created += 1
            continue
        fields = found.model_dump(include=set(UPDATED))
        differing = sorted(name for name, value in fields.items() if getattr(feed, name) != value)
        if not differing:
            continue
        try:
            with session.begin_nested():
                for name in differing:
                    setattr(feed, name, fields[name])
                session.flush()
        except IntegrityError as error:
            raise FeedProblem(where + str(_conflict(error))) from None
        audit.record(
            session,
            actor=actor,
            action="feed.update",
            target_type="feed",
            target_id=feed.id,
            detail={"name": feed.name, "changed": differing},
        )
        changed += 1
    return created, changed


def active_scope(session: Session) -> TriageScope | None:
    """The scope articles are judged against now: the newest row."""
    return session.scalar(select(TriageScope).order_by(TriageScope.id.desc()).limit(1))


def set_scope(session: Session, content: str, *, actor: str) -> TriageScope | None:
    """Make the text the active scope. None when it is the active one already."""
    content = text_rules.unify_newlines(content)
    if len(content) > MAX_SCOPE_CHARACTERS:
        raise FeedProblem(f"the scope is longer than {MAX_SCOPE_CHARACTERS} characters")
    try:
        text_rules.check(content)
    except text_rules.TextError as error:
        raise FeedProblem(f"the scope cannot be stored: {error.problem}") from None
    # Serializes two changes of the scope, so that "the newest" is one row.
    session.execute(select(TriageScope.id).order_by(TriageScope.id).limit(1).with_for_update())
    current = active_scope(session)
    if current is not None and current.text == content:
        return None
    scope = TriageScope(
        text=content, sha256=hashlib.sha256(content.encode()).hexdigest(), created_by=actor
    )
    session.add(scope)
    session.flush()
    audit.record(
        session,
        actor=actor,
        action="triage_scope.set",
        target_type="triage_scope",
        target_id=scope.id,
        detail={"sha256": scope.sha256},
    )
    return scope
