"""The entity resolution job: a mention whose name is exactly an alias of
an entity of its kind is resolved to it, and the report linked. One whose
name is on the list of names that are never an entity is rejected. Every
other mention is left waiting, with look-alikes noted (design 6.4).

No model and nothing slow: all of it happens in the storing transaction.
"""

from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from llm_tradecraft_db.attack.loader import lock_reference_data
from llm_tradecraft_db.db.enums import JobKind, MentionStatus, ReportState
from llm_tradecraft_db.db.models import EntityMention, Extraction, Report
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure
from llm_tradecraft_db.jobs.handlers import Handler, JobContext
from llm_tradecraft_db.jobs.queue import NextJob, Outcome
from llm_tradecraft_db.names import settle

# A longer wait is a failure the job is tried again after.
LOCK_WAIT_SECONDS = 30.0


class ResolutionPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    extraction_id: int


def work(context: JobContext) -> None:
    return None


def before_fence(session: Session) -> None:
    # Whoever links a report to an entity holds this, taken before any
    # report, so that an entity is not deleted under the link.
    lock_reference_data(session, wait_seconds=LOCK_WAIT_SECONDS)


def store(session: Session, context: JobContext, result: None) -> Outcome:
    # Locked by the runner before this is called.
    report = session.get(Report, context.report_id, populate_existing=True)
    extraction = session.get(Extraction, context.payload.extraction_id)
    if (
        report.state not in (ReportState.ENRICHING, ReportState.READY)
        or extraction is None
        or extraction.report_id != report.id
    ):
        raise PermanentFailure(FailureCode.INTERNAL)
    mentions = session.scalars(
        select(EntityMention)
        .where(
            EntityMention.extraction_id == extraction.id,
            EntityMention.status == MentionStatus.UNRESOLVED,
        )
        .order_by(EntityMention.id)
    ).all()
    settled = settle.settle(session, mentions)
    with_candidates = settle.note_look_alikes(session, settled.waiting)
    context.metadata.update(
        mentions=len(mentions),
        resolved=len(settled.resolved),
        rejected=len(settled.rejected),
        with_candidates=with_candidates,
    )
    return Outcome(next_job=NextJob(JobKind.INDEXING, {"extraction_id": extraction.id}))


HANDLER = Handler(payload=ResolutionPayload, work=work, store=store, before_fence=before_fence)
