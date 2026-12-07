"""How a job fails: a code, whether to retry, and the fixed text stored for it.

The `error` column and the worker's log never carry text from an exception,
a URL, or a document (design 10), so every failure is one of these codes and
the message is chosen by the code alone.
"""

import http.client
import math
import urllib.error
from enum import StrEnum

from pydantic import ValidationError
from sqlalchemy.exc import DBAPIError, OperationalError


class FailureCode(StrEnum):
    INTERNAL = "internal"
    INVALID_PAYLOAD = "invalid_payload"
    NO_HANDLER = "no_handler"
    WORKER_CRASHED = "worker_crashed"
    WORKER_LOST = "worker_lost"
    TIMEOUT = "timeout"
    DATABASE = "database"
    NETWORK = "network"
    RATE_LIMITED = "rate_limited"
    ATTACK_RELEASE_NOT_FOUND = "attack_release_not_found"
    ATTACK_BUNDLE_INVALID = "attack_bundle_invalid"
    ATTACK_VERSION_MISMATCH = "attack_version_mismatch"
    ATTACK_ALREADY_IMPORTED = "attack_already_imported"
    FETCH_BLOCKED = "fetch_blocked"
    FETCH_FAILED = "fetch_failed"
    FETCH_STATUS = "fetch_status"
    TOO_LARGE = "too_large"
    UNSUPPORTED_TYPE = "unsupported_type"
    CONVERSION_FAILED = "conversion_failed"
    CONVERSION_EMPTY = "conversion_empty"
    MODEL_REJECTED = "model_rejected"
    MODEL_REFUSED = "model_refused"
    MODEL_OUTPUT_TRUNCATED = "model_output_truncated"
    MODEL_OUTPUT_INVALID = "model_output_invalid"
    REPORT_TOO_LONG = "report_too_long"
    ATTACK_NOT_IMPORTED = "attack_not_imported"
    MODEL_CHANGED = "model_changed"
    EMBEDDING_MODEL_NOT_INDEXED = "embedding_model_not_indexed"
    BRIEF_NOTHING_LINKED = "brief_nothing_linked"
    BRIEF_TOO_LARGE = "brief_too_large"
    BRIEF_INDICATOR = "brief_indicator"
    BRIEF_LINKS_CHANGED = "brief_links_changed"
    FEED_INVALID = "feed_invalid"
    TRIAGE_SCOPE_MISSING = "triage_scope_missing"
    CANCELLED = "cancelled"
    AUTO_CONFIRM_TEXT = "auto_confirm_text"
    AUTO_CONFIRM_CONFLICT = "auto_confirm_conflict"
    REVIEW_QUEUE_OFF = "review_queue_off"


MESSAGES = {
    FailureCode.INTERNAL: "The job failed with an unexpected error.",
    FailureCode.INVALID_PAYLOAD: "The job's parameters are not valid for its kind.",
    FailureCode.NO_HANDLER: "No handler is registered for this kind of job.",
    FailureCode.WORKER_CRASHED: "The worker process ended without recording a result.",
    FailureCode.WORKER_LOST: "The worker stopped reporting on the job.",
    FailureCode.TIMEOUT: "The job ran past its time limit and was stopped.",
    FailureCode.DATABASE: "The database was unavailable or busy.",
    FailureCode.NETWORK: "A network request failed.",
    FailureCode.RATE_LIMITED: "A provider asked for requests to slow down.",
    FailureCode.ATTACK_RELEASE_NOT_FOUND: "No ATT&CK release with that version was found.",
    FailureCode.ATTACK_BUNDLE_INVALID: "The downloaded ATT&CK bundle could not be used.",
    FailureCode.ATTACK_VERSION_MISMATCH: (
        "The downloaded ATT&CK bundle is a different version from the one asked for."
    ),
    FailureCode.ATTACK_ALREADY_IMPORTED: "That ATT&CK release is already imported.",
    FailureCode.FETCH_BLOCKED: (
        "The address is not one this service fetches from: only public web "
        "addresses on the standard ports are allowed."
    ),
    FailureCode.FETCH_FAILED: "The document could not be fetched from its address.",
    FailureCode.FETCH_STATUS: "The server answered the request for the document with an error.",
    FailureCode.TOO_LARGE: "The document is larger than the size limit.",
    FailureCode.UNSUPPORTED_TYPE: (
        "The document is not of a supported type: HTML, PDF, plain text, or Markdown."
    ),
    FailureCode.CONVERSION_FAILED: "The document could not be converted to text.",
    FailureCode.CONVERSION_EMPTY: (
        "The document has no text that could be extracted. A page built by "
        "JavaScript or a scanned PDF gives this result."
    ),
    FailureCode.MODEL_REJECTED: (
        "The model proxy did not accept the request. Its address, its key, "
        "the model alias, or the size of the request is wrong."
    ),
    FailureCode.MODEL_REFUSED: "The model declined to answer.",
    FailureCode.MODEL_OUTPUT_TRUNCATED: "The model's answer was cut off at the output limit.",
    FailureCode.MODEL_OUTPUT_INVALID: "The model's answer was not in the form asked for.",
    FailureCode.REPORT_TOO_LONG: "The report's text is too long to extract in one request.",
    FailureCode.ATTACK_NOT_IMPORTED: (
        "No ATT&CK release is imported, so behaviors could not be mapped. Import one and retry."
    ),
    FailureCode.MODEL_CHANGED: "The model behind the alias changed while the job was running.",
    FailureCode.EMBEDDING_MODEL_NOT_INDEXED: (
        "The embedding alias resolves to a model that is not registered. "
        "Register it (llm-tradecraft-admin embeddings register) and retry."
    ),
    FailureCode.BRIEF_NOTHING_LINKED: (
        "The campaign has no linked behavior of published evidence in the chosen reports."
    ),
    FailureCode.BRIEF_TOO_LARGE: (
        "The chosen reports have more linked behaviors than one brief is drafted "
        "from. Draft from fewer reports."
    ),
    FailureCode.BRIEF_INDICATOR: (
        "The draft contained a domain, an IP address, a URL, or an email address, "
        "which a brief must not repeat."
    ),
    FailureCode.BRIEF_LINKS_CHANGED: (
        "The campaign's links changed while the brief was drafted. Draft it again."
    ),
    FailureCode.FEED_INVALID: "The address did not answer with an RSS, Atom or RDF feed.",
    FailureCode.TRIAGE_SCOPE_MISSING: (
        "No triage scope is stored, so articles cannot be judged. Add one with "
        "`llm-tradecraft-admin feeds scope set FILE`."
    ),
    FailureCode.CANCELLED: "The job was cancelled.",
    FailureCode.AUTO_CONFIRM_TEXT: (
        "The article's text breaks the text rules, so the report was not "
        "confirmed automatically and waits for review."
    ),
    FailureCode.AUTO_CONFIRM_CONFLICT: (
        "The report could not be confirmed automatically and waits for review."
    ),
    FailureCode.REVIEW_QUEUE_OFF: (
        "The article was not confirmed automatically and nothing waits for "
        "review (FEED_REVIEW_QUEUE is off), so no report was made."
    ),
}


def error_text(code: FailureCode) -> str:
    """What the `error` column holds for a failure."""
    return f"{code.value}: {MESSAGES[code]}"


class JobFailure(Exception):
    """Base of the two outcomes a handler can raise."""

    def __init__(self, code: FailureCode) -> None:
        super().__init__(code.value)
        self.code = code


class PermanentFailure(JobFailure):
    """The job cannot succeed as it is. It fails now and is not retried."""


class RetryLater(JobFailure):
    """The job may succeed later. `delay` is a wait the other side asked for."""

    def __init__(self, code: FailureCode, delay: float | None = None) -> None:
        super().__init__(code)
        if delay is not None and not (math.isfinite(delay) and delay >= 0):
            delay = None
        self.delay = delay


def classify(error: BaseException) -> JobFailure:
    """The failure an exception stands for.

    Only what is known to be transient is retried. Anything unrecognized is
    a bug until shown otherwise, and retrying a bug helps nobody.
    """
    if isinstance(error, JobFailure):
        return error
    if isinstance(error, ValidationError):
        return PermanentFailure(FailureCode.INVALID_PAYLOAD)
    # Lost connections, deadlocks, and lock or statement timeouts. Not every
    # database error: a constraint violation is a bug.
    if isinstance(error, OperationalError) or (
        isinstance(error, DBAPIError) and error.connection_invalidated
    ):
        return RetryLater(FailureCode.DATABASE)
    if isinstance(error, urllib.error.HTTPError):
        if error.code == 429:
            return RetryLater(FailureCode.RATE_LIMITED, _retry_after(error))
        if error.code >= 500:
            return RetryLater(FailureCode.NETWORK)
        return PermanentFailure(FailureCode.INTERNAL)
    if isinstance(
        error, (urllib.error.URLError, http.client.HTTPException, ConnectionError, TimeoutError)
    ):
        return RetryLater(FailureCode.NETWORK)
    return PermanentFailure(FailureCode.INTERNAL)


def _retry_after(error: urllib.error.HTTPError) -> float | None:
    try:
        return float(error.headers.get("Retry-After", ""))
    except TypeError, ValueError:
        return None
