"""Intake core: blobs, jobs, reports, figures (design sections 4.4, 5.1, 6.1)."""

from datetime import date, datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Identity,
    Index,
    LargeBinary,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from llm_tradecraft_db.db.base import OWNED, Base, enum_check
from llm_tradecraft_db.db.enums import (
    FigureRelevance,
    JobKind,
    JobState,
    RelevanceSource,
    ReportState,
    ReviewMode,
)
from llm_tradecraft_db.db.models.search import tsvector_column, tsvector_index

if TYPE_CHECKING:
    from llm_tradecraft_db.db.models.evidence import Extraction


class Blob(Base):
    """Content-addressed binary payload. Rows are immutable (trigger).

    Access goes through `llm_tradecraft_db.storage.blobs`; nothing else should touch
    this table. `bytes` is deferred so it is never loaded by accident.
    """

    __tablename__ = "blob"
    __table_args__ = (
        CheckConstraint("hash ~ '^[0-9a-f]{64}$'", name="hash_sha256_hex"),
        CheckConstraint("encoding IN ('identity', 'zstd')", name="encoding"),
        # `size` is that of the bytes as given, which is what is stored
        # unless they are compressed.
        CheckConstraint(
            "encoding <> 'identity' OR size = octet_length(bytes)", name="size_matches"
        ),
    )

    hash: Mapped[str] = mapped_column(Text, primary_key=True)
    bytes: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    size: Mapped[int] = mapped_column(BigInteger)
    mime_type: Mapped[str] = mapped_column(Text)
    # How `bytes` holds the content: as it is, or compressed by the store.
    encoding: Mapped[str] = mapped_column(Text, default="identity", server_default="identity")
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Report(Base):
    """A threat report.

    `content_hash` and the confirmed text are frozen once set (trigger), so
    citations into the confirmed Markdown stay valid.
    """

    __tablename__ = "report"
    __table_args__ = (
        CheckConstraint(enum_check("state", ReportState), name="state"),
        CheckConstraint(enum_check("review_mode", ReviewMode), name="review_mode"),
        CheckConstraint("source_url IS NOT NULL OR filename IS NOT NULL", name="has_source"),
        CheckConstraint(
            "(confirmed_markdown IS NULL) = (line_count IS NULL)"
            " AND (confirmed_markdown IS NULL) = (confirmed_at IS NULL)",
            name="confirmation_complete",
        ),
        CheckConstraint(
            "state IN ('ingesting', 'awaiting_review', 'failed') OR confirmed_markdown IS NOT NULL",
            name="confirmed_before_processing",
        ),
        CheckConstraint("line_count >= 0", name="line_count_nonnegative"),
        CheckConstraint("draft_revision >= 0", name="draft_revision_nonnegative"),
        # Composite, so a report can only activate one of its own extractions.
        ForeignKeyConstraint(
            ["active_extraction_id", "id"],
            ["extraction.id", "extraction.report_id"],
            name="fk_report_active_extraction",
            use_alter=True,
        ),
        Index("ix_report_active_extraction_id", "active_extraction_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    state: Mapped[str] = mapped_column(
        Text, default=ReportState.INGESTING, server_default=ReportState.INGESTING
    )

    title: Mapped[str | None] = mapped_column(Text)
    publisher: Mapped[str | None] = mapped_column(Text)
    published_on: Mapped[date | None]
    source_url: Mapped[str | None] = mapped_column(Text)
    final_url: Mapped[str | None] = mapped_column(Text)
    filename: Mapped[str | None] = mapped_column(Text)
    mime_type: Mapped[str | None] = mapped_column(Text)
    # `source_url`, and the address the content came from (`final_url`, or
    # `source_url` until it is fetched), each in the one form of
    # `ingest/urls.py`. Compared to find a page that is a report already.
    # Not unique: an operator may submit a page twice.
    normalized_source_url: Mapped[str | None] = mapped_column(Text, index=True)
    normalized_url: Mapped[str | None] = mapped_column(Text, index=True)
    # Who confirms the draft and chooses the figures (design 6.12).
    review_mode: Mapped[str] = mapped_column(
        Text, default=ReviewMode.OPERATOR, server_default=ReviewMode.OPERATOR
    )

    # Original bytes; null until the download completes. Not unique: exact
    # duplicates are separate reports sharing one blob (section 6.5).
    content_hash: Mapped[str | None] = mapped_column(
        ForeignKey("blob.hash", ondelete="RESTRICT"), index=True
    )
    # Optional HTML snapshot of a URL report, kept for re-conversion.
    snapshot_hash: Mapped[str | None] = mapped_column(
        ForeignKey("blob.hash", ondelete="RESTRICT"), index=True
    )

    converted_markdown: Mapped[str | None] = mapped_column(Text, deferred=True)
    draft_markdown: Mapped[str | None] = mapped_column(Text, deferred=True)
    # Increases with every stored draft; a save or a confirmation names the
    # revision it was based on (design 6.10).
    draft_revision: Mapped[int] = mapped_column(default=0, server_default=text("0"))
    confirmed_markdown: Mapped[str | None] = mapped_column(Text, deferred=True)
    line_count: Mapped[int | None]
    confirmed_at: Mapped[datetime | None]

    # At most one cluster; membership ends if the cluster is deleted.
    cluster_id: Mapped[int | None] = mapped_column(
        ForeignKey("cluster.id", ondelete="SET NULL"), index=True
    )
    # The extraction whose evidence is searched and served (section 6.8).
    active_extraction_id: Mapped[int | None] = mapped_column(BigInteger)

    quality_score: Mapped[float | None]
    quality_breakdown: Mapped[dict[str, Any] | None]
    quality_override: Mapped[float | None]

    created_by_key_prefix: Mapped[str | None] = mapped_column(Text)
    ingested_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())

    figures: Mapped[list[Figure]] = relationship(
        back_populates="report", cascade=OWNED, passive_deletes="all"
    )
    jobs: Mapped[list[Job]] = relationship(
        back_populates="report", cascade=OWNED, passive_deletes="all"
    )
    extractions: Mapped[list[Extraction]] = relationship(
        foreign_keys="Extraction.report_id", cascade=OWNED, passive_deletes="all"
    )


# Kinds of job that work on no single report, and so never carry one.
REPORTLESS_JOB_KINDS = (
    JobKind.BRIEF_DRAFT,
    JobKind.EMBEDDING_BACKFILL,
    JobKind.ATTACK_IMPORT,
    JobKind.FEED_POLL,
    JobKind.FEED_TRIAGE,
)
ACTIVE_JOB_STATES = (JobState.QUEUED, JobState.RUNNING)


# Of an import's warnings, in a job response; the count of all is beside them.
MAX_WARNINGS_SERVED = 100


class Job(Base):
    """A long-running unit of work (design 6.9). Deleted with its report, if it has one.

    Rows are written through `llm_tradecraft_db.jobs.queue`.
    """

    __tablename__ = "job"
    __table_args__ = (
        CheckConstraint(enum_check("kind", JobKind), name="kind"),
        CheckConstraint(enum_check("state", JobState), name="state"),
        CheckConstraint("attempts >= 0", name="attempts_nonnegative"),
        CheckConstraint("lease_token >= 0", name="lease_token_nonnegative"),
        CheckConstraint(
            "state <> 'running' OR (heartbeat_at IS NOT NULL AND claimed_by IS NOT NULL)",
            name="running_has_owner",
        ),
        CheckConstraint(
            "kind NOT IN ('brief_draft', 'embedding_backfill', 'attack_import',"
            " 'feed_poll', 'feed_triage') OR report_id IS NULL",
            name="reportless_kind",
        ),
        CheckConstraint("jsonb_typeof(payload) = 'object'", name="payload_object"),
        CheckConstraint("jsonb_typeof(run_metadata) = 'object'", name="run_metadata_object"),
        Index("ix_job_state_kind", "state", "kind"),
        # What a worker's claim scans.
        Index("ix_job_claim", "run_after", "id", postgresql_where=text("state = 'queued'")),
        # One queued or running job per report.
        Index(
            "uq_job_report_active",
            "report_id",
            unique=True,
            postgresql_where=text("state IN ('queued', 'running')"),
        ),
        # One queued or running poll per feed, and triage per feed item.
        Index(
            "uq_job_feed_poll_active",
            text("(payload ->> 'feed_id')"),
            unique=True,
            postgresql_where=text("kind = 'feed_poll' AND state IN ('queued', 'running')"),
        ),
        Index(
            "uq_job_feed_triage_active",
            text("(payload ->> 'feed_item_id')"),
            unique=True,
            postgresql_where=text("kind = 'feed_triage' AND state IN ('queued', 'running')"),
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    kind: Mapped[str] = mapped_column(Text)
    state: Mapped[str] = mapped_column(
        Text, default=JobState.QUEUED, server_default=JobState.QUEUED
    )
    report_id: Mapped[int | None] = mapped_column(
        ForeignKey("report.id", ondelete="CASCADE"), index=True
    )
    # Parameters, validated per kind. Inputs that must not drift between
    # attempts are fixed here when the job is queued.
    payload: Mapped[dict[str, Any]] = mapped_column(
        default=dict, server_default=text("'{}'::jsonb")
    )

    @property
    def attack_version(self) -> str | None:
        """The ATT&CK release an import or a remap works on; the one
        parameter served."""
        key = {JobKind.ATTACK_IMPORT: "version", JobKind.ATTACK_REMAP: "attack_version"}.get(
            self.kind
        )
        version = self.payload.get(key) if key else None
        return version if isinstance(version, str) else None

    @property
    def campaign_id(self) -> int | None:
        """The campaign a brief is drafted for."""
        campaign_id = self.payload.get("campaign_id") if self.kind == JobKind.BRIEF_DRAFT else None
        return campaign_id if isinstance(campaign_id, int) else None

    @property
    def feed_item_id(self) -> int | None:
        """The feed item a triage job judges. The item can be gone: it is
        deleted with its feed."""
        item_id = self.payload.get("feed_item_id") if self.kind == JobKind.FEED_TRIAGE else None
        return item_id if isinstance(item_id, int) else None

    @property
    def import_summary(self) -> dict[str, Any] | None:
        """What a finished ATT&CK import stored and warned of: the part of
        its run metadata that is served. The warnings name entities and aliases: ATT&CK's,
        and any entity an operator created whose name an import ran into.
        Whoever may read a job may read the entities too."""
        done = self.kind == JobKind.ATTACK_IMPORT and self.state == JobState.SUCCEEDED
        found = self.run_metadata if done else {}
        if not isinstance(found.get("techniques"), int):
            return None
        warnings = [w for w in found.get("warnings") or [] if isinstance(w, str)]
        counts = ("entities_created", "entities_updated", "aliases_added", "aliases_removed")
        return {
            "techniques": found["techniques"],
            "entities_seeded": "entities_created" in found,
            **{name: found.get(name) for name in counts},
            "warnings_total": len(warnings),
            "warnings": warnings[:MAX_WARNINGS_SERVED],
        }

    # Not claimed before this time; a retry is delayed by moving it forward.
    run_after: Mapped[datetime] = mapped_column(server_default=func.now())
    # Claims that count against the retry budget, the current one included.
    attempts: Mapped[int] = mapped_column(default=0, server_default=text("0"))
    # Increases at every claim and never decreases. A write made for a claim
    # applies only while the job is running under that claim's token.
    lease_token: Mapped[int] = mapped_column(BigInteger, default=0, server_default=text("0"))
    claimed_by: Mapped[str | None] = mapped_column(Text)
    # A code and its fixed message; never text from an exception or a report.
    error: Mapped[str | None] = mapped_column(Text)
    # Of the latest claim only: prompt and schema versions, model alias and
    # resolved identity, token counts.
    run_metadata: Mapped[dict[str, Any]] = mapped_column(
        default=dict, server_default=text("'{}'::jsonb")
    )
    created_by_key_prefix: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    # Of the latest claim.
    started_at: Mapped[datetime | None]
    heartbeat_at: Mapped[datetime | None]
    finished_at: Mapped[datetime | None]

    report: Mapped[Report | None] = relationship(back_populates="jobs")


class Figure(Base):
    """An image captured from a report. Cited as `F{ordinal}` within the report."""

    __tablename__ = "figure"
    __table_args__ = (
        UniqueConstraint("report_id", "ordinal"),
        # Target for citations, which must stay within the figure's report.
        UniqueConstraint("id", "report_id"),
        CheckConstraint("ordinal >= 1", name="ordinal_positive"),
        CheckConstraint("anchor_line >= 1", name="anchor_line_positive"),
        CheckConstraint("width > 0 AND height > 0", name="dimensions_positive"),
        CheckConstraint(enum_check("relevance", FigureRelevance), name="relevance"),
        CheckConstraint(enum_check("relevance_source", RelevanceSource), name="relevance_source"),
        CheckConstraint(
            "(relevance = 'undecided') = (relevance_source IS NULL)",
            name="relevance_has_source",
        ),
        tsvector_index("figure"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    report_id: Mapped[int] = mapped_column(ForeignKey("report.id", ondelete="CASCADE"))
    ordinal: Mapped[int]

    original_hash: Mapped[str] = mapped_column(
        ForeignKey("blob.hash", ondelete="RESTRICT"), index=True
    )
    # The copy this service made and serves (a lossless WebP; a PNG in rows
    # from before 0017 that were not re-encoded). Null until that succeeds.
    image_hash: Mapped[str | None] = mapped_column(
        ForeignKey("blob.hash", ondelete="RESTRICT"), index=True
    )
    source_url: Mapped[str | None] = mapped_column(Text)
    width: Mapped[int | None]
    height: Mapped[int | None]
    caption: Mapped[str | None] = mapped_column(Text)
    # Line of the confirmed Markdown the figure follows (section 7.4).
    anchor_line: Mapped[int | None]

    relevance: Mapped[str] = mapped_column(
        Text, default=FigureRelevance.UNDECIDED, server_default=FigureRelevance.UNDECIDED
    )
    relevance_source: Mapped[str | None] = mapped_column(Text)

    description: Mapped[str | None] = mapped_column(Text)
    ocr_text: Mapped[str | None] = mapped_column(Text)
    search_vector: Mapped[Any] = tsvector_column(
        "coalesce(caption, '') || ' ' || coalesce(description, '') || ' ' || coalesce(ocr_text, '')"
    )
    enrichment_job_id: Mapped[int | None] = mapped_column(
        ForeignKey("job.id", ondelete="SET NULL"), index=True
    )

    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    report: Mapped[Report] = relationship(back_populates="figures")
    enrichment_job: Mapped[Job | None] = relationship()


class RequestReceipt(Base):
    """What a request with an idempotency key created (design 6.10).

    The same key with the same request returns the original report and job
    instead of creating another. Deleted with its report, which frees the key.
    """

    __tablename__ = "request_receipt"
    __table_args__ = (
        UniqueConstraint(
            "key_prefix", "operation", "idempotency_key", name="uq_request_receipt_key"
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    key_prefix: Mapped[str] = mapped_column(Text)
    operation: Mapped[str] = mapped_column(Text)
    idempotency_key: Mapped[str] = mapped_column(Text)
    request_hash: Mapped[str] = mapped_column(Text)
    report_id: Mapped[int] = mapped_column(ForeignKey("report.id", ondelete="CASCADE"), index=True)
    job_id: Mapped[int] = mapped_column(ForeignKey("job.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
