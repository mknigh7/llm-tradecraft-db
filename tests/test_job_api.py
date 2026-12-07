"""The operator's cancel and retry endpoints (design 6.9)."""

from conftest import bearer
from fastapi.testclient import TestClient
from helpers import confirm
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from llm_tradecraft_db.db.enums import ApiKeyRole, JobKind, JobState, ReportState
from llm_tradecraft_db.db.models import AuditLog, Job, Report
from llm_tradecraft_db.jobs import queue
from llm_tradecraft_db.jobs.failures import FailureCode


def add_job(committed: sessionmaker[Session], state: JobState, report: bool = True) -> Job:
    with committed() as session:
        report_id = None
        if report:
            row = Report(filename="a.pdf")
            confirm(row, "one\ntwo")
            row.state = ReportState.FAILED if state == JobState.FAILED else ReportState.ENRICHING
            session.add(row)
            session.flush()
            report_id = row.id
        job = Job(
            kind=JobKind.EXTRACTION if report else JobKind.ATTACK_IMPORT,
            state=state,
            report_id=report_id,
            payload={"pinned": 1},
            error="internal: x" if state == JobState.FAILED else None,
        )
        session.add(job)
        session.commit()
        return job


def audit_actions(committed: sessionmaker[Session]) -> list[tuple[str, int | None]]:
    with committed() as session:
        rows = session.scalars(
            select(AuditLog).where(AuditLog.action.like("job.%")).order_by(AuditLog.id)
        ).all()
        return [(row.action, row.target_id) for row in rows]


def test_cancel_a_job(client: TestClient, make_key, committed: sessionmaker[Session]) -> None:
    _, key = make_key(ApiKeyRole.OPERATOR)
    job = add_job(committed, JobState.QUEUED)

    response = client.post(f"/jobs/{job.id}/cancel", headers=bearer(key))
    assert response.status_code == 200
    body = response.json()
    assert (body["id"], body["state"]) == (job.id, "cancelled")
    assert body["finished_at"] is not None
    assert "payload" not in body and "run_metadata" not in body
    with committed() as session:
        assert session.get(Report, job.report_id).state == "failed"

    again = client.post(f"/jobs/{job.id}/cancel", headers=bearer(key))
    assert (again.status_code, again.json()["state"]) == (200, "cancelled")
    assert audit_actions(committed) == [("job.cancel", job.id)]

    done = add_job(committed, JobState.SUCCEEDED, report=False)
    refused = client.post(f"/jobs/{done.id}/cancel", headers=bearer(key))
    assert (refused.status_code, refused.json()) == (
        409,
        {"error": {"code": "conflict", "message": "The job has already finished."}},
    )
    assert client.post("/jobs/999999/cancel", headers=bearer(key)).status_code == 404


def test_retry_a_job(client: TestClient, make_key, committed: sessionmaker[Session]) -> None:
    row, key = make_key(ApiKeyRole.OPERATOR)
    job = add_job(committed, JobState.FAILED)

    response = client.post(f"/jobs/{job.id}/retry", headers=bearer(key))
    assert response.status_code == 202
    body = response.json()
    assert body["id"] != job.id
    assert (body["kind"], body["state"], body["report_id"]) == (
        "extraction",
        "queued",
        job.report_id,
    )
    assert (body["attempts"], body["error"], body["run_after"] is not None) == (0, None, True)
    with committed() as session:
        new = session.get(Job, body["id"])
        assert (new.payload, new.created_by_key_prefix) == ({"pinned": 1}, row.prefix)
        assert session.get(Job, job.id).state == "failed"
        assert session.get(Report, job.report_id).state == "enriching"
    assert audit_actions(committed) == [("job.retry", body["id"])]

    for job_id in (job.id, body["id"]):
        refused = client.post(f"/jobs/{job_id}/retry", headers=bearer(key))
        assert (refused.status_code, refused.json()["error"]["code"]) == (409, "conflict")
    assert client.post("/jobs/999999/retry", headers=bearer(key)).status_code == 404
    assert audit_actions(committed) == [("job.retry", body["id"])]


def test_cancel_and_retry_need_an_operator(
    client: TestClient, make_key, committed: sessionmaker[Session]
) -> None:
    _, submitter = make_key(ApiKeyRole.SUBMITTER)
    job = add_job(committed, JobState.QUEUED, report=False)
    for action in ("cancel", "retry"):
        assert client.post(f"/jobs/{job.id}/{action}").status_code == 401
        assert client.post(f"/jobs/{job.id}/{action}", headers=bearer(submitter)).status_code == 403
        assert client.post(f"/jobs/0/{action}", headers=bearer(submitter)).status_code == 403
    with committed() as session:
        assert session.get(Job, job.id).state == "queued"


def test_job_status_shows_a_delayed_retry(
    client: TestClient, make_key, committed: sessionmaker[Session]
) -> None:
    _, key = make_key(ApiKeyRole.SUBMITTER)
    with committed() as session:
        job = queue.enqueue(session, kind=JobKind.ATTACK_IMPORT)
        claim = queue.claim(session, worker="w", kinds=[JobKind.ATTACK_IMPORT])
        session.commit()
        running = client.get(f"/jobs/{job.id}", headers=bearer(key)).json()
        assert (running["state"], running["heartbeat_at"] is not None) == ("running", True)
        queue.retry_or_fail(
            session, queue.fence(session, claim), FailureCode.NETWORK, max_attempts=3, delay=600
        )
        session.commit()
    waiting = client.get(f"/jobs/{job.id}", headers=bearer(key)).json()
    assert (waiting["state"], waiting["attempts"], waiting["heartbeat_at"]) == ("queued", 1, None)
    assert waiting["error"] == "network: A network request failed."
    assert waiting["run_after"] > waiting["started_at"]
