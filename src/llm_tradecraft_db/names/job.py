"""The name decision job: a model is asked what each waiting name of a
report's published evidence is, and its answer is kept on the name as a
suggestion (design 6.4). With `NAME_AUTO_DECIDE` on, an answer the model
was sure of is then applied where the rules allow it (`names/decide.py`).

The job runs on a report that is `ready` and is outside the chain that
makes it so: a refusal or a failure leaves the report ready and its names
waiting for an operator, as they wait without it. One model call per
name, so that a refusal costs one name.

What an alias or the list of names that are never an entity decides is
not asked about: the storing transaction settles it, by the order of
precedence every other writer uses (`names/settle.py`).
"""

import time
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

from pydantic import BaseModel, ConfigDict, ValidationError
from sqlalchemy import ColumnElement, and_, exists, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from llm_tradecraft_db import audit
from llm_tradecraft_db.attack.loader import lock_reference_data
from llm_tradecraft_db.config import get_settings
from llm_tradecraft_db.db.enums import (
    EntitySource,
    JobKind,
    JobState,
    MentionStatus,
    ReportState,
)
from llm_tradecraft_db.db.models import (
    Entity,
    EntityAlias,
    EntityMention,
    Figure,
    Job,
    Report,
)
from llm_tradecraft_db.db.models.intake import ACTIVE_JOB_STATES
from llm_tradecraft_db.enrich import attribution_job
from llm_tradecraft_db.jobs import queue
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure, RetryLater
from llm_tradecraft_db.jobs.handlers import Handler, JobContext
from llm_tradecraft_db.jobs.queue import LeaseLost, NextJob, Outcome
from llm_tradecraft_db.llm import client
from llm_tradecraft_db.names import answer as answers
from llm_tradecraft_db.names import apply, candidates, decide, prompt, settle
from llm_tradecraft_db.names import policy as names_policy
from llm_tradecraft_db.names import rejected as rejected_names

CALL_SECONDS = 60.0
DEADLINE_SECONDS = 900.0
# No further name is asked about once the job has run this long. The names
# not reached have no answer and are asked about by the next job.
ASK_SECONDS = 600.0
# A longer wait is a failure the job is tried again after.
LOCK_WAIT_SECONDS = 30.0

# Why a name has no answer, as its suggestion's `error`.
NO_TEXT = "no_text"
REFUSED = "refused"
TRUNCATED = "truncated"
INVALID = "invalid"


class NamePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    extraction_id: int


@dataclass(frozen=True)
class Question:
    mention_id: int
    written: str
    kind: str
    # The text that cites the name; empty when nothing does.
    cited: str


@dataclass(frozen=True)
class Inputs:
    # The policy that was active when the job read it; each answer records it.
    policy_id: int
    policy_sha256: str
    policy_text: str
    title: str | None
    questions: list[Question]
    # Every name of every entity, to find the ones to offer.
    known: list[candidates.Known]


@dataclass(frozen=True)
class Said:
    """What came of asking about one name."""

    mention_id: int
    answer: answers.Answer | None = None
    # Why there is no answer.
    error: str | None = None
    model_id: str | None = None


@dataclass
class Queued:
    """What `queue_reports` did with the reports that have work, by ID."""

    queued: list[int] = field(default_factory=list)
    # A job of the report is queued or running, or the report is being
    # written to.
    busy: list[int] = field(default_factory=list)
    # The report's latest job is a failed or cancelled stage. A newer job
    # would make that one impossible to retry.
    passed_over: list[int] = field(default_factory=list)


class NamesProblem(Exception):
    """Names cannot be asked about as things are; the message is for the operator."""


# Which names a job has work for


def _open(extraction_id: Any) -> ColumnElement[bool]:
    """The names of an extraction that wait and that an operator did not
    put back: the only ones anything but an operator decides."""
    return and_(
        EntityMention.extraction_id == extraction_id,
        EntityMention.status == MentionStatus.UNRESOLVED,
        EntityMention.reopened_at.is_(None),
    )


def _unanswered(policy_id: int) -> ColumnElement[bool]:
    """No model was asked about the name under this policy. A name the
    model gave no usable answer for was asked about."""
    return or_(
        EntityMention.suggestion.is_(None),
        # As text: a stored value that is no number is another policy's too.
        EntityMention.suggestion["policy_id"].astext.is_distinct_from(str(policy_id)),
    )


def _to_apply(policy_id: int) -> ColumnElement[bool]:
    """A model's answer under this policy that it was sure of, and that was
    neither applied nor held: the one thing left to do with it is to apply
    it. An answer is used once (`names/decide.py`)."""
    stored = EntityMention.suggestion
    return and_(
        stored["policy_id"].astext == str(policy_id),
        stored["confidence"].astext == answers.Sureness.HIGH.value,
        stored["applied"].astext.is_distinct_from("true"),
        stored["held"].astext.is_(None),
    )


def _has_work(extraction_id: Any, policy_id: int) -> ColumnElement[bool]:
    """Whether a job would change anything for the extraction: a name an
    alias or the list settles, a name to ask about, or, where answers are
    applied (`NAME_AUTO_DECIDE`), an answer to apply."""
    work = [settle.decided_by_rule(), _unanswered(policy_id)]
    if get_settings().name_auto_decide:
        work.append(_to_apply(policy_id))
    return exists().where(_open(extraction_id), or_(*work))


def job_for(session: Session, extraction_id: int) -> NextJob | None:
    """The job to queue when this extraction is published, or None: names
    are not decided by a model here (`NAME_DECISIONS_ENABLED`), no policy
    is stored, or the extraction has no name to settle, to ask about or to
    apply an answer to."""
    if not get_settings().name_decisions_enabled:
        return None
    policy = names_policy.active(session)
    if policy is None:
        return None
    session.flush()
    if not session.scalar(select(_has_work(extraction_id, policy.id))):
        return None
    return NextJob(JobKind.NAME_DECISION, {"extraction_id": extraction_id})


def queue_reports(session: Session, *, report_id: int | None, actor: str) -> Queued:
    """Queue a job for every ready report that has work, or for one.

    A report whose job asks about fewer names than it has, or makes fewer
    entities than its answers ask for, is found again when that job has
    ended, so this is run until it queues nothing.
    """
    if not get_settings().name_decisions_enabled:
        raise NamesProblem("names are not decided by a model here (NAME_DECISIONS_ENABLED is off)")
    policy = names_policy.active(session)
    if policy is None:
        raise NamesProblem("no policy is stored; add one with `names policy set FILE`")
    if report_id is not None and session.get(Report, report_id) is None:
        raise NamesProblem(f"no report has the ID {report_id}")
    with_work = (
        Report.state == ReportState.READY,
        _has_work(Report.active_extraction_id, policy.id),
    )
    found = select(Report.id).where(*with_work).order_by(Report.id)
    if report_id is not None:
        found = found.where(Report.id == report_id)
    out = Queued()
    for found_id in session.scalars(found).all():
        # Not waited for: a report that is being written to is busy.
        report = session.scalar(
            select(Report)
            .where(Report.id == found_id)
            .with_for_update(skip_locked=True)
            .execution_options(populate_existing=True)
        )
        if report is None:
            out.busy.append(found_id)
            continue
        # Read again under the lock: its job may just have ended.
        if session.scalar(select(Report.id).where(Report.id == found_id, *with_work)) is None:
            continue
        latest = session.scalar(
            select(Job).where(Job.report_id == found_id).order_by(Job.id.desc()).limit(1)
        )
        if latest is not None and latest.state in ACTIVE_JOB_STATES:
            out.busy.append(found_id)
            continue
        if (
            latest is not None
            and latest.state in (JobState.FAILED, JobState.CANCELLED)
            and latest.kind != JobKind.NAME_DECISION
            and not attribution_job.outside_chain(latest, report)
        ):
            out.passed_over.append(found_id)
            continue
        try:
            queue.enqueue(
                session,
                kind=JobKind.NAME_DECISION,
                payload={"extraction_id": report.active_extraction_id},
                report_id=found_id,
                created_by=actor,
            )
        except queue.ActiveJobExists:
            out.busy.append(found_id)
            continue
        out.queued.append(found_id)
    return out


# The job


def _cited(session: Session, markdown: str, mention: EntityMention) -> str:
    if mention.start_line is not None and mention.end_line is not None:
        cited = prompt.cited_lines(
            markdown, mention.start_line, mention.end_line, mention.surface_text
        )
    else:
        figure = session.get(Figure, mention.figure_id) if mention.figure_id else None
        if figure is None:
            return ""
        cited = prompt.cited_figure(
            prompt.FigureText(figure.ordinal, figure.caption, figure.description, figure.ocr_text)
        )
    return cited if cited.strip() else ""


def read(session: Session, context: JobContext) -> Inputs | None:
    settings = get_settings()
    report = session.get(Report, context.report_id)
    if report is None:
        raise LeaseLost  # deleted, and its jobs with it
    extraction_id = context.payload.extraction_id
    policy = names_policy.active(session)
    # Switched off since the job was queued, or the evidence was replaced:
    # no model is asked. `store` still settles what a rule decides.
    if (
        not settings.name_decisions_enabled
        or policy is None
        or report.active_extraction_id != extraction_id
        or report.confirmed_markdown is None
    ):
        return None
    mentions = session.scalars(
        select(EntityMention)
        .where(_open(extraction_id), ~settle.decided_by_rule(), _unanswered(policy.id))
        .order_by(EntityMention.id)
        .limit(settings.name_max_per_job)
    ).all()
    questions = [
        Question(
            mention_id=mention.id,
            written=mention.surface_text,
            kind=mention.entity_kind,
            cited=_cited(session, report.confirmed_markdown, mention),
        )
        for mention in mentions
    ]
    known: list[candidates.Known] = []
    if questions:
        own = select(Entity.id, Entity.kind, Entity.name, Entity.name)
        aliases = select(Entity.id, Entity.kind, Entity.name, EntityAlias.alias).join(
            EntityAlias, EntityAlias.entity_id == Entity.id
        )
        # An entity's own name may have no alias row.
        known = candidates.index(tuple(row) for row in session.execute(own.union(aliases)).all())
    return Inputs(
        policy_id=policy.id,
        policy_sha256=policy.sha256,
        policy_text=policy.text,
        title=report.title,
        questions=questions,
        known=known,
    )


def _count(metadata: dict[str, Any], completion: client.Completion) -> None:
    """Add an answer's tokens to the job's run metadata, which is stored
    however the job ends. A request that ended without an answer (a
    refusal, a cut-off answer, one that is not JSON) is counted as a call
    and its tokens are not known here."""
    counts = {
        "input_tokens": completion.input_tokens,
        "output_tokens": completion.output_tokens,
        **client.usage_details([completion]),
    }
    for name, value in counts.items():
        if value is not None:
            metadata[name] = metadata.get(name, 0) + value


def _ask(
    inputs: Inputs,
    question: Question,
    offered: Sequence[candidates.Offered],
    alias: str,
    metadata: dict[str, Any],
) -> Said:
    """Ask the model about one name. What may pass for the whole job (the
    proxy unreachable, a rate limit) and what will not for any name (the
    request rejected) is raised; what is this name's alone is its answer."""
    messages = prompt.messages(
        policy=inputs.policy_text,
        written=question.written,
        kind=question.kind,
        title=inputs.title,
        cited=question.cited,
        offered=offered,
    )
    ids = {entry.entity_id for entry in offered}
    # An answer that is no decision is asked for once more.
    for _ in range(2):
        metadata["calls"] = metadata.get("calls", 0) + 1
        try:
            completion = client.complete(
                alias=alias,
                messages=messages,
                schema_name="name_decision",
                schema=answers.response_schema(),
                timeout=CALL_SECONDS,
            )
        except PermanentFailure as failure:
            if failure.code == FailureCode.MODEL_REFUSED:
                return Said(question.mention_id, error=REFUSED)
            if failure.code == FailureCode.MODEL_OUTPUT_TRUNCATED:
                return Said(question.mention_id, error=TRUNCATED)
            raise
        except RetryLater as failure:
            if failure.code != FailureCode.MODEL_OUTPUT_INVALID:
                raise
            continue
        _count(metadata, completion)
        found = answers.check(completion.data, ids)
        if found is not None:
            return Said(question.mention_id, answer=found, model_id=completion.model_id)
    return Said(question.mention_id, error=INVALID)


def work(context: JobContext) -> list[Said] | None:
    inputs: Inputs | None = context.inputs
    if inputs is None:
        return None
    alias = get_settings().model_names
    context.metadata.update(
        prompt_version=prompt.PROMPT_VERSION, model_alias=alias, policy_id=inputs.policy_id
    )
    said: list[Said] = []
    started = time.monotonic()
    for question in inputs.questions:
        if not question.cited:
            # Nothing to judge it by, and the next run would have nothing either.
            said.append(Said(question.mention_id, error=NO_TEXT))
            continue
        if time.monotonic() - started > ASK_SECONDS:
            context.metadata["out_of_time"] = True
            break
        offered = candidates.look_alikes(inputs.known, question.written)
        said.append(_ask(inputs, question, offered, alias, context.metadata))
    return said


def before_fence(session: Session) -> None:
    # Whoever links a report to an entity holds this, taken before any
    # report. A change of the policy holds it too, so an answer is not
    # stored under a policy replaced meanwhile.
    lock_reference_data(session, wait_seconds=LOCK_WAIT_SECONDS)


def _suggestion(said: Said, inputs: Inputs, job_id: int) -> dict[str, Any]:
    found = said.answer
    return {
        "decision": found.decision.value if found else None,
        "entity_id": found.entity_id if found else None,
        "kind": found.kind.value if found else None,
        "confidence": found.confidence.value if found else None,
        "reason": found.reason if found else None,
        "error": said.error,
        # A proposal until `_apply_answers` has applied it or held it.
        "applied": False,
        "held": None,
        "policy_id": inputs.policy_id,
        "policy_sha256": inputs.policy_sha256,
        "prompt_version": prompt.PROMPT_VERSION,
        "model_id": said.model_id,
        "job_id": job_id,
    }


def store(session: Session, context: JobContext, result: list[Said] | None) -> Outcome | None:
    inputs: Inputs | None = context.inputs
    # Locked by the runner before this is called.
    report = session.get(Report, context.report_id, populate_existing=True)
    extraction_id = context.payload.extraction_id
    # Evidence that is not published is not written to.
    if report.active_extraction_id != extraction_id:
        context.metadata["discarded"] = True
        return None
    mentions = session.scalars(
        select(EntityMention)
        .where(
            EntityMention.extraction_id == extraction_id,
            EntityMention.status == MentionStatus.UNRESOLVED,
        )
        .order_by(EntityMention.id)
        .execution_options(populate_existing=True)
    ).all()
    # First, and whatever the model said: an entity or a list entry made
    # since the job read decides the name.
    settled = settle.settle(session, mentions)
    waiting = {mention.id: mention for mention in settled.waiting}

    def still_waiting() -> int:
        """The names that wait for an operator, those one reopened among them."""
        return sum(mention.status == MentionStatus.UNRESOLVED for mention in mentions)

    context.metadata.update(
        resolved=len(settled.resolved), rejected=len(settled.rejected), waiting=still_waiting()
    )
    if inputs is None or result is None:
        return None
    policy = names_policy.active(session)
    if policy is None or policy.id != inputs.policy_id:
        # The answers were made against a policy that is not the active
        # one any more. The names are asked about again under the new one.
        context.metadata["policy_changed"] = True
        return None
    suggested: dict[str, int] = {}
    unanswered = 0
    for said in result:
        # Decided since, or put back by an operator: left as it is.
        mention = waiting.get(said.mention_id)
        if mention is None:
            continue
        mention.suggestion = _suggestion(said, inputs, context.job_id)
        if said.answer is None:
            unanswered += 1
        else:
            decision = said.answer.decision.value
            suggested[decision] = suggested.get(decision, 0) + 1
    context.metadata.update(
        asked=len(result), suggested=dict(sorted(suggested.items())), unanswered=unanswered
    )
    if get_settings().name_auto_decide:
        _apply_answers(session, context, policy.id)
        context.metadata["waiting"] = still_waiting()
    return None


# Applying an answer


def _stored_answer(stored: dict[str, Any]) -> answers.Answer | None:
    """The answer in a stored suggestion; None for one that is not an answer."""
    try:
        return answers.Answer.model_validate(
            {name: stored.get(name) for name in answers.Answer.model_fields}
        )
    except ValidationError:
        return None


def _facts(
    session: Session, mention: EntityMention, found: answers.Answer, made: int
) -> decide.Facts:
    """What the rules need to know of the name, read now: the storing
    transaction holds the lock on the reference data, so none of it
    changes before the answer is applied."""
    kind = mention.entity_kind
    name = apply.name_of(mention.surface_text)
    entity_kind = None
    taken = listed = False
    if found.decision == answers.Decision.EXISTING and found.entity_id is not None:
        entity = session.get(Entity, found.entity_id, populate_existing=True)
        entity_kind = entity.kind if entity is not None else None
    elif found.decision == answers.Decision.NEW and name is not None:
        taken = apply.held_by_any_kind(session, [name])
        # The list is by the kind the entity would have.
        listed = rejected_names.find(session, found.kind, name) is not None
    return decide.Facts(
        kind=kind,
        name=name,
        entity_kind=entity_kind,
        name_taken=taken,
        name_listed=listed,
        made=made,
        max_new=get_settings().name_max_new_per_report,
    )


def _write(session: Session, mention: EntityMention, found: answers.Answer, job_id: int) -> int:
    """Do to a name what its answer says, as the model's decision. Returns
    how many other waiting names that resolved: a new entity has the name
    as an alias, so the same name waiting in other reports goes with it."""
    actor = audit.NAMES_ACTOR
    detail = {"job_id": job_id}
    if found.decision == answers.Decision.NOT_AN_ENTITY:
        apply.write(session, mention, None, action="reject", actor=actor, detail=detail)
        return 0
    if found.decision == answers.Decision.EXISTING:
        # No alias is added: an alias is a rule for every report, and the
        # model is asked again about the next one.
        entity = session.get(Entity, found.entity_id)
        apply.write(session, mention, entity, action="resolve", actor=actor, detail=detail)
        return 0
    # The entity has the name as the report writes it; the model gives none.
    # Its kind is the model's, which the rules let differ from the report's
    # only as tool and malware do.
    entity = apply.create_entity(
        session,
        kind=found.kind,
        name=apply.name_of(mention.surface_text),
        written=mention.surface_text,
        actor=actor,
        source=EntitySource.MODEL,
    )
    apply.write(session, mention, entity, action="create", actor=actor, detail=detail)
    return settle.carry_over(session, entity, actor)


def _apply_answers(session: Session, context: JobContext, policy_id: int) -> None:
    """Apply the answers the model was sure of, the ones just written and
    the ones an earlier job stored, each by the facts of this moment. An
    answer the rules stop is held with the rule's name; one that only the
    number of new entities stops is left for the next job."""
    session.flush()
    mentions = session.scalars(
        select(EntityMention)
        .where(_open(context.payload.extraction_id), _to_apply(policy_id))
        .order_by(EntityMention.id)
    ).all()
    applied: dict[str, int] = {}
    held: dict[str, int] = {}
    made = left = carried = 0
    for mention in mentions:
        # An entity made for an earlier name of this job has the name too.
        if mention.status != MentionStatus.UNRESOLVED:
            continue
        stored = dict(mention.suggestion)
        found = _stored_answer(stored)
        if found is None:
            verdict = decide.Verdict(apply=False, held=decide.UNREADABLE)
        else:
            verdict = decide.decide(found, _facts(session, mention, found, made))
        if verdict.later:
            left += 1
            continue
        reason = verdict.held
        if verdict.apply:
            try:
                # Alone: one that the database refuses is held and the
                # others are kept.
                with session.begin_nested():
                    also = _write(session, mention, found, context.job_id)
                    mention.suggestion = {**stored, "applied": True}
            except IntegrityError:
                reason = decide.FAILED
            else:
                decision = found.decision.value
                applied[decision] = applied.get(decision, 0) + 1
                made += found.decision == answers.Decision.NEW
                carried += also
                continue
        mention.suggestion = {**stored, "held": reason}
        held[reason] = held.get(reason, 0) + 1
    session.flush()
    context.metadata.update(
        applied=dict(sorted(applied.items())),
        held=dict(sorted(held.items())),
        left=left,
        carried=carried,
    )


HANDLER = Handler(
    payload=NamePayload,
    read=read,
    work=work,
    store=store,
    before_fence=before_fence,
    max_attempts=3,
    deadline_seconds=DEADLINE_SECONDS,
)
