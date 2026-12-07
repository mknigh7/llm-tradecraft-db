"""Reference data: ATT&CK, canonical entities, procedures, actions (design 5.1, 6.3, 6.4)."""

from datetime import date, datetime

from sqlalchemy import (
    ARRAY,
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
from sqlalchemy.orm import Mapped, mapped_column, relationship

from llm_tradecraft_db.db.base import OWNED, Base, enum_check
from llm_tradecraft_db.db.enums import AliasSource, EntityKind, EntitySource, ToolKind

ATTACK_ID_PATTERN = r"^T[0-9]{4}(\.[0-9]{3})?$"
TEXT_ARRAY = ARRAY(Text)
EMPTY_TEXT_ARRAY = text("'{}'::text[]")


class AttackVersion(Base):
    """One imported ATT&CK release. Techniques are stored per version."""

    __tablename__ = "attack_version"
    __table_args__ = (
        UniqueConstraint("version"),
        # At most one release is the target for new mappings.
        Index(
            "uq_attack_version_current",
            "is_current",
            unique=True,
            postgresql_where=text("is_current"),
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    version: Mapped[str] = mapped_column(Text)
    released_on: Mapped[date | None]
    is_current: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    import_job_id: Mapped[int | None] = mapped_column(
        ForeignKey("job.id", ondelete="SET NULL"), index=True
    )
    imported_at: Mapped[datetime] = mapped_column(server_default=func.now())

    techniques: Mapped[list[Technique]] = relationship(cascade=OWNED, passive_deletes="all")


class Technique(Base):
    """An ATT&CK technique or sub-technique as it exists in one release."""

    __tablename__ = "technique"
    __table_args__ = (
        UniqueConstraint("attack_version_id", "attack_id"),
        UniqueConstraint("id", "attack_version_id"),
        # Parent and replacement are rows of the same release.
        ForeignKeyConstraint(
            ["parent_id", "attack_version_id"],
            ["technique.id", "technique.attack_version_id"],
            name="fk_technique_parent",
        ),
        ForeignKeyConstraint(
            ["revoked_by_id", "attack_version_id"],
            ["technique.id", "technique.attack_version_id"],
            name="fk_technique_revoked_by",
        ),
        CheckConstraint(f"attack_id ~ '{ATTACK_ID_PATTERN}'", name="attack_id_format"),
        CheckConstraint(
            "(parent_id IS NOT NULL) = (position('.' in attack_id) > 0)", name="parent_iff_sub"
        ),
        CheckConstraint("revoked_by_id IS NULL OR revoked", name="revoked_by_implies_revoked"),
        Index("ix_technique_attack_id", "attack_id"),
        Index("ix_technique_parent_id", "parent_id"),
        Index("ix_technique_revoked_by_id", "revoked_by_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    attack_version_id: Mapped[int] = mapped_column(
        ForeignKey("attack_version.id", ondelete="CASCADE")
    )
    attack_id: Mapped[str] = mapped_column(Text)
    stix_id: Mapped[str] = mapped_column(Text)
    name: Mapped[str] = mapped_column(Text)
    description: Mapped[str | None] = mapped_column(Text)
    tactics: Mapped[list[str]] = mapped_column(TEXT_ARRAY, server_default=EMPTY_TEXT_ARRAY)
    platforms: Mapped[list[str]] = mapped_column(TEXT_ARRAY, server_default=EMPTY_TEXT_ARRAY)
    data_sources: Mapped[list[str]] = mapped_column(TEXT_ARRAY, server_default=EMPTY_TEXT_ARRAY)
    detection: Mapped[str | None] = mapped_column(Text)
    url: Mapped[str | None] = mapped_column(Text)

    parent_id: Mapped[int | None] = mapped_column(BigInteger)
    deprecated: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    revoked: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    revoked_by_id: Mapped[int | None] = mapped_column(BigInteger)


class Entity(Base):
    """A canonical actor, tool, or malware family."""

    __tablename__ = "entity"
    __table_args__ = (
        UniqueConstraint("id", "kind"),
        Index("uq_entity_kind_name", "kind", text("lower(name)"), unique=True),
        CheckConstraint(enum_check("kind", EntityKind), name="kind"),
        CheckConstraint(enum_check("source", EntitySource), name="source"),
        CheckConstraint(enum_check("tool_kind", ToolKind), name="tool_kind"),
        CheckConstraint("tool_kind IS NULL OR kind = 'tool'", name="tool_kind_only_for_tools"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    kind: Mapped[str] = mapped_column(Text)
    name: Mapped[str] = mapped_column(Text)
    description: Mapped[str | None] = mapped_column(Text)
    # Who maintains the name and description. An operator's entity keeps both
    # when an ATT&CK import later gives it an ATT&CK ID.
    source: Mapped[str] = mapped_column(
        Text, default=EntitySource.OPERATOR, server_default=EntitySource.OPERATOR
    )
    # ATT&CK group or software ID (G0016, S0002) when it matches one.
    attack_id: Mapped[str | None] = mapped_column(Text)
    tool_kind: Mapped[str | None] = mapped_column(Text)
    # Can we legally and practically use it.
    reproducibility_notes: Mapped[str | None] = mapped_column(Text)
    created_by_key_prefix: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    aliases: Mapped[list[EntityAlias]] = relationship(cascade=OWNED, passive_deletes="all")


class EntityAlias(Base):
    """A name an entity is known by. The canonical name is stored as an alias too.

    Unique per kind, ignoring case, so an exact alias match is unambiguous.
    """

    __tablename__ = "entity_alias"
    __table_args__ = (
        ForeignKeyConstraint(
            ["entity_id", "kind"],
            ["entity.id", "entity.kind"],
            name="fk_entity_alias_entity",
            ondelete="CASCADE",
        ),
        Index("uq_entity_alias_kind_alias", "kind", text("lower(alias)"), unique=True),
        Index("ix_entity_alias_entity_id", "entity_id"),
        CheckConstraint(enum_check("source", AliasSource), name="source"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    entity_id: Mapped[int] = mapped_column(BigInteger)
    kind: Mapped[str] = mapped_column(Text)
    alias: Mapped[str] = mapped_column(Text)
    source: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Procedure(Base):
    """A specific way of performing a technique. Ours; does not churn with ATT&CK.

    The technique is held as a bare ATT&CK ID, not a link to one release's row.
    """

    __tablename__ = "procedure"
    __table_args__ = (
        Index(
            "uq_procedure_technique_name", "technique_attack_id", text("lower(name)"), unique=True
        ),
        CheckConstraint(
            f"technique_attack_id ~ '{ATTACK_ID_PATTERN}'", name="technique_attack_id_format"
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    technique_attack_id: Mapped[str] = mapped_column(Text)
    name: Mapped[str] = mapped_column(Text)
    description: Mapped[str | None] = mapped_column(Text)
    platform: Mapped[str | None] = mapped_column(Text)
    created_by_key_prefix: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Action(Base):
    """Thin reference to an MSV action or equivalent emulation unit."""

    __tablename__ = "action"
    __table_args__ = (UniqueConstraint("external_id"),)

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    external_id: Mapped[str] = mapped_column(Text)
    name: Mapped[str] = mapped_column(Text)
    description: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class ProcedureAction(Base):
    __tablename__ = "procedure_action"

    procedure_id: Mapped[int] = mapped_column(
        ForeignKey("procedure.id", ondelete="CASCADE"), primary_key=True
    )
    action_id: Mapped[int] = mapped_column(
        ForeignKey("action.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    asserted_by_key_prefix: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
