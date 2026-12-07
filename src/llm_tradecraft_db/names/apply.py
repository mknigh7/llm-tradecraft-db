"""The writes that decide a name (design 6.4): an entity made from it, a
mention resolved to an entity or rejected, an alias added.

An operator's decision (the resolve route) and a model's applied answer
(the name job) are written by the same functions. They differ in who is
recorded: a key's prefix, or `audit.NAMES_ACTOR`.

The callers hold the lock on the reference data, taken before any report,
and the lock of the mention's report.
"""

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from llm_tradecraft_db import audit
from llm_tradecraft_db.db.enums import AliasSource, EntitySource, MentionStatus
from llm_tradecraft_db.db.models import Entity, EntityAlias, EntityMention, ReportEntity
from llm_tradecraft_db.names import settle

MAX_NAME = 200


class Taken(Exception):
    """Another entity of the kind has the name."""


def name_of(written: str | None) -> str | None:
    """A name as a report writes it, if it can be an entity's name or an
    alias: one line of printable text without spaces around it, of a
    length a name may have. None otherwise."""
    if not written or written != written.strip() or not written.isprintable():
        return None
    return written if len(written) <= MAX_NAME else None


def names_for(name: str, written: str | None) -> list[str]:
    """The names a new entity is known by: its name and the name as the
    report writes it, once where they differ in case only."""
    return list({name.lower(): name, **({written.lower(): written} if written else {})}.values())


def held_by_any_kind(session: Session, names: list[str]) -> bool:
    """Whether an entity of any kind has one of these names, as its name
    or as an alias. An entity's own name may have no alias row."""
    # Lowered by the database on both sides, as every other comparison of
    # names is: Python and the database do not lower every letter alike.
    lowered = [func.lower(name) for name in names]
    return bool(
        session.scalar(
            select(
                or_(
                    select(Entity.id).where(func.lower(Entity.name).in_(lowered)).exists(),
                    select(EntityAlias.id)
                    .where(func.lower(EntityAlias.alias).in_(lowered))
                    .exists(),
                )
            )
        )
    )


def create_entity(
    session: Session,
    *,
    kind: str,
    name: str,
    written: str | None,
    actor: str,
    source: EntitySource,
) -> Entity:
    """Make an entity of a name, with the name as the report writes it as
    an alias. The caller has checked that no entity of the kind has either
    name. A model's entity and its aliases have the source `model`."""
    alias_source = AliasSource.MODEL if source == EntitySource.MODEL else AliasSource.OPERATOR
    entity = Entity(kind=kind, name=name, source=source, created_by_key_prefix=actor)
    entity.aliases.extend(
        EntityAlias(kind=kind, alias=alias, source=alias_source)
        for alias in names_for(name, written)
    )
    session.add(entity)
    session.flush()
    audit.record(
        session, actor=actor, action="entity.create", target_type="entity", target_id=entity.id
    )
    return entity


def add_alias(session: Session, entity: Entity, alias: str, actor: str) -> EntityAlias | None:
    """Make a name the operator's alias of the entity. None when it is one
    already. Raises `Taken` when another entity of the kind has the name.
    The caller also holds the lock on the entity."""
    row = session.scalar(
        select(EntityAlias).where(
            EntityAlias.kind == entity.kind, func.lower(EntityAlias.alias) == func.lower(alias)
        )
    )
    holder = settle.holder(session, entity.kind, alias)
    if holder is not None and holder != entity.id:
        raise Taken
    if row is None:
        row = EntityAlias(entity_id=entity.id, kind=entity.kind, alias=alias)
        session.add(row)
    elif row.source == AliasSource.OPERATOR:
        return None
    row.source = AliasSource.OPERATOR
    session.flush()
    audit.record(
        session,
        actor=actor,
        action="entity.alias.add",
        target_type="entity",
        target_id=entity.id,
        detail={"alias_id": row.id},
    )
    return row


def write(
    session: Session,
    mention: EntityMention,
    entity: Entity | None,
    *,
    action: str,
    actor: str,
    detail: dict[str, int] | None = None,
) -> None:
    """Resolve a waiting mention to an entity and link its report to it,
    or, with no entity, reject it. `action` is the audit row's: `resolve`,
    `create` or `reject`."""
    if entity is None:
        mention.status = MentionStatus.REJECTED
    else:
        mention.status = MentionStatus.RESOLVED
        mention.entity_id, mention.resolved_kind = entity.id, entity.kind
        mention.candidates = []
    mention.resolved_at = func.now()
    mention.resolved_by_key_prefix = actor
    # The link refers to the mention as resolved, so that is written first.
    session.flush()
    if entity is not None:
        session.add(
            ReportEntity(report_id=mention.report_id, entity_id=entity.id, mention_id=mention.id)
        )
    audit.record(
        session,
        actor=actor,
        action=f"mention.{action}",
        target_type="entity_mention",
        target_id=mention.id,
        detail={
            "report_id": mention.report_id,
            "entity_id": entity.id if entity else None,
            **(detail or {}),
        },
    )
    session.flush()
