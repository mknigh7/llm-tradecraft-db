"""Work an operator starts again on what is already published: a new
extraction, a new technique mapping, a new attribution of behaviors to
names, a figure described again, and the embedding backfill (design 6.2,
6.8, 6.11, 7.1a)."""

from fastapi import APIRouter
from sqlalchemy import select
from sqlalchemy.orm import Session

from llm_tradecraft_db import audit
from llm_tradecraft_db.api import errors
from llm_tradecraft_db.api.deps import AuthenticatedRoute, Operator, RowId, SessionDep
from llm_tradecraft_db.api.routes.figures import Ordinal
from llm_tradecraft_db.api.routes.jobs import JobOut
from llm_tradecraft_db.db.enums import FigureRelevance, JobKind, ReportState
from llm_tradecraft_db.db.models import AttackVersion, Figure, Report
from llm_tradecraft_db.enrich import backfill_job
from llm_tradecraft_db.ingest import review
from llm_tradecraft_db.jobs import queue

router = APIRouter(
    route_class=AuthenticatedRoute,
    responses=errors.responses(401, 403, 422, 429),
)

LOCK_WAIT_SECONDS = 5.0


def _ready(session: Session, report_id: int) -> Report:
    """The report, locked, if it is published and can take a new job."""
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    report = review.lock_report(session, report_id)
    if report is None:
        raise errors.not_found("Report")
    if report.state != ReportState.READY or report.active_extraction_id is None:
        raise errors.conflict(
            "The report is not ready. A report that failed is continued by retrying its job."
        )
    return report


def _queue(
    session: Session, report: Report, kind: JobKind, payload: dict, actor: str, action: str
) -> JobOut:
    try:
        job = queue.enqueue(
            session, kind=kind, payload=payload, report_id=report.id, created_by=actor
        )
    except queue.ActiveJobExists:
        raise errors.conflict("The report already has a queued or running job.") from None
    audit.record(
        session,
        actor=actor,
        action=action,
        target_type="report",
        target_id=report.id,
        detail={"job_id": job.id, **payload},
    )
    session.commit()
    session.refresh(job)
    return JobOut.model_validate(job)


@router.post(
    "/reports/{report_id}/analyses",
    operation_id="analyze_report",
    tags=["reports"],
    status_code=202,
    responses=errors.responses(404, 409, 503),
)
def analyze_report(report_id: RowId, session: SessionDep, principal: Operator) -> JobOut:
    """Extract a `ready` report again, with the model and prompt now configured.

    Returns the extraction job. The stages after it follow as for a new
    report, so follow the report, not the job. The report stays `ready` and
    serves its present evidence until the new extraction is published in
    its place; if a stage fails, nothing changes. What an operator set on
    the old behaviors (verified, procedures, campaign links) stays with
    them and is not carried over.
    """
    report = _ready(session, report_id)
    if session.scalar(select(AttackVersion.id).where(AttackVersion.is_current)) is None:
        raise errors.conflict("No ATT&CK release is current.")
    return _queue(session, report, JobKind.EXTRACTION, {}, principal.prefix, "report.analyze")


@router.post(
    "/reports/{report_id}/mappings",
    operation_id="map_report",
    tags=["reports"],
    status_code=202,
    responses=errors.responses(404, 409, 503),
)
def map_report(report_id: RowId, session: SessionDep, principal: Operator) -> JobOut:
    """Map a `ready` report's behaviors to techniques again, against the
    current ATT&CK release.

    Returns the mapping job. When it succeeds, the new mappings replace
    every active mapping of the published evidence in one step; the old
    ones are kept, inactive. Review flags on the old mappings are not
    carried over.
    """
    report = _ready(session, report_id)
    version = session.scalar(select(AttackVersion.version).where(AttackVersion.is_current))
    if version is None:
        raise errors.conflict("No ATT&CK release is current.")
    payload = {"extraction_id": report.active_extraction_id, "attack_version": version}
    return _queue(
        session, report, JobKind.TECHNIQUE_MAPPING, payload, principal.prefix, "report.map"
    )


@router.post(
    "/reports/{report_id}/attributions",
    operation_id="attribute_report",
    tags=["reports"],
    status_code=202,
    responses=errors.responses(404, 409, 503),
)
def attribute_report(report_id: RowId, session: SessionDep, principal: Operator) -> JobOut:
    """Have a model say again, or for the first time, which actor and
    which tools each behavior of a `ready` report belongs to.

    Returns the attribution job. The behaviors stay as they are, with what
    an operator set on them. When the job succeeds, its links replace
    those of the run before in one step. For evidence published before
    behaviors were attributed, this is what makes the `actors` and `tools`
    search filters go by behaviors and not by the names a report mentions.
    """
    report = _ready(session, report_id)
    payload = {"extraction_id": report.active_extraction_id}
    return _queue(
        session, report, JobKind.ATTRIBUTION, payload, principal.prefix, "report.attribute"
    )


@router.post(
    "/reports/{report_id}/targetings",
    operation_id="target_report",
    tags=["reports"],
    status_code=202,
    responses=errors.responses(404, 409, 503),
)
def target_report(report_id: RowId, session: SessionDep, principal: Operator) -> JobOut:
    """Have a model read a `ready` report again, or for the first time,
    for who it says was attacked: sectors, countries and regions.

    Returns the targeting job. The behaviors stay as they are. When the
    job succeeds, its targets replace those of the run before in one step.
    For evidence published before reports were read for targets, this is
    what gives the report any.
    """
    report = _ready(session, report_id)
    payload = {"extraction_id": report.active_extraction_id}
    return _queue(session, report, JobKind.TARGETING, payload, principal.prefix, "report.target")


@router.post(
    "/reports/{report_id}/figures/{ordinal}/descriptions",
    operation_id="redescribe_report_figure",
    tags=["reports"],
    status_code=202,
    responses=errors.responses(404, 409, 503),
)
def redescribe_report_figure(
    report_id: RowId, ordinal: Ordinal, session: SessionDep, principal: Operator
) -> JobOut:
    """Have the figure model describe a figure of a `ready` report again,
    with the model and prompt now configured.

    Returns the job. When it succeeds, the new description and the text
    read from the picture replace the old, and search finds the figure by
    them; if it fails, nothing changes. The evidence is not extracted
    again: what was drawn from the old description stays until the report
    is analyzed again. Only a figure kept as relevant has a description.
    """
    report = _ready(session, report_id)
    figure = session.scalar(
        select(Figure).where(Figure.report_id == report.id, Figure.ordinal == ordinal)
    )
    if figure is None:
        raise errors.not_found("Figure")
    if figure.relevance != FigureRelevance.RELEVANT or figure.image_hash is None:
        raise errors.conflict("Only a relevant figure with a picture is described.")
    payload = {"figure_ids": [figure.id], "redescribe": True}
    return _queue(
        session, report, JobKind.FIGURE_ENRICHMENT, payload, principal.prefix, "figure.redescribe"
    )


@router.post(
    "/embeddings/backfills",
    operation_id="backfill_embeddings",
    tags=["search"],
    status_code=202,
    responses=errors.responses(409, 503),
)
def backfill_embeddings(session: SessionDep, principal: Operator) -> JobOut:
    """Embed what published reports lack under the embedding model now
    configured. Returns the first job.

    For reports published before they were indexed, and after the
    embedding model is changed. Vectors of other models are kept. A job
    covers a fixed number of reports and queues the next, so list the jobs
    of kind `embedding_backfill` to follow it. A report that is busy is
    passed over; ask again to cover it.
    """
    job = backfill_job.queue_backfill(
        session, created_by=principal.prefix, wait_seconds=LOCK_WAIT_SECONDS
    )
    if job is None:
        raise errors.conflict("A backfill is already queued or running.")
    audit.record(
        session,
        actor=principal.prefix,
        action="embedding.backfill.queue",
        target_type="job",
        target_id=job.id,
    )
    session.commit()
    session.refresh(job)
    return JobOut.model_validate(job)
