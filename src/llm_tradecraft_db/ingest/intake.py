"""Creating a report from a request, once per idempotency key (design 6.10)."""

import hashlib
import json
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from llm_tradecraft_db import audit
from llm_tradecraft_db.db.enums import JobKind
from llm_tradecraft_db.db.models import Job, Report, RequestReceipt
from llm_tradecraft_db.jobs import queue

RECEIPT_CONSTRAINT = "uq_request_receipt_key"


class KeyReused(Exception):
    """The idempotency key was already used for a different request."""


class ReceiptGone(Exception):
    """A request with this key was in progress and its result is no longer there."""


@dataclass(frozen=True)
class Submission:
    report: Report
    job: Job
    # True when an earlier request with the same key created them.
    replayed: bool


def request_hash(operation: str, fields: dict[str, Any]) -> str:
    """A hash of a validated request in one fixed form, so that field order
    and omitted defaults are not differences."""
    canonical = json.dumps(
        {"operation": operation, "fields": fields},
        sort_keys=True,
        separators=(",", ":"),
        default=str,
    )
    return hashlib.sha256(canonical.encode()).hexdigest()


def _replay(
    session: Session, prefix: str, operation: str, key: str, hashed: str
) -> Submission | None:
    receipt = session.scalar(
        select(RequestReceipt).where(
            RequestReceipt.key_prefix == prefix,
            RequestReceipt.operation == operation,
            RequestReceipt.idempotency_key == key,
        )
    )
    if receipt is None:
        return None
    if receipt.request_hash != hashed:
        raise KeyReused
    report = session.get(Report, receipt.report_id)
    job = session.get(Job, receipt.job_id)
    if report is None or job is None:
        return None
    return Submission(report=report, job=job, replayed=True)


def create(
    session: Session,
    *,
    actor: str,
    operation: str,
    build: Callable[[Session], Report],
    detail: dict[str, Any],
) -> tuple[Report, Job]:
    """Add a report, its ingest job and their audit row. Does not commit."""
    report = build(session)
    report.created_by_key_prefix = actor
    session.add(report)
    session.flush()
    job = queue.enqueue(session, kind=JobKind.INGEST, report_id=report.id, created_by=actor)
    audit.record(
        session,
        actor=actor,
        action=f"report.{operation}",
        target_type="report",
        target_id=report.id,
        detail={**detail, "job_id": job.id},
    )
    return report, job


def submit(
    session: Session,
    *,
    actor: str,
    operation: str,
    key: str | None,
    fields: dict[str, Any],
    build: Callable[[Session], Report],
    detail: dict[str, Any],
) -> Submission:
    """Create a report and its ingest job, and commit.

    `build` adds the report (and an upload's blob) to the session. With a
    key, a request already made with it is answered from its receipt
    instead. Raises KeyReused if that request was a different one.
    """
    hashed = request_hash(operation, fields)
    if key is not None and (earlier := _replay(session, actor, operation, key, hashed)):
        return earlier
    try:
        report, job = create(session, actor=actor, operation=operation, build=build, detail=detail)
        if key is not None:
            session.add(
                RequestReceipt(
                    key_prefix=actor,
                    operation=operation,
                    idempotency_key=key,
                    request_hash=hashed,
                    report_id=report.id,
                    job_id=job.id,
                )
            )
        session.commit()
    except IntegrityError as error:
        session.rollback()
        diagnostics = getattr(error.orig, "diag", None)
        if key is None or getattr(diagnostics, "constraint_name", None) != RECEIPT_CONSTRAINT:
            raise
        # A request with the same key committed first. Everything this one
        # wrote is rolled back; answer from the first one's receipt.
        earlier = _replay(session, actor, operation, key, hashed)
        if earlier is None:
            raise ReceiptGone from None
        return earlier
    return Submission(report=report, job=job, replayed=False)
