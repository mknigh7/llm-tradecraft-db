"""Operator curation: clusters, tags, campaigns, briefs (design 5.3, 6.5, 9)."""

from datetime import date, datetime
from typing import Any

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
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from llm_tradecraft_db.db.base import OWNED, Base, enum_check
from llm_tradecraft_db.db.enums import CampaignStatus


class Cluster(Base):
    """Operator-managed group of reports describing the same activity.

    Membership is `report.cluster_id`. The merged view is a query, not stored.
    """

    __tablename__ = "cluster"
    __table_args__ = (Index("uq_cluster_name", text("lower(name)"), unique=True),)

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    # Free text, including conflicts between vendors.
    notes: Mapped[str | None] = mapped_column(Text)
    created_by_key_prefix: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


class Tag(Base):
    """A label: a key with an optional value, such as `sector:finance`.

    Campaign membership is never a tag (section 5.3), so the `campaign` key
    is refused.
    """

    __tablename__ = "tag"
    __table_args__ = (
        UniqueConstraint("key", "value", postgresql_nulls_not_distinct=True),
        CheckConstraint("key ~ '^[a-z0-9][a-z0-9_-]*$'", name="key_format"),
        CheckConstraint("key <> 'campaign'", name="no_campaign_namespace"),
        CheckConstraint("value <> ''", name="value_not_empty"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    key: Mapped[str] = mapped_column(Text)
    value: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class ReportTag(Base):
    __tablename__ = "report_tag"

    report_id: Mapped[int] = mapped_column(
        ForeignKey("report.id", ondelete="CASCADE"), primary_key=True
    )
    tag_id: Mapped[int] = mapped_column(
        ForeignKey("tag.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    applied_by_key_prefix: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class BehaviorTag(Base):
    __tablename__ = "behavior_tag"

    behavior_id: Mapped[int] = mapped_column(
        ForeignKey("behavior.id", ondelete="CASCADE"), primary_key=True
    )
    tag_id: Mapped[int] = mapped_column(
        ForeignKey("tag.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    applied_by_key_prefix: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class FigureTag(Base):
    __tablename__ = "figure_tag"

    figure_id: Mapped[int] = mapped_column(
        ForeignKey("figure.id", ondelete="CASCADE"), primary_key=True
    )
    tag_id: Mapped[int] = mapped_column(
        ForeignKey("tag.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    applied_by_key_prefix: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class BriefTag(Base):
    __tablename__ = "brief_tag"

    brief_id: Mapped[int] = mapped_column(
        ForeignKey("brief.id", ondelete="CASCADE"), primary_key=True
    )
    tag_id: Mapped[int] = mapped_column(
        ForeignKey("tag.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    applied_by_key_prefix: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class EmulationCampaign(Base):
    """One of our emulation campaigns. Owns briefs; cannot be deleted while it has any."""

    __tablename__ = "emulation_campaign"
    __table_args__ = (
        Index("uq_emulation_campaign_name", text("lower(name)"), unique=True),
        CheckConstraint(enum_check("status", CampaignStatus), name="status"),
        CheckConstraint("period_end >= period_start", name="period_ordered"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    period_start: Mapped[date]
    period_end: Mapped[date]
    objective: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(
        Text, default=CampaignStatus.PLANNED, server_default=CampaignStatus.PLANNED
    )
    created_by_key_prefix: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


class CampaignReport(Base):
    """A report that fed a campaign."""

    __tablename__ = "campaign_report"

    campaign_id: Mapped[int] = mapped_column(
        ForeignKey("emulation_campaign.id", ondelete="CASCADE"), primary_key=True
    )
    report_id: Mapped[int] = mapped_column(
        ForeignKey("report.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    linked_by_key_prefix: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class CampaignBehavior(Base):
    """A behavior emulated in a campaign. Its report must be linked to the campaign.

    Whether the link is superseded is derived: the behavior's extraction is no
    longer its report's active one (section 6.8).
    """

    __tablename__ = "campaign_behavior"
    __table_args__ = (
        ForeignKeyConstraint(
            ["campaign_id", "report_id"],
            ["campaign_report.campaign_id", "campaign_report.report_id"],
            name="fk_campaign_behavior_campaign_report",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["behavior_id", "report_id"],
            ["behavior.id", "behavior.report_id"],
            name="fk_campaign_behavior_behavior",
            ondelete="CASCADE",
        ),
        Index("ix_campaign_behavior_behavior_id", "behavior_id"),
        Index("ix_campaign_behavior_campaign_id_report_id", "campaign_id", "report_id"),
    )

    campaign_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    behavior_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    report_id: Mapped[int] = mapped_column(BigInteger)
    linked_by_key_prefix: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Brief(Base):
    """One drafted version of a campaign's emulation brief. Immutable (trigger)."""

    __tablename__ = "brief"
    __table_args__ = (
        UniqueConstraint("campaign_id", "version"),
        CheckConstraint("version >= 1", name="version_positive"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    campaign_id: Mapped[int] = mapped_column(ForeignKey("emulation_campaign.id"))
    version: Mapped[int]
    # Validated brief; behavior references inside it are behavior IDs.
    content: Mapped[dict[str, Any]]
    prompt_version: Mapped[str] = mapped_column(Text)
    model_alias: Mapped[str] = mapped_column(Text)
    model_id: Mapped[str] = mapped_column(Text)
    job_id: Mapped[int | None] = mapped_column(
        ForeignKey("job.id", ondelete="SET NULL"), index=True
    )
    created_by_key_prefix: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    sources: Mapped[list[BriefSource]] = relationship(cascade=OWNED, passive_deletes="all")


class BriefSource(Base):
    """A report a brief was drafted from. Frozen once written (trigger).

    If the report is later deleted the row stays: `report_id` becomes null,
    and the snapshot keeps the original ID and the title as drafted.
    """

    __tablename__ = "brief_source"
    __table_args__ = (
        UniqueConstraint("brief_id", "report_id_snapshot"),
        # Target for behavior references, which must stay within one brief.
        UniqueConstraint("brief_id", "id"),
        CheckConstraint(
            "report_id IS NULL OR report_id = report_id_snapshot", name="snapshot_matches"
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    brief_id: Mapped[int] = mapped_column(ForeignKey("brief.id", ondelete="CASCADE"))
    report_id: Mapped[int | None] = mapped_column(
        ForeignKey("report.id", ondelete="SET NULL"), index=True
    )
    report_id_snapshot: Mapped[int] = mapped_column(BigInteger)
    report_title: Mapped[str | None] = mapped_column(Text)


class BriefBehavior(Base):
    """A behavior a brief refers to. Frozen once written (trigger).

    An index of the behavior IDs inside `brief.content`, one row per distinct
    behavior. It outlives the behavior: `behavior_id` becomes null when the
    behavior is deleted and the snapshot keeps the original ID, so the brief
    can still show which of its sources the lost reference came from.

    Campaign membership is checked when the brief is drafted and is not a
    lasting dependency, so there is no link to `campaign_behavior`.
    """

    __tablename__ = "brief_behavior"
    __table_args__ = (
        ForeignKeyConstraint(
            ["brief_id", "brief_source_id"],
            ["brief_source.brief_id", "brief_source.id"],
            name="fk_brief_behavior_source",
            ondelete="CASCADE",
        ),
        CheckConstraint(
            "behavior_id IS NULL OR behavior_id = behavior_id_snapshot", name="snapshot_matches"
        ),
        Index("ix_brief_behavior_brief_id_brief_source_id", "brief_id", "brief_source_id"),
    )

    brief_id: Mapped[int] = mapped_column(
        ForeignKey("brief.id", ondelete="CASCADE"), primary_key=True
    )
    behavior_id_snapshot: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    behavior_id: Mapped[int | None] = mapped_column(
        ForeignKey("behavior.id", ondelete="SET NULL"), index=True
    )
    brief_source_id: Mapped[int] = mapped_column(BigInteger)
