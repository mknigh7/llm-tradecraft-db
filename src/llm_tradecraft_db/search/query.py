"""The search query flow (design 7.2, 7.3): filters pick the reports,
full-text and vector queries rank the units inside them, the ranks are
fused, and the result is a list of reports with the passages that matched.

Only reports with an active extraction are searched, and of their evidence
only what belongs to that extraction.
"""

import re
from collections.abc import Iterable
from dataclasses import dataclass, field, replace
from datetime import date
from typing import Any

from sqlalchemy import (
    ColumnElement,
    Date,
    Select,
    and_,
    cast,
    exists,
    func,
    literal,
    literal_column,
    or_,
    select,
    text,
)
from sqlalchemy.dialects.postgresql import TSQUERY
from sqlalchemy.orm import Session

from llm_tradecraft_db import targets
from llm_tradecraft_db.db.enums import (
    EntityKind,
    FigureRelevance,
    MentionStatus,
    TargetKind,
    TechnicalDetailKind,
)
from llm_tradecraft_db.db.models import (
    AttackVersion,
    AttributionRun,
    Behavior,
    BehaviorMention,
    BehaviorSource,
    BehaviorTechnique,
    Cluster,
    Embedding,
    Entity,
    EntityAlias,
    EntityMention,
    Figure,
    Report,
    ReportEntity,
    ReportSection,
    ReportTag,
    Tag,
    Target,
    TargetingRun,
    TargetMention,
    TechnicalDetail,
    Technique,
)

# Reports returned at most, and the constant of reciprocal rank
# fusion: a unit at rank r in a list adds 1 / (RRF_K + r) to its score.
LIST_SIZE = 50
RRF_K = 60
# A report's score is the sum of its best units, and those are its snippets.
# No more units of one report than that take a place in a list, so that a
# long report cannot fill a list and keep other reports out of it.
SNIPPETS = 3
# Units read at a time, best first, to fill one list.
UNITS_READ = 500
MAX_SNIPPET_CHARACTERS = 500
# The most of a section a snippet is cut from.
MAX_HEADLINE_SOURCE = 8000
HEADLINE = 'MaxWords=50, MinWords=20, StartSel="", StopSel=""'
# Names listed on a hit.
MAX_LISTED = 50
# Values of one filter listed for a picker.
MAX_VALUES_LISTED = 1000
# Names offered in place of one that no report is linked to.
MAX_SIMILAR = 5
TOOL_KINDS = (EntityKind.TOOL, EntityKind.MALWARE)
COMMAND_KINDS = (TechnicalDetailKind.COMMAND_LINE, TechnicalDetailKind.SCRIPT)


@dataclass(frozen=True)
class Filters:
    """Every filter is on the report, and all of them must hold (7.3).
    Within a list, every value must match too."""

    # (key, value); a value of None matches the key with any value or none.
    tags: list[tuple[str, str | None]] = field(default_factory=list)
    actors: list[str] = field(default_factory=list)
    tools: list[str] = field(default_factory=list)
    techniques: list[str] = field(default_factory=list)
    platforms: list[str] = field(default_factory=list)
    # Who the report says was attacked (6.11): sectors of the fixed list,
    # and country codes or regions. Checked by the caller (`targets`).
    sectors: list[str] = field(default_factory=list)
    locations: list[str] = field(default_factory=list)
    publisher: str | None = None
    published_from: date | None = None
    published_to: date | None = None
    cluster_id: int | None = None
    verified: bool | None = None
    # Whether `actors` and `tools` also match a report that only names
    # them, with no behavior of theirs (`belongs`).
    mentions: bool = False


@dataclass(frozen=True)
class QueryVector:
    vector: list[float]
    # The model that made it; only that model's vectors are compared.
    model_id: str


@dataclass
class Snippet:
    kind: str  # section, behavior, technical_detail, figure, or mention
    id: int
    text: str
    heading: str | None = None
    detail_kind: str | None = None
    start_line: int | None = None
    end_line: int | None = None
    figure_id: int | None = None
    # The number the figure is cited with: F3 is 3.
    figure_ordinal: int | None = None
    # For a behavior: the number it is cited with (B17 is 17), which counts
    # within the extraction named beside it.
    behavior_ordinal: int | None = None
    extraction_id: int | None = None


@dataclass
class Hit:
    report: Report
    quality: float
    score: float | None
    snippets: list[Snippet]
    # With a query, how much of it the report holds in words: `all` when
    # one unit holds every word, `some` when a unit holds at least one,
    # `none` when the report was found by meaning alone.
    words: str | None = None
    cluster_name: str | None = None
    actors: list[str] = field(default_factory=list)
    techniques: list[str] = field(default_factory=list)
    # Who the report says was attacked, as values of the fixed lists.
    sectors: list[str] = field(default_factory=list)
    locations: list[str] = field(default_factory=list)
    counts: dict[str, int] = field(default_factory=dict)


@dataclass(frozen=True)
class Unmatched:
    """A filter value that no searched report matches, even alone."""

    filter: str  # the filter's name in a request: actors, tools, ...
    value: str  # as given; a tag as `key` or `key=value`
    # For an actor or a tool: names that reports are linked to and that
    # have the value in them.
    similar: list[str] = field(default_factory=list)
    # For an actor or a tool: the database has it under this name or
    # alias, and no searched report is linked to it.
    known: bool = False
    # For an actor or a tool: searched reports name it, and none has a
    # behavior of it. With `mentions` they would match.
    mentioned: bool = False


@dataclass(frozen=True)
class Found:
    hits: list[Hit]
    # Reports that matched and were left out by the quality threshold.
    below_quality: int
    # Reports that passed the threshold and were cut off by the limit.
    has_more: bool = False
    # Filled in only when no report matched at all.
    unmatched: list[Unmatched] = field(default_factory=list)


QUALITY = func.coalesce(Report.quality_override, Report.quality_score, 0.0)
PUBLISHED = func.coalesce(Report.published_on, cast(Report.ingested_at, Date))


def linked(kinds: tuple[str, ...]) -> list[ColumnElement[bool]]:
    """An entity of these kinds linked to the report: by a mention of the
    active extraction, or directly by an operator."""
    of_active = select(EntityMention.id).where(
        EntityMention.extraction_id == Report.active_extraction_id
    )
    return [
        ReportEntity.report_id == Report.id,
        Entity.id == ReportEntity.entity_id,
        Entity.kind.in_(kinds),
        or_(ReportEntity.mention_id.is_(None), ReportEntity.mention_id.in_(of_active)),
    ]


def belongs() -> ColumnElement[bool]:
    """Beside `linked`: a behavior of the report's active extraction
    belongs to the entity, or nothing says which do. Nothing says it for a
    link an operator made by hand, and for evidence no model has
    attributed; a report is then matched by the link alone, as every
    report was before behaviors were attributed (design 6.11)."""
    named = EntityMention.__table__.alias("named")
    return or_(
        ReportEntity.mention_id.is_(None),
        # Correlated by hand: inside the filter's own EXISTS, SQLAlchemy
        # would otherwise add a second `report` to each of these.
        ~exists()
        .where(AttributionRun.extraction_id == Report.active_extraction_id)
        .correlate(Report),
        exists()
        .where(
            BehaviorMention.extraction_id == Report.active_extraction_id,
            named.c.id == BehaviorMention.mention_id,
            named.c.entity_id == Entity.id,
        )
        .correlate(Report, Entity),
    )


def _named(kinds: tuple[str, ...], name: str, mentions: bool = False) -> ColumnElement[bool]:
    return exists().where(
        *linked(kinds),
        *(() if mentions else (belongs(),)),
        EntityAlias.entity_id == Entity.id,
        func.lower(EntityAlias.alias) == func.lower(name),
    )


def has_words(column: Any, words: str) -> ColumnElement[bool]:
    """The value has these words in it, whole, in this order, and in any
    case: `Linux` is in `Linux (ESXi)` and in `Unix/Linux`, and `Java` is
    not in `JavaScript`. Platforms and publishers are written by reports
    and by a model reading them, in many forms; a filter that compared
    the whole value would find one form of them."""
    pattern = re.escape(words)
    # A word boundary only where the words begin or end with a word
    # character; elsewhere there is no boundary to find.
    if re.match(r"\w", words):
        pattern = r"\m" + pattern
    if re.search(r"\w$", words):
        pattern += r"\M"
    return column.op("~*")(pattern)


def technique_ids(session: Session, attack_id: str) -> set[str]:
    """The ID and the IDs it replaced: techniques of the current release
    whose revoked-by links lead to it, or to one of its sub-techniques
    when it is a technique. A mapping made against an older release under
    one of those matches the filter too."""
    wanted = Technique.attack_id == attack_id
    if "." not in attack_id:
        wanted = or_(wanted, Technique.attack_id.like(attack_id + ".%"))
    revoked = {
        row.id: row
        for row in session.execute(
            select(Technique.id, Technique.attack_id, Technique.revoked_by_id)
            .join(AttackVersion, AttackVersion.id == Technique.attack_version_id)
            .where(
                AttackVersion.is_current,
                or_(Technique.revoked_by_id.is_not(None), wanted),
            )
        )
    }
    targets = {
        row.id
        for row in revoked.values()
        if row.attack_id == attack_id or row.attack_id.startswith(attack_id + ".")
    }
    found = {attack_id}
    for row in revoked.values():
        seen: set[int] = set()
        at = row
        while at is not None and at.id not in seen and at.id not in targets:
            seen.add(at.id)
            at = revoked.get(at.revoked_by_id)
        if at is not None and at.id in targets:
            found.add(row.attack_id)
    return found


def _mapped(session: Session, attack_id: str) -> ColumnElement[bool]:
    matches = Technique.attack_id.in_(technique_ids(session, attack_id))
    if "." not in attack_id:
        # A technique includes its sub-techniques.
        matches = or_(matches, Technique.attack_id.like(attack_id + ".%"))
    return exists().where(
        BehaviorTechnique.extraction_id == Report.active_extraction_id,
        BehaviorTechnique.is_active,
        Technique.id == BehaviorTechnique.technique_id,
        matches,
    )


def in_sector(sector: str) -> ColumnElement[bool]:
    """A target is the sector or one named after it (`targets.sectors_within`)."""
    return and_(Target.kind == TargetKind.SECTOR, Target.value.in_(targets.sectors_within(sector)))


def in_location(location: str) -> ColumnElement[bool]:
    """A target is the country; or, for a region, the region, a region
    inside it, or a country inside it. A country does not match a target
    that names only its region: the report did not say the country."""
    if location in targets.COUNTRIES:
        return and_(Target.kind == TargetKind.COUNTRY, Target.value == location)
    regions, countries = targets.within(location)
    return or_(
        and_(Target.kind == TargetKind.REGION, Target.value.in_(regions)),
        and_(Target.kind == TargetKind.COUNTRY, Target.value.in_(countries)),
    )


def _targeted(matches: ColumnElement[bool]) -> ColumnElement[bool]:
    return exists().where(Target.extraction_id == Report.active_extraction_id, matches)


def eligible(session: Session, filters: Filters) -> Select[Any]:
    """The reports the filters allow, with their active extraction and
    effective quality. The quality threshold is applied by the caller."""
    query = select(
        Report.id.label("report_id"),
        Report.active_extraction_id.label("extraction_id"),
        QUALITY.label("quality"),
    ).where(Report.active_extraction_id.is_not(None))
    for key, value in filters.tags:
        tagged = exists().where(
            ReportTag.report_id == Report.id, Tag.id == ReportTag.tag_id, Tag.key == key
        )
        query = query.where(tagged if value is None else tagged.where(Tag.value == value))
    for name in filters.actors:
        query = query.where(_named((EntityKind.ACTOR,), name, filters.mentions))
    for name in filters.tools:
        query = query.where(_named(TOOL_KINDS, name, filters.mentions))
    for attack_id in filters.techniques:
        query = query.where(_mapped(session, attack_id))
    for platform in filters.platforms:
        query = query.where(
            exists().where(
                TechnicalDetail.extraction_id == Report.active_extraction_id,
                has_words(TechnicalDetail.platform, platform),
            )
        )
    for sector in filters.sectors:
        query = query.where(_targeted(in_sector(sector)))
    for location in filters.locations:
        query = query.where(_targeted(in_location(location)))
    if filters.publisher is not None:
        query = query.where(has_words(Report.publisher, filters.publisher))
    if filters.published_from is not None:
        query = query.where(PUBLISHED >= filters.published_from)
    if filters.published_to is not None:
        query = query.where(PUBLISHED <= filters.published_to)
    if filters.cluster_id is not None:
        query = query.where(Report.cluster_id == filters.cluster_id)
    if filters.verified is not None:
        verified = exists().where(
            Behavior.extraction_id == Report.active_extraction_id, Behavior.verified
        )
        query = query.where(verified if filters.verified else ~verified)
    return query


def _similar(session: Session, kinds: tuple[str, ...], name: str) -> list[str]:
    """Entities of these kinds that a searched report is linked to and
    whose name or alias has `name` in it."""
    return list(
        session.scalars(
            select(Entity.name)
            .where(
                exists().where(
                    EntityAlias.entity_id == Entity.id,
                    EntityAlias.alias.icontains(name, autoescape=True),
                ),
                exists().where(Report.active_extraction_id.is_not(None), *linked(kinds)),
            )
            .order_by(func.lower(Entity.name), Entity.id)
            .limit(MAX_SIMILAR)
        )
    )


def unmatched(session: Session, filters: Filters) -> list[Unmatched]:
    """The values of the list filters, the publisher, and the tags that no
    searched report matches even alone. Every filter must hold, so one
    such value leaves a search empty whatever else it asks; a caller that
    is told can drop it or look for the name in the text instead."""
    alone = Filters()
    tried: list[tuple[str, str, Filters]] = []
    for key, value in filters.tags:
        tried.append(
            (
                "tags",
                key if value is None else f"{key}={value}",
                replace(alone, tags=[(key, value)]),
            )
        )
    for name in ("actors", "tools", "techniques", "platforms", "sectors", "locations"):
        for value in getattr(filters, name):
            tried.append((name, value, replace(alone, **{name: [value]})))
    if filters.publisher is not None:
        tried.append(("publisher", filters.publisher, replace(alone, publisher=filters.publisher)))
    out = []
    for name, value, only in tried:
        only = replace(only, mentions=filters.mentions)
        if session.scalar(select(eligible(session, only).exists())):
            continue
        similar: list[str] = []
        known = mentioned = False
        if name in ("actors", "tools"):
            # Already tried with them when the search asked for mentions.
            mentioned = not filters.mentions and bool(
                session.scalar(select(eligible(session, replace(only, mentions=True)).exists()))
            )
            kinds = (EntityKind.ACTOR,) if name == "actors" else TOOL_KINDS
            similar = _similar(session, kinds, value)
            known = bool(
                session.scalar(
                    select(
                        exists().where(
                            Entity.kind.in_(kinds),
                            EntityAlias.entity_id == Entity.id,
                            func.lower(EntityAlias.alias) == func.lower(value),
                        )
                    )
                )
            )
        out.append(Unmatched(name, value, similar, known, mentioned))
    return out


# A word in capitals, of two characters or more: an acronym or a command.
CAPITALS = "^[A-Z][A-Z0-9]+$"


def _terms(config: str, words: str, every: bool = False, file: bool = False) -> ColumnElement[Any]:
    """The words as a full-text query that any one of them satisfies.
    Ranking puts the units with more of them first; requiring all would
    leave a question in plain language with no match. With `every`, all
    of them are required: for a command, a file name, or a registry key,
    where a unit with one word of several is not what was asked for.
    With `file`, a term matches a file name whose stem it is: `vssadmin`
    matches `vssadmin.exe`.

    In the `simple` configuration, without `every` or `file`, a word that
    English text search drops (`the`, `is`) is no term: unstemmed, in
    technical details and names, it would rank a unit and mark a report as
    holding the query by words that say nothing of it. With `every` it
    stays a term, so a command such as `at 23:00` is matched as written;
    with `file` too, since the terms then only mark a passage. The English
    configuration has dropped those words already, and its stems are not
    looked at again: `owned` is `own`, which English drops as a word.
    A word written in capitals is kept: `CAN` in `CAN bus` and `AT` are
    acronyms and names of commands, not the English words."""
    # Built from the lexemes the text parses to, each quoted, so nothing in
    # the words is read as an operator and a lexeme such as a URL with `&`
    # in it stays whole.
    parsed = func.to_tsvector(literal_column(f"'{config}'::regconfig"), words)
    lexeme = func.unnest(func.tsvector_to_array(parsed)).column_valued("lexeme")
    escaped = func.replace(func.replace(lexeme, "\\", "\\\\"), "'", "''")
    quoted = literal("'") + escaped + literal(".':*" if file else "'")
    joined = select(func.coalesce(func.string_agg(quoted, " & " if every else " | "), ""))
    if config == "simple" and not (every or file):
        english = func.to_tsvector(literal_column("'english'::regconfig"), lexeme)
        # The words in capitals, as the parser splits the query: `NO_PROXY`
        # is two of them, and `AT.exe` none, being one file name.
        token = func.ts_debug(literal_column("'simple'::regconfig"), words).table_valued(
            "token", "lexemes"
        )
        capitals = select(func.unnest(token.c.lexemes)).where(token.c.token.op("~")(CAPITALS))
        joined = joined.where((english != literal_column("''::tsvector")) | lexeme.in_(capitals))
    return cast(joined.scalar_subquery(), TSQUERY)


def _units(e: Any) -> dict[str, tuple[Any, str, ColumnElement[bool]]]:
    """The kinds of unit searched by words: the model, the text search
    configuration, and how a unit belongs to an eligible report."""
    return {
        "section": (ReportSection, "english", ReportSection.report_id == e.c.report_id),
        "figure": (
            Figure,
            "english",
            (Figure.report_id == e.c.report_id) & (Figure.relevance == FigureRelevance.RELEVANT),
        ),
        "behavior": (Behavior, "english", Behavior.extraction_id == e.c.extraction_id),
        "technical_detail": (
            TechnicalDetail,
            "simple",
            TechnicalDetail.extraction_id == e.c.extraction_id,
        ),
        "mention": (EntityMention, "simple", EntityMention.extraction_id == e.c.extraction_id),
    }


def _matches(
    e: Any, words: str, vector: QueryVector | None, every: bool
) -> Iterable[tuple[str, Select[Any]]]:
    """The matching units of an eligible report, for both ranking and counting."""
    in_report = _units(e)
    for kind, (model, config, joined) in in_report.items():
        terms = _terms(config, words, every)
        units = (
            select(model.id)
            .where(joined, model.search_vector.op("@@")(terms))
            .order_by(func.ts_rank_cd(model.search_vector, terms).desc(), model.id)
        )
        yield kind, units
    if vector is not None:
        for kind, model, column in (
            ("section", ReportSection, Embedding.report_section_id),
            ("behavior", Behavior, Embedding.behavior_id),
        ):
            units = (
                select(model.id)
                .join(Embedding, column == model.id)
                .where(in_report[kind][2], Embedding.model_id == vector.model_id)
                .order_by(Embedding.embedding.cosine_distance(vector.vector))
            )
            yield kind, units


def _ranked_rows(session: Session, units: Select[Any], report_id: Any) -> Iterable[tuple[int, int]]:
    """Read another batch only if the first was full but too few reports
    were represented. Skip reports already ranked, even when a single
    report has hundreds more matching passages."""
    seen: set[int] = set()
    while True:
        query = units.add_columns(report_id).limit(UNITS_READ)
        if seen:
            query = query.where(report_id.not_in(seen))
        rows = session.execute(query).all()
        yield from rows
        if len(rows) < UNITS_READ:
            return
        seen.update(row[1] for row in rows)


def _placed(kind: str, rows: Iterable[tuple[int, int]]) -> list[tuple[str, int, int, int]]:
    """Ranks the (unit ID, report ID) rows of one list, best first. Only a
    report's first `SNIPPETS` units take a place. Read one more distinct
    report than the API can return to detect truncation even at the
    maximum limit. A further unit of the report stays in
    the list at the rank of the place after it, taking none: it pushes no
    other report down, and a unit that is fourth of its report in two
    lists can still be the report's best once the lists are fused."""
    taken: dict[int, int] = {}
    places = 0
    ranked = []
    for unit_id, report_id in rows:
        if taken.get(report_id, 0) < SNIPPETS:
            taken[report_id] = taken.get(report_id, 0) + 1
            places += 1
            ranked.append((kind, unit_id, report_id, places))
            if len(taken) > LIST_SIZE:
                break
        else:
            ranked.append((kind, unit_id, report_id, places + 1))
    return ranked


def words_held(
    session: Session, allowed: Select[Any], report_ids: list[int], words: str
) -> dict[int, str]:
    """For each of the reports with a unit that holds a word of the query:
    `all` when one unit holds every word, as `every` asks of a search,
    else `some`. A report that is not in the answer holds none."""
    e = allowed.subquery("eligible")
    held: dict[int, str] = {}
    for model, config, joined in _units(e).values():
        some, every = _terms(config, words), _terms(config, words, every=True)
        rows = session.execute(
            select(e.c.report_id, func.bool_or(model.search_vector.op("@@")(every)))
            .join(e, joined)
            .where(e.c.report_id.in_(report_ids), model.search_vector.op("@@")(some))
            .group_by(e.c.report_id)
        )
        for report_id, whole in rows:
            if whole or report_id not in held:
                held[report_id] = "all" if whole else "some"
    return held


def fuse(lists: list[list[tuple[str, int, int, int]]]) -> dict[int, list[tuple[float, str, int]]]:
    """Reciprocal rank fusion. For each report, its units as (score, kind,
    ID), best first. The nearest vectors are always a list, however far
    they are, so a search with words ranks reports; it does not exclude
    any that the filters allow."""
    scores: dict[tuple[str, int], float] = {}
    report_of: dict[tuple[str, int], int] = {}
    for ranked in lists:
        for kind, unit_id, report_id, rank in ranked:
            scores[kind, unit_id] = scores.get((kind, unit_id), 0.0) + 1.0 / (RRF_K + rank)
            report_of[kind, unit_id] = report_id
    by_report: dict[int, list[tuple[float, str, int]]] = {}
    for (kind, unit_id), score in scores.items():
        by_report.setdefault(report_of[kind, unit_id], []).append((score, kind, unit_id))
    for units in by_report.values():
        # Stable: of two units with one score, the one from the earlier list
        # stays first, and the full-text lists come before the vector lists.
        units.sort(key=lambda unit: -unit[0])
    return by_report


def _cut(value: str | None) -> str:
    value = value or ""
    return value if len(value) <= MAX_SNIPPET_CHARACTERS else value[:MAX_SNIPPET_CHARACTERS] + "…"


def _snippets(session: Session, units: set[tuple[str, int]], words: str) -> dict[Any, Snippet]:
    def ids(kind: str) -> list[int]:
        return [unit_id for unit_kind, unit_id in units if unit_kind == kind]

    out: dict[Any, Snippet] = {}
    headline = func.ts_headline(
        "english",
        func.left(ReportSection.text, MAX_HEADLINE_SOURCE),
        # The column indexes a file name's stem beside it, and the text given
        # here does not have it: without the file names whose stem a word
        # is, unstemmed, `vssadmin` would not mark `vssadmin.exe` and the
        # passage would be the section's start.
        _terms("english", words).op("||")(_terms("simple", words, file=True)),
        HEADLINE,
    )
    for row in session.execute(
        select(
            ReportSection.id,
            ReportSection.heading,
            ReportSection.start_line,
            ReportSection.end_line,
            headline,
        ).where(ReportSection.id.in_(ids("section")))
    ):
        out["section", row[0]] = Snippet(
            "section", row[0], _cut(row[4]), heading=row[1], start_line=row[2], end_line=row[3]
        )
    # A behavior is cited where its first source is.
    first = (
        select(BehaviorSource.start_line, BehaviorSource.end_line, BehaviorSource.figure_id)
        .where(BehaviorSource.behavior_id == Behavior.id)
        .order_by(BehaviorSource.id)
        .limit(1)
        .lateral()
    )
    for row in session.execute(
        select(
            Behavior.id,
            Behavior.statement,
            first.c.start_line,
            first.c.end_line,
            first.c.figure_id,
            Behavior.ordinal,
            Behavior.extraction_id,
        )
        .outerjoin(first, text("true"))
        .where(Behavior.id.in_(ids("behavior")))
    ):
        out["behavior", row[0]] = Snippet(
            "behavior",
            row[0],
            _cut(row[1]),
            start_line=row[2],
            end_line=row[3],
            figure_id=row[4],
            behavior_ordinal=row[5],
            extraction_id=row[6],
        )
    for detail in session.scalars(
        select(TechnicalDetail).where(TechnicalDetail.id.in_(ids("technical_detail")))
    ):
        out["technical_detail", detail.id] = Snippet(
            "technical_detail",
            detail.id,
            _cut(detail.value),
            detail_kind=detail.kind,
            start_line=detail.start_line,
            end_line=detail.end_line,
            figure_id=detail.figure_id,
        )
    for mention in session.scalars(
        select(EntityMention).where(EntityMention.id.in_(ids("mention")))
    ):
        out["mention", mention.id] = Snippet(
            "mention",
            mention.id,
            _cut(mention.surface_text),
            detail_kind=mention.entity_kind,
            start_line=mention.start_line,
            end_line=mention.end_line,
            figure_id=mention.figure_id,
        )
    for figure in session.scalars(select(Figure).where(Figure.id.in_(ids("figure")))):
        out["figure", figure.id] = Snippet(
            "figure",
            figure.id,
            _cut(figure.description or figure.caption or figure.ocr_text),
            heading=figure.caption,
            start_line=figure.anchor_line,
            end_line=figure.anchor_line,
            figure_id=figure.id,
        )
    cited = {snippet.figure_id for snippet in out.values()} - {None}
    if cited:
        ordinals = dict(
            session.execute(select(Figure.id, Figure.ordinal).where(Figure.id.in_(cited))).all()
        )
        for snippet in out.values():
            snippet.figure_ordinal = ordinals.get(snippet.figure_id)
    return out


def actor_names(session: Session, report_ids: list[int]) -> dict[int, list[str]]:
    """The names of the actors each of these reports has behaviors of, in
    order; for a report where nothing says whose its behaviors are, of the
    actors it names (`belongs`)."""
    names: dict[int, list[str]] = {}
    if not report_ids:
        return names
    for report_id, name in session.execute(
        select(Report.id, Entity.name)
        .join(ReportEntity, ReportEntity.report_id == Report.id)
        .join(Entity, Entity.id == ReportEntity.entity_id)
        .where(Report.id.in_(report_ids), *linked((EntityKind.ACTOR,)), belongs())
        .distinct()
        .order_by(Entity.name)
    ):
        names.setdefault(report_id, []).append(name)
    return names


def describe(session: Session, hits: list[Hit]) -> None:
    """Fill in what a hit says about its report beyond the snippets."""
    by_id = {hit.report.id: hit for hit in hits}
    if not by_id:
        return
    shown = Report.id.in_(by_id)
    for report_id, names in actor_names(session, list(by_id)).items():
        by_id[report_id].actors = names
    in_cluster = {hit.report.cluster_id for hit in hits} - {None}
    if in_cluster:
        names_of = dict(
            session.execute(
                select(Cluster.id, Cluster.name).where(Cluster.id.in_(in_cluster))
            ).all()
        )
        for hit in hits:
            hit.cluster_name = names_of.get(hit.report.cluster_id)
    for report_id, attack_id in session.execute(
        select(Report.id, Technique.attack_id)
        .join(BehaviorTechnique, BehaviorTechnique.extraction_id == Report.active_extraction_id)
        .join(Technique, Technique.id == BehaviorTechnique.technique_id)
        .where(shown, BehaviorTechnique.is_active)
        .distinct()
        .order_by(Technique.attack_id)
    ):
        by_id[report_id].techniques.append(attack_id)
    for report_id, kind, value in session.execute(
        select(Report.id, Target.kind, Target.value)
        .join(Target, Target.extraction_id == Report.active_extraction_id)
        .where(shown)
        .distinct()
        .order_by(Target.value)
    ):
        hit = by_id[report_id]
        (hit.sectors if kind == TargetKind.SECTOR else hit.locations).append(value)
    counted = {
        "behaviors": select(Report.id, func.count())
        .join(Behavior, Behavior.extraction_id == Report.active_extraction_id)
        .where(shown),
        "technical_details": select(Report.id, func.count())
        .join(TechnicalDetail, TechnicalDetail.extraction_id == Report.active_extraction_id)
        .where(shown),
        "commands": select(Report.id, func.count())
        .join(TechnicalDetail, TechnicalDetail.extraction_id == Report.active_extraction_id)
        .where(shown, TechnicalDetail.kind.in_(COMMAND_KINDS)),
        "figures": select(Report.id, func.count())
        .join(Figure, Figure.report_id == Report.id)
        .where(shown, Figure.relevance == FigureRelevance.RELEVANT),
    }
    for hit in hits:
        hit.counts = dict.fromkeys(counted, 0)
        # All of them, which the list below may not hold.
        hit.counts["techniques"] = len(hit.techniques)
        del hit.actors[MAX_LISTED:], hit.techniques[MAX_LISTED:]
        del hit.sectors[MAX_LISTED:], hit.locations[MAX_LISTED:]
    for name, query in counted.items():
        for report_id, number in session.execute(query.group_by(Report.id)):
            by_id[report_id].counts[name] = number


def search(
    session: Session,
    *,
    words: str | None,
    vector: QueryVector | None,
    filters: Filters,
    min_quality: float,
    limit: int,
    all_words: bool = False,
) -> Found:
    """Reports matching the filters, ranked by how well their content
    matches `words`. Without words: every report the filters allow, newest
    first, and no snippets. With `all_words`, only reports with a unit
    that holds every word; the caller gives no vector then."""
    allowed = eligible(session, filters)
    e = allowed.subquery("eligible")
    if not words:
        below = session.scalar(select(func.count()).select_from(e).where(e.c.quality < min_quality))
        rows = session.execute(
            select(Report, e.c.quality)
            .join(e, e.c.report_id == Report.id)
            .where(e.c.quality >= min_quality)
            .order_by(PUBLISHED.desc(), Report.id.desc())
            .limit(limit + 1)
        ).all()
        hits = [Hit(report, quality, None, []) for report, quality in rows[:limit]]
        describe(session, hits)
        return Found(
            hits,
            below or 0,
            has_more=len(rows) > limit,
            unmatched=[] if rows or below else unmatched(session, filters),
        )

    matches = list(_matches(e, words, vector, all_words))
    # Count matching reports independently of the ranked lists. A hidden
    # report can match several lists but must never occupy a place in one.
    below = 0
    if min_quality > 0:
        matched = or_(*(units.order_by(None).exists() for _, units in matches))
        below = session.scalar(
            select(func.count()).select_from(e).where(e.c.quality < min_quality, matched)
        )
    if vector is not None:
        # Keep reading the index until enough rows pass the filters.
        session.execute(text("SET LOCAL hnsw.iterative_scan = strict_order"))
    lists = []
    for kind, units in matches:
        rows = _ranked_rows(session, units.where(e.c.quality >= min_quality), e.c.report_id)
        lists.append(_placed(kind, rows))
    by_report = fuse(lists)
    totals = {
        report_id: sum(score for score, _, _ in units[:SNIPPETS])
        for report_id, units in by_report.items()
    }
    rows = session.execute(
        select(Report, QUALITY).where(Report.id.in_(totals), QUALITY >= min_quality)
    ).all()
    rows.sort(key=lambda row: (-totals[row[0].id], -row[0].id))
    top = rows[:limit]
    wanted = {
        (kind, unit_id) for report, _ in top for _, kind, unit_id in by_report[report.id][:SNIPPETS]
    }
    snippets = _snippets(session, wanted, words)
    # Asked for every word, a report is found only by a unit that holds them.
    held = (
        {}
        if all_words or not top
        else words_held(session, allowed, [report.id for report, _ in top], words)
    )
    hits = [
        Hit(
            report,
            quality,
            round(totals[report.id], 6),
            [
                snippets[kind, unit_id]
                for _, kind, unit_id in by_report[report.id][:SNIPPETS]
                if (kind, unit_id) in snippets
            ],
            words="all" if all_words else held.get(report.id, "none"),
        )
        for report, quality in top
    ]
    describe(session, hits)
    return Found(
        hits,
        below,
        has_more=len(rows) > limit,
        unmatched=[] if rows or below else unmatched(session, filters),
    )


@dataclass(frozen=True)
class TechniqueCount:
    attack_id: str
    # As the current ATT&CK release has it; None for an ID it lacks.
    name: str | None
    tactics: list[str]
    reports: int
    # Clusters, and reports in no cluster, each counted once.
    activities: int


@dataclass(frozen=True)
class Counted:
    techniques: list[TechniqueCount]
    # Techniques counted, of which `techniques` holds the first.
    total: int
    # Reports the filters allow at or above the quality threshold, with
    # or without a technique, and the activities they are.
    reports: int
    activities: int
    below_quality: int
    # Filled in only when the filters allow no report at all.
    unmatched: list[Unmatched] = field(default_factory=list)


def replacements(session: Session) -> dict[str, str]:
    """For each ID the current release has revoked: the ID its revoked-by
    links end at. A mapping made under an older release is counted under
    the ID that replaced its own, as the technique filter finds it."""
    rows = {
        row.id: row
        for row in session.execute(
            select(Technique.id, Technique.attack_id, Technique.revoked_by_id)
            .join(AttackVersion, AttackVersion.id == Technique.attack_version_id)
            .where(AttackVersion.is_current)
        )
    }
    out: dict[str, str] = {}
    for row in rows.values():
        if row.revoked_by_id is None:
            continue
        seen = {row.id}
        at = rows.get(row.revoked_by_id)
        while at is not None and at.revoked_by_id is not None and at.id not in seen:
            seen.add(at.id)
            at = rows.get(at.revoked_by_id)
        if at is not None and at.revoked_by_id is None:
            out[row.attack_id] = at.attack_id
    return out


def count_techniques(
    session: Session, *, filters: Filters, min_quality: float, limit: int, rollup: bool = False
) -> Counted:
    """The techniques mapped to the reports the filters allow, by how many
    of those reports each is mapped to, most first. With `rollup` a
    sub-technique counts as its technique. A report counts once for a
    technique however many of its behaviors are mapped to it."""
    e = eligible(session, filters).subquery("eligible")
    mapped = (
        select(BehaviorTechnique.extraction_id, Technique.attack_id)
        .join(Technique, Technique.id == BehaviorTechnique.technique_id)
        .where(BehaviorTechnique.is_active)
        .distinct()
        .subquery("mapped")
    )
    replaced = replacements(session)
    # One statement reads the reports and their techniques, so a report
    # published or rescored meanwhile is counted wholly or not at all.
    below: set[int] = set()
    # What a report counts as: its cluster, or itself when it has none.
    activity: dict[int, tuple[str, int]] = {}
    reports: dict[str, set[int]] = {}
    for report_id, cluster_id, quality, attack_id in session.execute(
        select(e.c.report_id, Report.cluster_id, e.c.quality, mapped.c.attack_id)
        .join(Report, Report.id == e.c.report_id)
        .outerjoin(mapped, mapped.c.extraction_id == e.c.extraction_id)
    ):
        if quality < min_quality:
            below.add(report_id)
            continue
        activity[report_id] = (
            ("cluster", cluster_id) if cluster_id is not None else ("report", report_id)
        )
        if attack_id is None:
            continue
        attack_id = replaced.get(attack_id, attack_id)
        if rollup:
            attack_id = attack_id.partition(".")[0]
        reports.setdefault(attack_id, set()).add(report_id)
    ranked = sorted(reports, key=lambda attack_id: (-len(reports[attack_id]), attack_id))
    top = ranked[:limit]
    described = {
        row.attack_id: row
        for row in session.execute(
            select(Technique.attack_id, Technique.name, Technique.tactics)
            .join(AttackVersion, AttackVersion.id == Technique.attack_version_id)
            .where(AttackVersion.is_current, Technique.attack_id.in_(top))
        )
    }
    return Counted(
        techniques=[
            TechniqueCount(
                attack_id=attack_id,
                name=described[attack_id].name if attack_id in described else None,
                tactics=list(described[attack_id].tactics) if attack_id in described else [],
                reports=len(reports[attack_id]),
                activities=len({activity[report_id] for report_id in reports[attack_id]}),
            )
            for attack_id in top
        ],
        total=len(ranked),
        reports=len(activity),
        activities=len(set(activity.values())),
        below_quality=len(below),
        unmatched=[] if activity or below else unmatched(session, filters),
    )


@dataclass(frozen=True)
class TargetValue:
    kind: str
    value: str
    name: str
    # Searched reports that state it as a target.
    reports: int


def filter_values(session: Session) -> dict[str, Any]:
    """The publishers and platforms a search can filter on: those of the
    reports that are searched. Values that differ only in case are one
    value, and the commonest spelling is listed. A filter matches every
    value that has its words in it (`has_words`), so one listed value can
    find reports listed under others too. And the sectors and locations
    that reports state as targets, by name."""

    def distinct(column: Any, *where: ColumnElement[bool]) -> list[str]:
        return list(
            session.scalars(
                select(func.mode().within_group(column))
                .where(Report.active_extraction_id.is_not(None), column.is_not(None), *where)
                .group_by(func.lower(column))
                .order_by(func.lower(column))
                .limit(MAX_VALUES_LISTED)
            )
        )

    stated: dict[str, list[TargetValue]] = {"sectors": [], "locations": []}
    for kind, value, reports in session.execute(
        select(Target.kind, Target.value, func.count(Report.id.distinct()))
        .join(Report, Report.active_extraction_id == Target.extraction_id)
        .group_by(Target.kind, Target.value)
    ):
        stated["sectors" if kind == TargetKind.SECTOR else "locations"].append(
            TargetValue(kind, value, targets.name(kind, value), reports)
        )
    for found in stated.values():
        found.sort(key=lambda item: (item.name.casefold(), item.kind))
    return {
        "publishers": distinct(Report.publisher),
        "platforms": distinct(
            TechnicalDetail.platform, TechnicalDetail.extraction_id == Report.active_extraction_id
        ),
        **stated,
    }


@dataclass(frozen=True)
class TargetCount:
    kind: str
    value: str
    name: str
    reports: int
    # Clusters, and reports in no cluster, each counted once.
    activities: int


@dataclass(frozen=True)
class TargetsCounted:
    # By kind (sector, country, region): the first `limit`, most reported first.
    targets: dict[str, list[TargetCount]]
    # By kind: how many values were counted.
    totals: dict[str, int]
    reports: int
    activities: int
    # Counted reports that no model has read for who was attacked.
    unread: int
    below_quality: int
    unmatched: list[Unmatched] = field(default_factory=list)


def _attacked_by(name: str) -> ColumnElement[bool]:
    """Beside a `Target`: the report says this actor attacked it. The
    name is an alias of the entity that a name linked to the target was
    resolved to."""
    return exists().where(
        TargetMention.target_id == Target.id,
        EntityMention.id == TargetMention.mention_id,
        EntityMention.status == MentionStatus.RESOLVED,
        Entity.id == EntityMention.entity_id,
        Entity.kind == EntityKind.ACTOR,
        EntityAlias.entity_id == Entity.id,
        func.lower(EntityAlias.alias) == func.lower(name),
    )


def count_targets(
    session: Session, *, filters: Filters, min_quality: float, limit: int, rollup: bool = False
) -> TargetsCounted:
    """The sectors, countries and regions that the reports the filters
    allow state as targets, by how many of those reports state each.

    `actors` is read differently here than in a search: a report is
    picked when it states a target of the actor, whether or not it has a
    behavior of the actor, and only the actor's targets in it are
    counted. That makes the answer the actor's targets and not those of
    every actor in its reports. With `rollup` a country also counts as
    its region and a region as the regions it is part of."""
    allowed = eligible(session, replace(filters, actors=[]))
    for name in filters.actors:
        allowed = allowed.where(_targeted(_attacked_by(name)))
    e = allowed.subquery("eligible")
    counted = Target.extraction_id == e.c.extraction_id
    if filters.actors:
        counted = and_(counted, or_(*(_attacked_by(name) for name in filters.actors)))
    read = exists().where(TargetingRun.extraction_id == e.c.extraction_id)
    below: set[int] = set()
    unread: set[int] = set()
    activity: dict[int, tuple[str, int]] = {}
    reports: dict[tuple[str, str], set[int]] = {}
    for report_id, cluster_id, quality, was_read, kind, value in session.execute(
        select(e.c.report_id, Report.cluster_id, e.c.quality, read, Target.kind, Target.value)
        .join(Report, Report.id == e.c.report_id)
        .outerjoin(Target, counted)
    ):
        if quality < min_quality:
            below.add(report_id)
            continue
        activity[report_id] = (
            ("cluster", cluster_id) if cluster_id is not None else ("report", report_id)
        )
        if not was_read:
            unread.add(report_id)
        if kind is None:
            continue
        reports.setdefault((kind, value), set()).add(report_id)
        if rollup and kind != TargetKind.SECTOR:
            home = targets.COUNTRIES[value][1] if kind == TargetKind.COUNTRY else value
            for region in targets.regions_of(home):
                reports.setdefault((TargetKind.REGION, region), set()).add(report_id)
    ranked = sorted(reports, key=lambda key: (-len(reports[key]), targets.name(*key).casefold()))
    by_kind: dict[str, list[TargetCount]] = {str(kind): [] for kind in TargetKind}
    for kind, value in ranked:
        by_kind[kind].append(
            TargetCount(
                kind=kind,
                value=value,
                name=targets.name(kind, value),
                reports=len(reports[kind, value]),
                activities=len({activity[report_id] for report_id in reports[kind, value]}),
            )
        )
    return TargetsCounted(
        targets={kind: found[:limit] for kind, found in by_kind.items()},
        totals={kind: len(found) for kind, found in by_kind.items()},
        reports=len(activity),
        activities=len(set(activity.values())),
        unread=len(unread),
        below_quality=len(below),
        unmatched=[] if activity or below else _without_targets(session, filters),
    )


def _without_targets(session: Session, filters: Filters) -> list[Unmatched]:
    """`unmatched` for the count of targets, where an actor matches by
    the targets given to it: an actor is named when no searched report
    states a target of it, whatever behaviors it has."""
    out = unmatched(session, replace(filters, actors=[]))
    for name in filters.actors:
        stated = eligible(session, Filters()).where(_targeted(_attacked_by(name)))
        if not session.scalar(select(stated.exists())):
            known = exists().where(
                Entity.kind == EntityKind.ACTOR,
                EntityAlias.entity_id == Entity.id,
                func.lower(EntityAlias.alias) == func.lower(name),
            )
            out.append(Unmatched("actors", name, known=bool(session.scalar(select(known)))))
    return out
