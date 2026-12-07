"""The model's verdict on one article (design 6.12): its shape, the schema
the model is given, and the check of what it answered.

A verdict is a proposal. What becomes of the article is decided in code
from it (`feeds/decide.py`); nothing in it is a URL, a state or a decision
that is used as given.
"""

from enum import StrEnum
from typing import Any

from pydantic import BaseModel, ConfigDict, ValidationError

from llm_tradecraft_db.db.enums import Confidence
from llm_tradecraft_db.ingest import text as text_rules

MAX_REASONS = 5
MAX_BEHAVIORS = 5
MAX_NAMES = 10
MAX_SENTENCE = 500
MAX_SUMMARY = 1000
MAX_NAME = 200


class Scope(StrEnum):
    IN_SCOPE = "in_scope"
    BORDERLINE = "borderline"
    OUT_OF_SCOPE = "out_of_scope"


class ArticleKind(StrEnum):
    PRIMARY_RESEARCH = "primary_research"
    INCIDENT_REPORT = "incident_report"
    NEWS_SUMMARY = "news_summary"
    ADVISORY = "advisory"
    MARKETING = "marketing"
    OTHER = "other"


class Verdict(BaseModel):
    model_config = ConfigDict(extra="forbid")

    scope: Scope
    confidence: Confidence
    article_kind: ArticleKind
    reasons: list[str]
    summary: str
    behaviors: list[str]
    names: list[str]


def response_schema() -> dict[str, Any]:
    """The JSON schema the model's answer must follow."""

    def choice(values: type[StrEnum]) -> dict[str, Any]:
        return {"type": "string", "enum": [value.value for value in values]}

    strings = {"type": "array", "items": {"type": "string"}}
    properties = {
        "scope": choice(Scope),
        "confidence": choice(Confidence),
        "article_kind": choice(ArticleKind),
        "reasons": strings,
        "summary": {"type": "string"},
        "behaviors": strings,
        "names": strings,
    }
    return {
        "type": "object",
        "properties": properties,
        "required": list(properties),
        "additionalProperties": False,
    }


def _line(value: str, limit: int) -> str:
    """Model text as it is stored: cleaned, on one line, cut to length."""
    return " ".join(text_rules.clean(value).split())[:limit].rstrip()


def _lines(values: list[str], count: int, limit: int) -> list[str]:
    kept = (_line(value, limit) for value in values[: count * 4])
    return [value for value in kept if value][:count]


def check(answer: object) -> Verdict | None:
    """The verdict in an answer, its text cleaned and cut; None for an
    answer that is not a verdict."""
    try:
        verdict = Verdict.model_validate(answer)
    except ValidationError:
        return None
    return verdict.model_copy(
        update={
            "reasons": _lines(verdict.reasons, MAX_REASONS, MAX_SENTENCE),
            "summary": _line(verdict.summary, MAX_SUMMARY),
            "behaviors": _lines(verdict.behaviors, MAX_BEHAVIORS, MAX_SENTENCE),
            "names": _lines(verdict.names, MAX_NAMES, MAX_NAME),
        }
    )


def stored_verdict(stored: object) -> Verdict | None:
    """A verdict as it was stored, or None if there is none.

    Verdicts are checked before they are stored, so one that does not fit
    is not worth failing a response over: it is served as none.
    """
    try:
        return None if stored is None else Verdict.model_validate(stored)
    except ValidationError:
        return None
