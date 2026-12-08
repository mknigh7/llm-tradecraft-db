"""Attribution (design 6.11): a model says which of a report's names each
behavior belongs to, and search, the evidence, an entity's reports and a
brief's names go by it."""

# ruff: noqa: F811  (fixtures imported from other test modules are named as arguments)

from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from helpers import attribute
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker
from test_enrich import (  # noqa: F401  (entities, release: fixtures)
    CHAIN,
    EVIDENCE,
    MAPPINGS,
    add_report,
    entities,
    jobs,
    publish,
    release,
    run,
    state,
)
from test_search import corpus, extraction_of, find, ids  # noqa: F401  (corpus: a fixture)

from llm_tradecraft_db import cli
from llm_tradecraft_db.config import get_settings
from llm_tradecraft_db.db.enums import JobKind
from llm_tradecraft_db.db.models import (
    AttributionRun,
    AuditLog,
    Behavior,
    BehaviorMention,
    Entity,
    EntityAlias,
    EntityMention,
    Job,
    Report,
    ReportEntity,
)
from llm_tradecraft_db.enrich import attribution_job
from llm_tradecraft_db.jobs import queue
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure

Committed = sessionmaker[Session]

# EVIDENCE has two behaviors and four names: N1 the actor, N2 to N4 software.
LINKS = {"behaviors": [{"behavior": 1, "names": [1, 3]}, {"behavior": 2, "names": [1, 2]}]}


def links(committed: Committed) -> list[tuple[int, str]]:
    """Every link, as (behavior ordinal, the name as written)."""
    with committed() as session:
        return [
            tuple(row)
            for row in session.execute(
                select(Behavior.ordinal, EntityMention.surface_text)
                .join(BehaviorMention, BehaviorMention.behavior_id == Behavior.id)
                .join(EntityMention, EntityMention.id == BehaviorMention.mention_id)
                .order_by(Behavior.ordinal, EntityMention.id)
            )
        ]


# The answer


def check(answer: object, dropped: dict | None = None) -> list[tuple[int, int]] | None:
    return attribution_job.check(
        answer,
        ordinals=frozenset({1, 2, 3}),
        names={1: 101, 2: 102, 3: 103},
        dropped={} if dropped is None else dropped,
    )


def test_links_to_known_behaviors_and_names_are_kept() -> None:
    dropped: dict[str, int] = {}
    answer = {
        "behaviors": [
            {"behavior": 1, "names": [1, 3, 1, 9, "2", True]},
            {"behavior": 2, "names": []},
            {"behavior": 7, "names": [1]},
            {"behavior": 1, "names": [2]},
            {"behavior": "3", "names": [1]},
            {"behavior": 3, "names": "N1"},
            "junk",
        ]
    }
    # A behavior given twice has the names of both rows.
    assert check(answer, dropped) == [(1, 101), (1, 103), (1, 102)]
    assert dropped == {"repeated": 1, "unknown_name": 1, "malformed": 5, "unknown_behavior": 1}


@pytest.mark.parametrize("answer", [None, [], {}, {"behaviors": "none"}, "text"])
def test_what_is_not_a_list_of_behaviors_is_refused(answer) -> None:
    assert check(answer) is None


def test_a_behavior_given_every_name_is_cut(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(attribution_job, "MAX_PER_BEHAVIOR", 2)
    dropped: dict[str, int] = {}
    assert check({"behaviors": [{"behavior": 1, "names": [1, 2, 3]}]}, dropped) == [
        (1, 101),
        (1, 102),
    ]
    assert dropped == {"over_limit": 1}


def test_the_prompt_separates_an_actors_own_behavior_from_a_mention() -> None:
    assert "only for comparison" in attribution_job.SYSTEM
    assert "never by what you know" in attribution_job.SYSTEM
    assert set(attribution_job.SCHEMA["properties"]["behaviors"]["items"]["required"]) == {
        "behavior",
        "names",
    }


# The job


def test_a_new_report_is_attributed_before_it_is_published(
    client: TestClient, keys, committed: Committed, model, release, entities
) -> None:
    model.attribution.append(LINKS)
    report_id = publish(committed, model, EVIDENCE, MAPPINGS)
    assert links(committed) == [
        (1, "cozy bear"),
        (1, "Mimikatz"),
        (2, "cozy bear"),
        (2, "cobalt-strike"),
    ]
    (call,) = model.attribution_calls
    # The alias is extraction's unless one is set: it reads what extraction reads.
    assert (call["alias"], call["schema_name"]) == (
        get_settings().model_extraction,
        "attribution",
    )
    asked = call["messages"][1]["content"]
    assert "L000001: line 1" in asked
    assert "N1: actor | cozy bear" in asked and "N3: malware | Mimikatz" in asked
    assert "B2 [lines 4-5]: The actor copied a tool to disk." in asked
    job = jobs(committed, report_id)[3]
    assert (job.kind, job.state) == ("attribution", "succeeded")
    assert job.run_metadata["prompt_version"] == attribution_job.PROMPT_VERSION
    assert (job.run_metadata["links"], job.run_metadata["dropped"]) == (4, {})
    assert job.run_metadata["names_with_behaviors"] == 3
    with committed() as session:
        stored = session.scalars(select(AttributionRun)).one()
        assert (stored.job_id, stored.model_id, stored.model_alias) == (
            job.id,
            "provider/model-1",
            get_settings().model_extraction,
        )

    evidence = client.get(f"/reports/{report_id}/evidence", headers=keys["reader"]).json()
    assert evidence["attribution"]["prompt_version"] == attribution_job.PROMPT_VERSION
    first, second = evidence["behaviors"]
    assert [(name["name"], name["entity"]) for name in first["actors"]] == [
        ("cozy bear", {"id": entities["APT29"], "name": "APT29", "kind": "actor"})
    ]
    # A name the report took as malware went to the tool of that name.
    assert [(name["name"], name["kind"], name["entity"]["kind"]) for name in first["tools"]] == [
        ("Mimikatz", "malware", "tool")
    ]
    # A name nobody has decided yet is a name all the same.
    assert [(name["name"], name["entity"]) for name in second["tools"]] == [("cobalt-strike", None)]


def test_a_rejected_name_is_no_name_of_a_behavior(
    client: TestClient, keys, committed: Committed, model, release, entities
) -> None:
    model.attribution.append(LINKS)
    report_id = publish(committed, model, EVIDENCE, MAPPINGS)
    with committed() as session:
        waiting = session.scalars(
            select(EntityMention.id).where(EntityMention.surface_text == "cobalt-strike")
        ).one()
    rejected = client.post(
        f"/mentions/{waiting}/resolve", headers=keys["operator"], json={"action": "reject"}
    )
    assert rejected.status_code == 200, rejected.text
    evidence = client.get(f"/reports/{report_id}/evidence", headers=keys["reader"]).json()
    assert evidence["behaviors"][1]["tools"] == []
    # The link is of the name, and is there again if the name is reopened.
    assert (2, "cobalt-strike") in links(committed)


def test_evidence_with_no_behavior_or_no_name_asks_no_model(
    committed: Committed, model, release
) -> None:
    report_id = publish(committed, model, {**EVIDENCE, "entities": []}, MAPPINGS)
    assert model.attribution_calls == []
    with committed() as session:
        stored = session.scalars(select(AttributionRun)).one()
        assert (stored.model_id, stored.input_tokens) == (None, None)
    assert jobs(committed, report_id)[3].run_metadata["links"] == 0
    assert state(committed, report_id) == "ready"


def test_an_answer_of_the_wrong_shape_is_asked_for_again(
    committed: Committed, model, release
) -> None:
    report_id, _ = add_report(committed, JobKind.EXTRACTION)
    model.answers += [EVIDENCE, MAPPINGS]
    model.attribution += [{"behaviors": "none"}, LINKS]
    assert [run(committed) for _ in range(4)] == CHAIN[:4]
    job = jobs(committed, report_id)[3]
    assert (job.state, job.error.split(":")[0]) == ("queued", "model_output_invalid")
    assert links(committed) == []
    assert [run(committed) for _ in CHAIN[3:]] == CHAIN[3:]
    assert len(links(committed)) == 4
    assert state(committed, report_id) == "ready"


def test_a_refused_attribution_fails_the_report_and_is_retried(
    client: TestClient, keys, committed: Committed, model, release
) -> None:
    report_id, _ = add_report(committed, JobKind.EXTRACTION)
    model.answers += [EVIDENCE, MAPPINGS]
    model.attribution += [PermanentFailure(FailureCode.MODEL_REFUSED)] * 2 + [LINKS]
    assert [run(committed) for _ in range(5)] == [*CHAIN[:4], CHAIN[3]]
    failed = jobs(committed, report_id)[-1]
    assert (failed.kind, failed.state, state(committed, report_id)) == (
        "attribution",
        "failed",
        "failed",
    )
    retried = client.post(f"/jobs/{failed.id}/retry", headers=keys["operator"])
    assert retried.status_code == 202, retried.text
    assert [run(committed) for _ in CHAIN[3:]] == CHAIN[3:]
    assert state(committed, report_id) == "ready"
    assert len(links(committed)) == 4


def test_published_evidence_is_attributed_again_on_request(
    client: TestClient, keys, committed: Committed, model, release, entities
) -> None:
    model.attribution.append(LINKS)
    report_id = publish(committed, model, EVIDENCE, MAPPINGS)
    waiting, _ = add_report(committed, JobKind.EXTRACTION)
    refused = client.post(f"/reports/{waiting}/attributions", headers=keys["operator"])
    assert (refused.status_code, refused.json()["error"]["code"]) == (409, "conflict")
    path = f"/reports/{report_id}/attributions"
    assert client.post(path, headers=keys["submitter"]).status_code == 403
    assert client.post("/reports/999999/attributions", headers=keys["operator"]).status_code == 404
    queued = client.post(path, headers=keys["operator"])
    assert queued.status_code == 202, queued.text
    assert queued.json()["kind"] == "attribution"
    assert client.post(path, headers=keys["operator"]).status_code == 409
    with committed() as session:
        extraction_id = session.get(Report, report_id).active_extraction_id
        assert session.get(Job, queued.json()["id"]).payload == {"extraction_id": extraction_id}
        audited = session.scalars(
            select(AuditLog).where(AuditLog.action == "report.attribute")
        ).one()
        assert audited.target_id == report_id
        verified = session.scalars(select(Behavior).where(Behavior.ordinal == 1)).one()
        verified.verified, verified.verified_at = True, datetime.now(UTC)
        # The other report's extraction is older in the queue; leave it be.
        session.execute(Job.__table__.delete().where(Job.report_id == waiting))
        session.commit()
    model.attribution.append({"behaviors": [{"behavior": 2, "names": [4]}]})
    # Nothing follows a run over evidence that is published.
    assert [run(committed), run(committed)] == [JobKind.ATTRIBUTION, None]
    assert links(committed) == [(2, "Something New")]
    with committed() as session:
        # Both runs are kept; the links are those of the second.
        _, second = session.scalars(select(AttributionRun.id).order_by(AttributionRun.id)).all()
        assert set(session.scalars(select(BehaviorMention.attribution_run_id))) == {second}
        report = session.get(Report, report_id)
        assert (report.state, report.active_extraction_id) == ("ready", extraction_id)
        # The behaviors are the same rows, with what an operator set on them.
        assert session.scalars(select(Behavior.verified).order_by(Behavior.ordinal)).all() == [
            True,
            False,
        ]


# Evidence published before behaviors were attributed


def unattributed(committed: Committed, model) -> int:
    """A ready report as one published before the stage existed."""
    report_id = publish(committed, model, EVIDENCE, MAPPINGS)
    with committed() as session:
        session.execute(
            AttributionRun.__table__.delete().where(AttributionRun.report_id == report_id)
        )
        session.execute(
            Job.__table__.delete().where(
                Job.kind == JobKind.ATTRIBUTION, Job.report_id == report_id
            )
        )
        session.commit()
    return report_id


@pytest.mark.parametrize("kind", ["technique_mapping", "attack_remap"])
def test_a_mapping_run_again_that_was_cancelled_does_not_hold_the_command_back(
    kind: str, committed: Committed, model, release, capsys: pytest.CaptureFixture[str]
) -> None:
    report_id = unattributed(committed, model)
    with committed() as session:
        active = session.get(Report, report_id).active_extraction_id
        session.add(
            Job(
                kind=kind,
                state="cancelled",
                report_id=report_id,
                payload={"extraction_id": active, "attack_version": "1"},
            )
        )
        session.commit()
    assert cli.main(["attribution", "queue"], session_factory=committed) == 0
    assert f"Queued a job for 1 reports: {report_id}" in capsys.readouterr().out


def test_the_command_queues_a_job_for_each_report_that_lacks_one(
    client: TestClient,
    keys,
    committed: Committed,
    model,
    release,
    capsys: pytest.CaptureFixture[str],
) -> None:
    old = unattributed(committed, model)
    older = unattributed(committed, model)
    done = publish(committed, model, EVIDENCE, MAPPINGS)
    busy = unattributed(committed, model)
    stage_failed = unattributed(committed, model)
    with committed() as session:
        queue.enqueue(session, kind=JobKind.NAME_DECISION, report_id=busy)
        session.add(Job(kind="extraction", state="failed", report_id=stage_failed))
        session.commit()
    evidence = client.get(f"/reports/{old}/evidence", headers=keys["reader"]).json()
    assert evidence["attribution"] is None
    assert all(row["actors"] == [] and row["tools"] == [] for row in evidence["behaviors"])

    assert cli.main(["attribution", "queue", "--limit", "1"], session_factory=committed) == 0
    said = capsys.readouterr().out
    assert f"Queued a job for 1 reports: {old}" in said
    assert "Left for the next run by --limit: 3 reports." in said
    assert cli.main(["attribution", "queue"], session_factory=committed) == 0
    said = capsys.readouterr().out
    assert f"Queued a job for 1 reports: {older}" in said
    assert f"Busy, 2 reports with a job that is queued or running: {old}, {busy}" in said
    assert f"with --report: {stage_failed}" in said
    with committed() as session:
        queued = session.scalars(
            select(Job).where(Job.kind == JobKind.ATTRIBUTION, Job.state == "queued")
        ).all()
        assert {job.report_id for job in queued} == {old, older}
        assert {job.created_by_key_prefix for job in queued} == {"admin-cli"}
        session.execute(Job.__table__.delete().where(Job.report_id.in_([busy, stage_failed])))
        session.commit()
    model.attribution += [LINKS, LINKS]
    assert [run(committed), run(committed)] == [JobKind.ATTRIBUTION] * 2
    assert len(links(committed)) == 8

    # A report that has a run is left alone, unless asked for.
    assert cli.main(["attribution", "queue", "--report", str(done)], session_factory=committed) == 0
    assert "Nothing queued." in capsys.readouterr().out
    again = ["attribution", "queue", "--report", str(done), "--again"]
    assert cli.main(again, session_factory=committed) == 0
    assert f"Queued a job for 1 reports: {done}" in capsys.readouterr().out
    assert cli.main(["attribution", "queue", "--report", "999999"], session_factory=committed) == 1


def test_a_failed_run_over_published_evidence_does_not_hold_the_report(
    committed: Committed, model, release
) -> None:
    report_id = unattributed(committed, model)
    model.attribution += [PermanentFailure(FailureCode.MODEL_REJECTED), LINKS]
    assert attribution_queue(committed) == [report_id]
    assert run(committed) == JobKind.ATTRIBUTION
    assert (jobs(committed, report_id)[-1].state, state(committed, report_id)) == (
        "failed",
        "ready",
    )
    # Among all reports it is passed over: every run would queue it again,
    # before the others. Its own failed run is no stage a later job would
    # strand, so it is tried again when asked for by its ID.
    assert attribution_queue(committed) == []
    assert attribution_queue(committed, report_id) == [report_id]
    assert run(committed) == JobKind.ATTRIBUTION
    assert len(links(committed)) == 4


def test_an_answer_with_nothing_to_keep_does_not_take_the_names_away(
    committed: Committed, model, release
) -> None:
    model.attribution.append(LINKS)
    report_id = publish(committed, model, EVIDENCE, MAPPINGS)
    model.attribution.append({"behaviors": [{"behavior": 0, "names": [1]}]})
    assert attribution_queue(committed, report_id, again=True) == [report_id]
    assert run(committed) == JobKind.ATTRIBUTION
    job = jobs(committed, report_id)[-1]
    assert (job.state, job.error.split(":")[0]) == ("queued", "model_output_invalid")
    assert len(links(committed)) == 4
    # An answer that gives no behavior a name is one, and is stored.
    model.attribution.append({"behaviors": []})
    assert run(committed) == JobKind.ATTRIBUTION
    assert links(committed) == []


def attribution_queue(
    committed: Committed, report_id: int | None = None, again: bool = False
) -> list[int]:
    with committed() as session:
        found = attribution_job.queue_reports(
            session, report_id=report_id, actor="test", again=again
        )
        session.commit()
        return found.queued


# Search, an entity's reports


@pytest.fixture
def named(corpus, committed: Committed) -> dict[str, int]:
    """Three reports that name APT29 and Mimikatz: one whose behaviors are
    theirs, one that only names them, and one no model has attributed."""
    theirs = corpus("Theirs", behaviors=[("A dump of LSASS was made.", 1), ("It left.", 2)])
    compared = corpus("Compared", behaviors=[("A service was installed.", 1)])
    before = corpus("Before", behaviors=[("A task was created.", 1)])
    with committed() as session:
        made = {}
        for kind, name, alias in (("actor", "APT29", "Cozy Bear"), ("tool", "Mimikatz", None)):
            entity = Entity(kind=kind, name=name)
            entity.aliases += [
                EntityAlias(alias=each, source="operator") for each in (name, alias) if each
            ]
            session.add(entity)
            session.flush()
            made[name] = entity
        for report_id in (theirs, compared, before):
            extraction = extraction_of(session, report_id)
            mentions = {}
            # Two names of the one actor; only the first is given behaviors.
            for text, name in (
                ("APT29", "APT29"),
                ("Cozy Bear", "APT29"),
                ("mimikatz", "Mimikatz"),
            ):
                mention = EntityMention(
                    surface_text=text,
                    entity_kind=made[name].kind,
                    start_line=1,
                    end_line=1,
                    status="resolved",
                    entity_id=made[name].id,
                    resolved_kind=made[name].kind,
                    resolved_at=datetime.now(UTC),
                )
                extraction.mentions.append(mention)
                session.flush()
                session.add(
                    ReportEntity(
                        report_id=report_id, entity_id=made[name].id, mention_id=mention.id
                    )
                )
                mentions[text] = mention.id
            first = extraction.behaviors[0].id
            if report_id == theirs:
                attribute(
                    session, extraction, [(first, mentions["APT29"]), (first, mentions["mimikatz"])]
                )
            elif report_id == compared:
                attribute(session, extraction)
        session.commit()
        return {
            "theirs": theirs,
            "compared": compared,
            "before": before,
            "apt29": made["APT29"].id,
            "mimikatz": made["Mimikatz"].id,
        }


@pytest.mark.parametrize("filters", [{"actors": ["cozy bear"]}, {"tools": ["Mimikatz"]}])
def test_a_name_finds_the_reports_with_behaviors_of_it(
    client: TestClient, keys, named, filters
) -> None:
    # The report no model has attributed is matched by the name, as before.
    assert sorted(ids(find(client, keys, **filters))) == [named["theirs"], named["before"]]
    assert sorted(ids(find(client, keys, **filters, mentions=True))) == sorted(
        [named["theirs"], named["compared"], named["before"]]
    )


def test_a_hit_lists_the_actors_its_behaviors_are_attributed_to(
    client: TestClient, keys, named
) -> None:
    hits = {hit["id"]: hit["actors"] for hit in find(client, keys, min_quality=0)["results"]}
    assert hits == {named["theirs"]: ["APT29"], named["compared"]: [], named["before"]: ["APT29"]}


def test_a_name_that_is_only_mentioned_is_said_to_be(
    client: TestClient, keys, named, committed: Committed
) -> None:
    with committed() as session:
        session.execute(
            Report.__table__.delete().where(Report.id.in_([named["theirs"], named["before"]]))
        )
        session.commit()
    found = find(client, keys, actors=["APT29"], tools=["mimikatz", "PlugX"])
    assert found["results"] == []
    assert [(item["value"], item["known"], item["mentioned"]) for item in found["unmatched"]] == [
        ("APT29", True, True),
        ("mimikatz", True, True),
        ("PlugX", False, False),
    ]
    # Asked for with mentions, the names match and only the unknown one is at fault.
    found = find(client, keys, actors=["APT29"], tools=["mimikatz", "PlugX"], mentions=True)
    assert [(item["value"], item["mentioned"]) for item in found["unmatched"]] == [("PlugX", False)]


def test_a_link_an_operator_made_by_hand_matches_without_a_behavior(
    client: TestClient, keys, named, committed: Committed
) -> None:
    with committed() as session:
        session.add(
            ReportEntity(
                report_id=named["compared"],
                entity_id=named["apt29"],
                asserted_by_key_prefix="ltdb_someone",
            )
        )
        session.commit()
    assert named["compared"] in ids(find(client, keys, actors=["APT29"]))


def test_an_entitys_reports_say_how_many_behaviors_are_its_own(
    client: TestClient, keys, named
) -> None:
    for kind, entity in (("actor", "apt29"), ("tool", "mimikatz")):
        detail = client.get(f"/entities/{kind}/{named[entity]}", headers=keys["reader"]).json()
        assert {report["id"]: report["behaviors"] for report in detail["linked_reports"]} == {
            named["theirs"]: 1,
            named["compared"]: 0,
            named["before"]: None,
        }
