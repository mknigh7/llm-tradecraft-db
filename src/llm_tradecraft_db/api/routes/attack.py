"""ATT&CK reference data: the releases, the current one, imports, and the
remap after an upgrade (design 6.3, 6.9, 8.5)."""

from datetime import date, datetime
from typing import Annotated

from fastapi import APIRouter, Path
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from llm_tradecraft_db import audit
from llm_tradecraft_db.api import errors
from llm_tradecraft_db.api.deps import AuthenticatedRoute, Operator, Reader, SessionDep
from llm_tradecraft_db.api.routes.jobs import JobOut
from llm_tradecraft_db.attack import remap
from llm_tradecraft_db.attack.bundle import VERSION_PATTERN, version_key
from llm_tradecraft_db.attack.job import ImportPayload
from llm_tradecraft_db.attack.loader import AttackImportError, lock_reference_data, set_current
from llm_tradecraft_db.db.enums import JobKind
from llm_tradecraft_db.db.models import AttackVersion, BehaviorTechnique, Job, Report, Technique
from llm_tradecraft_db.db.models.intake import ACTIVE_JOB_STATES
from llm_tradecraft_db.jobs import queue

router = APIRouter(
    tags=["attack"],
    route_class=AuthenticatedRoute,
    responses=errors.responses(401, 403, 422, 429),
)


@router.post(
    "/attack/imports",
    operation_id="import_attack_release",
    status_code=202,
    responses=errors.responses(409),
)
def import_attack_release(body: ImportPayload, session: SessionDep, principal: Operator) -> JobOut:
    """Queue the import of one Enterprise ATT&CK release. Returns the job.

    A worker downloads the release and stores its techniques, and seeds
    actors, tools, and malware from it. A release is imported once.
    """
    imported = session.scalar(select(AttackVersion.id).where(AttackVersion.version == body.version))
    if imported is not None:
        raise errors.conflict("That ATT&CK release is already imported.")
    # A convenience, not a guarantee: two requests at once can both pass,
    # and the second job then fails because the release is imported.
    queued = session.scalar(
        select(Job.id).where(
            Job.kind == JobKind.ATTACK_IMPORT,
            Job.state.in_(ACTIVE_JOB_STATES),
            Job.payload["version"].astext == body.version,
        )
    )
    if queued is not None:
        raise errors.conflict("An import of that ATT&CK release is already queued.")
    job = queue.enqueue(
        session,
        kind=JobKind.ATTACK_IMPORT,
        payload=body.model_dump(),
        created_by=principal.prefix,
    )
    audit.record(
        session,
        actor=principal.prefix,
        action="attack.import.queue",
        target_type="job",
        target_id=job.id,
        detail={"version": body.version, "make_current": body.make_current},
    )
    session.commit()
    session.refresh(job)
    return JobOut.model_validate(job)


# How long a change waits for an import that holds the reference data.
LOCK_WAIT_SECONDS = 5.0

Version = Annotated[
    str,
    Path(pattern=VERSION_PATTERN.pattern, max_length=20, description="A release, as `17.1`."),
]


class AttackVersionOut(BaseModel):
    """One imported ATT&CK release."""

    version: str
    released_on: date | None
    imported_at: datetime
    import_job_id: int | None = Field(
        description="The job that imported it. Null for an import from the admin command."
    )
    is_current: bool = Field(description="Whether new mappings are made against it.")
    techniques: int
    reports: int = Field(
        description=(
            "Reports whose published evidence has a mapping against this release. "
            "A report with mappings against two releases counts under both."
        )
    )


def _releases(session: Session, *where: object) -> list[AttackVersionOut]:
    techniques = dict(
        session.execute(
            select(Technique.attack_version_id, func.count()).group_by(Technique.attack_version_id)
        ).all()
    )
    reports = dict(
        session.execute(
            select(BehaviorTechnique.attack_version_id, func.count(Report.id.distinct()))
            .join(Report, Report.active_extraction_id == BehaviorTechnique.extraction_id)
            .where(BehaviorTechnique.is_active)
            .group_by(BehaviorTechnique.attack_version_id)
        ).all()
    )
    releases = session.scalars(select(AttackVersion).where(*where)).all()
    return [
        AttackVersionOut(
            version=release.version,
            released_on=release.released_on,
            imported_at=release.imported_at,
            import_job_id=release.import_job_id,
            is_current=release.is_current,
            techniques=techniques.get(release.id, 0),
            reports=reports.get(release.id, 0),
        )
        for release in sorted(releases, key=lambda row: version_key(row.version), reverse=True)
    ]


@router.get("/attack/versions", operation_id="list_attack_versions")
def list_attack_versions(session: SessionDep, principal: Reader) -> list[AttackVersionOut]:
    """The imported ATT&CK releases, newest version first."""
    return _releases(session)


@router.post(
    "/attack/versions/{version}/current",
    operation_id="set_current_attack_version",
    responses=errors.responses(404, 503),
)
def set_current_attack_version(
    version: Version, session: SessionDep, principal: Operator
) -> AttackVersionOut:
    """Make an imported release the one new mappings are made against.

    Existing mappings are not changed: `POST /attack/remaps` does that. A
    mapping job already queued keeps the release it was queued with.
    """
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    lock_reference_data(session)
    was_current = session.scalar(select(AttackVersion.version).where(AttackVersion.is_current))
    try:
        release = set_current(session, version)
    except AttackImportError:
        raise errors.not_found("ATT&CK release") from None
    if was_current != release.version:
        audit.record(
            session,
            actor=principal.prefix,
            action="attack.set_current",
            target_type="attack_version",
            target_id=release.id,
            detail={"version": release.version, "was": was_current},
        )
    session.commit()
    return _releases(session, AttackVersion.version == version)[0]


class RemapQueued(BaseModel):
    report_id: int
    job_id: int


class RemapOut(BaseModel):
    attack_version: str = Field(description="The release the mappings are moved to.")
    queued: list[RemapQueued] = Field(description="One remap job for each report.")
    busy: list[int] = Field(
        description=(
            "Reports left out because they have a job queued or running, or were "
            "being changed. Ask again when they are free."
        )
    )


@router.post(
    "/attack/remaps",
    operation_id="remap_attack_mappings",
    status_code=202,
    responses=errors.responses(409, 503),
)
def remap_attack_mappings(session: SessionDep, principal: Operator) -> RemapOut:
    """Move mappings made against older releases to the current one.

    Queues one job for each `ready` report whose published evidence has a
    mapping against an older release and has not been remapped to the
    current one already. No model is asked: a mapping keeps its technique
    where the release still has it and follows the replacement where the
    technique was revoked. A mapping with no clean answer is flagged
    `needs_review`. Repeating the request queues nothing twice.
    """
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    lock_reference_data(session)
    target = session.scalar(select(AttackVersion).where(AttackVersion.is_current))
    if target is None:
        raise errors.conflict("No ATT&CK release is current.")
    target_id, version = target.id, target.version
    conditions = remap.needs_remap(target_id, remap.older_releases(session, target))
    audit.record(
        session,
        actor=principal.prefix,
        action="attack.remap.queue",
        target_type="attack_version",
        target_id=target_id,
        detail={"version": version},
    )
    # The reference data is released here, before any report is waited for.
    session.commit()

    out = RemapOut(attack_version=version, queued=[], busy=[])
    candidates = session.scalars(select(Report.id).where(*conditions).order_by(Report.id)).all()
    session.rollback()
    for report_id in candidates:
        # A short transaction for each report, so a request cut short has
        # queued whole jobs only.
        locked = session.scalar(
            select(Report.id).where(Report.id == report_id).with_for_update(skip_locked=True)
        )
        extraction_id = session.scalar(
            select(Report.active_extraction_id).where(Report.id == report_id, *conditions)
        )
        if locked is None:
            # Locked by another transaction, unless it was just deleted.
            if session.scalar(select(Report.id).where(Report.id == report_id)) is not None:
                out.busy.append(report_id)
        elif extraction_id is not None:
            try:
                job = queue.enqueue(
                    session,
                    kind=JobKind.ATTACK_REMAP,
                    payload={"extraction_id": extraction_id, "attack_version": version},
                    report_id=report_id,
                    created_by=principal.prefix,
                )
                out.queued.append(RemapQueued(report_id=report_id, job_id=job.id))
            except queue.ActiveJobExists:
                out.busy.append(report_id)
        session.commit()
    return out
