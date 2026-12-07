"""The operator's review of converted text and of figures, confirmation, and
deletion (design 6.10)."""

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from llm_tradecraft_db import audit
from llm_tradecraft_db.db.enums import FigureRelevance, JobKind, RelevanceSource, ReportState
from llm_tradecraft_db.db.models import Figure, Job, Report
from llm_tradecraft_db.ingest import text as text_rules
from llm_tradecraft_db.jobs import queue
from llm_tradecraft_db.storage.blobs import PostgresBlobStore


class ReviewConflict(Exception):
    """The report's state does not allow the action; the message is for the caller."""


def lock_report(session: Session, report_id: int) -> Report | None:
    return session.scalar(
        select(Report)
        .where(Report.id == report_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


def _require_reviewable(report: Report, revision: int) -> None:
    if report.state != ReportState.AWAITING_REVIEW:
        raise ReviewConflict("The report is not awaiting review.")
    if report.draft_revision != revision:
        raise ReviewConflict(
            "The draft has changed since that revision. Fetch it again before saving."
        )


def save_draft(
    session: Session, report_id: int, *, revision: int, markdown: str, actor: str
) -> Report | None:
    """Replace the draft. Raises ReviewConflict, or TextError for text that
    breaks the rules; the text is stored exactly as given otherwise."""
    report = lock_report(session, report_id)
    if report is None:
        return None
    _require_reviewable(report, revision)
    markdown = text_rules.unify_newlines(markdown)
    text_rules.check(markdown)
    report.draft_markdown = markdown
    report.draft_revision = revision + 1
    audit.record(
        session,
        actor=actor,
        action="report.draft.save",
        target_type="report",
        target_id=report.id,
        detail={"revision": report.draft_revision},
    )
    return report


def confirm(
    session: Session, report_id: int, *, revision: int, actor: str
) -> tuple[Report, Job] | None:
    """Freeze the draft as the confirmed text and queue figure capture."""
    report = lock_report(session, report_id)
    if report is None:
        return None
    _require_reviewable(report, revision)
    markdown = report.draft_markdown or ""
    text_rules.check(markdown)
    report.confirmed_markdown = markdown
    report.line_count = len(text_rules.lines(markdown))
    report.confirmed_at = func.now()
    report.state = ReportState.CAPTURING_FIGURES
    session.flush()
    try:
        job = queue.enqueue(
            session, kind=JobKind.FIGURE_CAPTURE, report_id=report.id, created_by=actor
        )
    except queue.ActiveJobExists:
        raise ReviewConflict("The report already has a job in progress.") from None
    audit.record(
        session,
        actor=actor,
        action="report.confirm",
        target_type="report",
        target_id=report.id,
        detail={"revision": revision, "line_count": report.line_count, "job_id": job.id},
    )
    return report, job


def _require_selecting(report: Report) -> None:
    if report.state != ReportState.AWAITING_FIGURE_SELECTION:
        raise ReviewConflict("The report is not awaiting figure selection.")


def set_relevance(
    session: Session, report_id: int, ordinal: int, *, relevance: FigureRelevance, actor: str
) -> Figure | None:
    """Record the operator's decision on one figure. None if there is no such figure."""
    report = lock_report(session, report_id)
    if report is None:
        return None
    figure = session.scalar(
        select(Figure).where(Figure.report_id == report_id, Figure.ordinal == ordinal)
    )
    if figure is None:
        return None
    _require_selecting(report)
    figure.relevance = relevance
    figure.relevance_source = RelevanceSource.OPERATOR
    audit.record(
        session,
        actor=actor,
        action="figure.relevance",
        target_type="figure",
        target_id=figure.id,
        detail={"report_id": report_id, "ordinal": ordinal, "relevance": relevance.value},
    )
    return figure


def first_model_stage(relevant: list[int]) -> queue.NextJob:
    """The job that follows figure selection: the relevant figures are
    described first, and a report with none goes straight to extraction."""
    if relevant:
        return queue.NextJob(JobKind.FIGURE_ENRICHMENT, {"figure_ids": relevant})
    return queue.NextJob(JobKind.EXTRACTION)


def confirm_figures(session: Session, report_id: int, *, actor: str) -> tuple[Report, Job] | None:
    """End figure selection and queue the first model stage."""
    report = lock_report(session, report_id)
    if report is None:
        return None
    _require_selecting(report)
    decisions = session.execute(
        select(Figure.id, Figure.relevance).where(Figure.report_id == report_id).order_by(Figure.id)
    ).all()
    undecided = sum(1 for _, relevance in decisions if relevance == FigureRelevance.UNDECIDED)
    if undecided:
        raise ReviewConflict(f"{undecided} of the report's figures are still undecided.")
    relevant = [
        figure_id for figure_id, relevance in decisions if relevance == FigureRelevance.RELEVANT
    ]
    report.state = ReportState.ENRICHING
    session.flush()
    stage = first_model_stage(relevant)
    try:
        job = queue.enqueue(
            session,
            kind=stage.kind,
            payload=stage.payload,
            report_id=report.id,
            created_by=actor,
        )
    except queue.ActiveJobExists:
        raise ReviewConflict("The report already has a job in progress.") from None
    audit.record(
        session,
        actor=actor,
        action="report.figures.confirm",
        target_type="report",
        target_id=report.id,
        detail={"figures": len(decisions), "relevant": len(relevant), "job_id": job.id},
    )
    return report, job


def delete(session: Session, report_id: int, *, actor: str) -> bool:
    """Delete a report and everything it owns. False if there is no such report.

    The report is locked before its jobs (the lock order of design 6.9). A
    running job loses its row, so its child can store nothing.
    """
    report = lock_report(session, report_id)
    if report is None:
        return False
    session.scalars(select(Job.id).where(Job.report_id == report_id).with_for_update()).all()
    hashes = {report.content_hash, report.snapshot_hash}
    for original, png in session.execute(
        select(Figure.original_hash, Figure.image_hash).where(Figure.report_id == report_id)
    ):
        hashes.update((original, png))
    session.delete(report)
    session.flush()
    blobs = PostgresBlobStore(session)
    for blob_hash in sorted(filter(None, hashes)):
        # Kept if another report or figure still refers to the same bytes.
        blobs.delete(blob_hash)
    audit.record(
        session, actor=actor, action="report.delete", target_type="report", target_id=report_id
    )
    return True
