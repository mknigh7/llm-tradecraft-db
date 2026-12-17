"""Whose a target is (design 6.11). A report's targets are stored with the
actor names the report gives them to. Everything else is derived here and
stored nowhere:

- an actor's targets are those linked to a name resolved to it;
- a behavior's targets are those linked to an actor name the behavior
  belongs to, the same name or another one of the same entity. A target
  the report gives to no actor stays the report's and is no behavior's;
- a tool's or a malware family's targets are those of the behaviors done
  with it.
"""

from typing import Any

from sqlalchemy import Select, and_, or_, select
from sqlalchemy.orm import Session, aliased

from llm_tradecraft_db.db.enums import EntityKind, MentionStatus
from llm_tradecraft_db.db.models import (
    BehaviorMention,
    EntityMention,
    Report,
    Target,
    TargetMention,
)

# Reports listed for one value of an entity's targets.
MAX_REPORTS_LISTED = 10


def _of_behaviors() -> Select[Any]:
    """A row for each target of each behavior."""
    said = aliased(EntityMention, name="said")
    attacked = aliased(EntityMention, name="attacked")
    return (
        select(BehaviorMention.behavior_id, Target.kind, Target.value, Target.report_id)
        .join(said, said.id == BehaviorMention.mention_id)
        .join(TargetMention, TargetMention.extraction_id == BehaviorMention.extraction_id)
        .join(attacked, attacked.id == TargetMention.mention_id)
        .join(Target, Target.id == TargetMention.target_id)
        .where(
            said.entity_kind == EntityKind.ACTOR,
            said.status != MentionStatus.REJECTED,
            attacked.status != MentionStatus.REJECTED,
            or_(
                said.id == attacked.id,
                and_(said.entity_id.is_not(None), said.entity_id == attacked.entity_id),
            ),
        )
        .distinct()
    )


def of_behaviors(session: Session, behavior_ids: list[int]) -> dict[int, list[tuple[str, str]]]:
    """For each of these behaviors, the (kind, value) of its targets, in
    order of kind and value."""
    out: dict[int, list[tuple[str, str]]] = {}
    if not behavior_ids:
        return out
    query = _of_behaviors()
    for behavior_id, kind, value, _ in session.execute(
        query.where(BehaviorMention.behavior_id.in_(behavior_ids)).order_by(
            Target.kind, Target.value
        )
    ):
        if (kind, value) not in out.setdefault(behavior_id, []):
            out[behavior_id].append((kind, value))
    return out


def of_entity(session: Session, entity_id: int, kind: str) -> list[tuple[str, str, list[int]]]:
    """An entity's targets in the published evidence: (kind, value, the
    IDs of the reports that state it, newest first), the value stated by
    most reports first."""
    if kind == EntityKind.ACTOR:
        query = (
            select(Target.kind, Target.value, Target.report_id)
            .join(TargetMention, TargetMention.target_id == Target.id)
            .join(EntityMention, EntityMention.id == TargetMention.mention_id)
            .where(
                EntityMention.entity_id == entity_id,
                EntityMention.status == MentionStatus.RESOLVED,
            )
            .distinct()
        )
    else:
        derived = _of_behaviors()
        done_with = aliased(BehaviorMention, name="done_with")
        tool = aliased(EntityMention, name="tool")
        query = (
            derived.with_only_columns(Target.kind, Target.value, Target.report_id)
            .join(done_with, done_with.behavior_id == BehaviorMention.behavior_id)
            .join(tool, tool.id == done_with.mention_id)
            .where(tool.entity_id == entity_id, tool.status == MentionStatus.RESOLVED)
        )
    reports: dict[tuple[str, str], set[int]] = {}
    for target_kind, value, report_id in session.execute(
        query.join(Report, Report.active_extraction_id == Target.extraction_id)
    ):
        reports.setdefault((target_kind, value), set()).add(report_id)
    ranked = sorted(reports, key=lambda key: (-len(reports[key]), key))
    return [(*key, sorted(reports[key], reverse=True)) for key in ranked]
