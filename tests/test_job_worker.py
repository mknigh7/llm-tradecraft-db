"""The worker of design 6.9: the child's outcomes, and the supervisor around it.

The first half runs the child's code in the test process. The second half
starts real workers, whose jobs run in child processes.
"""

import asyncio
import os
import threading
import time
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import job_handlers
import pytest
from helpers import confirm
from sqlalchemy import make_url, select, text, update
from sqlalchemy.orm import Session, sessionmaker

from llm_tradecraft_db.config import Settings
from llm_tradecraft_db.db.enums import JobKind, JobState, ReportState
from llm_tradecraft_db.db.models import AuditLog, Job, Report
from llm_tradecraft_db.jobs import queue, worker
from llm_tradecraft_db.jobs.failures import FailureCode, classify, error_text
from llm_tradecraft_db.jobs.heartbeat import Heartbeat
from llm_tradecraft_db.jobs.worker import Worker, run_claim

REGISTRY = "job_handlers:HANDLERS"
SETTINGS = Settings(
    worker_tick_seconds=0.02,
    worker_heartbeat_seconds=0.1,
    worker_lease_seconds=5,
    worker_stop_grace_seconds=0.3,
    worker_lock_timeout_seconds=2,
)


def add_report(session: Session, state: ReportState = ReportState.ENRICHING) -> int:
    report = Report(filename="a.pdf")
    confirm(report, "one\ntwo")
    report.state = state
    session.add(report)
    session.flush()
    return report.id


def add_job(
    committed: sessionmaker[Session],
    action: str = "ok",
    kind: JobKind = JobKind.EMBEDDING_BACKFILL,
    report: bool = False,
    **script: object,
) -> int:
    with committed() as session:
        job = queue.enqueue(
            session,
            kind=kind,
            payload={"action": action, **script},
            report_id=add_report(session) if report else None,
        )
        session.commit()
        return job.id


def get_job(committed: sessionmaker[Session], job_id: int) -> Job:
    with committed() as session:
        return session.get(Job, job_id)


def stored(committed: sessionmaker[Session]) -> int:
    """How many result rows handlers have committed."""
    with committed() as session:
        return len(session.scalars(select(AuditLog).where(AuditLog.action == "stored")).all())


def run_in_process(committed: sessionmaker[Session], job_id: int) -> queue.Claim:
    """Claim the job and run the child's code here, without a process."""
    with committed() as session:
        claim = queue.claim(session, worker="in-process", kinds=list(JobKind))
        session.commit()
    assert claim.job_id == job_id
    run_claim(committed, claim, job_handlers.HANDLERS, SETTINGS)
    return claim


# The child's outcomes


def test_success_stores_results_and_metadata(committed: sessionmaker[Session]) -> None:
    job = get_job(committed, run_in_process(committed, add_job(committed)).job_id)
    assert (job.state, job.error, job.run_metadata) == ("succeeded", None, {"attempt": 1})
    assert stored(committed) == 1


def test_a_stage_queues_the_next_and_a_pause_queues_nothing(
    committed: sessionmaker[Session],
) -> None:
    first = add_job(committed, "chain", JobKind.EXTRACTION, report=True)
    run_in_process(committed, first)
    with committed() as session:
        jobs = session.execute(select(Job.id, Job.kind, Job.state).order_by(Job.id)).all()
    assert [(kind, state) for _, kind, state in jobs] == [
        ("extraction", "succeeded"),
        ("normalization", "queued"),
    ]
    run_in_process(committed, jobs[1].id)
    with committed() as session:
        assert session.scalars(select(Job.state)).all() == ["succeeded", "succeeded"]
        # The stage handed over to an operator: the report waits, no job is queued.
        assert session.scalars(select(Report.state)).all() == ["awaiting_review"]


@pytest.mark.parametrize(
    ("action", "code", "results"),
    [
        ("fail", FailureCode.ATTACK_BUNDLE_INVALID, 0),
        ("bug", FailureCode.INTERNAL, 0),
        # Raised after the results were written, in the same transaction.
        ("store_bug", FailureCode.INTERNAL, 0),
        ("store_fail", FailureCode.ATTACK_ALREADY_IMPORTED, 0),
    ],
)
def test_a_failure_stores_no_results_and_fails_the_report(
    committed: sessionmaker[Session],
    caplog: pytest.LogCaptureFixture,
    action: str,
    code: FailureCode,
    results: int,
) -> None:
    job_id = add_job(committed, action, JobKind.EXTRACTION, report=True)
    run_in_process(committed, job_id)
    job = get_job(committed, job_id)
    assert (job.state, job.error, job.attempts) == ("failed", error_text(code), 1)
    assert job.run_metadata == {"attempt": 1}
    assert stored(committed) == results
    with committed() as session:
        assert session.get(Report, job.report_id).state == "failed"
    assert job_handlers.SECRET not in caplog.text
    assert job_handlers.SECRET not in job.error


def test_an_unexpected_error_is_logged_by_type_and_location(
    committed: sessionmaker[Session], caplog: pytest.LogCaptureFixture
) -> None:
    run_in_process(committed, add_job(committed, "bug"))
    assert "RuntimeError" in caplog.text
    assert "job_handlers.py" in caplog.text
    assert job_handlers.SECRET not in caplog.text


def test_a_retry_is_delayed_and_the_last_attempt_fails(committed: sessionmaker[Session]) -> None:
    # The normalization handler allows two attempts.
    job_id = add_job(committed, "retry", JobKind.NORMALIZATION, report=True, delay=0)
    run_in_process(committed, job_id)
    job = get_job(committed, job_id)
    assert (job.state, job.attempts, job.error) == (
        "queued",
        1,
        error_text(FailureCode.NETWORK),
    )
    with committed() as session:
        assert session.get(Report, job.report_id).state == "enriching"
    run_in_process(committed, job_id)
    job = get_job(committed, job_id)
    assert (job.state, job.attempts) == ("failed", 2)
    with committed() as session:
        assert session.get(Report, job.report_id).state == "failed"


def test_a_default_retry_waits_for_the_backoff(committed: sessionmaker[Session]) -> None:
    job_id = add_job(committed, "retry")
    run_in_process(committed, job_id)
    job = get_job(committed, job_id)
    wait = job.run_after - job.started_at
    assert timedelta(seconds=22) <= wait <= timedelta(seconds=31)


def test_an_invalid_payload_or_a_missing_handler_fails_at_once(
    committed: sessionmaker[Session],
) -> None:
    with committed() as session:
        bad = queue.enqueue(session, kind=JobKind.EMBEDDING_BACKFILL, payload={"unknown": 1})
        session.commit()
    run_in_process(committed, bad.id)
    assert get_job(committed, bad.id).error == error_text(FailureCode.INVALID_PAYLOAD)

    with committed() as session:
        unhandled = queue.enqueue(session, kind=JobKind.ATTACK_IMPORT)
        session.commit()
    run_in_process(committed, unhandled.id)
    assert get_job(committed, unhandled.id).error == error_text(FailureCode.NO_HANDLER)


def test_a_lost_claim_stores_nothing(committed: sessionmaker[Session]) -> None:
    job_id = add_job(committed, report=True, kind=JobKind.EXTRACTION)
    with committed() as session:
        claim = queue.claim(session, worker="first", kinds=list(JobKind))
        # Reclaimed and claimed again by another worker meanwhile.
        session.execute(update(Job).values(lease_token=Job.lease_token + 1, claimed_by="second"))
        session.commit()
    run_claim(committed, claim, job_handlers.HANDLERS, SETTINGS)
    job = get_job(committed, job_id)
    assert (job.state, job.claimed_by, job.run_metadata) == ("running", "second", {})
    assert stored(committed) == 0

    # The same for a failure the first worker would record.
    with committed() as session:
        session.execute(update(Job).values(payload={"action": "bug"}))
        session.commit()
    stale = queue.Claim(
        job_id, claim.lease_token, claim.kind, claim.report_id, 1, {"action": "bug"}
    )
    run_claim(committed, stale, job_handlers.HANDLERS, SETTINGS)
    assert get_job(committed, job_id).state == "running"


def test_failures_are_classified() -> None:
    import http.client
    import urllib.error

    from sqlalchemy.exc import IntegrityError, OperationalError

    from llm_tradecraft_db.jobs.failures import PermanentFailure, RetryLater

    def http_error(status: int, headers: dict | None = None) -> urllib.error.HTTPError:
        message = http.client.HTTPMessage()
        for name, value in (headers or {}).items():
            message[name] = value
        return urllib.error.HTTPError("https://example.test", status, "x", message, None)

    retried = {
        FailureCode.DATABASE: [OperationalError("s", {}, Exception())],
        FailureCode.NETWORK: [
            TimeoutError(),
            ConnectionResetError(),
            urllib.error.URLError("x"),
            http.client.IncompleteRead(b""),
            http_error(503),
        ],
        FailureCode.RATE_LIMITED: [http_error(429)],
    }
    for code, errors in retried.items():
        for error in errors:
            failure = classify(error)
            assert (type(failure), failure.code) == (RetryLater, code), error
    assert classify(http_error(429, {"Retry-After": "40"})).delay == 40
    assert classify(http_error(429, {"Retry-After": "soon"})).delay is None
    for error in (
        RuntimeError(),
        IntegrityError("s", {}, Exception()),
        http_error(403),
        OSError(),
        KeyError(),
    ):
        failure = classify(error)
        assert (type(failure), failure.code) == (PermanentFailure, FailureCode.INTERNAL), error
    # A wait that makes no sense is ignored.
    for delay in (-1, float("inf"), float("nan")):
        assert RetryLater(FailureCode.NETWORK, delay).delay is None


# The supervisor


@pytest.fixture
def make_worker(database_url: str, committed: sessionmaker[Session]) -> Iterator:
    workers: list[Worker] = []

    def make(**overrides: object) -> Worker:
        settings = SETTINGS.model_copy(update=overrides)
        made = Worker(database_url, settings, registry=REGISTRY)
        workers.append(made)
        return made

    yield make
    for made in workers:
        made.close()


def alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    # A killed process stays as a zombie until its parent collects it, and
    # may be collected between the signal above and this read.
    try:
        return "\nState:\tZ" not in Path(f"/proc/{pid}/status").read_text()
    except FileNotFoundError:
        return False


def wait_for(condition, seconds: float = 20.0) -> None:
    deadline = time.monotonic() + seconds
    while not condition():
        assert time.monotonic() < deadline, "timed out"
        time.sleep(0.02)


def started_pids(marker: Path) -> tuple[int, int]:
    """The process IDs of a hanging handler and of the process it started."""
    wait_for(lambda: marker.exists() and len(marker.read_text().split()) == 2)
    handler, started = marker.read_text().split()
    return int(handler), int(started)


def test_a_worker_runs_a_job_in_a_child_process(
    make_worker, committed: sessionmaker[Session]
) -> None:
    job_id = add_job(committed)
    made = make_worker()
    assert made.run_once() is True
    job = get_job(committed, job_id)
    assert (job.state, job.attempts, job.lease_token) == ("succeeded", 1, 1)
    assert (job.claimed_by, job.run_metadata) == (made.name, {"attempt": 1})
    assert stored(committed) == 1
    assert made.run_once() is False


def test_a_worker_claims_only_kinds_it_has_handlers_for(
    make_worker, committed: sessionmaker[Session]
) -> None:
    with committed() as session:
        job = queue.enqueue(session, kind=JobKind.ATTACK_IMPORT)
        session.commit()
    assert make_worker().run_once() is False
    assert get_job(committed, job.id).state == "queued"


def test_a_child_that_dies_is_retried_and_then_failed(
    make_worker, committed: sessionmaker[Session]
) -> None:
    job_id = add_job(committed, "crash", JobKind.NORMALIZATION, report=True)
    made = make_worker()
    made.run_once()
    job = get_job(committed, job_id)
    assert (job.state, job.attempts) == ("queued", 1)
    assert job.error == error_text(FailureCode.WORKER_CRASHED)
    assert job.run_after > job.started_at + timedelta(seconds=20)

    with committed() as session:
        session.execute(update(Job).values(run_after=datetime.now(UTC)))
        session.commit()
    made.run_once()
    job = get_job(committed, job_id)
    assert (job.state, job.attempts) == ("failed", 2)
    with committed() as session:
        assert session.get(Report, job.report_id).state == "failed"


def test_an_unexpected_error_in_the_child_prints_no_exception_text(
    make_worker, committed: sessionmaker[Session], capfd: pytest.CaptureFixture[str]
) -> None:
    job_id = add_job(committed, "bug")
    make_worker().run_once()
    job = get_job(committed, job_id)
    assert (job.state, job.error) == ("failed", error_text(FailureCode.INTERNAL))
    output = "".join(capfd.readouterr())
    assert "RuntimeError" in output
    assert job_handlers.SECRET not in output


def test_a_job_past_its_time_limit_is_killed_with_what_it_started(
    make_worker, committed: sessionmaker[Session], tmp_path: Path
) -> None:
    marker = tmp_path / "marker"
    # The brief draft handler has a five second limit.
    job_id = add_job(committed, "hang", JobKind.BRIEF_DRAFT, marker=str(marker))
    make_worker().run_once()
    handler, started = started_pids(marker)
    wait_for(lambda: not alive(handler) and not alive(started))
    job = get_job(committed, job_id)
    assert (job.state, job.error) == ("queued", error_text(FailureCode.TIMEOUT))
    assert job.attempts == 1


def run_in_thread(made: Worker) -> threading.Thread:
    thread = threading.Thread(target=made.run_once)
    thread.start()
    return thread


def test_cancelling_a_running_job_stops_it(
    make_worker, committed: sessionmaker[Session], tmp_path: Path
) -> None:
    marker = tmp_path / "marker"
    job_id = add_job(committed, "hang", JobKind.EXTRACTION, report=True, marker=str(marker))
    thread = run_in_thread(make_worker())
    handler, started = started_pids(marker)
    with committed() as session:
        queue.cancel(session, job_id, actor="ltdb_op")
        session.commit()
    thread.join(20)
    assert not thread.is_alive()
    assert not alive(handler) and not alive(started)
    job = get_job(committed, job_id)
    # The worker wrote nothing after the cancellation.
    assert (job.state, job.error, job.attempts) == ("cancelled", None, 1)
    with committed() as session:
        assert session.get(Report, job.report_id).state == "failed"


def test_a_worker_that_loses_its_claim_stops_and_writes_nothing(
    make_worker, committed: sessionmaker[Session], tmp_path: Path
) -> None:
    marker = tmp_path / "marker"
    job_id = add_job(committed, "hang", marker=str(marker))
    thread = run_in_thread(make_worker())
    handler, _ = started_pids(marker)
    with committed() as session:
        # As a reclaim followed by another worker's claim leaves it.
        session.execute(update(Job).values(lease_token=Job.lease_token + 1, claimed_by="other"))
        session.commit()
    thread.join(20)
    assert not thread.is_alive()
    assert not alive(handler)
    job = get_job(committed, job_id)
    assert (job.state, job.claimed_by, job.lease_token, job.error) == ("running", "other", 2, None)


def test_a_graceful_stop_releases_the_job_without_charging_it(
    make_worker, committed: sessionmaker[Session], tmp_path: Path
) -> None:
    marker = tmp_path / "marker"
    job_id = add_job(committed, "hang", marker=str(marker))
    made = make_worker()
    thread = run_in_thread(made)
    handler, started = started_pids(marker)
    made.stop.set()
    thread.join(20)
    assert not thread.is_alive()
    assert not alive(handler) and not alive(started)
    job = get_job(committed, job_id)
    assert (job.state, job.attempts, job.lease_token) == ("queued", 0, 1)
    assert (job.claimed_by, job.error) == (None, None)


def test_a_job_that_finishes_within_the_grace_period_succeeds(
    make_worker, committed: sessionmaker[Session], tmp_path: Path
) -> None:
    marker = tmp_path / "marker"
    job_id = add_job(committed, "wait", marker=str(marker))
    made = make_worker(worker_stop_grace_seconds=30)
    thread = run_in_thread(made)
    wait_for(marker.exists)
    # The handler is running and will not finish until told to.
    made.stop.set()
    time.sleep(0.3)
    assert get_job(committed, job_id).state == "running"
    Path(f"{marker}.go").touch()
    thread.join(20)
    job = get_job(committed, job_id)
    assert (job.state, job.attempts) == ("succeeded", 1)


def test_a_worker_told_to_stop_starts_no_new_work(
    make_worker, committed: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    job_id = add_job(committed)
    made = make_worker()
    monkeypatch.setattr(made, "_supervise", lambda claim: pytest.fail("a job was started"))

    # Told to stop while reclaiming: nothing is claimed.
    monkeypatch.setattr(made, "reclaim", made.stop.set)
    assert made.run_once() is False
    assert (get_job(committed, job_id).state, get_job(committed, job_id).lease_token) == (
        "queued",
        0,
    )

    # Told to stop while claiming: the claim is given back, uncharged.
    made.stop.clear()
    monkeypatch.setattr(made, "reclaim", lambda: None)
    claim = queue.claim

    def claim_then_stop(*args: object, **options: object) -> queue.Claim | None:
        made.stop.set()
        return claim(*args, **options)

    monkeypatch.setattr(queue, "claim", claim_then_stop)
    assert made.run_once() is False
    job = get_job(committed, job_id)
    assert (job.state, job.attempts, job.lease_token, job.claimed_by) == ("queued", 0, 1, None)


def test_a_child_that_cannot_be_started_is_retried(
    make_worker, committed: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    job_id = add_job(committed)
    made = make_worker()

    def refuse(**options: object) -> None:
        raise OSError(job_handlers.SECRET)

    monkeypatch.setattr(made._processes, "Process", refuse)
    assert made.run_once() is True
    job = get_job(committed, job_id)
    assert (job.state, job.attempts) == ("queued", 1)
    assert job.error == error_text(FailureCode.WORKER_CRASHED)


def test_a_blocked_heartbeat_does_not_hold_up_the_time_limit(
    make_worker, committed: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    marker = tmp_path / "marker"
    job_id = add_job(committed, "hang", JobKind.BRIEF_DRAFT, marker=str(marker))
    made = make_worker(worker_lease_seconds=60)

    async def never_returns(self: Heartbeat) -> bool | None:
        # As when the database stops answering in the middle of a call.
        await asyncio.sleep(60)

    monkeypatch.setattr(Heartbeat, "beat", never_returns)
    started = time.monotonic()
    made.run_once()
    assert time.monotonic() - started < 15
    handler, _ = started_pids(marker)
    assert not alive(handler)
    assert get_job(committed, job_id).error == error_text(FailureCode.TIMEOUT)


def test_a_worker_that_cannot_heartbeat_for_a_lease_stops_the_job(
    make_worker, committed: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    job_id = add_job(committed, "hang", marker=str(tmp_path / "marker"))
    made = make_worker(worker_lease_seconds=2.5)

    async def unknown(self: Heartbeat) -> bool | None:
        return None

    # The child is known by what the worker kills, not by the marker its
    # handler writes: the lease is counted from the claim, and on a busy
    # machine it runs out before the child has started.
    killed: list[int] = []
    kill = worker._kill

    def record(process) -> None:
        killed.append(process.pid)
        kill(process)

    monkeypatch.setattr(Heartbeat, "beat", unknown)
    monkeypatch.setattr(worker, "_kill", record)
    claimed = time.monotonic()
    made.run_once()
    (child,) = killed
    assert not alive(child)
    # Not at the first heartbeat that went unanswered: a lease later.
    assert time.monotonic() - claimed >= 2.5
    job = get_job(committed, job_id)
    # Another worker may hold the job by now, so nothing was written.
    assert (job.state, job.error, job.attempts) == ("running", None, 1)


def running_claim(committed: sessionmaker[Session]) -> queue.Claim:
    add_job(committed)
    with committed() as session:
        claim = queue.claim(session, worker="test", kinds=list(JobKind))
        session.commit()
    return claim


def beat(heartbeat: Heartbeat) -> bool | None:
    return asyncio.run(heartbeat.beat())


def connections(committed: sessionmaker[Session]) -> int:
    with committed() as session:
        return session.scalar(
            text("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()")
        )


def test_a_heartbeat_reports_held_lost_and_locked(
    committed: sessionmaker[Session], database_url: str
) -> None:
    claim = running_claim(committed)
    heartbeat = Heartbeat(
        database_url, claim, SETTINGS.model_copy(update={"worker_lock_timeout_seconds": 0.2})
    )
    before = get_job(committed, claim.job_id).heartbeat_at
    assert beat(heartbeat) is True
    assert get_job(committed, claim.job_id).heartbeat_at > before

    with committed() as holder:
        # Locked, as while the child stores its results: held, not lost.
        holder.execute(select(Job).where(Job.id == claim.job_id).with_for_update())
        assert beat(heartbeat) is True
        holder.rollback()

    with committed() as session:
        queue.cancel(session, claim.job_id, actor="ltdb_op")
        session.commit()
    assert beat(heartbeat) is False
    # It writes exactly what the queue's own heartbeat writes.
    with committed() as session:
        assert queue.heartbeat(session, claim) is False

    unreachable = Heartbeat(
        make_url(database_url).set(port=1).render_as_string(hide_password=False), claim, SETTINGS
    )
    assert beat(unreachable) is None


def test_heartbeat_connection_parameters_are_the_decoded_ones() -> None:
    from psycopg.conninfo import conninfo_to_dict, make_conninfo

    from llm_tradecraft_db.jobs.heartbeat import connection_parameters

    url = (
        "postgresql+psycopg://user%40corp:two%20words%2B%25@db.internal:5433/trade%20craft"
        "?sslmode=verify-full&sslrootcert=%2Fetc%2Fssl%2Fmy%20ca.pem"
    )
    parameters = connection_parameters(url)
    assert parameters == {
        "user": "user@corp",
        "password": "two words+%",
        "host": "db.internal",
        "port": 5433,
        "dbname": "trade craft",
        "sslmode": "verify-full",
        "sslrootcert": "/etc/ssl/my ca.pem",
    }
    # And they survive being made into what psycopg hands to libpq.
    assert conninfo_to_dict(make_conninfo(**parameters)) == parameters | {"port": "5433"}
    assert connection_parameters("postgresql+psycopg:///local?host=/var/run/postgresql") == {
        "dbname": "local",
        "host": "/var/run/postgresql",
    }
    # A host in the query wins over the one in the address, as it does for
    # the worker's own connections.
    assert connection_parameters(
        "postgresql+psycopg://user@localhost/db?host=/var/run/postgresql"
    ) == {"user": "user", "dbname": "db", "host": "/var/run/postgresql"}


def test_a_heartbeat_that_gets_no_answer_is_abandoned_with_its_connection(
    committed: sessionmaker[Session], database_url: str
) -> None:
    claim = running_claim(committed)
    settings = SETTINGS.model_copy(
        update={"worker_lock_timeout_seconds": 60, "worker_heartbeat_timeout_seconds": 0.5}
    )
    heartbeat = Heartbeat(database_url, claim, settings)
    with committed() as holder:
        # With a long lock timeout, a locked row is a statement that gets
        # no answer, which is what a database that stopped responding is.
        holder.execute(select(Job).where(Job.id == claim.job_id).with_for_update())
        idle = connections(committed)
        started = time.monotonic()
        assert beat(heartbeat) is None
        assert time.monotonic() - started < 3
        # The abandoned heartbeat's connection is gone, not left waiting.
        wait_for(lambda: connections(committed) == idle, seconds=5)
        holder.rollback()


def test_the_heartbeat_thread_ends_when_supervision_does(
    committed: sessionmaker[Session], database_url: str
) -> None:
    claim = running_claim(committed)
    heartbeat = Heartbeat(database_url, claim, SETTINGS)
    idle = connections(committed)
    heartbeat.start()
    before = get_job(committed, claim.job_id).heartbeat_at
    wait_for(lambda: get_job(committed, claim.job_id).heartbeat_at > before)
    heartbeat.done.set()
    heartbeat.join(5)
    assert not heartbeat.is_alive()
    assert (heartbeat.lost, connections(committed)) == (False, idle)


def test_a_locked_job_row_is_not_a_lost_claim(
    make_worker, committed: sessionmaker[Session], tmp_path: Path
) -> None:
    """Storing results can hold the row lock for longer than a lease."""
    marker = tmp_path / "marker"
    job_id = add_job(committed, "wait", marker=str(marker))
    made = make_worker(worker_lease_seconds=1, worker_lock_timeout_seconds=0.2)
    with committed() as holder:
        thread = run_in_thread(made)
        # The handler is running and will not finish until told to, so
        # nothing here depends on how long the child took to start.
        wait_for(marker.exists)
        holder.execute(select(Job).where(Job.id == job_id).with_for_update())
        before = get_job(committed, job_id).heartbeat_at
        time.sleep(2.5)
        # Well past the lease, with every heartbeat refused by the lock.
        assert get_job(committed, job_id).heartbeat_at == before
        holder.rollback()
    Path(f"{marker}.go").touch()
    thread.join(30)
    # Given up as lost, the handler would have been killed and its job
    # left running, for another worker to reclaim.
    job = get_job(committed, job_id)
    assert (job.state, job.attempts) == ("succeeded", 1)


@pytest.mark.parametrize("error", [RuntimeError, KeyboardInterrupt, SystemExit])
@pytest.mark.parametrize("where", ["require_head", "close"])
def test_an_error_that_stops_the_worker_is_not_printed(
    monkeypatch: pytest.MonkeyPatch,
    database_url: str,
    capfd: pytest.CaptureFixture[str],
    caplog: pytest.LogCaptureFixture,
    error: type[BaseException],
    where: str,
) -> None:
    def fail(*args: object) -> None:
        raise error(job_handlers.SECRET)

    monkeypatch.setattr(worker, "get_settings", lambda: Settings(database_url=database_url))
    if where == "close":
        monkeypatch.setattr(worker, "require_head", _refuse)
        monkeypatch.setattr(Worker, "close", fail)
    else:
        monkeypatch.setattr(worker, "require_head", fail)
    assert worker.main([]) == 1
    output = "".join(capfd.readouterr()) + caplog.text
    assert error.__name__ in output
    assert job_handlers.SECRET not in output


def test_heartbeats_keep_a_running_job_from_being_reclaimed(
    make_worker, committed: sessionmaker[Session], tmp_path: Path
) -> None:
    marker = tmp_path / "marker"
    job_id = add_job(committed, "hang", marker=str(marker))
    # Three seconds, not one: a heartbeat held up for a lease while the
    # child was still starting had the worker give the job up as lost, on a
    # busy machine, and the marker was never written.
    made = make_worker(worker_lease_seconds=3)
    other = make_worker(worker_lease_seconds=3)
    thread = run_in_thread(made)
    started_pids(marker)
    first = get_job(committed, job_id).heartbeat_at
    time.sleep(3.5)
    # Longer than the lease has passed, and the job is still the worker's.
    other.reclaim()
    job = get_job(committed, job_id)
    assert (job.state, job.lease_token) == ("running", 1)
    assert job.heartbeat_at > first
    made.stop.set()
    thread.join(20)


def test_a_stale_job_is_reclaimed_and_a_spent_one_fails(
    make_worker, committed: sessionmaker[Session]
) -> None:
    old = datetime.now(UTC) - timedelta(minutes=10)
    with committed() as session:
        jobs = []
        for attempts in (1, 2):
            job = Job(
                kind=JobKind.NORMALIZATION,
                report_id=add_report(session),
                state=JobState.RUNNING,
                attempts=attempts,
                lease_token=attempts,
                claimed_by="gone",
                started_at=old,
                heartbeat_at=old,
            )
            session.add(job)
            jobs.append(job)
        session.commit()
    make_worker().reclaim()
    retried, spent = (get_job(committed, job.id) for job in jobs)
    assert (retried.state, retried.error) == ("queued", error_text(FailureCode.WORKER_LOST))
    assert (retried.claimed_by, retried.heartbeat_at) == (None, None)
    assert retried.run_after > datetime.now(UTC) + timedelta(seconds=20)
    assert (spent.state, spent.error) == ("failed", error_text(FailureCode.WORKER_LOST))
    with committed() as session:
        states = dict(session.execute(select(Report.id, Report.state)).all())
    assert (states[retried.report_id], states[spent.report_id]) == ("enriching", "failed")


def test_the_worker_refuses_a_database_that_is_not_migrated(
    monkeypatch: pytest.MonkeyPatch, database_url: str, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(worker, "get_settings", lambda: Settings(database_url=database_url))
    monkeypatch.setattr(worker, "require_head", _refuse)
    assert worker.main([]) == 1
    assert "run `alembic upgrade head`" in capsys.readouterr().err


def _refuse(engine: object) -> None:
    from llm_tradecraft_db.db.migrations import SchemaVersionError

    raise SchemaVersionError("the database is behind; run `alembic upgrade head`")
