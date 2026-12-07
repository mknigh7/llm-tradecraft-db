"""The names that are never an entity (design 6.4).

Only an operator adds to the list: by rejecting a name and asking that it
be remembered, or by deleting an entity that should not be made again. A
later report that writes a listed name under the same kind has it rejected
without anybody being asked. An alias wins over the list (`names.settle`),
so a name an entity of the kind has cannot be added, and giving a listed
name to an entity takes it off the list.

The callers hold the lock on the reference data.
"""

from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from llm_tradecraft_db import audit
from llm_tradecraft_db.db.models import Entity, EntityAlias, RejectedName
from llm_tradecraft_db.names import settle

MAX_NAME = 200


class Unusable(Exception):
    """The name cannot be kept: it is empty or too long."""


class Held(Exception):
    """An entity of the kind has the name as an alias, so the list could
    never decide it."""


@dataclass
class Added:
    entry: RejectedName
    # False when the list had the name already.
    new: bool
    # The waiting names it rejected.
    rejected: int


def usable(name: str | None) -> bool:
    """Whether a name can be listed. It is kept exactly as a report writes
    it, since that is what a later report is compared with; extraction has
    already cleaned it. Only the length is bounded, as an alias's is."""
    return bool(name) and len(name) <= MAX_NAME


def find(session: Session, kind: str, name: str) -> RejectedName | None:
    return session.scalar(
        select(RejectedName).where(
            RejectedName.kind == kind, func.lower(RejectedName.name) == func.lower(name)
        )
    )


def add(session: Session, kind: str, name: str, *, actor: str) -> Added:
    """Put a name on the list for a kind, and reject the names that wait
    for an operator under it. Raises `Unusable` or `Held`."""
    if not usable(name):
        raise Unusable
    # An alias, as in the order of precedence: an entity's own name that
    # has no alias row resolves nothing, so it does not keep a name off.
    held = session.scalar(
        select(EntityAlias.entity_id).where(
            EntityAlias.kind == kind, func.lower(EntityAlias.alias) == func.lower(name)
        )
    )
    if held is not None:
        raise Held
    entry = find(session, kind, name)
    new = entry is None
    if new:
        entry = RejectedName(kind=kind, name=name, created_by=actor)
        session.add(entry)
        session.flush()
        audit.record(
            session,
            actor=actor,
            action="rejected_name.add",
            target_type="rejected_name",
            target_id=entry.id,
            detail={"kind": kind},
        )
    # Also for an entry that was there: a report that was being written to
    # when it was added still has the name waiting.
    return Added(entry=entry, new=new, rejected=settle.carry_rejection(session, entry, actor))


def forget(session: Session, kind: str, names: Sequence[str], *, actor: str) -> None:
    """Take names off the list for a kind because an entity of the kind now
    has them. Names that are not on it are passed over."""
    for name in names:
        entry = find(session, kind, name)
        if entry is not None:
            _remove(session, entry, actor=actor, reason="entity")
    session.flush()


def remove(session: Session, entry_id: int, *, actor: str) -> bool:
    """Take an entry off the list. Names it rejected stay rejected. False
    when there is no such entry."""
    entry = session.get(RejectedName, entry_id, with_for_update=True)
    if entry is None:
        return False
    _remove(session, entry, actor=actor, reason="operator")
    session.flush()
    return True


def _remove(session: Session, entry: RejectedName, *, actor: str, reason: str) -> None:
    audit.record(
        session,
        actor=actor,
        action="rejected_name.remove",
        target_type="rejected_name",
        target_id=entry.id,
        detail={"kind": entry.kind, "reason": reason},
    )
    session.delete(entry)


def listed(
    session: Session, *, kind: str | None = None, before: int | None = None, limit: int = 100
) -> list[tuple[RejectedName, int | None, str | None]]:
    """The list, newest first. With each entry, the ID and the name of the
    entity of its kind that has the name as an alias, if an ATT&CK import
    has brought one since: the alias wins, so the entry decides nothing."""
    query = (
        select(RejectedName, Entity.id, Entity.name)
        .outerjoin(
            EntityAlias,
            and_(
                EntityAlias.kind == RejectedName.kind,
                func.lower(EntityAlias.alias) == func.lower(RejectedName.name),
            ),
        )
        .outerjoin(Entity, Entity.id == EntityAlias.entity_id)
        .order_by(RejectedName.id.desc())
        .limit(limit)
    )
    if kind is not None:
        query = query.where(RejectedName.kind == kind)
    if before is not None:
        query = query.where(RejectedName.id < before)
    return [(entry, entity_id, name) for entry, entity_id, name in session.execute(query)]
