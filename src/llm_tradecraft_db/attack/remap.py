"""Move a report's technique mappings to a newer ATT&CK release (design
6.3, 8.5): which reports need it, and the job that does it for one.

No model is asked. A mapping keeps its ATT&CK ID where the newer release
still has it, follows the revoked-by links where it was replaced, and is
flagged for an operator wherever that is not a clean answer.
"""

from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel, ConfigDict
from sqlalchemy import ColumnElement, exists, func, select, update
from sqlalchemy.orm import Session, aliased

from llm_tradecraft_db.attack.bundle import version_key
from llm_tradecraft_db.attack.loader import lock_reference_data
from llm_tradecraft_db.db.enums import Confidence, MappingRunKind, ReportState, ReviewReason
from llm_tradecraft_db.db.models import (
    AttackVersion,
    BehaviorTechnique,
    MappingRun,
    Report,
    Technique,
)
from llm_tradecraft_db.jobs.handlers import Handler, JobContext
from llm_tradecraft_db.jobs.queue import Outcome

# How long the job waits for an import or another change of reference data
# before it is put back in the queue.
LOCK_WAIT_SECONDS = 30.0

_CONFIDENCE_ORDER = {Confidence.HIGH: 0, Confidence.MEDIUM: 1, Confidence.LOW: 2}


class RemapPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    extraction_id: int
    # The release to move mappings to, fixed when the job was queued.
    attack_version: str


def older_releases(session: Session, target: AttackVersion) -> list[int]:
    """The releases with a lower version number than the target. Numbers
    are compared, never import order or dates."""
    return [
        release_id
        for release_id, version in session.execute(select(AttackVersion.id, AttackVersion.version))
        if version_key(version) < version_key(target.version)
    ]


def needs_remap(target_id: int, older: list[int]) -> list[ColumnElement[bool]]:
    """What makes a report a candidate, as conditions on `Report`.

    Its active extraction has an active mapping against an older release,
    and has not been examined against the target since its latest model
    mapping run. The second half makes a remap safe to ask for twice.
    """
    model_run, remap_run = aliased(MappingRun), aliased(MappingRun)
    latest_model_run = (
        select(func.coalesce(func.max(model_run.id), 0))
        .where(
            model_run.extraction_id == Report.active_extraction_id,
            model_run.kind == MappingRunKind.MODEL,
        )
        .correlate(Report)
        .scalar_subquery()
    )
    return [
        Report.state == ReportState.READY,
        exists().where(
            BehaviorTechnique.extraction_id == Report.active_extraction_id,
            BehaviorTechnique.is_active,
            BehaviorTechnique.attack_version_id.in_(older),
        ),
        ~exists().where(
            remap_run.extraction_id == Report.active_extraction_id,
            remap_run.kind == MappingRunKind.UPGRADE_REMAP,
            remap_run.attack_version_id == target_id,
            remap_run.id > latest_model_run,
        ),
    ]


@dataclass(frozen=True)
class Destination:
    technique_id: int
    # Set when the newer release gives no clean answer for this ID.
    reason: ReviewReason | None


def _destinations(session: Session, target_id: int) -> dict[str, Destination]:
    """Where a mapping to each ATT&CK ID goes in the target release. An ID
    that is missing here is absent from the release."""
    rows = session.execute(
        select(
            Technique.id,
            Technique.attack_id,
            Technique.revoked,
            Technique.deprecated,
            Technique.revoked_by_id,
        ).where(Technique.attack_version_id == target_id)
    ).all()
    by_id = {row.id: row for row in rows}
    found: dict[str, Destination] = {}
    for row in rows:
        if not row.revoked:
            found[row.attack_id] = Destination(
                row.id, ReviewReason.DEPRECATED if row.deprecated else None
            )
            continue
        # Revoked: follow what replaced it, and what replaced that.
        seen, end = {row.id}, row
        while end is not None and end.revoked:
            end = by_id.get(end.revoked_by_id)
            if end is not None and end.id in seen:
                end = None  # a cycle
            elif end is not None:
                seen.add(end.id)
        if end is None or end.deprecated:
            found[row.attack_id] = Destination(row.id, ReviewReason.REVOKED)
        else:
            found[row.attack_id] = Destination(end.id, None)
    return found


def remap(
    session: Session, *, extraction_id: int, report_id: int, target: AttackVersion, job_id: int
) -> dict[str, int]:
    """Move the extraction's active mappings on older releases to the
    target, as one mapping run. Returns counts of what happened.

    The caller holds the reference-data lock and the report's row lock.
    """
    older = older_releases(session, target)
    old_rows = session.execute(
        select(BehaviorTechnique, Technique.attack_id)
        .join(Technique, Technique.id == BehaviorTechnique.technique_id)
        .where(
            BehaviorTechnique.extraction_id == extraction_id,
            BehaviorTechnique.is_active,
            BehaviorTechnique.attack_version_id.in_(older),
        )
        .order_by(BehaviorTechnique.id)
    ).all()
    # Written even when nothing moves: the run records that the report
    # was examined.
    run = MappingRun(
        extraction_id=extraction_id,
        report_id=report_id,
        job_id=job_id,
        attack_version_id=target.id,
        kind=MappingRunKind.UPGRADE_REMAP,
    )
    session.add(run)
    session.flush()

    destinations = _destinations(session, target.id)
    already_mapped = set(
        session.execute(
            select(BehaviorTechnique.behavior_id, BehaviorTechnique.technique_id).where(
                BehaviorTechnique.extraction_id == extraction_id,
                BehaviorTechnique.is_active,
                BehaviorTechnique.attack_version_id == target.id,
            )
        ).all()
    )
    counts = {"carried": 0, "moved": 0, "merged": 0, "flagged": 0, "left_behind": 0}
    # Mappings of one behavior that arrive at one technique become one row.
    arriving: dict[tuple[int, int], list[tuple[BehaviorTechnique, Destination, bool]]] = {}
    for mapping, attack_id in old_rows:
        destination = destinations.get(attack_id)
        if destination is None:
            # Stays active against its old release, for an operator to see.
            mapping.needs_review = True
            mapping.review_reason = ReviewReason.LEFT_BEHIND
            counts["left_behind"] += 1
            continue
        same_id = session.get(Technique, destination.technique_id).attack_id == attack_id
        arriving.setdefault((mapping.behavior_id, destination.technique_id), []).append(
            (mapping, destination, not same_id)
        )
    replaced = [mapping.id for group in arriving.values() for mapping, _, _ in group]
    if replaced:
        session.execute(
            update(BehaviorTechnique)
            .where(BehaviorTechnique.id.in_(replaced))
            .values(is_active=False)
        )
    for (behavior_id, technique_id), group in arriving.items():
        if (behavior_id, technique_id) in already_mapped:
            counts["merged"] += len(group)
            continue
        # Only one predecessor can be recorded: the surest, then the oldest.
        kept, destination, moved = min(
            group, key=lambda item: (_CONFIDENCE_ORDER[Confidence(item[0].confidence)], item[0].id)
        )
        # What this release says of the technique, then what this remap
        # did, then what an earlier remap flagged and nobody has cleared.
        reason = (
            destination.reason
            or (ReviewReason.MERGED if len(group) > 1 else None)
            or kept.review_reason
        )
        flagged = reason is not None or kept.needs_review
        session.add(
            BehaviorTechnique(
                behavior_id=behavior_id,
                extraction_id=extraction_id,
                mapping_run_id=run.id,
                attack_version_id=target.id,
                technique_id=technique_id,
                classification=kept.classification,
                confidence=kept.confidence,
                rationale=kept.rationale,
                needs_review=flagged,
                review_reason=reason,
                remapped_from_id=kept.id,
            )
        )
        counts["moved" if moved else "carried"] += 1
        counts["merged"] += len(group) - 1
        counts["flagged"] += flagged
    session.flush()
    return counts


def work(context: JobContext) -> None:
    return None


def before_fence(session: Session) -> None:
    lock_reference_data(session, wait_seconds=LOCK_WAIT_SECONDS)


def store(session: Session, context: JobContext, result: None) -> Outcome:
    # Locked by the runner before this is called.
    report = session.get(Report, context.report_id, populate_existing=True)
    payload: RemapPayload = context.payload
    target = session.scalar(
        select(AttackVersion).where(AttackVersion.version == payload.attack_version)
    )
    summary: dict[str, Any] = {"attack_version": payload.attack_version}
    if (
        report.state != ReportState.READY
        or report.active_extraction_id != payload.extraction_id
        or target is None
        or not target.is_current
    ):
        # The report was extracted again, or another release was made
        # current, since the job was queued. Nothing is owed.
        summary["skipped"] = True
    else:
        summary.update(
            remap(
                session,
                extraction_id=payload.extraction_id,
                report_id=report.id,
                target=target,
                job_id=context.job_id,
            )
        )
    context.metadata.update(summary)
    # The report stays ready, and nothing follows.
    return Outcome()


HANDLER = Handler(payload=RemapPayload, work=work, store=store, before_fence=before_fence)
