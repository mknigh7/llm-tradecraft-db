"""Reading targets (design 6.11, 7.3): who reports say was attacked as a
search filter, as a count, and as what an actor, a tool and a behavior
are given by derivation."""

# ruff: noqa: F811  (fixtures imported from other test modules are named as arguments)

from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker
from test_search import (  # noqa: F401  (corpus, embedder, keys: fixtures)
    corpus,
    embedder,
    extraction_of,
    find,
    ids,
    keys,
)

from llm_tradecraft_db import targets
from llm_tradecraft_db.db.models import (
    AttributionRun,
    Behavior,
    BehaviorMention,
    Entity,
    EntityAlias,
    EntityMention,
    ReportEntity,
    Target,
    TargetingRun,
    TargetMention,
)

Committed = sessionmaker[Session]


def read(session: Session, report_id: int, *found: tuple[str, str, list[EntityMention]]) -> None:
    """A targeting run over the report, with these targets and the names
    each is given to."""
    extraction = extraction_of(session, report_id)
    run = TargetingRun(
        extraction_id=extraction.id,
        report_id=report_id,
        prompt_version="targeting-test",
        model_alias="extraction",
        model_id="m",
    )
    session.add(run)
    session.flush()
    for line, (kind, value, names) in enumerate(found, start=1):
        target = Target(
            extraction_id=extraction.id,
            report_id=report_id,
            targeting_run_id=run.id,
            kind=kind,
            value=value,
            as_written=value,
            start_line=line,
            end_line=line,
        )
        session.add(target)
        session.flush()
        session.add_all(
            TargetMention(target_id=target.id, mention_id=name.id, extraction_id=extraction.id)
            for name in names
        )


def named(session: Session, report_id: int, text: str, entity: Entity | None) -> EntityMention:
    """A name in the report's evidence, resolved to the entity if one is given."""
    kind = entity.kind if entity else "actor"
    mention = EntityMention(
        surface_text=text, entity_kind=kind, start_line=1, end_line=1, report_id=report_id
    )
    if entity is not None:
        mention.status, mention.entity_id = "resolved", entity.id
        mention.resolved_kind, mention.resolved_at = entity.kind, datetime.now(UTC)
    extraction = extraction_of(session, report_id)
    extraction.mentions.append(mention)
    session.flush()
    if entity is not None:
        session.add(ReportEntity(report_id=report_id, entity_id=entity.id, mention_id=mention.id))
    return mention


def attributed(session: Session, report_id: int, *links: tuple[int, EntityMention]) -> None:
    """An attribution run: each behavior, by its number, with a name it belongs to."""
    extraction = extraction_of(session, report_id)
    run = AttributionRun(
        extraction_id=extraction.id,
        report_id=report_id,
        prompt_version="attribution-test",
        model_alias="extraction",
        model_id="m",
    )
    session.add(run)
    session.flush()
    for ordinal, mention in links:
        behavior = (
            session.query(Behavior).filter_by(extraction_id=extraction.id, ordinal=ordinal).one()
        )
        session.add(
            BehaviorMention(
                behavior_id=behavior.id,
                mention_id=mention.id,
                extraction_id=extraction.id,
                attribution_run_id=run.id,
            )
        )


@pytest.fixture
def library(corpus, committed: Committed) -> dict[str, int]:
    """Four reports.

    `banks`: APT41 (written Winnti) attacked banks in Germany with PlugX,
    Lazarus attacked South Korea, and somebody an energy company.
    `ministries`: names APT41's victims and describes no behavior of it.
    `unread`: no model has read it for targets.
    `poor`: below the quality threshold.
    """
    banks = corpus("Banks", behaviors=[("PlugX was loaded.", 1), ("A file was deleted.", 2)])
    ministries = corpus("Ministries", behaviors=[("A service was installed.", 3)])
    unread = corpus("Unread")
    poor = corpus("Poor", quality=0.01)
    with committed() as session:

        def entity(kind: str, name: str) -> Entity:
            row = Entity(kind=kind, name=name)
            row.aliases.append(EntityAlias(alias=name, source="operator"))
            session.add(row)
            session.flush()
            return row

        apt41, lazarus, plugx = (
            entity("actor", "APT41"),
            entity("actor", "Lazarus"),
            entity("malware", "PlugX"),
        )
        winnti = named(session, banks, "Winnti", apt41)
        hidden_cobra = named(session, banks, "Hidden Cobra", lazarus)
        loader = named(session, banks, "PlugX", plugx)
        attributed(session, banks, (1, winnti), (1, loader))
        read(
            session,
            banks,
            ("sector", "financial-services", [winnti]),
            ("country", "DE", [winnti]),
            # Said twice of the same actor: one value when counted.
            ("country", "DE", [winnti]),
            ("country", "KR", [hidden_cobra]),
            ("sector", "energy", []),
        )
        group = named(session, ministries, "APT41", apt41)
        attributed(session, ministries)
        read(
            session,
            ministries,
            ("sector", "government-national", [group]),
            ("region", "western-europe", []),
        )
        read(session, poor, ("sector", "financial-services", []))
        session.commit()
        return {
            "banks": banks,
            "ministries": ministries,
            "unread": unread,
            "poor": poor,
            "apt41": apt41.id,
            "lazarus": lazarus.id,
            "plugx": plugx.id,
        }


# The filters


def test_a_sector_and_a_location_pick_the_reports_that_state_them(
    client: TestClient, keys, library
) -> None:
    banks, ministries = library["banks"], library["ministries"]

    def found(**filters) -> list[int]:
        return sorted(ids(find(client, keys, **filters)))

    assert found(sectors=["financial-services"]) == [banks]
    # By name and in any case; `government` holds the narrower values.
    assert found(sectors=["Financial Services"]) == [banks]
    assert found(sectors=["government"]) == [ministries]
    assert found(sectors=["government-national"]) == [ministries]
    assert found(sectors=["government-local"]) == []
    assert found(locations=["DE"]) == [banks]
    assert found(locations=["germany"]) == [banks]
    # A region holds its countries and the regions inside it.
    assert found(locations=["western-europe"]) == [banks, ministries]
    assert found(locations=["Europe"]) == [banks, ministries]
    assert found(locations=["asia"]) == [banks]
    # A country does not find a report that names only its region.
    assert found(locations=["FR"]) == []
    # Every value must hold.
    assert found(locations=["DE", "KR"], sectors=["energy"]) == [banks]
    assert found(locations=["DE"], sectors=["government"]) == []

    (hit,) = find(client, keys, sectors=["energy"])["results"]
    assert hit["sectors"] == ["energy", "financial-services"]
    assert hit["locations"] == ["DE", "KR"]

    empty = find(client, keys, locations=["FR"], sectors=["energy"])
    assert [(item["filter"], item["value"]) for item in empty["unmatched"]] == [("locations", "FR")]


@pytest.mark.parametrize(
    "filters",
    [{"sectors": ["banking"]}, {"locations": ["Middle East"]}, {"locations": ["XX"]}],
)
def test_a_value_that_is_on_no_list_is_refused(client: TestClient, keys, filters) -> None:
    for path in ("/search", "/search/techniques", "/search/targets"):
        response = client.post(path, headers=keys["reader"], json={"filters": filters})
        assert response.status_code == 422, (path, response.text)


def test_the_stated_targets_are_listed_as_filter_values(client: TestClient, keys, library) -> None:
    values = client.get("/search/values", headers=keys["reader"]).json()
    assert [(row["value"], row["name"], row["reports"]) for row in values["sectors"]] == [
        ("energy", "Energy", 1),
        ("financial-services", "Financial services", 2),
        ("government-national", "National government", 1),
    ]
    assert [(row["kind"], row["value"], row["reports"]) for row in values["locations"]] == [
        ("country", "DE", 1),
        ("country", "KR", 1),
        ("region", "western-europe", 1),
    ]


def test_the_lists_are_served(client: TestClient, keys) -> None:
    assert client.get("/targets/vocabulary").status_code == 401
    lists = client.get("/targets/vocabulary", headers=keys["reader"]).json()
    assert [len(lists[name]) for name in ("sectors", "regions", "countries")] == [
        len(targets.SECTORS),
        len(targets.REGIONS),
        len(targets.COUNTRIES),
    ]
    assert {"value": "DE", "name": "Germany", "region": "western-europe"} in lists["countries"]
    assert {"value": "western-europe", "name": "Western Europe", "part_of": "europe"} in lists[
        "regions"
    ]


# Counting


def count(client: TestClient, keys, rollup: bool = False, limit: int = 20, **filters) -> dict:
    body = {"filters": filters, "rollup": rollup, "limit": limit}
    response = client.post("/search/targets", headers=keys["reader"], json=body)
    assert response.status_code == 200, response.text
    return response.json()


def counts(counted: dict, kind: str) -> list[tuple[str, int]]:
    return [(row["value"], row["reports"]) for row in counted[kind]]


def test_targets_are_counted_over_the_reports_the_filters_pick(
    client: TestClient, keys, library
) -> None:
    counted = count(client, keys)
    assert (counted["reports"], counted["unread"], counted["below_quality"]) == (3, 1, 1)
    assert counts(counted, "sectors") == [
        ("energy", 1),
        ("financial-services", 1),
        ("government-national", 1),
    ]
    assert counts(counted, "countries") == [("DE", 1), ("KR", 1)]
    assert counts(counted, "regions") == [("western-europe", 1)]
    assert (counted["sectors_total"], counted["countries_total"], counted["regions_total"]) == (
        3,
        2,
        1,
    )
    assert counted["sectors"][0] == {
        "kind": "sector",
        "value": "energy",
        "name": "Energy",
        "reports": 1,
        "activities": 1,
    }

    # Every report, whatever its quality.
    assert counts(count(client, keys, min_quality=0), "sectors")[0] == ("financial-services", 2)
    # A country is also its region, and a region the regions it is part of.
    assert counts(count(client, keys, rollup=True), "regions") == [
        ("europe", 2),
        ("western-europe", 2),
        ("asia", 1),
        ("eastern-asia", 1),
    ]
    cut = count(client, keys, limit=1)
    assert (counts(cut, "sectors"), cut["sectors_total"]) == ([("energy", 1)], 3)
    # Another filter picks reports as a search does, and all their targets count.
    of_tool = count(client, keys, tools=["plugx"])
    assert (of_tool["reports"], counts(of_tool, "countries")) == (1, [("DE", 1), ("KR", 1)])
    assert count(client, keys, locations=["KR"])["reports"] == 1

    nothing = count(client, keys, sectors=["mining"])
    assert (nothing["reports"], nothing["sectors"]) == (0, [])
    assert [(item["filter"], item["value"]) for item in nothing["unmatched"]] == [
        ("sectors", "mining")
    ]
    assert client.post("/search/targets", json={}).status_code == 401


def test_an_actor_counts_its_own_targets(
    client: TestClient, keys, library, committed: Committed
) -> None:
    # A search finds the actor by its behaviors: one report has one.
    assert ids(find(client, keys, actors=["APT41"])) == [library["banks"]]
    # The count finds it by the targets given to it, in both reports, and
    # leaves the other actor's and nobody's targets out.
    counted = count(client, keys, actors=["apt41"])
    assert counted["reports"] == 2
    assert counts(counted, "sectors") == [("financial-services", 1), ("government-national", 1)]
    assert counts(counted, "countries") == [("DE", 1)]
    assert counted["regions"] == []
    assert counts(count(client, keys, actors=["Lazarus"]), "countries") == [("KR", 1)]
    # A report must state a target of each; the targets of either count.
    both = count(client, keys, actors=["APT41", "Lazarus"])
    assert (both["reports"], counts(both, "countries")) == (1, [("DE", 1), ("KR", 1)])
    assert count(client, keys, actors=["APT41"], sectors=["energy"])["reports"] == 1
    # An actor is named as matching nothing only when no report states a target of it.
    none = count(client, keys, actors=["Lazarus"], sectors=["government-national"])
    assert (none["reports"], none["unmatched"]) == (0, [])
    none = count(client, keys, actors=["Nobody"], locations=["KR"])
    assert none["reports"] == 0
    assert [(item["filter"], item["value"]) for item in none["unmatched"]] == [("actors", "Nobody")]
    # `known` tells an actor the database has from a name it does not.
    with committed() as session:
        sandworm = Entity(kind="actor", name="Sandworm")
        sandworm.aliases.append(EntityAlias(alias="Sandworm", source="operator"))
        session.add(sandworm)
        session.commit()
    none = count(client, keys, actors=["Nobody", "sandworm"])
    assert [(item["value"], item["known"], item["mentioned"]) for item in none["unmatched"]] == [
        ("Nobody", False, False),
        ("sandworm", True, False),
    ]


def test_a_filter_on_a_target_counts_the_techniques_of_its_reports(
    client: TestClient, keys, library
) -> None:
    body = {"filters": {"sectors": ["government"]}}
    counted = client.post("/search/techniques", headers=keys["reader"], json=body).json()
    assert counted["reports"] == 1


# Derived


def test_a_behavior_has_the_targets_of_its_actor(client: TestClient, keys, library) -> None:
    evidence = client.get(f"/reports/{library['banks']}/evidence", headers=keys["reader"]).json()
    loaded, deleted = evidence["behaviors"]
    assert loaded["targets"] == [
        {"kind": "country", "value": "DE", "name": "Germany"},
        {"kind": "sector", "value": "financial-services", "name": "Financial services"},
    ]
    # No actor: the report's targets are not this behavior's.
    assert deleted["targets"] == []
    # Named and given no behavior: the report's one behavior has no target.
    evidence = client.get(
        f"/reports/{library['ministries']}/evidence", headers=keys["reader"]
    ).json()
    assert [behavior["targets"] for behavior in evidence["behaviors"]] == [[]]


def test_a_behavior_has_the_targets_of_another_name_of_its_actor(
    client: TestClient, keys, library, committed: Committed
) -> None:
    with committed() as session:
        apt41 = session.get(Entity, library["apt41"])
        again = named(session, library["banks"], "Barium", apt41)
        extraction = extraction_of(session, library["banks"])
        run = session.query(TargetingRun).filter_by(extraction_id=extraction.id).one()
        target = Target(
            extraction_id=extraction.id,
            report_id=library["banks"],
            targeting_run_id=run.id,
            kind="sector",
            value="telecommunications",
            as_written="telcos",
            start_line=9,
            end_line=9,
        )
        session.add(target)
        session.flush()
        session.add(
            TargetMention(target_id=target.id, mention_id=again.id, extraction_id=extraction.id)
        )
        session.commit()
    evidence = client.get(f"/reports/{library['banks']}/evidence", headers=keys["reader"]).json()
    assert [row["value"] for row in evidence["behaviors"][0]["targets"]] == [
        "DE",
        "financial-services",
        "telecommunications",
    ]


def test_an_entity_has_the_targets_reports_give_it(client: TestClient, keys, library) -> None:
    def of(kind: str, name: str) -> list[tuple[str, int, list[int]]]:
        response = client.get(f"/entities/{kind}/{library[name]}", headers=keys["reader"])
        assert response.status_code == 200, response.text
        return [
            (row["value"], row["reports"], row["report_ids"]) for row in response.json()["targets"]
        ]

    banks, ministries = library["banks"], library["ministries"]
    assert of("actor", "apt41") == [
        ("DE", 1, [banks]),
        ("financial-services", 1, [banks]),
        ("government-national", 1, [ministries]),
    ]
    assert of("actor", "lazarus") == [("KR", 1, [banks])]
    # The malware's are those of the actor of the behavior done with it.
    assert of("malware", "plugx") == [("DE", 1, [banks]), ("financial-services", 1, [banks])]
