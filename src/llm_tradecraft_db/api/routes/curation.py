"""What an operator adds to evidence: procedures, verification, a cleared
review flag, tags, and clusters (design 6.5, 8.2, 8.5, 10)."""

from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import delete, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from llm_tradecraft_db import audit
from llm_tradecraft_db.api import errors
from llm_tradecraft_db.api.deps import (
    MAX_ID,
    BoundedBodyRoute,
    Operator,
    Reader,
    RowId,
    SessionDep,
)
from llm_tradecraft_db.api.params import (
    ATTACK_ID,
    PAGE_SIZE,
    Before,
    Limit,
    Line,
    Notes,
    TextFilter,
    checked,
    contains,
)
from llm_tradecraft_db.api.routes.evidence import (
    BehaviorOut,
    DetailOut,
    MappingOut,
    ProcedureOut,
    behaviors_out,
    details_out,
    figure_ordinals,
    mappings_out,
)
from llm_tradecraft_db.api.routes.reports import (
    ReportOut,
    ReportSummary,
    TagOut,
    report_tags,
    summaries,
)
from llm_tradecraft_db.db.models import (
    AttackVersion,
    Behavior,
    BehaviorProcedure,
    BehaviorTechnique,
    BriefTag,
    Cluster,
    Procedure,
    Report,
    ReportTag,
    Tag,
    TechnicalDetail,
    Technique,
)
from llm_tradecraft_db.ingest import review
from llm_tradecraft_db.jobs import queue

router = APIRouter(
    route_class=BoundedBodyRoute,
    responses=errors.responses(401, 403, 422, 429),
)

LOCK_WAIT_SECONDS = 5.0
MAX_LINKS = 50

AttackId = Annotated[str, StringConstraints(pattern=ATTACK_ID)]
RowIds = Annotated[
    list[Annotated[int, Field(ge=1, le=MAX_ID)]],
    Field(default_factory=list, max_length=MAX_LINKS),
]


def _locked_report(session: Session, report_id: int) -> Report:
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    report = review.lock_report(session, report_id)
    if report is None:
        raise errors.not_found("Report")
    return report


# Procedures


class ProcedureIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Line
    technique_attack_id: AttackId
    description: Notes | None = None
    platform: Line | None = None


@router.get("/procedures", operation_id="list_procedures", tags=["procedures"])
def list_procedures(
    session: SessionDep,
    principal: Reader,
    technique: Annotated[
        str | None, Query(pattern=ATTACK_ID, description="An exact ATT&CK ID.")
    ] = None,
    q: TextFilter = None,
    before: Before = None,
    limit: Limit = PAGE_SIZE,
) -> list[ProcedureOut]:
    """Procedures, newest first. `q` matches the name and the description."""
    q = checked(q)
    query = select(Procedure).order_by(Procedure.id.desc()).limit(limit)
    if technique is not None:
        query = query.where(Procedure.technique_attack_id == technique)
    if q is not None:
        query = query.where(or_(contains(Procedure.name, q), contains(Procedure.description, q)))
    if before is not None:
        query = query.where(Procedure.id < before)
    return [ProcedureOut.model_validate(row) for row in session.scalars(query)]


@router.post(
    "/procedures",
    operation_id="create_procedure",
    status_code=201,
    tags=["procedures"],
    responses=errors.responses(409),
)
def create_procedure(body: ProcedureIn, session: SessionDep, principal: Operator) -> ProcedureOut:
    """Record a specific way of performing a technique, to link behaviors to.

    The technique must be in the current ATT&CK release. A procedure keeps
    its ATT&CK ID when releases change.
    """
    known = session.scalar(
        select(Technique.id)
        .join(AttackVersion, AttackVersion.id == Technique.attack_version_id)
        .where(AttackVersion.is_current, Technique.attack_id == body.technique_attack_id)
    )
    if known is None:
        if session.scalar(select(AttackVersion.id).where(AttackVersion.is_current)) is None:
            raise errors.conflict("No ATT&CK release is current.")
        raise errors.invalid("The current ATT&CK release has no technique with that ID.")
    procedure = Procedure(**body.model_dump(), created_by_key_prefix=principal.prefix)
    session.add(procedure)
    try:
        session.flush()
    except IntegrityError:
        raise errors.conflict(
            "That technique already has a procedure with that name.", field="name"
        ) from None
    audit.record(
        session,
        actor=principal.prefix,
        action="procedure.create",
        target_type="procedure",
        target_id=procedure.id,
    )
    session.commit()
    return ProcedureOut.model_validate(procedure)


# Behaviors and mappings


class BehaviorPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    verified: bool | None = Field(
        default=None,
        description="True after reading the cited lines and agreeing; false takes it back.",
    )
    add_procedures: RowIds = Field(description="IDs of procedures to link.")
    remove_procedures: RowIds = Field(description="IDs of procedures to unlink.")


class MappingPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    needs_review: Literal[False] = Field(description="Only clearing the flag is possible.")


@router.patch(
    "/behaviors/{behavior_id}",
    operation_id="update_behavior",
    tags=["reports"],
    responses=errors.responses(404, 409, 503),
)
def update_behavior(
    behavior_id: RowId, body: BehaviorPatch, session: SessionDep, principal: Operator
) -> BehaviorOut:
    """Mark a behavior verified or not, and link or unlink procedures.

    Only a behavior of its report's published evidence can be changed.
    """
    behavior = session.get(Behavior, behavior_id)
    if behavior is None:
        raise errors.not_found("Behavior")
    report = _locked_report(session, behavior.report_id)
    session.refresh(behavior)
    if behavior.extraction_id != report.active_extraction_id:
        raise errors.conflict("The behavior belongs to evidence that is no longer published.")

    if body.verified is not None and body.verified != behavior.verified:
        behavior.verified = body.verified
        behavior.verified_at = func.now() if body.verified else None
        behavior.verified_by_key_prefix = principal.prefix if body.verified else None
    if body.add_procedures:
        known = session.scalars(
            select(Procedure.id).where(Procedure.id.in_(body.add_procedures))
        ).all()
        if len(known) != len(set(body.add_procedures)):
            raise errors.invalid("add_procedures names a procedure that does not exist.")
        session.execute(
            insert(BehaviorProcedure)
            .values(
                [
                    {
                        "behavior_id": behavior.id,
                        "procedure_id": procedure_id,
                        "asserted_by_key_prefix": principal.prefix,
                    }
                    for procedure_id in known
                ]
            )
            .on_conflict_do_nothing()
        )
    if body.remove_procedures:
        session.execute(
            delete(BehaviorProcedure).where(
                BehaviorProcedure.behavior_id == behavior.id,
                BehaviorProcedure.procedure_id.in_(body.remove_procedures),
            )
        )
    audit.record(
        session,
        actor=principal.prefix,
        action="behavior.update",
        target_type="behavior",
        target_id=behavior.id,
        detail={
            "report_id": report.id,
            "verified": body.verified,
            "added": sorted(set(body.add_procedures)),
            "removed": sorted(set(body.remove_procedures)),
        },
    )
    session.commit()
    session.refresh(behavior)
    (out,) = behaviors_out(session, [behavior])
    return out


@router.patch(
    "/mappings/{mapping_id}",
    operation_id="update_mapping",
    tags=["reports"],
    responses=errors.responses(404, 409, 503),
)
def update_mapping(
    mapping_id: RowId, body: MappingPatch, session: SessionDep, principal: Operator
) -> MappingOut:
    """Clear a technique mapping's review flag, after checking the mapping.

    This says the mapping was looked at after an ATT&CK upgrade; it is not
    the behavior's `verified`. Only an active mapping of the report's
    published evidence can be changed.
    """
    mapping = session.get(BehaviorTechnique, mapping_id)
    if mapping is None:
        raise errors.not_found("Mapping")
    behavior = session.get(Behavior, mapping.behavior_id)
    report = _locked_report(session, behavior.report_id)
    session.refresh(mapping)
    if not mapping.is_active or mapping.extraction_id != report.active_extraction_id:
        raise errors.conflict("The mapping is not part of the report's published evidence.")
    if mapping.needs_review:
        mapping.needs_review = False
        mapping.review_reason = None
        audit.record(
            session,
            actor=principal.prefix,
            action="mapping.review.clear",
            target_type="behavior_technique",
            target_id=mapping.id,
            detail={"report_id": report.id},
        )
    session.commit()
    ((out,),) = mappings_out(session, BehaviorTechnique.id == mapping.id).values()
    return out


# Tags


class TagListed(TagOut):
    reports: int = Field(description="Reports the tag is applied to.")
    briefs: int = Field(description="Briefs the tag is applied to.")


class TagIn(BaseModel):
    """A key, and optionally a value: `sector` with `finance`, or `reviewed` alone."""

    model_config = ConfigDict(extra="forbid")

    key: Annotated[str, StringConstraints(pattern=r"^[a-z0-9][a-z0-9_-]*$", max_length=100)]
    value: Line | None = None


def tag_for(session: Session, body: TagIn) -> int:
    """The ID of the tag a request names, created if it is new."""
    if body.key == "campaign":
        raise errors.invalid("Campaign membership is not a tag: link the report to the campaign.")
    same = Tag.value.is_(None) if body.value is None else Tag.value == body.value
    # Two requests may create the same tag at once; one insert wins.
    session.execute(insert(Tag).values(key=body.key, value=body.value).on_conflict_do_nothing())
    return session.scalar(select(Tag.id).where(Tag.key == body.key, same))


@router.get("/tags", operation_id="list_tags", tags=["tags"])
def list_tags(
    session: SessionDep,
    principal: Reader,
    key: Annotated[
        str | None, Query(max_length=100, description="Only tags with this key.")
    ] = None,
    before: Before = None,
    limit: Limit = PAGE_SIZE,
) -> list[TagListed]:
    """The tags in use, newest first, with how many reports and briefs carry each."""
    applied = (
        select(func.count())
        .select_from(ReportTag)
        .where(ReportTag.tag_id == Tag.id)
        .scalar_subquery()
    )
    on_briefs = (
        select(func.count())
        .select_from(BriefTag)
        .where(BriefTag.tag_id == Tag.id)
        .scalar_subquery()
    )
    query = select(Tag, applied, on_briefs).order_by(Tag.id.desc()).limit(limit)
    if key is not None:
        query = query.where(Tag.key == key)
    if before is not None:
        query = query.where(Tag.id < before)
    return [
        TagListed(id=tag.id, key=tag.key, value=tag.value, reports=count, briefs=briefs)
        for tag, count, briefs in session.execute(query)
    ]


@router.get(
    "/tags/{tag_id}/reports",
    operation_id="list_tag_reports",
    tags=["tags"],
    responses=errors.responses(404),
)
def list_tag_reports(
    tag_id: RowId,
    session: SessionDep,
    principal: Reader,
    before: Before = None,
    limit: Limit = PAGE_SIZE,
) -> list[ReportSummary]:
    """Reports that carry a tag, newest first. `GET /tags` gives the tag's ID."""
    if session.get(Tag, tag_id) is None:
        raise errors.not_found("Tag")
    query = (
        select(Report)
        .join(ReportTag, ReportTag.report_id == Report.id)
        .where(ReportTag.tag_id == tag_id)
        .order_by(Report.id.desc())
        .limit(limit)
    )
    if before is not None:
        query = query.where(Report.id < before)
    return summaries(session, session.scalars(query).all())


@router.post(
    "/reports/{report_id}/tags",
    operation_id="add_report_tag",
    tags=["tags"],
    responses=errors.responses(404, 503),
)
def add_report_tag(
    report_id: RowId, body: TagIn, session: SessionDep, principal: Operator
) -> list[TagOut]:
    """Apply a tag to a report, creating the tag if it is new. Returns the
    report's tags. Applying a tag twice changes nothing."""
    report = _locked_report(session, report_id)
    tag_id = tag_for(session, body)
    applied = session.execute(
        insert(ReportTag)
        .values(report_id=report.id, tag_id=tag_id, applied_by_key_prefix=principal.prefix)
        .on_conflict_do_nothing()
        .returning(ReportTag.tag_id)
    ).first()
    if applied is not None:
        audit.record(
            session,
            actor=principal.prefix,
            action="report.tag.add",
            target_type="report",
            target_id=report.id,
            detail={"tag_id": tag_id},
        )
    session.commit()
    return report_tags(session, report.id)


@router.delete(
    "/reports/{report_id}/tags/{tag_id}",
    operation_id="remove_report_tag",
    status_code=204,
    tags=["tags"],
    responses=errors.responses(404, 503),
)
def remove_report_tag(
    report_id: RowId, tag_id: RowId, session: SessionDep, principal: Operator
) -> None:
    """Take a tag off a report. The tag itself stays for other reports."""
    report = _locked_report(session, report_id)
    removed = session.execute(
        delete(ReportTag).where(ReportTag.report_id == report.id, ReportTag.tag_id == tag_id)
    )
    if not removed.rowcount:
        raise errors.not_found("Tag on this report")
    audit.record(
        session,
        actor=principal.prefix,
        action="report.tag.remove",
        target_type="report",
        target_id=report.id,
        detail={"tag_id": tag_id},
    )
    session.commit()


# Clusters


class ClusterOut(BaseModel):
    id: int
    name: str
    notes: str | None = Field(
        description="An operator's free text, including where vendors disagree."
    )
    reports: int = Field(description="Reports in the cluster.")
    created_at: datetime
    updated_at: datetime


class ClusterBehavior(BehaviorOut):
    report_id: int


class ClusterDetailRow(DetailOut):
    report_id: int


class ClusterDetail(ClusterOut):
    """A cluster with the evidence of its member reports side by side.
    Nothing is merged: every item says which report it is from."""

    members: list[ReportSummary]
    behaviors: list[ClusterBehavior]
    technical_details: list[ClusterDetailRow]


class ClusterIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Line
    notes: Notes | None = None


class ClusterPatch(BaseModel):
    """Fields left out are not changed. `notes` given as null is cleared."""

    model_config = ConfigDict(extra="forbid")

    name: Line | None = None
    notes: Notes | None = None


class ClusterAssignment(BaseModel):
    model_config = ConfigDict(extra="forbid")

    cluster_id: Annotated[int | None, Field(ge=1, le=MAX_ID)] = Field(
        description="The cluster to put the report in; null takes it out of its cluster."
    )


_MEMBERS = (
    select(func.count())
    .select_from(Report)
    .where(Report.cluster_id == Cluster.id)
    .scalar_subquery()
)


def _cluster_out(cluster: Cluster, members: int) -> ClusterOut:
    return ClusterOut(
        id=cluster.id,
        name=cluster.name,
        notes=cluster.notes,
        reports=members,
        created_at=cluster.created_at,
        updated_at=cluster.updated_at,
    )


def _stored(session: Session) -> None:
    try:
        session.flush()
    except IntegrityError:
        raise errors.conflict("Another cluster has that name.", field="name") from None


@router.get("/clusters", operation_id="list_clusters", tags=["clusters"])
def list_clusters(
    session: SessionDep,
    principal: Reader,
    q: TextFilter = None,
    before: Before = None,
    limit: Limit = PAGE_SIZE,
) -> list[ClusterOut]:
    """Clusters, newest first, with their member counts. `q` matches the name."""
    q = checked(q)
    query = select(Cluster, _MEMBERS).order_by(Cluster.id.desc()).limit(limit)
    if q is not None:
        query = query.where(contains(Cluster.name, q))
    if before is not None:
        query = query.where(Cluster.id < before)
    return [_cluster_out(cluster, members) for cluster, members in session.execute(query)]


@router.get(
    "/clusters/{cluster_id}",
    operation_id="get_cluster",
    tags=["clusters"],
    responses=errors.responses(404),
)
def get_cluster(cluster_id: RowId, session: SessionDep, principal: Reader) -> ClusterDetail:
    """A cluster's reports, its notes, and the published behaviors and
    technical details of all of them, each with its source report."""
    cluster = session.get(Cluster, cluster_id)
    if cluster is None:
        raise errors.not_found("Cluster")
    members = session.scalars(
        select(Report).where(Report.cluster_id == cluster.id).order_by(Report.id.desc())
    ).all()
    extractions = [m.active_extraction_id for m in members if m.active_extraction_id]
    behaviors = session.scalars(
        select(Behavior)
        .where(Behavior.extraction_id.in_(extractions))
        .order_by(Behavior.report_id.desc(), Behavior.ordinal)
    ).all()
    details = session.scalars(
        select(TechnicalDetail)
        .where(TechnicalDetail.extraction_id.in_(extractions))
        .order_by(TechnicalDetail.report_id.desc(), TechnicalDetail.id)
    ).all()
    ordinals = figure_ordinals(session, [member.id for member in members])
    return ClusterDetail(
        **_cluster_out(cluster, len(members)).model_dump(),
        members=summaries(session, members),
        behaviors=[
            ClusterBehavior(report_id=behavior.report_id, **out.model_dump())
            for behavior, out in zip(behaviors, behaviors_out(session, behaviors), strict=True)
        ],
        technical_details=[
            ClusterDetailRow(report_id=detail.report_id, **out.model_dump())
            for detail, out in zip(details, details_out(details, ordinals), strict=True)
        ],
    )


@router.post(
    "/clusters",
    operation_id="create_cluster",
    status_code=201,
    tags=["clusters"],
    responses=errors.responses(409),
)
def create_cluster(body: ClusterIn, session: SessionDep, principal: Operator) -> ClusterOut:
    """Create a cluster: a named group of reports about the same activity."""
    cluster = Cluster(name=body.name, notes=body.notes, created_by_key_prefix=principal.prefix)
    session.add(cluster)
    _stored(session)
    audit.record(
        session,
        actor=principal.prefix,
        action="cluster.create",
        target_type="cluster",
        target_id=cluster.id,
    )
    session.commit()
    session.refresh(cluster)
    return _cluster_out(cluster, 0)


@router.patch(
    "/clusters/{cluster_id}",
    operation_id="update_cluster",
    tags=["clusters"],
    responses=errors.responses(404, 409, 503),
)
def update_cluster(
    cluster_id: RowId, body: ClusterPatch, session: SessionDep, principal: Operator
) -> ClusterOut:
    """Rename a cluster or change its notes."""
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    cluster = session.get(Cluster, cluster_id, with_for_update=True)
    if cluster is None:
        raise errors.not_found("Cluster")
    changed = sorted(body.model_fields_set)
    if "name" in changed and body.name is None:
        raise errors.invalid("A cluster has a name.")
    for column in changed:
        setattr(cluster, column, getattr(body, column))
    _stored(session)
    audit.record(
        session,
        actor=principal.prefix,
        action="cluster.update",
        target_type="cluster",
        target_id=cluster.id,
        detail={"fields": changed},
    )
    session.commit()
    session.refresh(cluster)
    return _cluster_out(cluster, session.scalar(select(_MEMBERS).where(Cluster.id == cluster.id)))


@router.put(
    "/reports/{report_id}/cluster",
    operation_id="set_report_cluster",
    tags=["clusters"],
    responses=errors.responses(404, 503),
)
def set_report_cluster(
    report_id: RowId, body: ClusterAssignment, session: SessionDep, principal: Operator
) -> ReportOut:
    """Put a report in a cluster, move it to another, or take it out. A
    report is in at most one."""
    report = _locked_report(session, report_id)
    if body.cluster_id is not None and session.get(Cluster, body.cluster_id) is None:
        raise errors.not_found("Cluster")
    if report.cluster_id != body.cluster_id:
        audit.record(
            session,
            actor=principal.prefix,
            action="report.cluster.set",
            target_type="report",
            target_id=report.id,
            detail={"cluster_id": body.cluster_id, "was": report.cluster_id},
        )
        report.cluster_id = body.cluster_id
    session.commit()
    session.refresh(report)
    return ReportOut.model_validate(report)
