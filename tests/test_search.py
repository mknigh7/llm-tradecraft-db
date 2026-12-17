"""Search over the API (design 7.2, 7.3). The embedding model is replaced
by one that turns known words into known directions."""

from datetime import UTC, date, datetime

import pytest
from conftest import bearer
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session, sessionmaker

from llm_tradecraft_db.db.enums import ApiKeyRole, FigureRelevance, MappingRunKind
from llm_tradecraft_db.db.models import (
    AttackVersion,
    Behavior,
    BehaviorSource,
    BehaviorTechnique,
    Cluster,
    Embedding,
    Entity,
    EntityAlias,
    EntityMention,
    Extraction,
    Figure,
    MappingRun,
    Report,
    ReportEntity,
    ReportSection,
    ReportTag,
    Tag,
    TechnicalDetail,
    Technique,
)
from llm_tradecraft_db.jobs.failures import FailureCode, RetryLater
from llm_tradecraft_db.llm import client as model_client
from llm_tradecraft_db.search import query
from llm_tradecraft_db.storage.blobs import PostgresBlobStore

MODEL = "openrouter/cohere/embed-5-fast"
ADDRESS = "https://c2.example/a?x=1&y=2 was contacted"
# What the stand-in model makes of a query: a direction per known subject.
MEANINGS = {"persistence": 1, "exfiltration": 2, "phishing": 3}


def direction(axis: int) -> list[float]:
    return [1.0 if at == axis else 0.0 for at in range(1024)]


@pytest.fixture(autouse=True)
def embedder(monkeypatch: pytest.MonkeyPatch):
    calls: list[dict] = []

    def embed(**call) -> model_client.Embeddings:
        calls.append(call)
        if embed.down:
            raise RetryLater(FailureCode.NETWORK)
        (words,) = call["texts"]
        axis = next((axis for word, axis in MEANINGS.items() if word in words), 900)
        return model_client.Embeddings([direction(axis)], call["alias"], MODEL, 3)

    embed.calls = calls
    embed.down = False
    monkeypatch.setattr(model_client, "embed", embed)
    return embed


@pytest.fixture
def keys(make_key) -> dict[str, dict[str, str]]:
    return {role.value: bearer(make_key(role)[1]) for role in ApiKeyRole}


@pytest.fixture
def corpus(committed: sessionmaker[Session]):
    """Adds published reports. Reference rows are removed afterwards."""

    def add(
        title: str,
        *,
        sections: list[tuple[str | None, str, int | list[float]]] = (),
        behaviors: list[tuple[str, int]] = (),
        quality: float = 0.8,
        active: bool = True,
        **columns: object,
    ) -> int:
        with committed() as session:
            report = Report(
                title=title,
                filename="report.pdf",
                state="ready",
                confirmed_markdown="\n".join(f"line {n}" for n in range(1, 41)),
                line_count=40,
                confirmed_at=datetime.now(UTC),
                quality_score=quality,
                **columns,
            )
            extraction = Extraction(
                document={},
                prompt_version="p",
                schema_version="s",
                model_alias="extraction",
                model_id="m",
            )
            report.extractions.append(extraction)
            session.add(report)
            session.flush()
            for ordinal, (heading, body, axis) in enumerate(sections, start=1):
                section = ReportSection(
                    report_id=report.id,
                    ordinal=ordinal,
                    heading=heading,
                    start_line=ordinal * 10,
                    end_line=ordinal * 10 + 5,
                    text=body,
                )
                session.add(section)
                session.flush()
                session.add(
                    Embedding(
                        report_section_id=section.id,
                        model_id=MODEL,
                        dimension=1024,
                        embedding=direction(axis) if isinstance(axis, int) else axis,
                    )
                )
            for ordinal, (statement, axis) in enumerate(behaviors, start=1):
                behavior = Behavior(
                    ordinal=ordinal,
                    statement=statement,
                    classification="report_supported",
                    confidence="high",
                )
                behavior.sources.append(
                    BehaviorSource(report_id=report.id, start_line=ordinal, end_line=ordinal + 1)
                )
                extraction.behaviors.append(behavior)
                session.flush()
                session.add(
                    Embedding(
                        behavior_id=behavior.id,
                        model_id=MODEL,
                        dimension=1024,
                        embedding=direction(axis),
                    )
                )
            if active:
                report.active_extraction_id = extraction.id
            session.commit()
            return report.id

    yield add
    with committed() as session:
        session.execute(text("DELETE FROM report"))
        for table in ("entity", "attack_version", "tag", "cluster"):
            session.execute(text(f"DELETE FROM {table}"))
        session.commit()


def find(client: TestClient, keys, query: str | None = None, limit: int = 10, **filters) -> dict:
    body = {"query": query, "filters": filters, "limit": limit}
    response = client.post("/search", headers=keys["reader"], json=body)
    assert response.status_code == 200, response.text
    return response.json()


def ids(found: dict) -> list[int]:
    return [hit["id"] for hit in found["results"]]


def extraction_of(session: Session, report_id: int) -> Extraction:
    return session.query(Extraction).filter_by(report_id=report_id).one()


# Ranking


def test_words_and_meaning_are_fused_into_report_hits(
    client: TestClient, keys, corpus, embedder, committed
) -> None:
    worded = corpus(
        "Worded",
        sections=[
            ("Tasks", "The actor created scheduled tasks for persistence on every host.", 50),
            (None, "Unrelated text about billing.", 51),
        ],
        behaviors=[("The actor created a scheduled task.", 52)],
    )
    meant = corpus(
        "Meant",
        sections=[("Run keys", "A registry run key started the implant at logon.", 1)],
        behaviors=[("The implant survives a reboot.", 1)],
    )
    corpus("Other", sections=[("Billing", "Invoices and payment terms.", 60)])

    found = find(client, keys, "  persistence with\tscheduled tasks ")
    assert (found["semantic"], found["below_quality"], found["min_quality"]) == (True, 0, 0.3)
    # Each is found one way; the report that only shares no word and no
    # meaning is ranked last by the vector lists alone.
    assert ids(found)[:2] == [worded, meant]
    # One passage of the first holds every word that counts; the others
    # hold none and are only the nearest.
    assert [hit["words"] for hit in found["results"]] == ["all", "none", "none"]
    first, second = found["results"][:2]
    assert first["score"] > second["score"] > 0
    section = next(snippet for snippet in first["snippets"] if snippet["kind"] == "section")
    assert section == {
        "kind": "section",
        "id": section["id"],
        "text": "The actor created scheduled tasks for persistence on every host.",
        "heading": "Tasks",
        "detail_kind": None,
        "start_line": 10,
        "end_line": 15,
        "figure_id": None,
        "figure_ordinal": None,
        "behavior_ordinal": None,
        "extraction_id": None,
    }
    assert [(snippet["kind"], snippet["start_line"]) for snippet in second["snippets"]] == [
        ("section", 10),
        ("behavior", 1),
    ]
    # A behavior is cited by its number within its extraction.
    behavior = second["snippets"][1]
    with committed() as session:
        assert (behavior["behavior_ordinal"], behavior["extraction_id"]) == (
            1,
            extraction_of(session, meant).id,
        )
    assert first["summary"] == {
        "behaviors": 1,
        "technical_details": 0,
        "commands": 0,
        "figures": 0,
        "techniques": 0,
    }
    (call,) = embedder.calls
    assert (call["texts"], call["input_type"], call["dimension"]) == (
        ["persistence with scheduled tasks"],
        "search_query",
        1024,
    )
    # Three reports rank, and a limit below that says it cut the list.
    assert found["has_more"] is False
    cut = find(client, keys, "persistence with scheduled tasks", limit=2)
    assert (ids(cut), cut["has_more"]) == ([worded, meant], True)


def test_every_word_can_be_required(client: TestClient, keys, corpus, embedder) -> None:
    both = corpus(
        "Both",
        sections=[(None, "The actor ran schtasks /create /tn Updater to stay.", 50)],
    )
    one = corpus("One word", sections=[(None, "A task was made with schtasks /change.", 51)])
    # The two words are in the report, and in no one passage of it.
    apart = corpus(
        "Apart",
        sections=[(None, "It used schtasks.", 52), (None, "Then /create was given.", 53)],
    )
    neither = corpus("Neither", sections=[(None, "Invoices and payment terms.", 1)])

    def exact(query: str | None, **filters) -> dict:
        body = {"query": query, "all_words": True, "filters": filters}
        response = client.post("/search", headers=keys["reader"], json=body)
        assert response.status_code == 200, response.text
        return response.json()

    # Any word is enough without it, and meaning brings in the rest.
    loose = find(client, keys, "schtasks /create")
    assert set(ids(loose)) >= {both, one, apart}
    # Each hit says how much of the query it holds: a word here and a word
    # there is not every word in one passage.
    assert {hit["id"]: hit["words"] for hit in loose["results"]} == {
        both: "all",
        one: "some",
        apart: "some",
        neither: "none",
    }
    found = exact("schtasks /create")
    assert (ids(found), found["semantic"], found["has_more"]) == ([both], False, False)
    assert found["results"][0]["words"] == "all"
    assert found["results"][0]["snippets"][0]["start_line"] == 10
    # Nothing was embedded for it.
    assert [call["texts"] for call in embedder.calls] == [["schtasks /create"]]
    assert sorted(ids(exact("schtasks"))) == sorted([both, one, apart])
    # A common English word is no term of a section, and is not required of it.
    assert sorted(ids(exact("where the schtasks"))) == sorted([both, one, apart])
    # A match the quality threshold hides is counted, as in any search.
    hidden = exact("schtasks /create", min_quality=0.9)
    assert (hidden["results"], hidden["below_quality"]) == ([], 1)
    # Words that no passage has together find nothing, however near a report is.
    found = exact("schtasks invoices")
    assert (found["results"], found["unmatched"]) == ([], [])
    # Without a query it changes nothing, and no hit has words to hold.
    listed = exact(None)
    assert [hit["words"] for hit in listed["results"]] == [None] * 4


def test_a_common_word_ranks_no_detail_or_name(client: TestClient, keys, corpus, committed) -> None:
    noise = corpus("Noise", sections=[(None, "Invoices and payment terms.", 1)])
    named = corpus("Named", sections=[(None, "Invoices and payment terms.", 1)])
    worded = corpus("Worded", sections=[(None, "Invoices and payment terms.", 1)])
    with committed() as session:
        for report, kind, value in (
            (noise, "detail", "Sorry, the camera is not supported."),
            (named, "name", "The Com"),
            (worded, "detail", "the implant is hidden"),
        ):
            extraction = extraction_of(session, report)
            if kind == "detail":
                extraction.technical_details.append(
                    TechnicalDetail(kind="other", value=value, start_line=1, end_line=1)
                )
            else:
                extraction.mentions.append(
                    EntityMention(surface_text=value, entity_kind="actor", start_line=1, end_line=1)
                )
        session.commit()

    # Before, `the` and `is` matched the detail and the name unstemmed:
    # both reports held some of the query, and the detail list ranked them.
    found = find(client, keys, "how the implant is hidden")
    assert ids(found)[0] == worded
    assert {hit["id"]: hit["words"] for hit in found["results"]} == {
        worded: "some",
        noise: "none",
        named: "none",
    }
    (snippet,) = [s for s in found["results"][0]["snippets"] if s["kind"] == "technical_detail"]
    assert snippet["text"] == "the implant is hidden"
    # Every word required, a detail is still matched as written.
    body = {"query": "the camera", "all_words": True, "filters": {}}
    response = client.post("/search", headers=keys["reader"], json=body)
    assert response.status_code == 200, response.text
    assert ids(response.json()) == [noise]


def test_a_common_word_in_capitals_is_an_acronym(
    client: TestClient, keys, corpus, committed, embedder
) -> None:
    usb = corpus("USB", sections=[(None, "Invoices and payment terms.", 1)])
    can = corpus("CAN", sections=[(None, "Invoices and payment terms.", 1)])
    https = corpus("HTTPS", sections=[(None, "Invoices and payment terms.", 1)])
    no = corpus("NO", sections=[(None, "Invoices and payment terms.", 1)])
    line = corpus("Line", sections=[(None, "Invoices and payment terms.", 1)])
    with committed() as session:
        for report, value in (
            (usb, "USB bus"),
            (can, "CAN bus"),
            (https, "HTTPS_PROXY was set"),
            (no, "NO_PROXY was set"),
            (line, "failed at line 42"),
        ):
            extraction = extraction_of(session, report)
            extraction.technical_details.append(
                TechnicalDetail(kind="other", value=value, start_line=1, end_line=1)
            )
        session.commit()
    # By words alone, `CAN` tells the two apart, though `can` is a common word.
    embedder.down = True
    found = find(client, keys, "CAN bus", limit=1)
    assert (ids(found), found["results"][0]["words"]) == ([can], "all")
    # In lower case it is the English word and ranks nothing, though `all`
    # still says, as `--exact` would, that one detail holds both words.
    found = find(client, keys, "can bus")
    assert {hit["id"]: hit["words"] for hit in found["results"]}[usb] == "some"
    assert {hit["id"]: hit["words"] for hit in found["results"]}[can] == "all"
    # The words are those the text search parses: `NO_PROXY` is two words
    # in capitals, and `AT.exe` is one file name, which keeps no `at`.
    found = find(client, keys, "NO_PROXY", limit=1)
    assert (ids(found), found["results"][0]["words"]) == ([no], "all")
    found = find(client, keys, "AT.exe at startup")
    # Found by meaning or not at all, never by `at`.
    assert {hit["id"]: hit["words"] for hit in found["results"]}.get(line, "none") == "none"


def test_a_word_in_prose_is_kept_though_its_stem_is_a_common_word(
    client: TestClient, keys, corpus
) -> None:
    # English makes `owned` the stem `own`, which it drops as a word: the
    # stem is a term all the same.
    owned = corpus("Owned", sections=[(None, "They owned the server.", 1)])
    corpus("Other", sections=[(None, "Invoices and payment terms.", 1)])
    found = find(client, keys, "owned")
    assert (ids(found)[0], found["results"][0]["words"]) == (owned, "all")
    # A passage is marked by a file name whose stem is a common English
    # word, as by any other: `at` marks `at.exe` after a long introduction.
    intro = " ".join(f"Paragraph word{n}." for n in range(80))
    marked = corpus("Marked", sections=[("Scheduler", intro + " It ran at.exe 23:00.", 1)])
    found = find(client, keys, "at scheduler")
    (snippet,) = next(hit for hit in found["results"] if hit["id"] == marked)["snippets"]
    assert "at.exe" in snippet["text"]


def test_a_file_name_is_found_without_its_extension(
    client: TestClient, keys, corpus, committed
) -> None:
    intro = " ".join(f"word{n}" for n in range(40))
    prose = corpus(
        "Prose",
        sections=[
            (None, intro + r" It ran C:\Windows\System32\vssadmin.exe Delete Shadows /all.", 20)
        ],
    )
    detail = corpus("Detail", sections=[(None, "Nothing of note.", 21)])
    bare = corpus("Bare", sections=[(None, "It ran vssadmin delete shadows.", 22)])
    elsewhere = corpus(
        "Elsewhere",
        sections=[
            (None, "Mail went to ops@vssadmin.com.", 23),
            (None, "It kept vssadmin.exe.bak and wrote agent.exe.config.", 24),
            (None, "It fetched https://cdn.example.com/get/agent.exe;jsessionid=7e3d9a", 25),
            (None, "It searched https://www.example.com/search?q=tool.exe+download", 28),
        ],
    )
    certify = corpus("Certify", sections=[(None, intro + " They ran Certify.exe find.", 26)])
    shell = corpus(
        "Shell",
        sections=[
            (
                None,
                "Installed: PowerShellGet and PowerShellGet modules. "
                + intro
                + " The actor ran PowerShell to download.",
                27,
            )
        ],
    )
    with committed() as session:
        extraction = extraction_of(session, detail)
        extraction.technical_details.append(
            TechnicalDetail(
                kind="command_line",
                value="cmd.exe /c vssadmin.exe Delete Shadows /all /quiet",
                start_line=1,
                end_line=1,
            )
        )
        extraction.technical_details.append(
            TechnicalDetail(
                kind="command_line",
                value="cmd.exe /c whoami.exe&&hostname",
                start_line=2,
                end_line=2,
            )
        )
        session.commit()

    def search(query: str) -> dict:
        body = {"query": query, "all_words": True, "filters": {}}
        response = client.post("/search", headers=keys["reader"], json=body)
        assert response.status_code == 200, response.text
        return response.json()

    def exact(query: str) -> list[int]:
        return sorted(ids(search(query)))

    # The bare name finds it with its extension, in prose and in a detail.
    assert exact("vssadmin delete shadows") == sorted([prose, detail, bare])
    # The name with its extension finds only that form.
    assert exact("vssadmin.exe delete shadows") == sorted([prose, detail])
    # No stem is taken from an address's domain, nor from a name with a
    # dot after it, whose stem is no bare name: `vssadmin.exe` is not
    # found in its backup.
    assert exact("vssadmin") == sorted([prose, detail, bare])
    assert exact("vssadmin.exe") == sorted([prose, detail])
    # A name joined to an operator gives its stem.
    assert exact("whoami hostname") == [detail]
    # The text is indexed as it is, so a stem takes no match away: a URL
    # with a file name in it is found whole, and by the name's stem.
    for url in (
        "https://cdn.example.com/get/agent.exe;jsessionid=7e3d9a",
        "https://www.example.com/search?q=tool.exe+download",
    ):
        assert exact(url) == [elsewhere]
    assert exact("agent.exe.config") == [elsewhere]
    assert exact("tool") == [elsewhere]

    # The passage shown is the one with the name, not the section's start.
    def passage(query: str, report_id: int) -> str:
        (hit,) = [hit for hit in search(query)["results"] if hit["id"] == report_id]
        return hit["snippets"][0]["text"]

    assert "vssadmin.exe" in passage("vssadmin", prose)
    # The name as written marks it, though the word's English stem differs.
    assert "Certify.exe" in passage("certify", certify)
    # A longer name that starts with the word does not take the passage.
    assert "ran PowerShell" in passage("PowerShell", shell)


def test_every_kind_of_evidence_can_match(client: TestClient, keys, corpus, committed) -> None:
    report_id = corpus("Evidence", sections=[(None, "Nothing of note.", 70)])
    with committed() as session:
        report = session.get(Report, report_id)
        extraction = extraction_of(session, report_id)
        picture = PostgresBlobStore(session).put(b"png", "image/png")
        report.figures.append(
            Figure(
                ordinal=1,
                original_hash=picture,
                anchor_line=7,
                caption="Figure 1",
                description="A decompiled loader routine.",
                relevance=FigureRelevance.RELEVANT,
                relevance_source="operator",
            )
        )
        extraction.technical_details.append(
            TechnicalDetail(
                kind="command_line", value="schtasks /create /tn Updater", start_line=3, end_line=3
            )
        )
        extraction.technical_details.append(
            TechnicalDetail(kind="other", value=ADDRESS, start_line=6, end_line=6)
        )
        extraction.mentions.append(
            EntityMention(surface_text="PlugX", entity_kind="malware", start_line=4, end_line=4)
        )
        # Evidence of an extraction that is not the active one is not searched.
        older = Extraction(
            document={}, prompt_version="p", schema_version="s", model_alias="e", model_id="m"
        )
        report.extractions.append(older)
        older.mentions.append(
            EntityMention(surface_text="Gh0st", entity_kind="malware", start_line=5, end_line=5)
        )
        session.commit()

    def snippet(words: str) -> tuple:
        # The report's one section is always its nearest in meaning, so it
        # is a snippet of every search; what the words matched comes first.
        (hit,) = find(client, keys, words)["results"]
        found = hit["snippets"][0]
        return found["kind"], found["text"], found["detail_kind"], found["start_line"]

    assert snippet("decompiled loaders") == ("figure", "A decompiled loader routine.", None, 7)
    assert snippet("SCHTASKS") == (
        "technical_detail",
        "schtasks /create /tn Updater",
        "command_line",
        3,
    )
    # Details and names are matched as written, not by their stem.
    assert snippet("schtask")[0] == "section"
    assert snippet("https://c2.example/a?x=1&y=2")[:2] == ("technical_detail", ADDRESS)
    # Nothing in a query is an operator.
    for words in ('it\'s a \\ "quoted" :* & | ! <-> ( thing', "'", "the of"):
        assert snippet(words)[0] == "section"
    assert snippet("plugx") == ("mention", "PlugX", "malware", 4)
    assert snippet("Gh0st")[0] == "section"
    hit = find(client, keys)["results"][0]
    assert hit["summary"] == {
        "behaviors": 0,
        "technical_details": 2,
        "commands": 1,
        "figures": 1,
        "techniques": 0,
    }


def test_a_search_still_answers_when_the_query_cannot_be_embedded(
    client: TestClient, keys, corpus, embedder
) -> None:
    worded = corpus("Worded", sections=[(None, "Scheduled tasks for persistence.", 50)])
    corpus("Meant", sections=[(None, "A registry run key.", 1)])
    embedder.down = True
    found = find(client, keys, "persistence")
    assert (found["semantic"], ids(found)) == (False, [worded])


def test_without_a_query_reports_are_listed_newest_first(
    client: TestClient, keys, corpus, embedder
) -> None:
    old = corpus("Old", published_on=date(2020, 1, 1))
    undated = corpus("Undated")  # dated by its ingestion, which is today
    recent = corpus("Recent", published_on=date(2024, 5, 1))
    corpus("Unpublished", active=False)
    found = find(client, keys, "  ")
    assert (ids(found), found["semantic"], embedder.calls) == ([undated, recent, old], False, [])
    assert [hit["score"] for hit in found["results"]] == [None] * 3
    assert found["has_more"] is False
    cut = find(client, keys, limit=1)
    assert (ids(cut), cut["has_more"]) == ([undated], True)
    assert find(client, keys, limit=3)["has_more"] is False
    assert ids(find(client, keys, published_from="2021-01-01", published_to="2024-12-31")) == [
        recent
    ]


def test_a_long_report_does_not_keep_others_out_of_a_list(
    client: TestClient, keys, corpus, embedder
) -> None:
    # More passages than a list holds, each a better match than any other
    # report's: by words in one report, by meaning in the other.
    assert query.LIST_SIZE < 60
    near = direction(MEANINGS["exfiltration"])
    farther = [
        0.8 if at == MEANINGS["exfiltration"] else 0.6 if at == 40 else 0.0 for at in range(1024)
    ]
    worded = corpus(
        "Long, by words",
        sections=[(None, "Beacon after beacon after beacon.", 70 + at) for at in range(60)],
    )
    meant = corpus("Long, by meaning", sections=[(None, "Data left the network.", near)] * 60)
    short_worded = [
        corpus(f"Short {n}", sections=[(None, "A beacon was seen once.", 200 + n)])
        for n in range(4)
    ]
    short_meant = [
        corpus(f"Near {n}", sections=[(None, "Archives were staged.", farther)]) for n in range(4)
    ]

    found = find(client, keys, "beacon", limit=50, min_quality=0)
    assert set(short_worded) < set(ids(found))
    assert ids(found)[0] == worded
    assert len(found["results"][0]["snippets"]) == query.SNIPPETS
    found = find(client, keys, "exfiltration", limit=50, min_quality=0)
    assert set(short_meant) < set(ids(found))
    assert ids(found)[0] == meant
    # Every word in one passage finds them too, with nothing matched by meaning.
    response = client.post(
        "/search",
        headers=keys["reader"],
        json={"query": "beacon", "all_words": True, "limit": 50},
    )
    assert sorted(ids(response.json())) == sorted([worded, *short_worded])


def test_units_are_fused_by_rank() -> None:
    fused = query.fuse(
        [
            [("section", 1, 10, 1), ("section", 2, 20, 2)],
            [("section", 2, 20, 1), ("behavior", 1, 10, 2)],
        ]
    )
    assert fused == {
        10: [(1 / 61, "section", 1), (1 / 62, "behavior", 1)],
        20: [(1 / 62 + 1 / 61, "section", 2)],
    }


def test_a_report_takes_three_places_of_a_list_and_keeps_its_other_units() -> None:
    # Report 10 has four units ahead of report 20's one.
    rows = [(1, 10), (2, 10), (3, 10), (4, 10), (5, 20), (6, 10)]
    placed = query._placed("section", rows)
    # The fourth and the sixth take no place: report 20 is at 4, not 5.
    assert [(unit, rank) for _, unit, _, rank in placed] == [
        (1, 1),
        (2, 2),
        (3, 3),
        (4, 4),
        (5, 4),
        (6, 5),
    ]
    # A unit that is fourth of its report in two lists is still counted in
    # both, and can be the report's best.
    fused = query.fuse([placed, query._placed("section", [(7, 10), (8, 10), (9, 10), (4, 10)])])
    assert fused[10][0] == (2 / 64, "section", 4)
    # One extra report tells even a caller asking for 50 that there are more.
    many = query._placed("section", [(unit, unit) for unit in range(1, 80)])
    assert len(many) == query.LIST_SIZE + 1


def test_the_report_limit_counts_reports_across_batches(
    client: TestClient, keys, corpus, monkeypatch
) -> None:
    # The first report alone fills the initial batch of units.
    monkeypatch.setattr(query, "UNITS_READ", 10)
    corpus("Long", sections=[(None, "beacon beacon", 1)] * 12)
    for n in range(51):
        corpus(str(n), sections=[(None, "beacon", 2)])
    best_quality = corpus("Last", quality=0.9, sections=[(None, "beacon", 2)])
    response = client.post(
        "/search", headers=keys["reader"], json={"query": "beacon", "all_words": True, "limit": 50}
    )
    assert response.status_code == 200, response.text
    found = response.json()
    assert len(set(ids(found))) == 50
    assert found["has_more"] is True
    # More than a full list of distinct matches are below this threshold.
    body = {"query": "beacon", "all_words": True, "filters": {"min_quality": 0.9}}
    found = client.post("/search", headers=keys["reader"], json=body).json()
    assert (ids(found), found["below_quality"], found["has_more"]) == ([best_quality], 52, False)


# Quality


@pytest.mark.parametrize("exact", [True, False])
def test_low_quality_passages_cannot_fill_the_ranked_lists(
    client: TestClient, keys, corpus, exact
) -> None:
    # More than fifty passages rank ahead of the only eligible report,
    # both by words and by meaning. Each report counts just once.
    for n in range(17):
        corpus(str(n), quality=0.1, sections=[(None, "phishing phishing", 3)] * 3)
    good = corpus("Good", quality=0.9, sections=[(None, "phishing", 1)])
    body = {"query": "phishing", "all_words": exact, "limit": 50}
    found = client.post("/search", headers=keys["reader"], json=body).json()
    assert (ids(found), found["below_quality"], found["has_more"]) == ([good], 17, False)
    body["filters"] = {"min_quality": 0}
    all_reports = client.post("/search", headers=keys["reader"], json=body).json()
    assert len(set(ids(all_reports))) == 18
    assert good in ids(all_reports)
    assert (all_reports["below_quality"], all_reports["has_more"]) == (0, False)


def test_reports_below_the_quality_threshold_are_counted_not_shown(
    client: TestClient, keys, corpus, embedder
) -> None:
    good = corpus("Good", sections=[(None, "Persistence by a service.", 1)], quality=0.5)
    poor = corpus("Poor", sections=[(None, "Persistence, briefly.", 1)], quality=0.1)
    raised = corpus(
        "Raised", sections=[(None, "Persistence again.", 1)], quality=0.1, quality_override=0.9
    )
    found = find(client, keys, "persistence")
    assert (sorted(ids(found)), found["below_quality"]) == ([good, raised], 1)
    assert {hit["id"]: hit["quality"] for hit in found["results"]} == {good: 0.5, raised: 0.9}
    everything = find(client, keys, "persistence", min_quality=0)
    assert (sorted(ids(everything)), everything["below_quality"]) == ([good, poor, raised], 0)
    listed = find(client, keys, min_quality=0.6)
    assert (ids(listed), listed["below_quality"], listed["min_quality"]) == ([raised], 2, 0.6)


# Filters


@pytest.fixture
def filtered(corpus, committed: sessionmaker[Session]) -> dict[str, int]:
    """Two reports that differ in everything a filter looks at."""
    one = corpus(
        "One",
        sections=[(None, "Persistence by a scheduled task.", 1)],
        behaviors=[("A scheduled task was created.", 1), ("PowerShell ran a script.", 5)],
        publisher="Vendor Labs",
        published_on=date(2024, 3, 1),
    )
    two = corpus(
        "Two",
        sections=[(None, "Persistence by a service.", 1)],
        behaviors=[("A service was installed.", 1)],
        publisher="Other Corp",
    )
    with committed() as session:
        old, new = AttackVersion(version="15.0"), AttackVersion(version="16.0", is_current=True)
        session.add_all([old, new])
        session.flush()

        def technique(release: AttackVersion, attack_id: str, **fields) -> Technique:
            row = Technique(
                attack_version_id=release.id,
                attack_id=attack_id,
                stix_id=f"attack-pattern--{attack_id}-{release.version}",
                name=attack_id,
                **fields,
            )
            session.add(row)
            session.flush()
            return row

        def sub_technique(attack_id: str) -> Technique:
            parent = technique(new, attack_id.split(".")[0])
            return technique(new, attack_id, parent_id=parent.id)

        task = sub_technique("T1053.005")
        powershell = sub_technique("T1059.001")
        service = sub_technique("T1543.003")
        technique(new, "T1035", revoked=True, revoked_by_id=service.id)
        # Report two was mapped against the older release, under the ID
        # that the current release has revoked in favor of T1543.003.
        old_service = technique(old, "T1035")

        def map_to(report_id: int, release: AttackVersion, *pairs: tuple[int, Technique]) -> None:
            extraction = extraction_of(session, report_id)
            run = MappingRun(
                extraction_id=extraction.id,
                report_id=report_id,
                attack_version_id=release.id,
                kind=MappingRunKind.MODEL,
                prompt_version="m",
                model_alias="mapping",
                model_id="m",
            )
            session.add(run)
            session.flush()
            for ordinal, mapped in pairs:
                behavior = session.query(Behavior).filter_by(
                    extraction_id=extraction.id, ordinal=ordinal
                )
                session.add(
                    BehaviorTechnique(
                        behavior_id=behavior.one().id,
                        extraction_id=extraction.id,
                        mapping_run_id=run.id,
                        attack_version_id=release.id,
                        technique_id=mapped.id,
                        classification="supported",
                        confidence="high",
                        is_active=mapped is not powershell,
                    )
                )

        map_to(one, new, (1, task), (2, powershell))
        map_to(two, old, (1, old_service))

        def entity(kind: str, name: str, *aliases: str) -> Entity:
            row = Entity(kind=kind, name=name)
            row.aliases += [
                EntityAlias(alias=alias, source="operator") for alias in (name, *aliases)
            ]
            session.add(row)
            session.flush()
            return row

        apt29 = entity("actor", "APT29", "Cozy Bear")
        mimikatz = entity("tool", "Mimikatz")
        plugx = entity("malware", "PlugX")
        first = extraction_of(session, one)
        mention = EntityMention(
            surface_text="Cozy Bear",
            entity_kind="actor",
            start_line=1,
            end_line=1,
            status="resolved",
            entity_id=apt29.id,
            resolved_kind="actor",
            resolved_at=datetime.now(UTC),
        )
        first.mentions.append(mention)
        first.technical_details.append(
            TechnicalDetail(
                kind="file_path", value="C:\\a.exe", platform="Windows", start_line=2, end_line=2
            )
        )
        session.flush()
        session.add_all(
            [
                ReportEntity(report_id=one, entity_id=apt29.id, mention_id=mention.id),
                ReportEntity(report_id=one, entity_id=mimikatz.id, asserted_by_key_prefix="op"),
                ReportEntity(report_id=two, entity_id=plugx.id, asserted_by_key_prefix="op"),
            ]
        )
        sector, bare = Tag(key="sector", value="energy"), Tag(key="reviewed")
        cluster = Cluster(name="Campaign X")
        session.add_all([sector, bare, cluster])
        session.flush()
        session.add_all(
            [ReportTag(report_id=one, tag_id=sector.id), ReportTag(report_id=two, tag_id=bare.id)]
        )
        session.get(Report, two).cluster_id = cluster.id
        session.query(Behavior).filter_by(extraction_id=first.id, ordinal=1).update(
            {"verified": True, "verified_at": datetime.now(UTC)}
        )
        session.commit()
        return {"one": one, "two": two, "cluster": cluster.id}


@pytest.mark.parametrize(
    ("filters", "expected"),
    [
        ({}, ["one", "two"]),
        ({"techniques": ["t1053.005"]}, ["one"]),
        ({"techniques": ["T1053"]}, ["one"]),  # a technique includes its sub-techniques
        ({"techniques": ["T1059.001"]}, []),  # that mapping is not active
        ({"techniques": ["T1543.003"]}, ["two"]),  # mapped under the ID it replaced
        ({"techniques": ["T1543"]}, ["two"]),  # and so under its technique
        ({"techniques": ["T1035"]}, ["two"]),
        ({"techniques": ["T1053", "T1543"]}, []),  # every value must match
        ({"actors": ["cozy bear"]}, ["one"]),
        ({"actors": ["Mimikatz"]}, []),  # a tool, not an actor
        ({"tools": ["mimikatz"]}, ["one"]),
        ({"tools": ["PLUGX"]}, ["two"]),
        ({"platforms": ["windows"]}, ["one"]),
        ({"publisher": "vendor labs"}, ["one"]),
        ({"tags": [{"key": "sector"}]}, ["one"]),
        ({"tags": [{"key": "sector", "value": "energy"}]}, ["one"]),
        ({"tags": [{"key": "sector", "value": "water"}]}, []),
        ({"tags": [{"key": "reviewed", "value": None}]}, ["two"]),
        ({"published_to": "2024-12-31"}, ["one"]),
        ({"verified": True}, ["one"]),
        ({"verified": False}, ["two"]),
        ({"actors": ["APT29"], "publisher": "Other Corp"}, []),
    ],
)
def test_filters_pick_the_reports(
    client: TestClient, keys, filtered, embedder, filters, expected
) -> None:
    wanted = sorted(filtered[name] for name in expected)
    assert sorted(ids(find(client, keys, **filters))) == wanted
    # The same reports, whether or not there is something to rank them by.
    assert sorted(ids(find(client, keys, "persistence", **filters))) == wanted


def test_a_platform_and_a_publisher_match_by_their_words(
    client: TestClient, keys, filtered, committed
) -> None:
    with committed() as session:
        second = extraction_of(session, filtered["two"])
        second.technical_details.extend(
            TechnicalDetail(
                kind="file_path", value="/a", platform=platform, start_line=2, end_line=2
            )
            for platform in ("Linux (VMware ESXi)", "browser/JavaScript", "C++ (Windows-only)")
        )
        session.commit()
    one, two = filtered["one"], filtered["two"]
    for filters, expected in (
        ({"platforms": ["linux"]}, [two]),
        ({"platforms": ["ESXi"]}, [two]),
        ({"platforms": ["vmware esxi"]}, [two]),
        ({"platforms": ["Windows"]}, [one, two]),
        ({"platforms": ["Linux", "JavaScript"]}, [two]),
        # A part of a word is not the word.
        ({"platforms": ["Java"]}, []),
        ({"platforms": ["Win"]}, []),
        # Nothing in a value is an operator of a pattern.
        ({"platforms": ["C++"]}, [two]),
        ({"platforms": ["(Windows-only)"]}, [two]),
        ({"platforms": [".*"]}, []),
        ({"platforms": ["Linux|Windows"]}, []),
        ({"publisher": "vendor"}, [one]),
        ({"publisher": "Labs"}, [one]),
        ({"publisher": "Vend"}, []),
        ({"publisher": "corp"}, [two]),
    ):
        assert sorted(ids(find(client, keys, **filters))) == sorted(expected), filters


def test_an_empty_search_names_the_filter_values_that_match_nothing(
    client: TestClient, keys, filtered, embedder, committed
) -> None:
    with committed() as session:
        # An actor that no report is linked to is not offered in place of a name.
        unlinked = Entity(kind="actor", name="Cozy Kitten")
        unlinked.aliases.append(EntityAlias(alias="Cozy Kitten", source="operator"))
        session.add(unlinked)
        session.commit()
    found = find(
        client,
        keys,
        actors=["APT29", "Cozy", "cozy kitten"],
        tools=["vssadmin", "Mimi_", "Cozy Kitten"],
        techniques=["T1053", "T9999"],
        platforms=["Windows", "Solaris"],
        publisher="Nobody",
        tags=[{"key": "sector", "value": "water"}, {"key": "sector"}, {"key": "region"}],
    )
    assert found["results"] == []
    unknown = {"similar": [], "known": False, "mentioned": False}
    assert found["unmatched"] == [
        {"filter": "tags", "value": "sector=water"} | unknown,
        {"filter": "tags", "value": "region"} | unknown,
        unknown | {"filter": "actors", "value": "Cozy", "similar": ["APT29"]},
        # The database has this actor, in any case, and no report is linked to it.
        unknown | {"filter": "actors", "value": "cozy kitten", "known": True},
        {"filter": "tools", "value": "vssadmin"} | unknown,
        {"filter": "tools", "value": "Mimi_"} | unknown,
        # An actor's name is not a tool's.
        {"filter": "tools", "value": "Cozy Kitten"} | unknown,
        {"filter": "techniques", "value": "T9999"} | unknown,
        {"filter": "platforms", "value": "Solaris"} | unknown,
        {"filter": "publisher", "value": "Nobody"} | unknown,
    ]
    # With a query too, and a tool is offered for a part of its name.
    found = find(client, keys, "persistence", tools=["plug"])
    assert (found["results"], found["unmatched"]) == (
        [],
        [unknown | {"filter": "tools", "value": "plug", "similar": ["PlugX"]}],
    )
    # Each value matches a report and no report matches both: no value is at fault.
    found = find(client, keys, actors=["APT29"], publisher="Other Corp")
    assert (found["results"], found["unmatched"]) == ([], [])
    # Nothing is named when reports matched, shown or hidden by the threshold.
    assert find(client, keys, actors=["APT29"])["unmatched"] == []
    for words in (None, "persistence"):
        found = find(client, keys, words, actors=["APT29"], tools=["Mimikatz"], min_quality=0.9)
        assert (found["results"], found["below_quality"], found["unmatched"]) == ([], 1, [])


def test_a_hit_counts_the_techniques_its_list_leaves_out(
    client: TestClient, keys, filtered, embedder, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(query, "MAX_LISTED", 0)
    hits = {hit["id"]: hit for hit in find(client, keys)["results"]}
    one = hits[filtered["one"]]
    assert (one["techniques"], one["summary"]["techniques"]) == ([], 1)


def test_a_hit_names_its_actors_techniques_and_cluster(
    client: TestClient, keys, filtered, embedder
) -> None:
    hits = {hit["id"]: hit for hit in find(client, keys, cluster_id=filtered["cluster"])["results"]}
    assert list(hits) == [filtered["two"]]
    hits |= {hit["id"]: hit for hit in find(client, keys)["results"]}
    one, two = hits[filtered["one"]], hits[filtered["two"]]
    assert (one["actors"], one["techniques"], one["cluster_id"]) == (["APT29"], ["T1053.005"], None)
    assert (two["actors"], two["techniques"], two["cluster_id"]) == (
        [],
        ["T1035"],
        filtered["cluster"],
    )
    assert (one["cluster_name"], two["cluster_name"]) == (None, "Campaign X")
    assert (one["summary"]["techniques"], two["summary"]["techniques"]) == (1, 1)
    assert (one["title"], one["publisher"], one["published_on"]) == (
        "One",
        "Vendor Labs",
        "2024-03-01",
    )


def test_the_values_of_the_publisher_and_platform_filters_are_listed(
    client: TestClient, keys, filtered, corpus, committed
) -> None:
    # The same publisher in another case is one value; a report that is
    # not searched adds none.
    again = corpus("Three", publisher="vendor labs")
    corpus("Four", publisher="Vendor Labs")
    corpus("Unpublished", active=False, publisher="Nobody")
    with committed() as session:
        third = extraction_of(session, again)
        third.technical_details.extend(
            TechnicalDetail(
                kind="file_path", value=value, platform=platform, start_line=2, end_line=2
            )
            for value, platform in (
                ("/a", "Linux"),
                ("C:\\b", "windows"),
                ("C:\\c", "Windows"),
                ("d", None),
            )
        )
        session.commit()
    assert client.get("/search/values").status_code == 401
    response = client.get("/search/values", headers=keys["reader"])
    assert response.status_code == 200, response.text
    assert response.json() == {
        "publishers": ["Other Corp", "Vendor Labs"],
        "platforms": ["Linux", "Windows"],
        # No report states a target (`test_target_search`).
        "sectors": [],
        "locations": [],
    }
    # Either spelling is a value the filter takes.
    assert len(ids(find(client, keys, publisher="Vendor Labs"))) == 3
    found = find(client, keys, platforms=["WINDOWS"], publisher="vendor labs")
    assert sorted(ids(found)) == [filtered["one"], again]


# Counting techniques


def count(client: TestClient, keys, limit: int = 20, rollup: bool = False, **filters) -> dict:
    body = {"filters": filters, "limit": limit, "rollup": rollup}
    response = client.post("/search/techniques", headers=keys["reader"], json=body)
    assert response.status_code == 200, response.text
    return response.json()


def counts(counted: dict) -> list[tuple[str, int, int]]:
    return [(row["attack_id"], row["reports"], row["activities"]) for row in counted["techniques"]]


def test_techniques_are_counted_over_the_reports_the_filters_pick(
    client: TestClient, keys, filtered, corpus, committed
) -> None:
    # A third report in report two's cluster, with two behaviors under
    # one technique and one under another; a fourth that is not searched.
    three = corpus(
        "Three",
        behaviors=[("A service was installed.", 1), ("Another service.", 1), ("A task.", 1)],
        published_on=date(2025, 6, 1),
    )
    hidden = corpus("Unpublished", behaviors=[("A task.", 1)], active=False)
    with committed() as session:
        current = session.query(AttackVersion).filter_by(is_current=True).one()
        by_id = {
            row.attack_id: row
            for row in session.query(Technique).filter_by(attack_version_id=current.id)
        }
        by_id["T1543.003"].name = "Windows Service"
        by_id["T1543.003"].tactics = ["persistence", "privilege-escalation"]
        for report_id, pairs in (
            (three, [(1, "T1543.003"), (2, "T1543.003"), (3, "T1053.005")]),
            (hidden, [(1, "T1053.005")]),
        ):
            extraction = extraction_of(session, report_id)
            run = MappingRun(
                extraction_id=extraction.id,
                report_id=report_id,
                attack_version_id=current.id,
                kind=MappingRunKind.MODEL,
                prompt_version="m",
                model_alias="mapping",
                model_id="m",
            )
            session.add(run)
            session.flush()
            for ordinal, attack_id in pairs:
                behavior = (
                    session.query(Behavior)
                    .filter_by(extraction_id=extraction.id, ordinal=ordinal)
                    .one()
                )
                session.add(
                    BehaviorTechnique(
                        behavior_id=behavior.id,
                        extraction_id=extraction.id,
                        mapping_run_id=run.id,
                        attack_version_id=current.id,
                        technique_id=by_id[attack_id].id,
                        classification="supported",
                        confidence="high",
                    )
                )
        session.get(Report, three).cluster_id = filtered["cluster"]
        session.commit()

    counted = count(client, keys)
    # Report two's mapping under the revoked T1035 counts as T1543.003, and
    # with report three it is one cluster. The inactive mapping of report
    # one to T1059.001 and the unpublished report count nothing.
    assert counts(counted) == [("T1053.005", 2, 2), ("T1543.003", 2, 1)]
    assert counted["techniques"][1] | {"reports": 0, "activities": 0} == {
        "attack_id": "T1543.003",
        "name": "Windows Service",
        "tactics": ["persistence", "privilege-escalation"],
        "reports": 0,
        "activities": 0,
    }
    assert (counted["reports"], counted["activities"], counted["techniques_total"]) == (3, 2, 2)
    assert (counted["min_quality"], counted["below_quality"], counted["unmatched"]) == (0.3, 0, [])

    assert counts(count(client, keys, rollup=True)) == [("T1053", 2, 2), ("T1543", 2, 1)]
    cut = count(client, keys, limit=1)
    assert (counts(cut), cut["techniques_total"]) == ([("T1053.005", 2, 2)], 2)
    # The filters pick the reports, and every technique of those is counted.
    dated = count(client, keys, published_from="2025-01-01", published_to="2025-12-31")
    assert (counts(dated), dated["reports"]) == ([("T1053.005", 1, 1), ("T1543.003", 1, 1)], 1)
    assert counts(count(client, keys, techniques=["T1053"], publisher="Vendor Labs")) == [
        ("T1053.005", 1, 1)
    ]
    clustered = count(client, keys, cluster_id=filtered["cluster"])
    assert (counts(clustered), clustered["reports"], clustered["activities"]) == (
        [("T1543.003", 2, 1), ("T1053.005", 1, 1)],
        2,
        1,
    )


def test_a_count_leaves_out_reports_below_the_quality_threshold_and_names_what_matched_nothing(
    client: TestClient, keys, filtered, committed
) -> None:
    with committed() as session:
        session.get(Report, filtered["two"]).quality_score = 0.1
        session.commit()
    counted = count(client, keys)
    assert (counts(counted), counted["reports"], counted["below_quality"]) == (
        [("T1053.005", 1, 1)],
        1,
        1,
    )
    everything = count(client, keys, min_quality=0)
    assert (len(everything["techniques"]), everything["reports"], everything["below_quality"]) == (
        2,
        2,
        0,
    )
    nothing = count(client, keys, tags=[{"key": "sector", "value": "finance"}])
    assert (nothing["techniques"], nothing["reports"], nothing["techniques_total"]) == ([], 0, 0)
    assert nothing["unmatched"] == [
        {
            "filter": "tags",
            "value": "sector=finance",
            "similar": [],
            "known": False,
            "mentioned": False,
        }
    ]


def test_counting_needs_a_key_and_a_request_it_knows(client: TestClient, keys) -> None:
    assert client.post("/search/techniques", json={}).status_code == 401
    empty = client.post("/search/techniques", headers=keys["reader"], json={})
    assert (empty.status_code, empty.json()["techniques"]) == (200, [])
    for body in ({"limit": 201}, {"query": "x"}, {"filters": {"techniques": ["1053"]}}):
        response = client.post("/search/techniques", headers=keys["reader"], json=body)
        assert response.status_code == 422, body


# The request


def test_search_needs_a_key(client: TestClient, keys) -> None:
    assert client.post("/search", json={}).status_code == 401
    assert client.post("/search", headers=keys["reader"], json={}).status_code == 200


@pytest.mark.parametrize(
    "body",
    [
        {"query": "x" * 1001},
        {"limit": 0},
        {"limit": 51},
        {"filters": {"techniques": ["1053"]}},
        {"filters": {"techniques": ["T1053.5"]}},
        {"filters": {"actors": [""]}},
        {"filters": {"actors": ["a\x00b"]}},
        {"filters": {"actors": ["a"] * 21}},
        {"filters": {"tags": [{"key": "Sector"}]}},
        {"filters": {"min_quality": 1.5}},
        {"filters": {"state": "ready"}},
        {"filters": {"published_from": "yesterday"}},
        {"page": 2},
    ],
)
def test_a_request_that_is_not_a_search_is_refused(client: TestClient, keys, body) -> None:
    response = client.post("/search", headers=keys["reader"], json=body)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_request"
