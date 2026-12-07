"""Undoing a decision about a name, and the names that are never an entity
(design 6.4): a mention reopened, an entity deleted, the list."""

import threading
import time
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from helpers import make_entity
from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session, sessionmaker
from test_enrich import run
from test_review_api import actions, decided, waiting

from llm_tradecraft_db.attack.loader import lock_reference_data
from llm_tradecraft_db.db.enums import ApiKeyRole, JobKind
from llm_tradecraft_db.db.models import (
    AuditLog,
    BehaviorTool,
    Entity,
    EntityAlias,
    EntityMention,
    Extraction,
    Job,
    RejectedName,
    Report,
    ReportEntity,
)

WAITING = ("unresolved", None, None, None)


def resolve(client: TestClient, keys, mention_id: int, **body):
    return client.post(f"/mentions/{mention_id}/resolve", headers=keys["operator"], json=body)


def reopen(client: TestClient, keys, mention_id: int):
    return client.post(f"/mentions/{mention_id}/reopen", headers=keys["operator"])


def remove(client: TestClient, keys, kind: str, entity_id: int, how: str, remember: bool = False):
    return client.delete(
        f"/entities/{kind}/{entity_id}",
        headers=keys["operator"],
        params={"mentions": how, "remember": remember},
    )


def never(client: TestClient, keys) -> list[tuple[str, str]]:
    listed = client.get("/rejected-names", headers=keys["operator"])
    assert listed.status_code == 200
    return [(entry["kind"], entry["name"]) for entry in listed.json()]


def add_mention(
    committed: sessionmaker[Session], extraction_id: int, name: str, kind: str, **columns: object
) -> int:
    """A name of an extraction, written as the job or an operator leaves it."""
    if columns.get("entity_id") is not None:
        # The entity is of the name's kind unless the test says otherwise.
        columns.setdefault("resolved_kind", kind)
    with committed() as session:
        extraction = session.get(Extraction, extraction_id)
        mention = EntityMention(
            surface_text=name, entity_kind=kind, start_line=1, end_line=1, **columns
        )
        extraction.mentions.append(mention)
        session.flush()
        if mention.entity_id is not None:
            session.add(
                ReportEntity(
                    report_id=extraction.report_id,
                    entity_id=mention.entity_id,
                    mention_id=mention.id,
                )
            )
        session.commit()
        return mention.id


def next_extraction(
    committed: sessionmaker[Session], report_id: int, *names: str, kind: str = "malware"
) -> list[int]:
    """A later extraction of the report with these names, taken through the
    resolution job."""
    with committed() as session:
        session.execute(delete(Job).where(Job.report_id == report_id))
        report = session.get(Report, report_id)
        made = Extraction(
            document={},
            prompt_version="p1",
            schema_version="s1",
            model_alias="extraction",
            model_id="provider/model",
        )
        report.extractions.append(made)
        mentions = [
            EntityMention(surface_text=name, entity_kind=kind, start_line=1, end_line=1)
            for name in names
        ]
        made.mentions += mentions
        session.flush()
        session.add(
            Job(
                kind=JobKind.ENTITY_RESOLUTION,
                state="queued",
                report_id=report_id,
                payload={"extraction_id": made.id},
            )
        )
        session.commit()
        ids = [mention.id for mention in mentions]
    assert run(committed) == JobKind.ENTITY_RESOLUTION
    return ids


def last_audit(committed: sessionmaker[Session], action: str) -> AuditLog:
    with committed() as session:
        return session.scalars(
            select(AuditLog).where(AuditLog.action == action).order_by(AuditLog.id.desc()).limit(1)
        ).one()


# Reopening


def test_a_reopened_name_waits_again_and_only_an_operator_decides_it(
    client: TestClient, keys, published, committed
) -> None:
    created = resolve(client, keys, published.unnamed, action="create", name="MgBot framework")
    entity_id = created.json()["entity"]["id"]
    prefix = decided(committed, published.unnamed)[0][2]
    assert decided(committed, published.unnamed) == [("resolved", entity_id, prefix, entity_id)]

    reopened = reopen(client, keys, published.unnamed)
    assert reopened.status_code == 200, reopened.text
    body = reopened.json()
    assert (body["status"], body["entity"], body["resolved_at"]) == ("unresolved", None, None)
    # The entity it was resolved to is offered again, and can be chosen.
    assert body["candidates"] == [
        {
            "entity_id": entity_id,
            "kind": "malware",
            "name": "MgBot framework",
            "matched_alias": "MgBot",
            "reason": "same_name",
        }
    ]
    assert decided(committed, published.unnamed) == [WAITING]
    with committed() as session:
        assert session.get(EntityMention, published.unnamed).reopened_at is not None
    reopen_row = last_audit(committed, "mention.reopen")
    assert (reopen_row.target_id, reopen_row.detail) == (
        published.unnamed,
        {"report_id": published.report, "was": {"status": "resolved", "entity_id": entity_id}},
    )
    assert reopen(client, keys, published.unnamed).status_code == 409
    assert client.get("/counts", headers=keys["reader"]).json()["unresolved_mentions"] == 1
    entity = client.get(f"/entities/malware/{entity_id}", headers=keys["reader"]).json()
    assert (entity["reports"], entity["linked_reports"]) == (0, [])

    # The entity gets another name, and the same name that waits in another
    # report goes to it. The reopened one, the entity's alias exactly, stays.
    (elsewhere,) = waiting(committed, published.other, "mgbot")
    added = client.post(
        f"/entities/malware/{entity_id}/aliases",
        headers=keys["operator"],
        json={"alias": "MgBot loader"},
    )
    assert added.status_code == 200
    assert decided(committed, elsewhere) == [("resolved", entity_id, None, entity_id)]
    assert decided(committed, published.unnamed) == [WAITING]

    # An operator decides it again, as any waiting name.
    again = resolve(client, keys, published.unnamed, action="resolve", entity_id=entity_id)
    assert again.status_code == 200
    assert decided(committed, published.unnamed) == [("resolved", entity_id, prefix, entity_id)]


def test_a_reopened_name_is_not_rejected_by_the_list(
    client: TestClient, keys, published, committed
) -> None:
    first, second = waiting(committed, published.other, "curl", "CURL", kind="tool")
    assert resolve(client, keys, first, action="reject").status_code == 200
    reopened = reopen(client, keys, first)
    assert (reopened.status_code, reopened.json()["status"]) == (200, "unresolved")
    assert last_audit(committed, "mention.reopen").detail["was"] == {
        "status": "rejected",
        "entity_id": None,
    }
    remembered = resolve(client, keys, second, action="reject", remember=True)
    assert (remembered.status_code, remembered.json()["also_rejected"]) == (200, 0)
    assert never(client, keys) == [("tool", "CURL")]
    assert decided(committed, first) == [WAITING]


def test_a_reopened_name_is_offered_the_entity_that_has_its_name(
    client: TestClient, keys, published, committed
) -> None:
    """Nothing resolves a reopened name, so the entity that has exactly its
    name is a candidate: in any script, and again after another entity it
    was given to is deleted."""
    (written,) = waiting(committed, published.other, "\u96ea\u8c79", kind="tool")
    first = resolve(client, keys, written, action="create").json()["entity"]["id"]
    same = [
        {
            "entity_id": first,
            "kind": "tool",
            "name": "\u96ea\u8c79",
            "matched_alias": "\u96ea\u8c79",
            "reason": "same_name",
        }
    ]
    assert reopen(client, keys, written).json()["candidates"] == same

    with committed() as session:
        other = make_entity(session, "tool", "Something else")
        session.commit()
    chosen = resolve(client, keys, written, action="resolve", entity_id=other.id)
    assert (chosen.status_code, chosen.json()["candidates"]) == (200, [])
    assert remove(client, keys, "tool", other.id, "reopen", remember=True).status_code == 200
    # Reopened once, it is not rejected by the list, and it is shown the
    # entity that still has its name.
    (queued,) = client.get("/mentions?status=unresolved&kind=tool", headers=keys["reader"]).json()
    assert (queued["id"], queued["candidates"]) == (written, same)


def test_only_a_decided_name_of_published_evidence_is_reopened(
    client: TestClient, keys, published, committed
) -> None:
    assert reopen(client, keys, published.unnamed).status_code == 409
    old = add_mention(
        committed,
        published.old,
        "Evasive Panda",
        "actor",
        status="resolved",
        entity_id=published.panda,
        resolved_kind="actor",
        resolved_at=datetime.now(UTC),
    )
    assert reopen(client, keys, old).status_code == 409
    assert reopen(client, keys, 999_999).status_code == 404
    assert decided(committed, old) == [("resolved", published.panda, None, published.panda)]
    assert actions(committed) == []


def test_a_link_an_operator_asserted_is_not_undone(
    client: TestClient, keys, published, committed
) -> None:
    with committed() as session:
        link = session.scalars(
            select(ReportEntity).where(ReportEntity.mention_id == published.named)
        ).one()
        link.asserted_by_key_prefix = "ltdb_someone"
        tool = make_entity(session, "tool", "Rclone")
        session.add(
            BehaviorTool(
                behavior_id=published.first,
                entity_id=tool.id,
                extraction_id=published.active,
                asserted_by_key_prefix="ltdb_someone",
            )
        )
        session.commit()
    assert reopen(client, keys, published.named).status_code == 409
    for kind, entity_id in (("actor", published.panda), ("tool", tool.id)):
        refused = remove(client, keys, kind, entity_id, "reopen")
        assert refused.status_code == 409, refused.text
        assert "by hand" in refused.json()["error"]["message"]
    assert decided(committed, published.named) == [
        ("resolved", published.panda, None, published.panda)
    ]
    assert actions(committed) == []


# Deleting an entity


def test_an_entity_attack_lists_is_not_deleted(
    client: TestClient, keys, published, committed
) -> None:
    with committed() as session:
        theirs = make_entity(session, "malware", "PlugX", source="attack", attack_id="S0013")
        adopted = make_entity(session, "malware", "Ours first", attack_id="S9999")
        session.commit()
    for entity in (theirs, adopted):
        refused = remove(client, keys, "malware", entity.id, "reject", remember=True)
        assert refused.status_code == 409
        assert "ATT&CK" in refused.json()["error"]["message"]
    assert remove(client, keys, "tool", theirs.id, "reject").status_code == 404
    assert remove(client, keys, "malware", 999_999, "reject").status_code == 404
    path = f"/entities/actor/{published.panda}"
    assert client.delete(path, headers=keys["operator"]).status_code == 422
    assert (
        client.delete(path, headers=keys["operator"], params={"mentions": "drop"}).status_code
        == 422
    )
    assert never(client, keys) == []
    assert actions(committed) == []


@pytest.mark.parametrize("how", ["reopen", "reject"])
def test_a_deleted_entity_gives_its_names_back_in_every_report_and_extraction(
    client: TestClient, keys, published, committed, how: str
) -> None:
    with committed() as session:
        malware = make_entity(session, "malware", "MgBot family")
        tool = make_entity(session, "tool", "Rclone")
        session.commit()
    (elsewhere,) = waiting(committed, published.other, "mgbot")
    added = client.post(
        f"/entities/malware/{malware.id}/aliases", headers=keys["operator"], json={"alias": "MgBot"}
    )
    assert added.json()["reports"] == 2
    resolved = {"status": "resolved", "resolved_at": datetime.now(UTC)}
    # In evidence that was replaced, with what a model once answered.
    replaced = add_mention(
        committed,
        published.old,
        "MGBOT",
        "malware",
        entity_id=malware.id,
        suggestion={"decision": "existing", "entity_id": malware.id},
        **resolved,
    )
    used = add_mention(committed, published.active, "rclone", "tool", entity_id=tool.id, **resolved)
    with committed() as session:
        session.add(
            BehaviorTool(
                behavior_id=published.first,
                entity_id=tool.id,
                extraction_id=published.active,
                mention_id=used,
            )
        )
        session.commit()
    operator = client.get("/keys/current", headers=keys["operator"]).json()["prefix"]

    for kind, entity_id, mentions in (
        ("malware", malware.id, [published.unnamed, elsewhere, replaced]),
        ("tool", tool.id, [used]),
    ):
        gone = remove(client, keys, kind, entity_id, how)
        assert gone.status_code == 200, gone.text
        assert gone.json() == {"id": entity_id, "mentions": len(mentions), "remembered": 0}
        expected = WAITING if how == "reopen" else ("rejected", None, operator, None)
        assert decided(committed, *mentions) == [expected] * len(mentions)
        row = last_audit(committed, "entity.delete")
        assert (row.target_id, row.detail["mention_ids"]) == (entity_id, sorted(mentions))
        assert row.detail["mentions"] == how
        assert (
            client.get(f"/entities/{kind}/{entity_id}", headers=keys["reader"]).status_code == 404
        )
    with committed() as session:
        assert session.scalar(select(func.count()).select_from(BehaviorTool)) == 0
        aliases = session.scalars(
            select(EntityAlias.alias).where(EntityAlias.entity_id.in_([malware.id, tool.id]))
        ).all()
        assert aliases == []
        reopened = [
            session.get(EntityMention, mention).reopened_at
            for mention in (published.unnamed, elsewhere, replaced)
        ]
        # Put back as a new name is: the model may be asked about it again.
        assert reopened == [None, None, None]
        kept = session.get(EntityMention, replaced).suggestion
        assert (kept is None) == (how == "reopen")
    queue = client.get("/mentions?status=unresolved", headers=keys["reader"]).json()
    waits = sorted(mention["id"] for mention in queue)
    assert waits == (sorted([published.unnamed, elsewhere, used]) if how == "reopen" else [])
    assert never(client, keys) == []


def test_a_deleted_entity_is_remembered_under_every_name_a_report_wrote_for_it(
    client: TestClient, keys, published, committed
) -> None:
    created = resolve(client, keys, published.unnamed, action="create", name="MgBot framework")
    entity_id = created.json()["entity"]["id"]
    odd, shared = waiting(committed, published.other, "MGBot.dll", "Shared")
    for mention in (odd, shared):
        chosen = resolve(client, keys, mention, action="resolve", entity_id=entity_id)
        assert chosen.status_code == 200
    # Another entity of the kind gets one of those names afterwards.
    with committed() as session:
        other = make_entity(session, "malware", "Other")
        other.aliases.append(EntityAlias(alias="shared", source="attack"))
        session.commit()

    gone = remove(client, keys, "malware", entity_id, "reopen", remember=True)
    assert gone.status_code == 200, gone.text
    assert gone.json() == {"id": entity_id, "mentions": 3, "remembered": 3}
    assert sorted(never(client, keys)) == [
        ("malware", "MGBot.dll"),
        ("malware", "MgBot"),
        ("malware", "MgBot framework"),
    ]
    # Put back to waiting, each name is decided as a new one is: the list
    # rejects two, and the other entity's alias takes the third.
    assert decided(committed, published.unnamed, odd, shared) == [
        ("rejected", None, None, None),
        ("rejected", None, None, None),
        ("resolved", other.id, None, other.id),
    ]

    # The next report that writes them makes no entity and asks nobody.
    later = next_extraction(committed, published.other, "mgbot.DLL", "mgbot", "MgBot v2")
    assert decided(committed, *later) == [
        ("rejected", None, None, None),
        ("rejected", None, None, None),
        WAITING,
    ]
    with committed() as session:
        job = session.scalars(
            select(Job).where(Job.kind == JobKind.ENTITY_RESOLUTION).order_by(Job.id.desc())
        ).first()
        assert job.run_metadata == {
            "mentions": 3,
            "resolved": 0,
            "rejected": 2,
            "with_candidates": 0,
        }


def test_a_delete_and_a_decision_about_the_same_entity_wait_for_each_other(
    client: TestClient, keys, published, committed
) -> None:
    """A second name of a report is resolved to the entity while its delete
    is asked for. The decision holds the lock every writer of a link takes,
    so the delete waits, then takes that link away too."""
    created = resolve(client, keys, published.unnamed, action="create")
    entity_id = created.json()["entity"]["id"]
    second = add_mention(committed, published.active, "MgBot-v2", "malware")
    answers = []

    def delete_it() -> None:
        answers.append(remove(client, keys, "malware", entity_id, "reopen"))

    worker = threading.Thread(target=delete_it)
    with committed() as session:
        # What the decision does, up to its commit.
        lock_reference_data(session)
        session.execute(
            select(Report.id).where(Report.id == published.report).with_for_update()
        ).all()
        worker.start()
        time.sleep(0.5)
        assert worker.is_alive() and answers == []
        mention = session.get(EntityMention, second)
        mention.status, mention.entity_id, mention.resolved_kind = "resolved", entity_id, "malware"
        mention.resolved_at = func.now()
        session.flush()
        session.add(
            ReportEntity(report_id=published.report, entity_id=entity_id, mention_id=second)
        )
        session.commit()
    worker.join(timeout=10)
    (answer,) = answers
    assert answer.status_code == 200, answer.text
    assert answer.json()["mentions"] == 2
    assert decided(committed, published.unnamed, second) == [WAITING, WAITING]
    # The other order: the entity is gone when the decision reads it.
    late = resolve(client, keys, second, action="resolve", entity_id=entity_id)
    assert late.status_code == 422
    assert decided(committed, second) == [WAITING]


def test_a_candidate_whose_entity_was_deleted_is_not_served(
    client: TestClient, keys, published, committed
) -> None:
    with committed() as session:
        kept = make_entity(session, "malware", "Mg Bot")
        gone = make_entity(session, "malware", "MG-BOT")
        mention = session.get(EntityMention, published.unnamed)
        mention.candidates = [
            {
                "entity_id": entity.id,
                "kind": "malware",
                "name": entity.name,
                "matched_alias": entity.name,
                "reason": "similar_name",
            }
            for entity in (kept, gone)
        ]
        session.commit()

    def offered() -> list[int]:
        (queued,) = client.get("/mentions?status=unresolved", headers=keys["reader"]).json()
        return [candidate["entity_id"] for candidate in queued["candidates"]]

    assert offered() == [kept.id, gone.id]
    assert remove(client, keys, "malware", gone.id, "reopen").status_code == 200
    assert offered() == [kept.id]


# The names that are never an entity


def test_a_remembered_rejection_holds_for_the_waiting_names_and_the_next_report(
    client: TestClient, keys, published, committed
) -> None:
    first, same, longer = waiting(
        committed, published.other, "PowerShell", "powershell", "PowerShell ISE", kind="tool"
    )
    (as_malware,) = waiting(committed, published.other, "PowerShell")
    # In a report that something else is writing to: passed over.
    busy = add_mention(committed, published.active, "POWERSHELL", "tool")
    operator = client.get("/keys/current", headers=keys["operator"]).json()["prefix"]

    plain = resolve(client, keys, longer, action="reject")
    assert (plain.json()["also_rejected"], never(client, keys)) == (0, [])
    with committed() as session:
        session.execute(select(Report.id).where(Report.id == published.report).with_for_update())
        remembered = resolve(client, keys, first, action="reject", remember=True)
    assert remembered.status_code == 200, remembered.text
    assert (remembered.json()["also_rejected"], remembered.json()["also_resolved"]) == (1, 0)
    assert decided(committed, first, same, as_malware, busy) == [
        ("rejected", None, operator, None),
        # By the list, by nobody.
        ("rejected", None, None, None),
        WAITING,
        WAITING,
    ]
    assert actions(committed) == [
        "mention.reject",
        "mention.reject",
        "rejected_name.add",
        "mention.carry_rejection",
    ]
    (entry,) = client.get("/rejected-names", headers=keys["operator"]).json()
    assert (entry["kind"], entry["name"], entry["created_by"], entry["entity"]) == (
        "tool",
        "PowerShell",
        operator,
        None,
    )
    carried = last_audit(committed, "mention.carry_rejection")
    assert (carried.target_id, carried.detail) == (
        entry["id"],
        {"mention_ids": [same], "report_ids": [published.other]},
    )
    assert client.get("/rejected-names?kind=malware", headers=keys["operator"]).json() == []

    # The report that was passed over still has the name waiting. Asking
    # again, for a name that is on the list already, takes the rest of it.
    left = add_mention(committed, published.active, "powerSHELL", "tool")
    again = resolve(client, keys, busy, action="reject", remember=True)
    assert (again.status_code, again.json()["also_rejected"]) == (200, 1)
    assert decided(committed, busy, left) == [
        ("rejected", None, operator, None),
        ("rejected", None, None, None),
    ]
    assert never(client, keys) == [("tool", "PowerShell")]

    (tool,) = next_extraction(committed, published.other, "Powershell", kind="tool")
    (malware,) = next_extraction(committed, published.other, "Powershell")
    assert decided(committed, tool, malware) == [("rejected", None, None, None), WAITING]

    # Off the list, the next report waits again; what was rejected stays.
    path = f"/rejected-names/{entry['id']}"
    assert client.delete(path, headers=keys["operator"]).status_code == 204
    assert client.delete(path, headers=keys["operator"]).status_code == 404
    assert never(client, keys) == []
    (after,) = next_extraction(committed, published.other, "powershell", kind="tool")
    assert decided(committed, tool, after) == [("rejected", None, None, None), WAITING]
    assert last_audit(committed, "rejected_name.remove").detail == {
        "kind": "tool",
        "reason": "operator",
    }


def test_a_name_an_entity_has_or_that_cannot_be_kept_is_not_listed(
    client: TestClient, keys, published, committed
) -> None:
    with committed() as session:
        holder = make_entity(session, "malware", "Other")
        holder.aliases.append(EntityAlias(alias="mgbot", source="attack"))
        session.commit()
    held = resolve(client, keys, published.unnamed, action="reject", remember=True)
    assert held.status_code == 409
    assert [field["field"] for field in held.json()["error"]["fields"]] == ["body.remember"]
    (long,) = waiting(committed, published.other, "x" * 201)
    assert resolve(client, keys, long, action="reject", remember=True).status_code == 422
    # Nothing of the refused requests is kept.
    assert decided(committed, published.unnamed, long) == [WAITING] * 2
    assert (never(client, keys), actions(committed)) == ([], [])
    assert resolve(client, keys, long, action="reject").status_code == 200


def test_a_name_is_listed_as_written_whatever_an_entity_is_called(
    client: TestClient, keys, published, committed
) -> None:
    """Only an alias resolves a name. An entity whose own name has no alias
    row resolves nothing, so its name can be listed; and a name is kept
    with the spaces a report wrote in it."""
    with committed() as session:
        bare = Entity(kind="tool", name="tar")
        session.add(bare)
        session.commit()
    odd = "Shadow\u00a0Loader"
    (written,) = waiting(committed, published.other, "tar", kind="tool")
    (spaced,) = waiting(committed, published.other, odd)
    for mention in (written, spaced):
        kept = resolve(client, keys, mention, action="reject", remember=True)
        assert kept.status_code == 200, kept.text
    assert sorted(never(client, keys)) == [("malware", odd), ("tool", "tar")]
    (tool,) = next_extraction(committed, published.other, "TAR", kind="tool")
    (malware,) = next_extraction(committed, published.other, odd.upper())
    assert decided(committed, tool, malware) == [("rejected", None, None, None)] * 2


def test_a_listed_name_given_to_an_entity_leaves_the_list(
    client: TestClient, keys, published, committed
) -> None:
    thing, widget = waiting(committed, published.other, "Thing", "Widget")
    for mention in (thing, widget):
        assert resolve(client, keys, mention, action="reject", remember=True).status_code == 200
    assert sorted(never(client, keys)) == [("malware", "Thing"), ("malware", "Widget")]

    # An operator thinks again: the rejected name becomes an entity.
    assert reopen(client, keys, thing).status_code == 200
    created = resolve(client, keys, thing, action="create", name="The Thing")
    assert created.status_code == 200, created.text
    assert never(client, keys) == [("malware", "Widget")]
    assert last_audit(committed, "rejected_name.remove").detail == {
        "kind": "malware",
        "reason": "entity",
    }
    # And an alias takes the other.
    entity_id = created.json()["entity"]["id"]
    added = client.post(
        f"/entities/malware/{entity_id}/aliases", headers=keys["operator"], json={"alias": "widget"}
    )
    assert added.status_code == 200
    assert never(client, keys) == []
    # The next report that writes either is resolved by the alias.
    later = next_extraction(committed, published.other, "thing", "WIDGET")
    assert decided(committed, *later) == [("resolved", entity_id, None, entity_id)] * 2


def test_an_alias_an_import_brings_wins_over_the_list(
    client: TestClient, keys, published, committed
) -> None:
    """ATT&CK lists a name after an operator said it is never an entity:
    the entry stays, decides nothing, and says so."""
    (rejected,) = waiting(committed, published.other, "Shadow")
    assert resolve(client, keys, rejected, action="reject", remember=True).status_code == 200
    with committed() as session:
        theirs = make_entity(session, "malware", "ShadowPad", source="attack", attack_id="S0596")
        theirs.aliases.append(EntityAlias(alias="shadow", source="attack"))
        session.commit()
    (entry,) = client.get("/rejected-names", headers=keys["operator"]).json()
    assert entry["entity"] == {"id": theirs.id, "name": "ShadowPad"}

    # In the resolution job.
    (later,) = next_extraction(committed, published.other, "SHADOW")
    assert decided(committed, later) == [("resolved", theirs.id, None, theirs.id)]
    # And for a name that waits in published evidence, when the entity's
    # names are carried over.
    stayed = add_mention(committed, published.active, "Shadow", "malware")
    added = client.post(
        f"/entities/malware/{theirs.id}/aliases",
        headers=keys["operator"],
        json={"alias": "ShadowPad RAT"},
    )
    assert added.status_code == 200
    assert decided(committed, stayed) == [("resolved", theirs.id, None, theirs.id)]
    assert never(client, keys) == [("malware", "Shadow")]


# Who may, and when a report is busy


def test_undoing_and_the_list_are_for_operators(client: TestClient, keys, published) -> None:
    calls = [
        ("post", f"/mentions/{published.named}/reopen", {}),
        ("delete", f"/entities/actor/{published.panda}", {"params": {"mentions": "reopen"}}),
        ("get", "/rejected-names", {}),
        ("delete", "/rejected-names/1", {}),
    ]
    for method, path, extra in calls:
        assert getattr(client, method)(path, **extra).status_code == 401, path
        for role in (ApiKeyRole.READER, ApiKeyRole.SUBMITTER):
            answer = getattr(client, method)(path, headers=keys[role.value], **extra)
            assert answer.status_code == 403, (path, role)


def test_a_report_that_is_being_written_to_makes_an_undo_wait_and_give_up(
    client: TestClient, keys, published, committed, monkeypatch
) -> None:
    from llm_tradecraft_db.api.routes import entities

    monkeypatch.setattr(entities, "LOCK_WAIT_SECONDS", 0.2)
    with committed() as holder:
        holder.execute(
            text("SELECT 1 FROM report WHERE id = :id FOR UPDATE"), {"id": published.report}
        )
        for answer in (
            reopen(client, keys, published.named),
            remove(client, keys, "actor", published.panda, "reopen"),
            resolve(client, keys, published.unnamed, action="reject", remember=True),
        ):
            assert (answer.status_code, answer.json()["error"]["code"]) == (503, "unavailable")
    assert decided(committed, published.named, published.unnamed) == [
        ("resolved", published.panda, None, published.panda),
        WAITING,
    ]
    # An import, or a delete, holds the names. Every decision waits for
    # it, whatever it is: that is what lets a delete see every link.
    with committed() as session:
        malware = make_entity(session, "malware", "MgBot family")
        session.commit()
    with committed() as holder:
        lock_reference_data(holder)
        for body in (
            {"action": "resolve", "entity_id": malware.id},
            {"action": "resolve", "entity_id": malware.id, "remember": True},
            {"action": "create"},
            {"action": "reject"},
        ):
            busy = resolve(client, keys, published.unnamed, **body)
            assert busy.status_code == 503, body
        added = client.post(
            f"/entities/malware/{malware.id}/aliases",
            headers=keys["operator"],
            json={"alias": "MgBot"},
        )
        assert added.status_code == 503
        assert remove(client, keys, "malware", malware.id, "reject").status_code == 503
        assert client.delete("/rejected-names/1", headers=keys["operator"]).status_code == 503
    assert decided(committed, published.unnamed) == [WAITING]
    assert actions(committed) == []


# The admin command


def test_the_command_lists_the_names_and_takes_one_off(session: Session, run_cli) -> None:
    assert run_cli("names", "rejected", "list") == (0, "No name is on the list.\n", "")
    entity = make_entity(session, "tool", "Curl Loader", source="attack", attack_id="S9000")
    entity.aliases.append(EntityAlias(alias="curl", source="attack"))
    plain = RejectedName(kind="malware", name="curl", created_by="ltdb_abc")
    dead = RejectedName(kind="tool", name="CURL", created_by="ltdb_abc")
    session.add_all([plain, dead])
    session.flush()
    code, out, _ = run_cli("names", "rejected", "list")
    newest, older = out.splitlines()
    assert code == 0
    assert newest.startswith(f"{dead.id}  tool  CURL  added ")
    assert newest.endswith(
        f"by ltdb_abc  decides nothing: tool {entity.id} (Curl Loader) has the name"
    )
    assert older.startswith(f"{plain.id}  malware  curl  added ") and older.endswith("by ltdb_abc")

    assert run_cli("names", "rejected", "remove", str(dead.id)) == (
        0,
        f"Name {dead.id} is off the list.\n",
        "",
    )
    code, _, error = run_cli("names", "rejected", "remove", str(dead.id))
    assert (code, error) == (1, f"error: no name on the list has the ID {dead.id}\n")
    assert session.scalars(select(RejectedName.id)).all() == [plain.id]
    removed = session.scalars(
        select(AuditLog).where(AuditLog.action == "rejected_name.remove")
    ).one()
    assert (removed.key_prefix, removed.target_id) == ("admin-cli", dead.id)
