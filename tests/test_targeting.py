"""Targeting (design 6.11): a model reads a report for who it says was
attacked, as sectors, countries and regions of fixed lists, and the
evidence lists what it found."""

# ruff: noqa: F811  (fixtures imported from other test modules are named as arguments)

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker
from test_enrich import (  # noqa: F401  (entities, release: fixtures)
    CHAIN,
    EVIDENCE,
    MAPPINGS,
    add_report,
    entities,
    jobs,
    lines,
    publish,
    release,
    run,
    state,
)

from llm_tradecraft_db import cli, targets
from llm_tradecraft_db.config import get_settings
from llm_tradecraft_db.db.enums import JobKind
from llm_tradecraft_db.db.models import (
    AuditLog,
    EntityMention,
    Job,
    Report,
    ReportEntity,
    Target,
    TargetingRun,
    TargetMention,
)
from llm_tradecraft_db.enrich import attribution_job, targeting_job
from llm_tradecraft_db.jobs.failures import FailureCode, PermanentFailure

Committed = sessionmaker[Session]

# The targeting stage's place in the chain.
AT = CHAIN.index(JobKind.TARGETING)


def target(kind: str, value: str, source: dict, actors: list | None = None, written="x") -> dict:
    return {
        "kind": kind,
        "value": value,
        "as_written": written,
        "source": source,
        "actors": actors or [],
    }


# EVIDENCE names one actor: N1, cozy bear.
FOUND = {
    "targets": [
        target("sector", "government-national", lines(2, 3), [1], "foreign ministries"),
        target("country", "UA", lines(2, 3), [1], "in Ukraine"),
        target("region", "western-europe", lines(8, 8), [], "Western European banks"),
    ]
}


def stored(committed: Committed) -> list[tuple[str, str, str, list[str]]]:
    """Every target, as (kind, value, the report's words, its actors' names)."""
    with committed() as session:
        return [
            (
                row.kind,
                row.value,
                row.as_written,
                session.scalars(
                    select(EntityMention.surface_text)
                    .join(TargetMention, TargetMention.mention_id == EntityMention.id)
                    .where(TargetMention.target_id == row.id)
                    .order_by(EntityMention.id)
                ).all(),
            )
            for row in session.scalars(select(Target).order_by(Target.id))
        ]


def targeting_queue(
    committed: Committed, report_id: int | None = None, again: bool = False
) -> list[int]:
    with committed() as session:
        found = targeting_job.queue_reports(session, report_id=report_id, actor="test", again=again)
        session.commit()
        return found.queued


# The lists


def test_every_country_lies_in_a_region_and_a_region_holds_its_parts() -> None:
    assert all(home in targets.REGIONS for _, home in targets.COUNTRIES.values())
    assert all(
        parent is None or parent in targets.REGIONS for _, parent in targets.REGIONS.values()
    )
    assert targets.regions_of("caribbean") == ["caribbean", "latin-america-caribbean", "americas"]
    regions, countries = targets.within("europe")
    assert "western-europe" in regions and "europe" in regions and "asia" not in regions
    assert {"DE", "GB", "UA"} <= countries and "US" not in countries
    assert targets.within("western-europe")[1] >= {"FR", "DE"}
    assert "GB" not in targets.within("western-europe")[1]
    assert (targets.name("country", "GB"), targets.name("sector", "financial-services")) == (
        "United Kingdom",
        "Financial services",
    )
    assert targets.known("country", "US") and not targets.known("country", "ZZ")
    assert not targets.known("sector", "US") and not targets.known("planet", "US")


# The answer


def check(answer: object, dropped: dict | None = None) -> list[targeting_job.Found] | None:
    return targeting_job.check(
        answer,
        line_count=10,
        figures=frozenset({2}),
        names={1: 101, 2: 102},
        dropped={} if dropped is None else dropped,
    )


def test_targets_of_the_lists_with_a_real_place_are_kept() -> None:
    dropped: dict[str, int] = {}
    figure = {"start_line": None, "end_line": None, "figure": 2}
    answer = {
        "targets": [
            target("sector", "Financial-Services", lines(1, 2), [1, 9, "2", True]),
            target("country", "gb", lines(3, 3), [2]),
            target("region", "western-asia", figure),
            # The same value at another place is another statement.
            target("sector", "financial-services", lines(6, 6), [2]),
            # At the same place it is the same one, of both actors.
            target("sector", "financial-services", lines(1, 2), [2, 1]),
            target("sector", "banking", lines(1, 1)),
            target("country", "ZZ", lines(1, 1)),
            target("country", "United Kingdom", lines(1, 1)),
            target("region", "middle-east", lines(1, 1)),
            target("planet", "mars", lines(1, 1)),
            target("country", "US", lines(9, 11)),
            target("country", "US", {"start_line": None, "end_line": None, "figure": 3}),
            target("country", "US", {"start_line": 4, "end_line": None, "figure": None}),
            target("country", "US", lines(1, 1), written="  "),
            {"kind": "country", "value": "US"},
            "junk",
        ]
    }
    found = check(answer, dropped)
    assert [(item.kind, item.value, item.mentions) for item in found] == [
        ("sector", "financial-services", [101, 102]),
        ("country", "GB", [102]),
        ("region", "western-asia", []),
        ("sector", "financial-services", [102]),
    ]
    assert found[2].source.figure == 2
    assert dropped == {
        "unknown_name": 1,
        "malformed_name": 2,
        "repeated": 1,
        "unknown_value": 5,
        "bad_source": 3,
        "malformed": 3,
    }


@pytest.mark.parametrize("answer", [None, [], {}, {"targets": "none"}, "text"])
def test_what_is_not_a_list_of_targets_is_refused(answer) -> None:
    assert check(answer) is None


def test_an_answer_that_lists_the_world_is_cut(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(targeting_job, "MAX_TARGETS", 2)
    dropped: dict[str, int] = {}
    answer = {"targets": [target("country", code, lines(1, 1)) for code in ("US", "GB", "DE")]}
    assert [item.value for item in check(answer, dropped)] == ["US", "GB"]
    assert dropped == {"over_limit": 1}


def test_words_longer_than_a_few_are_cut_to_their_start() -> None:
    (found,) = check({"targets": [target("country", "US", lines(1, 1), written="a" * 500)]})
    assert found.as_written == "a" * targeting_job.MAX_AS_WRITTEN


def test_the_prompt_gives_the_lists_and_says_what_is_no_target() -> None:
    for value in (*targets.SECTORS, *targets.REGIONS):
        assert f"\n- {value}" in targeting_job.SYSTEM
    assert "Where an actor is from" in targeting_job.SYSTEM
    # Since targeting-2: what a trial on real reports took for targets.
    assert "an earlier campaign that the report recalls" in targeting_job.SYSTEM
    assert "only exposed or vulnerable" in targeting_job.SYSTEM
    assert "A possible link" in targeting_job.SYSTEM
    assert "never a whole sentence" in targeting_job.SYSTEM
    assert "never by what you know" in targeting_job.SYSTEM
    assert "empty list is then the correct answer" in targeting_job.SYSTEM
    assert set(targeting_job.SCHEMA["properties"]["targets"]["items"]["required"]) == {
        "kind",
        "value",
        "as_written",
        "source",
        "actors",
    }


# The job


def test_a_new_report_is_read_for_its_targets_before_it_is_published(
    client: TestClient, keys, committed: Committed, model, release, entities
) -> None:
    model.targeting.append(FOUND)
    report_id = publish(committed, model, EVIDENCE, MAPPINGS)
    assert stored(committed) == [
        ("sector", "government-national", "foreign ministries", ["cozy bear"]),
        ("country", "UA", "in Ukraine", ["cozy bear"]),
        ("region", "western-europe", "Western European banks", []),
    ]
    (call,) = model.targeting_calls
    # The alias is extraction's unless one is set: it reads what extraction reads.
    assert (call["alias"], call["schema_name"]) == (get_settings().model_extraction, "targeting")
    asked = call["messages"][1]["content"]
    assert "L000001: line 1" in asked
    # Actors only: software attacks nobody.
    assert "<<< names >>>\nN1: cozy bear\n<<< end names >>>" in asked
    job = jobs(committed, report_id)[AT]
    assert (job.kind, job.state) == ("targeting", "succeeded")
    assert job.run_metadata["prompt_version"] == targeting_job.PROMPT_VERSION
    assert (job.run_metadata["targets"], job.run_metadata["targets_with_actors"]) == (3, 2)
    assert job.run_metadata["dropped"] == {}
    with committed() as session:
        made = session.scalars(select(TargetingRun)).one()
        assert (made.job_id, made.model_id, made.model_alias) == (
            job.id,
            "provider/model-1",
            get_settings().model_extraction,
        )

    evidence = client.get(f"/reports/{report_id}/evidence", headers=keys["reader"]).json()
    assert evidence["targeting"]["prompt_version"] == targeting_job.PROMPT_VERSION
    sector, country, region = evidence["targets"]
    assert (sector["kind"], sector["value"], sector["name"], sector["as_written"]) == (
        "sector",
        "government-national",
        "National government",
        "foreign ministries",
    )
    assert (sector["start_line"], sector["end_line"], sector["figure_id"]) == (2, 3, None)
    assert [(name["name"], name["entity"]) for name in sector["actors"]] == [
        ("cozy bear", {"id": entities["APT29"], "name": "APT29", "kind": "actor"})
    ]
    assert (country["value"], country["name"]) == ("UA", "Ukraine")
    assert (region["value"], region["actors"]) == ("western-europe", [])

    # A name an operator rejected is no actor of a target.
    with committed() as session:
        mention = session.scalars(
            select(EntityMention).where(EntityMention.surface_text == "cozy bear")
        ).one()
        session.execute(ReportEntity.__table__.delete())
        mention.status, mention.entity_id, mention.resolved_kind = "rejected", None, None
        session.commit()
    evidence = client.get(f"/reports/{report_id}/evidence", headers=keys["reader"]).json()
    assert [row["actors"] for row in evidence["targets"]] == [[], [], []]


def test_a_report_that_names_no_victim_has_a_run_and_no_target(
    client: TestClient, keys, committed: Committed, model, release
) -> None:
    report_id = publish(committed, model, EVIDENCE, MAPPINGS)
    assert stored(committed) == []
    evidence = client.get(f"/reports/{report_id}/evidence", headers=keys["reader"]).json()
    assert evidence["targeting"] is not None and evidence["targets"] == []


def test_a_targeting_answer_of_the_wrong_shape_is_asked_for_again(
    committed: Committed, model, release
) -> None:
    report_id, _ = add_report(committed, JobKind.EXTRACTION)
    model.answers += [EVIDENCE, MAPPINGS]
    model.targeting += [{"targets": "none"}, FOUND]
    assert [run(committed) for _ in range(AT + 1)] == CHAIN[: AT + 1]
    job = jobs(committed, report_id)[AT]
    assert (job.state, job.error.split(":")[0]) == ("queued", "model_output_invalid")
    assert stored(committed) == []
    assert [run(committed) for _ in CHAIN[AT:]] == CHAIN[AT:]
    assert len(stored(committed)) == 3
    assert state(committed, report_id) == "ready"


def test_a_refused_targeting_fails_the_report_and_is_retried(
    client: TestClient, keys, committed: Committed, model, release
) -> None:
    report_id, _ = add_report(committed, JobKind.EXTRACTION)
    model.answers += [EVIDENCE, MAPPINGS]
    model.targeting += [PermanentFailure(FailureCode.MODEL_REFUSED)] * 2 + [FOUND]
    assert [run(committed) for _ in range(AT + 2)] == [*CHAIN[: AT + 1], CHAIN[AT]]
    failed = jobs(committed, report_id)[-1]
    assert (failed.kind, failed.state, state(committed, report_id)) == (
        "targeting",
        "failed",
        "failed",
    )
    retried = client.post(f"/jobs/{failed.id}/retry", headers=keys["operator"])
    assert retried.status_code == 202, retried.text
    assert [run(committed) for _ in CHAIN[AT:]] == CHAIN[AT:]
    assert state(committed, report_id) == "ready"
    assert len(stored(committed)) == 3


def test_published_evidence_is_read_again_on_request(
    client: TestClient, keys, committed: Committed, model, release, entities
) -> None:
    model.targeting.append(FOUND)
    report_id = publish(committed, model, EVIDENCE, MAPPINGS)
    waiting, _ = add_report(committed, JobKind.EXTRACTION)
    refused = client.post(f"/reports/{waiting}/targetings", headers=keys["operator"])
    assert (refused.status_code, refused.json()["error"]["code"]) == (409, "conflict")
    path = f"/reports/{report_id}/targetings"
    assert client.post(path, headers=keys["submitter"]).status_code == 403
    assert client.post("/reports/999999/targetings", headers=keys["operator"]).status_code == 404
    queued = client.post(path, headers=keys["operator"])
    assert queued.status_code == 202, queued.text
    assert queued.json()["kind"] == "targeting"
    assert client.post(path, headers=keys["operator"]).status_code == 409
    with committed() as session:
        extraction_id = session.get(Report, report_id).active_extraction_id
        assert session.get(Job, queued.json()["id"]).payload == {"extraction_id": extraction_id}
        audited = session.scalars(select(AuditLog).where(AuditLog.action == "report.target")).one()
        assert audited.target_id == report_id
        # The other report's extraction is older in the queue; leave it be.
        session.execute(Job.__table__.delete().where(Job.report_id == waiting))
        session.commit()
    model.targeting.append({"targets": [target("country", "PL", lines(4, 4), [1], "Polish")]})
    # Nothing follows a run over evidence that is published.
    assert [run(committed), run(committed)] == [JobKind.TARGETING, None]
    assert stored(committed) == [("country", "PL", "Polish", ["cozy bear"])]
    with committed() as session:
        # Both runs are kept; the targets are those of the second.
        _, second = session.scalars(select(TargetingRun.id).order_by(TargetingRun.id)).all()
        assert set(session.scalars(select(Target.targeting_run_id))) == {second}
        report = session.get(Report, report_id)
        assert (report.state, report.active_extraction_id) == ("ready", extraction_id)


def test_an_answer_with_nothing_to_keep_does_not_take_the_targets_away(
    committed: Committed, model, release
) -> None:
    model.targeting.append(FOUND)
    report_id = publish(committed, model, EVIDENCE, MAPPINGS)
    model.targeting.append({"targets": [target("sector", "banking", lines(1, 1))]})
    assert targeting_queue(committed, report_id, again=True) == [report_id]
    assert run(committed) == JobKind.TARGETING
    job = jobs(committed, report_id)[-1]
    assert (job.state, job.error.split(":")[0]) == ("queued", "model_output_invalid")
    assert len(stored(committed)) == 3
    # An answer that names no victim is one, and is stored.
    model.targeting.append({"targets": []})
    assert run(committed) == JobKind.TARGETING
    assert stored(committed) == []


# Evidence published before reports were read for targets


def unread(committed: Committed, model) -> int:
    """A ready report as one published before the stage existed."""
    report_id = publish(committed, model, EVIDENCE, MAPPINGS)
    with committed() as session:
        session.execute(TargetingRun.__table__.delete().where(TargetingRun.report_id == report_id))
        session.execute(
            Job.__table__.delete().where(Job.kind == JobKind.TARGETING, Job.report_id == report_id)
        )
        session.commit()
    return report_id


def test_the_command_queues_a_job_for_each_report_that_was_not_read(
    client: TestClient,
    keys,
    committed: Committed,
    model,
    release,
    capsys: pytest.CaptureFixture[str],
) -> None:
    old = unread(committed, model)
    older = unread(committed, model)
    done = publish(committed, model, EVIDENCE, MAPPINGS)
    stage_failed = unread(committed, model)
    with committed() as session:
        session.add(Job(kind="extraction", state="failed", report_id=stage_failed))
        session.commit()
    evidence = client.get(f"/reports/{old}/evidence", headers=keys["reader"]).json()
    assert evidence["targeting"] is None and evidence["targets"] == []

    assert cli.main(["targeting", "queue", "--limit", "1"], session_factory=committed) == 0
    said = capsys.readouterr().out
    assert f"Queued a job for 1 reports: {old}" in said
    assert "Left for the next run by --limit: 2 reports." in said
    assert cli.main(["targeting", "queue"], session_factory=committed) == 0
    said = capsys.readouterr().out
    assert f"Queued a job for 1 reports: {older}" in said
    assert f"Busy, 1 reports with a job that is queued or running: {old}" in said
    assert f"or for a failed targeting give the report with --report: {stage_failed}" in said
    with committed() as session:
        queued = session.scalars(
            select(Job).where(Job.kind == JobKind.TARGETING, Job.state == "queued")
        ).all()
        assert {job.report_id for job in queued} == {old, older}
        assert {job.created_by_key_prefix for job in queued} == {"admin-cli"}
    model.targeting += [FOUND, FOUND]
    assert [run(committed), run(committed)] == [JobKind.TARGETING] * 2
    assert len(stored(committed)) == 6

    # A report that has a run is left alone, unless asked for.
    assert cli.main(["targeting", "queue", "--report", str(done)], session_factory=committed) == 0
    assert "Nothing queued." in capsys.readouterr().out
    again = ["targeting", "queue", "--report", str(done), "--again"]
    assert cli.main(again, session_factory=committed) == 0
    assert f"Queued a job for 1 reports: {done}" in capsys.readouterr().out
    # With --again, a second run would take the reports just done once more.
    assert (
        cli.main(["targeting", "queue", "--again", "--limit", "1"], session_factory=committed) == 0
    )
    said = capsys.readouterr().out
    assert "Do not run the command again with --again" in said
    assert "Run the command again when" not in said
    assert cli.main(["targeting", "queue", "--report", "999999"], session_factory=committed) == 1


def test_a_failed_run_over_published_evidence_holds_neither_the_report_nor_its_names(
    committed: Committed, model, release
) -> None:
    report_id = unread(committed, model)
    model.targeting += [PermanentFailure(FailureCode.MODEL_REJECTED), FOUND]
    assert targeting_queue(committed) == [report_id]
    assert run(committed) == JobKind.TARGETING
    failed = jobs(committed, report_id)[-1]
    assert (failed.state, state(committed, report_id)) == ("failed", "ready")
    with committed() as session:
        # No stage a later job would strand: by this the name job and the
        # queues of the other stages do not pass the report over for it.
        assert attribution_job.outside_chain(failed, session.get(Report, report_id))
    # Among all reports it is passed over: every run would queue it again,
    # before the others. Asked for by its ID, it is tried again.
    assert targeting_queue(committed) == []
    assert targeting_queue(committed, report_id) == [report_id]
    assert run(committed) == JobKind.TARGETING
    assert len(stored(committed)) == 3


# The rows


def test_a_target_is_of_the_lists_and_links_only_names_of_its_extraction(
    committed: Committed, model, release
) -> None:
    model.targeting.append(FOUND)
    publish(committed, model, EVIDENCE, MAPPINGS)
    other = publish(committed, model, EVIDENCE, MAPPINGS)
    with committed() as session:
        first = session.scalars(select(Target).order_by(Target.id)).first()
        foreign = session.scalars(
            select(EntityMention.id).where(EntityMention.report_id == other)
        ).first()
        values = {
            "extraction_id": first.extraction_id,
            "report_id": first.report_id,
            "targeting_run_id": first.targeting_run_id,
            "as_written": "x",
            "start_line": 1,
            "end_line": 1,
        }
        for kind, value in (("sector", "banking"), ("region", "middle-east"), ("country", "usa")):
            with pytest.raises(IntegrityError), session.begin_nested():
                session.add(Target(kind=kind, value=value, **values))
                session.flush()
        with pytest.raises(IntegrityError), session.begin_nested():
            session.add(
                TargetMention(
                    target_id=first.id, mention_id=foreign, extraction_id=first.extraction_id
                )
            )
            session.flush()
        # A report's targets go with it.
        session.delete(session.get(Report, first.report_id))
        session.commit()
        assert session.scalars(select(Target)).all() == []
        assert session.scalars(select(TargetMention)).all() == []
