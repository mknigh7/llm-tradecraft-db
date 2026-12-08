"""Links from evidence to reference data, each with provenance (design 5.2, 6.3, 6.4)."""

from datetime import datetime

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
from sqlalchemy.orm import Mapped, mapped_column

from llm_tradecraft_db.db.base import Base, enum_check
from llm_tradecraft_db.db.enums import (
    Confidence,
    MappingClassification,
    MappingRunKind,
    ReviewReason,
)

# A link comes from a mention or from an operator.
HAS_PROVENANCE = "mention_id IS NOT NULL OR asserted_by_key_prefix IS NOT NULL"


class MappingRun(Base):
    """One technique mapping pass over an extraction's behaviors (section 6.8)."""

    __tablename__ = "mapping_run"
    __table_args__ = (
        ForeignKeyConstraint(
            ["extraction_id", "report_id"],
            ["extraction.id", "extraction.report_id"],
            name="fk_mapping_run_extraction",
            ondelete="CASCADE",
        ),
        UniqueConstraint("id", "extraction_id", "attack_version_id"),
        CheckConstraint(enum_check("kind", MappingRunKind), name="kind"),
        CheckConstraint(
            "kind <> 'model' OR (prompt_version IS NOT NULL AND model_alias IS NOT NULL"
            " AND model_id IS NOT NULL)",
            name="model_run_records_model",
        ),
        CheckConstraint("input_tokens >= 0 AND output_tokens >= 0", name="tokens_nonnegative"),
        Index("ix_mapping_run_extraction_id", "extraction_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    extraction_id: Mapped[int] = mapped_column(BigInteger)
    report_id: Mapped[int] = mapped_column(BigInteger)
    job_id: Mapped[int | None] = mapped_column(
        ForeignKey("job.id", ondelete="SET NULL"), index=True
    )
    # An ATT&CK release cannot be removed while mappings were made against it.
    attack_version_id: Mapped[int] = mapped_column(ForeignKey("attack_version.id"), index=True)
    kind: Mapped[str] = mapped_column(Text)
    prompt_version: Mapped[str | None] = mapped_column(Text)
    model_alias: Mapped[str | None] = mapped_column(Text)
    model_id: Mapped[str | None] = mapped_column(Text)
    input_tokens: Mapped[int | None]
    output_tokens: Mapped[int | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class BehaviorTechnique(Base):
    """A behavior mapped to a technique as of one ATT&CK release.

    Rows are retained when a later run supersedes them; `is_active` marks the
    current ones.
    """

    __tablename__ = "behavior_technique"
    __table_args__ = (
        ForeignKeyConstraint(
            ["behavior_id", "extraction_id"],
            ["behavior.id", "behavior.extraction_id"],
            name="fk_behavior_technique_behavior",
            ondelete="CASCADE",
        ),
        # Same extraction as the behavior, same release as the technique.
        ForeignKeyConstraint(
            ["mapping_run_id", "extraction_id", "attack_version_id"],
            ["mapping_run.id", "mapping_run.extraction_id", "mapping_run.attack_version_id"],
            name="fk_behavior_technique_run",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["technique_id", "attack_version_id"],
            ["technique.id", "technique.attack_version_id"],
            name="fk_behavior_technique_technique",
        ),
        UniqueConstraint("mapping_run_id", "behavior_id", "technique_id"),
        UniqueConstraint("id", "behavior_id"),
        # A remap replaces a mapping of the same behavior. Deferred, because
        # deleting a report removes both rows through separate cascade paths.
        ForeignKeyConstraint(
            ["remapped_from_id", "behavior_id"],
            ["behavior_technique.id", "behavior_technique.behavior_id"],
            name="fk_behavior_technique_remapped_from",
            deferrable=True,
            initially="DEFERRED",
        ),
        CheckConstraint("remapped_from_id <> id", name="not_remapped_from_itself"),
        Index("ix_behavior_technique_remapped_from_id", "remapped_from_id"),
        Index(
            "uq_behavior_technique_active",
            "behavior_id",
            "technique_id",
            unique=True,
            postgresql_where=text("is_active"),
        ),
        CheckConstraint(enum_check("classification", MappingClassification), name="classification"),
        CheckConstraint(enum_check("confidence", Confidence), name="confidence"),
        CheckConstraint(enum_check("review_reason", ReviewReason), name="review_reason"),
        CheckConstraint("review_reason IS NULL OR needs_review", name="reason_only_while_flagged"),
        Index("ix_behavior_technique_technique_id", "technique_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    behavior_id: Mapped[int] = mapped_column(BigInteger)
    extraction_id: Mapped[int] = mapped_column(BigInteger)
    mapping_run_id: Mapped[int] = mapped_column(BigInteger)
    attack_version_id: Mapped[int] = mapped_column(BigInteger)
    technique_id: Mapped[int] = mapped_column(BigInteger)

    classification: Mapped[str] = mapped_column(Text)
    confidence: Mapped[str] = mapped_column(Text)
    rationale: Mapped[str | None] = mapped_column(Text)

    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    # Set by an upgrade remap that could not follow a revoked-by link cleanly.
    needs_review: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    # Which rule of the remap flagged it. Null on a mapping flagged before
    # reasons were recorded.
    review_reason: Mapped[str | None] = mapped_column(Text)
    # The mapping this one replaced after an ATT&CK upgrade.
    remapped_from_id: Mapped[int | None] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class ReportEntity(Base):
    """A report linked to a canonical entity, by a resolved mention or an operator."""

    __tablename__ = "report_entity"
    __table_args__ = (
        # The mention must be in this report and resolved to this entity.
        ForeignKeyConstraint(
            ["mention_id", "report_id", "entity_id"],
            ["entity_mention.id", "entity_mention.report_id", "entity_mention.entity_id"],
            name="fk_report_entity_mention",
            ondelete="CASCADE",
        ),
        UniqueConstraint("mention_id"),
        Index(
            "uq_report_entity_operator_link",
            "report_id",
            "entity_id",
            unique=True,
            postgresql_where=text("mention_id IS NULL"),
        ),
        CheckConstraint(HAS_PROVENANCE, name="has_provenance"),
        CheckConstraint(enum_check("confidence", Confidence), name="confidence"),
        Index("ix_report_entity_report_id", "report_id"),
        Index("ix_report_entity_entity_id", "entity_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    report_id: Mapped[int] = mapped_column(ForeignKey("report.id", ondelete="CASCADE"))
    entity_id: Mapped[int] = mapped_column(ForeignKey("entity.id"))
    mention_id: Mapped[int | None] = mapped_column(BigInteger)
    # Attribution confidence for this report.
    confidence: Mapped[str | None] = mapped_column(Text)
    asserted_by_key_prefix: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class BehaviorProcedure(Base):
    """Operator-curated link from a behavior to a procedure."""

    __tablename__ = "behavior_procedure"

    behavior_id: Mapped[int] = mapped_column(
        ForeignKey("behavior.id", ondelete="CASCADE"), primary_key=True
    )
    procedure_id: Mapped[int] = mapped_column(
        ForeignKey("procedure.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    asserted_by_key_prefix: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class AttributionRun(Base):
    """One pass in which a model said which of an extraction's names each
    of its behaviors belongs to (design 6.11)."""

    __tablename__ = "attribution_run"
    __table_args__ = (
        ForeignKeyConstraint(
            ["extraction_id", "report_id"],
            ["extraction.id", "extraction.report_id"],
            name="fk_attribution_run_extraction",
            ondelete="CASCADE",
        ),
        UniqueConstraint("id", "extraction_id"),
        CheckConstraint("input_tokens >= 0 AND output_tokens >= 0", name="tokens_nonnegative"),
        Index("ix_attribution_run_extraction_id", "extraction_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    extraction_id: Mapped[int] = mapped_column(BigInteger)
    report_id: Mapped[int] = mapped_column(BigInteger)
    job_id: Mapped[int | None] = mapped_column(
        ForeignKey("job.id", ondelete="SET NULL"), index=True
    )
    prompt_version: Mapped[str] = mapped_column(Text)
    model_alias: Mapped[str] = mapped_column(Text)
    # Null when the extraction had no behavior or no name, and no model
    # was asked.
    model_id: Mapped[str | None] = mapped_column(Text)
    input_tokens: Mapped[int | None]
    output_tokens: Mapped[int | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class BehaviorMention(Base):
    """A behavior and a name of the same extraction that it belongs to: the
    actor the report says did it, or software it was done with.

    The link is to the name as the report writes it. The entity follows
    from what the mention is resolved to, so nothing here changes when a
    name is decided, reopened, or its entity deleted. An extraction has
    the links of its latest run only.
    """

    __tablename__ = "behavior_mention"
    __table_args__ = (
        ForeignKeyConstraint(
            ["behavior_id", "extraction_id"],
            ["behavior.id", "behavior.extraction_id"],
            name="fk_behavior_mention_behavior",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["mention_id", "extraction_id"],
            ["entity_mention.id", "entity_mention.extraction_id"],
            name="fk_behavior_mention_mention",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["attribution_run_id", "extraction_id"],
            ["attribution_run.id", "attribution_run.extraction_id"],
            name="fk_behavior_mention_run",
            ondelete="CASCADE",
        ),
        Index("ix_behavior_mention_mention_id", "mention_id"),
        Index("ix_behavior_mention_extraction_id", "extraction_id"),
        Index("ix_behavior_mention_attribution_run_id", "attribution_run_id"),
    )

    behavior_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    mention_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    extraction_id: Mapped[int] = mapped_column(BigInteger)
    attribution_run_id: Mapped[int] = mapped_column(BigInteger)
