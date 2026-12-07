"""A model's answer about a name, applied (design 6.4): the rules that
decide whether it is, and what the name job writes when it is.

The model is replaced by a function that answers from a list.
"""

import pytest
from fastapi.testclient import TestClient
from name_decisions import Committed, set_policy
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from test_enrich import run
from test_names_job import ask, decide, during, ready, said, suggestions
from test_review_api import decided

from llm_tradecraft_db.db.enums import JobKind
from llm_tradecraft_db.db.models import (
    AuditLog,
    Entity,
    EntityAlias,
    EntityMention,
    Job,
    RejectedName,
)
from llm_tradecraft_db.names import answer as answers
from llm_tradecraft_db.names import apply, candidates, settle
from llm_tradecraft_db.names import decide as rules
from llm_tradecraft_db.names import job as names_job

MODEL = "name-decisions"
WAITS = ("unresolved", None, None, None)


def last_job(committed: Committed) -> Job:
    with committed() as session:
        return session.scalars(
            select(Job).where(Job.kind == JobKind.NAME_DECISION).order_by(Job.id.desc()).limit(1)
        ).one()


def used(committed: Committed, *mention_ids: int) -> list[tuple[bool, str | None]]:
    """Whether each name's answer was applied, and why it is held."""
    return [(stored["applied"], stored["held"]) for stored in suggestions(committed, *mention_ids)]


def audited(committed: Committed, action: str) -> list[tuple[str, int | None, dict | None]]:
    with committed() as session:
        return [
            (row.key_prefix, row.target_id, row.detail)
            for row in session.scalars(
                select(AuditLog).where(AuditLog.action == action).order_by(AuditLog.id)
            )
        ]


def made_by_the_model(committed: Committed) -> list[tuple[int, str, str]]:
    with committed() as session:
        return [
            (entity.id, entity.kind, entity.name)
            for entity in session.scalars(
                select(Entity).where(Entity.source == "model").order_by(Entity.id)
            )
        ]


def offered_now(committed: Committed, written: str) -> list[int]:
    """The entities a model would be offered for a name as things are."""
    with committed() as session:
        rows = session.execute(
            select(Entity.id, Entity.kind, Entity.name, EntityAlias.alias).join(
                EntityAlias, EntityAlias.entity_id == Entity.id
            )
        ).all()
    index = candidates.index(tuple(row) for row in rows)
    return [entry.entity_id for entry in candidates.look_alikes(index, written)]


# The rules


def answer(decision: str = "new", **fields: object) -> answers.Answer:
    return answers.Answer.model_validate(said(decision, **fields))


def facts(**more: object) -> rules.Facts:
    return rules.Facts(**{"kind": "malware", "name": "MgBot", "max_new": 15, **more})


def test_an_answer_the_model_was_not_sure_of_is_never_applied() -> None:
    for decision in ("new", "not_an_entity"):
        assert rules.decide(answer(decision, confidence="low"), facts()) == rules.LATER
    unsure = answer("existing", entity_id=7, confidence="low")
    assert rules.decide(unsure, facts(entity_kind="malware")) == rules.LATER
    assert (rules.LATER.apply, rules.LATER.held, rules.LATER.later) == (False, None, True)
    assert (rules.APPLY.apply, rules.APPLY.held, rules.APPLY.later) == (True, None, False)


def test_a_rejection_is_applied_whatever_else_is_true() -> None:
    never = answer("not_an_entity")
    assert rules.decide(never, facts()) == rules.APPLY
    crowded = facts(name=None, name_taken=True, name_listed=True, made=99)
    assert rules.decide(never, crowded) == rules.APPLY


def test_an_existing_entity_is_taken_while_it_is_there_and_of_the_names_kind() -> None:
    existing = answer("existing", entity_id=7)
    assert rules.decide(existing, facts(entity_kind="malware")) == rules.APPLY
    gone = rules.decide(existing, facts())
    assert (gone.apply, gone.held, gone.later) == (False, "entity_gone", False)
    # Tool and malware are one set of names; an actor is never software.
    assert rules.decide(existing, facts(entity_kind="tool")) == rules.APPLY
    assert rules.decide(existing, facts(kind="tool", entity_kind="malware")) == rules.APPLY
    assert rules.decide(existing, facts(entity_kind="actor")).held == "entity_other_kind"
    for software in ("tool", "malware"):
        assert rules.decide(existing, facts(kind="actor", entity_kind=software)).held == (
            "entity_other_kind"
        )
    # What stops a new entity does not stop a link to one that exists.
    full = facts(entity_kind="malware", name=None, name_taken=True, name_listed=True, made=15)
    assert rules.decide(existing, full) == rules.APPLY


def test_a_new_entity_is_made_only_of_a_free_usable_name_of_the_names_kind() -> None:
    assert rules.decide(answer(), facts()) == rules.APPLY
    # The model may say that what the report took as malware is a tool,
    # and the reverse; never that software is an actor, or the reverse.
    assert rules.decide(answer(kind="tool"), facts()) == rules.APPLY
    assert rules.decide(answer(kind="malware"), facts(kind="tool")) == rules.APPLY
    assert rules.decide(answer(kind="actor"), facts()).held == "new_other_kind"
    for software in ("tool", "malware"):
        assert rules.decide(answer(kind=software), facts(kind="actor")).held == "new_other_kind"
    assert rules.decide(answer(), facts(name=None)).held == "name_unusable"
    assert rules.decide(answer(), facts(name_taken=True)).held == "name_taken"
    assert rules.decide(answer(), facts(name_listed=True)).held == "name_listed"


def test_only_so_many_new_entities_and_the_rest_are_left_not_held() -> None:
    assert rules.decide(answer(), facts(made=14)) == rules.APPLY
    assert rules.decide(answer(), facts(made=15)) == rules.LATER
    assert rules.decide(answer(), facts(made=1, max_new=1)) == rules.LATER
    # An answer a rule stops is held, however many were made.
    assert rules.decide(answer(), facts(name_taken=True, made=15)).held == "name_taken"


def test_a_name_as_written_is_an_entitys_name_when_it_is_one_usable_line() -> None:
    assert apply.name_of("MgBot") == "MgBot"
    assert apply.name_of("x" * 200) == "x" * 200
    for unusable in ("", None, " MgBot", "MgBot ", "Mg\nBot", "Mg\x00Bot", "x" * 201):
        assert apply.name_of(unusable) is None
    assert apply.names_for("MgBot", "mgbot") == ["mgbot"]
    assert apply.names_for("MgBot framework", "MgBot") == ["MgBot framework", "MgBot"]


def test_a_name_is_compared_as_the_database_lowers_it(committed: Committed, known) -> None:
    """Python and the database do not lower every letter alike (a dotted
    capital I). The database's lowering is the one names are unique by."""
    known("tool", "İzci")
    with committed() as session:
        assert apply.held_by_any_kind(session, ["İzci"])
        assert apply.held_by_any_kind(session, ["Other", "İZCİ"])
        assert not apply.held_by_any_kind(session, ["Izci loader"])
        assert not apply.held_by_any_kind(session, [])


def test_the_number_of_new_entities_for_a_report_is_at_least_one(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from pydantic import ValidationError

    from llm_tradecraft_db.config import Settings

    # The defaults as they are declared: a deployment's own `.env` may say otherwise.
    fields = Settings.model_fields
    assert fields["name_auto_decide"].default is False
    assert fields["name_max_new_per_report"].default == 15
    monkeypatch.setenv("NAME_MAX_NEW_PER_REPORT", "0")
    with pytest.raises(ValidationError, match="name_max_new_per_report"):
        Settings()


# The job


def test_an_answer_the_model_is_sure_of_decides_the_name(
    client: TestClient, keys, committed: Committed, model, names, policy, known
) -> None:
    names(name_auto_decide=True)
    strike = known("malware", "Cobalt Strike")
    report_id, (new, never, existing, unsure) = ready(
        committed, "MgBot", "curl", "cobalt-strike beacon", "ValleyRAT"
    )
    model.answers += [
        said(),
        said("not_an_entity"),
        said("existing", entity_id=strike),
        said(confidence="low"),
    ]
    job = ask(committed)

    ((made, kind, name),) = made_by_the_model(committed)
    assert (kind, name) == ("malware", "MgBot")
    with committed() as session:
        entity = session.get(Entity, made)
        assert (entity.attack_id, entity.created_by_key_prefix) == (None, MODEL)
        aliases = session.execute(
            select(EntityAlias.entity_id, EntityAlias.alias, EntityAlias.source).order_by(
                EntityAlias.id
            )
        ).all()
    # The new entity has the name as written. An entity that was chosen
    # gets no alias: the model is asked again about the next report.
    assert [tuple(row) for row in aliases] == [
        (strike, "Cobalt Strike", "operator"),
        (made, "MgBot", "model"),
    ]
    assert decided(committed, new, never, existing, unsure) == [
        ("resolved", made, MODEL, made),
        ("rejected", None, MODEL, None),
        ("resolved", strike, MODEL, strike),
        WAITS,
    ]
    assert used(committed, new, never, existing, unsure) == [(True, None)] * 3 + [(False, None)]
    metadata = job.run_metadata
    assert (metadata["asked"], metadata["waiting"], metadata["left"], metadata["carried"]) == (
        4,
        1,
        0,
        0,
    )
    assert metadata["suggested"] == {"existing": 1, "new": 2, "not_an_entity": 1}
    assert metadata["applied"] == {"existing": 1, "new": 1, "not_an_entity": 1}
    assert metadata["held"] == {}

    # Who did it: in the entity, in each name and in the audit log.
    link = {"report_id": report_id, "job_id": job.id}
    assert audited(committed, "entity.create") == [(MODEL, made, None)]
    assert audited(committed, "mention.create") == [(MODEL, new, {**link, "entity_id": made})]
    assert audited(committed, "mention.resolve") == [
        (MODEL, existing, {**link, "entity_id": strike})
    ]
    assert audited(committed, "mention.reject") == [(MODEL, never, {**link, "entity_id": None})]

    rows = client.get(
        "/mentions", headers=keys["reader"], params={"report_id": report_id, "decided_by": "model"}
    )
    assert rows.status_code == 200, rows.text
    assert {row["id"]: row["decided_by"] for row in rows.json()} == dict.fromkeys(
        (new, never, existing), "model"
    )
    assert all(row["suggestion"]["applied"] for row in rows.json())

    def of_source(source: str) -> list[int]:
        found = client.get("/entities", headers=keys["reader"], params={"source": source})
        assert found.status_code == 200, found.text
        assert {row["source"] for row in found.json()} <= {source}
        return [row["id"] for row in found.json()]

    assert (of_source("model"), of_source("operator"), of_source("attack")) == (
        [made],
        [strike],
        [],
    )
    wrong = client.get("/entities", headers=keys["reader"], params={"source": "nobody"})
    assert wrong.status_code == 422
    page = client.get(f"/entities/malware/{made}", headers=keys["reader"]).json()
    assert (page["source"], page["reports"]) == ("model", 1)
    assert [row["resolved_by"] for row in page["linked_reports"][0]["mentions"]] == ["model"]

    # An answer is used once, and one the model was not sure of is not
    # asked for again.
    assert decide(committed) == names_job.Queued()


def test_nothing_is_applied_while_the_switch_is_off(
    committed: Committed, model, names, policy, known
) -> None:
    _, (mention,) = ready(committed, "MgBot")
    model.answers.append(said())
    job = ask(committed)
    assert decided(committed, mention) == [WAITS]
    assert used(committed, mention) == [(False, None)]
    assert made_by_the_model(committed) == []
    assert "applied" not in job.run_metadata
    assert decide(committed) == names_job.Queued()


def test_what_a_rule_decides_meanwhile_is_not_the_models_to_decide(
    committed: Committed, model, names, policy, known, monkeypatch: pytest.MonkeyPatch
) -> None:
    """An entity made, and a name listed, while the model was asked: the
    entity is matched and not made twice, and the listed name is rejected
    by the list."""
    names(name_auto_decide=True)
    _, (aliased, listed, open_) = ready(committed, "MgBot", "curl", "ValleyRAT")
    made = []

    def meanwhile() -> None:
        made.append(known("malware", "MGBOT"))
        with committed() as session:
            session.add(RejectedName(kind="malware", name="CURL", created_by="test"))
            session.commit()

    during(monkeypatch, meanwhile)
    model.answers += [said(), said(), said("not_an_entity")]
    job = ask(committed)
    assert decided(committed, aliased, listed, open_) == [
        ("resolved", made[0], None, made[0]),
        ("rejected", None, None, None),
        ("rejected", None, MODEL, None),
    ]
    assert suggestions(committed, aliased, listed) == [None, None]
    assert made_by_the_model(committed) == []
    assert job.run_metadata["applied"] == {"not_an_entity": 1}
    assert (job.run_metadata["resolved"], job.run_metadata["rejected"]) == (1, 1)
    assert job.run_metadata["waiting"] == 0


def test_no_entity_is_made_of_a_name_an_entity_has(
    committed: Committed, model, names, policy, known
) -> None:
    names(name_auto_decide=True)
    known("actor", "Brute Ratel", "BRc4")
    with committed() as session:
        # An entity's own name may have no alias row, as ATT&CK's may not.
        session.add(Entity(kind="malware", name="PlugX"))
        session.commit()
    _, (other_kind, alias, own_name, free) = ready(
        committed, "brute ratel", "brc4", "plugx", "MgBot"
    )
    model.answers += [said(), said(), said(), said()]
    job = ask(committed)
    # The name of an entity of another kind, an alias of one, and the own
    # name of one of this kind.
    assert used(committed, other_kind, alias, own_name, free) == [
        (False, "name_taken"),
        (False, "name_taken"),
        (False, "name_taken"),
        (True, None),
    ]
    assert decided(committed, alias) == [WAITS]
    ((made, _, name),) = made_by_the_model(committed)
    assert name == "MgBot"
    assert decided(committed, other_kind, own_name, free) == [
        WAITS,
        WAITS,
        ("resolved", made, MODEL, made),
    ]
    assert (job.run_metadata["held"], job.run_metadata["applied"]) == (
        {"name_taken": 3},
        {"new": 1},
    )
    assert job.run_metadata["waiting"] == 3
    # A held answer is not looked at again.
    assert decide(committed) == names_job.Queued()


def test_answers_stored_before_are_applied_when_the_switch_is_turned_on(
    committed: Committed, model, names, policy, known
) -> None:
    strike = known("malware", "Cobalt Strike")
    written = "cobalt-strike beacon"
    report_id, (new, existing, unsure, unsure_never) = ready(
        committed, "MgBot", written, "ValleyRAT", "curl"
    )
    model.answers += [
        said(),
        said("existing", entity_id=strike),
        said(confidence="low"),
        said("not_an_entity", confidence="low"),
    ]
    ask(committed)
    assert decided(committed, new, existing, unsure, unsure_never) == [WAITS] * 4
    assert decide(committed) == names_job.Queued()
    # An import since: other entities look more like the name than the one
    # that was offered for it and chosen.
    assert offered_now(committed, written) == [strike]
    for spelling in (
        "Cobalt Strike Beacon",
        "CobaltStrike Beacon",
        "Cobalt Strike-Beacon",
        "CobaltStrikeBeacon",
        "Cobalt_Strike_Beacon",
        "Cobalt.Strike.Beacon",
        "Cobalt+Strike+Beacon",
        "Cobalt/Strike/Beacon",
    ):
        known("malware", spelling)
    assert strike not in offered_now(committed, written)

    names(name_auto_decide=True)
    assert decide(committed).queued == [report_id]
    assert run(committed) == JobKind.NAME_DECISION
    job = last_job(committed)
    # No model is asked a second time.
    assert len(model.calls) == 4
    assert "calls" not in job.run_metadata
    ((made, _, _),) = made_by_the_model(committed)
    assert decided(committed, new, existing, unsure, unsure_never) == [
        ("resolved", made, MODEL, made),
        ("resolved", strike, MODEL, strike),
        WAITS,
        WAITS,
    ]
    assert (job.run_metadata["asked"], job.run_metadata["waiting"]) == (0, 2)
    assert job.run_metadata["applied"] == {"existing": 1, "new": 1}
    # The two the model was not sure of stay as they are, and nothing is left to do.
    assert used(committed, unsure, unsure_never) == [(False, None)] * 2
    assert decide(committed) == names_job.Queued()


def test_an_answer_the_facts_no_longer_allow_is_held(
    client: TestClient, keys, committed: Committed, model, names, policy, known
) -> None:
    gone = known("malware", "PlugX")
    actor = known("actor", "Mimikatz")
    long = "Z" * 201
    report_id, mentions = ready(committed, "PlugX loader", "mimikatz driver", "Strange", long)
    model.answers += [
        said("existing", entity_id=gone),
        # A model is offered entities of any kind.
        said("existing", entity_id=actor),
        said(kind="actor"),
        said(),
    ]
    ask(committed)
    assert [stored["decision"] for stored in suggestions(committed, *mentions)] == [
        "existing",
        "existing",
        "new",
        "new",
    ]
    removed = client.delete(
        f"/entities/malware/{gone}", headers=keys["operator"], params={"mentions": "reopen"}
    )
    assert removed.status_code == 200, removed.text

    names(name_auto_decide=True)
    job = ask(committed)
    assert len(model.calls) == 4
    reasons = ["entity_gone", "entity_other_kind", "new_other_kind", "name_unusable"]
    assert used(committed, *mentions) == [(False, reason) for reason in reasons]
    assert decided(committed, *mentions) == [WAITS] * 4
    assert made_by_the_model(committed) == []
    assert job.run_metadata["held"] == dict.fromkeys(sorted(reasons), 1)
    assert (job.run_metadata["applied"], job.run_metadata["waiting"]) == ({}, 4)
    rows = client.get(
        "/mentions", headers=keys["reader"], params={"report_id": report_id, "status": "unresolved"}
    ).json()
    served = {row["id"]: row["suggestion"] for row in rows}
    assert [served[mention]["held"] for mention in mentions] == reasons
    assert (served[mentions[0]]["entity"], served[mentions[1]]["entity"]["id"]) == (None, actor)
    assert decide(committed) == names_job.Queued()


def test_an_answer_the_database_refuses_is_held_and_the_others_are_kept(
    committed: Committed, model, names, policy, known, monkeypatch: pytest.MonkeyPatch
) -> None:
    names(name_auto_decide=True)
    with committed() as session:
        session.add(Entity(kind="malware", name="PlugX"))
        session.commit()
    _, (before, refused, late, after) = ready(committed, "MgBot", "plugx", "Late", "ValleyRAT")
    # Refused when the entity is written: the rule that would have held
    # the name sees nothing.
    monkeypatch.setattr(apply, "held_by_any_kind", lambda session, names_: False)
    # Refused at the last write of an answer, with the entity, the link
    # and their audit rows written.
    carry_over = settle.carry_over

    def refuse_late(session, entity, actor) -> int:
        if entity.name == "Late":
            raise IntegrityError("carry over", {}, Exception("refused"))
        return carry_over(session, entity, actor)

    monkeypatch.setattr(settle, "carry_over", refuse_late)
    model.answers += [said(), said(), said(), said()]
    job = ask(committed)
    assert used(committed, before, refused, late, after) == [
        (True, None),
        (False, "failed"),
        (False, "failed"),
        (True, None),
    ]
    (first, _, _), (second, _, name) = made_by_the_model(committed)
    assert name == "ValleyRAT"
    assert decided(committed, before, refused, late, after) == [
        ("resolved", first, MODEL, first),
        WAITS,
        WAITS,
        ("resolved", second, MODEL, second),
    ]
    assert (job.state, job.run_metadata["held"], job.run_metadata["applied"]) == (
        "succeeded",
        {"failed": 2},
        {"new": 2},
    )
    # Nothing of a refused one stayed: no entity, no link, no audit row.
    assert [target for _, target, _ in audited(committed, "entity.create")] == [first, second]
    assert [target for _, target, _ in audited(committed, "mention.create")] == [before, after]
    assert decide(committed) == names_job.Queued()


def test_a_stored_answer_that_is_not_one_is_held(
    committed: Committed, model, names, policy, known
) -> None:
    names(name_auto_decide=True)
    report_id, (_, other) = ready(committed, "MgBot", "ValleyRAT")
    model.answers += [said(), said("not_an_entity", confidence="low")]
    ask(committed)
    with committed() as session:
        # Written by hand: no job stores this.
        found = session.get(EntityMention, other)
        found.suggestion = {**found.suggestion, "decision": "maybe", "confidence": "high"}
        session.commit()
    assert decide(committed).queued == [report_id]
    assert run(committed) == JobKind.NAME_DECISION
    assert len(model.calls) == 2
    assert used(committed, other) == [(False, "unreadable")]
    assert decided(committed, other) == [WAITS]
    assert decide(committed) == names_job.Queued()


def test_only_so_many_entities_are_made_for_a_report_in_one_job(
    committed: Committed, model, names, policy, known
) -> None:
    names(name_auto_decide=True)
    # Held, so it is not one of those made.
    known("actor", "Family 0")
    report_id, mentions = ready(committed, *(f"Family {number}" for number in range(17)))
    model.answers += [said()] * 17
    job = ask(committed)
    assert (job.run_metadata["applied"], job.run_metadata["held"], job.run_metadata["left"]) == (
        {"new": 15},
        {"name_taken": 1},
        1,
    )
    assert job.run_metadata["waiting"] == 2
    assert len(made_by_the_model(committed)) == 15
    assert used(committed, mentions[0], mentions[15], mentions[16]) == [
        (False, "name_taken"),
        (True, None),
        (False, None),
    ]
    assert decided(committed, mentions[16]) == [WAITS]

    # The one left over is the report's work, and takes no model.
    assert decide(committed).queued == [report_id]
    assert run(committed) == JobKind.NAME_DECISION
    job = last_job(committed)
    assert len(model.calls) == 17
    assert (job.run_metadata["applied"], job.run_metadata["left"]) == ({"new": 1}, 0)
    assert [name for _, _, name in made_by_the_model(committed)] == [
        f"Family {number}" for number in range(1, 17)
    ]
    assert decide(committed) == names_job.Queued()


def test_a_smaller_number_of_new_entities_can_be_set(
    committed: Committed, model, names, policy, known
) -> None:
    names(name_auto_decide=True, name_max_new_per_report=1)
    strike = known("malware", "Cobalt Strike")
    _, (first, second, existing, never) = ready(
        committed, "MgBot", "ValleyRAT", "cobalt-strike beacon", "curl"
    )
    model.answers += [
        said(),
        said(),
        said("existing", entity_id=strike),
        said("not_an_entity"),
    ]
    job = ask(committed)
    # Only new entities are counted: the other answers are applied.
    assert used(committed, first, second, existing, never) == [
        (True, None),
        (False, None),
        (True, None),
        (True, None),
    ]
    assert (job.run_metadata["left"], job.run_metadata["waiting"]) == (1, 1)


def test_a_models_entity_takes_the_same_name_waiting_in_other_reports(
    client: TestClient, keys, committed: Committed, model, names, policy, known
) -> None:
    names(name_auto_decide=True)
    first, (asked, again) = ready(committed, "MgBot", "MGBOT")
    second, (same, different) = ready(committed, "mgbot", "MgBot loader", title="Another")
    model.answers += [said(), said("not_an_entity")]
    assert decide(committed, first).queued == [first]
    assert run(committed) == JobKind.NAME_DECISION
    job = last_job(committed)
    ((made, _, _),) = made_by_the_model(committed)
    # The entity has the name as an alias, which decides the same name
    # everywhere: in this report, whatever the model said of it, and in
    # the other.
    assert decided(committed, asked, again, same, different) == [
        ("resolved", made, MODEL, made),
        ("resolved", made, None, made),
        ("resolved", made, None, made),
        WAITS,
    ]
    assert used(committed, again) == [(False, None)]
    assert audited(committed, "mention.carry_over") == [
        (MODEL, made, {"mention_ids": [again, same], "report_ids": [first, second]})
    ]
    assert (job.run_metadata["carried"], job.run_metadata["applied"]) == (2, {"new": 1})
    assert job.run_metadata["waiting"] == 0

    # How each name was linked, on the entity's page.
    chosen = client.post(
        f"/mentions/{different}/resolve",
        headers=keys["operator"],
        json={"action": "resolve", "entity_id": made},
    )
    assert chosen.status_code == 200, chosen.text
    page = client.get(f"/entities/malware/{made}", headers=keys["reader"]).json()
    assert {
        mention["id"]: mention["resolved_by"]
        for report in page["linked_reports"]
        for mention in report["mentions"]
    } == {asked: "model", again: "alias", same: "alias", different: "operator"}
    assert decide(committed) == names_job.Queued()


def test_a_name_decided_and_reopened_meanwhile_is_left_to_the_operator(
    client: TestClient, keys, committed: Committed, model, names, policy, known, monkeypatch
) -> None:
    names(name_auto_decide=True)
    entity = known("malware", "PlugX")
    _, (mention, other) = ready(committed, "MgBot", "ValleyRAT")

    def operator() -> None:
        for request, body in (
            ("resolve", {"action": "resolve", "entity_id": entity}),
            ("reopen", None),
        ):
            done = client.post(
                f"/mentions/{mention}/{request}", headers=keys["operator"], json=body
            )
            assert done.status_code == 200, done.text

    during(monkeypatch, operator)
    model.answers += [said("not_an_entity"), said("not_an_entity")]
    job = ask(committed)
    assert decided(committed, mention, other) == [WAITS, ("rejected", None, MODEL, None)]
    # It waits for an operator, and is counted as waiting.
    assert job.run_metadata["waiting"] == 1
    assert suggestions(committed, mention) == [None]
    # And no later job takes it up.
    assert decide(committed) == names_job.Queued()


def test_a_reopened_name_keeps_its_answer_and_no_job_applies_it(
    client: TestClient, keys, committed: Committed, model, names, policy, known
) -> None:
    names(name_auto_decide=True)
    report_id, (mention, stored) = ready(committed, "MgBot", "ValleyRAT")
    model.answers += [said("not_an_entity"), said(confidence="low")]
    ask(committed)
    assert decided(committed, mention) == [("rejected", None, MODEL, None)]
    # The model was wrong; the operator takes the name back.
    reopened = client.post(f"/mentions/{mention}/reopen", headers=keys["operator"])
    assert reopened.status_code == 200, reopened.text
    assert (reopened.json()["decided_by"], reopened.json()["suggestion"]["applied"]) == (None, True)
    with committed() as session:
        # An answer the model was sure of and that was not used: on the
        # reopened name, and on another name of the report.
        sure = {**session.get(EntityMention, stored).suggestion, "confidence": "high"}
        session.get(EntityMention, mention).suggestion = dict(sure)
        session.get(EntityMention, stored).suggestion = dict(sure)
        session.commit()
    # The job runs for the other name, and leaves the reopened one alone.
    assert decide(committed).queued == [report_id]
    assert run(committed) == JobKind.NAME_DECISION
    ((made, _, name),) = made_by_the_model(committed)
    assert name == "ValleyRAT"
    assert decided(committed, mention, stored) == [WAITS, ("resolved", made, MODEL, made)]
    assert used(committed, mention, stored) == [(False, None), (True, None)]
    assert decide(committed) == names_job.Queued()


def test_the_name_of_a_models_entity_that_was_deleted_is_asked_about_again(
    client: TestClient, keys, committed: Committed, model, names, policy, known
) -> None:
    names(name_auto_decide=True)
    report_id, (mention,) = ready(committed, "MgBot")
    model.answers.append(said())
    ask(committed)
    ((made, _, _),) = made_by_the_model(committed)
    removed = client.delete(
        f"/entities/malware/{made}", headers=keys["operator"], params={"mentions": "reopen"}
    )
    assert removed.status_code == 200, removed.text
    assert (decided(committed, mention), suggestions(committed, mention)) == ([WAITS], [None])
    assert decide(committed).queued == [report_id]
    model.answers.append(said("not_an_entity"))
    assert run(committed) == JobKind.NAME_DECISION
    assert len(model.calls) == 2
    assert decided(committed, mention) == [("rejected", None, MODEL, None)]
    assert made_by_the_model(committed) == []


def test_an_answer_made_under_another_policy_is_not_applied(
    committed: Committed, model, names, policy, known
) -> None:
    _, (mention,) = ready(committed, "MgBot")
    model.answers.append(said())
    ask(committed)
    latest = set_policy(committed, "Nothing is an entity.\n")
    names(name_auto_decide=True)
    model.answers.append(said("not_an_entity"))
    ask(committed)
    # Asked again under the policy that is active, and that answer is the one used.
    assert len(model.calls) == 2
    assert decided(committed, mention) == [("rejected", None, MODEL, None)]
    (stored,) = suggestions(committed, mention)
    assert (stored["policy_id"], stored["decision"], stored["applied"]) == (
        latest,
        "not_an_entity",
        True,
    )
    assert made_by_the_model(committed) == []


def test_a_policy_set_while_the_model_is_asked_keeps_every_answer_from_being_applied(
    committed: Committed, model, names, policy, known, monkeypatch: pytest.MonkeyPatch
) -> None:
    names(name_auto_decide=True)
    _, (mention,) = ready(committed, "MgBot")
    during(monkeypatch, lambda: set_policy(committed, "Nothing is an entity.\n"))
    model.answers.append(said())
    job = ask(committed)
    assert (decided(committed, mention), suggestions(committed, mention)) == ([WAITS], [None])
    assert job.run_metadata["policy_changed"] is True
    assert "applied" not in job.run_metadata
    assert made_by_the_model(committed) == []


def test_the_publishing_job_counts_an_answer_to_apply_as_work(
    committed: Committed, model, names, policy, known
) -> None:
    """One question for the job that publishes and for the command."""
    _, (mention,) = ready(committed, "MgBot")
    model.answers.append(said())
    ask(committed)
    with committed() as session:
        extraction_id = session.get(EntityMention, mention).extraction_id
        assert names_job.job_for(session, extraction_id) is None
        names(name_auto_decide=True)
        queued = names_job.job_for(session, extraction_id)
        assert (queued.kind, queued.payload) == (
            JobKind.NAME_DECISION,
            {"extraction_id": extraction_id},
        )
        count = session.scalar(select(func.count()).select_from(Entity))
    assert count == 0
