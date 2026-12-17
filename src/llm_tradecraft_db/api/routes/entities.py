"""Actors, tools, and malware, the queue of names awaiting one, and the
names that are never one (design 6.4, 8.1, 8.2, 8.5)."""

from datetime import date, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator
from sqlalchemy import delete, exists, func, or_, select
from sqlalchemy.orm import Session

from llm_tradecraft_db import audit, targets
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
    Citation,
    EntityRef,
    MentionOut,
    figure_ordinals,
    mention_out,
)
from llm_tradecraft_db.attack.loader import lock_reference_data
from llm_tradecraft_db.db.enums import (
    ENTITY_SOURCES_OURS,
    AliasSource,
    EntityKind,
    EntitySource,
    MentionStatus,
    ReportState,
    TargetKind,
    ToolKind,
    kinds_for,
)
from llm_tradecraft_db.db.models import (
    BehaviorMention,
    Entity,
    EntityAlias,
    EntityMention,
    Report,
    ReportEntity,
)
from llm_tradecraft_db.enrich import attribution_job
from llm_tradecraft_db.ingest import review
from llm_tradecraft_db.jobs import queue
from llm_tradecraft_db.names import apply, rejected, settle
from llm_tradecraft_db.names import policy as names_policy
from llm_tradecraft_db.search import targeting

router = APIRouter(
    tags=["entities"],
    route_class=BoundedBodyRoute,
    responses=errors.responses(401, 403, 422, 429),
)

LOCK_WAIT_SECONDS = 5.0
MAX_RELATED = 50
MAX_LINKED_MENTIONS = 20

# A link counts while its mention belongs to the report's active extraction,
# or when an operator made it directly (design 8.5).
_CURRENT_LINK = or_(
    ReportEntity.mention_id.is_(None),
    EntityMention.extraction_id == Report.active_extraction_id,
)


def _linked_reports():
    """Reports linked to the entity of the enclosing query."""
    return (
        select(Report)
        .join(ReportEntity, ReportEntity.report_id == Report.id)
        .outerjoin(EntityMention, EntityMention.id == ReportEntity.mention_id)
        .where(ReportEntity.entity_id == Entity.id, _CURRENT_LINK)
    )


_REPORT_COUNT = (
    _linked_reports()
    .with_only_columns(func.count(Report.id.distinct()))
    .correlate(Entity)
    .scalar_subquery()
)


class EntityOut(BaseModel):
    id: int
    kind: EntityKind
    name: str
    attack_id: str | None = Field(description="The ATT&CK group or software ID, if it has one.")
    source: EntitySource = Field(
        description="Who maintains the name: ATT&CK, an operator, or nobody since a "
        "model's answer about a name made the entity."
    )
    reports: int = Field(description="Reports linked to the entity.")


class EntityListed(EntityOut):
    matched_alias: str | None = Field(
        description="With `q`: the alias that matched, the shortest if several did."
    )


class AliasOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    alias: str
    source: AliasSource


class LinkedMention(Citation):
    """A name in a report's published evidence that was resolved to the entity."""

    id: int
    surface_text: str = Field(description="The name as the report writes it.")
    resolved_by: Literal["alias", "operator", "model"] = Field(
        description="`alias`: the name is exactly one of the entity's aliases, ignoring "
        "case. `operator`: an operator chose the entity. `model`: a model's answer about "
        "the name was applied; it chose the entity or had it made of the name."
    )
    resolved_at: datetime | None


class LinkedReport(BaseModel):
    id: int
    state: ReportState
    title: str | None
    publisher: str | None
    published_on: date | None
    cluster_id: int | None
    mentions: list[LinkedMention] = Field(
        description="The names that link the report, in the order found, up to 20."
    )
    behaviors: int | None = Field(
        description="How many behaviors of the report's published evidence belong to "
        "the entity: an actor's own, or those done with a tool. 0: the report names "
        "it and gives it no behavior. Null: no model has said whose the report's "
        "behaviors are."
    )


class EntityTarget(BaseModel):
    kind: TargetKind
    value: str = Field(description="As the `sectors` and `locations` filters take it.")
    name: str
    reports: int = Field(description="Reports whose published evidence states it.")
    report_ids: list[int] = Field(description="The newest of them, up to 10.")


class EntityDetail(EntityOut):
    description: str | None
    tool_kind: ToolKind | None
    reproducibility_notes: str | None = Field(
        description="Whether we can legally and practically use it."
    )
    aliases: list[AliasOut]
    linked_reports: list[LinkedReport] = Field(description="The newest of them, up to 50.")
    targets: list[EntityTarget] = Field(
        description="Who reports say it attacked, as a model read them; the value most "
        "reports state first. An actor's: the sectors, countries and regions that "
        "reports give to one of its names. A tool's or a malware family's: those of "
        "the actors of the behaviors done with it, in the same report. Empty also "
        "when no model has read its reports for targets; a report's evidence says "
        "(`targeting`) and cites each target."
    )


class AliasIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    alias: Line


class EntityPatch(BaseModel):
    """Fields left out are not changed; a field given as null is cleared."""

    model_config = ConfigDict(extra="forbid")

    tool_kind: ToolKind | None = None
    reproducibility_notes: Notes | None = None


class CandidateOut(BaseModel):
    """An entity whose name looks like the mention's. A suggestion only."""

    entity_id: int
    kind: EntityKind
    name: str
    matched_alias: str
    reason: str = Field(
        description="`similar_name`: differs in case, spacing, or punctuation. "
        "`other_kind`: the same name under another kind. `same_name`: an entity of the "
        "mention's kind has exactly this name. Only a mention that was reopened can have a "
        "`same_name` candidate, or an `other_kind` one that is a tool for a name taken as "
        "malware or the reverse: any other mention is resolved to such an entity."
    )


class ReportRef(BaseModel):
    id: int
    title: str | None


DecidedBy = Literal["alias", "list", "operator", "model"]


class SuggestionOut(BaseModel):
    """What a model answered when it was asked what the name is, by the
    names policy. A proposal: the name waits for an operator all the same."""

    decision: Literal["existing", "new", "not_an_entity"] | None = Field(
        description="`existing`: the name is the entity in `entity`. `new`: it is an entity "
        "that is not stored yet, and would get the name as the report writes it. "
        "`not_an_entity`: the policy leaves it out. Null: the model gave no usable answer, "
        "and `error` says why."
    )
    entity: EntityRef | None = Field(
        description="For `existing`: the entity the model chose, of those it was offered. "
        "Null when that entity has been deleted since."
    )
    kind: EntityKind | None = Field(description="What the model takes the name to be a name of.")
    confidence: Literal["high", "low"] | None = Field(
        description="`high`: the model says the name and the text that cites it settle it."
    )
    reason: str | None = Field(description="One sentence from the model. Untrusted text.")
    error: Literal["no_text", "refused", "truncated", "invalid"] | None = Field(
        description="Why there is no decision. `no_text`: nothing cites the name, so no model "
        "was asked. `refused`: the model declined. `truncated`: its answer was cut off. "
        "`invalid`: it answered twice with something that is not a decision, or with an "
        "entity it was not offered."
    )
    applied: bool = Field(description="Whether the answer decided the name.")
    held: str | None = Field(
        description="Why an answer the model was sure of was not applied, as a code. The "
        "name waits for an operator. `entity_gone`: the entity it chose was deleted. "
        "`entity_other_kind`: that entity is of a kind the name could not go to. "
        "`new_other_kind`: it takes the name for a kind an entity made of it could not "
        "have. Both are by the rule of the time the answer was looked at, and the answer's "
        "`kind` and the entity say which kinds they were: today an actor against a tool or "
        "malware; before tool and malware became one set of names, also a tool against "
        "malware. "
        "`name_unusable`: the name as written cannot be an entity's name. `name_taken`: an "
        "entity of some kind has the name already. `name_listed`: the name is on the list "
        "of names that are never an entity. `unreadable`: the stored answer is not one. "
        "`failed`: the database refused the write."
    )
    current: bool = Field(
        description="Whether the answer was made under the names policy that is active now. "
        "A name whose answer is not current is asked about again."
    )
    policy_id: int
    prompt_version: str
    model_id: str | None
    job_id: int | None


class QueuedMention(MentionOut):
    report: ReportRef
    resolved_at: datetime | None
    decided_by: DecidedBy | None = Field(
        description="Who decided the name. `alias`: it is exactly a name of the entity, "
        "ignoring case. `list`: it is on the list of names that are never an entity of its "
        "kind. `operator`: an operator. `model`: a model's answer was applied. Null while it "
        "waits."
    )
    reopened_at: datetime | None = Field(
        description="When an operator put the decided name back to waiting. From then on "
        "only an operator decides it."
    )
    candidates: list[CandidateOut]
    suggestion: SuggestionOut | None = Field(
        description="What a model answered about the name. Null until one was asked."
    )


class DecidedMention(QueuedMention):
    also_resolved: int = Field(
        description="Other waiting mentions that the decision resolved to the same entity, "
        "because they write one of its names."
    )
    also_rejected: int = Field(
        description="Other waiting mentions that a remembered rejection rejected with this "
        "one, because they write the same name under the same kind."
    )


class RejectedNameOut(BaseModel):
    """A name that is never an entity of a kind."""

    id: int
    kind: EntityKind
    name: str
    created_at: datetime
    created_by: str = Field(description="The prefix of the operator's key.")
    entity: EntityRef | None = Field(
        description="An entity of the kind that has the name as an alias, which an ATT&CK "
        "import brought after the name was listed. The alias wins: the entry decides nothing "
        "while the entity has it."
    )


class EntityDeleted(BaseModel):
    id: int
    mentions: int = Field(description="Names that were resolved to the entity, in any evidence.")
    remembered: int = Field(
        description="Names the deletion put on the list of names that are never an entity."
    )


class Resolution(BaseModel):
    """What to do with a name: `resolve` it to an entity, `create` an
    entity from it, or `reject` it as no entity at all. The entity is of
    the kind the report gave the name; for a name taken as a tool or as
    malware it may be of the other of the two."""

    model_config = ConfigDict(extra="forbid")

    action: Literal["resolve", "create", "reject"]
    entity_id: Annotated[int | None, Field(ge=1, le=MAX_ID)] = Field(
        default=None, description="For `resolve`: the entity."
    )
    name: Line | None = Field(
        default=None,
        description="For `create`: the new entity's name. Left out: the name as the report "
        "writes it, which becomes an alias either way.",
    )
    kind: EntityKind | None = Field(
        default=None,
        description="For `create`: the new entity's kind. Left out: the kind the report "
        "gave the name. A name taken as a tool can be made malware and the reverse; an "
        "actor is an actor.",
    )
    remember: bool = Field(
        default=False,
        description="For `resolve`: also keep the name as the report writes it as an alias "
        "of the entity. Every report that writes it, now or later, is then resolved to the "
        "entity without being asked about. For `reject`: also put the name on the list of "
        "names that are never an entity of this kind. Every report that writes it under the "
        "kind, now or later, then has it rejected without being asked about.",
    )

    @model_validator(mode="after")
    def _fits_the_action(self) -> Resolution:
        if (self.entity_id is not None) != (self.action == "resolve"):
            raise ValueError("entity_id is required for resolve and not allowed otherwise")
        if self.name is not None and self.action != "create":
            raise ValueError("name is allowed for create only")
        if self.kind is not None and self.action != "create":
            raise ValueError("kind is allowed for create only")
        if self.remember and self.action == "create":
            raise ValueError("remember is allowed for resolve and reject only")
        return self


def _entity(session: Session, kind: EntityKind, entity_id: int, lock: bool = False) -> Entity:
    entity = session.get(Entity, entity_id, with_for_update=lock, populate_existing=lock)
    if entity is None or entity.kind != kind:
        raise errors.not_found("Entity")
    return entity


def _detail(session: Session, entity: Entity) -> EntityDetail:
    aliases = session.scalars(
        select(EntityAlias)
        .where(EntityAlias.entity_id == entity.id)
        .order_by(func.lower(EntityAlias.alias), EntityAlias.id)
    ).all()
    linked = session.scalars(
        _linked_reports()
        .where(Entity.id == entity.id)
        .distinct()
        .order_by(Report.id.desc())
        .limit(MAX_RELATED)
    ).all()
    count = session.scalar(select(_REPORT_COUNT).where(Entity.id == entity.id))
    report_ids = [report.id for report in linked]
    ordinals = figure_ordinals(session, report_ids)
    mentions: dict[int, list[LinkedMention]] = {}
    for mention in session.scalars(
        select(EntityMention)
        .join(Report, Report.active_extraction_id == EntityMention.extraction_id)
        .where(
            EntityMention.entity_id == entity.id,
            EntityMention.status == MentionStatus.RESOLVED,
            EntityMention.report_id.in_(report_ids),
        )
        .order_by(EntityMention.id)
    ):
        found = mentions.setdefault(mention.report_id, [])
        if len(found) < MAX_LINKED_MENTIONS:
            found.append(
                LinkedMention(
                    id=mention.id,
                    surface_text=mention.surface_text,
                    start_line=mention.start_line,
                    end_line=mention.end_line,
                    figure_id=mention.figure_id,
                    figure_ordinal=ordinals.get(mention.figure_id),
                    resolved_by=settle.decided_by(mention),
                    resolved_at=mention.resolved_at,
                )
            )
    attributed = set(
        session.scalars(
            select(Report.id).where(
                Report.id.in_(report_ids), attribution_job.has_run(Report.active_extraction_id)
            )
        )
    )
    behaviors = dict(
        session.execute(
            select(EntityMention.report_id, func.count(BehaviorMention.behavior_id.distinct()))
            .join(Report, Report.active_extraction_id == EntityMention.extraction_id)
            .join(BehaviorMention, BehaviorMention.mention_id == EntityMention.id)
            .where(EntityMention.entity_id == entity.id, EntityMention.report_id.in_(report_ids))
            .group_by(EntityMention.report_id)
        ).all()
    )
    return EntityDetail(
        id=entity.id,
        kind=entity.kind,
        name=entity.name,
        attack_id=entity.attack_id,
        source=entity.source,
        reports=count,
        description=entity.description,
        tool_kind=entity.tool_kind,
        reproducibility_notes=entity.reproducibility_notes,
        aliases=[AliasOut.model_validate(alias) for alias in aliases],
        targets=[
            EntityTarget(
                kind=kind,
                value=value,
                name=targets.name(kind, value),
                reports=len(reports),
                report_ids=reports[: targeting.MAX_REPORTS_LISTED],
            )
            for kind, value, reports in targeting.of_entity(session, entity.id, entity.kind)
        ],
        linked_reports=[
            LinkedReport(
                id=report.id,
                state=report.state,
                title=report.title,
                publisher=report.publisher,
                published_on=report.published_on,
                cluster_id=report.cluster_id,
                mentions=mentions.get(report.id, []),
                behaviors=behaviors.get(report.id, 0) if report.id in attributed else None,
            )
            for report in linked
        ],
    )


@router.get("/entities", operation_id="list_entities")
def list_entities(
    session: SessionDep,
    principal: Reader,
    kind: EntityKind | None = None,
    source: Annotated[
        EntitySource | None,
        Query(
            description="Only the entities of this source: those ATT&CK lists, those an "
            "operator made, or those made from a model's answer about a name."
        ),
    ] = None,
    q: TextFilter = None,
    before: Before = None,
    limit: Limit = PAGE_SIZE,
) -> list[EntityListed]:
    """Actors, tools, and malware, newest first. `q` matches names and aliases."""
    q = checked(q)
    matched = None
    query = select(Entity, _REPORT_COUNT).order_by(Entity.id.desc()).limit(limit)
    if kind is not None:
        query = query.where(Entity.kind == kind)
    if source is not None:
        query = query.where(Entity.source == source)
    if before is not None:
        query = query.where(Entity.id < before)
    if q is not None:
        matching = select(EntityAlias.alias).where(
            EntityAlias.entity_id == Entity.id, contains(EntityAlias.alias, q)
        )
        matched = (
            matching.order_by(func.length(EntityAlias.alias), EntityAlias.alias)
            .limit(1)
            .scalar_subquery()
        )
        query = query.where(or_(contains(Entity.name, q), matching.exists()))
        query = query.add_columns(matched)
    return [
        EntityListed(
            id=entity.id,
            kind=entity.kind,
            name=entity.name,
            attack_id=entity.attack_id,
            source=entity.source,
            reports=count,
            matched_alias=rest[0] if rest else None,
        )
        for entity, count, *rest in session.execute(query)
    ]


@router.get(
    "/entities/{kind}/{entity_id}", operation_id="get_entity", responses=errors.responses(404)
)
def get_entity(
    kind: EntityKind, entity_id: RowId, session: SessionDep, principal: Reader
) -> EntityDetail:
    """An actor, tool, or malware with its aliases and the reports linked to it."""
    return _detail(session, _entity(session, kind, entity_id))


@router.post(
    "/entities/{kind}/{entity_id}/aliases",
    operation_id="add_entity_alias",
    responses=errors.responses(404, 409, 503),
)
def add_entity_alias(
    kind: EntityKind, entity_id: RowId, body: AliasIn, session: SessionDep, principal: Operator
) -> EntityDetail:
    """Give an entity another name it is known by.

    A name the entity already has from ATT&CK becomes the operator's, so a
    later import cannot take it away. A name another entity of the kind
    holds is refused. Names waiting in the queue that write one of the
    entity's names are resolved to it, as a later report's are. A name on
    the list of names that are never an entity of the kind is taken off it.
    """
    # The lock imports take: they decide from the names stored.
    lock_reference_data(session, wait_seconds=LOCK_WAIT_SECONDS)
    entity = _entity(session, kind, entity_id, lock=True)
    _add_alias(session, entity, body.alias, principal.prefix, field="alias")
    settle.carry_over(session, entity, principal.prefix)
    session.commit()
    return _detail(session, entity)


def _add_alias(session: Session, entity: Entity, alias: str, actor: str, *, field: str) -> None:
    """Make a name the operator's alias of the entity. The caller holds the
    lock on the reference data and on the entity."""
    try:
        added = apply.add_alias(session, entity, alias, actor)
    except apply.Taken:
        raise errors.conflict("Another entity of that kind has that name.", field=field) from None
    if added is not None:
        # The alias decides the name from now on.
        rejected.forget(session, entity.kind, [alias], actor=actor)


@router.patch(
    "/entities/{kind}/{entity_id}",
    operation_id="update_entity",
    responses=errors.responses(404, 503),
)
def update_entity(
    kind: EntityKind, entity_id: RowId, body: EntityPatch, session: SessionDep, principal: Operator
) -> EntityDetail:
    """Set what kind of tool a tool is, and the notes on whether we can use it."""
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    entity = _entity(session, kind, entity_id, lock=True)
    if body.tool_kind is not None and kind != EntityKind.TOOL:
        raise errors.invalid("Only a tool has a tool kind.")
    changed = sorted(body.model_fields_set)
    for column in changed:
        setattr(entity, column, getattr(body, column))
    audit.record(
        session,
        actor=principal.prefix,
        action="entity.update",
        target_type="entity",
        target_id=entity.id,
        detail={"fields": changed},
    )
    session.commit()
    return _detail(session, entity)


# The queue of names


def _queued(session: Session, *where) -> list[QueuedMention]:
    rows = session.execute(
        select(EntityMention, Entity.name, Report.title)
        .join(Report, Report.active_extraction_id == EntityMention.extraction_id)
        .outerjoin(Entity, Entity.id == EntityMention.entity_id)
        .where(*where)
    ).all()
    ordinals = figure_ordinals(session, list({mention.report_id for mention, _, _ in rows}))
    # A candidate and a suggestion are stored with the name; the entity
    # either names may have been deleted since.
    offered = {entry["entity_id"] for mention, _, _ in rows for entry in mention.candidates}
    offered |= {
        chosen
        for mention, _, _ in rows
        if mention.suggestion and type(chosen := mention.suggestion.get("entity_id")) is int
    }
    there = (
        dict(session.execute(select(Entity.id, Entity.name).where(Entity.id.in_(offered))).all())
        if offered
        else {}
    )
    policy = names_policy.active(session) if any(row[0].suggestion for row in rows) else None
    return [
        QueuedMention(
            **mention_out(mention, name, ordinals),
            report=ReportRef(id=mention.report_id, title=title),
            resolved_at=mention.resolved_at,
            decided_by=settle.decided_by(mention),
            reopened_at=mention.reopened_at,
            candidates=[entry for entry in mention.candidates if entry["entity_id"] in there],
            suggestion=_suggestion(mention.suggestion, there, policy.id if policy else None),
        )
        for mention, name, title in rows
    ]


def _suggestion(
    stored: dict | None, there: dict[int, str], policy_id: int | None
) -> SuggestionOut | None:
    """A stored answer as it is served. One that does not fit is not worth
    failing a response over: it is served as none."""
    if stored is None:
        return None
    entity_id = stored.get("entity_id")
    try:
        return SuggestionOut.model_validate(
            {
                **{name: stored.get(name) for name in SuggestionOut.model_fields},
                "entity": (
                    EntityRef(id=entity_id, name=there[entity_id])
                    if type(entity_id) is int and entity_id in there
                    else None
                ),
                "current": stored.get("policy_id") == policy_id,
            }
        )
    except ValidationError:
        return None


@router.get("/mentions", operation_id="list_mentions")
def list_mentions(
    session: SessionDep,
    principal: Reader,
    status: MentionStatus | None = None,
    kind: EntityKind | None = None,
    report_id: Annotated[int | None, Query(ge=1, le=MAX_ID)] = None,
    decided_by: Annotated[
        DecidedBy | None,
        Query(description="Only the names this decided: see `decided_by` in the answer."),
    ] = None,
    before: Before = None,
    limit: Limit = PAGE_SIZE,
) -> list[QueuedMention]:
    """Names found in published evidence, newest first. `status=unresolved`
    is the queue an operator works through; each name comes with the
    entities that look like it and, where a model was asked what the name
    is, with its answer."""
    page = select(EntityMention.id).join(
        Report, Report.active_extraction_id == EntityMention.extraction_id
    )
    if status is not None:
        page = page.where(EntityMention.status == status)
    if kind is not None:
        page = page.where(EntityMention.entity_kind == kind)
    if report_id is not None:
        page = page.where(EntityMention.report_id == report_id)
    if decided_by is not None:
        page = page.where(settle.decided_by_is(decided_by))
    if before is not None:
        page = page.where(EntityMention.id < before)
    ids = session.scalars(page.order_by(EntityMention.id.desc()).limit(limit)).all()
    found = _queued(session, EntityMention.id.in_(ids))
    return sorted(found, key=lambda mention: -mention.id)


@router.post(
    "/mentions/{mention_id}/resolve",
    operation_id="resolve_mention",
    responses=errors.responses(404, 409, 503),
)
def resolve_mention(
    mention_id: RowId, body: Resolution, session: SessionDep, principal: Operator
) -> DecidedMention:
    """Decide what an unresolved name is: an existing entity, a new one, or none.

    Resolving links the report to the entity. A decision is changed by
    reopening the mention. It is made for this mention; other waiting
    mentions are resolved with it only where they write, exactly, a name
    the entity has. A new entity has the name as written, so the same name
    waiting in other reports goes with it. An existing entity has it only
    with `remember`. A rejection is of this mention alone, unless it is
    remembered: then the name goes on the list of names that are never an
    entity of the kind, and the same name waiting under that kind in other
    reports is rejected with it.
    """
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    mention = session.get(EntityMention, mention_id)
    if mention is None:
        raise errors.not_found("Mention")
    # Before any report, and before the names are read: an import may be
    # changing them, and an entity is deleted under this lock.
    lock_reference_data(session)
    report = review.lock_report(session, mention.report_id)
    if report is None:
        raise errors.not_found("Mention")
    session.refresh(mention)
    if mention.extraction_id != report.active_extraction_id:
        raise errors.conflict("The mention belongs to evidence that is no longer published.")
    if mention.status != MentionStatus.UNRESOLVED:
        raise errors.conflict(f"The mention is already {mention.status}.")

    entity: Entity | None = None
    if body.action == "resolve":
        entity = session.get(Entity, body.entity_id)
        if entity is None:
            raise errors.invalid("No entity has that ID.")
        if entity.kind not in kinds_for(mention.entity_kind):
            raise errors.invalid(
                f"The mention names a {mention.entity_kind}; that entity is a {entity.kind}."
            )
        if body.remember:
            _remember(session, entity, mention.surface_text, principal.prefix)
    elif body.action == "create":
        kind = body.kind or mention.entity_kind
        if kind not in kinds_for(mention.entity_kind):
            raise errors.invalid(
                f"The mention names a {mention.entity_kind}; it cannot be made a {kind}."
            )
        entity = _create(session, mention, kind, body.name, principal.prefix)

    apply.write(session, mention, entity, action=body.action, actor=principal.prefix)
    also_resolved = also_rejected = 0
    if entity is not None:
        also_resolved = settle.carry_over(session, entity, principal.prefix)
    elif body.remember:
        also_rejected = _never(session, mention, principal.prefix)
    session.commit()
    (out,) = _queued(session, EntityMention.id == mention.id)
    return DecidedMention(
        **out.model_dump(), also_resolved=also_resolved, also_rejected=also_rejected
    )


def _never(session: Session, mention: EntityMention, actor: str) -> int:
    """Put the name a rejected mention writes on the list of names that are
    never an entity of its kind. Returns how many other waiting names that
    rejected."""
    try:
        return rejected.add(
            session, mention.entity_kind, mention.surface_text, actor=actor
        ).rejected
    except rejected.Unusable:
        raise errors.invalid(
            "The name as written cannot be kept on the list. Reject it without remembering it."
        ) from None
    except rejected.Held:
        raise errors.conflict(
            f"A {mention.entity_kind} has that name as an alias, so a report that writes it is "
            "resolved to that entity. Reject it without remembering it.",
            field="remember",
        ) from None


def _remember(session: Session, entity: Entity, written: str, actor: str) -> None:
    """Keep the name as a report writes it as the operator's alias of the entity."""
    alias = apply.name_of(written)
    if alias is None:
        raise errors.invalid(
            "The name as written cannot be kept as an alias. Resolve it without remembering it."
        )
    session.refresh(entity, with_for_update=True)
    holder = settle.holder(session, entity.kind, alias)
    if holder is not None and holder != entity.id:
        raise errors.conflict(
            f"Another {entity.kind} has that name, so it cannot be kept as an alias of this "
            "one. Resolve it without remembering it.",
            field="remember",
        )
    _add_alias(session, entity, alias, actor, field="remember")


def _create(
    session: Session, mention: EntityMention, kind: str, name: str | None, actor: str
) -> Entity:
    written = mention.surface_text
    if name is None:
        name = apply.name_of(written)
        if name is None:
            raise errors.invalid("The name as written cannot be an entity's name. Give one.")
    names = apply.names_for(name, written)
    for candidate in names:
        if settle.holder(session, kind, candidate) is not None:
            raise errors.conflict(
                f"A {kind} with that name or alias exists. Resolve the mention to it instead.",
                field="name",
            )
    entity = apply.create_entity(
        session,
        kind=kind,
        name=name,
        written=written,
        actor=actor,
        source=EntitySource.OPERATOR,
    )
    # An entity has the names now, so the list for its kind no longer
    # decides them.
    rejected.forget(session, kind, names, actor=actor)
    return entity


# Undoing a decision


@router.post(
    "/mentions/{mention_id}/reopen",
    operation_id="reopen_mention",
    responses=errors.responses(404, 409, 503),
)
def reopen_mention(mention_id: RowId, session: SessionDep, principal: Operator) -> QueuedMention:
    """Put a decided name of published evidence back to waiting.

    The link the decision made, from the report to an entity, is removed.
    From then on only an operator decides the mention: it is not resolved
    when an entity gets its name as an alias, not rejected when the name
    goes on the list, and no model's answer is applied to it. Refused when
    an operator also asserted the link by hand.
    """
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    mention = session.get(EntityMention, mention_id)
    if mention is None:
        raise errors.not_found("Mention")
    report = review.lock_report(session, mention.report_id)
    if report is None:
        raise errors.not_found("Mention")
    session.refresh(mention)
    if mention.extraction_id != report.active_extraction_id:
        raise errors.conflict("The mention belongs to evidence that is no longer published.")
    if mention.status == MentionStatus.UNRESOLVED:
        raise errors.conflict("The mention is not decided.")
    asserted = exists().where(
        ReportEntity.mention_id == mention.id, ReportEntity.asserted_by_key_prefix.is_not(None)
    )
    if session.scalar(select(asserted)):
        raise errors.conflict("An operator asserted the link this decision made. It is kept.")
    was = {"status": mention.status, "entity_id": mention.entity_id}
    # The link refers to the mention as resolved, so it goes first. What
    # behaviors the name belongs to is of the name, and stays.
    session.execute(delete(ReportEntity).where(ReportEntity.mention_id == mention.id))
    mention.status = MentionStatus.UNRESOLVED
    mention.entity_id = mention.resolved_kind = None
    mention.resolved_at = None
    mention.resolved_by_key_prefix = None
    mention.reopened_at = func.now()
    settle.note_look_alikes(session, [mention])
    audit.record(
        session,
        actor=principal.prefix,
        action="mention.reopen",
        target_type="entity_mention",
        target_id=mention.id,
        detail={"report_id": report.id, "was": was},
    )
    session.commit()
    (out,) = _queued(session, EntityMention.id == mention.id)
    return out


@router.delete(
    "/entities/{kind}/{entity_id}",
    operation_id="delete_entity",
    responses=errors.responses(404, 409, 503),
)
def delete_entity(
    kind: EntityKind,
    entity_id: RowId,
    session: SessionDep,
    principal: Operator,
    mentions: Annotated[
        Literal["reopen", "reject"],
        Query(
            description="What becomes of the names that were resolved to the entity. "
            "`reopen`: they wait again, to be decided as a new name is. `reject`: they are "
            "rejected."
        ),
    ],
    remember: Annotated[
        bool,
        Query(
            description="Also put the entity's names, and each name a report wrote for it, "
            "on the list of names that are never an entity, so that it is not made again "
            "from the next report. A name another entity of the kind has is left out."
        ),
    ] = False,
) -> EntityDeleted:
    """Delete an entity that was made here, with its aliases and its links.

    Refused for an entity ATT&CK lists, and for one an operator linked by
    hand to a report. The names that were resolved to it, in
    published evidence and in evidence that was replaced, are put back to
    waiting or rejected, as `mentions` says.
    """
    # Every writer of a link to an entity holds this, so nothing new can
    # refer to the entity from here on.
    lock_reference_data(session, wait_seconds=LOCK_WAIT_SECONDS)
    entity = _entity(session, kind, entity_id, lock=True)
    if entity.attack_id is not None or entity.source not in ENTITY_SOURCES_OURS:
        raise errors.conflict("ATT&CK lists this entity. It cannot be deleted.")
    report_ids = {
        *session.scalars(
            select(EntityMention.report_id).where(EntityMention.entity_id == entity.id)
        ),
        *session.scalars(select(ReportEntity.report_id).where(ReportEntity.entity_id == entity.id)),
    }
    # In the order every other writer of several reports takes them.
    session.scalars(
        select(Report.id).where(Report.id.in_(report_ids)).order_by(Report.id).with_for_update()
    ).all()
    asserted = exists().where(
        ReportEntity.entity_id == entity.id, ReportEntity.asserted_by_key_prefix.is_not(None)
    )
    if session.scalar(select(asserted)):
        raise errors.conflict(
            "An operator linked this entity to a report by hand. It cannot be deleted."
        )
    found = session.scalars(
        select(EntityMention)
        .where(EntityMention.entity_id == entity.id)
        .order_by(EntityMention.id)
        .execution_options(populate_existing=True)
    ).all()
    # Read before anything is removed: its own names under its kind, and
    # what each report wrote for it under the kind the report gave.
    names = [(entity.kind, entity.name)]
    names += [
        (entity.kind, alias)
        for alias in session.scalars(
            select(EntityAlias.alias)
            .where(EntityAlias.entity_id == entity.id)
            .order_by(EntityAlias.id)
        )
    ]
    names += [(mention.entity_kind, mention.surface_text) for mention in found]

    # The links refer to the mentions as resolved, so they go first.
    session.execute(delete(ReportEntity).where(ReportEntity.entity_id == entity.id))
    for mention in found:
        mention.entity_id = mention.resolved_kind = None
        if mentions == "reject":
            mention.status = MentionStatus.REJECTED
            mention.resolved_at = func.now()
            mention.resolved_by_key_prefix = principal.prefix
        else:
            mention.status = MentionStatus.UNRESOLVED
            mention.resolved_at = None
            mention.resolved_by_key_prefix = None
            # What a model answered about it was applied or held against
            # an entity that is gone. It is asked again.
            mention.suggestion = None
    session.flush()
    session.delete(entity)
    session.flush()
    audit.record(
        session,
        actor=principal.prefix,
        action="entity.delete",
        target_type="entity",
        target_id=entity_id,
        detail={
            "kind": kind,
            "mentions": mentions,
            "remember": remember,
            "mention_ids": [mention.id for mention in found],
            "report_ids": sorted({mention.report_id for mention in found}),
        },
    )
    remembered = 0
    if remember:
        for of_kind, name in names:
            try:
                remembered += rejected.add(session, of_kind, name, actor=principal.prefix).new
            except rejected.Unusable, rejected.Held:
                continue
    if mentions == "reopen":
        # As a new name is decided: another entity's alias, then the list.
        settle.settle(session, found)
        # Also for a name an operator had reopened, which nothing settles.
        settle.note_look_alikes(
            session, [mention for mention in found if mention.status == MentionStatus.UNRESOLVED]
        )
    session.commit()
    return EntityDeleted(id=entity_id, mentions=len(found), remembered=remembered)


# The names that are never an entity


@router.get("/rejected-names", operation_id="list_rejected_names")
def list_rejected_names(
    session: SessionDep,
    principal: Operator,
    kind: EntityKind | None = None,
    before: Before = None,
    limit: Limit = PAGE_SIZE,
) -> list[RejectedNameOut]:
    """The names that are never an entity of a kind, newest first. A
    mention that writes one under that kind is rejected without anybody
    being asked. An operator adds a name by rejecting a mention, or deleting
    an entity, with `remember`."""
    return [
        RejectedNameOut(
            id=entry.id,
            kind=entry.kind,
            name=entry.name,
            created_at=entry.created_at,
            created_by=entry.created_by,
            entity=None if held is None else EntityRef(id=held, name=name),
        )
        for entry, held, name in rejected.listed(session, kind=kind, before=before, limit=limit)
    ]


@router.delete(
    "/rejected-names/{name_id}",
    operation_id="remove_rejected_name",
    status_code=204,
    responses=errors.responses(404, 503),
)
def remove_rejected_name(name_id: RowId, session: SessionDep, principal: Operator) -> None:
    """Take a name off the list. A later report that writes it waits for a
    decision again. The mentions the entry rejected stay rejected; reopen
    one to decide it otherwise."""
    lock_reference_data(session, wait_seconds=LOCK_WAIT_SECONDS)
    if not rejected.remove(session, name_id, actor=principal.prefix):
        raise errors.not_found("Rejected name")
    session.commit()
