"""ATT&CK techniques: the list, the lookup, and the reports mapped to one
(design 8.1 and 8.5a)."""

from datetime import date, datetime
from typing import Annotated

from fastapi import APIRouter, Path, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, aliased

from llm_tradecraft_db.api import errors
from llm_tradecraft_db.api.deps import AuthenticatedRoute, Reader, SessionDep
from llm_tradecraft_db.api.params import (
    ATTACK_ID,
    PAGE_SIZE,
    Before,
    Limit,
    TextFilter,
    checked,
    contains,
)
from llm_tradecraft_db.api.routes.evidence import Citation, citations
from llm_tradecraft_db.db.enums import (
    BehaviorClassification,
    Confidence,
    MappingClassification,
    ReviewReason,
)
from llm_tradecraft_db.db.models import (
    AttackVersion,
    Behavior,
    BehaviorTechnique,
    Report,
    Technique,
)
from llm_tradecraft_db.search import query as search_query

router = APIRouter(
    tags=["techniques"],
    route_class=AuthenticatedRoute,
    responses=errors.responses(401, 403, 422, 429),
)

AttackId = Annotated[
    str, Path(pattern=ATTACK_ID, description="An ATT&CK ID, as `T1053` or `T1053.005`.")
]


class TechniqueRef(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    attack_id: str
    name: str


class TechniqueListed(TechniqueRef):
    """A technique as a picker shows it."""

    tactics: list[str]
    deprecated: bool
    revoked: bool
    parent: TechniqueRef | None = Field(description="The technique a sub-technique belongs to.")


class TechniqueOut(BaseModel):
    """A technique as one ATT&CK release describes it."""

    attack_id: str
    attack_version: str
    name: str
    description: str | None
    tactics: list[str]
    platforms: list[str]
    data_sources: list[str]
    detection: str | None
    url: str | None
    deprecated: bool
    revoked: bool
    revoked_by: TechniqueRef | None = Field(description="What replaced a revoked technique.")
    parent: TechniqueRef | None = Field(description="The technique a sub-technique belongs to.")
    subtechniques: list[TechniqueRef]


class MappedAs(BaseModel):
    id: int
    attack_id: str = Field(description="The ID the mapping was made under.")
    attack_version: str
    classification: MappingClassification
    confidence: Confidence
    needs_review: bool
    review_reason: ReviewReason | None = Field(
        description="Why it is flagged, as on a report's evidence."
    )


class MappedBehavior(BaseModel):
    id: int
    ordinal: int
    statement: str
    classification: BehaviorClassification
    verified: bool
    sources: list[Citation] = Field(description="Where in its report the behavior is from.")
    mappings: list[MappedAs]


class TechniqueReport(BaseModel):
    """A report with the behaviors mapped to the technique. `cluster_id`
    lets a consumer count activities instead of reports."""

    id: int
    title: str | None
    publisher: str | None
    published_on: date | None
    ingested_at: datetime
    cluster_id: int | None
    quality: float | None
    behaviors: list[MappedBehavior]


def _release(session: Session, version: str | None) -> AttackVersion:
    wanted = AttackVersion.is_current if version is None else AttackVersion.version == version
    release = session.scalar(select(AttackVersion).where(wanted))
    if release is None:
        raise errors.not_found("ATT&CK release")
    return release


Version = Annotated[
    str | None,
    Query(
        max_length=20,
        description="An imported ATT&CK release, as `17.1`. Left out: the current one.",
    ),
]


@router.get("/techniques", operation_id="list_techniques", responses=errors.responses(404))
def list_techniques(
    session: SessionDep,
    principal: Reader,
    q: TextFilter = None,
    version: Version = None,
    after: Annotated[
        str | None,
        Query(pattern=ATTACK_ID, description="Only techniques with an ATT&CK ID after this one."),
    ] = None,
    limit: Limit = PAGE_SIZE,
) -> list[TechniqueListed]:
    """The techniques of the current release or a named one, by ATT&CK ID.

    `q` matches a part of the ID or of the name. It also matches a part of
    the parent's name, so `process injection` lists that technique with its
    sub-techniques. Deprecated and revoked techniques are listed and marked.
    """
    q = checked(q)
    release = _release(session, version)
    parent = aliased(Technique)
    query = (
        select(Technique, parent)
        .outerjoin(parent, parent.id == Technique.parent_id)
        .where(Technique.attack_version_id == release.id)
        .order_by(Technique.attack_id)
        .limit(limit)
    )
    if after is not None:
        query = query.where(Technique.attack_id > after)
    if q is not None:
        query = query.where(
            or_(
                contains(Technique.attack_id, q),
                contains(Technique.name, q),
                contains(parent.name, q),
            )
        )
    return [
        TechniqueListed(
            attack_id=technique.attack_id,
            name=technique.name,
            tactics=technique.tactics,
            deprecated=technique.deprecated,
            revoked=technique.revoked,
            parent=TechniqueRef.model_validate(above) if above is not None else None,
        )
        for technique, above in session.execute(query)
    ]


@router.get(
    "/techniques/{attack_id}", operation_id="get_technique", responses=errors.responses(404)
)
def get_technique(
    attack_id: AttackId,
    session: SessionDep,
    principal: Reader,
    version: Version = None,
) -> TechniqueOut:
    """What ATT&CK says about a technique, in the current release or a named one."""
    release = _release(session, version)
    technique = session.scalar(
        select(Technique).where(
            Technique.attack_version_id == release.id, Technique.attack_id == attack_id
        )
    )
    if technique is None:
        raise errors.not_found("Technique")
    children = session.scalars(
        select(Technique).where(Technique.parent_id == technique.id).order_by(Technique.attack_id)
    ).all()

    def ref(row_id: int | None) -> TechniqueRef | None:
        row = session.get(Technique, row_id) if row_id is not None else None
        return TechniqueRef.model_validate(row) if row is not None else None

    return TechniqueOut(
        attack_id=technique.attack_id,
        attack_version=release.version,
        name=technique.name,
        description=technique.description,
        tactics=technique.tactics,
        platforms=technique.platforms,
        data_sources=technique.data_sources,
        detection=technique.detection,
        url=technique.url,
        deprecated=technique.deprecated,
        revoked=technique.revoked,
        revoked_by=ref(technique.revoked_by_id),
        parent=ref(technique.parent_id),
        subtechniques=[TechniqueRef.model_validate(child) for child in children],
    )


@router.get("/techniques/{attack_id}/reports", operation_id="list_technique_reports")
def list_technique_reports(
    attack_id: AttackId,
    session: SessionDep,
    principal: Reader,
    before: Before = None,
    limit: Limit = PAGE_SIZE,
) -> list[TechniqueReport]:
    """Reports with a behavior mapped to the technique, newest first, each
    with those behaviors. Raw input for counting.

    Matches as the search filter does: a technique includes its
    sub-techniques, and an ID that the current release replaced by this one
    counts too. Each mapping says which ID it was made under. Only published
    evidence is read, so a report still being processed is not listed.
    """
    matches = Technique.attack_id.in_(search_query.technique_ids(session, attack_id))
    if "." not in attack_id:
        matches = or_(matches, Technique.attack_id.like(attack_id + ".%"))
    mapped = (
        select(BehaviorTechnique, Technique.attack_id, AttackVersion.version)
        .join(Technique, Technique.id == BehaviorTechnique.technique_id)
        .join(AttackVersion, AttackVersion.id == BehaviorTechnique.attack_version_id)
        .where(BehaviorTechnique.is_active, matches)
    )
    of_active = BehaviorTechnique.extraction_id == Report.active_extraction_id
    reports = select(Report).where(mapped.where(of_active).exists()).order_by(Report.id.desc())
    if before is not None:
        reports = reports.where(Report.id < before)
    found = session.scalars(reports.limit(limit)).all()
    extractions = [report.active_extraction_id for report in found]

    mappings: dict[int, list[MappedAs]] = {}
    for mapping, mapped_id, version in session.execute(
        mapped.where(BehaviorTechnique.extraction_id.in_(extractions)).order_by(
            Technique.attack_id, BehaviorTechnique.id
        )
    ):
        mappings.setdefault(mapping.behavior_id, []).append(
            MappedAs(
                id=mapping.id,
                attack_id=mapped_id,
                attack_version=version,
                classification=mapping.classification,
                confidence=mapping.confidence,
                needs_review=mapping.needs_review,
                review_reason=mapping.review_reason,
            )
        )
    sources = citations(session, list(mappings), [report.id for report in found])
    behaviors: dict[int, list[MappedBehavior]] = {}
    for behavior in session.scalars(
        select(Behavior).where(Behavior.id.in_(mappings)).order_by(Behavior.ordinal)
    ):
        behaviors.setdefault(behavior.report_id, []).append(
            MappedBehavior(
                id=behavior.id,
                ordinal=behavior.ordinal,
                statement=behavior.statement,
                classification=behavior.classification,
                verified=behavior.verified,
                sources=sources.get(behavior.id, []),
                mappings=mappings[behavior.id],
            )
        )
    return [
        TechniqueReport(
            id=report.id,
            title=report.title,
            publisher=report.publisher,
            published_on=report.published_on,
            ingested_at=report.ingested_at,
            cluster_id=report.cluster_id,
            quality=(
                report.quality_override
                if report.quality_override is not None
                else report.quality_score
            ),
            behaviors=behaviors.get(report.id, []),
        )
        for report in found
    ]
