"""One more try for a request a model declined (design 6.11).

A provider's safeguards decline some of the requests for one and the same
report and answer the others. So the first refusal of a job queues it
again, with the usual wait, and a refusal straight after a refusal fails
it. This stays within the attempts a handler allows: a refusal on the last
one fails the job.
"""

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.models import Job
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure, RetryLater, error_text
from llm_tradecraft_db.llm import client


def refused_before(session: Session, job_id: int) -> bool:
    """Whether the job's last attempt ended with the model declining.

    A job that is queued again keeps the error of the attempt that queued
    it, and nothing clears it before the next attempt reads its inputs.
    """
    previous = session.scalar(select(Job.error).where(Job.id == job_id))
    return previous == error_text(FailureCode.MODEL_REFUSED)


def complete(*, refused_before: bool, **call: Any) -> client.Completion:
    """`client.complete`, with a first refusal turned into a retry."""
    try:
        return client.complete(**call)
    except PermanentFailure as failure:
        if failure.code == FailureCode.MODEL_REFUSED and not refused_before:
            raise RetryLater(FailureCode.MODEL_REFUSED) from None
        raise
