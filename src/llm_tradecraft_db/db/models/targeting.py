"""Who a report says was attacked: the sectors, countries and regions a
model read from it, each with the place that states it and the actor
names it is said of (design 6.11)."""

from datetime import datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Identity,
    Index,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from llm_tradecraft_db import targets
from llm_tradecraft_db.db.base import Base, enum_check
from llm_tradecraft_db.db.enums import TargetKind
from llm_tradecraft_db.db.models.evidence import figure_in_same_report, source_location_checks


def _listed(kind: TargetKind, values: dict) -> str:
    return f"kind <> '{kind.value}' OR value IN ({', '.join(repr(v) for v in values)})"


class TargetingRun(Base):
    """One pass in which a model read a report for who was attacked."""

    __tablename__ = "targeting_run"
    __table_args__ = (
        ForeignKeyConstraint(
            ["extraction_id", "report_id"],
            ["extraction.id", "extraction.report_id"],
            name="fk_targeting_run_extraction",
            ondelete="CASCADE",
        ),
        UniqueConstraint("id", "extraction_id"),
        CheckConstraint("input_tokens >= 0 AND output_tokens >= 0", name="tokens_nonnegative"),
        Index("ix_targeting_run_extraction_id", "extraction_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    extraction_id: Mapped[int] = mapped_column(BigInteger)
    report_id: Mapped[int] = mapped_column(BigInteger)
    job_id: Mapped[int | None] = mapped_column(
        ForeignKey("job.id", ondelete="SET NULL"), index=True
    )
    prompt_version: Mapped[str] = mapped_column(Text)
    model_alias: Mapped[str] = mapped_column(Text)
    model_id: Mapped[str] = mapped_column(Text)
    input_tokens: Mapped[int | None]
    output_tokens: Mapped[int | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Target(Base):
    """One statement of a report that a sector, a country or a region was
    attacked, with the place that makes it.

    A value can stand several times in an extraction, once for each place
    it is said at: of one actor here, of another there. An extraction has
    the targets of its latest run only.
    """

    __tablename__ = "target"
    __table_args__ = (
        ForeignKeyConstraint(
            ["extraction_id", "report_id"],
            ["extraction.id", "extraction.report_id"],
            name="fk_target_extraction",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["targeting_run_id", "extraction_id"],
            ["targeting_run.id", "targeting_run.extraction_id"],
            name="fk_target_run",
            ondelete="CASCADE",
        ),
        figure_in_same_report(),
        *source_location_checks(),
        # Target for a link to an actor's name of the same extraction.
        UniqueConstraint("id", "extraction_id"),
        CheckConstraint(enum_check("kind", TargetKind), name="kind"),
        CheckConstraint(_listed(TargetKind.SECTOR, targets.SECTORS), name="sector_listed"),
        CheckConstraint(_listed(TargetKind.REGION, targets.REGIONS), name="region_listed"),
        # The application checks the code against the list of countries.
        CheckConstraint("kind <> 'country' OR value ~ '^[A-Z]{2}$'", name="country_code"),
        CheckConstraint("as_written <> ''", name="as_written_not_empty"),
        Index("ix_target_extraction_id", "extraction_id"),
        Index("ix_target_kind_value", "kind", "value"),
        Index("ix_target_targeting_run_id", "targeting_run_id"),
        Index("ix_target_figure_id", "figure_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    extraction_id: Mapped[int] = mapped_column(BigInteger)
    report_id: Mapped[int] = mapped_column(BigInteger)
    targeting_run_id: Mapped[int] = mapped_column(BigInteger)

    kind: Mapped[str] = mapped_column(Text)
    # A value of `llm_tradecraft_db.targets`: a sector, a region, or a
    # country's ISO 3166-1 alpha-2 code.
    value: Mapped[str] = mapped_column(Text)
    # The report's own words for it, such as `banks in the Gulf`.
    as_written: Mapped[str] = mapped_column(Text)

    start_line: Mapped[int | None]
    end_line: Mapped[int | None]
    figure_id: Mapped[int | None] = mapped_column(BigInteger)


class TargetMention(Base):
    """A target and an actor's name of the same extraction: the report
    says this actor attacked it.

    The link is to the name as the report writes it, as a behavior's is
    (`behavior_mention`), so nothing here changes when a name is decided.
    A target with no link is one the report gives to nobody it names.
    """

    __tablename__ = "target_mention"
    __table_args__ = (
        ForeignKeyConstraint(
            ["target_id", "extraction_id"],
            ["target.id", "target.extraction_id"],
            name="fk_target_mention_target",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["mention_id", "extraction_id"],
            ["entity_mention.id", "entity_mention.extraction_id"],
            name="fk_target_mention_mention",
            ondelete="CASCADE",
        ),
        Index("ix_target_mention_mention_id", "mention_id"),
        Index("ix_target_mention_extraction_id", "extraction_id"),
    )

    target_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    mention_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    extraction_id: Mapped[int] = mapped_column(BigInteger)
