"""Tool and malware as one set of names for matching (design 6.4).

A report calls a tool what ATT&CK lists as malware. A name taken as one
of the two goes to an entity of the other when none of its own kind has
it; an actor is never matched with software.
"""

from fastapi.testclient import TestClient
from name_decisions import Committed
from sqlalchemy import select
from test_enrich import run
from test_names_apply import MODEL, WAITS, audited, last_job, made_by_the_model, used
from test_names_job import ask, decide, ready, said
from test_names_undo import never, remove, reopen, resolve
from test_review_api import decided, waiting

from llm_tradecraft_db.attack.loader import lock_reference_data
from llm_tradecraft_db.db.enums import JobKind
from llm_tradecraft_db.db.models import Entity, EntityMention, RejectedName
from llm_tradecraft_db.names import job as names_job
from llm_tradecraft_db.names import settle


def settle_all(committed: Committed) -> settle.Settled:
    """What the resolution job does with the names of a report, for every
    name there is."""
    with committed() as session:
        lock_reference_data(session)
        mentions = session.scalars(select(EntityMention).order_by(EntityMention.id)).all()
        settled = settle.settle(session, mentions)
        settle.note_look_alikes(session, settled.waiting)
        session.commit()
        return settled


def went(committed: Committed, *mention_ids: int) -> list[tuple[str, int | None, str | None]]:
    """Each name's state, its entity, and the kind of that entity."""
    with committed() as session:
        return [
            (mention.status, mention.entity_id, mention.resolved_kind)
            for mention in (session.get(EntityMention, found) for found in mention_ids)
        ]


def listed(committed: Committed, kind: str, name: str) -> None:
    with committed() as session:
        session.add(RejectedName(kind=kind, name=name, created_by="test"))
        session.commit()


def test_a_software_name_goes_to_the_only_entity_of_the_other_software_kind(
    committed: Committed, known
) -> None:
    strike = known("malware", "Cobalt Strike", "Beacon")
    mimikatz = known("tool", "Mimikatz")
    _, (as_tool, by_alias) = ready(committed, "cobalt strike", "BEACON", kind="tool")
    _, (as_malware,) = ready(committed, "MIMIKATZ")
    _, (as_actor,) = ready(committed, "Cobalt Strike", kind="actor")
    settle_all(committed)
    assert went(committed, as_tool, by_alias, as_malware) == [
        ("resolved", strike, "malware"),
        ("resolved", strike, "malware"),
        ("resolved", mimikatz, "tool"),
    ]
    # By the alias, by nobody, with the report linked to the entity.
    assert decided(committed, as_tool, as_malware) == [
        ("resolved", strike, None, strike),
        ("resolved", mimikatz, None, mimikatz),
    ]
    # An actor is never software: it waits, and is shown what has the name.
    assert went(committed, as_actor) == [("unresolved", None, None)]
    with committed() as session:
        (candidate,) = session.get(EntityMention, as_actor).candidates
    assert (candidate["entity_id"], candidate["kind"], candidate["reason"]) == (
        strike,
        "malware",
        "other_kind",
    )


def test_with_an_entity_of_each_kind_each_name_goes_to_its_own(committed: Committed, known) -> None:
    malware = known("malware", "PsExec")
    tool = known("tool", "psexec")
    _, (as_tool,) = ready(committed, "PSEXEC", kind="tool")
    _, (as_malware,) = ready(committed, "PSEXEC")
    settle_all(committed)
    assert went(committed, as_tool, as_malware) == [
        ("resolved", tool, "tool"),
        ("resolved", malware, "malware"),
    ]


def test_a_name_listed_for_its_kind_is_rejected_and_not_given_to_the_other_kind(
    committed: Committed, known
) -> None:
    malware = known("malware", "curl")
    listed(committed, "tool", "CURL")
    _, (as_tool,) = ready(committed, "curl", kind="tool")
    _, (as_malware,) = ready(committed, "Curl")
    settled = settle_all(committed)
    assert went(committed, as_tool, as_malware) == [
        ("rejected", None, None),
        ("resolved", malware, "malware"),
    ]
    assert [mention.id for mention in settled.rejected] == [as_tool]


def test_a_tool_made_later_leaves_the_name_that_went_to_the_malware(
    committed: Committed, known
) -> None:
    malware = known("malware", "Sliver")
    _, (before,) = ready(committed, "Sliver", kind="tool")
    settle_all(committed)
    assert went(committed, before) == [("resolved", malware, "malware")]

    tool = known("tool", "Sliver")
    _, (after,) = ready(committed, "sliver", kind="tool")
    with committed() as session:
        lock_reference_data(session)
        assert settle.carry_over(session, session.get(Entity, tool), "ltdb_test") == 1
        session.commit()
    # A decision already made is kept; the next name goes to its own kind.
    assert went(committed, before, after) == [
        ("resolved", malware, "malware"),
        ("resolved", tool, "tool"),
    ]


def test_a_carry_over_does_not_count_a_name_that_went_to_its_own_kind(
    committed: Committed, known
) -> None:
    tool = known("tool", "Sliver")
    malware = known("malware", "Sliver")
    _, (as_tool,) = ready(committed, "Sliver", kind="tool")
    malware_report, (as_malware,) = ready(committed, "Sliver")
    with committed() as session:
        lock_reference_data(session)
        assert settle.carry_over(session, session.get(Entity, malware), "ltdb_test") == 1
        session.commit()
    assert went(committed, as_tool, as_malware) == [
        ("resolved", tool, "tool"),
        ("resolved", malware, "malware"),
    ]
    assert audited(committed, "mention.carry_over") == [
        ("ltdb_test", malware, {"mention_ids": [as_malware], "report_ids": [malware_report]})
    ]


def test_an_operator_resolves_a_malware_name_to_a_tool_and_never_to_an_actor(
    client: TestClient, keys, published, committed, known
) -> None:
    tool = known("tool", "MgBot loader")
    wrong = resolve(client, keys, published.unnamed, action="resolve", entity_id=published.panda)
    assert wrong.status_code == 422
    assert wrong.json()["error"]["message"] == (
        "The mention names a malware; that entity is a actor."
    )
    done = resolve(client, keys, published.unnamed, action="resolve", entity_id=tool)
    assert done.status_code == 200, done.text
    assert (done.json()["entity_kind"], done.json()["entity"]) == (
        "malware",
        {"id": tool, "name": "MgBot loader", "kind": "tool"},
    )
    assert went(committed, published.unnamed) == [("resolved", tool, "tool")]

    # The evidence and the queue say what the entity is.
    evidence = client.get(f"/reports/{published.report}/evidence", headers=keys["reader"]).json()
    by_id = {mention["id"]: mention for mention in evidence["mentions"]}
    assert (by_id[published.unnamed]["entity_kind"], by_id[published.unnamed]["entity"]) == (
        "malware",
        {"id": tool, "name": "MgBot loader", "kind": "tool"},
    )
    (queued,) = client.get(
        "/mentions", headers=keys["reader"], params={"kind": "malware", "status": "resolved"}
    ).json()
    assert (queued["id"], queued["entity"]["kind"]) == (published.unnamed, "tool")
    # The tool's page lists the report and the name.
    page = client.get(f"/entities/tool/{tool}", headers=keys["reader"]).json()
    ((mention,),) = [linked["mentions"] for linked in page["linked_reports"]]
    assert (mention["id"], mention["resolved_by"]) == (published.unnamed, "operator")

    assert reopen(client, keys, published.unnamed).status_code == 200
    assert went(committed, published.unnamed) == [("unresolved", None, None)]


def test_an_operator_makes_a_tool_of_a_malware_name_and_the_name_goes_with_it_in_both_kinds(
    client: TestClient, keys, published, committed
) -> None:
    (as_malware,) = waiting(committed, published.other, "mgbot")
    (as_tool,) = waiting(committed, published.other, "MGBOT", kind="tool")
    (as_actor,) = waiting(committed, published.other, "MgBot", kind="actor")
    for bad in (
        {"action": "create", "kind": "actor"},
        {"action": "resolve", "entity_id": published.panda, "kind": "tool"},
        {"action": "reject", "kind": "tool"},
        {"action": "create", "kind": "program"},
    ):
        assert resolve(client, keys, published.unnamed, **bad).status_code == 422, bad
    assert resolve(client, keys, as_actor, action="create", kind="tool").status_code == 422

    made = resolve(client, keys, published.unnamed, action="create", kind="tool")
    assert made.status_code == 200, made.text
    entity = made.json()["entity"]
    assert (entity["name"], entity["kind"], made.json()["also_resolved"]) == ("MgBot", "tool", 2)
    assert went(committed, published.unnamed, as_malware, as_tool, as_actor) == [
        ("resolved", entity["id"], "tool"),
        ("resolved", entity["id"], "tool"),
        ("resolved", entity["id"], "tool"),
        ("unresolved", None, None),
    ]
    assert audited(committed, "mention.carry_over")[-1][1:] == (
        entity["id"],
        {"mention_ids": [as_malware, as_tool], "report_ids": [published.other]},
    )
    page = client.get(f"/entities/tool/{entity['id']}", headers=keys["reader"]).json()
    assert (page["kind"], page["reports"]) == ("tool", 2)
    # Another spelling, taken as malware and given to the tool by hand,
    # with no alias kept.
    (spelled,) = waiting(committed, published.other, "MgBot.dll")
    assert (
        resolve(client, keys, spelled, action="resolve", entity_id=entity["id"]).status_code == 200
    )
    assert (
        client.get(f"/entities/malware/{entity['id']}", headers=keys["reader"]).status_code == 404
    )

    # Deleted with its names remembered: each under the entity's kind and
    # under the kind a report gave it, and the names put back are rejected.
    gone = remove(client, keys, "tool", entity["id"], "reopen", remember=True)
    assert gone.status_code == 200, gone.text
    assert sorted((kind, name.lower()) for kind, name in never(client, keys)) == [
        ("malware", "mgbot"),
        ("malware", "mgbot.dll"),
        ("tool", "mgbot"),
    ]
    assert (
        went(committed, published.unnamed, as_malware, as_tool, spelled)
        == [("rejected", None, None)] * 4
    )
    # The spelling only a malware name had is never malware, and may
    # still be a tool.
    (later,) = waiting(committed, published.other, "MGBOT.DLL")
    (as_a_tool,) = waiting(committed, published.other, "mgbot.dll", kind="tool")
    settle_all(committed)
    assert went(committed, later, as_a_tool) == [
        ("rejected", None, None),
        ("unresolved", None, None),
    ]


def test_the_model_makes_malware_of_a_name_the_report_took_as_a_tool(
    committed: Committed, model, names, policy, known
) -> None:
    names(name_auto_decide=True)
    first, (asked,) = ready(committed, "ValleyRAT", kind="tool")
    other_report, (as_malware,) = ready(committed, "valleyrat")
    _, (as_actor,) = ready(committed, "ValleyRAT", kind="actor")
    model.answers += [said(kind="malware")]
    assert decide(committed, first).queued == [first]
    assert run(committed) == JobKind.NAME_DECISION
    job = last_job(committed)
    ((made, kind, name),) = made_by_the_model(committed)
    assert (kind, name) == ("malware", "ValleyRAT")
    assert went(committed, asked, as_malware, as_actor) == [
        ("resolved", made, "malware"),
        ("resolved", made, "malware"),
        ("unresolved", None, None),
    ]
    assert decided(committed, asked, as_malware) == [
        ("resolved", made, MODEL, made),
        ("resolved", made, None, made),
    ]
    assert (job.run_metadata["applied"], job.run_metadata["carried"]) == ({"new": 1}, 1)
    assert audited(committed, "mention.carry_over") == [
        (MODEL, made, {"mention_ids": [as_malware], "report_ids": [other_report]})
    ]


def test_the_model_says_malware_of_a_name_that_is_never_malware_and_is_held(
    committed: Committed, model, names, policy, known
) -> None:
    names(name_auto_decide=True)
    listed(committed, "malware", "remcos")
    _, (asked,) = ready(committed, "Remcos", kind="tool")
    model.answers += [said(kind="malware")]
    job = ask(committed)
    assert used(committed, asked) == [(False, "name_listed")]
    assert decided(committed, asked) == [WAITS]
    assert made_by_the_model(committed) == []
    assert job.run_metadata["held"] == {"name_listed": 1}


def test_the_model_chooses_malware_for_a_name_the_report_took_as_a_tool(
    committed: Committed, model, names, policy, known
) -> None:
    names(name_auto_decide=True)
    strike = known("malware", "Cobalt Strike")
    _, (asked,) = ready(committed, "Cobalt Strike Beacon", kind="tool")
    model.answers += [said("existing", entity_id=strike, kind="malware")]
    ask(committed)
    assert used(committed, asked) == [(True, None)]
    assert went(committed, asked) == [("resolved", strike, "malware")]
    assert decided(committed, asked) == [("resolved", strike, MODEL, strike)]
    # No alias is added: the next report that writes the name is asked about.
    _, (again,) = ready(committed, "Cobalt Strike Beacon", kind="tool")
    settle_all(committed)
    assert went(committed, again) == [("unresolved", None, None)]


def test_a_held_name_that_the_other_software_kind_comes_to_have_gets_a_job_that_asks_nothing(
    committed: Committed, model, names, policy, known
) -> None:
    names(name_auto_decide=True)
    known("actor", "Sliver")
    report_id, (asked,) = ready(committed, "Sliver", kind="tool")
    model.answers += [said(kind="tool")]
    ask(committed)
    # Held: an entity, of whatever kind, has the name. Nothing is left to
    # ask or to apply, so no job is queued.
    assert used(committed, asked) == [(False, "name_taken")]
    assert decide(committed) == names_job.Queued()

    # An import brings a malware family of that name: the rule decides the
    # name now, and that alone is work for a job.
    family = known("malware", "sliver")
    assert decide(committed).queued == [report_id]
    assert run(committed) == JobKind.NAME_DECISION
    assert len(model.calls) == 1
    assert went(committed, asked) == [("resolved", family, "malware")]
    assert decided(committed, asked) == [("resolved", family, None, family)]
    assert decide(committed) == names_job.Queued()
