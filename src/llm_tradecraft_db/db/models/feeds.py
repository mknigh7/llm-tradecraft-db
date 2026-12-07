"""Feed intake: the feeds polled, the scope articles are judged against, and
every entry a feed has shown (design 6.12)."""

from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    ForeignKey,
    Identity,
    Index,
    Text,
    UniqueConstraint,
    false,
    func,
    text,
    true,
)
from sqlalchemy.orm import Mapped, mapped_column

from llm_tradecraft_db.db.base import Base, enum_check
from llm_tradecraft_db.db.enums import FeedDecision, FeedItemState, FeedKind


class Feed(Base):
    """An RSS or Atom feed that is polled for articles."""

    __tablename__ = "feed"
    __table_args__ = (
        CheckConstraint(enum_check("kind", FeedKind), name="kind"),
        # A summary of somebody else's research is never confirmed unread.
        CheckConstraint("kind <> 'aggregator' OR NOT auto_confirm", name="aggregator_not_auto"),
        CheckConstraint("poll_minutes > 0", name="poll_minutes_positive"),
        CheckConstraint("backfill_limit >= 0", name="backfill_limit_nonnegative"),
        CheckConstraint("consecutive_failures >= 0", name="consecutive_failures_nonnegative"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    name: Mapped[str] = mapped_column(Text, unique=True)
    url: Mapped[str] = mapped_column(Text, unique=True)
    kind: Mapped[str] = mapped_column(Text)
    enabled: Mapped[bool] = mapped_column(default=True, server_default=true())
    # Whether an in-scope article of this feed may reach `ready` with no
    # human step. Read when the decision is made, not when the job starts.
    auto_confirm: Mapped[bool] = mapped_column(default=False, server_default=false())
    poll_minutes: Mapped[int] = mapped_column(default=240, server_default=text("240"))
    # Of a new feed's entries, how many of the newest are judged.
    backfill_limit: Mapped[int] = mapped_column(default=5, server_default=text("5"))

    # Null for a feed that was never polled, which is due at once.
    next_poll_at: Mapped[datetime | None]
    last_polled_at: Mapped[datetime | None]
    last_success_at: Mapped[datetime | None]
    # A failure code and its fixed message; never text from the feed.
    last_error: Mapped[str | None] = mapped_column(Text)
    consecutive_failures: Mapped[int] = mapped_column(default=0, server_default=text("0"))
    # SHA-256 of the body last parsed; the same body again is not parsed.
    body_hash: Mapped[str | None] = mapped_column(Text)

    notes: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class TriageScope(Base):
    """One version of the text that says which articles are in scope.

    Rows are only added. The newest is the active one; a verdict records
    the one it was made against.
    """

    __tablename__ = "triage_scope"
    __table_args__ = (CheckConstraint("sha256 ~ '^[0-9a-f]{64}$'", name="sha256_hex"),)

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    text: Mapped[str] = mapped_column(Text)
    sha256: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    created_by: Mapped[str] = mapped_column(Text)


class FeedItem(Base):
    """One entry of a feed, kept whether or not it became a report.

    An article has one item, whichever feed showed it first:
    `normalized_url` is unique across feeds.
    """

    __tablename__ = "feed_item"
    __table_args__ = (
        UniqueConstraint("feed_id", "guid"),
        CheckConstraint(enum_check("state", FeedItemState), name="state"),
        CheckConstraint(enum_check("decision", FeedDecision), name="decision"),
        CheckConstraint("input_tokens >= 0 AND output_tokens >= 0", name="tokens_nonnegative"),
        # What the tick scans for items to hand out.
        Index("ix_feed_item_state_published_at", "state", "published_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    feed_id: Mapped[int] = mapped_column(ForeignKey("feed.id", ondelete="CASCADE"))
    guid: Mapped[str] = mapped_column(Text)
    link: Mapped[str] = mapped_column(Text)
    normalized_url: Mapped[str] = mapped_column(Text, unique=True)
    title: Mapped[str | None] = mapped_column(Text)
    # Markup removed, cleaned, and cut to 2,000 characters.
    summary: Mapped[str | None] = mapped_column(Text)
    published_at: Mapped[datetime | None]
    discovered_at: Mapped[datetime] = mapped_column(server_default=func.now())

    state: Mapped[str] = mapped_column(
        Text, default=FeedItemState.NEW, server_default=FeedItemState.NEW
    )
    decision: Mapped[str | None] = mapped_column(Text)
    # A failure code and its fixed message.
    error: Mapped[str | None] = mapped_column(Text)

    # The model's verdict, checked and cut to length, and what it was made
    # with. Null when the article was never judged or the model declined.
    verdict: Mapped[dict[str, Any] | None]
    scope_id: Mapped[int | None] = mapped_column(ForeignKey("triage_scope.id"), index=True)
    scope_sha256: Mapped[str | None] = mapped_column(Text)
    prompt_version: Mapped[str | None] = mapped_column(Text)
    model_alias: Mapped[str | None] = mapped_column(Text)
    model_id: Mapped[str | None] = mapped_column(Text)
    input_tokens: Mapped[int | None]
    output_tokens: Mapped[int | None]

    # The item's latest triage job.
    triage_job_id: Mapped[int | None] = mapped_column(
        ForeignKey("job.id", ondelete="SET NULL"), index=True
    )
    triaged_at: Mapped[datetime | None]
    # Not unique: an item whose article is a report already points at that
    # report too. The item that created the report is the `ingested` one.
    report_id: Mapped[int | None] = mapped_column(
        ForeignKey("report.id", ondelete="SET NULL"), index=True
    )
