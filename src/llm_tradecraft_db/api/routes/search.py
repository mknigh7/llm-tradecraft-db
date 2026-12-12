"""Search (design 7.2, 7.3, 8.1): report hits with the passages that matched."""

import re
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Request
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints

from llm_tradecraft_db.api import errors
from llm_tradecraft_db.api.deps import MAX_ID, BoundedBodyRoute, Reader, SessionDep
from llm_tradecraft_db.db.models.search import EMBEDDING_DIMENSION
from llm_tradecraft_db.jobs.failures import JobFailure
from llm_tradecraft_db.llm import client
from llm_tradecraft_db.search import query

router = APIRouter(
    tags=["search"], route_class=BoundedBodyRoute, responses=errors.responses(401, 403, 422, 429)
)

MAX_QUERY = 1000
MAX_VALUES = 20
MAX_LIMIT = query.LIST_SIZE


def _storable(value: str) -> str:
    if "\x00" in value:
        raise ValueError("must not contain a NUL character")
    return value


Name = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=200),
    AfterValidator(_storable),
]
Names = Annotated[list[Name], Field(default_factory=list, max_length=MAX_VALUES)]
AttackId = Annotated[
    str, StringConstraints(strip_whitespace=True, to_upper=True, pattern=r"^[Tt]\d{4}(\.\d{3})?$")
]


class TagFilter(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: Annotated[str, StringConstraints(pattern=r"^[a-z0-9][a-z0-9_-]*$", max_length=100)]
    value: Name | None = Field(
        default=None, description="Left out or null: the key with any value or none."
    )


class SearchFilters(BaseModel):
    """Filters are on the report, and all of them must hold. Within a list,
    every value must match."""

    model_config = ConfigDict(extra="forbid")

    tags: Annotated[list[TagFilter], Field(default_factory=list, max_length=MAX_VALUES)]
    actors: Names = Field(
        description="Names or aliases of actors, matched exactly, any case. A report "
        "matches when a behavior of it is attributed to the actor; see `mentions`."
    )
    tools: Names = Field(
        description="Names or aliases of tools or malware. A report matches when a "
        "behavior of it was done with the tool; see `mentions`."
    )
    mentions: bool = Field(
        default=False,
        description="True: `actors` and `tools` also match a report that only names "
        "the actor or the tool, in a comparison or a list, with no behavior of it. "
        "A report whose evidence no model has attributed yet, and one an operator "
        "linked to the entity by hand, match on the name either way.",
    )
    techniques: Annotated[list[AttackId], Field(default_factory=list, max_length=MAX_VALUES)] = (
        Field(description="ATT&CK IDs. A technique includes its sub-techniques.")
    )
    platforms: Names = Field(
        description="Platforms of the report's technical details. A value matches a "
        "platform that has its words in it, whole and in any case: `Linux` matches "
        "`Linux/ESXi`."
    )
    publisher: Name | None = Field(
        default=None,
        description="Matches a publisher that has these words in its name, whole and in any case.",
    )
    published_from: date | None = Field(
        default=None, description="Publish date, or ingest date when that is unknown."
    )
    published_to: date | None = None
    cluster_id: Annotated[int | None, Field(ge=1, le=MAX_ID)] = None
    verified: bool | None = Field(
        default=None,
        description="True: reports with a behavior an operator verified. False: without one.",
    )
    min_quality: Annotated[float | None, Field(ge=0, le=1)] = Field(
        default=None,
        description="Lowest quality score to return. Left out: the configured default. "
        "0 returns everything.",
    )


class SearchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    query: Annotated[str | None, StringConstraints(max_length=MAX_QUERY)] = Field(
        default=None,
        description="What to look for, in plain language or as terms. Left out or empty: "
        "every report the filters allow, newest first.",
    )
    all_words: bool = Field(
        default=False,
        description="True: only reports with a passage, a behavior, a technical detail, a "
        "figure, or a name that holds every word of the query, and nothing is matched by "
        "meaning. For a literal string such as a command or a file name. A word is a "
        "term as the text search reads it: in sections, behaviors, and figures a common "
        "English word such as `the` or `where` is no term and is not required. Without a "
        "query it changes nothing.",
    )
    filters: SearchFilters = Field(default_factory=SearchFilters)
    limit: Annotated[int, Field(ge=1, le=MAX_LIMIT)] = 10


class SnippetOut(BaseModel):
    """A passage that matched. `start_line` and `end_line` are citation
    line numbers of the report's text; `figure_id` is set when the passage
    is, or is cited to, a figure."""

    model_config = ConfigDict(from_attributes=True)

    kind: str = Field(description="section, behavior, technical_detail, figure, or mention.")
    id: int
    text: str
    heading: str | None = Field(description="A section's heading, or a figure's caption.")
    detail_kind: str | None = Field(
        description="The kind of a technical detail or of a mentioned entity."
    )
    start_line: int | None
    end_line: int | None
    figure_id: int | None
    figure_ordinal: int | None = Field(
        description="The figure's number, as `/reports/{id}/figures/{ordinal}` takes it."
    )
    behavior_ordinal: int | None = Field(
        description="For a behavior: its number in the report's evidence, cited as `B17`. "
        "`id` is what links use."
    )
    extraction_id: int | None = Field(
        description="For a behavior: the extraction its number counts within."
    )


class SummaryOut(BaseModel):
    behaviors: int
    technical_details: int
    commands: int = Field(description="Technical details that are command lines or scripts.")
    figures: int
    techniques: int = Field(
        description="ATT&CK techniques mapped to the report's behaviors: all of them, where "
        "the hit's `techniques` lists the first 50 by ID."
    )


class HitOut(BaseModel):
    id: int
    title: str | None
    publisher: str | None
    published_on: date | None
    quality: float = Field(description="The operator's override, else the computed score.")
    cluster_id: int | None
    cluster_name: str | None
    actors: list[str] = Field(
        description="The actors the report's behaviors are attributed to. For a report "
        "whose evidence no model has attributed yet: every actor it names."
    )
    techniques: list[str] = Field(
        description="ATT&CK IDs mapped to the report's behaviors, in order of ID; the first "
        "50 when there are more, and `summary.techniques` says how many there are."
    )
    summary: SummaryOut
    score: float | None = Field(description="Relative to the other hits of this search only.")
    words: Literal["all", "some", "none"] | None = Field(
        description="With a query, how much of it the report holds in words. `all`: one "
        "passage, behavior, technical detail, figure, or name holds every word, as "
        "`all_words` asks. `some`: at least one word is in the report, which can be a "
        "common one. `none`: no word is; the report is only the nearest by meaning, "
        "however far that is. Null without a query."
    )
    snippets: list[SnippetOut]


class UnmatchedOut(BaseModel):
    """A filter value that no searched report matches, even with every
    other filter and the query left out."""

    model_config = ConfigDict(from_attributes=True)

    filter: str = Field(
        description="The filter it was given in: actors, tools, techniques, platforms, "
        "publisher, or tags."
    )
    value: str = Field(description="As given; a tag as `key` or `key=value`.")
    similar: list[str] = Field(
        description="For an actor or a tool: at most five names that reports are linked "
        "to and that have the value in the name or an alias."
    )
    known: bool = Field(
        description="For an actor or a tool: the database has it under this name or alias, "
        "and no searched report is linked to it. False: the database has no entity of "
        "the filter's kind under the name. An actor's name given in `tools` is not known."
    )
    mentioned: bool = Field(
        description="For an actor or a tool: searched reports name it, and none has a "
        "behavior of it. `mentions: true` in the filters finds them."
    )


class SearchOut(BaseModel):
    results: list[HitOut]
    min_quality: float = Field(description="The threshold that was applied.")
    below_quality: int = Field(description="Matching reports the threshold left out.")
    has_more: bool = Field(
        description="Whether `limit` cut the list off. With a query, more reports rank "
        "than are returned; there is no further page, so narrow the search or raise `limit`."
    )
    semantic: bool = Field(
        description="Whether the query was also matched by meaning. False when there was "
        "no query, when `all_words` was asked for, or when the embedding model could not "
        "be reached: the results are then from matching words alone."
    )
    unmatched: list[UnmatchedOut] = Field(
        description="When no report matched at all: the values of `actors`, `tools`, "
        "`techniques`, `platforms`, `publisher`, and `tags` that match no searched report "
        "even alone. One such value leaves the search empty. A name that is not an entity "
        "can still be in the reports' text: give it as the query."
    )


_BLANK = re.compile(r"\s+")


@router.post("/search", operation_id="search")
def search(body: SearchIn, request: Request, session: SessionDep, principal: Reader) -> SearchOut:
    """Search the published reports."""
    settings = request.app.state.settings
    words = _BLANK.sub(" ", (body.query or "").replace("\x00", " ")).strip()
    vector = None
    if words and not body.all_words:
        # Before any database work, so no connection is held meanwhile.
        try:
            answer = client.embed(
                alias=settings.model_embedding,
                texts=[words],
                input_type="search_query",
                dimension=EMBEDDING_DIMENSION,
                timeout=settings.search_embedding_timeout_seconds,
                settings=settings,
            )
            vector = query.QueryVector(answer.vectors[0], answer.model_id)
        except JobFailure:
            pass  # words alone still find reports; `semantic` says so
    filters = body.filters
    min_quality = (
        settings.search_min_quality if filters.min_quality is None else filters.min_quality
    )
    found = query.search(
        session,
        words=words or None,
        vector=vector,
        filters=query.Filters(
            tags=[(tag.key, tag.value) for tag in filters.tags],
            **filters.model_dump(exclude={"tags", "min_quality"}),
        ),
        min_quality=min_quality,
        limit=body.limit,
        all_words=body.all_words,
    )
    return SearchOut(
        results=[
            HitOut(
                id=hit.report.id,
                title=hit.report.title,
                publisher=hit.report.publisher,
                published_on=hit.report.published_on,
                quality=hit.quality,
                cluster_id=hit.report.cluster_id,
                cluster_name=hit.cluster_name,
                actors=hit.actors,
                techniques=hit.techniques,
                summary=SummaryOut(**hit.counts),
                score=hit.score,
                words=hit.words,
                snippets=[SnippetOut.model_validate(snippet) for snippet in hit.snippets],
            )
            for hit in found.hits
        ],
        min_quality=min_quality,
        below_quality=found.below_quality,
        has_more=found.has_more,
        semantic=vector is not None,
        unmatched=[UnmatchedOut.model_validate(item) for item in found.unmatched],
    )


MAX_COUNTED = 200


class TechniqueCountsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    filters: SearchFilters = Field(default_factory=SearchFilters)
    rollup: bool = Field(
        default=False,
        description="True: a sub-technique counts as its technique, so `T1059.001` and "
        "`T1059.003` are both `T1059`.",
    )
    limit: Annotated[int, Field(ge=1, le=MAX_COUNTED)] = Field(
        default=20, description="How many techniques to return, the most reported first."
    )


class TechniqueCountOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    attack_id: str
    name: str | None = Field(
        description="As the current ATT&CK release names it. Null for an ID it does not have."
    )
    tactics: list[str]
    reports: int = Field(description="Counted reports with a behavior mapped to it.")
    activities: int = Field(
        description="The same, with the reports of one cluster counted once: several "
        "reports about one intrusion are one activity when an operator has clustered them."
    )


class TechniqueCountsOut(BaseModel):
    techniques: list[TechniqueCountOut] = Field(
        description="By `reports`, most first; techniques with the same number by ID."
    )
    techniques_total: int = Field(
        description="How many techniques were counted; `techniques` holds the first `limit`."
    )
    reports: int = Field(
        description="The reports counted: those the filters allow at or above the quality "
        "threshold, with or without a technique."
    )
    activities: int = Field(description="Those reports, with each cluster counted once.")
    min_quality: float = Field(description="The threshold that was applied.")
    below_quality: int = Field(description="Reports the threshold left out of the count.")
    unmatched: list[UnmatchedOut] = Field(
        description="When the filters allow no report at all: the values that match no "
        "searched report even alone, as a search gives them."
    )


@router.post("/search/techniques", operation_id="count_techniques")
def count_techniques(
    body: TechniqueCountsIn, request: Request, session: SessionDep, principal: Reader
) -> TechniqueCountsOut:
    """Count the techniques of the reports that the filters allow.

    The filters are a search's and pick the same reports; there is no query. A report
    counts once for each technique mapped to a behavior of its published evidence, whatever
    the mapping's classification and confidence, and each report counts the same. A mapping
    made under an ID that the current ATT&CK release replaced counts under the replacement.
    Nothing here says a technique was used against a sector or in a period unless the
    filters say so: `published_from` and `published_to` are the dates of the reports.
    """
    filters = body.filters
    settings = request.app.state.settings
    min_quality = (
        settings.search_min_quality if filters.min_quality is None else filters.min_quality
    )
    counted = query.count_techniques(
        session,
        filters=query.Filters(
            tags=[(tag.key, tag.value) for tag in filters.tags],
            **filters.model_dump(exclude={"tags", "min_quality"}),
        ),
        min_quality=min_quality,
        limit=body.limit,
        rollup=body.rollup,
    )
    return TechniqueCountsOut(
        techniques=[TechniqueCountOut.model_validate(item) for item in counted.techniques],
        techniques_total=counted.total,
        reports=counted.reports,
        activities=counted.activities,
        min_quality=min_quality,
        below_quality=counted.below_quality,
        unmatched=[UnmatchedOut.model_validate(item) for item in counted.unmatched],
    )


class FilterValuesOut(BaseModel):
    """Values the `publisher` and `platforms` filters match, in alphabetical
    order. A filter matches every value that has its words in it, whole and
    in any case, so `Linux` also finds the reports under `Linux/ESXi`."""

    publishers: list[str] = Field(description="Publishers of the reports that are searched.")
    platforms: list[str] = Field(description="Platforms of their technical details.")


@router.get("/search/values", operation_id="list_search_values")
def list_search_values(session: SessionDep, principal: Reader) -> FilterValuesOut:
    """The publishers and platforms in the corpus, for picking a filter value.

    Of values that differ only in case, the commonest spelling is listed. Each list holds at
    most 1,000 values.
    """
    return FilterValuesOut(**query.filter_values(session))
