from datetime import UTC, datetime

from helpers import confirm, rejected
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.enums import FigureRelevance, JobKind, RelevanceSource, ReportState
from llm_tradecraft_db.db.models import Figure, Job, Report
from llm_tradecraft_db.storage.blobs import PostgresBlobStore


def test_report_defaults(session: Session) -> None:
    report = Report(source_url="https://example.com/report")
    session.add(report)
    session.flush()
    session.refresh(report)
    assert report.id is not None
    assert report.state == ReportState.INGESTING
    assert report.ingested_at is not None


def test_report_needs_a_source(session: Session) -> None:
    with rejected(session, "ck_report_has_source"):
        session.add(Report())


def test_report_rejects_unknown_state(session: Session) -> None:
    report = Report(filename="a.pdf", state="published")
    confirm(report, "text")
    with rejected(session, '"ck_report_state"'):
        session.add(report)


def test_report_cannot_be_processed_before_confirmation(session: Session) -> None:
    report = Report(filename="a.pdf", state=ReportState.AWAITING_REVIEW, draft_markdown="draft")
    session.add(report)
    session.flush()

    with rejected(session, "ck_report_confirmed_before_processing"):
        report.state = ReportState.CAPTURING_FIGURES

    confirm(report, "line one\nline two")
    report.state = ReportState.CAPTURING_FIGURES
    session.flush()


def test_confirmation_fields_are_set_together(session: Session) -> None:
    with rejected(session, "ck_report_confirmation_complete"):
        session.add(Report(filename="a.pdf", confirmed_markdown="text"))


def test_confirmed_text_is_frozen(session: Session) -> None:
    report = Report(filename="a.pdf", state=ReportState.AWAITING_REVIEW)
    confirm(report, "line one\nline two")
    session.add(report)
    session.flush()

    # Other fields stay editable.
    report.title = "A title"
    report.state = ReportState.READY
    session.flush()

    with rejected(session, "frozen"):
        report.confirmed_markdown = "tampered"
    with rejected(session, "frozen"):
        report.line_count = 99
    with rejected(session, "frozen"):
        report.confirmed_at = datetime.now(UTC)


def test_content_hash_is_frozen_once_set(session: Session) -> None:
    store = PostgresBlobStore(session)
    report = Report(source_url="https://example.com/report")
    session.add(report)
    session.flush()

    report.content_hash = store.put(b"original", "text/html")
    session.flush()

    with rejected(session, "immutable"):
        report.content_hash = store.put(b"replacement", "text/html")


def test_job_defaults(session: Session) -> None:
    job = Job(kind=JobKind.INGEST)
    session.add(job)
    session.flush()
    session.refresh(job)
    assert (job.state, job.attempts, job.run_metadata) == ("queued", 0, {})


def test_figure_ordinal_is_unique_per_report(session: Session) -> None:
    blob_hash = PostgresBlobStore(session).put(b"image", "image/png")
    report = Report(filename="a.pdf")
    report.figures.append(Figure(ordinal=1, original_hash=blob_hash))
    session.add(report)
    session.flush()

    with rejected(session, "uq_figure_report_id_ordinal"):
        session.add(Figure(report_id=report.id, ordinal=1, original_hash=blob_hash))


def test_figure_relevance_decision_records_its_source(session: Session) -> None:
    blob_hash = PostgresBlobStore(session).put(b"image", "image/png")
    report = Report(filename="a.pdf")
    figure = Figure(ordinal=1, original_hash=blob_hash)
    report.figures.append(figure)
    session.add(report)
    session.flush()

    with rejected(session, "ck_figure_relevance_has_source"):
        figure.relevance = FigureRelevance.RELEVANT

    figure.relevance = FigureRelevance.RELEVANT
    figure.relevance_source = RelevanceSource.OPERATOR
    session.flush()


def test_deleting_a_report_removes_its_figures_and_jobs(session: Session) -> None:
    blob_hash = PostgresBlobStore(session).put(b"image", "image/png")
    report = Report(filename="a.pdf")
    job = Job(kind=JobKind.FIGURE_ENRICHMENT)
    report.jobs.append(job)
    report.figures.append(Figure(ordinal=1, original_hash=blob_hash, enrichment_job=job))
    unrelated = Job(kind=JobKind.ATTACK_IMPORT)
    session.add_all([report, unrelated])
    session.flush()

    session.delete(report)
    session.flush()

    assert session.scalar(select(func.count()).select_from(Figure)) == 0
    assert session.scalars(select(Job.id)).all() == [unrelated.id]
