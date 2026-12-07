"""Reference data and what an operator adds to evidence: techniques,
entities and the queue of names, procedures, verification, review flags,
tags, clusters, the quality override, and the job list (design 8.1, 8.2, 8.5)."""

import pytest
from fastapi.testclient import TestClient
from helpers import make_entity, make_technique
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from llm_tradecraft_db.db.models import (
    AttackVersion,
    AuditLog,
    EntityAlias,
    EntityMention,
    Extraction,
    Job,
    Report,
    ReportEntity,
)


def actions(committed: sessionmaker[Session]) -> list[str]:
    with committed() as session:
        rows = session.scalars(
            select(AuditLog.action).where(AuditLog.action != "api_key.create").order_by(AuditLog.id)
        )
        return list(rows)


# Techniques


@pytest.fixture
def subtechnique(committed: sessionmaker[Session], published) -> None:
    with committed() as session:
        current = session.scalar(select(AttackVersion).where(AttackVersion.is_current))
        parent = session.scalar(select(AttackVersion).where(AttackVersion.is_current)).techniques[0]
        make_technique(session, current, "T1053.005", parent_id=parent.id, tactics=["persistence"])
        gone = make_technique(session, current, "T1168", revoked=True)
        gone.revoked_by_id = parent.id
        session.commit()


def test_a_technique_is_looked_up_in_the_current_release(
    client: TestClient, keys, published, subtechnique
) -> None:
    body = client.get("/techniques/T1053", headers=keys["reader"]).json()
    assert (body["attack_id"], body["attack_version"]) == ("T1053", "17.0")
    assert body["name"] == "Technique T1053"
    assert (body["parent"], body["revoked_by"]) == (None, None)
    assert body["subtechniques"] == [{"attack_id": "T1053.005", "name": "Technique T1053.005"}]

    sub = client.get("/techniques/T1053.005", headers=keys["reader"]).json()
    assert sub["parent"] == {"attack_id": "T1053", "name": "Technique T1053"}
    assert sub["tactics"] == ["persistence"]
    revoked = client.get("/techniques/T1168", headers=keys["reader"]).json()
    assert (revoked["revoked"], revoked["revoked_by"]["attack_id"]) == (True, "T1053")


def test_techniques_are_found_by_id_or_name(
    client: TestClient, keys, committed: sessionmaker[Session], published, subtechnique
) -> None:
    with committed() as session:
        current = session.scalar(select(AttackVersion).where(AttackVersion.is_current))
        names = {"T1053": "Scheduled Task/Job", "T1053.005": "Cron"}
        for technique in current.techniques:
            technique.name = names.get(technique.attack_id, technique.name)
        session.commit()

    def found(query: str) -> list[str]:
        response = client.get(f"/techniques{query}", headers=keys["reader"])
        assert response.status_code == 200, response.text
        return [row["attack_id"] for row in response.json()]

    everything = client.get("/techniques", headers=keys["reader"]).json()
    assert [row["attack_id"] for row in everything] == ["T1053", "T1053.005", "T1168"]
    assert everything[1] == {
        "attack_id": "T1053.005",
        "name": "Cron",
        "tactics": ["persistence"],
        "deprecated": False,
        "revoked": False,
        "parent": {"attack_id": "T1053", "name": "Scheduled Task/Job"},
    }
    assert everything[2]["revoked"] is True
    # A name, in any case; the parent's name brings its sub-techniques.
    assert found("?q=cron") == ["T1053.005"]
    assert found("?q=scheduled%20TASK") == ["T1053", "T1053.005"]
    assert found("?q=t1168") == ["T1168"]
    assert found("?q=1053.0") == ["T1053.005"]
    assert found("?q=%25") == []
    assert found("?q=") == ["T1053", "T1053.005", "T1168"]
    # Paged by the last ID seen.
    assert found("?limit=1") == ["T1053"]
    assert found("?limit=2&after=T1053") == ["T1053.005", "T1168"]
    assert found("?after=T1168") == []
    # Another release has its own rows.
    assert found("?version=16.1&q=cron") == []
    assert client.get("/techniques?version=9.9", headers=keys["reader"]).status_code == 404
    assert client.get("/techniques?after=nonsense", headers=keys["reader"]).status_code == 422
    assert client.get("/techniques").status_code == 401


def test_a_technique_can_be_read_from_a_named_release(client: TestClient, keys, published) -> None:
    older = client.get("/techniques/T1053?version=16.1", headers=keys["reader"])
    assert older.json()["attack_version"] == "16.1"
    for path in ("/techniques/T1053?version=9.9", "/techniques/T1059"):
        assert client.get(path, headers=keys["reader"]).status_code == 404, path
    for path in ("/techniques/t1053", "/techniques/T10533", "/techniques/G0016"):
        assert client.get(path, headers=keys["reader"]).status_code == 422, path
    assert client.get("/techniques/T1053").status_code == 401


def test_the_reports_mapped_to_a_technique_come_with_the_behaviors(
    client: TestClient, keys, published, subtechnique
) -> None:
    (report,) = client.get("/techniques/T1053/reports", headers=keys["reader"]).json()
    assert (report["id"], report["cluster_id"]) == (published.report, published.cluster)
    assert (report["publisher"], report["published_on"]) == ("Vendor", "2025-03-01")
    assert report["quality"] == 0.6
    (behavior,) = report["behaviors"]
    assert (behavior["id"], behavior["verified"]) == (published.first, False)
    # Where the behavior is from, as a report's evidence says it.
    assert behavior["sources"] == [
        {"start_line": 3, "end_line": 3, "figure_id": None, "figure_ordinal": None},
        {"start_line": None, "end_line": None, "figure_id": published.figure, "figure_ordinal": 1},
    ]
    assert behavior["mappings"] == [
        {
            "id": published.mapping,
            "attack_id": "T1053",
            "attack_version": "17.0",
            "classification": "supported",
            "confidence": "high",
            "needs_review": True,
            "review_reason": "deprecated",
        }
    ]
    # A technique the current release replaced by this one finds it too; the
    # sub-technique alone does not.
    assert client.get("/techniques/T1053.005/reports", headers=keys["reader"]).json() == []
    paged = client.get(
        f"/techniques/T1053/reports?before={published.report}", headers=keys["reader"]
    )
    assert paged.json() == []


# Entities


def test_entities_are_listed_and_found_by_alias(
    client: TestClient, keys, published, committed
) -> None:
    with committed() as session:
        tool = make_entity(session, "tool", "Mimikatz", attack_id="S0002", source="attack")
        tool.aliases.append(EntityAlias(alias="mimi", source="attack"))
        session.commit()
    listed = client.get("/entities", headers=keys["reader"]).json()
    assert [entity["name"] for entity in listed] == ["Mimikatz", "Evasive Panda"]
    assert listed[1] == {
        "id": published.panda,
        "kind": "actor",
        "name": "Evasive Panda",
        "attack_id": None,
        "source": "operator",
        "reports": 1,
        "matched_alias": None,
    }
    found = client.get("/entities?q=MIM", headers=keys["reader"]).json()
    assert [(entity["name"], entity["matched_alias"]) for entity in found] == [("Mimikatz", "mimi")]
    assert client.get("/entities?kind=actor&q=mim", headers=keys["reader"]).json() == []
    # The filter is literal text, not a pattern.
    assert client.get("/entities?q=%25", headers=keys["reader"]).json() == []
    assert client.get("/entities?q=", headers=keys["reader"]).json() == listed
    below = client.get(f"/entities?before={tool.id}&limit=1", headers=keys["reader"]).json()
    assert [entity["id"] for entity in below] == [published.panda]


def test_an_entity_shows_its_aliases_and_reports(client: TestClient, keys, published) -> None:
    body = client.get(f"/entities/actor/{published.panda}", headers=keys["reader"]).json()
    assert (body["name"], body["reports"], body["tool_kind"]) == ("Evasive Panda", 1, None)
    assert [(alias["alias"], alias["source"]) for alias in body["aliases"]] == [
        ("Evasive Panda", "operator")
    ]
    (linked,) = body["linked_reports"]
    assert (linked["id"], linked["state"]) == (published.report, "ready")
    # How it was linked: the name as written, where, and that an alias matched.
    (mention,) = linked["mentions"]
    assert mention == {
        "id": published.named,
        "surface_text": "Evasive Panda",
        "resolved_by": "alias",
        "resolved_at": mention["resolved_at"],
        "start_line": 1,
        "end_line": 1,
        "figure_id": None,
        "figure_ordinal": None,
    }
    # The kind is part of the address.
    assert (
        client.get(f"/entities/tool/{published.panda}", headers=keys["reader"]).status_code == 404
    )
    assert client.get("/entities/actor/999999", headers=keys["reader"]).status_code == 404
    assert client.get("/entities/group/1", headers=keys["reader"]).status_code == 422


def test_an_alias_is_added_once_and_never_taken_from_another_entity(
    client: TestClient, keys, published, committed
) -> None:
    with committed() as session:
        other = make_entity(session, "actor", "APT29", attack_id="G0016", source="attack")
        other.aliases.append(EntityAlias(alias="Cozy Bear", source="attack"))
        session.commit()
    path = f"/entities/actor/{published.panda}/aliases"
    assert client.post(path, headers=keys["reader"], json={"alias": "x"}).status_code == 403
    added = client.post(path, headers=keys["operator"], json={"alias": "Daggerfly"})
    assert added.status_code == 200
    assert ("Daggerfly", "operator") in [
        (alias["alias"], alias["source"]) for alias in added.json()["aliases"]
    ]
    again = client.post(path, headers=keys["operator"], json={"alias": "daggerfly"})
    assert len(again.json()["aliases"]) == 2
    assert actions(committed) == ["entity.alias.add"]

    for taken in ("cozy bear", "apt29"):
        response = client.post(path, headers=keys["operator"], json={"alias": taken})
        assert response.status_code == 409, taken
        (field,) = response.json()["error"]["fields"]
        assert field == {"field": "body.alias", "message": response.json()["error"]["message"]}
    for bad in ("", " padded", "two\nlines", "x" * 201):
        response = client.post(path, headers=keys["operator"], json={"alias": bad})
        assert response.status_code == 422, bad

    # A name ATT&CK gave becomes the operator's, so an import keeps it.
    kept = client.post(
        f"/entities/actor/{other.id}/aliases", headers=keys["operator"], json={"alias": "Cozy Bear"}
    )
    assert ("Cozy Bear", "operator") in [
        (alias["alias"], alias["source"]) for alias in kept.json()["aliases"]
    ]


def test_a_tool_gets_a_kind_and_notes(client: TestClient, keys, published, committed) -> None:
    with committed() as session:
        tool = make_entity(session, "tool", "Mimikatz")
        session.commit()
    path = f"/entities/tool/{tool.id}"
    body = {"tool_kind": "open_source", "reproducibility_notes": "Freely available.\nUse 2.2."}
    assert client.patch(path, headers=keys["submitter"], json=body).status_code == 403
    changed = client.patch(path, headers=keys["operator"], json=body).json()
    assert changed["tool_kind"] == "open_source"
    assert changed["reproducibility_notes"] == "Freely available.\nUse 2.2."
    cleared = client.patch(path, headers=keys["operator"], json={"tool_kind": None}).json()
    assert (cleared["tool_kind"], cleared["reproducibility_notes"]) == (
        None,
        "Freely available.\nUse 2.2.",
    )
    actor = f"/entities/actor/{published.panda}"
    refused = client.patch(actor, headers=keys["operator"], json={"tool_kind": "custom"})
    assert refused.status_code == 422
    noted = client.patch(actor, headers=keys["operator"], json={"reproducibility_notes": "n/a"})
    assert noted.json()["reproducibility_notes"] == "n/a"
    assert client.patch(path, headers=keys["operator"], json={"name": "x"}).status_code == 422


# The queue of names


def test_the_queue_holds_the_names_of_published_evidence(
    client: TestClient, keys, published
) -> None:
    (waiting,) = client.get("/mentions?status=unresolved", headers=keys["reader"]).json()
    assert waiting == {
        "id": published.unnamed,
        "surface_text": "MgBot",
        "entity_kind": "malware",
        "status": "unresolved",
        "entity": None,
        "start_line": None,
        "end_line": None,
        "figure_id": published.figure,
        "figure_ordinal": 1,
        "report": {"id": published.report, "title": "Evasive Panda 100% uncovered"},
        "resolved_at": None,
        "decided_by": None,
        "reopened_at": None,
        "candidates": [],
        "suggestion": None,
    }
    everything = client.get("/mentions", headers=keys["reader"]).json()
    assert [mention["id"] for mention in everything] == [published.unnamed, published.named]
    assert everything[1]["entity"] == {
        "id": published.panda,
        "name": "Evasive Panda",
        "kind": "actor",
    }
    assert everything[1]["decided_by"] == "alias"
    actors = client.get("/mentions?kind=actor", headers=keys["reader"]).json()
    assert [mention["id"] for mention in actors] == [published.named]
    assert client.get(f"/mentions?report_id={published.other}", headers=keys["reader"]).json() == []
    assert client.get("/mentions?status=open", headers=keys["reader"]).status_code == 422


def test_a_name_is_resolved_to_an_entity_of_its_kind(
    client: TestClient, keys, published, committed
) -> None:
    with committed() as session:
        malware = make_entity(session, "malware", "MgBot family")
        session.commit()
    path = f"/mentions/{published.unnamed}/resolve"
    body = {"action": "resolve", "entity_id": malware.id}
    assert client.post(path, headers=keys["submitter"], json=body).status_code == 403
    wrong = client.post(
        path, headers=keys["operator"], json={"action": "resolve", "entity_id": published.panda}
    )
    assert wrong.status_code == 422
    missing = client.post(
        path, headers=keys["operator"], json={"action": "resolve", "entity_id": 999999}
    )
    assert missing.status_code == 422
    for bad in (
        {"action": "resolve"},
        {"action": "reject", "entity_id": malware.id},
        {"action": "resolve", "entity_id": malware.id, "name": "x"},
        {"action": "merge"},
    ):
        assert client.post(path, headers=keys["operator"], json=bad).status_code == 422, bad

    resolved = client.post(path, headers=keys["operator"], json=body)
    assert resolved.status_code == 200
    assert resolved.json()["status"] == "resolved"
    assert resolved.json()["entity"] == {
        "id": malware.id,
        "name": "MgBot family",
        "kind": "malware",
    }
    assert resolved.json()["resolved_at"] is not None
    assert client.post(path, headers=keys["operator"], json=body).status_code == 409

    entity = client.get(f"/entities/malware/{malware.id}", headers=keys["reader"]).json()
    assert [linked["id"] for linked in entity["linked_reports"]] == [published.report]
    ((mention,),) = [linked["mentions"] for linked in entity["linked_reports"]]
    assert (mention["id"], mention["surface_text"], mention["resolved_by"]) == (
        published.unnamed,
        "MgBot",
        "operator",
    )
    assert mention["figure_ordinal"] is not None
    assert client.get("/counts", headers=keys["reader"]).json()["unresolved_mentions"] == 0
    assert actions(committed) == ["mention.resolve"]
    with committed() as session:
        assert session.get(EntityMention, published.unnamed).resolved_by_key_prefix


def test_a_name_can_become_a_new_entity(client: TestClient, keys, published, committed) -> None:
    path = f"/mentions/{published.unnamed}/resolve"
    created = client.post(
        path, headers=keys["operator"], json={"action": "create", "name": "MgBot framework"}
    )
    assert created.status_code == 200
    entity_id = created.json()["entity"]["id"]
    entity = client.get(f"/entities/malware/{entity_id}", headers=keys["reader"]).json()
    assert (entity["name"], entity["source"], entity["reports"]) == (
        "MgBot framework",
        "operator",
        1,
    )
    # The name as the report writes it resolves the next mention by itself.
    assert sorted(alias["alias"] for alias in entity["aliases"]) == ["MgBot", "MgBot framework"]
    assert actions(committed) == ["entity.create", "mention.create"]


def test_a_new_entity_cannot_take_a_name_that_is_held(
    client: TestClient, keys, published, committed
) -> None:
    with committed() as session:
        holder = make_entity(session, "malware", "Other")
        holder.aliases.append(EntityAlias(alias="mgbot", source="operator"))
        session.commit()
    path = f"/mentions/{published.unnamed}/resolve"
    taken = client.post(path, headers=keys["operator"], json={"action": "create"})
    assert taken.status_code == 409
    named = client.post(path, headers=keys["operator"], json={"action": "create", "name": "other"})
    assert named.status_code == 409
    assert [field["field"] for field in named.json()["error"]["fields"]] == ["body.name"]
    assert actions(committed) == []


def test_a_name_can_be_rejected_and_old_evidence_is_closed(
    client: TestClient, keys, published, committed
) -> None:
    path = f"/mentions/{published.unnamed}/resolve"
    rejected = client.post(path, headers=keys["operator"], json={"action": "reject"})
    assert (rejected.json()["status"], rejected.json()["entity"]) == ("rejected", None)
    again = client.post(path, headers=keys["operator"], json={"action": "reject"})
    assert again.status_code == 409
    with committed() as session:
        gone = session.scalar(select(EntityMention.id).where(EntityMention.surface_text == "Gone"))
    old = client.post(
        f"/mentions/{gone}/resolve", headers=keys["operator"], json={"action": "reject"}
    )
    assert old.status_code == 409
    missing = client.post(
        "/mentions/999999/resolve", headers=keys["operator"], json={"action": "reject"}
    )
    assert missing.status_code == 404


# A decision and the same name elsewhere


def waiting(
    committed: sessionmaker[Session],
    report_id: int,
    *names: str,
    kind: str = "malware",
    newest: bool = True,
) -> list[int]:
    """Names waiting in a report's newest extraction, which is made the
    published one, or in its oldest, which is not."""
    with committed() as session:
        extractions = session.scalars(
            select(Extraction).where(Extraction.report_id == report_id).order_by(Extraction.id)
        ).all()
        extraction = extractions[-1] if newest else extractions[0]
        mentions = [
            EntityMention(surface_text=name, entity_kind=kind, start_line=1, end_line=1)
            for name in names
        ]
        extraction.mentions += mentions
        if newest:
            session.get(Report, report_id).active_extraction_id = extraction.id
        session.commit()
        return [mention.id for mention in mentions]


def decided(committed: sessionmaker[Session], *mention_ids: int) -> list[tuple]:
    with committed() as session:
        return [
            (
                mention.status,
                mention.entity_id,
                mention.resolved_by_key_prefix,
                session.scalar(
                    select(ReportEntity.entity_id).where(ReportEntity.mention_id == mention.id)
                ),
            )
            for mention in (session.get(EntityMention, found) for found in mention_ids)
        ]


def test_a_new_entity_takes_the_same_name_waiting_in_other_reports(
    client: TestClient, keys, published, committed
) -> None:
    same, different = waiting(committed, published.other, "mgbot", "MgBot loader")
    (tool,) = waiting(committed, published.other, "MgBot", kind="tool")
    (actor,) = waiting(committed, published.other, "MgBot", kind="actor")
    (replaced,) = waiting(committed, published.report, "MgBot", newest=False)

    created = client.post(
        f"/mentions/{published.unnamed}/resolve",
        headers=keys["operator"],
        json={"action": "create", "name": "MgBot framework"},
    )
    assert created.status_code == 200
    assert created.json()["also_resolved"] == 2
    entity_id = created.json()["entity"]["id"]
    # Resolved as the resolution job would have: by the alias, by nobody.
    # The name taken as a tool goes with it: no tool has it.
    assert decided(committed, same, tool) == [("resolved", entity_id, None, entity_id)] * 2
    with committed() as session:
        kinds = [
            (found.entity_kind, found.resolved_kind)
            for found in (session.get(EntityMention, each) for each in (same, tool))
        ]
    assert kinds == [("malware", "malware"), ("tool", "malware")]
    # Another name, an actor's, and evidence that was replaced are left.
    assert decided(committed, different, actor, replaced) == [("unresolved", None, None, None)] * 3
    assert actions(committed) == ["entity.create", "mention.create", "mention.carry_over"]
    with committed() as session:
        carried = session.scalar(select(AuditLog).where(AuditLog.action == "mention.carry_over"))
        assert (carried.target_id, carried.detail) == (
            entity_id,
            {"mention_ids": [same, tool], "report_ids": [published.other]},
        )
    queue = client.get("/mentions?status=unresolved", headers=keys["reader"]).json()
    assert sorted(mention["id"] for mention in queue) == sorted([different, actor])


def test_an_existing_entity_takes_the_name_elsewhere_only_when_it_is_remembered(
    client: TestClient, keys, published, committed
) -> None:
    with committed() as session:
        malware = make_entity(session, "malware", "MgBot family")
        session.commit()
    first, second = waiting(committed, published.other, "MGBOT", "mgbot")
    body = {"action": "resolve", "entity_id": malware.id}
    for bad in (
        {"action": "create", "remember": True},
        {**body, "remember": "yes please"},
    ):
        response = client.post(
            f"/mentions/{published.unnamed}/resolve", headers=keys["operator"], json=bad
        )
        assert response.status_code == 422, bad

    plain = client.post(
        f"/mentions/{published.unnamed}/resolve", headers=keys["operator"], json=body
    )
    assert plain.json()["also_resolved"] == 0
    assert decided(committed, first, second) == [("unresolved", None, None, None)] * 2
    assert actions(committed) == ["mention.resolve"]

    remembered = client.post(
        f"/mentions/{first}/resolve", headers=keys["operator"], json={**body, "remember": True}
    )
    assert remembered.status_code == 200
    assert remembered.json()["also_resolved"] == 1
    assert decided(committed, second) == [("resolved", malware.id, None, malware.id)]
    entity = client.get(f"/entities/malware/{malware.id}", headers=keys["reader"]).json()
    assert [(alias["alias"], alias["source"]) for alias in entity["aliases"]] == [
        ("MGBOT", "operator"),
        ("MgBot family", "operator"),
    ]
    assert actions(committed)[1:] == ["entity.alias.add", "mention.resolve", "mention.carry_over"]


def test_a_name_another_entity_holds_is_not_remembered(
    client: TestClient, keys, published, committed
) -> None:
    with committed() as session:
        malware = make_entity(session, "malware", "MgBot family")
        holder = make_entity(session, "malware", "Other")
        holder.aliases.append(EntityAlias(alias="mgbot", source="attack"))
        session.commit()
    path = f"/mentions/{published.unnamed}/resolve"
    body = {"action": "resolve", "entity_id": malware.id}
    clash = client.post(path, headers=keys["operator"], json={**body, "remember": True})
    assert clash.status_code == 409
    assert [field["field"] for field in clash.json()["error"]["fields"]] == ["body.remember"]
    assert decided(committed, published.unnamed) == [("unresolved", None, None, None)]
    assert actions(committed) == []
    # Without it, the decision is still the operator's to make.
    assert client.post(path, headers=keys["operator"], json=body).status_code == 200


def test_a_new_alias_takes_the_names_that_wait_for_it(
    client: TestClient, keys, published, committed
) -> None:
    with committed() as session:
        malware = make_entity(session, "malware", "MgBot family")
        session.commit()
    (elsewhere,) = waiting(committed, published.other, "mgbot")
    added = client.post(
        f"/entities/malware/{malware.id}/aliases", headers=keys["operator"], json={"alias": "MgBot"}
    )
    assert added.status_code == 200
    assert added.json()["reports"] == 2
    assert (
        decided(committed, published.unnamed, elsewhere)
        == [("resolved", malware.id, None, malware.id)] * 2
    )
    assert actions(committed) == ["entity.alias.add", "mention.carry_over"]
    assert client.get("/counts", headers=keys["reader"]).json()["unresolved_mentions"] == 0


def test_a_report_being_written_to_is_passed_over(
    client: TestClient, keys, published, committed
) -> None:
    (elsewhere,) = waiting(committed, published.other, "MgBot")
    with committed() as session:
        session.execute(select(Report.id).where(Report.id == published.other).with_for_update())
        created = client.post(
            f"/mentions/{published.unnamed}/resolve",
            headers=keys["operator"],
            json={"action": "create"},
        )
    assert created.status_code == 200
    assert created.json()["also_resolved"] == 0
    assert decided(committed, elsewhere) == [("unresolved", None, None, None)]
    assert actions(committed) == ["entity.create", "mention.create"]


# Procedures


def test_procedures_are_listed_and_created(client: TestClient, keys, published, committed) -> None:
    body = {
        "name": "Scheduled task via COM",
        "technique_attack_id": "T1053",
        "description": "Registers the task through the Schedule.Service object.",
        "platform": "windows",
    }
    assert client.post("/procedures", headers=keys["submitter"], json=body).status_code == 403
    created = client.post("/procedures", headers=keys["operator"], json=body)
    assert created.status_code == 201
    assert created.json() == {"id": created.json()["id"], **body}
    assert actions(committed) == ["procedure.create"]

    same = client.post(
        "/procedures",
        headers=keys["operator"],
        json={"name": "SCHTASKS AT LOGON", "technique_attack_id": "T1053"},
    )
    assert same.status_code == 409
    assert [field["field"] for field in same.json()["error"]["fields"]] == ["body.name"]
    unknown = client.post(
        "/procedures", headers=keys["operator"], json={"name": "x", "technique_attack_id": "T1059"}
    )
    assert unknown.status_code == 422
    malformed = client.post(
        "/procedures", headers=keys["operator"], json={"name": "x", "technique_attack_id": "1053"}
    )
    assert malformed.status_code == 422

    listed = client.get("/procedures?technique=T1053", headers=keys["reader"]).json()
    assert [row["name"] for row in listed] == ["Scheduled task via COM", "schtasks at logon"]
    found = client.get("/procedures?q=schedule.service", headers=keys["reader"]).json()
    assert [row["id"] for row in found] == [created.json()["id"]]
    assert client.get("/procedures?technique=T1059", headers=keys["reader"]).json() == []
    assert client.get("/procedures?technique=x", headers=keys["reader"]).status_code == 422


def test_a_procedure_needs_a_current_release(
    client: TestClient, keys, published, committed
) -> None:
    with committed() as session:
        session.scalar(select(AttackVersion).where(AttackVersion.is_current)).is_current = False
        session.commit()
    response = client.post(
        "/procedures", headers=keys["operator"], json={"name": "x", "technique_attack_id": "T1053"}
    )
    assert response.status_code == 409


# Verification and review


def test_a_behavior_is_verified_and_linked_to_procedures(
    client: TestClient, keys, published, committed
) -> None:
    path = f"/behaviors/{published.second}"
    assert client.patch(path, headers=keys["submitter"], json={"verified": True}).status_code == 403
    changed = client.patch(
        path,
        headers=keys["operator"],
        json={"verified": True, "add_procedures": [published.procedure]},
    )
    assert changed.status_code == 200
    body = changed.json()
    assert body["verified"] is True and body["verified_at"] is not None
    assert [procedure["id"] for procedure in body["procedures"]] == [published.procedure]

    evidence = client.get(f"/reports/{published.report}/evidence", headers=keys["reader"]).json()
    assert [behavior["verified"] for behavior in evidence["behaviors"]] == [False, True]
    # Linking twice changes nothing, and verifying again keeps the first time.
    again = client.patch(
        path,
        headers=keys["operator"],
        json={"verified": True, "add_procedures": [published.procedure]},
    ).json()
    assert (again["verified_at"], len(again["procedures"])) == (body["verified_at"], 1)

    undone = client.patch(
        path,
        headers=keys["operator"],
        json={"verified": False, "remove_procedures": [published.procedure]},
    ).json()
    assert (undone["verified"], undone["verified_at"], undone["procedures"]) == (False, None, [])
    assert actions(committed) == ["behavior.update"] * 3


def test_only_published_behaviors_are_changed(client: TestClient, keys, published) -> None:
    old = client.patch(
        f"/behaviors/{published.old_behavior}", headers=keys["operator"], json={"verified": True}
    )
    assert old.status_code == 409
    unknown = client.patch(
        f"/behaviors/{published.first}", headers=keys["operator"], json={"add_procedures": [999999]}
    )
    assert unknown.status_code == 422
    missing = client.patch("/behaviors/999999", headers=keys["operator"], json={"verified": True})
    assert missing.status_code == 404
    extra = client.patch(
        f"/behaviors/{published.first}", headers=keys["operator"], json={"statement": "x"}
    )
    assert extra.status_code == 422


def test_a_review_flag_is_cleared_by_hand(client: TestClient, keys, published, committed) -> None:
    path = f"/mappings/{published.mapping}"
    body = {"needs_review": False}
    assert client.patch(path, headers=keys["reader"], json=body).status_code == 403
    assert (
        client.patch(path, headers=keys["operator"], json={"needs_review": True}).status_code == 422
    )
    flagged = client.get("/reports?needs_review=true", headers=keys["reader"]).json()
    assert [report["id"] for report in flagged] == [published.report]

    cleared = client.patch(path, headers=keys["operator"], json=body)
    assert cleared.status_code == 200
    assert (cleared.json()["id"], cleared.json()["needs_review"]) == (published.mapping, False)
    assert cleared.json()["review_reason"] is None
    assert cleared.json()["remapped_from"] == {"attack_id": "T1053", "attack_version": "16.1"}
    assert client.get("/reports?needs_review=true", headers=keys["reader"]).json() == []
    assert client.patch(path, headers=keys["operator"], json=body).status_code == 200
    assert actions(committed) == ["mapping.review.clear"]

    replaced = client.patch(f"/mappings/{published.replaced}", headers=keys["operator"], json=body)
    assert replaced.status_code == 409
    assert client.patch("/mappings/999999", headers=keys["operator"], json=body).status_code == 404


# Tags


def test_tags_are_applied_listed_and_removed(
    client: TestClient, keys, published, committed
) -> None:
    path = f"/reports/{published.report}/tags"
    body = {"key": "sector", "value": "finance"}
    assert client.post(path, headers=keys["submitter"], json=body).status_code == 403
    first = client.post(path, headers=keys["operator"], json=body)
    assert first.status_code == 200
    (tag,) = first.json()
    assert (tag["key"], tag["value"]) == ("sector", "finance")
    assert client.post(path, headers=keys["operator"], json=body).json() == [tag]
    bare = client.post(path, headers=keys["operator"], json={"key": "reviewed"}).json()
    assert [(row["key"], row["value"]) for row in bare] == [
        ("reviewed", None),
        ("sector", "finance"),
    ]
    # The same tag on another report is the same row.
    client.post(f"/reports/{published.twin}/tags", headers=keys["operator"], json=body)
    assert actions(committed) == ["report.tag.add"] * 3

    detail = client.get(f"/reports/{published.report}", headers=keys["reader"]).json()
    assert detail["tags"] == bare
    listed = client.get("/tags", headers=keys["reader"]).json()
    assert [(row["key"], row["reports"]) for row in listed] == [("reviewed", 1), ("sector", 2)]
    assert [row["id"] for row in client.get("/tags?key=sector", headers=keys["reader"]).json()] == [
        tag["id"]
    ]
    tagged = client.get(f"/tags/{tag['id']}/reports", headers=keys["reader"]).json()
    assert [report["id"] for report in tagged] == [published.twin, published.report]
    assert client.get("/tags/999999/reports", headers=keys["reader"]).status_code == 404

    found = client.post(
        "/search", headers=keys["reader"], json={"filters": {"tags": [{"key": "sector"}]}}
    )
    assert [hit["id"] for hit in found.json()["results"]] == [published.report]

    removed = client.delete(f"{path}/{tag['id']}", headers=keys["operator"])
    assert removed.status_code == 204
    assert client.delete(f"{path}/{tag['id']}", headers=keys["operator"]).status_code == 404
    detail = client.get(f"/reports/{published.report}", headers=keys["reader"]).json()
    assert [row["key"] for row in detail["tags"]] == ["reviewed"]
    assert client.delete(f"{path}/{tag['id']}", headers=keys["submitter"]).status_code == 403


@pytest.mark.parametrize(
    "body",
    [
        {"key": "Sector"},
        {"key": "a b"},
        {"key": "sector:finance"},
        {"key": "-x"},
        {"key": "campaign", "value": "spring"},
        {"key": "sector", "value": ""},
        {"key": "sector", "value": "two\nlines"},
        {"value": "finance"},
    ],
)
def test_a_tag_that_breaks_the_rules_is_refused(
    client: TestClient, keys, published, body: dict
) -> None:
    response = client.post(f"/reports/{published.report}/tags", headers=keys["operator"], json=body)
    assert response.status_code == 422
    assert client.get("/tags", headers=keys["reader"]).json() == []


# Clusters


def test_a_cluster_shows_its_reports_evidence_side_by_side(
    client: TestClient, keys, published
) -> None:
    (listed,) = client.get("/clusters", headers=keys["reader"]).json()
    assert (listed["id"], listed["name"], listed["reports"]) == (
        published.cluster,
        "Panda activity",
        1,
    )
    assert client.get("/clusters?q=PANDA", headers=keys["reader"]).json() == [listed]
    assert client.get("/clusters?q=bear", headers=keys["reader"]).json() == []

    body = client.get(f"/clusters/{published.cluster}", headers=keys["reader"]).json()
    assert [member["id"] for member in body["members"]] == [published.report]
    assert body["members"][0]["actors"] == ["Evasive Panda"]
    assert [(row["id"], row["report_id"]) for row in body["behaviors"]] == [
        (published.first, published.report),
        (published.second, published.report),
    ]
    assert body["behaviors"][0]["mappings"][0]["attack_id"] == "T1053"
    (detail,) = body["technical_details"]
    assert (detail["value"], detail["report_id"]) == (
        "schtasks /create /tn Updater",
        published.report,
    )
    assert client.get("/clusters/999999", headers=keys["reader"]).status_code == 404


def test_clusters_are_created_edited_and_assigned(
    client: TestClient, keys, published, committed
) -> None:
    body = {"name": "Second activity", "notes": "Vendors disagree on initial access."}
    assert client.post("/clusters", headers=keys["submitter"], json=body).status_code == 403
    created = client.post("/clusters", headers=keys["operator"], json=body)
    assert created.status_code == 201
    cluster = created.json()
    assert (cluster["name"], cluster["notes"], cluster["reports"]) == (
        "Second activity",
        "Vendors disagree on initial access.",
        0,
    )
    taken = client.post("/clusters", headers=keys["operator"], json={"name": "PANDA ACTIVITY"})
    assert taken.status_code == 409
    assert [field["field"] for field in taken.json()["error"]["fields"]] == ["body.name"]

    path = f"/clusters/{cluster['id']}"
    edited = client.patch(path, headers=keys["operator"], json={"notes": None}).json()
    assert (edited["name"], edited["notes"]) == ("Second activity", None)
    renamed = client.patch(path, headers=keys["operator"], json={"name": "panda activity"})
    assert renamed.status_code == 409
    assert client.patch(path, headers=keys["operator"], json={"name": None}).status_code == 422
    assert client.patch("/clusters/999999", headers=keys["operator"], json={}).status_code == 404

    assign = f"/reports/{published.report}/cluster"
    moved = client.put(assign, headers=keys["operator"], json={"cluster_id": cluster["id"]})
    assert (moved.status_code, moved.json()["cluster_id"]) == (200, cluster["id"])
    client.put(assign, headers=keys["operator"], json={"cluster_id": cluster["id"]})
    counts = {
        row["id"]: row["reports"] for row in client.get("/clusters", headers=keys["reader"]).json()
    }
    assert counts == {cluster["id"]: 1, published.cluster: 0}
    out = client.put(assign, headers=keys["operator"], json={"cluster_id": None})
    assert out.json()["cluster_id"] is None
    unknown = client.put(assign, headers=keys["operator"], json={"cluster_id": 999999})
    assert unknown.status_code == 404
    assert client.put(assign, headers=keys["operator"], json={}).status_code == 422
    assert (
        client.put(assign, headers=keys["submitter"], json={"cluster_id": None}).status_code == 403
    )
    assert actions(committed) == [
        "cluster.create",
        "cluster.update",
        "report.cluster.set",
        "report.cluster.set",
    ]


# The quality override


def test_an_operator_overrides_the_quality_score(
    client: TestClient, keys, published, committed
) -> None:
    path = f"/reports/{published.report}"
    changed = client.patch(path, headers=keys["operator"], json={"quality_override": 0.95})
    assert changed.status_code == 200
    detail = client.get(path, headers=keys["reader"]).json()
    assert (detail["quality"], detail["quality_score"], detail["quality_override"]) == (
        0.95,
        0.6,
        0.95,
    )
    # Editing something else leaves it alone.
    client.patch(path, headers=keys["operator"], json={"publisher": "Other"})
    assert client.get(path, headers=keys["reader"]).json()["quality_override"] == 0.95
    client.patch(path, headers=keys["operator"], json={"quality_override": None})
    detail = client.get(path, headers=keys["reader"]).json()
    assert (detail["quality"], detail["quality_override"]) == (0.6, None)
    for bad in (1.5, -0.1, "high"):
        response = client.patch(path, headers=keys["operator"], json={"quality_override": bad})
        assert response.status_code == 422, bad


# Jobs


def test_jobs_are_listed_for_operators(client: TestClient, keys, published, committed) -> None:
    with committed() as session:
        importing = Job(kind="attack_import", payload={"version": "18.0", "make_current": True})
        session.add(importing)
        session.commit()
    assert client.get("/jobs", headers=keys["submitter"]).status_code == 403
    listed = client.get("/jobs", headers=keys["operator"]).json()
    assert listed[0]["id"] == importing.id
    assert (listed[0]["kind"], listed[0]["attack_version"]) == ("attack_import", "18.0")
    assert [job["attack_version"] for job in listed[1:]] == [None, None, None]
    assert "payload" not in listed[0]

    failed = client.get("/jobs?state=failed", headers=keys["operator"]).json()
    assert [job["error"] for job in failed] == ["x: y"]
    of_report = client.get(f"/jobs?report_id={published.report}", headers=keys["operator"]).json()
    assert len(of_report) == 3 and of_report[0]["id"] == published.job
    queued = client.get("/jobs?kind=attack_import&state=queued", headers=keys["operator"]).json()
    assert [job["id"] for job in queued] == [importing.id]
    page = client.get(f"/jobs?before={importing.id}&limit=1", headers=keys["operator"]).json()
    assert [job["id"] for job in page] == [published.job]
    assert client.get("/jobs?kind=nonsense", headers=keys["operator"]).status_code == 422
    one = client.get(f"/jobs/{importing.id}", headers=keys["operator"]).json()
    assert one["attack_version"] == "18.0"
    assert one["import_summary"] is None
    assert [job["import_summary"] for job in listed] == [None] * 4


def test_a_finished_import_says_what_it_stored_and_warned_of(
    client: TestClient, keys, published, committed
) -> None:
    seeded = {
        "version": "18.0",
        "techniques": 3,
        "is_current": True,
        "warnings": ["skipped alias Foo: the name belongs to G0001"],
        "entities_created": 2,
        "entities_updated": 1,
        "aliases_added": 5,
        "aliases_removed": 0,
    }
    older = {
        "version": "15.0",
        "techniques": 2,
        "is_current": False,
        "warnings": [f"warning {n}" for n in range(120)],
    }
    with committed() as session:
        jobs = [
            Job(kind="attack_import", state="succeeded", payload={}, run_metadata=seeded),
            Job(kind="attack_import", state="succeeded", payload={}, run_metadata=older),
            # Not an import, and an import that failed: no summary.
            Job(kind="attack_remap", state="succeeded", payload={}, run_metadata=seeded),
            Job(
                kind="attack_import", state="failed", payload={}, run_metadata=seeded, error="x: y"
            ),
        ]
        session.add_all(jobs)
        session.commit()
        ids = [job.id for job in jobs]

    def summary(job_id: int) -> dict | None:
        return client.get(f"/jobs/{job_id}", headers=keys["operator"]).json()["import_summary"]

    assert summary(ids[0]) == {
        "techniques": 3,
        "entities_seeded": True,
        "entities_created": 2,
        "entities_updated": 1,
        "aliases_added": 5,
        "aliases_removed": 0,
        "warnings_total": 1,
        "warnings": ["skipped alias Foo: the name belongs to G0001"],
    }
    left = summary(ids[1])
    assert (left["entities_seeded"], left["entities_created"]) == (False, None)
    assert (left["warnings_total"], len(left["warnings"])) == (120, 100)
    assert (summary(ids[2]), summary(ids[3])) == (None, None)
    listed = client.get("/jobs?kind=attack_import&state=succeeded", headers=keys["operator"])
    assert [job["import_summary"]["techniques"] for job in listed.json()] == [2, 3]


def test_new_reads_need_a_key_and_no_more(client: TestClient, keys, published) -> None:
    for path in (
        "/entities",
        f"/entities/actor/{published.panda}",
        "/mentions",
        "/procedures",
        "/tags",
        "/clusters",
        f"/clusters/{published.cluster}",
        "/techniques/T1053",
        "/techniques/T1053/reports",
    ):
        assert client.get(path).status_code == 401, path
        assert client.get(path, headers=keys["reader"]).status_code == 200, path
