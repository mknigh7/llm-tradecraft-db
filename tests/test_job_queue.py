"""The queue operations of design 6.9, including the races between them."""

import threading
from datetime import UTC, datetime, timedelta

import pytest
from helpers import confirm, rejected
from sqlalchemy import select, text, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, sessionmaker

from llm_tradecraft_db.config import Settings
from llm_tradecraft_db.db.enums import JobKind, JobState, ReportState
from llm_tradecraft_db.db.models import AuditLog, Job, Report
from llm_tradecraft_db.jobs import queue
from llm_tradecraft_db.jobs.failures import FailureCode, error_text

KINDS = list(JobKind)


def make_report(session: Session, state: ReportState = ReportState.ENRICHING) -> Report:
    report = Report(filename="a.pdf")
    if state not in (ReportState.INGESTING, ReportState.AWAITING_REVIEW):
        confirm(report, "one\ntwo")
    report.state = state
    session.add(report)
    session.flush()
    return report


def claim(session: Session, kinds: list[JobKind] = KINDS) -> queue.Claim | None:
    return queue.claim(session, worker="test-worker", kinds=kinds)


def reload(session: Session, job_id: int) -> Job:
    session.expire_all()
    return session.get(Job, job_id)


# Enqueue


def test_a_new_job_is_queued_and_due(session: Session) -> None:
    job = queue.enqueue(
        session, kind=JobKind.ATTACK_IMPORT, payload={"version": "16.1"}, created_by="ltdb_abc"
    )
    session.refresh(job)
    assert (job.state, job.attempts, job.lease_token) == ("queued", 0, 0)
    assert (job.payload, job.created_by_key_prefix) == ({"version": "16.1"}, "ltdb_abc")
    assert job.run_after == job.created_at


def test_only_pipeline_kinds_carry_a_report(session: Session) -> None:
    report = make_report(session)
    with pytest.raises(ValueError, match="has no report"):
        queue.enqueue(session, kind=JobKind.BRIEF_DRAFT, report_id=report.id)
    with pytest.raises(ValueError, match="needs a report"):
        queue.enqueue(session, kind=JobKind.EXTRACTION)
    with rejected(session, "ck_job_reportless_kind"):
        session.add(Job(kind=JobKind.ATTACK_IMPORT, report_id=report.id))


def test_a_report_has_one_active_job(session: Session) -> None:
    report, other = make_report(session), make_report(session)
    first = queue.enqueue(session, kind=JobKind.EXTRACTION, report_id=report.id)
    queue.enqueue(session, kind=JobKind.EXTRACTION, report_id=other.id)
    with pytest.raises(queue.ActiveJobExists):
        queue.enqueue(session, kind=JobKind.TECHNIQUE_MAPPING, report_id=report.id)

    claim(session)
    assert reload(session, first.id).state == "running"
    with pytest.raises(queue.ActiveJobExists):
        queue.enqueue(session, kind=JobKind.TECHNIQUE_MAPPING, report_id=report.id)

    first.state = JobState.FAILED
    session.flush()
    queue.enqueue(session, kind=JobKind.TECHNIQUE_MAPPING, report_id=report.id)
    # Jobs with no report are not limited.
    queue.enqueue(session, kind=JobKind.ATTACK_IMPORT)
    queue.enqueue(session, kind=JobKind.ATTACK_IMPORT)


def test_schema_checks_on_job_rows(session: Session) -> None:
    with rejected(session, "ck_job_running_has_owner"):
        session.add(Job(kind=JobKind.ATTACK_IMPORT, state=JobState.RUNNING))
    with rejected(session, "ck_job_payload_object"):
        session.add(Job(kind=JobKind.ATTACK_IMPORT, payload=[1]))
    with rejected(session, "ck_job_run_metadata_object"):
        session.add(Job(kind=JobKind.ATTACK_IMPORT, run_metadata="text"))
    with rejected(session, "ck_job_lease_token_nonnegative"):
        session.add(Job(kind=JobKind.ATTACK_IMPORT, lease_token=-1))


# Claim


def test_claim_takes_the_oldest_due_job_of_a_handled_kind(session: Session) -> None:
    later = queue.enqueue(session, kind=JobKind.ATTACK_IMPORT)
    first = queue.enqueue(session, kind=JobKind.ATTACK_IMPORT)
    delayed = queue.enqueue(session, kind=JobKind.ATTACK_IMPORT)
    other_kind = queue.enqueue(session, kind=JobKind.BRIEF_DRAFT, payload={"a": 1})
    now = datetime.now(UTC)
    first.run_after = now - timedelta(hours=2)
    later.run_after = now - timedelta(hours=1)
    delayed.run_after = now + timedelta(hours=1)
    other_kind.run_after = now - timedelta(hours=3)
    first.error, first.run_metadata, first.finished_at = "old", {"old": True}, now
    session.flush()

    taken = claim(session, [JobKind.ATTACK_IMPORT])
    assert (taken.job_id, taken.lease_token, taken.attempts) == (first.id, 1, 1)
    assert (taken.kind, taken.report_id, taken.payload) == (JobKind.ATTACK_IMPORT, None, {})
    row = reload(session, first.id)
    assert (row.state, row.claimed_by) == ("running", "test-worker")
    assert row.started_at is not None and row.heartbeat_at is not None
    # The claim starts a new attempt: the last attempt's metadata goes, its
    # error stays until this one ends.
    assert (row.run_metadata, row.finished_at, row.error) == ({}, None, "old")

    assert claim(session, [JobKind.ATTACK_IMPORT]).job_id == later.id
    assert claim(session, [JobKind.ATTACK_IMPORT]) is None
    assert claim(session).job_id == other_kind.id
    assert reload(session, delayed.id).state == "queued"


def test_two_workers_never_claim_the_same_job(committed: sessionmaker[Session]) -> None:
    with committed() as session:
        ids = {queue.enqueue(session, kind=JobKind.ATTACK_IMPORT).id for _ in range(2)}
        session.commit()
    with committed() as one, committed() as two, committed() as three:
        # Neither claim is committed, so each row is still locked.
        first, second = claim(one), claim(two)
        assert {first.job_id, second.job_id} == ids
        assert claim(three) is None
        one.commit()
        two.commit()


# Outcomes


def running(session: Session, kind: JobKind = JobKind.ATTACK_IMPORT, **options) -> queue.Claim:
    queue.enqueue(session, kind=kind, **options)
    return claim(session, [kind])


def test_success_applies_the_outcome_and_queues_the_next_job(session: Session) -> None:
    report = make_report(session)
    held = running(session, JobKind.EXTRACTION, report_id=report.id, created_by="ltdb_abc")
    job = queue.fence(session, held)
    following = queue.succeed(
        session,
        job,
        queue.Outcome(
            report_state=ReportState.READY,
            next_job=queue.NextJob(JobKind.NORMALIZATION, {"extraction_id": 7}),
        ),
        {"tokens": 12},
    )
    session.flush()
    row = reload(session, held.job_id)
    assert (row.state, row.run_metadata, row.error) == ("succeeded", {"tokens": 12}, None)
    assert row.finished_at is not None
    assert session.get(Report, report.id).state == "ready"
    assert (following.kind, following.state, following.report_id) == (
        "normalization",
        "queued",
        report.id,
    )
    assert (following.payload, following.created_by_key_prefix) == (
        {"extraction_id": 7},
        "ltdb_abc",
    )


def test_a_retry_waits_and_the_last_attempt_fails(session: Session) -> None:
    report = make_report(session)
    held = running(session, JobKind.EXTRACTION, report_id=report.id)
    job = queue.fence(session, held)
    queue.retry_or_fail(
        session, job, FailureCode.NETWORK, max_attempts=2, delay=120, metadata={"m": 1}
    )
    session.flush()
    row = reload(session, held.job_id)
    assert (row.state, row.attempts, row.error) == ("queued", 1, error_text(FailureCode.NETWORK))
    assert (row.claimed_by, row.heartbeat_at, row.run_metadata) == (None, None, {"m": 1})
    assert timedelta(seconds=110) < row.run_after - row.started_at < timedelta(seconds=130)
    # Waiting for a retry does not fail the report.
    assert session.get(Report, report.id).state == "enriching"
    assert claim(session) is None

    row.run_after = datetime.now(UTC) - timedelta(seconds=1)
    session.flush()
    again = claim(session)
    assert (again.job_id, again.attempts, again.lease_token) == (held.job_id, 2, 2)
    job = queue.fence(session, again)
    queue.retry_or_fail(session, job, FailureCode.NETWORK, max_attempts=2, delay=120)
    session.flush()
    row = reload(session, held.job_id)
    assert (row.state, row.error) == ("failed", error_text(FailureCode.NETWORK))
    assert row.finished_at is not None
    assert session.get(Report, report.id).state == "failed"


def test_a_failed_job_on_a_ready_report_leaves_it_ready(session: Session) -> None:
    report = make_report(session, ReportState.READY)
    held = running(session, JobKind.TECHNIQUE_MAPPING, report_id=report.id)
    queue.fail(session, queue.fence(session, held), FailureCode.INTERNAL)
    session.flush()
    assert reload(session, held.job_id).state == "failed"
    assert session.get(Report, report.id).state == "ready"


def test_release_gives_the_attempt_back_but_not_the_token(session: Session) -> None:
    held = running(session)
    queue.release(session, queue.fence(session, held))
    session.flush()
    row = reload(session, held.job_id)
    assert (row.state, row.attempts, row.lease_token) == ("queued", 0, 1)
    assert (row.claimed_by, row.heartbeat_at) == (None, None)
    again = claim(session)
    assert (again.attempts, again.lease_token) == (1, 2)
    # The released claim is dead for good.
    assert queue.heartbeat(session, held) is False
    with pytest.raises(queue.LeaseLost):
        queue.fence(session, held)


def test_backoff_doubles_to_a_cap_and_honors_a_requested_wait() -> None:
    settings = Settings(
        job_retry_base_seconds=30, job_retry_cap_seconds=900, job_retry_max_requested_seconds=3600
    )
    for attempts, most in ((1, 30), (2, 60), (3, 120), (6, 900), (30, 900)):
        for _ in range(20):
            assert most * 0.75 <= queue.backoff(settings, attempts) <= most
    assert queue.backoff(settings, 1, requested=200) == 200
    assert queue.backoff(settings, 1, requested=0) == 0
    assert queue.backoff(settings, 1, requested=99999) == 3600


# The claim as a fence


def test_a_write_for_an_old_claim_changes_nothing(session: Session) -> None:
    held = running(session)
    session.execute(update(Job).values(lease_token=Job.lease_token + 1))
    assert queue.heartbeat(session, held) is False
    with pytest.raises(queue.LeaseLost):
        queue.fence(session, held)


def test_a_claim_on_a_deleted_report_is_lost(session: Session) -> None:
    report = make_report(session)
    held = running(session, JobKind.EXTRACTION, report_id=report.id)
    session.delete(report)
    session.flush()
    with pytest.raises(queue.LeaseLost):
        queue.fence(session, held)


def age_heartbeat(session: Session, job_id: int, seconds: float = 600) -> None:
    session.execute(
        update(Job)
        .where(Job.id == job_id)
        .values(heartbeat_at=datetime.now(UTC) - timedelta(seconds=seconds))
    )


def test_stale_jobs_are_listed_and_checked_again_under_the_lock(session: Session) -> None:
    fresh = running(session)
    stale = running(session)
    age_heartbeat(session, stale.job_id)

    listed = queue.stale_claims(session, kinds=KINDS, lease_seconds=90, limit=10)
    assert [(c.job_id, c.lease_token) for c in listed] == [(stale.job_id, 1)]
    assert queue.stale_claims(session, kinds=[JobKind.INGEST], lease_seconds=90, limit=10) == []
    assert queue.lock_stale(session, fresh, lease_seconds=90) is None

    # A heartbeat arrives between the listing and the lock.
    assert queue.heartbeat(session, stale) is True
    assert queue.lock_stale(session, listed[0], lease_seconds=90) is None

    age_heartbeat(session, stale.job_id)
    job = queue.lock_stale(session, listed[0], lease_seconds=90)
    queue.retry_or_fail(session, job, FailureCode.WORKER_LOST, max_attempts=3, delay=30)
    session.flush()
    # The reclaim is the revocation: the old worker can now change nothing.
    assert queue.heartbeat(session, stale) is False
    with pytest.raises(queue.LeaseLost):
        queue.fence(session, stale)
    # And a second reclaim of the same listing finds nothing to do.
    assert queue.lock_stale(session, listed[0], lease_seconds=90) is None


def test_an_expired_lease_can_still_finish_until_it_is_reclaimed(session: Session) -> None:
    held = running(session)
    age_heartbeat(session, held.job_id)
    queue.succeed(session, queue.fence(session, held), queue.Outcome(), {})
    session.flush()
    assert reload(session, held.job_id).state == "succeeded"
    assert queue.stale_claims(session, kinds=KINDS, lease_seconds=90, limit=10) == []


def committed_claim(committed: sessionmaker[Session], **options) -> queue.Claim:
    with committed() as session:
        held = running(session, **options)
        session.commit()
    return held


def test_reclaim_skips_a_job_whose_outcome_is_being_written(
    committed: sessionmaker[Session],
) -> None:
    held = committed_claim(committed)
    with committed() as session:
        age_heartbeat(session, held.job_id)
        session.commit()
    with committed() as worker, committed() as reclaimer:
        queue.succeed(worker, queue.fence(worker, held), queue.Outcome(), {})
        worker.flush()
        # The row is locked: the reclaim does not wait for it.
        assert queue.lock_stale(reclaimer, held, lease_seconds=90) is None
        reclaimer.rollback()
        worker.commit()
        # Completion committed first, so there is nothing left to reclaim.
        assert queue.lock_stale(reclaimer, held, lease_seconds=90) is None
        assert reclaimer.get(Job, held.job_id).state == "succeeded"


def in_thread(function) -> tuple[threading.Thread, dict]:
    result: dict = {}

    def run() -> None:
        try:
            result["value"] = function()
        except Exception as error:  # noqa: BLE001
            result["error"] = error

    thread = threading.Thread(target=run)
    thread.start()
    return thread, result


def wait_until_blocked(session: Session) -> None:
    """Wait until some other connection to this database is waiting for a lock.

    Each look is a transaction of its own: within one, the list of
    connections is the one the first look found, and a connection opened
    after it is never seen. Other databases of the server are left out;
    what waits there belongs to other tests.
    """
    waiting = text(
        "SELECT count(*) FROM pg_stat_activity"
        " WHERE datname = current_database() AND wait_event_type = 'Lock'"
    )
    for _ in range(200):
        found = session.scalar(waiting)
        session.rollback()
        if found:
            return
        threading.Event().wait(0.02)
    raise AssertionError("nothing is waiting for a lock")


def test_cancel_waits_for_a_completion_and_then_refuses(
    committed: sessionmaker[Session],
) -> None:
    with committed() as session:
        report = make_report(session)
        session.commit()
    held = committed_claim(committed, kind=JobKind.EXTRACTION, report_id=report.id)

    def cancel():
        with committed() as session:
            queue.cancel(session, held.job_id, actor="ltdb_op")
            session.commit()

    with committed() as worker, committed() as watcher:
        job = queue.fence(worker, held)
        queue.succeed(worker, job, queue.Outcome(next_job=queue.NextJob(JobKind.NORMALIZATION)), {})
        worker.flush()
        thread, result = in_thread(cancel)
        wait_until_blocked(watcher)
        worker.commit()
        thread.join()
        assert isinstance(result["error"], queue.JobConflict)
        rows = watcher.execute(select(Job.kind, Job.state).order_by(Job.id)).all()
        assert rows == [("extraction", "succeeded"), ("normalization", "queued")]
        assert watcher.get(Report, report.id).state == "enriching"
        assert watcher.scalars(select(AuditLog)).all() == []


def test_a_completion_after_a_cancel_stores_nothing(committed: sessionmaker[Session]) -> None:
    with committed() as session:
        report = make_report(session)
        session.commit()
    held = committed_claim(committed, kind=JobKind.EXTRACTION, report_id=report.id)
    with committed() as operator:
        queue.cancel(operator, held.job_id, actor="ltdb_op")
        operator.commit()
    with committed() as worker:
        assert queue.heartbeat(worker, held) is False
        with pytest.raises(queue.LeaseLost):
            queue.fence(worker, held)
        worker.rollback()
        assert worker.get(Job, held.job_id).state == "cancelled"
        assert worker.get(Report, report.id).state == "failed"


def test_waits_for_a_lock_are_bounded(committed: sessionmaker[Session]) -> None:
    held = committed_claim(committed)
    with committed() as holder, committed() as waiter:
        queue.fence(holder, held)
        queue.bound_waits(waiter, 0.2)
        with pytest.raises(OperationalError, match="lock timeout"):
            queue.heartbeat(waiter, held)
        waiter.rollback()


# Cancel and retry


def audit_rows(session: Session) -> list[tuple[str, str, int | None, dict | None]]:
    rows = session.scalars(select(AuditLog).order_by(AuditLog.id)).all()
    return [(row.key_prefix, row.action, row.target_id, row.detail) for row in rows]


def test_cancel(session: Session) -> None:
    report = make_report(session)
    queued = queue.enqueue(session, kind=JobKind.ATTACK_IMPORT)
    held = running(session, JobKind.EXTRACTION, report_id=report.id)

    assert queue.cancel(session, 999_999, actor="ltdb_op") is None
    assert queue.cancel(session, queued.id, actor="ltdb_op").state == "cancelled"
    job = queue.cancel(session, held.job_id, actor="ltdb_op")
    session.flush()
    session.refresh(job)
    assert (job.state, job.finished_at is not None) == ("cancelled", True)
    assert session.get(Report, report.id).state == "failed"
    assert audit_rows(session) == [
        ("ltdb_op", "job.cancel", queued.id, {"kind": "attack_import", "was": "queued"}),
        ("ltdb_op", "job.cancel", held.job_id, {"kind": "extraction", "was": "running"}),
    ]

    # Again: no change and no second audit row.
    assert queue.cancel(session, held.job_id, actor="ltdb_op").state == "cancelled"
    assert len(audit_rows(session)) == 2

    done = running(session)
    queue.succeed(session, queue.fence(session, done), queue.Outcome(), {})
    session.flush()
    with pytest.raises(queue.JobConflict, match="already finished"):
        queue.cancel(session, done.job_id, actor="ltdb_op")


def failed_job(session: Session, kind: JobKind, report: Report | None, **options) -> Job:
    held = running(session, kind, report_id=report.id if report else None, **options)
    queue.fail(session, queue.fence(session, held), FailureCode.INTERNAL)
    session.flush()
    return session.get(Job, held.job_id)


def test_retry_queues_a_copy_and_restores_the_report(session: Session) -> None:
    report = make_report(session)
    old = failed_job(session, JobKind.TECHNIQUE_MAPPING, report, payload={"extraction_id": 3})
    assert session.get(Report, report.id).state == "failed"

    new = queue.retry(session, old.id, actor="ltdb_op")
    session.flush()
    session.refresh(new)
    assert new.id != old.id
    assert (new.kind, new.state, new.attempts) == ("technique_mapping", "queued", 0)
    assert (new.payload, new.report_id) == ({"extraction_id": 3}, report.id)
    assert new.created_by_key_prefix == "ltdb_op"
    assert reload(session, old.id).state == "failed"
    assert session.get(Report, report.id).state == "enriching"
    assert audit_rows(session) == [
        ("ltdb_op", "job.retry", new.id, {"kind": "technique_mapping", "retry_of": old.id})
    ]

    # The old job is no longer the report's latest, and the new one is active.
    with pytest.raises(queue.JobConflict, match="newer job"):
        queue.retry(session, old.id, actor="ltdb_op")
    with pytest.raises(queue.JobConflict, match="failed or cancelled"):
        queue.retry(session, new.id, actor="ltdb_op")
    assert queue.retry(session, 999_999, actor="ltdb_op") is None


@pytest.mark.parametrize(
    ("kind", "state"),
    [
        (JobKind.INGEST, ReportState.INGESTING),
        (JobKind.FIGURE_CAPTURE, ReportState.CAPTURING_FIGURES),
        (JobKind.INDEXING, ReportState.ENRICHING),
    ],
)
def test_retry_returns_a_failed_report_to_the_state_of_its_stage(
    session: Session, kind: JobKind, state: ReportState
) -> None:
    report = make_report(session)
    old = failed_job(session, kind, report)
    queue.retry(session, old.id, actor="ltdb_op")
    session.flush()
    assert session.get(Report, report.id).state == state


def test_retry_respects_the_report(session: Session) -> None:
    # Unconfirmed text: only ingest can run again.
    unconfirmed = make_report(session, ReportState.INGESTING)
    old = failed_job(session, JobKind.EXTRACTION, unconfirmed)
    with pytest.raises(queue.JobConflict, match="not confirmed"):
        queue.retry(session, old.id, actor="ltdb_op")
    assert session.get(Report, unconfirmed.id).state == "failed"

    # A ready report stays ready through a failed job and its retry.
    ready = make_report(session, ReportState.READY)
    old = failed_job(session, JobKind.TECHNIQUE_MAPPING, ready)
    queue.retry(session, old.id, actor="ltdb_op")
    session.flush()
    assert session.get(Report, ready.id).state == "ready"

    # A report that has moved on is not waiting on its old job.
    moved = make_report(session)
    old = failed_job(session, JobKind.EXTRACTION, moved)
    moved.state = ReportState.AWAITING_FIGURE_SELECTION
    session.flush()
    with pytest.raises(queue.JobConflict, match="not waiting"):
        queue.retry(session, old.id, actor="ltdb_op")


def test_retry_of_a_job_without_a_report(session: Session) -> None:
    first = failed_job(session, JobKind.ATTACK_IMPORT, None, payload={"version": "16.1"})
    second = queue.enqueue(session, kind=JobKind.ATTACK_IMPORT)
    queue.cancel(session, second.id, actor="ltdb_op")
    # Not limited to the latest: these jobs do not belong to one report.
    new = queue.retry(session, first.id, actor="ltdb_op")
    assert (new.kind, new.payload) == ("attack_import", {"version": "16.1"})
    assert queue.retry(session, second.id, actor="ltdb_op").id != new.id
