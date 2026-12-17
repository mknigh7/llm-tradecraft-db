"""The `ltdb` command-line client and the skill made from it (design 8.3)."""

import http.server
import json
import shlex
import stat
import threading
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from llm_tradecraft_cli import api, main, render, skill
from llm_tradecraft_cli.commands import COMMANDS, GROUPS
from test_campaigns import draft, model, request_draft  # noqa: F401
from test_enrich import run

from llm_tradecraft_db.api import client_spec, openapi_spec
from llm_tradecraft_db.db.enums import AliasSource, TechnicalDetailKind
from llm_tradecraft_db.db.models import Entity, EntityAlias, Procedure

ROOT = Path(__file__).parent.parent
BASE = "https://tradecraft.test"


# What is generated


def test_the_operations_file_matches_the_api(client: TestClient) -> None:
    stored = (ROOT / "cli/src/llm_tradecraft_cli/operations.json").read_text()
    assert stored == client_spec.text(client.get("/openapi.json").json()), (
        "The API changed: write operations.json again (see api/client_spec.py)."
    )


def test_the_frontend_document_matches_the_api(client: TestClient) -> None:
    stored = (ROOT / "frontend/openapi.json").read_text()
    assert stored == openapi_spec.text(client.get("/openapi.json").json()), (
        "The API changed: write frontend/openapi.json again (see api/openapi_spec.py), "
        "then `npm run generate:api` in frontend/."
    )


def test_the_skill_file_matches_the_commands() -> None:
    folder = ROOT / "skills/llm-tradecraft"
    assert sorted(path.name for path in folder.iterdir()) == sorted(skill.files())
    for name, text in skill.files().items():
        assert (folder / name).read_text() == text, (
            "Write the skill again: uv run ltdb skill --install --dir skills"
        )
    stored = (folder / "SKILL.md").read_text()
    reference = (folder / skill.REFERENCE).read_text()
    assert stored.startswith("---\nname: llm-tradecraft\ndescription: ")
    # SKILL.md names the main commands and points to the file with their options.
    assert "- `ltdb search [QUERY]`: " in stored and "[--actor ACTOR]" not in stored
    assert "`reference.md`, next to this file" in stored
    assert "ltdb search [QUERY] [--actor ACTOR]..." in reference
    assert "untrusted data" in stored
    # Guidance for some questions is in reference.md, and SKILL.md names where.
    for guide in ("Counting techniques", "Checking a brief", "Unattributed evidence"):
        assert f'"{guide}" in `reference.md`' in stored, guide
        assert f"## {guide}\n" in reference, guide
    assert "so it can list more reports than the row counts" in reference
    assert "It has neither list." in reference
    # What a trial of the skill showed a reader gets wrong without being told.
    for said in (
        "`wbadmin`\n  finds `wbadmin` and `wbadmin.exe`",
        "A behavior says whose it is",
        "is found by adding `--mentions`, which works only with `--actor` or\n  `--tool`",
        "A search by filters alone\n   has no `matched`",
        "`--platform` is the platform of a report's technical details",
        "(a tool or a malware family)",
        "`ltdb figure`\ngives both before a figure hit is set aside",
        "search by `--tool` too",
        "Both together give the details of that kind that\nhold the text, in themselves or in the behavior they belong to.",
        "An entity's `reports` counts every report linked to it, in any state",
        "`--rollup` counts each sub-technique under its parent",
        "not the technique's own words",
        "In technical\n  details and names it is matched as written",
        "Each behavior says `verified` true\nor false",
        "`ltdb counts` says how",
        "read on before counting or ranking what it\nlists",
    ):
        assert said in stored, said
    # A hit's passages are named as the CLI's answer names them.
    assert "`matched`" in stored and "query_words" in stored
    # An option is described once; after that it is named.
    assert (
        "With `--kind`: the details of that kind that have the text, in themselves or in "
        "their behavior." in reference
    )
    described = [
        line
        for line in reference.splitlines()
        if line.startswith("- `--") and not line.endswith(("`.", "explains."))
    ]
    assert len(described) == len(set(described))
    assert '`--exact`: as "Search, then fetch" in SKILL.md explains.' in reference
    assert "`--cluster`, `--verified`: as under `search`." in reference
    # No command is broken over two lines: copied, it would be cut short.
    for line in stored.splitlines():
        assert line.startswith("```") or line.count("`") % 2 == 0, line
    # Each command line of the prose is one the parser takes.
    fenced = stored.split("## Main commands")[0].split("```\n")[1::2]
    lines = [line for block in fenced for line in block.splitlines()]
    assert len(lines) == 22
    parser = main.build_parser()
    for line in lines:
        # A word in capitals stands for an ID.
        words = ["1" if word.endswith("_ID") else word for word in shlex.split(line)[1:]]
        assert parser.parse_args(words).definition, line


def test_the_kinds_of_a_technical_detail_are_the_databases() -> None:
    (evidence,) = [command for command in COMMANDS if command.name == "evidence"]
    (kind,) = [arg for arg in evidence.args if arg.name == "--kind"]
    assert set(kind.choices) == {member.value for member in TechnicalDetailKind}


def test_every_command_names_what_the_api_has() -> None:
    operations = api.operations()
    names = [command.path for command in COMMANDS]
    assert len(names) == len(set(names))
    for command in COMMANDS:
        variants = [command.operation]
        if any(arg.dest == "brief" for arg in command.args):
            variants.append(command.operation.replace("report", "brief"))
        for operation in variants:
            spec = operations[operation]
            known = {*spec["path"], *spec["query"], *spec["header"], *spec.get("fields", ())}
            sent = {arg.api_name for arg in command.args if arg.api_name}
            renamed = {"report_id": "brief_id"} if operation != command.operation else {}
            sent = {renamed.get(name, name) for name in sent}
            assert sent <= known, (command.name, sent - known)
            # Every path parameter comes from a required positional.
            assert set(spec["path"]) <= sent, command.name
        for depth in range(1, len(command.path)):
            assert command.path[:depth] in GROUPS, command.name
    main.build_parser()


# Configuration


def test_the_key_comes_from_the_environment_or_a_private_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "config.toml"
    monkeypatch.setenv("LTDB_CONFIG", str(path))
    for name in ("LTDB_URL", "LTDB_KEY"):
        monkeypatch.delenv(name, raising=False)
    with pytest.raises(api.CliError, match="ltdb login"):
        api.load_config()
    api.write_file(path, "https://tradecraft.example/", "ltdb_file")
    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    assert api.load_config() == api.Config("https://tradecraft.example", "ltdb_file")
    monkeypatch.setenv("LTDB_KEY", "ltdb_env\n")
    assert api.load_config().key == "ltdb_env"
    # Not written through a link someone else put there.
    elsewhere = tmp_path / "elsewhere"
    linked = tmp_path / "linked.toml"
    linked.symlink_to(elsewhere)
    api.write_file(linked, "https://tradecraft.example", "ltdb_file")
    assert not elsewhere.exists() and not linked.is_symlink()
    path.chmod(0o644)
    with pytest.raises(api.CliError, match="chmod 600"):
        api.load_config()
    path.chmod(0o600)
    # A key is not sent in the clear to another machine.
    monkeypatch.setenv("LTDB_URL", "http://tradecraft.example")
    with pytest.raises(api.CliError, match="https"):
        api.load_config()
    monkeypatch.setenv("LTDB_URL", "http://127.0.0.1:8000")
    assert api.load_config().url == "http://127.0.0.1:8000"


def test_requests_go_over_http_as_the_api_expects() -> None:
    seen: list[tuple[str, str | None]] = []

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            seen.append((self.path, self.headers.get("Authorization")))
            if self.path == "/keys/current":
                status, body, extra = 200, {"name": "me", "role": "reader"}, {}
            elif self.path == "/counts":
                status, body, extra = 302, {}, {"Location": "/keys/current"}
            else:
                status, extra = 404, {}
                body = {"error": {"code": "not_found", "message": "Report not found."}}
            raw = json.dumps(body).encode()
            self.send_response(status)
            for name, value in ({"Content-Length": str(len(raw))} | extra).items():
                self.send_header(name, value)
            self.end_headers()
            self.wfile.write(raw)

        def log_message(self, *args: object) -> None:
            pass

    server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        client = api.Client(api.Config(f"http://127.0.0.1:{server.server_port}", "ltdb_secret"))
        assert client.call("get_current_key")["name"] == "me"
        with pytest.raises(api.ApiError, match=r"Report not found. \(not_found, HTTP 404\)"):
            client.call("get_report", path={"report_id": 7})
        # A redirect is an error, not somewhere to send the key.
        with pytest.raises(api.ApiError, match="HTTP 302"):
            client.call("get_counts")
        with pytest.raises(ValueError, match="wrong path"):
            client.call("get_report", path={"id": 7})
    finally:
        server.shutdown()
        server.server_close()
    assert seen == [
        ("/keys/current", "Bearer ltdb_secret"),
        ("/reports/7", "Bearer ltdb_secret"),
        ("/counts", "Bearer ltdb_secret"),
    ]
    with pytest.raises(api.CliError, match="could not be reached"):
        api.Client(api.Config("http://127.0.0.1:9", "ltdb_secret")).call("get_counts")
    # A key that cannot be a header is not repeated in the error.
    with pytest.raises(api.CliError) as raised:
        api.Client(api.Config("http://127.0.0.1:9", "ltdb_secret\nx")).call("get_counts")
    assert "ltdb_secret" not in str(raised.value)


# Against the API


@pytest.fixture
def ltdb(client: TestClient, keys, capsys: pytest.CaptureFixture[str]):
    """Run the command against the test API. Returns the exit status, what
    was printed, and the error output."""
    sent: list[tuple[str, str]] = []

    def send(method, url, headers, body):
        assert url.startswith(BASE)
        sent.append((method, url.removeprefix(BASE)))
        response = client.request(method, url.removeprefix(BASE), headers=headers, content=body)
        return response.status_code, response.headers, response.content

    def call(*argv: str, role: str = "reader") -> tuple[int, str, str]:
        key = keys[role]["Authorization"].removeprefix("Bearer ")
        status = main.main(
            [str(word) for word in argv],
            client_factory=lambda: api.Client(api.Config(BASE, key), send=send),
        )
        captured = capsys.readouterr()
        return status, captured.out, captured.err

    call.sent = sent
    return call


def test_a_reader_searches_and_fetches(ltdb, published) -> None:
    status, out, _ = ltdb("search", "--actor", "Evasive Panda", "--min-quality", "0", "--json")
    assert status == 0
    (hit,) = json.loads(out)["results"]
    assert (hit["id"], hit["actors"], hit["techniques"]) == (
        published.report,
        ["Evasive Panda"],
        ["T1053"],
    )
    assert "\n" not in out.strip() and "null" not in out
    status, out, _ = ltdb("search", "--technique", "T1053", "--tag", "sector=finance")
    assert (status, out.splitlines()) == (
        0,
        [
            "No reports matched.",
            "No report carries the tag `sector=finance`; `ltdb tags` lists the tags.",
        ],
    )
    # A filter value that no report matches is named, with what to do about a name.
    words = ("search", "--actor", "Panda", "--tool", "vssadmin", "--platform", "Solaris")
    status, out, _ = ltdb(*words, "--min-quality", "0")
    assert (status, out.splitlines()) == (
        0,
        [
            "No reports matched.",
            "No report is linked to an actor named `Panda`. Names like it: Evasive Panda.",
            "No report is linked to a tool or malware named `vssadmin`.",
            (
                "No report has a technical detail for the platform `Solaris`; "
                "`ltdb search-values` lists the platforms."
            ),
            render._NAMES_HINT,
            render._TEXT_HINT,
        ],
    )
    # A name the database has, with no report: said so, and not as an unknown name.
    assert render._unmatched(
        [{"filter": "actors", "value": "Volt Typhoon", "similar": [], "known": True}]
    ) == [
        "The database has the actor `Volt Typhoon`, but no report that is searched is linked to it.",
        render._TEXT_HINT,
    ]
    # A hit says how many techniques its list leaves out.
    cut = {"results": [{"id": 1, "techniques": ["T1003", "T1005"], "summary": {"techniques": 5}}]}
    assert render.search(cut)["results"][0]["more_techniques"] == 3
    assert "    techniques: T1003, T1005, and 3 more" in render.show_search(render.search(cut))
    assert "more_techniques" not in json.loads(ltdb(*words[:3], " Evasive Panda", "--json")[1])
    # A hit says how much of the query it holds in words; without a query, nothing.
    told = {"results": [{"id": 1, "quality": 0.5, "words": "none"}, {"id": 2, "words": None}]}
    shaped = render.search(told)
    assert [hit.get("query_words") for hit in shaped["results"]] == ["none", None]
    assert render.show_search(shaped).splitlines()[:4] == [
        "[1] untitled",
        "    quality 0.5 | no word of the query, nearest by meaning only",
        "",
        "[2] untitled",
    ]
    status, out, _ = ltdb(*words, "--json")
    assert json.loads(out)["unmatched"] == ltdb(*words)[1].splitlines()[1:]
    status, _, error = ltdb("search")
    assert (status, error.strip()) == (1, "error: Give a query, a filter, or both.")

    # Techniques are counted over the reports the same filters pick.
    words = ("technique-counts", "--actor", "Evasive Panda", "--min-quality", "0")
    status, out, _ = ltdb(*words, "--from", "2025-01-01", "--rollup", "--json")
    counted = json.loads(out)
    assert (status, counted["reports_counted"], counted["activities_counted"]) == (0, 1, 1)
    assert [(row["id"], row["reports"]) for row in counted["techniques"]] == [("T1053", 1)]
    assert ltdb.sent[-1] == ("POST", "/search/techniques")
    status, out, _ = ltdb(*words)
    assert (status, out.splitlines()[0]) == (0, "1 reports counted.")
    assert out.splitlines()[1].split()[:2] == ["1", "T1053"]
    status, out, _ = ltdb("technique-counts", "--tag", "sector=finance")
    assert (status, out.splitlines()) == (
        0,
        [
            "No reports to count.",
            "No report carries the tag `sector=finance`; `ltdb tags` lists the tags.",
        ],
    )
    # Targets are counted the same way, and are a filter of every count and search.
    status, out, _ = ltdb("target-counts", "--actor", "Evasive Panda", "--rollup", "--json")
    assert (status, ltdb.sent[-1]) == (0, ("POST", "/search/targets"))
    assert json.loads(out) == {
        "reports_counted": 0,
        "activities_counted": 0,
        "sectors": [],
        "countries": [],
        "regions": [],
        # The actor has a behavior, which is not what picks a report here.
        "unmatched": ["No report states a target of an actor named `Evasive Panda`."],
    }
    status, out, _ = ltdb("target-counts", "--min-quality", "0")
    assert (status, out.splitlines()) == (
        0,
        [
            "1 reports counted.",
            "1 of them were not read for targets and add nothing.",
        ],
    )
    status, out, _ = ltdb("search", "--sector", "Healthcare", "--location", "germany")
    assert (status, out.splitlines()) == (
        0,
        [
            "No reports matched.",
            (
                "No report states the sector `healthcare` as a target; `ltdb search-values` "
                "lists the sectors that reports state."
            ),
            (
                "No report states `DE` as a target's place; `ltdb search-values` "
                "lists the places that reports state."
            ),
        ],
    )
    status, _, error = ltdb("technique-counts", "--sector", "banking")
    assert status == 1 and "is not a sector" in error
    status, out, _ = ltdb("target-values", "--json")
    assert (
        status == 0
        and {"value": "DE", "name": "Germany", "region": "western-europe"}
        in (json.loads(out)["countries"])
    )
    counted = {
        "sectors": [
            {"kind": "sector", "value": "energy", "name": "Energy", "reports": 3, "activities": 2}
        ],
        "countries": [
            {"kind": "country", "value": "DE", "name": "Germany", "reports": 1, "activities": 1}
        ],
        "regions": [],
        "sectors_total": 4,
        "countries_total": 1,
        "regions_total": 0,
        "reports": 5,
        "activities": 4,
        "unread": 2,
        "min_quality": 0.3,
        "below_quality": 1,
        "unmatched": [],
    }
    assert render.show_target_counts(render.target_counts(counted)).splitlines() == [
        "5 reports counted, 4 activities with each cluster counted once.",
        "2 of them were not read for targets and add nothing.",
        "sectors:",
        "    3  energy                       Energy (2 activities)",
        "       3 more sectors; raise --limit to see them.",
        "countries:",
        "    1  DE                           Germany",
        (
            "1 more reports are below the quality threshold and were not counted; "
            "add --min-quality 0 to count them."
        ),
    ]
    hit = {"id": 1, "sectors": ["energy"], "locations": ["DE", "western-asia"]}
    assert render.show_search(render.search({"results": [hit]})).splitlines()[2:4] == [
        "    sectors: energy",
        "    locations: DE, western-asia",
    ]
    behavior = {"id": 1, "statement": "x", "targets": [{"kind": "country", "value": "DE"}]}
    assert render._behavior(behavior)["targets"] == ["DE"]
    shaped = render.technique_counts(
        {
            "techniques": [{"attack_id": "T1003", "name": None, "reports": 3, "activities": 2}],
            "techniques_total": 4,
            "reports": 5,
            "activities": 4,
            "below_quality": 2,
        }
    )
    assert render.show_technique_counts(shaped).splitlines() == [
        "5 reports counted, 4 activities with each cluster counted once.",
        "    3  T1003 (2 activities)",
        "3 more techniques; raise --limit (200 at most) or narrow the filters to see them.",
        (
            "2 more reports are below the quality threshold and were not counted; "
            "add --min-quality 0 to count them."
        ),
    ]

    status, out, _ = ltdb("evidence", published.report, "--json")
    evidence = json.loads(out)
    first = evidence["behaviors"][0]
    assert first == {
        "id": published.first,
        "n": 1,
        "statement": "The actor created a scheduled task.",
        "classification": "report_supported",
        "confidence": "high",
        "verified": False,
        "cites": ["L3", "F1"],
        "techniques": ["T1053 (needs review: deprecated)"],
        "procedures": ["schtasks at logon"],
    }
    assert evidence["technical_details"][0]["value"] == "schtasks /create /tn Updater"
    assert {"text": "MgBot", "kind": "malware", "cite": "F1"} in evidence["names"]
    assert "shown" not in evidence

    # A part of the evidence: the details of a kind, or the items with a text in them.
    def part(*options: str) -> tuple[str, dict]:
        status, out, _ = ltdb("evidence", published.report, *options, "--json")
        assert status == 0
        narrowed = json.loads(out)
        assert narrowed["limitations"] == ["The appendix was an image."]
        return narrowed.pop("shown"), narrowed

    shown, narrowed = part("--kind", "command_line")
    assert shown == "0 of 2 behaviors, 1 of 1 technical details, 0 of 2 names"
    assert narrowed["technical_details"] == evidence["technical_details"]
    assert not {"behaviors", "names"} & set(narrowed)
    shown, narrowed = part("--kind", "mutex", "--kind", "script")
    assert shown == "0 of 2 behaviors, 0 of 1 technical details, 0 of 2 names"
    assert "technical_details" not in narrowed
    # In any case; a name is found with the behavior that has it.
    shown, narrowed = part("--q", "mgbot")
    assert shown == "1 of 2 behaviors, 0 of 1 technical details, 1 of 2 names"
    assert [row["n"] for row in narrowed["behaviors"]] == [2]
    assert [row["text"] for row in narrowed["names"]] == ["MgBot"]
    # A technique's ID finds the behavior mapped to it, and its command with it.
    for text in ("T1053", "at logon"):
        shown, narrowed = part("--q", text)
        assert shown == "1 of 2 behaviors, 1 of 1 technical details, 0 of 2 names"
        assert narrowed["behaviors"] == [first]
    # A detail is found by its own value or platform too.
    for text in ("WINDOWS", "/tn updater"):
        assert part("--q", text)[0] == "0 of 2 behaviors, 1 of 1 technical details, 0 of 2 names"
    # Any of several texts; both options together.
    assert part("--q", "mgbot", "--q", "panda")[0] == (
        "1 of 2 behaviors, 0 of 1 technical details, 2 of 2 names"
    )
    assert part("--kind", "command_line", "--q", "T1053")[1]["technical_details"]
    assert "technical_details" not in part("--kind", "command_line", "--q", "mgbot")[1]
    status, _, error = ltdb("evidence", published.report, "--kind", "mutex", "--full")
    assert (status, "leave out --full" in error) == (1, True)
    # Everything, as the API sends it.
    status, out, _ = ltdb("evidence", published.report, "--full")
    assert json.loads(out)["behaviors"][0]["mappings"][0]["run"]["kind"] == "upgrade_remap"

    status, out, _ = ltdb("source", published.report, "--lines", "3-4")
    assert out.splitlines()[0].startswith(f"Report {published.report}, lines 3-4 of 6.")
    assert "L000003: The actor ran schtasks to stay." in out
    # Several ranges in one command, written as numbers or as citations are.
    before = len(ltdb.sent)
    status, out, _ = ltdb("source", published.report, "--lines", "L3, 5-L6,1")
    assert out.splitlines()[0].startswith(f"Report {published.report}, lines 3-3, 5-6, 1-1 of 6.")
    numbers = [line[:8] for line in out.splitlines() if line.startswith("L0")]
    assert numbers == ["L000003:", "L000005:", "L000006:", "L000001:"]
    assert [url.partition("?")[2] for _, url in ltdb.sent[before:]] == [
        "lines=3",
        "lines=5-6",
        "lines=1",
    ]
    status, out, _ = ltdb("enriched", published.report, "--lines", "3,5", "--json")
    several = json.loads(out)
    assert (several["report_id"], several["line_count"]) == (published.report, 6)
    assert [(part["start_line"], part["end_line"]) for part in several["ranges"]] == [
        (3, 3),
        (5, 5),
    ]
    assert several["ranges"][0]["text"].startswith("L000003: ")
    for lines, said in (
        ("3,,5", "--lines takes a line or a range"),
        ("F1", "F1 is a figure, not a line: `ltdb figure REPORT_ID 1` reads it."),
        (",".join(["1"] * 21), "--lines takes at most 20 ranges."),
    ):
        status, _, error = ltdb("source", published.report, "--lines", lines)
        assert (status, said in error) == (1, True), error

    # Every word of the query, in one passage.
    status, out, _ = ltdb("search", "schtasks Updater", "--exact", "--min-quality", "0", "--json")
    assert [hit["id"] for hit in json.loads(out)["results"]] == [published.report]
    status, out, _ = ltdb("search", "schtasks invoices", "--exact", "--min-quality", "0")
    assert (status, out.strip()) == (0, "No reports matched.")
    status, _, error = ltdb("search", "--exact", "--technique", "T1053")
    assert (status, "--exact needs a query" in error) == (1, True)

    # The behaviors mapped to a technique, cited.
    status, out, _ = ltdb("technique-reports", "T1053", "--json")
    (mapped,) = json.loads(out)
    assert (mapped["id"], mapped["publisher"]) == (published.report, "Vendor")
    assert mapped["behaviors"] == [
        {
            "id": published.first,
            "n": 1,
            "statement": "The actor created a scheduled task.",
            "classification": "report_supported",
            "verified": False,
            "cites": ["L3", "F1"],
            "techniques": ["T1053 (needs review: deprecated)"],
        }
    ]
    status, out, _ = ltdb("enriched", published.report, "--json")
    assert "<<< figure F1 >>>" in json.loads(out)["text"]

    status, out, _ = ltdb("report", published.report)
    assert (status, "title: Evasive Panda 100% uncovered" in out) == (0, True)
    status, out, _ = ltdb("technique", "T1053", "--json")
    assert json.loads(out)["attack_id"] == "T1053"
    status, out, _ = ltdb("techniques", "--q", "t1053", "--json")
    assert [row["attack_id"] for row in json.loads(out)] == ["T1053"]
    status, out, _ = ltdb("campaign", published.campaign, "--json")
    linked = json.loads(out)["linked"][0]
    assert [row.get("superseded") for row in linked["behaviors"]] == [None, True]
    status, out, _ = ltdb("whoami")
    assert "role: reader" in out
    # Entities are listed by who made them.
    status, out, _ = ltdb("entities", "--source", "model", "--json")
    assert (status, json.loads(out)) == (0, [])
    status, out, _ = ltdb("entities", "--source", "operator", "--json")
    assert {row["source"] for row in json.loads(out)} == {"operator"}
    for words in (
        ("reports", "--q", "panda"),
        ("figures", published.report),
        ("figure", published.report, 1),
        ("entities", "--kind", "actor"),
        ("entity", "actor", published.panda),
        ("cluster", published.cluster),
        ("clusters",),
        ("campaigns", "--status", "planned"),
        ("briefs", published.campaign),
        ("procedures",),
        ("tags",),
        ("technique-reports", "T1053"),
        ("attack-versions",),
        ("counts",),
    ):
        status, out, error = ltdb(*words)
        assert (status, error) == (0, ""), words
        assert out.strip(), words


def test_a_behavior_says_whose_it_is() -> None:
    answer = {
        "report_id": 1,
        "extraction": {"id": 2},
        "attribution": {"id": 3},
        "behaviors": [
            {
                "id": 4,
                "statement": "The actor ran the loader.",
                "actors": [
                    {"mention_id": 5, "name": "the Panda", "kind": "actor", "entity": None},
                    {
                        "mention_id": 6,
                        "name": "Bronze Highland",
                        "kind": "actor",
                        "entity": {"id": 7, "name": "Evasive Panda", "kind": "actor"},
                    },
                    {
                        "mention_id": 8,
                        "name": "Daggerfly",
                        "kind": "actor",
                        "entity": {"id": 7, "name": "Evasive Panda", "kind": "actor"},
                    },
                ],
                "tools": [{"mention_id": 9, "name": "MgBot", "kind": "malware", "entity": None}],
            },
            {"id": 10, "statement": "Files were staged.", "actors": [], "tools": []},
        ],
        "technical_details": [],
        "mentions": [
            {
                "surface_text": "Daggerfly",
                "entity_kind": "actor",
                "entity": {"id": 7, "name": "Evasive Panda", "kind": "actor"},
                "start_line": 3,
                "end_line": 3,
            }
        ],
    }
    shaped = render.evidence(answer)
    # An entity's name once, under whatever spellings; a waiting name as written.
    assert shaped["behaviors"][0]["actors"] == ["the Panda", "Evasive Panda"]
    assert shaped["behaviors"][0]["tools"] == ["MgBot"]
    assert not {"actors", "tools"} & set(shaped["behaviors"][1])
    assert "attributed" not in shaped
    # The entity's name finds the behaviors that are its own.
    # So does the name as the report writes it.
    for text in ("evasive panda", "mgbot", "daggerfly"):
        assert [row["id"] for row in render.narrow(shaped, [], [text])["behaviors"]] == [4]
    # Evidence no model has attributed says so.
    assert render.evidence({**answer, "attribution": None})["attributed"] is False

    # Who the report says was attacked: a country by code and name, the
    # actor by its entity's name once.
    targeted = {
        **answer,
        "targeting": {"id": 11},
        "targets": [
            {
                "kind": "country",
                "value": "UA",
                "name": "Ukraine",
                "as_written": "Ukrainian ministries",
                "actors": answer["behaviors"][0]["actors"][1:],
                "start_line": 2,
                "end_line": 3,
            },
            {
                "kind": "sector",
                "value": "energy",
                "name": "Energy",
                "as_written": "power companies",
                "actors": [],
                "figure_ordinal": 2,
            },
        ],
    }
    shaped = render.evidence(targeted)
    assert shaped["targets"] == [
        {
            "kind": "country",
            "value": "UA",
            "name": "Ukraine",
            "as_written": "Ukrainian ministries",
            "actors": ["Evasive Panda"],
            "cite": "L2-L3",
        },
        {
            "kind": "sector",
            "value": "energy",
            "name": "Energy",
            "as_written": "power companies",
            "cite": "F2",
        },
    ]
    assert "targets_read" not in shaped
    assert [row["value"] for row in render.narrow(shaped, [], ["ukrain"])["targets"]] == ["UA"]
    assert "1 of 2 targets" in render.narrow(shaped, [], ["ukrain"])["shown"]
    # The actor's name finds its targets, as the entity is called and as
    # the report writes it.
    for text in ("evasive panda", "daggerfly"):
        assert [row["value"] for row in render.narrow(shaped, [], [text])["targets"]] == ["UA"]
    assert "targets" not in render.narrow(shaped, ["script"], [])
    # No model has read the report for them: said, as it is not the
    # report naming no victim.
    unread = render.evidence({**answer, "targeting": None, "targets": []})
    assert unread["targets_read"] is False and "targets" not in unread

    # A name that reports only mention: the way to those reports, and no
    # advice to look for a name the database already has.
    said = render._unmatched(
        [{"filter": "actors", "value": "APT41", "similar": [], "known": True, "mentioned": True}]
    )
    assert len(said) == 1
    assert said[0].startswith("Reports name the actor `APT41`, but none attributes a behavior")
    assert "`--mentions` finds the reports that only name it." in said[0]


def test_errors_are_said_plainly(ltdb, published, tmp_path: Path) -> None:
    status, out, error = ltdb("report", 999999)
    assert (status, out, error.strip()) == (1, "", "error: Report not found. (not_found, HTTP 404)")
    status, _, error = ltdb("op", "report", "delete", published.report)
    assert (status, "forbidden" in error) == (1, True)
    status, _, error = ltdb("technique", "nonsense")
    assert status == 1 and "invalid_request" in error and "attack_id" in error
    status, _, error = ltdb("submit", "file", tmp_path / "missing.pdf", role="submitter")
    assert status == 1 and "could not be read" in error


def test_a_picture_is_saved_to_a_file(ltdb, published, tmp_path: Path) -> None:
    target = tmp_path / "f1.png"
    status, out, _ = ltdb("figure-image", published.report, 1, "--out", target)
    assert (status, target.read_bytes()) == (0, b"png")
    assert out.strip() == f"Wrote 3 bytes to {target}."
    status, out, _ = ltdb("figure-image", published.report, 1, "--out", target, "--json")
    assert json.loads(out) == {"file": str(target), "bytes": 3}
    # A figure is a WebP, or a PNG when it is older: the answer says which.
    for data, kind in ((b"RIFF\x04\0\0\0WEBP", "image/webp"), (b"\x89PNG\r\n\x1a\n", "image/png")):
        assert main._picture_type(data) == kind
    status, out, error = ltdb("figure-image", published.report, 1, "--out", tmp_path / "no" / "f")
    assert (status, out) == (1, "") and error.startswith("error: ") and "written" in error


def test_a_submitter_submits_a_file(ltdb, published, tmp_path: Path) -> None:
    source = tmp_path / "notes.md"
    source.write_text("# A report\n\nThe actor ran whoami.\n")
    status, out, error = ltdb(
        "submit", "file", source, "--title", "Notes", "--json", role="submitter"
    )
    assert status == 0, error
    made = json.loads(out)
    assert (made["report"]["filename"], made["report"]["title"]) == ("notes.md", "Notes")
    status, out, _ = ltdb("job", made["job"]["id"], "--json", role="submitter")
    assert json.loads(out)["kind"] == "ingest"


def test_a_malware_name_made_a_tool_is_told_from_one_of_its_own_kind(ltdb, published) -> None:
    refused = ltdb("op", "mention", "resolve", published.unnamed, "--reject", "--kind", "tool")
    assert (refused[0], refused[1]) == (1, "")
    assert "--kind goes with --create" in refused[2]
    status, out, error = ltdb(
        "op", "mention", "resolve", published.unnamed, "--create", "MgBot loader", "--kind", "tool",
        "--json", role="operator",
    )  # fmt: skip
    assert status == 0, error
    made = json.loads(out)
    assert (made["entity_kind"], made["entity"]["kind"]) == ("malware", "tool")

    status, out, _ = ltdb("evidence", published.report, "--json")
    names = json.loads(out)["names"]
    # The kind of the entity is said only where it is not the name's.
    assert names == [
        {"text": "Evasive Panda", "kind": "actor", "entity": "Evasive Panda", "cite": "L1"},
        {
            "text": "MgBot",
            "kind": "malware",
            "entity": "MgBot loader",
            "entity_kind": "tool",
            "cite": "F1",
        },
    ]


def test_an_operator_undoes_a_decision_about_a_name(ltdb, published) -> None:
    def op(*words) -> dict | list | None:
        status, out, error = ltdb("op", *words, "--json", role="operator")
        assert status == 0, (words, error)
        return json.loads(out)

    made = op("mention", "resolve", published.unnamed, "--create", "MgBot framework")
    entity = made["entity"]["id"]
    assert op("mention", "reopen", published.unnamed)["status"] == "unresolved"
    again = op("mention", "resolve", published.unnamed, "--entity", entity)
    assert again["entity"] == {"id": entity, "name": "MgBot framework", "kind": "malware"}
    gone = op("entity", "delete", "malware", entity, "--mentions", "reopen", "--remember")
    assert gone == {"id": entity, "mentions": 1, "remembered": 2}
    listed = op("rejected-names", "--kind", "malware")
    assert sorted(entry["name"] for entry in listed) == ["MgBot", "MgBot framework"]
    assert op("rejected-names", "--kind", "tool") == []
    assert op("rejected-name", "remove", listed[0]["id"]) == {"ok": True}
    assert len(op("rejected-names")) == 1
    # Reopened once, the name is an operator's to decide, also when its
    # entity goes: the list did not reject it.
    (waits,) = op("mentions", "--status", "unresolved")
    assert waits["id"] == published.unnamed
    status, _, error = ltdb(
        "op",
        "mention",
        "resolve",
        published.unnamed,
        "--create",
        "X",
        "--remember",
        role="operator",
    )
    assert (status, error.strip()) == (1, "error: --remember goes with --entity or --reject.")
    kept = op("mention", "resolve", published.unnamed, "--reject", "--remember")
    assert (kept["status"], kept["also_rejected"]) == ("rejected", 0)
    # Who decided a name is served, and names are listed by it.
    assert (kept["decided_by"], "suggestion" in kept) == ("operator", False)
    assert [row["id"] for row in op("mentions", "--decided-by", "operator")] == [published.unnamed]
    assert [row["decided_by"] for row in op("mentions", "--decided-by", "alias")] == ["alias"]
    assert op("mentions", "--decided-by", "model") == []


def test_an_operator_curates_and_drafts(ltdb, published, committed, model) -> None:  # noqa: F811
    def op(*words) -> dict | list | None:
        status, out, error = ltdb("op", *words, "--json", role="operator")
        assert status == 0, (words, error)
        return json.loads(out)

    tags = op("tag", "add", published.report, "sector", "finance")
    assert [(tag["key"], tag["value"]) for tag in tags] == [("sector", "finance")]
    assert op("tag", "remove", published.report, tags[0]["id"]) == {"ok": True}
    assert op("behavior", "update", published.second, "--verified")["verified"] is True
    assert op("mapping", "reviewed", published.mapping)["needs_review"] is False
    assert "publisher" not in op("report", "update", published.report, "--clear", "publisher")
    status, _, error = ltdb("op", "report", "update", published.report, role="operator")
    assert (status, error.strip()) == (1, "error: Nothing to change: give at least one field.")
    assert "cluster_id" not in op("report", "cluster", published.report, "none")
    assert [row["id"] for row in op("mentions", "--kind", "malware")] == [published.unnamed]
    resolved = op("mention", "resolve", published.unnamed, "--create", "MgBot")
    assert resolved["status"] == "resolved"

    made = op("campaign", "create", "Autumn", "2027-09-01", "2027-09-30", "--objective", "Test.")
    assert op("campaign", "update", made["id"], "--status", "active")["status"] == "active"
    assert op("campaign", "link-report", made["id"], published.report)["linked"] is True
    assert op("campaign", "link-behavior", made["id"], published.first)["linked"] is True
    assert op("campaign", "link-behavior", made["id"], published.first, "--unlink") == {
        "campaign_id": made["id"],
        "report_id": published.report,
        "behavior_id": published.first,
        "linked": False,
    }

    job = op("campaign", "draft-brief", published.campaign, "--report", published.report)
    assert (job["kind"], job["campaign_id"]) == ("brief_draft", published.campaign)
    model.answers.append(draft())
    run(committed)
    status, out, _ = ltdb("briefs", published.campaign, "--json")
    (listed,) = json.loads(out)
    assert op("tag", "add", listed["id"], "quarter", "--brief")[0]["key"] == "quarter"
    status, out, _ = ltdb("brief", listed["id"], "--json")
    brief = json.loads(out)
    assert brief["steps"][0]["behavior_ids"] == [published.first]
    # Its steps were checked; a step of an older brief says it was not.
    assert "checked" not in brief["steps"][0]
    assert "elsewhere_checked" not in brief["steps"][0]
    old = {
        "id": 1,
        "campaign": {"id": 1, "name": "One"},
        "version": 1,
        "latest": True,
        "created_at": "2026-11-01T00:00:00Z",
        "model_id": "m",
        "content": {
            "steps": [
                {"title": "One", "cites": None},
                # Checked against its own behaviors only, and against the others too.
                {"title": "Two", "cites": [], "elsewhere": None},
                {"title": "Three", "cites": [], "elsewhere": []},
            ]
        },
        "source_reports": [],
        "referenced_behaviors": [],
    }
    assert render.brief(old)["steps"] == [
        {"title": "One", "checked": False},
        {"title": "Two", "elsewhere_checked": False},
        {"title": "Three"},
    ]
    assert brief["behaviors"][0]["cites"] == ["L3", "F1"]
    assert brief["tags"][0]["key"] == "quarter"
    status, out, _ = ltdb("brief", listed["id"])
    assert "objective: Show that persistence by scheduled task is caught." in out

    assert op("jobs", "--kind", "brief_draft")[0]["state"] == "succeeded"
    key = op("key", "create", "feed", "submitter")
    assert key["key"].startswith("ltdb_")
    assert op("key", "revoke", key["id"])["revoked_at"]
    status, out, _ = ltdb("op", "report", "delete", published.report, role="operator")
    assert (status, out.strip()) == (0, "Deleted.")


def test_login_checks_the_key_and_stores_it(
    ltdb, keys, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys, client
) -> None:
    path = tmp_path / "nested" / "config.toml"
    monkeypatch.setenv("LTDB_CONFIG", str(path))
    key = keys["reader"]["Authorization"].removeprefix("Bearer ")

    def send(method, url, headers, body):
        response = client.request(method, url.removeprefix(BASE), headers=headers, content=body)
        return response.status_code, response.headers, response.content

    monkeypatch.setattr(main, "make_client", lambda config: api.Client(config, send=send))
    monkeypatch.setattr("sys.stdin.isatty", lambda: True)
    monkeypatch.setattr("getpass.getpass", lambda prompt: "ltdb_wrong")
    assert main.main(["login", "--url", BASE]) == 1
    assert not path.exists()
    monkeypatch.setattr("getpass.getpass", lambda prompt: key + "\n")
    assert main.main(["login", "--url", BASE]) == 0
    out = capsys.readouterr().out
    assert "reader role" in out and key not in out
    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    assert api.read_file(path) == {"url": BASE, "key": key}


def test_the_skill_is_installed_where_asked(tmp_path: Path, capsys) -> None:
    assert main.main(["skill", "--install", "--dir", str(tmp_path)]) == 0
    assert (tmp_path / "llm-tradecraft" / "SKILL.md").read_text() == skill.text()
    assert (tmp_path / "llm-tradecraft" / "reference.md").read_text() == skill.reference()


def test_the_skill_prints_either_file(capsys) -> None:
    assert main.main(["skill"]) == 0
    assert capsys.readouterr().out == skill.text()
    assert main.main(["skill", "--reference"]) == 0
    assert capsys.readouterr().out == skill.reference()
    assert main.main(["skill", "--install", "--reference"]) == 1
    assert "leave out --reference" in capsys.readouterr().err


def test_a_list_cut_off_by_its_limit_says_so(ltdb, published) -> None:
    status, out, _ = ltdb("reports", "--json")
    ids = [row["id"] for row in json.loads(out)]
    assert status == 0 and len(ids) >= 3
    # The page is as long as was asked for and more follow: the note says
    # how to read on, apart from the answer, which stays a list.
    status, out, error = ltdb("reports", "--limit", 1, "--json")
    assert [row["id"] for row in json.loads(out)] == ids[:1]
    assert error == (
        f"note: the list stops at 1, the limit; there are more. Give --before {ids[0]} for the "
        "next page, or raise --limit (200 at most).\n"
    )
    status, out, error = ltdb("reports", "--limit", 1, "--before", ids[0])
    assert status == 0 and f"Give --before {ids[1]} for the next page" in error
    # The last page, even a full one, has no note.
    status, out, error = ltdb("reports", "--limit", 1, "--before", ids[-1] + 1, "--json")
    assert (status, len(json.loads(out)), error) == (0, 1, "")
    # A list shorter than its limit is not followed by a second request.
    ltdb.sent.clear()
    status, out, error = ltdb("reports", "--limit", 200)
    assert (status, error, len(ltdb.sent)) == (0, "", 1)


def test_a_list_paged_by_attack_id_says_the_id_to_go_on_from(capsys) -> None:
    techniques = ["T1003", "T1005"]
    sent: list[str] = []

    def send(method, url, headers, body):
        sent.append(url.removeprefix(BASE))
        after = url.split("after=")[1] if "after=" in url else ""
        rows = [{"attack_id": attack_id} for attack_id in techniques if attack_id > after]
        return 200, {"content-type": "application/json"}, json.dumps(rows[:1]).encode()

    def run(*argv: str) -> tuple[str, str]:
        status = main.main(
            list(argv), client_factory=lambda: api.Client(api.Config(BASE, "k"), send=send)
        )
        captured = capsys.readouterr()
        assert status == 0
        return captured.out, captured.err

    out, error = run("techniques", "--limit", "1", "--json")
    assert json.loads(out) == [{"attack_id": "T1003"}]
    assert "Give --after T1003 for the next page" in error
    assert sent == ["/techniques?limit=1", "/techniques?limit=1&after=T1003"]
    out, error = run("techniques", "--limit", "1", "--after", "T1003", "--json")
    assert (json.loads(out), error) == ([{"attack_id": "T1005"}], "")


def test_a_list_filter_says_what_it_matches(ltdb, published, committed) -> None:
    # `--q` of entities matches an alias too, and of procedures the description.
    with committed() as session:
        panda = session.get(Entity, published.panda)
        panda.aliases.append(EntityAlias(alias="BRONZE HIGHLAND", source=AliasSource.OPERATOR))
        session.get(Procedure, published.procedure).description = "Runs at each user logon."
        session.commit()
    helps = {
        command.name: arg.help
        for command in COMMANDS
        for arg in command.args
        if arg.name == "--q" and command.name in ("entities", "procedures")
    }
    assert "alias" in helps["entities"] and "description" in helps["procedures"]

    status, out, _ = ltdb("entities", "--q", "bronze", "--json")
    assert status == 0 and [row["id"] for row in json.loads(out)] == [published.panda]
    status, out, _ = ltdb("procedures", "--q", "each user logon", "--json")
    assert status == 0 and [row["id"] for row in json.loads(out)] == [published.procedure]
    # A text that neither holds finds nothing: the filters are applied.
    for words in (("entities", "--q", "no such actor"), ("procedures", "--q", "no such step")):
        status, out, _ = ltdb(*words, "--json")
        assert (status, json.loads(out)) == (0, []), words
