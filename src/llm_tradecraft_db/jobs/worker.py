"""The worker: a supervisor that runs each job in a child process (design 6.9).

Run with:
    llm-tradecraft-worker

The child runs the handler and records every outcome it can classify. The
supervisor heartbeats, and kills the child when its time limit passes, when
the job is cancelled, or when the claim is lost. It records an outcome only
when the child ended without one.
"""

import argparse
import logging
import multiprocessing
import os
import resource
import signal
import socket
import sys
import threading
import time
import warnings
from collections.abc import Callable, Sequence
from multiprocessing.process import BaseProcess

from sqlalchemy import Engine
from sqlalchemy.exc import DBAPIError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool

from llm_tradecraft_db.config import Settings, get_settings
from llm_tradecraft_db.db.migrations import SchemaVersionError, require_head
from llm_tradecraft_db.db.models import Job
from llm_tradecraft_db.db.session import make_engine, make_session_factory
from llm_tradecraft_db.jobs import queue
from llm_tradecraft_db.jobs.failures import (
    FailureCode,
    PermanentFailure,
    RetryLater,
    classify,
)
from llm_tradecraft_db.jobs.handlers import (
    DEFAULT_REGISTRY,
    Handler,
    JobContext,
    Registry,
    load_registry,
)
from llm_tradecraft_db.jobs.heartbeat import Heartbeat
from llm_tradecraft_db.jobs.queue import Claim, LeaseLost
from llm_tradecraft_db.logs import describe, log_safely, quiet_library_logs

logger = logging.getLogger(__name__)

# How many stale jobs one pass looks at, and how often an outcome write is
# tried before the job is left for another pass to reclaim.
RECLAIM_BATCH = 10
RECORD_TRIES = 5

SessionFactory = Callable[[], Session]

# The database could not be used: a failed statement or connection, or no
# connection free in time.
DATABASE_ERRORS = (DBAPIError, PoolTimeoutError)


def run_claim(
    factory: SessionFactory, claim: Claim, handlers: Registry, settings: Settings
) -> None:
    """Run one claimed job to an outcome and record it. This is the child's work.

    An exception from here means no outcome could be recorded; the
    supervisor then records the crash.
    """
    handler = handlers.get(claim.kind)
    context = JobContext(
        job_id=claim.job_id,
        kind=claim.kind,
        report_id=claim.report_id,
        attempt=claim.attempts,
        payload=None,
    )
    caught: Exception | None = None
    try:
        if handler is None:
            raise PermanentFailure(FailureCode.NO_HANDLER)
        context.payload = handler.payload.model_validate(claim.payload)
        if handler.read is not None:
            # Closed without a commit: reading is all it may do.
            with factory() as session:
                context.inputs = handler.read(session, context)
        result = handler.work(context)
        # The one transaction that stores anything: results, this job's
        # success, the report's state, and the next job, or none of them.
        with factory() as session, session.begin():
            if handler.before_fence is not None:
                handler.before_fence(session)
            job = queue.fence(session, claim)
            outcome = handler.store(session, context, result) or queue.Outcome()
            queue.succeed(session, job, outcome, context.metadata)
        return
    except LeaseLost:
        return
    except Exception as error:  # noqa: BLE001  (classified below)
        caught = error
    # Outside the handler now, so nothing below carries the exception along.
    failure = classify(caught)
    if failure is not caught:
        log_safely(logger, "job %s: %s: %s", claim.job_id, failure.code, describe(caught))
    else:
        logger.warning("job %s: %s", claim.job_id, failure.code)
    del caught
    try:
        with factory() as session, session.begin():
            # If the success above did commit and only its acknowledgement
            # was lost, the job is no longer running and this writes nothing.
            job = queue.fence(session, claim)
            if isinstance(failure, RetryLater):
                queue.retry_or_fail(
                    session,
                    job,
                    failure.code,
                    max_attempts=handler.max_attempts if handler else 1,
                    delay=queue.backoff(settings, job.attempts, failure.delay),
                    metadata=context.metadata,
                )
            else:
                queue.fail(session, job, failure.code, context.metadata)
    except LeaseLost:
        return


def child_main(database_url: str, claim: Claim, registry: str, settings: Settings) -> None:
    """Entry point of the child process."""
    caught: BaseException | None = None
    try:
        # Its own process group, so the supervisor can kill it together
        # with anything it starts, and a signal sent to the supervisor's
        # group does not reach it.
        os.setsid()
        configure_logging()
        # Libraries that parse documents warn about what they find in them.
        warnings.simplefilter("ignore")
        handlers = load_registry(registry)
        limit = getattr(handlers.get(claim.kind), "memory_bytes", None)
        if limit is not None:
            # Before any document is read.
            resource.setrlimit(resource.RLIMIT_AS, (limit, limit))
        engine = make_engine(database_url, poolclass=NullPool, connect_args={"connect_timeout": 10})
        run_claim(make_session_factory(engine), claim, handlers, settings)
        return
    except BaseException as error:  # noqa: BLE001  (the last resort, by design)
        caught = error
    # Exception text never reaches the output: the default handler would print it.
    log_safely(logger, "job %s: no outcome recorded: %s", claim.job_id, describe(caught))
    sys.exit(1)


# The only loggers whose records are printed. The database libraries have
# their exception text removed (design 8.4); every other library, the
# document converters above all, can put URLs and document text in its
# messages and is not printed at all (design 6.10).
PRINTED_LOGGERS = frozenset({"llm_tradecraft_db", "sqlalchemy", "psycopg", "alembic"})


def _printed(record: logging.LogRecord) -> bool:
    return record.name.split(".")[0] in PRINTED_LOGGERS


def configure_logging() -> None:
    quiet_library_logs()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    for handler in logging.getLogger().handlers:
        handler.addFilter(_printed)


class Worker:
    def __init__(
        self,
        database_url: str,
        settings: Settings | None = None,
        registry: str = DEFAULT_REGISTRY,
    ) -> None:
        self.settings = settings or get_settings()
        self.database_url = database_url
        self.registry = registry
        self.handlers: Registry = load_registry(registry)
        self.kinds = list(self.handlers)
        self.name = f"{socket.gethostname()}:{os.getpid()}"
        self.stop = threading.Event()
        # Every statement here is short. The timeouts limit how long a
        # database that has stopped answering can hold a call up, though
        # not in every case: the last one only bounds how long sent data
        # may go unacknowledged. Heartbeats do not use this pool.
        self.engine: Engine = make_engine(
            database_url,
            pool_size=1,
            max_overflow=0,
            pool_timeout=5,
            pool_pre_ping=True,
            connect_args={
                "connect_timeout": 5,
                "options": "-c statement_timeout=30000",
                "tcp_user_timeout": 15000,
            },
        )
        self.factory: sessionmaker[Session] = make_session_factory(self.engine)
        self._processes = multiprocessing.get_context("spawn")

    def close(self) -> None:
        self.engine.dispose()

    def run_forever(self) -> None:
        logger.info("worker %s started; kinds: %s", self.name, ", ".join(self.kinds) or "none")
        while not self.stop.is_set():
            ran = False
            try:
                ran = self.run_once()
            except DATABASE_ERRORS as error:
                logger.error("database unavailable: %s", type(error).__name__)
            if not ran:
                self.stop.wait(self.settings.worker_poll_seconds)
        logger.info("worker %s stopped", self.name)

    def run_once(self) -> bool:
        """Reclaim stale jobs, then claim and run one job. False if none was run."""
        self.reclaim()
        if self.stop.is_set():
            return False
        with self.factory() as session, session.begin():
            claim = queue.claim(session, worker=self.name, kinds=self.kinds)
        if claim is None:
            return False
        # The claim is committed; from here every path ends in an outcome,
        # a release, or a lost claim.
        if self.stop.is_set():
            # Told to stop while claiming: no work is started.
            logger.info("job %s: released for shutdown, not started", claim.job_id)
            self._record(claim, lambda s, job: queue.release(s, job))
            return False
        self._supervise(claim)
        return True

    def reclaim(self) -> None:
        """Revoke the claims of jobs whose worker stopped heartbeating."""
        lease = self.settings.worker_lease_seconds
        with self.factory() as session:
            stale = queue.stale_claims(
                session, kinds=self.kinds, lease_seconds=lease, limit=RECLAIM_BATCH
            )
        for claim in stale:
            if self.stop.is_set():
                return
            try:
                with self.factory() as session, session.begin():
                    queue.bound_waits(session, self.settings.worker_lock_timeout_seconds)
                    job = queue.lock_stale(session, claim, lease_seconds=lease)
                    if job is not None:
                        logger.warning("job %s: reclaimed from %s", job.id, job.claimed_by)
                        self._retry_or_fail(session, job, FailureCode.WORKER_LOST)
            except DATABASE_ERRORS as error:
                # Usually a wait for the report's lock that timed out.
                logger.warning("job %s: not reclaimed: %s", claim.job_id, type(error).__name__)

    def _retry_or_fail(self, session: Session, job: Job, code: FailureCode) -> None:
        queue.retry_or_fail(
            session,
            job,
            code,
            max_attempts=self.handlers[job.kind].max_attempts,
            delay=queue.backoff(self.settings, job.attempts),
        )

    def _supervise(self, claim: Claim) -> None:
        handler: Handler = self.handlers[claim.kind]
        settings = self.settings
        logger.info("job %s: %s, attempt %s", claim.job_id, claim.kind, claim.attempts)
        try:
            process = self._processes.Process(
                target=child_main,
                args=(self.database_url, claim, self.registry, settings),
                name=f"job-{claim.job_id}",
            )
            process.start()
        except Exception as error:  # noqa: BLE001
            logger.error("job %s: could not start: %s", claim.job_id, type(error).__name__)
            self._record(
                claim, lambda s, job: self._retry_or_fail(s, job, FailureCode.WORKER_CRASHED)
            )
            return

        lease = Heartbeat(self.database_url, claim, settings)
        lease.start()
        started = time.monotonic()
        stop_at: float | None = None
        # Why the child is killed; None if it ends by itself.
        reason: str | None = None
        while reason is None:
            process.join(settings.worker_tick_seconds)
            if not process.is_alive():
                break
            now = time.monotonic()
            if self.stop.is_set():
                if stop_at is None:
                    # Heartbeats go on during the grace period, or the job
                    # could be reclaimed, and charged, before it is released.
                    stop_at = now + settings.worker_stop_grace_seconds
                elif now >= stop_at:
                    reason = "stop"
                    continue
            if now - started >= handler.deadline_seconds:
                reason = "timeout"
            elif lease.lost or now - lease.held_at >= settings.worker_lease_seconds:
                # Cancelled or reclaimed; or the database could not be
                # reached for a whole lease, in which case another worker
                # may hold the job by now.
                reason = "lost"

        lease.done.set()
        if reason is not None:
            _kill(process)
        process.join()
        process.close()

        if reason == "lost":
            # Nothing to write: the job is no longer this worker's.
            logger.warning("job %s: stopped, the claim is lost", claim.job_id)
        elif reason == "stop":
            logger.info("job %s: released for shutdown", claim.job_id)
            self._record(claim, lambda s, job: queue.release(s, job))
        elif reason == "timeout":
            logger.warning("job %s: killed at its time limit", claim.job_id)
            self._record(claim, lambda s, job: self._retry_or_fail(s, job, FailureCode.TIMEOUT))
        else:
            # The child normally recorded its own outcome, and this finds
            # the job no longer running and writes nothing.
            self._record(
                claim,
                lambda s, job: self._retry_or_fail(s, job, FailureCode.WORKER_CRASHED),
                crashed=True,
            )

    def _record(
        self,
        claim: Claim,
        action: Callable[[Session, Job], None],
        *,
        crashed: bool = False,
    ) -> None:
        """Write an outcome for the claim, if the job is still running under it."""
        for _ in range(RECORD_TRIES):
            try:
                with self.factory() as session, session.begin():
                    queue.bound_waits(session, self.settings.worker_lock_timeout_seconds)
                    job = queue.fence(session, claim)
                    if crashed:
                        logger.error("job %s: the child ended without an outcome", claim.job_id)
                    action(session, job)
                return
            except LeaseLost:
                return
            except DATABASE_ERRORS as error:
                # A killed child's transaction may still be rolling back.
                logger.warning(
                    "job %s: outcome not written: %s", claim.job_id, type(error).__name__
                )
                time.sleep(1)
        logger.error("job %s: outcome not written; left to be reclaimed", claim.job_id)


def _kill(process: BaseProcess) -> None:
    """Kill the child and everything in its process group."""
    if process.pid is None:
        return
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except ProcessLookupError, PermissionError:
        # It has not made its own group yet, or has already gone.
        process.kill()


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="llm-tradecraft-worker",
        description="Run queued jobs. Start more than one for more throughput.",
    )
    parser.parse_args(argv)
    caught: BaseException | None = None
    try:
        return _run()
    except BaseException as error:  # noqa: BLE001  (the last resort, by design)
        caught = error
    # An exception that got this far would be printed with its text, which
    # can hold connection details and SQL parameters. That includes an
    # interrupt before the signal handlers are in place, and a failure
    # while closing.
    log_safely(logger, "worker stopped by an error: %s", describe(caught))
    return 1


def _run() -> int:
    configure_logging()
    settings = get_settings()
    worker = Worker(settings.database_url, settings)
    try:
        # Refuse to work against a schema the code was not written for.
        require_head(worker.engine)
        for number in (signal.SIGTERM, signal.SIGINT):
            signal.signal(number, lambda *_: worker.stop.set())
        worker.run_forever()
        return 0
    except SchemaVersionError as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    finally:
        worker.close()


if __name__ == "__main__":
    sys.exit(main())
