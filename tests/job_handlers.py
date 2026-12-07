"""Handlers for the job runner's tests.

A module of its own because each job runs in a new process, which imports
its handlers by name. What a job does is chosen by its payload.
"""

import os
import subprocess
import time
from pathlib import Path

from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.enums import JobKind, ReportState
from llm_tradecraft_db.db.models import AuditLog
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure, RetryLater
from llm_tradecraft_db.jobs.handlers import Handler, JobContext
from llm_tradecraft_db.jobs.queue import NextJob, Outcome

SECRET = "text-that-must-not-be-logged"


class Script(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: str = "ok"
    # A file the handler writes when it has started, holding the process
    # IDs of the handler and of a process it started. A waiting handler
    # finishes when the file of the same name with `.go` added exists.
    marker: str | None = None
    delay: float | None = None


def work(context: JobContext) -> str:
    script: Script = context.payload
    context.metadata["attempt"] = context.attempt
    match script.action:
        case "fail":
            raise PermanentFailure(FailureCode.ATTACK_BUNDLE_INVALID)
        case "retry":
            raise RetryLater(FailureCode.NETWORK, script.delay)
        case "bug":
            raise RuntimeError(SECRET)
        case "crash":
            os._exit(3)
        case "wait":
            # Started, and finishing only when the test says so.
            Path(script.marker).write_text("started")
            while not Path(script.marker + ".go").exists():
                time.sleep(0.02)
        case "hang":
            started = subprocess.Popen(["sleep", "60"])
            Path(script.marker).write_text(f"{os.getpid()} {started.pid}")
            time.sleep(60)
    return "result"


def store(session: Session, context: JobContext, result: str) -> Outcome | None:
    script: Script = context.payload
    # Stands in for a job's result rows.
    session.add(AuditLog(key_prefix="handler", action="stored", target_type="job"))
    session.flush()
    match script.action:
        case "store_bug":
            raise RuntimeError(SECRET)
        case "store_fail":
            raise PermanentFailure(FailureCode.ATTACK_ALREADY_IMPORTED)
        case "chain":
            return Outcome(next_job=NextJob(JobKind.NORMALIZATION, {"action": "pause"}))
        case "pause":
            return Outcome(report_state=ReportState.AWAITING_REVIEW)
    return None


HANDLERS = {
    JobKind.EMBEDDING_BACKFILL: Handler(payload=Script, work=work, store=store),
    JobKind.BRIEF_DRAFT: Handler(payload=Script, work=work, store=store, deadline_seconds=5.0),
    JobKind.EXTRACTION: Handler(payload=Script, work=work, store=store),
    JobKind.NORMALIZATION: Handler(payload=Script, work=work, store=store, max_attempts=2),
}
