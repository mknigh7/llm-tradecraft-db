"""Evidence: extractions and the rows normalized from them (design 5.1, 6.4, 6.8).

Every evidence row carries its `report_id` next to its parent key, and the
foreign keys are composite. That makes the database guarantee that a behavior,
its citations, and any cited figure all belong to the same report, and that a
report's active extraction is one of its own.

Triggers freeze evidence content against updates and reject deleting an
evidence row while its report exists: evidence goes only with its report.

Citations are a line range into the report's confirmed Markdown or a figure.
The database checks the shape; the application checks the range against
`report.line_count` before storing anything.
"""

from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Identity,
    Index,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from llm_tradecraft_db.db.base import OWNED, Base, enum_check
from llm_tradecraft_db.db.enums import (
    BehaviorClassification,
    Confidence,
    EntityKind,
    MentionStatus,
    TechnicalDetailKind,
)
from llm_tradecraft_db.db.models.search import tsvector_column, tsvector_index


def source_location_checks() -> tuple[CheckConstraint, ...]:
    """Constraints for a row citing exactly one line range or one figure."""
    return (
        CheckConstraint("(figure_id IS NULL) <> (start_line IS NULL)", name="one_source_location"),
        CheckConstraint("(start_line IS NULL) = (end_line IS NULL)", name="line_range_complete"),
        CheckConstraint("start_line >= 1 AND end_line >= start_line", name="line_range_valid"),
    )


def figure_in_same_report() -> ForeignKeyConstraint:
    # Deferred to commit. Deleting a report removes the figure and the citing
    # row through separate cascade paths, and an immediate check would see the
    # figure go first. Deleting a cited figure on its own still fails.
    return ForeignKeyConstraint(
        ["figure_id", "report_id"],
        ["figure.id", "figure.report_id"],
        deferrable=True,
        initially="DEFERRED",
    )


def extraction_in_same_report() -> ForeignKeyConstraint:
    return ForeignKeyConstraint(
        ["extraction_id", "report_id"],
        ["extraction.id", "extraction.report_id"],
        ondelete="CASCADE",
    )


class Extraction(Base):
    """One validated extraction run over a report. Never overwritten (section 6.8)."""

    __tablename__ = "extraction"
    __table_args__ = (
        UniqueConstraint("id", "report_id"),
        CheckConstraint("input_tokens >= 0 AND output_tokens >= 0", name="tokens_nonnegative"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    report_id: Mapped[int] = mapped_column(ForeignKey("report.id", ondelete="CASCADE"), index=True)
    job_id: Mapped[int | None] = mapped_column(
        ForeignKey("job.id", ondelete="SET NULL"), index=True
    )

    # The validated evidence document: behaviors and limitations.
    document: Mapped[dict[str, Any]]
    prompt_version: Mapped[str] = mapped_column(Text)
    schema_version: Mapped[str] = mapped_column(Text)
    model_alias: Mapped[str] = mapped_column(Text)
    # Provider model identity the alias resolved to at run time.
    model_id: Mapped[str] = mapped_column(Text)
    input_tokens: Mapped[int | None]
    output_tokens: Mapped[int | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    behaviors: Mapped[list[Behavior]] = relationship(
        cascade=OWNED, passive_deletes="all", order_by="Behavior.ordinal"
    )
    technical_details: Mapped[list[TechnicalDetail]] = relationship(
        cascade=OWNED, passive_deletes="all"
    )
    mentions: Mapped[list[EntityMention]] = relationship(cascade=OWNED, passive_deletes="all")


class Behavior(Base):
    """One behavior statement normalized from an extraction."""

    __tablename__ = "behavior"
    __table_args__ = (
        extraction_in_same_report(),
        UniqueConstraint("extraction_id", "ordinal"),
        UniqueConstraint("id", "report_id"),
        UniqueConstraint("id", "extraction_id"),
        CheckConstraint("ordinal >= 1", name="ordinal_positive"),
        CheckConstraint(
            enum_check("classification", BehaviorClassification), name="classification"
        ),
        CheckConstraint(enum_check("confidence", Confidence), name="confidence"),
        CheckConstraint("jsonb_typeof(uncertainties) = 'array'", name="uncertainties_is_array"),
        CheckConstraint("verified = (verified_at IS NOT NULL)", name="verified_has_timestamp"),
        Index("ix_behavior_report_id", "report_id"),
        tsvector_index("behavior"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    extraction_id: Mapped[int] = mapped_column(BigInteger)
    report_id: Mapped[int] = mapped_column(BigInteger)
    # Position in the extraction document.
    ordinal: Mapped[int]

    statement: Mapped[str] = mapped_column(Text)
    search_vector: Mapped[Any] = tsvector_column("statement")
    classification: Mapped[str] = mapped_column(Text)
    confidence: Mapped[str] = mapped_column(Text)
    uncertainties: Mapped[list[str]] = mapped_column(
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )

    # Set by an operator after reading the cited lines (section 10).
    verified: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    verified_at: Mapped[datetime | None]
    verified_by_key_prefix: Mapped[str | None] = mapped_column(Text)

    sources: Mapped[list[BehaviorSource]] = relationship(cascade=OWNED, passive_deletes="all")


class BehaviorSource(Base):
    """One citation supporting a behavior: a line range or a figure."""

    __tablename__ = "behavior_source"
    __table_args__ = (
        ForeignKeyConstraint(
            ["behavior_id", "report_id"],
            ["behavior.id", "behavior.report_id"],
            ondelete="CASCADE",
        ),
        figure_in_same_report(),
        *source_location_checks(),
        Index("ix_behavior_source_behavior_id", "behavior_id"),
        Index("ix_behavior_source_figure_id", "figure_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    behavior_id: Mapped[int] = mapped_column(BigInteger)
    report_id: Mapped[int] = mapped_column(BigInteger)
    start_line: Mapped[int | None]
    end_line: Mapped[int | None]
    figure_id: Mapped[int | None] = mapped_column(BigInteger)


class TechnicalDetail(Base):
    """A reproducible detail: command line, path, registry key and so on.

    Belongs to an extraction, and to one of its behaviors when the report
    ties the detail to a specific behavior.
    """

    __tablename__ = "technical_detail"
    __table_args__ = (
        extraction_in_same_report(),
        ForeignKeyConstraint(
            ["behavior_id", "extraction_id"],
            ["behavior.id", "behavior.extraction_id"],
            ondelete="CASCADE",
        ),
        figure_in_same_report(),
        *source_location_checks(),
        CheckConstraint(enum_check("kind", TechnicalDetailKind), name="kind"),
        Index("ix_technical_detail_extraction_id_kind", "extraction_id", "kind"),
        Index("ix_technical_detail_behavior_id", "behavior_id"),
        Index("ix_technical_detail_figure_id", "figure_id"),
        tsvector_index("technical_detail"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    extraction_id: Mapped[int] = mapped_column(BigInteger)
    report_id: Mapped[int] = mapped_column(BigInteger)
    behavior_id: Mapped[int | None] = mapped_column(BigInteger)

    kind: Mapped[str] = mapped_column(Text)
    value: Mapped[str] = mapped_column(Text)
    # Not stemmed: command lines and paths are matched as written.
    search_vector: Mapped[Any] = tsvector_column("value", config="simple")
    platform: Mapped[str | None] = mapped_column(Text)
    privilege_required: Mapped[str | None] = mapped_column(Text)

    start_line: Mapped[int | None]
    end_line: Mapped[int | None]
    figure_id: Mapped[int | None] = mapped_column(BigInteger)


RESOLVED_KIND_FITS = (
    "resolved_kind IS NULL OR resolved_kind = entity_kind"
    " OR (resolved_kind IN ('tool', 'malware') AND entity_kind IN ('tool', 'malware'))"
)


class EntityMention(Base):
    """A surface name the extraction found (section 6.4).

    Resolved to a canonical entity by an exact alias match, an operator, or
    a model's answer.
    """

    __tablename__ = "entity_mention"
    __table_args__ = (
        extraction_in_same_report(),
        figure_in_same_report(),
        # `resolved_kind` is the kind of the entity the mention went to.
        ForeignKeyConstraint(
            ["entity_id", "resolved_kind"],
            ["entity.id", "entity.kind"],
            name="fk_entity_mention_entity",
        ),
        CheckConstraint(
            "(resolved_kind IS NULL) = (entity_id IS NULL)", name="resolved_kind_with_entity"
        ),
        # The entity is of the kind the report gave the name, or the two are
        # tool and malware: a report calls a tool what ATT&CK lists as
        # malware. An actor is never software.
        CheckConstraint(RESOLVED_KIND_FITS, name="resolved_kind_fits"),
        # Target for entity links, which must match the report and the entity.
        UniqueConstraint("id", "report_id", "entity_id"),
        UniqueConstraint("id", "extraction_id", "entity_id"),
        # Target for a behavior's link to the name, resolved or not.
        UniqueConstraint("id", "extraction_id"),
        *source_location_checks(),
        CheckConstraint(
            "(status = 'resolved') = (entity_id IS NOT NULL)", name="resolved_has_entity"
        ),
        Index("ix_entity_mention_entity_id", "entity_id"),
        CheckConstraint(enum_check("entity_kind", EntityKind), name="entity_kind"),
        CheckConstraint(enum_check("status", MentionStatus), name="status"),
        CheckConstraint("jsonb_typeof(candidates) = 'array'", name="candidates_is_array"),
        CheckConstraint(
            "suggestion IS NULL OR jsonb_typeof(suggestion) = 'object'",
            name="suggestion_is_object",
        ),
        Index("ix_entity_mention_extraction_id", "extraction_id"),
        Index("ix_entity_mention_figure_id", "figure_id"),
        Index("ix_entity_mention_status", "status"),
        tsvector_index("entity_mention"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    extraction_id: Mapped[int] = mapped_column(BigInteger)
    report_id: Mapped[int] = mapped_column(BigInteger)

    # Text exactly as written in the report.
    surface_text: Mapped[str] = mapped_column(Text)
    # Makes a report findable by a name before the mention is resolved.
    search_vector: Mapped[Any] = tsvector_column("surface_text", config="simple")
    entity_kind: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(
        Text, default=MentionStatus.UNRESOLVED, server_default=MentionStatus.UNRESOLVED
    )
    entity_id: Mapped[int | None] = mapped_column(BigInteger)
    # The kind of that entity; null unless resolved. It is `entity_kind`,
    # or the other of tool and malware.
    resolved_kind: Mapped[str | None] = mapped_column(Text)
    resolved_at: Mapped[datetime | None]
    # Null when an exact alias match resolved the mention. A key prefix for
    # an operator's decision; `audit.NAMES_ACTOR` for one made from a
    # model's answer.
    resolved_by_key_prefix: Mapped[str | None] = mapped_column(Text)
    # Entities with a similar name; they never resolve a mention.
    candidates: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB, default=list, server_default=text("'[]'::jsonb")
    )
    # What a model answered when asked what the name is, applied or not.
    # Null until one was asked, and None is stored as that null.
    suggestion: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    # Set when an operator puts a decided mention back to waiting. From
    # then on only an operator decides it.
    reopened_at: Mapped[datetime | None]

    start_line: Mapped[int | None]
    end_line: Mapped[int | None]
    figure_id: Mapped[int | None] = mapped_column(BigInteger)
