"""ATT&CK import as a job, and the endpoint that queues it (design 6.9)."""

import http.client
import threading
import time
import urllib.error

import pytest
from attack_bundle import sample_bundle
from conftest import bearer
from fastapi.testclient import TestClient
from sqlalchemy import Engine, select, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, sessionmaker

from llm_tradecraft_db.attack import job as attack_job
from llm_tradecraft_db.attack.loader import lock_reference_data
from llm_tradecraft_db.config import Settings
from llm_tradecraft_db.db.enums import ApiKeyRole, JobKind
from llm_tradecraft_db.db.models import AttackVersion, AuditLog, Entity, Job, Technique
from llm_tradecraft_db.jobs import queue
from llm_tradecraft_db.jobs.failures import FailureCode, error_text
from llm_tradecraft_db.jobs.registry import HANDLERS
from llm_tradecraft_db.jobs.worker import run_claim


@pytest.fixture
def run_import(session: Session, monkeypatch: pytest.MonkeyPatch):
    """Queue an import and run it as the worker's child would, in the test transaction."""
    factory = sessionmaker(bind=session.connection(), join_transaction_mode="create_savepoint")

    def run(version: str = "16.1", download=None, **payload: object) -> Job:
        monkeypatch.setattr(
            attack_job, "download_bundle", download or (lambda v: sample_bundle(v).build())
        )
        job = queue.enqueue(
            session, kind=JobKind.ATTACK_IMPORT, payload={"version": version, **payload}
        )
        claim = queue.claim(session, worker="test", kinds=[JobKind.ATTACK_IMPORT])
        assert claim.job_id == job.id
        run_claim(factory, claim, HANDLERS, Settings())
        session.expire_all()
        return session.get(Job, job.id)

    return run


def test_the_job_imports_a_release(session: Session, run_import) -> None:
    job = run_import()
    assert (job.state, job.error) == ("succeeded", None)
    release = session.scalars(select(AttackVersion)).one()
    assert (release.version, release.is_current, release.import_job_id) == ("16.1", True, job.id)
    assert len(session.scalars(select(Technique)).all()) == 5
    assert len(session.scalars(select(Entity)).all()) == 6
    metadata = dict(job.run_metadata)
    assert len(metadata.pop("warnings")) == 3
    assert metadata == {
        "version": "16.1",
        "techniques": 5,
        "is_current": True,
        "entities_created": 6,
        "entities_updated": 0,
        "aliases_added": 12,
        "aliases_removed": 0,
    }

    # A later release is not made current unless asked.
    assert run_import("17.0").run_metadata["is_current"] is False
    assert run_import("18.0", make_current=True).run_metadata["is_current"] is True


def http_error(status: int) -> urllib.error.HTTPError:
    return urllib.error.HTTPError(
        "https://example.test", status, "x", http.client.HTTPMessage(), None
    )


def raising(error: Exception):
    def download(version: str):
        raise error

    return download


def test_import_failures(session: Session, run_import) -> None:
    run_import()
    cases = {
        # Imported between being queued and being run.
        FailureCode.ATTACK_ALREADY_IMPORTED: {},
        FailureCode.ATTACK_VERSION_MISMATCH: {
            "version": "17.0",
            "download": lambda v: sample_bundle("17.1").build(),
        },
        FailureCode.ATTACK_BUNDLE_INVALID: {
            "version": "17.0",
            "download": lambda v: {"type": "bundle", "objects": []},
        },
        FailureCode.ATTACK_RELEASE_NOT_FOUND: {
            "version": "99.9",
            "download": raising(http_error(404)),
        },
        FailureCode.INVALID_PAYLOAD: {"version": "seventeen"},
    }
    for code, options in cases.items():
        job = run_import(**options)
        assert (job.state, job.error) == ("failed", error_text(code)), code
    assert session.scalars(select(AttackVersion.version)).all() == ["16.1"]


def test_a_failed_download_is_retried(session: Session, run_import) -> None:
    for error in (http_error(503), urllib.error.URLError("unreachable"), TimeoutError()):
        job = run_import("17.0", download=raising(error))
        assert (job.state, job.error) == ("queued", error_text(FailureCode.NETWORK))
        job.state = "cancelled"
        session.flush()
    assert session.scalars(select(AttackVersion.version)).all() == []


def test_imports_wait_for_each_other(committed: sessionmaker[Session]) -> None:
    with committed() as holder, committed() as waiter:
        lock_reference_data(holder)
        # The lock can be taken again by its holder.
        lock_reference_data(holder)
        with pytest.raises(OperationalError, match="lock timeout"):
            lock_reference_data(waiter, wait_seconds=0.2)
        waiter.rollback()
        holder.rollback()
        lock_reference_data(waiter, wait_seconds=0.2)
        # Of this database only: `pg_locks` lists the locks of the whole
        # server, and other test databases and the development stack take
        # advisory locks of their own.
        held = text(
            "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' "
            "AND database = (SELECT oid FROM pg_database WHERE datname = current_database())"
        )
        assert waiter.scalar(held) == 1


def queued_import(committed: sessionmaker[Session]) -> queue.Claim:
    with committed() as session:
        queue.enqueue(session, kind=JobKind.ATTACK_IMPORT, payload={"version": "16.1"})
        claim = queue.claim(session, worker="test", kinds=[JobKind.ATTACK_IMPORT])
        session.commit()
    return claim


def test_an_import_that_cannot_get_the_lock_is_retried(
    committed: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(attack_job, "download_bundle", lambda v: sample_bundle(v).build())
    monkeypatch.setattr(attack_job, "LOCK_WAIT_SECONDS", 0.2)
    claim = queued_import(committed)
    with committed() as holder:
        lock_reference_data(holder)
        run_claim(committed, claim, HANDLERS, Settings())
    with committed() as session:
        row = session.get(Job, claim.job_id)
        assert (row.state, row.error) == ("queued", error_text(FailureCode.DATABASE))
        assert session.scalars(select(AttackVersion)).all() == []


def test_an_import_waits_for_the_lock_without_holding_its_job_row(
    committed: sessionmaker[Session], engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(attack_job, "download_bundle", lambda v: sample_bundle(v).build())
    # Long enough that the import is still waiting when the heartbeat below
    # is written, however slowly this test runs.
    monkeypatch.setattr(attack_job, "LOCK_WAIT_SECONDS", 60.0)
    claim = queued_import(committed)
    thread = threading.Thread(target=run_claim, args=(committed, claim, HANDLERS, Settings()))
    try:
        with committed() as holder:
            lock_reference_data(holder)
            thread.start()
            # Each look is its own transaction; within one, the list of
            # what other connections are doing does not change.
            with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as watcher:
                for _ in range(500):
                    waiting = watcher.scalar(
                        text(
                            "SELECT count(*) FROM pg_stat_activity"
                            " WHERE datname = current_database() AND wait_event = 'advisory'"
                        )
                    )
                    if waiting:
                        break
                    time.sleep(0.02)
            assert waiting == 1
            # The job row is free while the import waits, so its worker can
            # still heartbeat. Locking the row first would block this.
            with committed() as supervisor:
                queue.bound_waits(supervisor, 0.5)
                assert queue.heartbeat(supervisor, claim) is True
                supervisor.commit()
            # The import is still waiting: the heartbeat was not written
            # in a gap after it gave up.
            assert thread.is_alive()
            holder.rollback()
        thread.join(30)
        with committed() as session:
            assert session.get(Job, claim.job_id).state == "succeeded"
            assert session.scalars(select(AttackVersion.version)).all() == ["16.1"]
    finally:
        thread.join(30)
        with committed() as session:
            for table in ("entity_alias", "entity", "technique", "attack_version"):
                session.execute(text(f"DELETE FROM {table}"))
            session.commit()


def test_admin_command_writes_are_audited(run_cli, session: Session, tmp_path) -> None:
    import json

    path = tmp_path / "16.1.json"
    path.write_text(json.dumps(sample_bundle("16.1").build()))
    assert run_cli("attack", "import", "--file", str(path))[0] == 0
    assert run_cli("attack", "set-current", "16.1")[0] == 0
    rows = session.scalars(select(AuditLog).order_by(AuditLog.id)).all()
    assert [(row.key_prefix, row.action, row.detail["version"]) for row in rows] == [
        ("admin-cli", "attack.import", "16.1"),
        ("admin-cli", "attack.set_current", "16.1"),
    ]
    # The command imports inline and records no job.
    assert session.scalars(select(Job)).all() == []


# The endpoint


def test_an_operator_queues_an_import(
    client: TestClient, make_key, committed: sessionmaker[Session]
) -> None:
    row, key = make_key(ApiKeyRole.OPERATOR)
    response = client.post(
        "/attack/imports", headers=bearer(key), json={"version": "16.1", "make_current": True}
    )
    assert response.status_code == 202
    body = response.json()
    assert (body["kind"], body["state"], body["attempts"]) == ("attack_import", "queued", 0)
    with committed() as session:
        job = session.get(Job, body["id"])
        assert job.payload == {"version": "16.1", "make_current": True}
        assert job.created_by_key_prefix == row.prefix
        audit = session.scalars(select(AuditLog).where(AuditLog.action != "api_key.create")).one()
        assert (audit.key_prefix, audit.action, audit.target_id) == (
            row.prefix,
            "attack.import.queue",
            job.id,
        )
        assert audit.detail == {"version": "16.1", "make_current": True}

    again = client.post("/attack/imports", headers=bearer(key), json={"version": "16.1"})
    assert (again.status_code, again.json()["error"]["code"]) == (409, "conflict")
    assert "already queued" in again.json()["error"]["message"]
    # A different release is a different import.
    assert (
        client.post("/attack/imports", headers=bearer(key), json={"version": "17.0"}).status_code
        == 202
    )


def test_import_requests_are_checked(
    client: TestClient, make_key, committed: sessionmaker[Session]
) -> None:
    _, operator = make_key(ApiKeyRole.OPERATOR)
    _, submitter = make_key(ApiKeyRole.SUBMITTER)
    assert (
        client.post("/attack/imports", headers=bearer(submitter), json={"version": "16.1"})
    ).status_code == 403
    for body in ({}, {"version": "sixteen"}, {"version": "16.1", "file": "/etc/passwd"}):
        response = client.post("/attack/imports", headers=bearer(operator), json=body)
        assert response.status_code == 422, body

    with committed() as session:
        session.add(AttackVersion(version="16.1"))
        session.commit()
    try:
        response = client.post(
            "/attack/imports", headers=bearer(operator), json={"version": "16.1"}
        )
        assert response.status_code == 409
        assert "already imported" in response.json()["error"]["message"]
    finally:
        with committed() as session:
            session.execute(text("DELETE FROM attack_version"))
            session.commit()
    with committed() as session:
        assert session.scalars(select(Job)).all() == []
