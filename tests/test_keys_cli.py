"""The admin command's key group, and the key functions it shares with the API."""

from datetime import UTC, datetime, timedelta

import pytest
from helpers import rejected
from sqlalchemy import select
from sqlalchemy.orm import Session

from llm_tradecraft_db import keys
from llm_tradecraft_db.db.enums import ApiKeyRole
from llm_tradecraft_db.db.models import ApiKey, AuditLog


def audit_rows(session: Session) -> list[tuple[str, str, int | None]]:
    rows = session.scalars(select(AuditLog).order_by(AuditLog.id))
    return [(row.key_prefix, row.action, row.target_id) for row in rows]


def test_generated_keys_have_the_documented_shape() -> None:
    prefix, key = keys.generate_key()
    scheme, clear, secret = key.split("_", 2)
    assert scheme == "ltdb" and len(clear) == 8 and int(clear, 16) >= 0
    assert prefix == f"ltdb_{clear}"
    assert len(secret) == 43  # 32 bytes in URL-safe base64
    assert keys.generate_key()[1] != key


def test_only_the_hash_of_a_key_is_stored(session: Session) -> None:
    row, key = keys.create_key(
        session, name="n", role=ApiKeyRole.READER, expires_at=None, actor="test"
    )
    assert row.key_hash == keys.hash_key(key) and len(row.key_hash) == 64
    assert key not in (row.prefix, row.key_hash, row.name)
    assert keys.find_key(session, key) is row
    # The key is hashed as presented: no trimming, no case folding.
    assert keys.find_key(session, key + " ") is None
    assert keys.find_key(session, key.upper()) is None
    assert keys.find_key(session, row.prefix) is None


def test_a_taken_prefix_is_drawn_again(session: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    first, _ = keys.create_key(
        session, name="first", role=ApiKeyRole.READER, expires_at=None, actor="test"
    )
    draws = iter([(first.prefix, f"{first.prefix}_other"), ("ltdb_0000beef", "ltdb_0000beef_x")])
    monkeypatch.setattr(keys, "generate_key", lambda: next(draws))
    second, key = keys.create_key(
        session, name="second", role=ApiKeyRole.READER, expires_at=None, actor="test"
    )
    assert (second.prefix, key) == ("ltdb_0000beef", "ltdb_0000beef_x")
    # The refused draw left no key and no audit row behind.
    assert session.scalars(select(ApiKey.name).order_by(ApiKey.id)).all() == ["first", "second"]
    assert [row[1:] for row in audit_rows(session)] == [
        ("api_key.create", first.id),
        ("api_key.create", second.id),
    ]


def test_only_a_prefix_collision_is_retried(
    session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    draws = []

    def draw() -> tuple[str, str]:
        draws.append(1)
        return "ltdb_0000beef", "ltdb_0000beef_x"

    monkeypatch.setattr(keys, "generate_key", draw)
    # A role the database refuses is not a reason to draw another prefix.
    with rejected(session, "ck_api_key_role"):
        keys.create_key(session, name="n", role="admin", expires_at=None, actor="test")
    assert len(draws) == 1


def test_key_names() -> None:
    for name in ("Ana", "feed: vendor reports", "Zoë", "x" * 200):
        assert keys.check_name(name) == name
    for name in ("", "x" * 201, "nul\x00byte", "two\nlines", "tab\there"):
        with pytest.raises(ValueError):
            keys.check_name(name)


def test_usable_means_not_revoked_and_not_expired() -> None:
    now = datetime.now(UTC)
    hour = timedelta(hours=1)
    assert keys.is_usable(ApiKey(), now)
    assert keys.is_usable(ApiKey(expires_at=now + hour), now)
    assert not keys.is_usable(ApiKey(expires_at=now), now)
    assert not keys.is_usable(ApiKey(expires_at=now - hour), now)
    assert not keys.is_usable(ApiKey(revoked_at=now + hour), now)


def test_cli_creates_lists_and_revokes(run_cli, session: Session) -> None:
    assert run_cli("key", "list") == (0, "No API keys exist.\n", "")

    code, out, err = run_cli("key", "create", "--name", "Ana", "--role", "operator")
    assert code == 0
    key = out.strip()
    row = keys.find_key(session, key)
    assert row is not None and (row.name, row.role, row.expires_at) == ("Ana", "operator", None)
    # Only the key goes to standard output, so it can be captured cleanly.
    assert out == f"{key}\n" and row.prefix in err and key not in err
    assert audit_rows(session) == [("admin-cli", "api_key.create", row.id)]

    code, out, _ = run_cli(
        "key", "create", "--name", "feed", "--role", "submitter", "--expires-in-days", "30"
    )
    feed = keys.find_key(session, out.strip())
    assert timedelta(days=29) < feed.expires_at - datetime.now(UTC) <= timedelta(days=30)

    code, out, _ = run_cli("key", "list")
    lines = out.splitlines()
    assert lines[0].split() == [row.prefix, "operator", "active", "Ana"]
    assert lines[1].startswith(f"{feed.prefix}  submitter  active until ")
    assert key not in out and row.key_hash not in out

    assert run_cli("key", "revoke", row.prefix) == (0, f"Revoked {row.prefix} (Ana).\n", "")
    session.refresh(row)
    assert not keys.is_usable(row)
    assert run_cli("key", "revoke", row.prefix)[1] == f"{row.prefix} (Ana) was already revoked.\n"
    assert [entry[1] for entry in audit_rows(session)].count("api_key.revoke") == 1
    assert "revoked" in run_cli("key", "list")[1].splitlines()[0]


def test_cli_rejects_bad_key_arguments(run_cli) -> None:
    code, out, err = run_cli("key", "revoke", "ltdb_nosuchkey")
    assert (code, out, err) == (1, "", "error: no key has the prefix ltdb_nosuchkey\n")
    for argv in (
        ("key", "revoke", "nul\x00byte"),
        ("key", "create", "--name", "x", "--role", "admin"),
        ("key", "create", "--name", "two\nlines", "--role", "reader"),
        ("key", "create", "--name", "x", "--role", "reader", "--expires-in-days", "0"),
    ):
        with pytest.raises(SystemExit):
            run_cli(*argv)
