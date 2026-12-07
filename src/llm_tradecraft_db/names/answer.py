"""A model's answer about one name (design 6.4): its shape, the schema the
model is given, and the check of what it answered.

An answer is a proposal. What becomes of the name is decided in code from
it. It holds no name: an entity made from it has the name as the report
writes it, and the only entity it can point at is one it was offered.
"""

from collections.abc import Collection
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, ConfigDict, ValidationError

from llm_tradecraft_db.db.enums import EntityKind
from llm_tradecraft_db.ingest import text as text_rules

MAX_REASON = 300


class Decision(StrEnum):
    EXISTING = "existing"
    NEW = "new"
    NOT_AN_ENTITY = "not_an_entity"


class Sureness(StrEnum):
    HIGH = "high"
    LOW = "low"


class Answer(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Decision
    # For `existing`: the entity. None otherwise.
    entity_id: int | None
    # What the name is a name of. For `not_an_entity`, the kind it was taken as.
    kind: EntityKind
    confidence: Sureness
    reason: str


def response_schema() -> dict[str, Any]:
    """The JSON schema the model's answer must follow."""

    def choice(values: type[StrEnum]) -> dict[str, Any]:
        return {"type": "string", "enum": [value.value for value in values]}

    properties = {
        "decision": choice(Decision),
        "entity_id": {"type": ["integer", "null"]},
        "kind": choice(EntityKind),
        "confidence": choice(Sureness),
        "reason": {"type": "string"},
    }
    return {
        "type": "object",
        "properties": properties,
        "required": list(properties),
        "additionalProperties": False,
    }


def check(answer: object, offered: Collection[int]) -> Answer | None:
    """The answer in what a model wrote, its reason cleaned and cut. None
    for what is not an answer, and for an `existing` that names an entity
    the model was not offered for this name."""
    # An ID is a whole number as written, not something that reads as one.
    if not isinstance(answer, dict) or type(answer.get("entity_id")) not in (int, type(None)):
        return None
    try:
        found = Answer.model_validate(answer)
    except ValidationError:
        return None
    if found.decision == Decision.EXISTING:
        if found.entity_id not in offered:
            return None
    else:
        found = found.model_copy(update={"entity_id": None})
    reason = " ".join(text_rules.clean(found.reason).split())[:MAX_REASON].rstrip()
    return found.model_copy(update={"reason": reason})
