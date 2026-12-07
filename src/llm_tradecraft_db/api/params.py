"""What the list and write endpoints share: paging, text filters, and the
rules for a line of text an operator types (design 8.5)."""

from typing import Annotated, Any

from fastapi import Query
from pydantic import AfterValidator, StringConstraints
from sqlalchemy import ColumnElement

from llm_tradecraft_db.api import errors
from llm_tradecraft_db.api.deps import MAX_ID

PAGE_SIZE = 50
MAX_PAGE = 200
MAX_FILTER = 200

# A list is ordered by descending ID and paged by the last ID seen.
Before = Annotated[
    int | None, Query(ge=1, le=MAX_ID, description="Only items with an ID below this one.")
]
Limit = Annotated[int, Query(ge=1, le=MAX_PAGE)]
TextFilter = Annotated[
    str | None,
    Query(
        max_length=MAX_FILTER,
        description="Only items that contain this text, ignoring case. Empty is the same as none.",
    ),
]


def checked(q: str | None) -> str | None:
    """A text filter ready to use: None when empty, refused when it cannot
    be compared."""
    if not q:
        return None
    if "\x00" in q:
        raise errors.invalid("q must not contain a NUL character.")
    return q


def contains(column: Any, q: str) -> ColumnElement[bool]:
    """A literal substring match that ignores case; `%` and `_` match themselves."""
    return column.icontains(q, autoescape=True)


def one_line(value: str | None) -> str | None:
    if value is not None and (value != value.strip() or not value.isprintable()):
        raise ValueError("must be one line of printable text without surrounding spaces")
    return value


def storable(value: str | None) -> str | None:
    if value is not None and "\x00" in value:
        raise ValueError("must not contain a NUL character")
    return value


# A name: one line, as typed.
Line = Annotated[str, StringConstraints(min_length=1, max_length=200), AfterValidator(one_line)]
# Free text of several lines.
Notes = Annotated[str, StringConstraints(min_length=1, max_length=20_000), AfterValidator(storable)]
ATTACK_ID = r"^T[0-9]{4}(\.[0-9]{3})?$"
