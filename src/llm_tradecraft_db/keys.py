"""API key generation, hashing, creation, and revocation (design 10.1).

Used by both the API and the admin command. Nothing here commits: the caller
commits the key change and its audit row together.
"""

import hashlib
import re
import secrets
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from llm_tradecraft_db import audit
from llm_tradecraft_db.db.enums import ApiKeyRole
from llm_tradecraft_db.db.models import ApiKey

KEY_SCHEME = "ltdb"
# What `generate_key` makes: the scheme, eight hex digits, and 32 random
# bytes in the URL-safe alphabet.
_KEY_SHAPE = re.compile(rf"{KEY_SCHEME}_[0-9a-f]{{8}}_[A-Za-z0-9_-]{{43}}")
PREFIX_ATTEMPTS = 5
NAME_MAX_LENGTH = 200


def check_name(name: str) -> str:
    """Return the name, or raise ValueError if it cannot be a key's name.

    Control characters are refused: the database cannot store a NUL, and
    the others would garble the key listing.
    """
    if not 1 <= len(name) <= NAME_MAX_LENGTH:
        raise ValueError(f"must have between 1 and {NAME_MAX_LENGTH} characters")
    if not name.isprintable():
        raise ValueError("must not contain control characters")
    return name


def generate_key() -> tuple[str, str]:
    """Return a new key's clear prefix and the whole key."""
    prefix = f"{KEY_SCHEME}_{secrets.token_hex(4)}"
    return prefix, f"{prefix}_{secrets.token_urlsafe(32)}"


def hash_key(key: str) -> str:
    """SHA-256 of the key exactly as presented, with no trimming or case folding."""
    return hashlib.sha256(key.encode()).hexdigest()


def create_key(
    session: Session,
    *,
    name: str,
    role: ApiKeyRole,
    expires_at: datetime | None,
    actor: str,
) -> tuple[ApiKey, str]:
    """Add a key and its audit row. Returns the row and the key, which is not stored.

    The caller validates `name` with `check_name`.

    Show the key to the caller only after the session has committed.
    """
    for _ in range(PREFIX_ATTEMPTS):
        prefix, key = generate_key()
        row = ApiKey(
            name=name, prefix=prefix, key_hash=hash_key(key), role=role, expires_at=expires_at
        )
        try:
            with session.begin_nested():
                session.add(row)
        except IntegrityError as error:
            constraint = getattr(getattr(error.orig, "diag", None), "constraint_name", None)
            if constraint != "uq_api_key_prefix":
                raise
            continue  # the prefix is taken; draw another
        audit.record(
            session,
            actor=actor,
            action="api_key.create",
            target_type="api_key",
            target_id=row.id,
            detail={"prefix": prefix, "role": role.value},
        )
        return row, key
    raise RuntimeError("could not generate an unused key prefix")


def revoke_key(session: Session, key: ApiKey, *, actor: str) -> bool:
    """Revoke a key. Returns False, and changes nothing, if it is already revoked."""
    if key.revoked_at is not None:
        return False
    key.revoked_at = datetime.now(UTC)
    audit.record(
        session,
        actor=actor,
        action="api_key.revoke",
        target_type="api_key",
        target_id=key.id,
        detail={"prefix": key.prefix},
    )
    return True


def is_well_formed(key: str) -> bool:
    """Whether the text could be a key made here. Costs no lookup."""
    return _KEY_SHAPE.fullmatch(key) is not None


def find_key(session: Session, key: str) -> ApiKey | None:
    """Find the row for a presented key by its hash, whatever its state."""
    return session.scalar(select(ApiKey).where(ApiKey.key_hash == hash_key(key)))


def is_usable(key: ApiKey, now: datetime | None = None) -> bool:
    now = now or datetime.now(UTC)
    return key.revoked_at is None and (key.expires_at is None or key.expires_at > now)
