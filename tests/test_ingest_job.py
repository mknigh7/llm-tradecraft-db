"""The ingest job (design 6.10): the handler in the test process, and once
through a real worker with its child process."""

import logging
from datetime import date

import pytest
from pdfs import REPORT, make_pdf
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker
from test_ingest_convert import ARTICLE

from llm_tradecraft_db.config import Settings
from llm_tradecraft_db.db.enums import JobKind, ReportState
from llm_tradecraft_db.db.models import Blob, Job, Report
from llm_tradecraft_db.ingest import job as ingest_job
from llm_tradecraft_db.ingest.fetch import Fetched
from llm_tradecraft_db.jobs import queue, worker
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure, RetryLater, error_text
from llm_tradecraft_db.jobs.registry import HANDLERS
from llm_tradecraft_db.jobs.worker import Worker, run_claim
from llm_tradecraft_db.storage.blobs import PostgresBlobStore

MARKER = "marker-that-must-not-be-logged"
URL = f"https://vendor.example/blog/post?token={MARKER}"


def add_report(committed: sessionmaker[Session], data: bytes | None = None, **columns) -> int:
    with committed() as session:
        if data is not None:
            columns["content_hash"] = PostgresBlobStore(session).put(data, "application/x")
            columns.setdefault("filename", "report.html")
        else:
            columns.setdefault("source_url", URL)
        report = Report(**columns)
        session.add(report)
        session.flush()
        queue.enqueue(session, kind=JobKind.INGEST, report_id=report.id)
        session.commit()
        return report.id


def run(committed: sessionmaker[Session]) -> None:
    with committed() as session:
        claim = queue.claim(session, worker="test", kinds=[JobKind.INGEST])
        session.commit()
    run_claim(committed, claim, HANDLERS, Settings())


def load(committed: sessionmaker[Session], report_id: int) -> tuple[Report, Job]:
    with committed() as session:
        report = session.get(Report, report_id)
        # Deferred columns, read while the session is open.
        _ = report.converted_markdown, report.draft_markdown
        job = session.scalars(select(Job).where(Job.report_id == report_id)).one()
        return report, job


@pytest.fixture
def served(monkeypatch: pytest.MonkeyPatch):
    """Replace the fetch with one that serves the given page."""

    def serve(body: bytes = ARTICLE.encode(), content_type: str = "text/html", fail=None):
        calls: list[str] = []

        def fetch(url: str, *, max_bytes: int) -> Fetched:
            calls.append(url)
            if fail is not None:
                raise fail
            return Fetched(
                body=body,
                url="https://vendor.example/final",
                content_type=content_type,
                redirects=1,
            )

        monkeypatch.setattr(ingest_job, "fetch", fetch)
        return calls

    return serve


def test_a_url_report_is_fetched_converted_and_handed_to_review(
    committed: sessionmaker[Session], served
) -> None:
    calls = served()
    report_id = add_report(committed)
    run(committed)
    report, job = load(committed, report_id)
    assert calls == [URL]
    assert (job.state, job.error) == ("succeeded", None)
    assert report.state == ReportState.AWAITING_REVIEW
    assert report.final_url == "https://vendor.example/final"
    assert report.normalized_url == "https://vendor.example/final"
    assert report.mime_type == "text/html"
    assert report.converted_markdown == report.draft_markdown
    assert report.draft_revision == 1
    assert "# Operation Example" in report.draft_markdown
    assert (report.publisher, report.published_on) == ("Vendor Labs", date(2024, 8, 26))
    assert report.title.startswith("Operation Example")
    with committed() as session:
        blob = session.get(Blob, report.content_hash)
        assert (blob.size, PostgresBlobStore(session).get(blob.hash)) == (
            len(ARTICLE.encode()),
            ARTICLE.encode(),
        )
    assert job.run_metadata == {
        "redirects": 1,
        "bytes": len(ARTICLE.encode()),
        "type": "text/html",
        "converter": job.run_metadata["converter"],
        "markdown_characters": len(report.draft_markdown),
        "images_in_document": 4,
        "images_kept": 2,
    }
    assert MARKER not in str(job.run_metadata)


def test_an_upload_is_converted_without_a_fetch(committed: sessionmaker[Session], served) -> None:
    calls = served()
    report_id = add_report(
        committed, b"# Notes\r\n\r\ncmd /c whoami\r\n", filename="notes.md", title="Given title"
    )
    run(committed)
    report, job = load(committed, report_id)
    assert calls == []
    assert (job.state, report.state) == ("succeeded", "awaiting_review")
    assert report.draft_markdown == "# Notes\n\ncmd /c whoami\n"
    assert (report.mime_type, report.final_url, report.title) == (
        "text/markdown",
        None,
        "Given title",
    )
    assert job.run_metadata["converter"] == "none"


def test_metadata_given_by_the_submitter_is_kept(committed: sessionmaker[Session], served) -> None:
    served()
    report_id = add_report(committed, title="Mine", published_on=date(2020, 1, 2))
    run(committed)
    report, _ = load(committed, report_id)
    assert (report.title, report.publisher, report.published_on) == (
        "Mine",
        "Vendor Labs",
        date(2020, 1, 2),
    )


@pytest.mark.parametrize(
    ("body", "content_type", "code"),
    [
        (b"%PDF-1.7 cut short", "application/pdf", FailureCode.CONVERSION_FAILED),
        (b"PK\x03\x04\x00\x00\x00", "application/zip", FailureCode.UNSUPPORTED_TYPE),
        (
            b"<html><body><div id=app></div><script>x()</script></body></html>",
            "text/html",
            FailureCode.CONVERSION_EMPTY,
        ),
    ],
)
def test_documents_that_cannot_be_used_fail_the_report(
    committed: sessionmaker[Session], served, body, content_type, code
) -> None:
    served(body, content_type)
    report_id = add_report(committed)
    run(committed)
    report, job = load(committed, report_id)
    assert (job.state, job.error) == ("failed", error_text(code))
    assert report.state == ReportState.FAILED
    # Nothing of a failed attempt is stored.
    assert (report.content_hash, report.draft_markdown, report.draft_revision) == (None, None, 0)
    with committed() as session:
        assert session.scalars(select(Blob)).all() == []


def test_fetch_failures_keep_their_code_and_retry_when_transient(
    committed: sessionmaker[Session], served
) -> None:
    served(fail=PermanentFailure(FailureCode.FETCH_BLOCKED))
    first = add_report(committed)
    run(committed)
    report, job = load(committed, first)
    assert (job.state, job.error, report.state) == (
        "failed",
        error_text(FailureCode.FETCH_BLOCKED),
        "failed",
    )

    served(fail=RetryLater(FailureCode.FETCH_STATUS, 60))
    second = add_report(committed)
    run(committed)
    report, job = load(committed, second)
    assert (job.state, job.error, report.state) == (
        "queued",
        error_text(FailureCode.FETCH_STATUS),
        "ingesting",
    )
    assert job.run_after > job.started_at


def test_a_report_deleted_while_its_job_was_queued_ends_quietly(
    committed: sessionmaker[Session], served
) -> None:
    served()
    report_id = add_report(committed)
    with committed() as session:
        claim = queue.claim(session, worker="test", kinds=[JobKind.INGEST])
        session.delete(session.get(Report, report_id))
        session.commit()
    run_claim(committed, claim, HANDLERS, Settings())
    with committed() as session:
        assert session.scalars(select(Job)).all() == []
        assert session.scalars(select(Blob)).all() == []


def test_nothing_from_the_address_or_the_document_is_logged(
    committed: sessionmaker[Session], served, caplog: pytest.LogCaptureFixture
) -> None:
    page = ARTICLE.replace("Operation Example", f"Operation {MARKER}").encode()
    broken = b"<html><body><p>" + MARKER.encode() + b"<table><tr><td></p></b></table>\xff\xfe"
    with caplog.at_level(logging.DEBUG):
        served(page)
        add_report(committed)
        run(committed)
        served(fail=PermanentFailure(FailureCode.FETCH_FAILED))
        add_report(committed)
        run(committed)
        add_report(committed, broken)
        run(committed)
        add_report(committed, b"\x00\x01" + MARKER.encode(), filename=f"{MARKER}.bin")
        run(committed)
    # What a worker prints: its own records and the scrubbed database ones.
    printed = [record.getMessage() for record in caplog.records if worker._printed(record)]
    assert printed and not any(MARKER in message for message in printed)
    with committed() as session:
        for job in session.scalars(select(Job)):
            assert MARKER not in str(job.error) and MARKER not in str(job.run_metadata)


def test_a_real_worker_converts_a_pdf_in_a_child_process(
    database_url: str, committed: sessionmaker[Session], capfd: pytest.CaptureFixture[str]
) -> None:
    document = make_pdf([[("bold", 24, f"Report {MARKER}"), ("body", 11, "The actor logged on.")]])
    report_id = add_report(committed, document, filename="report.pdf")
    made = Worker(database_url, Settings(worker_tick_seconds=0.05))
    try:
        assert made.run_once() is True
    finally:
        made.close()
    report, job = load(committed, report_id)
    assert (job.state, job.error, report.state) == ("succeeded", None, "awaiting_review")
    assert report.mime_type == "application/pdf"
    assert report.draft_markdown == f"# Report {MARKER}\n\nThe actor logged on.\n"
    assert report.title == f"Report {MARKER}"
    assert job.run_metadata["converter"].startswith("reportpdf ")
    assert job.run_metadata["pages"] == 1
    assert MARKER not in str(job.run_metadata)
    assert MARKER not in "".join(capfd.readouterr())


def test_a_fetched_pdf_is_stored_and_converted(committed: sessionmaker[Session], served) -> None:
    served(REPORT, "application/octet-stream")
    report_id = add_report(committed)
    run(committed)
    report, job = load(committed, report_id)
    assert (job.state, report.state) == ("succeeded", "awaiting_review")
    assert report.mime_type == "application/pdf"
    assert "```\nschtasks /create" in report.draft_markdown
    with committed() as session:
        assert PostgresBlobStore(session).get(report.content_hash) == REPORT


def test_a_real_worker_ingests_an_upload_in_a_child_process(
    database_url: str, committed: sessionmaker[Session], capfd: pytest.CaptureFixture[str]
) -> None:
    page = ARTICLE.replace("Operation Example", f"Operation {MARKER}").encode()
    report_id = add_report(committed, page)
    made = Worker(database_url, Settings(worker_tick_seconds=0.05))
    try:
        assert made.run_once() is True
    finally:
        made.close()
    report, job = load(committed, report_id)
    assert (job.state, job.error, report.state) == ("succeeded", None, "awaiting_review")
    assert MARKER in report.draft_markdown
    # The child ran under the handler's memory limit and printed nothing of the document.
    assert ingest_job.HANDLER.memory_bytes == 4 * 1024**3
    assert MARKER not in "".join(capfd.readouterr())
