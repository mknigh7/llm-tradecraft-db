"""The minimal audit trail of design 10.1: which key made which write."""

from typing import Any

from sqlalchemy.orm import Session

from llm_tradecraft_db.db.models import AuditLog

# Actor recorded for writes made by `llm-tradecraft-admin`. Key prefixes
# start with `ltdb_`, so this cannot be mistaken for one.
ADMIN_CLI_ACTOR = "admin-cli"
# Actor recorded for what feed intake does with no human step: the jobs the
# tick queues, the reports triage creates, and automatic confirmation.
FEED_ACTOR = "feed-intake"
# Actor recorded for what is decided about a name from a model's answer:
# the mention, the entity made for it, and the audit rows.
NAMES_ACTOR = "name-decisions"


def record(
    session: Session,
    *,
    actor: str,
    action: str,
    target_type: str,
    target_id: int | None = None,
    detail: dict[str, Any] | None = None,
) -> None:
    """Add an audit row to the session, to be committed with the write it describes.

    `detail` must not hold keys, report content, or exception text.
    """
    session.add(
        AuditLog(
            key_prefix=actor,
            action=action,
            target_type=target_type,
            target_id=target_id,
            detail=detail,
        )
    )
