"""What a job kind's code looks like to the runner (design 6.9)."""

import importlib
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import Any

from pydantic import BaseModel
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.enums import JobKind
from llm_tradecraft_db.jobs.queue import Outcome

# Where the worker finds its handlers, as `module:attribute`. A path, not
# an object, because each job runs in a new process that imports it afresh.
DEFAULT_REGISTRY = "llm_tradecraft_db.jobs.registry:HANDLERS"


@dataclass
class JobContext:
    job_id: int
    kind: JobKind
    report_id: int | None
    # Counts from 1.
    attempt: int
    payload: Any
    # What the handler's `read` returned, if it has one.
    inputs: Any = None
    # Stored as the job's run metadata when this attempt ends, however it
    # ends, unless the process is killed. No report content and no secrets.
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class Handler:
    """The two halves of a job.

    `read`, if given, loads what the job needs from the database in a short
    transaction of its own that is never committed; its result is the
    context's `inputs`. `work` does everything slow or external (downloads,
    conversions, model calls) and touches no database. `store` then runs inside the
    one transaction that also marks the job succeeded, so what it writes
    exists only if the job succeeded. It must check again anything `work`
    read from the database that could have changed since. Either may raise
    `PermanentFailure` or `RetryLater`.
    """

    payload: type[BaseModel]
    work: Callable[[JobContext], Any]
    store: Callable[[Session, JobContext, Any], Outcome | None]
    read: Callable[[Session, JobContext], Any] | None = None
    # Locks to take before the job's own row is locked, such as one that
    # serializes the handler against other writers. Waiting for a lock
    # while holding the job row would block the worker's heartbeats.
    before_fence: Callable[[Session], None] | None = None
    max_attempts: int = 3
    # Wall-clock limit for one attempt, after which it is killed.
    deadline_seconds: float = 600.0
    # Address space limit of the child process, so input that makes a parser
    # allocate without bound ends that one attempt (design 6.10).
    memory_bytes: int | None = None


Registry = Mapping[JobKind, Handler]


def load_registry(path: str) -> Registry:
    module, _, attribute = path.partition(":")
    return getattr(importlib.import_module(module), attribute)
