"""The evidence document: what the extraction model is asked for, and the
checks that turn its answer into something that may be stored (design 6.1,
10).

The answer is a proposal. Each item is checked on its own: its text must be
storable and within limits, and every citation must point at lines the
report has or at a figure the model was shown. An item that fails is left
out and counted, so one bad citation does not cost the whole extraction.
Checking proves a citation exists, not that the statement is true of it.
"""

from dataclasses import dataclass, field
from typing import Annotated, Any

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    ValidationError,
    model_validator,
)

from llm_tradecraft_db.db.enums import (
    BehaviorClassification,
    Confidence,
    EntityKind,
    TechnicalDetailKind,
)
from llm_tradecraft_db.enrich.strings import cleaned

SCHEMA_VERSION = "evidence-1"

MAX_BEHAVIORS = 300
MAX_SOURCES = 20
MAX_DETAILS = 1000
MAX_ENTITIES = 500
MAX_NOTES = 50


def _text(limit: int):
    def check(value: str) -> str:
        value = cleaned(value, limit)
        if value is None:
            raise ValueError("empty, too long, or not storable")
        return value

    return AfterValidator(check)


Statement = Annotated[str, _text(2000)]
Note = Annotated[str, _text(1000)]
Value = Annotated[str, _text(8000)]
Short = Annotated[str, _text(200)]
# Optional text: anything unusable, an empty string included, is no value.
Maybe = Annotated[str | None, BeforeValidator(lambda value: cleaned(value, 200))]


class Item(BaseModel):
    model_config = ConfigDict(extra="ignore")


class Source(Item):
    """One citation: a range of lines, or a figure by its number."""

    start_line: int | None = None
    end_line: int | None = None
    figure: int | None = None

    @model_validator(mode="after")
    def one_location(self) -> Source:
        lines = self.start_line is not None
        if lines != (self.end_line is not None) or lines == (self.figure is not None):
            raise ValueError("a citation is one line range or one figure")
        if lines and not 1 <= self.start_line <= self.end_line:
            raise ValueError("not a line range")
        return self


class Detail(Item):
    kind: TechnicalDetailKind
    value: Value
    platform: Maybe = None
    privilege_required: Maybe = None
    source: Source


class BehaviorItem(Item):
    statement: Statement
    classification: BehaviorClassification
    confidence: Confidence
    uncertainties: list[Note] = []
    sources: list[Source]
    technical_details: list[Detail] = []


class Mention(Item):
    name: Short
    kind: EntityKind
    source: Source


class Document(Item):
    """The validated evidence document, as stored on an extraction."""

    behaviors: list[BehaviorItem] = []
    # Details the report does not tie to one behavior.
    technical_details: list[Detail] = []
    entities: list[Mention] = []
    limitations: list[Note] = []


@dataclass
class Checked:
    document: Document
    # How many items of each kind were left out.
    dropped: dict[str, int] = field(default_factory=dict)


def _source_schema() -> dict[str, Any]:
    return {
        "type": "object",
        "properties": {
            "start_line": {"type": ["integer", "null"]},
            "end_line": {"type": ["integer", "null"]},
            "figure": {"type": ["integer", "null"]},
        },
        "required": ["start_line", "end_line", "figure"],
        "additionalProperties": False,
    }


def _detail_schema() -> dict[str, Any]:
    return {
        "type": "object",
        "properties": {
            "kind": {"type": "string", "enum": [kind.value for kind in TechnicalDetailKind]},
            "value": {"type": "string"},
            "platform": {"type": ["string", "null"]},
            "privilege_required": {"type": ["string", "null"]},
            "source": _source_schema(),
        },
        "required": ["kind", "value", "platform", "privilege_required", "source"],
        "additionalProperties": False,
    }


def _strings() -> dict[str, Any]:
    return {"type": "array", "items": {"type": "string"}}


def response_schema() -> dict[str, Any]:
    """The JSON schema the model's answer must follow."""
    behavior = {
        "type": "object",
        "properties": {
            "statement": {"type": "string"},
            "classification": {
                "type": "string",
                "enum": [value.value for value in BehaviorClassification],
            },
            "confidence": {"type": "string", "enum": [value.value for value in Confidence]},
            "uncertainties": _strings(),
            "sources": {"type": "array", "items": _source_schema()},
            "technical_details": {"type": "array", "items": _detail_schema()},
        },
        "required": [
            "statement",
            "classification",
            "confidence",
            "uncertainties",
            "sources",
            "technical_details",
        ],
        "additionalProperties": False,
    }
    entity = {
        "type": "object",
        "properties": {
            "name": {"type": "string"},
            "kind": {"type": "string", "enum": [kind.value for kind in EntityKind]},
            "source": _source_schema(),
        },
        "required": ["name", "kind", "source"],
        "additionalProperties": False,
    }
    return {
        "type": "object",
        "properties": {
            "behaviors": {"type": "array", "items": behavior},
            "technical_details": {"type": "array", "items": _detail_schema()},
            "entities": {"type": "array", "items": entity},
            "limitations": _strings(),
        },
        "required": ["behaviors", "technical_details", "entities", "limitations"],
        "additionalProperties": False,
    }


class _Checker:
    def __init__(self, line_count: int, figures: frozenset[int]) -> None:
        self.line_count = line_count
        self.figures = figures
        self.dropped: dict[str, int] = {}

    def drop(self, kind: str, count: int = 1) -> None:
        if count:
            self.dropped[kind] = self.dropped.get(kind, 0) + count

    def source(self, raw: Any) -> Source | None:
        """The citation, if it is well formed and points at something real."""
        try:
            source = Source.model_validate(raw)
        except ValidationError:
            return None
        if source.figure is not None:
            return source if source.figure in self.figures else None
        return source if source.end_line <= self.line_count else None

    def items(self, raw: Any, kind: str, limit: int) -> list[Any]:
        if not isinstance(raw, list):
            return []
        self.drop(kind, max(0, len(raw) - limit))
        return raw[:limit]

    def notes(self, raw: Any) -> list[str]:
        raw = raw if isinstance(raw, list) else []
        return [note for note in (cleaned(item, 1000) for item in raw[:MAX_NOTES]) if note]

    def details(self, raw: Any, room: int) -> list[Detail]:
        kept: list[Detail] = []
        for item in self.items(raw, "technical_details", room):
            source = self.source(item.get("source")) if isinstance(item, dict) else None
            try:
                if source is None:
                    raise ValueError
                kept.append(Detail.model_validate({**item, "source": source}))
            except ValueError:
                self.drop("technical_details")
        return kept

    def behavior(self, raw: Any, room: int) -> BehaviorItem | None:
        if not isinstance(raw, dict):
            return None
        sources = [
            source
            for source in map(self.source, self.items(raw.get("sources"), "sources", MAX_SOURCES))
            if source is not None
        ]
        if not sources:
            return None  # nothing it can be checked against
        try:
            return BehaviorItem.model_validate(
                {
                    **raw,
                    "sources": sources,
                    "uncertainties": self.notes(raw.get("uncertainties")),
                    "technical_details": self.details(raw.get("technical_details"), room),
                }
            )
        except ValidationError:
            return None

    def mentions(self, raw: Any) -> list[Mention]:
        kept: list[Mention] = []
        seen: set[tuple[str, str]] = set()
        for item in self.items(raw, "entities", MAX_ENTITIES):
            source = self.source(item.get("source")) if isinstance(item, dict) else None
            try:
                if source is None:
                    raise ValueError
                mention = Mention.model_validate({**item, "source": source})
            except ValueError:
                self.drop("entities")
                continue
            # One mention of a name is enough to find and resolve it.
            key = (mention.kind, mention.name.casefold())
            if key not in seen:
                seen.add(key)
                kept.append(mention)
        return kept


def check(answer: Any, *, line_count: int, figures: frozenset[int]) -> Checked | None:
    """What may be kept of a model's answer, or None when it is not a document at all.

    `figures` are the numbers of the figures the model was shown.
    """
    if not isinstance(answer, dict) or not isinstance(answer.get("behaviors"), list):
        return None
    checker = _Checker(line_count, figures)
    behaviors: list[BehaviorItem] = []
    details = 0
    for raw in checker.items(answer["behaviors"], "behaviors", MAX_BEHAVIORS):
        behavior = checker.behavior(raw, MAX_DETAILS - details)
        if behavior is None:
            checker.drop("behaviors")
        else:
            details += len(behavior.technical_details)
            behaviors.append(behavior)
    document = Document(
        behaviors=behaviors,
        technical_details=checker.details(answer.get("technical_details"), MAX_DETAILS - details),
        entities=checker.mentions(answer.get("entities")),
        limitations=checker.notes(answer.get("limitations")),
    )
    return Checked(document=document, dropped=dict(sorted(checker.dropped.items())))
