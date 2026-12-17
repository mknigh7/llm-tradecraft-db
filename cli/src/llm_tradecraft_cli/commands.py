"""Every command, defined once. The parser, the `--help` text, and the
skill's command reference are all made from these definitions (design 8.3).

A command names one API operation. Where each argument goes (the path,
the query, or the body) is looked up in `operations.json` by the
argument's API name, so a definition cannot send what the API lacks.
"""

import re
from argparse import Namespace
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from llm_tradecraft_cli import render
from llm_tradecraft_cli.api import CliError

READER, SUBMITTER, OPERATOR = "reader", "submitter", "operator"


@dataclass(frozen=True)
class Arg:
    # `report_id` is positional; `--lines` is an option.
    name: str
    help: str
    # The API's name for it, when that differs. "" keeps it out of the
    # request: the command's `prepare` uses it.
    to: str | None = None
    kind: type = str
    # An option that can be given several times.
    many: bool = False
    # "on": present or absent. "bool": `--x` and `--no-x`.
    flag: str | None = None
    choices: tuple[str, ...] = ()
    required: bool = False
    # A positional that may be left out.
    optional: bool = False

    @property
    def positional(self) -> bool:
        return not self.name.startswith("--")

    @property
    def dest(self) -> str:
        return self.name.lstrip("-").replace("-", "_")

    @property
    def api_name(self) -> str:
        return self.dest if self.to is None else self.to


@dataclass
class Request:
    operation: str
    path: dict[str, Any] = field(default_factory=dict)
    query: dict[str, Any] = field(default_factory=dict)
    headers: dict[str, str] = field(default_factory=dict)
    body: Any = None


@dataclass(frozen=True)
class Command:
    path: tuple[str, ...]
    operation: str
    role: str
    summary: str
    args: tuple[Arg, ...] = ()
    details: str = ""
    # Changes the request after the arguments were placed in it.
    prepare: Callable[[Namespace, Request], None] | None = None
    # Gets the answer, when that takes more than the one request: it is
    # given what sends a request and returns its answer.
    fetch: Callable[[Callable[[Request], Any], Namespace, Request], Any] | None = None
    # Makes the answer compact. Left out with `--full`.
    shape: Callable[[Any], Any] = render.prune
    # Adjusts the shaped answer by what was asked.
    after: Callable[[Namespace, Any], Any] | None = None
    # Human-readable output of the shaped answer.
    show: Callable[[Any], str] = render.dump
    # Said when the answer has no content.
    done: str = "Done."

    @property
    def name(self) -> str:
        return " ".join(self.path)


# Arguments used by several commands.

REPORT = Arg("report_id", "The report's ID.", kind=int)
BEFORE = Arg("--before", "Only items with an ID below this one, to read the next page.", kind=int)
LIMIT = Arg("--limit", "How many items to return.", kind=int)
TEXT = Arg("--q", "Only items whose name contains this text, ignoring case.")
LINES = Arg(
    "--lines",
    "A line, a range, or several of them with commas between, as `120`, `120-140`, or "
    "`120-140,200`. A citation can be given as it is written: `L120-L140`.",
    to="",
)
# The most ranges of `--lines` in one command; each is a request.
MAX_RANGES = 20
_RANGE = re.compile(r"L?([0-9]+)(?:-L?([0-9]+))?")
IDEMPOTENCY = Arg(
    "--idempotency-key",
    "A key of your choosing; repeating the request with it returns the first report.",
    to="Idempotency-Key",
)
METADATA = (
    Arg("--title", "The report's title."),
    Arg("--publisher", "Who published it."),
    Arg("--published-on", "The date it was published, as 2026-03-01."),
)
CLEAR = Arg(
    "--clear",
    "A field to empty, by its API name; can be repeated.",
    to="",
    many=True,
)


def _file(path: str) -> bytes:
    try:
        return Path(path).read_bytes()
    except OSError as error:
        raise CliError(f"{path} could not be read: {error.strerror}") from None


def _body(request: Request) -> dict[str, Any]:
    if request.body is None:
        request.body = {}
    return request.body


def _clear(args: Namespace, request: Request) -> None:
    for name in args.clear or []:
        _body(request)[name] = None
    if not request.body:
        raise CliError("Nothing to change: give at least one field.")


# Search filters, by the name of the option that sets each.
_LISTS = {
    "actor": "actors",
    "tool": "tools",
    "technique": "techniques",
    "platform": "platforms",
    "sector": "sectors",
    "location": "locations",
}
_SINGLE = {
    "publisher": "publisher",
    "from": "published_from",
    "to": "published_to",
    "cluster": "cluster_id",
    "min_quality": "min_quality",
    "verified": "verified",
}


def _filters(args: Namespace) -> dict[str, Any]:
    """The filters of a search, as the API takes them."""
    filters: dict[str, Any] = {}
    for option, name in (_LISTS | _SINGLE).items():
        value = getattr(args, option)
        if value is not None and value != []:
            filters[name] = value
    if args.tag:
        filters["tags"] = [
            {"key": key, "value": value or None}
            for key, _, value in (tag.partition("=") for tag in args.tag)
        ]
    if args.mentions:
        if not args.actor and not args.tool:
            raise CliError("--mentions needs --actor or --tool: the name to find mentions of.")
        filters["mentions"] = True
    return filters


def _count(args: Namespace, request: Request) -> None:
    filters = _filters(args)
    _body(request)
    if filters:
        request.body["filters"] = filters


def _search(args: Namespace, request: Request) -> None:
    filters = _filters(args)
    if not args.query and not filters:
        raise CliError("Give a query, a filter, or both.")
    if args.exact and not args.query:
        raise CliError("--exact needs a query: the words that must all be there.")
    _body(request)
    if filters:
        request.body["filters"] = filters
    if args.exact:
        request.body["all_words"] = True


def _searched(args: Namespace, shaped: dict[str, Any]) -> dict[str, Any]:
    if not args.query or args.exact:
        # Nothing was to be compared by meaning.
        shaped.pop("note", None)
    return shaped


def _ranges(lines: str) -> list[str]:
    """The ranges of `--lines`, each as the API takes it."""
    out = []
    for part in lines.split(","):
        part = part.strip()
        match = _RANGE.fullmatch(part)
        if match is None:
            if re.fullmatch(r"F[0-9]+", part):
                raise CliError(
                    f"{part} is a figure, not a line: `ltdb figure REPORT_ID {part[1:]}` reads it."
                )
            raise CliError(
                "--lines takes a line or a range such as 120-140, or several with commas between."
            )
        out.append(match[1] if match[2] is None else f"{match[1]}-{match[2]}")
    if len(out) > MAX_RANGES:
        raise CliError(f"--lines takes at most {MAX_RANGES} ranges.")
    return out


def _text(call: Callable[[Request], Any], args: Namespace, request: Request) -> Any:
    """A report's text: all of it, one range, or several ranges with a
    request for each. Several come back as one answer with `ranges`."""
    if args.lines is None:
        return call(request)
    answers = []
    for lines in _ranges(args.lines):
        request.query["lines"] = lines
        answers.append(call(request))
    if len(answers) == 1:
        return answers[0]
    return {
        "report_id": answers[0]["report_id"],
        "line_count": answers[0]["line_count"],
        "ranges": [
            {key: answer[key] for key in ("start_line", "end_line", "text")} for answer in answers
        ],
    }


def _whole(args: Namespace, request: Request) -> None:
    if args.full and (args.kind or args.q):
        raise CliError("--kind and --q narrow the compact answer: leave out --full.")


def _narrowed(args: Namespace, shaped: dict[str, Any]) -> dict[str, Any]:
    if not args.kind and not args.q:
        return shaped
    return render.narrow(shaped, args.kind or [], args.q or [])


def _upload(args: Namespace, request: Request) -> None:
    request.body = _file(args.file)
    request.query.setdefault("filename", Path(args.file).name)


def _save_draft(args: Namespace, request: Request) -> None:
    try:
        _body(request)["markdown"] = _file(args.file).decode("utf-8")
    except UnicodeDecodeError:
        raise CliError(f"{args.file} is not UTF-8 text.") from None


def _resolve(args: Namespace, request: Request) -> None:
    given = [args.entity is not None, args.create is not None, args.reject]
    if sum(given) != 1:
        raise CliError("Give exactly one of --entity, --create, and --reject.")
    if args.remember and args.create is not None:
        raise CliError("--remember goes with --entity or --reject.")
    if args.kind is not None and args.create is None:
        raise CliError("--kind goes with --create.")
    if args.entity is not None:
        request.body = {"action": "resolve", "entity_id": args.entity}
    elif args.create is not None:
        request.body = {"action": "create", "name": args.create}
        if args.kind is not None:
            request.body["kind"] = args.kind
    else:
        request.body = {"action": "reject"}
    if args.remember:
        request.body["remember"] = True


def _link(args: Namespace, request: Request) -> None:
    request.body = {"linked": not args.unlink}


def _cluster(args: Namespace, request: Request) -> None:
    if args.cluster == "none":
        request.body = {"cluster_id": None}
    elif args.cluster.isdigit():
        request.body = {"cluster_id": int(args.cluster)}
    else:
        raise CliError("Give a cluster's ID, or `none`.")


def _tag(args: Namespace, request: Request) -> None:
    if args.brief:
        request.operation = request.operation.replace("report", "brief")
        request.path["brief_id"] = request.path.pop("report_id")


def _reviewed(args: Namespace, request: Request) -> None:
    request.body = {"needs_review": False}


def _empty_body(args: Namespace, request: Request) -> None:
    _body(request)


UNLINK = Arg("--unlink", "Remove the link instead of making it.", to="", flag="on")
ON_BRIEF = Arg("--brief", "The ID is a brief's, not a report's.", to="", flag="on")

# The filters of a search, which the counting of techniques takes too.
FILTERS = (
    Arg(
        "--actor",
        "An actor's whole name or alias, in any case. Only a name the database has "
        "made an entity matches. A report matches when a behavior of it is "
        "attributed to the actor; see `--mentions`. Repeated: all of them.",
        to="",
        many=True,
    ),
    Arg(
        "--tool",
        "A tool's or malware family's whole name or alias, in any case. Only a name "
        "the database has made an entity matches. A report matches when a behavior "
        "of it was done with the tool; see `--mentions`. Repeated: all of them.",
        to="",
        many=True,
    ),
    Arg(
        "--mentions",
        "With `--actor` or `--tool`: also the reports that only name it, in a "
        "comparison or a list, with no behavior of it.",
        to="",
        flag="on",
    ),
    Arg(
        "--technique",
        "An ATT&CK ID such as T1053 or T1053.005; a technique includes its "
        "sub-techniques. Repeated: reports mapped to all of them.",
        to="",
        many=True,
    ),
    Arg(
        "--platform",
        "A platform of the technical details, such as Windows or ESXi. Matches every "
        "platform with these words in it. Repeated: all of them.",
        to="",
        many=True,
    ),
    Arg(
        "--sector",
        "A sector the report says was attacked, as a model read it: a value or a name "
        "of the fixed list, such as `financial-services` or `healthcare`; `government` "
        "includes the `government-` values. `ltdb target-values` lists them. "
        "Repeated: all of them.",
        to="",
        many=True,
    ),
    Arg(
        "--location",
        "Where the report says the victims are: a country by its ISO code or its name "
        "(`DE`, `Germany`), or a region of the fixed list (`western-europe`, `asia`), "
        "which includes the countries and regions inside it. Repeated: all of them.",
        to="",
        many=True,
    ),
    Arg("--tag", "A tag, as `key` or `key=value`. Repeated: all of them.", to="", many=True),
    Arg("--publisher", "Words of the publisher's name.", to=""),
    Arg(
        "--from",
        "Published on or after this date, as 2026-03-01; a report with no publication date is dated by when it was added.",
        to="",
    ),
    Arg("--to", "Published on or before this date, dated as with `--from`.", to=""),
    Arg("--cluster", "Only reports of this cluster, by its ID.", to="", kind=int),
    Arg(
        "--verified",
        "Only reports with a behavior an operator verified (or, with "
        "`--no-verified`, without one).",
        to="",
        flag="bool",
    ),
)

COMMANDS: tuple[Command, ...] = (
    # Reading
    Command(
        ("search",),
        "search",
        READER,
        "Find reports by meaning, by words, and by filters.",
        (
            Arg("query", "What to look for, in plain words.", optional=True),
            *FILTERS,
            Arg(
                "--min-quality",
                "The lowest quality score to return, from 0 to 1. 0 returns everything; "
                "left out, low-quality reports are hidden and counted.",
                to="",
                kind=float,
            ),
            Arg(
                "--exact",
                "Only reports with a passage that holds every word of the query; nothing "
                "is matched by meaning. For a command, a file name, or a registry key. "
                "In prose a word matches its other forms (`deleted` for `delete`) and "
                "common English words such as `the` or `where` are not counted; technical "
                "details and names are matched as written. The bare name of a file "
                "finds it with its extension too (`wbadmin` finds `wbadmin.exe`), but "
                "not the other way round.",
                to="",
                flag="on",
            ),
            LIMIT,
        ),
        details=(
            "Each hit is a report with the passages that matched (`matched` in "
            "`--json`, with a query only): each has a kind, its text, and where it is: "
            "`L120-L140` are lines of the report's text, `F3` is a figure. Fetch the "
            "report's text or evidence by its ID to read more. A hit lists at most 50 of "
            "the report's techniques, in order of ID; `more_techniques` says how many it "
            "leaves out. `sectors` and `locations` are who the report says was attacked, "
            "as a model read it; its evidence cites each (`targets`). When nothing "
            "matches, the answer names each actor, tool, technique, platform, sector, "
            "location, publisher, and tag given that no report matches."
        ),
        prepare=_search,
        after=_searched,
        shape=render.search,
        show=render.show_search,
    ),
    Command(
        ("reports",),
        "list_reports",
        READER,
        "List reports, newest first. This is the inventory, not search.",
        (
            Arg(
                "--state",
                "Only reports in this state, such as `ready` or `awaiting_review`.",
            ),
            Arg("--q", "Only reports whose title or publisher contains this text."),
            Arg(
                "--needs-review",
                "Only reports with a technique mapping flagged for review.",
                flag="on",
            ),
            BEFORE,
            LIMIT,
        ),
        shape=render.report_rows,
    ),
    Command(
        ("report",), "get_report", READER, "A report's metadata, state, and counts.", (REPORT,)
    ),
    Command(
        ("source",),
        "get_report_source",
        READER,
        "A report's text, each line starting with its number as `L000123:`.",
        (REPORT, LINES),
        details=(
            "The line numbers are what citations refer to. Use `--lines` to check "
            "citations, several in one command."
        ),
        fetch=_text,
        shape=render.text,
        show=render.show_text,
    ),
    Command(
        ("enriched",),
        "get_report_enriched",
        READER,
        "The same text with each figure's description and OCR inserted where it appears.",
        (REPORT, LINES),
        details=(
            "The best single thing to read. Figure blocks are between `<<< figure F3 >>>` "
            "and `<<< end figure F3 >>>` and have no line numbers."
        ),
        fetch=_text,
        shape=render.text,
        show=render.show_text,
    ),
    Command(
        ("evidence",),
        "get_report_evidence",
        READER,
        "What was extracted from a report: behaviors, techniques, technical details, names, "
        "and who the report says was attacked.",
        (
            REPORT,
            Arg(
                "--kind",
                "Only the technical details of this kind, without behaviors or names. "
                "Repeated: any of them.",
                to="",
                many=True,
                choices=(
                    "command_line",
                    "script",
                    "file_path",
                    "registry_key",
                    "lolbin",
                    "service_name",
                    "scheduled_task",
                    "api_call",
                    "named_pipe",
                    "mutex",
                    "other",
                ),
            ),
            Arg(
                "--q",
                "Only the items with this text in them, ignoring case: a behavior by its "
                "statement, techniques, procedures, actors, or tools, a technical detail by "
                "its value, its "
                "platform, or its behavior, a name by its text or its entity. Repeated: any "
                "of them. With `--kind`: the details of that kind that have the text, in "
                "themselves or in their behavior.",
                to="",
                many=True,
            ),
            Arg("--extraction", "An older extraction's ID instead of the current one.", kind=int),
        ),
        details=(
            "Every item says where in the report it is from. A behavior is a model's "
            "reading: read the cited lines before relying on one whose `verified` is "
            "false. Its `n` is its number in the report, as in `B17`; its `id` is unique "
            "across reports. Its `actors` are who the report says did it and its `tools` "
            "what it was done with, by the entity's name, as a model read the report; its "
            "`targets` are who the report says its actors attacked (not that this "
            "behavior was used on each); "
            "`--q NAME` gives one actor's or one tool's behaviors. A report that names "
            "several actors gives each its own. `attributed: false` says that no model "
            "has done this for the report, so no behavior lists any. "
            "`targets` are who the report says was attacked, as a model read it: a "
            "`sector` or a `region` from fixed lists, or a `country` by its ISO code "
            "with its `name`, each with the report's own words (`as_written`), the place "
            "that says so, and the `actors` the report says attacked it (none: nobody "
            "the report names). A value is there once for each place, so a report on "
            "two actors can list a sector twice. No `targets` means the report names no "
            "victim, unless `targets_read: false` says that no model has read the "
            "report for them. "
            "A technical detail has a `kind`, often a `platform`, and "
            "the ID of its behavior when it has one. `limitations` is what the model "
            "said kept it from finding more, such as a command the report describes "
            "without showing, or text the model did not read; `--kind` and `--q` leave "
            "it whole. With either, `shown` says how much of each list is given."
        ),
        prepare=_whole,
        shape=render.evidence,
        after=_narrowed,
    ),
    Command(
        ("figures",),
        "list_report_figures",
        READER,
        "A report's figures, with their numbers and captions.",
        (REPORT,),
    ),
    Command(
        ("figure",),
        "get_report_figure",
        READER,
        "One figure by its number: caption, description, and the text read from it.",
        (REPORT, Arg("ordinal", "The figure's number: 3 for `F3`.", kind=int)),
    ),
    Command(
        ("figure-image",),
        "get_report_figure_image",
        READER,
        "Save a figure's picture to a file: a WebP, or a PNG for a figure captured before "
        "figures were kept as WebP. The answer says which.",
        (
            REPORT,
            Arg("ordinal", "The figure's number: 3 for `F3`.", kind=int),
            Arg("--out", "The file to write.", to="", required=True),
        ),
    ),
    Command(
        ("techniques",),
        "list_techniques",
        READER,
        "Find ATT&CK techniques by a part of the ID or the name.",
        (
            Arg(
                "--q",
                "Only techniques whose ID, name, or parent's name contains this text, "
                "ignoring case.",
            ),
            Arg("--version", "An imported ATT&CK release instead of the current one."),
            Arg("--after", "Only techniques with an ATT&CK ID after this one."),
            LIMIT,
        ),
    ),
    Command(
        ("technique",),
        "get_technique",
        READER,
        "Look up an ATT&CK technique: name, tactics, description, sub-techniques.",
        (
            Arg("attack_id", "The ATT&CK ID, such as T1053.005."),
            Arg("--version", "An imported ATT&CK release instead of the current one."),
        ),
    ),
    Command(
        ("technique-reports",),
        "list_technique_reports",
        READER,
        "The reports and behaviors mapped to a technique.",
        (Arg("attack_id", "The ATT&CK ID, such as T1053.005."), BEFORE, LIMIT),
        details=(
            "Newest report first, fifty reports unless `--limit` says otherwise; each "
            "behavior says where in its report it is from."
        ),
        shape=render.technique_reports,
    ),
    Command(
        ("technique-counts",),
        "count_techniques",
        READER,
        "Count the techniques of the reports that a search's filters pick, most reported first.",
        (
            *FILTERS,
            Arg(
                "--min-quality",
                "The lowest quality score to count, from 0 to 1. 0 counts every report; "
                "left out, low-quality reports are not counted.",
                to="",
                kind=float,
            ),
            Arg(
                "--rollup",
                "Count a sub-technique as its technique: T1059.001 as T1059.",
                flag="on",
            ),
            Arg(
                "--limit", "How many techniques to return: 20 when left out, at most 200.", kind=int
            ),
        ),
        details=(
            "The filters are those of `search` and pick the same reports; without any, every "
            "searched report is counted. `--from` and `--to` are the dates the reports were "
            "published (or added, for a report with no publication date), so `--from` a month "
            "ago counts what was reported in the last month. "
            "`reports` on a technique is how many of the counted reports have a behavior "
            "mapped to it; a report counts once, whatever its length. `activities` counts "
            "the reports of one cluster once: few reports are clustered, so several "
            "publishers' reports of one intrusion usually count as several. A mapping is a "
            "model's: `search --technique ID` with the same filters lists reports mapped "
            "to a technique, 50 at most, and their evidence has the behaviors. That "
            "search also finds the technique's sub-techniques and the IDs it replaced, "
            "so it can list more reports than the number here. `--sector` and "
            "`--location` pick the reports that state such a target and count all their "
            "techniques: what was reported together with the target, not what was used "
            "against it. `ltdb target-counts` counts the targets themselves."
        ),
        prepare=_count,
        shape=render.technique_counts,
        show=render.show_technique_counts,
    ),
    Command(
        ("target-counts",),
        "count_targets",
        READER,
        "Count the sectors, countries, and regions that reports say were attacked.",
        (
            *FILTERS,
            Arg(
                "--min-quality",
                "The lowest quality score to count, from 0 to 1. 0 counts every report; "
                "left out, low-quality reports are not counted.",
                to="",
                kind=float,
            ),
            Arg(
                "--rollup",
                "Count a country as its region too, and a region as the regions it is "
                "part of: DE as western-europe and europe.",
                flag="on",
            ),
            Arg(
                "--limit",
                "How many values of each kind to return: 20 when left out, at most 250.",
                kind=int,
            ),
        ),
        details=(
            "The filters are those of `search`; without any, every searched report is "
            "counted. `reports` on a row is how many of the counted reports state that "
            "target, as a model read them; `activities` counts the reports of one cluster "
            "once. `--actor` works differently here than in `search`: it picks the reports "
            "that state a target of the actor, with or without a behavior of it, and "
            "counts only the targets those reports give to that actor. So `--actor NAME` "
            "answers whom the actor attacks; `--mentions` changes nothing for `--actor` here "
            "and widens only `--tool`. Every other "
            "filter picks reports as `search` does and counts all their targets: `--tool` "
            "gives the targets of the reports with a behavior done with the tool, whoever "
            "the report says attacked them. `not_read` says how many of the counted "
            "reports no model has read for targets: they add nothing. `search --sector` "
            "or `--location` with the same filters lists the reports behind a row, and "
            "their evidence cites each target. Leave `--actor` out of that search: there "
            "it needs a behavior of the actor, so it can miss a report counted here. "
            "That search can also list more reports than the row counts: a region finds "
            "the reports that state a country or a region inside it, which the row counts "
            "only with `--rollup`, and `government` finds the `government-` sectors. "
            "The evidence's `targets` say which the report gives to the actor."
        ),
        prepare=_count,
        shape=render.target_counts,
        show=render.show_target_counts,
    ),
    Command(
        ("target-values",),
        "list_target_vocabulary",
        READER,
        "The sectors, regions, and countries that `--sector` and `--location` take.",
        details=("The lists are fixed. `ltdb search-values` has the values that reports state."),
    ),
    Command(
        ("entities",),
        "list_entities",
        READER,
        "List actors, tools, and malware; `--q` also matches aliases.",
        (
            Arg("--kind", "Only this kind.", choices=("actor", "tool", "malware")),
            Arg(
                "--source",
                "Only those ATT&CK lists, those an operator made, or those made from a "
                "model's answer about a name.",
                choices=("attack", "operator", "model"),
            ),
            Arg("--q", "Only those whose name or an alias contains this text, ignoring case."),
            BEFORE,
            LIMIT,
        ),
    ),
    Command(
        ("entity",),
        "get_entity",
        READER,
        "An actor, tool, or malware family with its aliases, reports, and targets.",
        (
            Arg("kind", "The entity's kind.", choices=("actor", "tool", "malware")),
            Arg("entity_id", "The entity's ID.", kind=int),
        ),
        details=(
            "`targets` are the sectors, countries, and regions that reports say it "
            "attacked, as a model read them, each with how many reports state it and "
            "their IDs (10 at most). An actor's are those the reports give to one of its "
            "names. A tool's or a malware family's are those of the actors of the "
            "behaviors done with it. The evidence of a listed report cites each."
        ),
    ),
    Command(
        ("search-values",),
        "list_search_values",
        READER,
        "The publishers, platforms, sectors, and locations that the filters of `search` match.",
    ),
    Command(
        ("procedures",),
        "list_procedures",
        READER,
        "List procedures: specific ways of performing a technique that behaviors are linked to.",
        (
            Arg("--technique", "Only procedures of this ATT&CK ID."),
            Arg(
                "--q",
                "Only procedures whose name or description contains this text, ignoring case.",
            ),
            BEFORE,
            LIMIT,
        ),
    ),
    Command(
        ("tags",),
        "list_tags",
        READER,
        "The tags in use, with how many reports and briefs carry each.",
        (Arg("--key", "Only tags with this key."), BEFORE, LIMIT),
    ),
    Command(
        ("tag-reports",),
        "list_tag_reports",
        READER,
        "The reports that carry a tag.",
        (Arg("tag_id", "The tag's ID, from `ltdb tags`.", kind=int), BEFORE, LIMIT),
        shape=render.report_rows,
    ),
    Command(
        ("tag-briefs",),
        "list_tag_briefs",
        READER,
        "The briefs that carry a tag.",
        (Arg("tag_id", "The tag's ID, from `ltdb tags`.", kind=int), BEFORE, LIMIT),
    ),
    Command(
        ("clusters",), "list_clusters", READER, "List clusters of reports.", (TEXT, BEFORE, LIMIT)
    ),
    Command(
        ("cluster",),
        "get_cluster",
        READER,
        "A cluster: reports about the same activity, with their evidence side by side.",
        (Arg("cluster_id", "The cluster's ID.", kind=int),),
        shape=render.cluster,
    ),
    Command(
        ("campaigns",),
        "list_campaigns",
        READER,
        "List our emulation campaigns.",
        (
            TEXT,
            Arg(
                "--status",
                "Only campaigns with this status.",
                choices=("planned", "active", "completed", "cancelled"),
            ),
            BEFORE,
            LIMIT,
        ),
    ),
    Command(
        ("campaign",),
        "get_campaign",
        READER,
        "A campaign with the reports and behaviors chosen for it.",
        (Arg("campaign_id", "The campaign's ID.", kind=int),),
        shape=render.campaign,
    ),
    Command(
        ("briefs",),
        "list_campaign_briefs",
        READER,
        "The versions of a campaign's emulation brief, newest first.",
        (Arg("campaign_id", "The campaign's ID.", kind=int),),
    ),
    Command(
        ("brief",),
        "get_brief",
        READER,
        "An emulation brief: the outline, and the behaviors its steps refer to.",
        (Arg("brief_id", "The brief's ID, from `ltdb briefs`.", kind=int),),
        shape=render.brief,
    ),
    Command(
        ("attack-versions",),
        "list_attack_versions",
        READER,
        "The imported ATT&CK releases, and which one is current.",
    ),
    Command(("counts",), "get_counts", READER, "How many reports are in each state."),
    Command(
        ("whoami",), "get_current_key", READER, "The name, role, and expiry of the key in use."
    ),
    # Submitting
    Command(
        ("submit", "url"),
        "submit_report_url",
        SUBMITTER,
        "Submit a report by its web address.",
        (Arg("url", "The address of the report: an HTML page or a PDF."), *METADATA, IDEMPOTENCY),
        details="Returns the report and its first job. An operator reviews the text before it is analyzed.",
    ),
    Command(
        ("submit", "file"),
        "submit_report_upload",
        SUBMITTER,
        "Submit a report from a local file: PDF, HTML, plain text, or Markdown.",
        (
            Arg("file", "The file to upload.", to=""),
            Arg("--filename", "The name to record, if not the file's own."),
            *METADATA,
            IDEMPOTENCY,
        ),
        prepare=_upload,
    ),
    Command(
        ("job",),
        "get_job",
        SUBMITTER,
        "A job's state and, if it failed, why; for a finished ATT&CK import, its warnings.",
        (Arg("job_id", "The job's ID.", kind=int),),
    ),
    # Operating: review
    Command(
        ("op", "review", "draft"),
        "get_report_draft",
        OPERATOR,
        "The text of a report awaiting review, as it will be confirmed, and its revision.",
        (REPORT,),
        shape=lambda answer: answer,
    ),
    Command(
        ("op", "review", "converted"),
        "get_report_converted",
        OPERATOR,
        "The text as first converted, before any edits.",
        (REPORT,),
        shape=lambda answer: answer,
    ),
    Command(
        ("op", "review", "save"),
        "save_report_draft",
        OPERATOR,
        "Replace the draft text with a file's content.",
        (
            REPORT,
            Arg(
                "--revision", "The draft revision the edit was made from.", kind=int, required=True
            ),
            Arg("--file", "A UTF-8 Markdown file with the new text.", to="", required=True),
        ),
        prepare=_save_draft,
    ),
    Command(
        ("op", "review", "confirm"),
        "confirm_report",
        OPERATOR,
        "Confirm the draft text. It cannot be changed afterwards; figures are captured next.",
        (REPORT, Arg("--revision", "The draft revision that was read.", kind=int, required=True)),
    ),
    Command(
        ("op", "review", "figure"),
        "set_report_figure_relevance",
        OPERATOR,
        "Keep or drop a figure before the report is analyzed.",
        (
            REPORT,
            Arg("ordinal", "The figure's number.", kind=int),
            Arg(
                "relevance",
                "Whether the figure is worth describing.",
                choices=("relevant", "irrelevant"),
            ),
        ),
    ),
    Command(
        ("op", "review", "confirm-figures"),
        "confirm_report_figures",
        OPERATOR,
        "End the figure selection; the model stages start.",
        (REPORT,),
    ),
    # Operating: reports
    Command(
        ("op", "report", "update"),
        "update_report",
        OPERATOR,
        "Change a report's metadata or override its quality score.",
        (
            REPORT,
            *METADATA,
            Arg(
                "--quality-override",
                "A score from 0 to 1 that replaces the computed one.",
                kind=float,
            ),
            CLEAR,
        ),
        prepare=_clear,
    ),
    Command(
        ("op", "report", "delete"),
        "delete_report",
        OPERATOR,
        "Delete a report with its figures, evidence, and links. This cannot be undone.",
        (REPORT,),
        done="Deleted.",
    ),
    Command(
        ("op", "report", "analyze"),
        "analyze_report",
        OPERATOR,
        "Extract a ready report again, with the model and prompt now configured.",
        (REPORT,),
    ),
    Command(
        ("op", "report", "map"),
        "map_report",
        OPERATOR,
        "Map a ready report's behaviors to techniques again, against the current release.",
        (REPORT,),
    ),
    Command(
        ("op", "report", "attribute"),
        "attribute_report",
        OPERATOR,
        "Have a model say which actor and which tools each behavior of a ready report "
        "belongs to, again or for the first time.",
        (REPORT,),
        details=(
            "The behaviors stay as they are. For every report published before "
            "behaviors were attributed, an administrator runs "
            "`llm-tradecraft-admin attribution queue`."
        ),
    ),
    Command(
        ("op", "report", "target"),
        "target_report",
        OPERATOR,
        "Have a model read a ready report for who it says was attacked, again or for "
        "the first time.",
        (REPORT,),
        details=(
            "The behaviors stay as they are, and the targets found replace those of "
            "the run before. For every report published before reports were read for "
            "targets, an administrator runs `llm-tradecraft-admin targeting queue`."
        ),
    ),
    Command(
        ("op", "report", "redescribe"),
        "redescribe_report_figure",
        OPERATOR,
        "Have the figure model describe a figure of a ready report again.",
        (REPORT, Arg("ordinal", "The figure's number: 3 for `F3`.", kind=int)),
        details=(
            "The new description and the text read from the picture replace the old "
            "when the job succeeds. The evidence is not extracted again: "
            "`ltdb op report analyze` does that."
        ),
    ),
    Command(
        ("op", "report", "cluster"),
        "set_report_cluster",
        OPERATOR,
        "Put a report in a cluster, or take it out.",
        (REPORT, Arg("cluster", "The cluster's ID, or `none`.", to="")),
        prepare=_cluster,
    ),
    # Operating: tags
    Command(
        ("op", "tag", "add"),
        "add_report_tag",
        OPERATOR,
        "Apply a tag to a report or a brief, creating the tag if it is new.",
        (
            REPORT,
            Arg("key", "Lower-case letters, digits, hyphens, and underscores."),
            Arg("value", "The value, for a tag such as `sector` = `finance`.", optional=True),
            ON_BRIEF,
        ),
        prepare=_tag,
    ),
    Command(
        ("op", "tag", "remove"),
        "remove_report_tag",
        OPERATOR,
        "Take a tag off a report or a brief.",
        (
            REPORT,
            Arg("tag_id", "The tag's ID, as the report or brief shows it.", kind=int),
            ON_BRIEF,
        ),
        prepare=_tag,
        done="Removed.",
    ),
    # Operating: evidence
    Command(
        ("op", "behavior", "update"),
        "update_behavior",
        OPERATOR,
        "Mark a behavior verified or not, and link or unlink procedures.",
        (
            Arg("behavior_id", "The behavior's ID, from `ltdb evidence`.", kind=int),
            Arg(
                "--verified",
                "You read the cited lines and agree (`--no-verified` takes it back).",
                flag="bool",
            ),
            Arg(
                "--add-procedure",
                "A procedure's ID to link; can be repeated.",
                to="add_procedures",
                kind=int,
                many=True,
            ),
            Arg(
                "--remove-procedure",
                "A procedure's ID to unlink; can be repeated.",
                to="remove_procedures",
                kind=int,
                many=True,
            ),
        ),
        prepare=_empty_body,
    ),
    Command(
        ("op", "mapping", "reviewed"),
        "update_mapping",
        OPERATOR,
        "Clear a technique mapping's review flag after checking it.",
        (Arg("mapping_id", "The mapping's ID, from `ltdb evidence --full`.", kind=int),),
        prepare=_reviewed,
    ),
    Command(
        ("op", "mentions"),
        "list_mentions",
        OPERATOR,
        "The names found in reports; `--status unresolved` is the queue to work through.",
        (
            Arg("--status", "Names in this state.", choices=("unresolved", "resolved", "rejected")),
            Arg("--kind", "Only names of this kind.", choices=("actor", "tool", "malware")),
            Arg("--report-id", "Only names from this report.", kind=int),
            Arg(
                "--decided-by",
                "Only names this decided: an exact alias, the list of names that are never "
                "an entity, an operator, or a model's answer.",
                choices=("alias", "list", "operator", "model"),
            ),
            BEFORE,
            LIMIT,
        ),
    ),
    Command(
        ("op", "mention", "resolve"),
        "resolve_mention",
        OPERATOR,
        "Decide a name: an existing entity, a new entity, or not an entity.",
        (
            Arg("mention_id", "The mention's ID, from `ltdb op mentions`.", kind=int),
            Arg(
                "--entity",
                "The ID of the entity the name belongs to. It is of the name's kind; for "
                "a name taken as a tool it may be malware, and the reverse.",
                to="",
                kind=int,
            ),
            Arg(
                "--remember",
                "With --entity: keep the name as written as an alias of the entity, so that "
                "every report that writes it is resolved to it. With --reject: put the name "
                "on the list of names that are never an entity of its kind, so that every "
                "report that writes it has it rejected.",
                to="",
                flag="on",
            ),
            Arg("--create", "Create an entity with this name and resolve to it.", to=""),
            Arg(
                "--kind",
                "With --create, for a name the report took as a tool or as malware: make "
                "the entity of this kind. Left out: the kind the report gave the name.",
                to="",
                choices=("tool", "malware"),
            ),
            Arg("--reject", "The name is not an entity.", to="", flag="on"),
        ),
        prepare=_resolve,
    ),
    Command(
        ("op", "mention", "reopen"),
        "reopen_mention",
        OPERATOR,
        "Put a decided name back to waiting and remove the link the decision made. "
        "Only an operator decides it from then on.",
        (Arg("mention_id", "The mention's ID, from `ltdb op mentions`.", kind=int),),
    ),
    Command(
        ("op", "entity", "delete"),
        "delete_entity",
        OPERATOR,
        "Delete an entity that ATT&CK does not list, with its aliases and its links. "
        "This cannot be undone.",
        (
            Arg("kind", "The entity's kind.", choices=("actor", "tool", "malware")),
            Arg("entity_id", "The entity's ID.", kind=int),
            Arg(
                "--mentions",
                "What becomes of the names that were resolved to it: they wait again, "
                "or are rejected.",
                choices=("reopen", "reject"),
                required=True,
            ),
            Arg(
                "--remember",
                "Also put its names, and each name a report wrote for it, on the list of "
                "names that are never an entity, so that it is not made again.",
                flag="on",
            ),
        ),
    ),
    Command(
        ("op", "rejected-names"),
        "list_rejected_names",
        OPERATOR,
        "The names that are never an entity of a kind; a report that writes one has it "
        "rejected without being asked about.",
        (
            Arg("--kind", "Only names of this kind.", choices=("actor", "tool", "malware")),
            BEFORE,
            LIMIT,
        ),
    ),
    Command(
        ("op", "rejected-name", "remove"),
        "remove_rejected_name",
        OPERATOR,
        "Take a name off the list of names that are never an entity. What it rejected "
        "stays rejected.",
        (Arg("name_id", "The entry's ID, from `ltdb op rejected-names`.", kind=int),),
        done="Removed.",
    ),
    Command(
        ("op", "entity", "update"),
        "update_entity",
        OPERATOR,
        "Set a tool's kind or its notes on reproducibility.",
        (
            Arg("kind", "The entity's kind.", choices=("actor", "tool", "malware")),
            Arg("entity_id", "The entity's ID.", kind=int),
            Arg(
                "--tool-kind",
                "What kind of tool it is.",
                choices=("open_source", "commercial", "custom", "lolbin"),
            ),
            Arg(
                "--notes", "How the tool can be obtained or reproduced.", to="reproducibility_notes"
            ),
            CLEAR,
        ),
        prepare=_clear,
    ),
    Command(
        ("op", "entity", "alias"),
        "add_entity_alias",
        OPERATOR,
        "Add a name an entity is also known by.",
        (
            Arg("kind", "The entity's kind.", choices=("actor", "tool", "malware")),
            Arg("entity_id", "The entity's ID.", kind=int),
            Arg("alias", "The other name."),
        ),
    ),
    Command(
        ("op", "procedure", "create"),
        "create_procedure",
        OPERATOR,
        "Record a specific way of performing a technique.",
        (
            Arg("name", "A short name for the procedure."),
            Arg("technique_attack_id", "The ATT&CK ID it performs."),
            Arg("--description", "How it is done."),
            Arg("--platform", "The platform it applies to."),
        ),
    ),
    # Operating: clusters and campaigns
    Command(
        ("op", "cluster", "create"),
        "create_cluster",
        OPERATOR,
        "Create a cluster: a named group of reports about the same activity.",
        (
            Arg("name", "The cluster's name."),
            Arg("--notes", "Free text, such as where vendors disagree."),
        ),
    ),
    Command(
        ("op", "cluster", "update"),
        "update_cluster",
        OPERATOR,
        "Rename a cluster or change its notes.",
        (
            Arg("cluster_id", "The cluster's ID.", kind=int),
            Arg("--name", "The new name."),
            Arg("--notes", "The new notes."),
            CLEAR,
        ),
        prepare=_clear,
    ),
    Command(
        ("op", "campaign", "create"),
        "create_campaign",
        OPERATOR,
        "Create an emulation campaign.",
        (
            Arg("name", "The campaign's name."),
            Arg("period_start", "The first day, as 2027-03-01."),
            Arg("period_end", "The last day."),
            Arg("--objective", "What the campaign sets out to show."),
            Arg(
                "--status",
                "Where the campaign stands.",
                choices=("planned", "active", "completed", "cancelled"),
            ),
        ),
    ),
    Command(
        ("op", "campaign", "update"),
        "update_campaign",
        OPERATOR,
        "Change a campaign's name, period, objective, or status.",
        (
            Arg("campaign_id", "The campaign's ID.", kind=int),
            Arg("--name", "The new name."),
            Arg("--period-start", "The new first day."),
            Arg("--period-end", "The new last day."),
            Arg("--objective", "The new objective."),
            Arg(
                "--status",
                "The new status.",
                choices=("planned", "active", "completed", "cancelled"),
            ),
            CLEAR,
        ),
        prepare=_clear,
    ),
    Command(
        ("op", "campaign", "link-report"),
        "link_campaign_report",
        OPERATOR,
        "Link a report to a campaign.",
        (Arg("campaign_id", "The campaign's ID.", kind=int), REPORT, UNLINK),
        details="Unlinking a report also unlinks its behaviors.",
        prepare=_link,
    ),
    Command(
        ("op", "campaign", "link-behavior"),
        "link_campaign_behavior",
        OPERATOR,
        "Choose a behavior for emulation in a campaign. Its report must be linked first.",
        (
            Arg("campaign_id", "The campaign's ID.", kind=int),
            Arg("behavior_id", "The behavior's ID, from `ltdb evidence`.", kind=int),
            UNLINK,
        ),
        prepare=_link,
    ),
    Command(
        ("op", "campaign", "draft-brief"),
        "draft_brief",
        OPERATOR,
        "Draft a new version of a campaign's brief from its linked behaviors.",
        (
            Arg("campaign_id", "The campaign's ID.", kind=int),
            Arg(
                "--report",
                "Draft from this linked report only; can be repeated. Left out: from all.",
                to="report_ids",
                kind=int,
                many=True,
            ),
        ),
        details="Returns the drafting job. When it has succeeded, `ltdb briefs` lists the version.",
        prepare=_empty_body,
    ),
    # Operating: jobs and reference data
    Command(
        ("op", "jobs"),
        "list_jobs",
        OPERATOR,
        "List jobs, newest first.",
        (
            Arg("--state", "Only jobs in this state, such as `failed`."),
            Arg("--kind", "Only jobs of this kind, such as `extraction`."),
            Arg("--report-id", "Only jobs of this report.", kind=int),
            BEFORE,
            LIMIT,
        ),
    ),
    Command(
        ("op", "job", "cancel"),
        "cancel_job",
        OPERATOR,
        "Cancel a queued or running job.",
        (Arg("job_id", "The job's ID.", kind=int),),
    ),
    Command(
        ("op", "job", "retry"),
        "retry_job",
        OPERATOR,
        "Queue a failed or cancelled job again.",
        (Arg("job_id", "The job's ID.", kind=int),),
    ),
    Command(
        ("op", "attack", "import"),
        "import_attack_release",
        OPERATOR,
        "Queue the import of an Enterprise ATT&CK release.",
        (
            Arg("version", "The release, such as 17.1."),
            Arg(
                "--current",
                "Make it the release new mappings use (`--no-current`: do not).",
                to="make_current",
                flag="bool",
            ),
        ),
    ),
    Command(
        ("op", "attack", "set-current"),
        "set_current_attack_version",
        OPERATOR,
        "Make an imported release the one new mappings use.",
        (Arg("version", "The release, such as 17.1."),),
    ),
    Command(
        ("op", "attack", "remap"),
        "remap_attack_mappings",
        OPERATOR,
        "Move the mappings of every report to the current release, a job per report.",
    ),
    Command(
        ("op", "backfill-embeddings"),
        "backfill_embeddings",
        OPERATOR,
        "Embed what published reports lack under the embedding model now configured.",
    ),
    # Operating: keys
    Command(("op", "keys"), "list_keys", OPERATOR, "List API keys.", (LIMIT,)),
    Command(
        ("op", "key", "create"),
        "create_key",
        OPERATOR,
        "Create an API key. It is shown once.",
        (
            Arg("name", "Who or what the key is for."),
            Arg("role", "What the key may do.", choices=(READER, SUBMITTER, OPERATOR)),
            Arg("--expires-at", "When the key stops working, as 2027-01-01T00:00:00Z."),
        ),
    ),
    Command(
        ("op", "key", "revoke"),
        "revoke_key",
        OPERATOR,
        "Revoke an API key.",
        (Arg("key_id", "The key's ID, from `ltdb op keys`.", kind=int),),
    ),
)

GROUPS = {
    ("submit",): "Submit a report for analysis (needs a submitter key).",
    ("op",): "Operator commands: review, curation, campaigns, jobs, keys (need an operator key).",
    ("op", "review"): "Review a submitted report's text and figures.",
    ("op", "report"): "Change, delete, or re-run a report.",
    ("op", "tag"): "Tags on reports and briefs.",
    ("op", "behavior"): "Behaviors.",
    ("op", "mapping"): "Technique mappings.",
    ("op", "mention"): "Names found in reports.",
    ("op", "entity"): "Actors, tools, and malware.",
    ("op", "rejected-name"): "Names that are never an entity.",
    ("op", "procedure"): "Procedures.",
    ("op", "cluster"): "Clusters of reports.",
    ("op", "campaign"): "Emulation campaigns and their briefs.",
    ("op", "job"): "Jobs.",
    ("op", "attack"): "ATT&CK releases.",
    ("op", "key"): "API keys.",
}
