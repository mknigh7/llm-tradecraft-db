"""What becomes of a waiting name without anybody being asked (design 6.4).

One order of precedence, for the resolution job, for a name carried over
to other reports and for the job that asks a model:

1. an entity of the name's kind has it as an alias: resolved to it;
2. the name is on the "never an entity" list for its kind: rejected;
3. the name was taken as a tool or as malware, and an entity of the other
   of the two has it as an alias: resolved to that entity;
4. otherwise it waits.

Tool and malware are one set of names here and nowhere else: a report
calls Cobalt Strike a tool and ATT&CK lists it as malware. An actor is
never matched with software.

A name an operator put back to waiting (`reopened_at`) is outside the
order: only an operator decides it again.

Every caller holds the lock on the reference data (`lock_reference_data`),
taken before any report, and the lock of each report it writes to. The
first is what keeps an entity from being deleted while a link to it is
written.
"""

from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import ColumnElement, and_, exists, func, or_, select
from sqlalchemy.orm import Session

from llm_tradecraft_db import audit
from llm_tradecraft_db.db.enums import SOFTWARE, MentionStatus, kinds_for
from llm_tradecraft_db.db.models import (
    Entity,
    EntityAlias,
    EntityMention,
    RejectedName,
    Report,
    ReportEntity,
)

MAX_CANDIDATES = 10


@dataclass
class Settled:
    resolved: list[EntityMention] = field(default_factory=list)
    rejected: list[EntityMention] = field(default_factory=list)
    waiting: list[EntityMention] = field(default_factory=list)


def _written_as(column: Any) -> ColumnElement[bool]:
    """The column is the mention's name, ignoring case as the database does."""
    return func.lower(column) == func.lower(EntityMention.surface_text)


def _other_software(kind: Any) -> ColumnElement[bool]:
    """The mention's kind and this one are tool and malware, one each."""
    software = sorted(SOFTWARE)
    return and_(
        kind != EntityMention.entity_kind,
        kind.in_(software),
        EntityMention.entity_kind.in_(software),
    )


def decided_by_rule() -> ColumnElement[bool]:
    """A condition on a mention: the order of precedence decides its name,
    by an alias or by the list."""
    return or_(
        exists().where(
            or_(
                EntityAlias.kind == EntityMention.entity_kind,
                _other_software(EntityAlias.kind),
            ),
            _written_as(EntityAlias.alias),
        ),
        exists().where(
            RejectedName.kind == EntityMention.entity_kind, _written_as(RejectedName.name)
        ),
    )


def by_rule(
    session: Session, mention_ids: Sequence[int]
) -> tuple[dict[int, tuple[int, str]], set[int]]:
    """What the order of precedence says of these mentions, read and
    nothing written: the entity each one is resolved to, with its kind, and
    the mentions that are rejected. A mention in neither waits."""
    if not mention_ids:
        return {}, set()
    # Names and aliases are unique per kind ignoring case, so at most one
    # entity of a kind matches a mention.
    own: dict[int, tuple[int, str]] = {}
    other: dict[int, tuple[int, str]] = {}
    for mention_id, entity_id, kind, same_kind in session.execute(
        select(
            EntityMention.id,
            EntityAlias.entity_id,
            EntityAlias.kind,
            EntityAlias.kind == EntityMention.entity_kind,
        )
        .join(
            EntityAlias,
            and_(
                _written_as(EntityAlias.alias),
                or_(
                    EntityAlias.kind == EntityMention.entity_kind,
                    _other_software(EntityAlias.kind),
                ),
            ),
        )
        .where(EntityMention.id.in_(mention_ids))
    ):
        (own if same_kind else other)[mention_id] = (entity_id, kind)
    listed = set(
        session.scalars(
            select(EntityMention.id)
            .join(
                RejectedName,
                and_(
                    RejectedName.kind == EntityMention.entity_kind,
                    _written_as(RejectedName.name),
                ),
            )
            .where(EntityMention.id.in_(mention_ids))
        )
    )
    # The order: the name's own kind, then the list, then the other kind.
    rejected = listed - own.keys()
    resolved = own | {
        mention_id: to
        for mention_id, to in other.items()
        if mention_id not in own and mention_id not in rejected
    }
    return resolved, rejected


def decided_by(mention: EntityMention) -> str | None:
    """Who decided a name: `alias` (it is exactly a name of the entity),
    `list` (it is on the list of names that are never an entity), `model`
    (a model's answer was applied), `operator`, or None while it waits.

    Only an operator's decision and a model's record an actor (design 6.4).
    """
    if mention.status == MentionStatus.UNRESOLVED:
        return None
    if mention.resolved_by_key_prefix is None:
        return "alias" if mention.status == MentionStatus.RESOLVED else "list"
    return "model" if mention.resolved_by_key_prefix == audit.NAMES_ACTOR else "operator"


def decided_by_is(who: str) -> ColumnElement[bool]:
    """The mentions `decided_by` gives this answer for, as a condition."""
    actor = EntityMention.resolved_by_key_prefix
    if who == "alias":
        return and_(EntityMention.status == MentionStatus.RESOLVED, actor.is_(None))
    if who == "list":
        return and_(EntityMention.status == MentionStatus.REJECTED, actor.is_(None))
    decided = EntityMention.status != MentionStatus.UNRESOLVED
    if who == "model":
        return and_(decided, actor == audit.NAMES_ACTOR)
    return and_(decided, actor.is_not(None), actor != audit.NAMES_ACTOR)


def settle(session: Session, mentions: Sequence[EntityMention]) -> Settled:
    """Resolve the names an alias decides and link their reports, reject
    the names on the list, and say which still wait. Names that are already
    decided, or that an operator reopened, are left as they are and are in
    none of the three. A resolved name may have gone to an entity of the
    other software kind than its own."""
    session.flush()
    open_ = [
        mention
        for mention in mentions
        if mention.status == MentionStatus.UNRESOLVED and mention.reopened_at is None
    ]
    out = Settled()
    if not open_:
        return out
    held, listed = by_rule(session, [mention.id for mention in open_])
    for mention in open_:
        to = held.get(mention.id)
        if to is not None:
            mention.status = MentionStatus.RESOLVED
            mention.entity_id, mention.resolved_kind = to
            mention.candidates = []
            out.resolved.append(mention)
        elif mention.id in listed:
            mention.status = MentionStatus.REJECTED
            out.rejected.append(mention)
        else:
            out.waiting.append(mention)
            continue
        # No key: nobody decided it (design 6.4).
        mention.resolved_at = func.now()
        mention.resolved_by_key_prefix = None
    # The link refers to the mention as resolved, so that is written first.
    session.flush()
    session.add_all(
        ReportEntity(
            report_id=mention.report_id, entity_id=mention.entity_id, mention_id=mention.id
        )
        for mention in out.resolved
    )
    session.flush()
    return out


def holder(session: Session, kind: str, name: str) -> int | None:
    """The entity of this kind that has a name, as its name or an alias."""
    held = session.scalar(
        select(Entity.id).where(Entity.kind == kind, func.lower(Entity.name) == func.lower(name))
    )
    if held is not None:
        return held
    return session.scalar(
        select(EntityAlias.entity_id).where(
            EntityAlias.kind == kind, func.lower(EntityAlias.alias) == func.lower(name)
        )
    )


def _letters(column: Any) -> ColumnElement[str]:
    """A name reduced to its letters and digits: `Cobalt-Strike` and
    `cobalt strike` are the same."""
    return func.regexp_replace(func.lower(column), "[^a-z0-9]+", "", "g")


def note_look_alikes(session: Session, mentions: Sequence[EntityMention]) -> int:
    """Store, on each of these waiting names, the entities whose name
    differs only in case, spacing, or punctuation, or that carry the name
    under another kind. Suggestions for the operator; they resolve nothing.
    Returns how many names have any.

    A name an operator reopened may also be exactly a name of an entity of
    its own kind, which no alias match resolves any more: `same_name`."""
    session.flush()
    ids = [mention.id for mention in mentions]
    same_name = func.lower(EntityAlias.alias) == func.lower(EntityMention.surface_text)
    candidates: dict[int, list[dict[str, Any]]] = {}
    if ids:
        for mention_id, of_kind, entity_id, kind, name, alias, exact in session.execute(
            select(
                EntityMention.id,
                EntityMention.entity_kind,
                Entity.id,
                Entity.kind,
                Entity.name,
                EntityAlias.alias,
                same_name,
            )
            # The same name, or the same letters and digits. A name in
            # another script has none, and is found by the first alone.
            .join(
                EntityAlias,
                or_(
                    same_name,
                    and_(
                        _letters(EntityAlias.alias) == _letters(EntityMention.surface_text),
                        _letters(EntityMention.surface_text) != "",
                    ),
                ),
            )
            .join(Entity, Entity.id == EntityAlias.entity_id)
            .where(EntityMention.id.in_(ids))
            .order_by(EntityMention.id, same_name.desc(), Entity.id, EntityAlias.id)
        ):
            found = candidates.setdefault(mention_id, [])
            if len(found) < MAX_CANDIDATES and all(
                entry["entity_id"] != entity_id for entry in found
            ):
                if not exact:
                    reason = "similar_name"
                else:
                    reason = "same_name" if kind == of_kind else "other_kind"
                found.append(
                    {
                        "entity_id": entity_id,
                        "kind": kind,
                        "name": name,
                        "matched_alias": alias,
                        "reason": reason,
                    }
                )
    for mention in mentions:
        mention.candidates = candidates.get(mention.id, [])
    session.flush()
    return len(candidates)


def _waiting_elsewhere(session: Session, *where: ColumnElement[bool]) -> list[EntityMention]:
    """The waiting names of published evidence that match, in every report
    that nothing else is writing to at the moment. Those reports are locked
    by this; the names of the others stay in the queue."""
    session.flush()
    waiting = (
        EntityMention.status == MentionStatus.UNRESOLVED,
        EntityMention.reopened_at.is_(None),
        *where,
    )
    published = Report.active_extraction_id == EntityMention.extraction_id
    report_ids = session.scalars(
        select(EntityMention.report_id).join(Report, published).where(*waiting).distinct()
    ).all()
    if not report_ids:
        return []
    locked = session.scalars(
        select(Report.id)
        .where(Report.id.in_(report_ids))
        .order_by(Report.id)
        .with_for_update(skip_locked=True)
    ).all()
    # Read again under the locks: a report may have been published anew.
    return list(
        session.scalars(
            select(EntityMention)
            .join(Report, published)
            .where(*waiting, EntityMention.report_id.in_(locked))
            .order_by(EntityMention.id)
            .execution_options(populate_existing=True)
        )
    )


def _ids(mentions: Sequence[EntityMention]) -> dict[str, list[int]]:
    return {
        "mention_ids": [mention.id for mention in mentions],
        "report_ids": sorted({mention.report_id for mention in mentions}),
    }


def carry_over(session: Session, entity: Entity, actor: str) -> int:
    """Resolve the waiting names that are exactly a name of this entity,
    taken as its kind or, for software, as the other software kind.

    The rule is the resolution job's, so a name is decided the same whether
    its report came before the entity had the name or after: a tool name
    goes to a malware family that has it only if no tool has it and it is
    not listed for tools. Only this entity's names are looked at. A report
    that something else is writing to at the moment is passed over; its
    names stay in the queue.
    """
    session.flush()
    mentions = _waiting_elsewhere(
        session,
        EntityMention.entity_kind.in_(kinds_for(entity.kind)),
        func.lower(EntityMention.surface_text).in_(
            select(func.lower(EntityAlias.alias)).where(EntityAlias.entity_id == entity.id)
        ),
    )
    # What the order gave to an entity of the name's own kind instead is
    # that entity's, by an alias, and is no part of this decision.
    carried = [
        mention for mention in settle(session, mentions).resolved if mention.entity_id == entity.id
    ]
    if carried:
        audit.record(
            session,
            actor=actor,
            action="mention.carry_over",
            target_type="entity",
            target_id=entity.id,
            detail=_ids(carried),
        )
    return len(carried)


def carry_rejection(session: Session, entry: RejectedName, actor: str) -> int:
    """Reject the waiting names that are exactly this entry of the list,
    as a later report's are. A report that something else is writing to at
    the moment is passed over."""
    mentions = _waiting_elsewhere(
        session,
        EntityMention.entity_kind == entry.kind,
        func.lower(EntityMention.surface_text) == func.lower(entry.name),
    )
    carried = settle(session, mentions).rejected
    if carried:
        audit.record(
            session,
            actor=actor,
            action="mention.carry_rejection",
            target_type="rejected_name",
            target_id=entry.id,
            detail=_ids(carried),
        )
    return len(carried)
