"""`llm-tradecraft-admin names policy`: the text a model is asked by."""

import hashlib
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from llm_tradecraft_db.db.models import AuditLog, NamesPolicy
from llm_tradecraft_db.names import policy as names_policy


def policies(session: Session) -> list[NamesPolicy]:
    session.expire_all()
    return list(session.scalars(select(NamesPolicy).order_by(NamesPolicy.id)))


def audit_rows(session: Session) -> list[tuple[str, str, int | None]]:
    rows = session.scalars(select(AuditLog).order_by(AuditLog.id))
    return [(row.key_prefix, row.action, row.target_id) for row in rows]


def test_no_policy_is_stored_until_one_is_set(run_cli, session: Session) -> None:
    assert names_policy.active(session) is None
    code, out, err = run_cli("names", "policy", "show")
    assert (code, out) == (1, "") and "names policy set FILE" in err


def test_policy_set_adds_the_active_policy(run_cli, session: Session, tmp_path: Path) -> None:
    path = tmp_path / "policy.txt"
    path.write_text("A tool is what an attacker brings.\r\nNot a tool: what is built in.\n")
    code, out, _ = run_cli("names", "policy", "set", str(path))
    (first,) = policies(session)
    assert code == 0 and f"Policy {first.id} is now active" in out
    assert first.text == "A tool is what an attacker brings.\nNot a tool: what is built in.\n"
    assert first.sha256 == hashlib.sha256(first.text.encode()).hexdigest()
    assert first.created_by == "admin-cli"
    assert audit_rows(session) == [("admin-cli", "names_policy.set", first.id)]

    code, out, _ = run_cli("names", "policy", "show")
    assert code == 0 and f"Policy {first.id}" in out and first.sha256 in out
    assert "what an attacker brings" in out
    assert run_cli("names", "policy", "show", "--text") == (0, first.text, "")

    # A second text is a second row, and the newest is the active one.
    path.write_text("A tool is a named program.\n")
    assert run_cli("names", "policy", "set", str(path))[0] == 0
    first, second = policies(session)
    assert names_policy.active(session).id == second.id > first.id
    assert first.text.startswith("A tool is what an attacker brings.")


def test_policy_set_with_the_active_text_changes_nothing(
    run_cli, session: Session, tmp_path: Path
) -> None:
    path = tmp_path / "policy.txt"
    path.write_text("A tool is a named program.\n")
    assert run_cli("names", "policy", "set", str(path))[0] == 0
    code, out, _ = run_cli("names", "policy", "set", str(path))
    assert code == 0 and "unchanged" in out
    assert len(policies(session)) == 1
    assert len(audit_rows(session)) == 1


def test_policy_set_refuses_what_cannot_be_a_policy(
    run_cli, session: Session, tmp_path: Path
) -> None:
    path = tmp_path / "policy.txt"

    path.write_text(" \n")
    code, _, err = run_cli("names", "policy", "set", str(path))
    assert code == 1 and "empty" in err

    path.write_text("x" * (names_policy.MAX_POLICY_CHARACTERS + 1))
    code, _, err = run_cli("names", "policy", "set", str(path))
    assert code == 1 and "longer than" in err

    path.write_text("A tool is \x00 a program.\n")
    code, _, err = run_cli("names", "policy", "set", str(path))
    assert code == 1 and "cannot be stored" in err

    path.write_bytes(b"\xff\xfe not text")
    code, _, err = run_cli("names", "policy", "set", str(path))
    assert code == 1 and "not UTF-8" in err

    assert policies(session) == [] and audit_rows(session) == []
