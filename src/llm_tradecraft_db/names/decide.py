"""What becomes of a name a model answered about (design 6.4): the rules,
with no database in them.

The model answers; this decides. An answer the model was sure of is
applied when the facts read at that moment allow it. Otherwise it is held,
with the rule that stopped it, and waits for an operator as an answer the
model was not sure of does. An answer is used once: one that was applied
or held is not looked at again under the same policy.
"""

from dataclasses import dataclass

from llm_tradecraft_db.db.enums import kinds_for
from llm_tradecraft_db.names.answer import Answer, Decision, Sureness

# Why an answer the model was sure of is held, as its suggestion's `held`.
ENTITY_GONE = "entity_gone"  # `existing`: the entity was deleted since
# "Another kind" is an actor for a name taken as software, and the reverse.
# Tool and malware are one set of names: an answer may cross between them.
ENTITY_OTHER_KIND = "entity_other_kind"  # `existing`: the entity is of another kind
NEW_OTHER_KIND = "new_other_kind"  # `new`: the model says it is of another kind
NAME_UNUSABLE = "name_unusable"  # `new`: the name as written cannot be an entity's
NAME_TAKEN = "name_taken"  # `new`: an entity of some kind has the name
NAME_LISTED = "name_listed"  # `new`: the name is on the list for the kind
# Not from a rule: the stored answer cannot be read, or writing what it
# says broke a constraint of the database.
UNREADABLE = "unreadable"
FAILED = "failed"


@dataclass(frozen=True)
class Facts:
    """What is true when an answer is about to be applied."""

    # The kind the report gave the name.
    kind: str
    # The name as an entity would have it; None when it cannot be one.
    name: str | None
    # For `existing`: the kind of the entity now; None when it is gone.
    entity_kind: str | None = None
    # An entity of any kind has the name, as its name or as an alias.
    name_taken: bool = False
    # The name is on the list of names that are never an entity of the
    # kind the new entity would have.
    name_listed: bool = False
    # Entities this job has made for the report, and the most it may.
    made: int = 0
    max_new: int = 0


@dataclass(frozen=True)
class Verdict:
    apply: bool
    # Why not, for an answer that is held.
    held: str | None = None

    @property
    def later(self) -> bool:
        """Neither applied nor held: left as it is for the next run."""
        return not self.apply and self.held is None


APPLY = Verdict(apply=True)
# For an answer the model was not sure of, which only an operator acts on,
# and for one that only the number of new entities stops.
LATER = Verdict(apply=False)


def _hold(reason: str) -> Verdict:
    return Verdict(apply=False, held=reason)


def sure(answer: Answer) -> bool:
    return answer.confidence == Sureness.HIGH


def decide(answer: Answer, facts: Facts) -> Verdict:
    """What to do with an answer: apply it, hold it, or leave it."""
    if not sure(answer):
        return LATER
    if answer.decision == Decision.NOT_AN_ENTITY:
        # Of this mention alone; nothing is remembered.
        return APPLY
    if answer.decision == Decision.EXISTING:
        # It was stored only if the entity was offered for the name.
        if facts.entity_kind is None:
            return _hold(ENTITY_GONE)
        if facts.entity_kind not in kinds_for(facts.kind):
            return _hold(ENTITY_OTHER_KIND)
        return APPLY
    # A new entity has the kind the model gives the name: the report's, or
    # malware for a tool and the reverse. An actor is never software.
    if answer.kind not in kinds_for(facts.kind):
        return _hold(NEW_OTHER_KIND)
    if facts.name is None:
        return _hold(NAME_UNUSABLE)
    if facts.name_taken:
        return _hold(NAME_TAKEN)
    if facts.name_listed:
        return _hold(NAME_LISTED)
    if facts.made >= facts.max_new:
        return LATER
    return APPLY
