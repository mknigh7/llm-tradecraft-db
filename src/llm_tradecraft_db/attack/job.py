"""ATT&CK import as a job (design 6.9): the same import the admin command runs."""

import urllib.error
from typing import Any

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from llm_tradecraft_db.attack.bundle import VERSION_PATTERN, BundleError, Release, parse_bundle
from llm_tradecraft_db.attack.loader import (
    AttackImportError,
    import_release,
    lock_reference_data,
)
from llm_tradecraft_db.attack.source import download_bundle
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure
from llm_tradecraft_db.jobs.handlers import Handler, JobContext

# How long the import waits for another import to finish before it is
# put back in the queue.
LOCK_WAIT_SECONDS = 30.0


class ImportPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: str = Field(pattern=VERSION_PATTERN.pattern, description="For example 16.1.")
    make_current: bool | None = Field(
        default=None,
        description=(
            "Whether new mappings target this release. Left out, it becomes "
            "current only if no release is current yet."
        ),
    )


def work(context: JobContext) -> Release:
    """Download and parse the bundle. Nothing is stored here."""
    payload: ImportPayload = context.payload
    try:
        release = parse_bundle(download_bundle(payload.version))
    except urllib.error.HTTPError as error:
        if error.code == 404:
            raise PermanentFailure(FailureCode.ATTACK_RELEASE_NOT_FOUND) from None
        raise
    except BundleError:
        raise PermanentFailure(FailureCode.ATTACK_BUNDLE_INVALID) from None
    if release.version != payload.version:
        raise PermanentFailure(FailureCode.ATTACK_VERSION_MISMATCH)
    return release


def before_fence(session: Session) -> None:
    lock_reference_data(session, wait_seconds=LOCK_WAIT_SECONDS)


def store(session: Session, context: JobContext, release: Release) -> None:
    payload: ImportPayload = context.payload
    try:
        result = import_release(
            session, release, make_current=payload.make_current, job_id=context.job_id
        )
    except AttackImportError:
        # The only refusal: the release was imported since the job was queued.
        raise PermanentFailure(FailureCode.ATTACK_ALREADY_IMPORTED) from None
    summary: dict[str, Any] = {
        "version": result.version,
        "techniques": result.techniques,
        "is_current": result.is_current,
        # Names of entities and aliases: ATT&CK's, or of an entity already stored.
        "warnings": result.warnings,
    }
    if result.seed is not None:
        summary["entities_created"] = result.seed.created
        summary["entities_updated"] = result.seed.updated
        summary["aliases_added"] = result.seed.aliases_added
        summary["aliases_removed"] = result.seed.aliases_removed
    context.metadata.update(summary)


HANDLER = Handler(
    payload=ImportPayload,
    work=work,
    store=store,
    before_fence=before_fence,
    # A bundle is tens of megabytes; the download alone may take minutes.
    deadline_seconds=900.0,
)
