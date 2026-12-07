"""The names policy: the text a model is asked by when it says what a
name is (design 6.4). Kept as the triage scope is: versions are only added
and the newest is the active one."""

import hashlib

from sqlalchemy import select
from sqlalchemy.orm import Session

from llm_tradecraft_db import audit
from llm_tradecraft_db.attack.loader import lock_reference_data
from llm_tradecraft_db.db.models import NamesPolicy
from llm_tradecraft_db.ingest import text as text_rules

# The policy is part of every request about a name.
MAX_POLICY_CHARACTERS = 20_000


class PolicyProblem(Exception):
    """A policy could not be stored as asked; the message is for the operator."""


def active(session: Session) -> NamesPolicy | None:
    """The policy names are decided by now: the newest row."""
    return session.scalar(select(NamesPolicy).order_by(NamesPolicy.id.desc()).limit(1))


def set_policy(session: Session, content: str, *, actor: str) -> NamesPolicy | None:
    """Make the text the active policy. None when it is the active one already."""
    content = text_rules.unify_newlines(content)
    if not content.strip():
        raise PolicyProblem("the policy is empty")
    if len(content) > MAX_POLICY_CHARACTERS:
        raise PolicyProblem(f"the policy is longer than {MAX_POLICY_CHARACTERS} characters")
    try:
        text_rules.check(content)
    except text_rules.TextError as error:
        raise PolicyProblem(f"the policy cannot be stored: {error.problem}") from None
    # The lock every decision about a name is made under. It serializes two
    # changes of the policy, so that "the newest" is one row, and it keeps
    # a decision from being stored under a policy replaced meanwhile.
    lock_reference_data(session)
    current = active(session)
    if current is not None and current.text == content:
        return None
    policy = NamesPolicy(
        text=content, sha256=hashlib.sha256(content.encode()).hexdigest(), created_by=actor
    )
    session.add(policy)
    session.flush()
    audit.record(
        session,
        actor=actor,
        action="names_policy.set",
        target_type="names_policy",
        target_id=policy.id,
        detail={"sha256": policy.sha256},
    )
    return policy
