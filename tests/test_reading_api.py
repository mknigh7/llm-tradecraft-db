"""What a consumer reads of a report: its summary, numbered text, and
evidence (design 7.4, 8.1, 8.5)."""

import pytest
from conftest import bearer
from fastapi.testclient import TestClient
from published import MARKDOWN
from sqlalchemy.orm import Session, sessionmaker

from llm_tradecraft_db.db.enums import ApiKeyRole
from llm_tradecraft_db.db.models import BehaviorTechnique, Report

# The numbered text


def test_the_source_is_the_confirmed_text_with_a_number_on_every_line(
    client: TestClient, keys, published
) -> None:
    body = client.get(f"/reports/{published.report}/source", headers=keys["reader"]).json()
    assert (body["report_id"], body["line_count"]) == (published.report, 6)
    assert (body["start_line"], body["end_line"]) == (1, 6)
    lines = body["text"].split("\n")
    assert lines == [f"L{n:06d}: {line}" for n, line in enumerate(MARKDOWN.split("\n"), start=1)]
    assert lines[2] == "L000003: The actor ran schtasks to stay."


@pytest.mark.parametrize(
    ("lines", "expected"),
    [("3-4", (3, 4)), ("5", (5, 5)), ("5-900", (5, 6)), ("1-6", (1, 6))],
)
def test_a_range_of_lines_keeps_their_numbers(
    client: TestClient, keys, published, lines: str, expected: tuple[int, int]
) -> None:
    response = client.get(
        f"/reports/{published.report}/source?lines={lines}", headers=keys["reader"]
    )
    body = response.json()
    assert (body["start_line"], body["end_line"]) == expected
    numbered = body["text"].split("\n")
    assert len(numbered) == expected[1] - expected[0] + 1
    assert numbered[0].startswith(f"L{expected[0]:06d}: ")


@pytest.mark.parametrize("lines", ["0", "7", "4-3", "a-b", "3-", "-3", "3,4", ""])
def test_a_range_outside_the_text_is_refused(
    client: TestClient, keys, published, lines: str
) -> None:
    response = client.get(
        f"/reports/{published.report}/source?lines={lines}", headers=keys["reader"]
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_request"


def test_the_enriched_text_adds_figure_blocks_without_numbers(
    client: TestClient, keys, published
) -> None:
    body = client.get(f"/reports/{published.report}/enriched", headers=keys["reader"]).json()
    lines = body["text"].split("\n")
    at = lines.index("L000004: ![Process tree](https://vendor.example/tree.png)")
    assert lines[at + 1 : at + 7] == [
        "<<< figure F1 >>>",
        "caption: Process tree",
        "description: A process tree under cmd.exe.",
        "text in the image:",
        "cmd.exe /c schtasks",
        "<<< end figure F1 >>>",
    ]
    # Every line of the text keeps its number, and the irrelevant figure adds nothing.
    assert lines[at + 7] == "L000005: MgBot was loaded."
    assert sum(line.startswith("L0") for line in lines) == 6
    assert "F2" not in body["text"]

    outside = client.get(f"/reports/{published.report}/enriched?lines=5-6", headers=keys["reader"])
    assert "<<<" not in outside.json()["text"]
    inside = client.get(f"/reports/{published.report}/enriched?lines=4", headers=keys["reader"])
    assert inside.json()["text"].split("\n")[1] == "<<< figure F1 >>>"


def test_text_is_served_once_confirmed(client: TestClient, keys, published) -> None:
    for path in ("source", "enriched"):
        unconfirmed = client.get(f"/reports/{published.twin}/{path}", headers=keys["reader"])
        assert unconfirmed.status_code == 409
        assert client.get(f"/reports/999999/{path}", headers=keys["reader"]).status_code == 404
        assert client.get(f"/reports/{published.report}/{path}").status_code == 401


# Evidence


def test_evidence_is_the_active_extraction_with_its_citations(
    client: TestClient, keys, published
) -> None:
    response = client.get(f"/reports/{published.report}/evidence", headers=keys["reader"])
    assert response.status_code == 200
    body = response.json()
    assert body["report_id"] == published.report
    assert body["extraction"]["id"] == published.active
    assert body["extraction"]["active"] is True
    assert body["extraction"]["model_id"] == "provider/model"
    assert "not verified" in body["notice"]
    assert body["limitations"] == ["The appendix was an image."]

    first, second = body["behaviors"]
    assert (first["id"], first["ordinal"]) == (published.first, 1)
    assert first["statement"] == "The actor created a scheduled task."
    assert (first["classification"], first["confidence"]) == ("report_supported", "high")
    assert (first["verified"], first["verified_at"]) == (False, None)
    assert first["sources"] == [
        {"start_line": 3, "end_line": 3, "figure_id": None, "figure_ordinal": None},
        {"start_line": None, "end_line": None, "figure_id": published.figure, "figure_ordinal": 1},
    ]
    (mapping,) = first["mappings"]
    created = mapping["run"].pop("created_at")
    assert created is not None
    assert mapping == {
        "id": published.mapping,
        "attack_id": "T1053",
        "name": "Technique T1053",
        "attack_version": "17.0",
        "run": {"id": published.run, "kind": "upgrade_remap"},
        "classification": "supported",
        "confidence": "high",
        "rationale": "It names the tool.",
        "needs_review": True,
        "review_reason": "deprecated",
        "remapped_from": {"attack_id": "T1053", "attack_version": "16.1"},
    }
    assert first["procedures"] == [
        {
            "id": published.procedure,
            "technique_attack_id": "T1053",
            "name": "schtasks at logon",
            "description": None,
            "platform": None,
        }
    ]
    assert (second["id"], second["mappings"], second["procedures"]) == (published.second, [], [])

    (detail,) = body["technical_details"]
    assert detail["behavior_id"] == published.first
    assert (detail["kind"], detail["value"]) == ("command_line", "schtasks /create /tn Updater")
    assert (detail["platform"], detail["start_line"], detail["end_line"]) == ("windows", 3, 3)

    named, unnamed = body["mentions"]
    assert (named["surface_text"], named["status"]) == ("Evasive Panda", "resolved")
    assert named["entity"] == {"id": published.panda, "name": "Evasive Panda", "kind": "actor"}
    assert named["entity_kind"] == "actor"
    assert (unnamed["surface_text"], unnamed["status"]) == ("MgBot", "unresolved")
    assert (unnamed["entity"], unnamed["figure_ordinal"]) == (None, 1)


def test_an_earlier_extraction_is_served_by_id(client: TestClient, keys, published) -> None:
    path = f"/reports/{published.report}/evidence"
    body = client.get(f"{path}?extraction={published.old}", headers=keys["reader"]).json()
    assert (body["extraction"]["id"], body["extraction"]["active"]) == (published.old, False)
    assert [behavior["statement"] for behavior in body["behaviors"]] == ["An older reading."]
    assert [mention["surface_text"] for mention in body["mentions"]] == ["Gone"]
    assert body["technical_details"] == []

    # Never published (its chain failed, or is still running), another
    # report's, and one that does not exist.
    for missing in (published.abandoned, published.newer, published.foreign, 999999):
        response = client.get(f"{path}?extraction={missing}", headers=keys["reader"])
        assert response.status_code == 404


def test_a_report_without_published_evidence_has_none_to_serve(
    client: TestClient, keys, published
) -> None:
    for unpublished in (published.twin, published.other):
        response = client.get(f"/reports/{unpublished}/evidence", headers=keys["reader"])
        assert response.status_code == 409
    assert client.get("/reports/999999/evidence", headers=keys["reader"]).status_code == 404
    assert client.get(f"/reports/{published.report}/evidence").status_code == 401


# The report itself


def test_a_report_shows_its_job_quality_actors_and_relations(
    client: TestClient, keys, published, committed: sessionmaker[Session]
) -> None:
    detail = client.get(f"/reports/{published.report}", headers=keys["reader"]).json()
    assert detail["latest_job"] == {
        "id": published.job,
        "kind": "quality_scoring",
        "state": "succeeded",
        "error": None,
    }
    assert (detail["quality"], detail["quality_score"], detail["quality_override"]) == (
        0.6,
        0.6,
        None,
    )
    assert detail["quality_breakdown"] == {"version": "quality-1"}
    assert detail["actors"] == ["Evasive Panda"]
    assert detail["techniques"] == ["T1053"]
    assert detail["active_extraction_id"] == published.active
    assert detail["summary"] == {
        "behaviors": 2,
        "technical_details": 1,
        "commands": 1,
        "figures": 1,
    }
    assert detail["cluster_id"] == published.cluster
    assert detail["cluster"] == {"id": published.cluster, "name": "Panda activity"}
    assert detail["campaigns"] == [
        {
            "id": published.campaign,
            "name": "Spring exercise",
            "status": "planned",
            "behaviors": 1,
            "superseded_behaviors": 1,
        }
    ]
    (duplicate,) = detail["duplicates"]
    assert (duplicate["id"], duplicate["state"], duplicate["title"]) == (
        published.twin,
        "awaiting_review",
        "Same bytes",
    )
    assert (duplicate["same_content"], duplicate["same_url"]) == (True, False)

    with committed() as session:
        session.get(Report, published.report).quality_override = 0.1
        session.commit()
    detail = client.get(f"/reports/{published.report}", headers=keys["reader"]).json()
    assert (detail["quality"], detail["quality_score"], detail["quality_override"]) == (
        0.1,
        0.6,
        0.1,
    )

    twin = client.get(f"/reports/{published.twin}", headers=keys["reader"]).json()
    assert (twin["latest_job"], twin["quality"], twin["summary"]) == (None, None, None)
    assert (twin["actors"], twin["techniques"], twin["cluster"], twin["campaigns"]) == (
        [],
        [],
        None,
        [],
    )
    assert [other["id"] for other in twin["duplicates"]] == [published.report]


def test_the_list_carries_the_summary_and_filters_by_title_and_review(
    client: TestClient, keys, published
) -> None:
    reader = keys["reader"]
    listed = {report["id"]: report for report in client.get("/reports", headers=reader).json()}
    assert set(listed) == {published.report, published.twin, published.other}
    row = listed[published.report]
    assert (row["latest_job"]["id"], row["quality"], row["actors"]) == (
        published.job,
        0.6,
        ["Evasive Panda"],
    )
    assert "duplicates" not in row
    assert listed[published.twin]["latest_job"] is None

    def titled(q: str) -> list[int]:
        response = client.get("/reports", headers=reader, params={"q": q})
        assert response.status_code == 200
        return [report["id"] for report in response.json()]

    assert titled("evasive panda") == [published.report]
    # The publisher is matched too.
    assert published.report in titled("VEND")
    assert titled("100% unc") == [published.report]
    # Nothing in it is a pattern.
    assert titled("100_") == []
    assert titled("%") == [published.report]
    assert len(titled("")) == 3
    assert client.get("/reports", headers=reader, params={"q": "x" * 201}).status_code == 422

    flagged = client.get("/reports?needs_review=true", headers=reader).json()
    assert [report["id"] for report in flagged] == [published.report]
    assert len(client.get("/reports?needs_review=false", headers=reader).json()) == 3


def test_a_flag_on_a_replaced_mapping_does_not_ask_for_review(
    client: TestClient, keys, published, committed: sessionmaker[Session]
) -> None:
    with committed() as session:
        mapping = session.get(BehaviorTechnique, published.mapping)
        mapping.is_active = False
        session.commit()
    assert client.get("/reports?needs_review=true", headers=keys["reader"]).json() == []


def test_counts_cover_every_state_and_the_names_awaiting_an_operator(
    client: TestClient, keys, published
) -> None:
    body = client.get("/counts", headers=keys["reader"]).json()
    assert body["reports"]["ready"] == 1
    assert body["reports"]["enriching"] == 1
    assert body["reports"]["awaiting_review"] == 1
    assert body["reports"]["failed"] == 0
    # MgBot; the name in the replaced extraction is not counted.
    assert body["unresolved_mentions"] == 1
    assert client.get("/counts").status_code == 401


# Figures and the key


def test_a_figure_is_read_with_its_description(client: TestClient, keys, published) -> None:
    body = client.get(f"/reports/{published.report}/figures/1", headers=keys["reader"]).json()
    assert (body["id"], body["ordinal"], body["anchor_line"]) == (published.figure, 1, 4)
    assert body["description"] == "A process tree under cmd.exe."
    assert body["ocr_text"] == "cmd.exe /c schtasks"
    plain = client.get(f"/reports/{published.report}/figures/2", headers=keys["reader"]).json()
    assert (plain["description"], plain["ocr_text"]) == (None, None)
    missing = client.get(f"/reports/{published.report}/figures/3", headers=keys["reader"])
    assert missing.status_code == 404
    assert client.get(f"/reports/{published.report}/figures/1").status_code == 401


@pytest.mark.parametrize("role", list(ApiKeyRole))
def test_a_key_can_ask_what_it_is(client: TestClient, make_key, role: ApiKeyRole) -> None:
    row, key = make_key(role, name="laptop")
    response = client.get("/keys/current", headers=bearer(key))
    assert response.json() == {
        "name": "laptop",
        "prefix": row.prefix,
        "role": role.value,
        "expires_at": None,
    }
    assert client.get("/keys/current").status_code == 401
