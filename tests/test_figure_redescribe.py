"""A figure of a published report described again (design 6.2)."""

import pytest
from conftest import bearer
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, sessionmaker
from test_enrich import add_report, jobs, run, state

from llm_tradecraft_db.db.enums import ApiKeyRole, FigureRelevance, JobKind, ReportState
from llm_tradecraft_db.db.models import AuditLog, Extraction, Figure, Job, Report
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure


@pytest.fixture
def keys(make_key) -> dict[str, dict[str, str]]:
    return {role.value: bearer(make_key(role)[1]) for role in ApiKeyRole}


def ready(committed: sessionmaker[Session]) -> tuple[int, list[int]]:
    """A published report with two figures, the second dropped, and no job."""
    report_id, figure_ids = add_report(committed, JobKind.EXTRACTION, pictures=2)
    with committed() as session:
        session.execute(delete(Job).where(Job.report_id == report_id))
        report = session.get(Report, report_id)
        extraction = Extraction(
            document={}, prompt_version="p", schema_version="s", model_alias="e", model_id="m"
        )
        report.extractions.append(extraction)
        session.flush()
        report.active_extraction_id = extraction.id
        report.state = ReportState.READY
        for figure in report.figures:
            figure.description, figure.ocr_text = "The old one.", "old"
        report.figures[1].relevance = FigureRelevance.IRRELEVANT
        session.commit()
    return report_id, figure_ids


def described(committed: sessionmaker[Session], figure_id: int) -> tuple:
    with committed() as session:
        figure = session.get(Figure, figure_id)
        return figure.description, figure.ocr_text


def test_a_figure_of_a_ready_report_is_described_again(
    client: TestClient, keys, committed: sessionmaker[Session], model
) -> None:
    report_id, (first, second) = ready(committed)
    waiting, _ = add_report(committed, JobKind.EXTRACTION, pictures=1)
    operator = keys["operator"]

    def ask(report: int, ordinal: int, headers=operator):
        return client.post(f"/reports/{report}/figures/{ordinal}/descriptions", headers=headers)

    assert ask(report_id, 1, keys["submitter"]).status_code == 403
    assert ask(999999, 1).status_code == 404
    assert ask(report_id, 9).status_code == 404
    # A report still on its way, and a figure without a description, are refused.
    assert ask(waiting, 1).status_code == 409
    assert ask(report_id, 2).status_code == 409

    queued = ask(report_id, 1)
    assert queued.status_code == 202, queued.text
    assert queued.json()["kind"] == "figure_enrichment"
    # One job at a time.
    assert ask(report_id, 1).status_code == 409
    with committed() as session:
        job = session.get(Job, queued.json()["id"])
        assert job.payload == {"figure_ids": [first], "redescribe": True}
        audited = session.scalars(
            select(AuditLog).where(AuditLog.action == "figure.redescribe")
        ).one()
        assert (audited.target_id, audited.detail["figure_ids"]) == (report_id, [first])
        # The other report's job is older in the queue; leave it be.
        session.execute(delete(Job).where(Job.report_id == waiting))
        session.commit()

    model.answers.append({"description": "A new one.", "text": "fsquirt.exe"})
    # Nothing follows: the evidence is not extracted again.
    assert [run(committed), run(committed)] == [JobKind.FIGURE_ENRICHMENT, None]
    (done,) = jobs(committed, report_id)
    assert done.state == "succeeded"
    assert state(committed, report_id) == "ready"
    assert described(committed, first) == ("A new one.", "fsquirt.exe")
    assert described(committed, second) == ("The old one.", "old")
    with committed() as session:
        assert session.get(Figure, first).enrichment_job_id == done.id
        # Search reads the new words.
        found = session.scalar(
            select(Figure.id).where(
                Figure.search_vector.op("@@")(func.plainto_tsquery("english", "fsquirt.exe"))
            )
        )
        assert found == first

    # A refusal fails the job and changes nothing; the report stays ready.
    assert ask(report_id, 1).status_code == 202
    model.answers.append(PermanentFailure(FailureCode.MODEL_REFUSED))
    run(committed)
    failed = jobs(committed, report_id)[-1]
    assert failed.state == "failed"
    assert failed.error.startswith("model_refused:")
    assert state(committed, report_id) == "ready"
    assert described(committed, first) == ("A new one.", "fsquirt.exe")
