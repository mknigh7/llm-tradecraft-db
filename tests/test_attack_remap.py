"""ATT&CK releases over the API, and the remap after an upgrade (design 8.5)."""

from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from helpers import make_technique, make_version
from sqlalchemy import func, select
from sqlalchemy.orm import Session, aliased, sessionmaker
from test_enrich import jobs, run

from llm_tradecraft_db.db.enums import JobKind
from llm_tradecraft_db.db.models import (
    AttackVersion,
    AuditLog,
    Behavior,
    BehaviorTechnique,
    Extraction,
    Job,
    MappingRun,
    Report,
    Technique,
)
from llm_tradecraft_db.jobs import queue

OLD, NEW = "16.1", "17.0"
# What the newer release says of each ID the older one has. T1005 is gone.
NEWER = {
    "T1001": {},
    "T1002": {"revoked": True, "by": "T1003"},
    "T1003": {},
    "T1004": {"deprecated": True},
    # Two that name each other.
    "T1006": {"revoked": True, "by": "T1007"},
    "T1007": {"revoked": True, "by": "T1006"},
    # Replaced by one that was itself deprecated.
    "T1008": {"revoked": True, "by": "T1009"},
    "T1009": {"deprecated": True},
    # Two merged into one.
    "T1010": {"revoked": True, "by": "T1012"},
    "T1011": {"revoked": True, "by": "T1012"},
    "T1012": {},
    "T1013": {"revoked": True, "by": "T1014"},
    "T1014": {},
    # Revoked, and nothing named in its place.
    "T1015": {"revoked": True},
}
OLDER = ["T1001", "T1002", "T1004", "T1005", "T1006", "T1008", "T1010", "T1011", "T1013", "T1015"]


def add_report(session: Session, mapped: dict[int, list[tuple[str, str]]]) -> Report:
    """A published report whose behaviors a model mapped against the older
    release: behavior ordinal to (ATT&CK ID, confidence)."""
    report = Report(
        filename="report",
        state="ready",
        confirmed_markdown="One line.",
        line_count=1,
        confirmed_at=datetime.now(UTC),
    )
    extraction = Extraction(
        document={},
        prompt_version="p1",
        schema_version="s1",
        model_alias="extraction",
        model_id="provider/model",
    )
    report.extractions.append(extraction)
    for ordinal in mapped:
        extraction.behaviors.append(
            Behavior(
                ordinal=ordinal,
                statement=f"Behavior {ordinal}.",
                classification="report_supported",
                confidence="high",
            )
        )
    session.add(report)
    session.flush()
    report.active_extraction_id = extraction.id
    model_run(session, report, OLD, mapped)
    return report


def model_run(
    session: Session, report: Report, version: str, mapped: dict[int, list[tuple[str, str]]]
) -> None:
    release = session.scalars(select(AttackVersion).where(AttackVersion.version == version)).one()
    techniques = {row.attack_id: row.id for row in release.techniques}
    behaviors = dict(
        session.execute(
            select(Behavior.ordinal, Behavior.id).where(
                Behavior.extraction_id == report.active_extraction_id
            )
        ).all()
    )
    made = MappingRun(
        extraction_id=report.active_extraction_id,
        report_id=report.id,
        attack_version_id=release.id,
        kind="model",
        prompt_version="m1",
        model_alias="mapping",
        model_id="provider/model",
    )
    session.add(made)
    session.flush()
    for ordinal, pairs in mapped.items():
        for attack_id, confidence in pairs:
            session.add(
                BehaviorTechnique(
                    behavior_id=behaviors[ordinal],
                    extraction_id=report.active_extraction_id,
                    mapping_run_id=made.id,
                    attack_version_id=release.id,
                    technique_id=techniques[attack_id],
                    classification="supported",
                    confidence=confidence,
                    rationale=f"{attack_id} for {ordinal}",
                )
            )
    session.flush()


@pytest.fixture
def releases(committed: sessionmaker[Session]):
    """An older release and a newer, current one."""
    with committed() as session:
        older, newer = make_version(session, OLD), make_version(session, NEW)
        newer.is_current = True
        for attack_id in OLDER:
            make_technique(session, older, attack_id)
        rows = {
            attack_id: make_technique(
                session,
                newer,
                attack_id,
                revoked=fields.get("revoked", False),
                deprecated=fields.get("deprecated", False),
            )
            for attack_id, fields in NEWER.items()
        }
        for attack_id, fields in NEWER.items():
            if "by" in fields:
                rows[attack_id].revoked_by_id = rows[fields["by"]].id
        session.commit()
    yield
    with committed() as session:
        session.query(Report).delete()
        session.query(AttackVersion).delete()
        session.commit()


@pytest.fixture
def report_id(committed: sessionmaker[Session], releases) -> int:
    with committed() as session:
        report = add_report(
            session,
            {
                1: [
                    (attack_id, "high")
                    for attack_id in OLDER
                    if attack_id not in ("T1010", "T1011", "T1013")
                ],
                2: [("T1010", "low"), ("T1011", "high"), ("T1001", "medium")],
                3: [("T1013", "high")],
            },
        )
        # The third behavior was already mapped to the replacement.
        model_run(session, report, NEW, {})
        newer = session.scalars(select(AttackVersion).where(AttackVersion.is_current)).one()
        run_id = session.scalar(select(MappingRun.id).order_by(MappingRun.id.desc()).limit(1))
        session.add(
            BehaviorTechnique(
                behavior_id=session.scalar(select(Behavior.id).where(Behavior.ordinal == 3)),
                extraction_id=report.active_extraction_id,
                mapping_run_id=run_id,
                attack_version_id=newer.id,
                technique_id=session.scalar(
                    select(Technique.id).where(
                        Technique.attack_id == "T1014", Technique.attack_version_id == newer.id
                    )
                ),
                classification="inferred",
                confidence="low",
            )
        )
        session.commit()
        return report.id


def active(committed: sessionmaker[Session]) -> list[tuple]:
    """Each active mapping: behavior, ATT&CK ID, release, why it is
    flagged if it is, and the ID it was remapped from."""
    before, before_technique = aliased(BehaviorTechnique), aliased(Technique)
    with committed() as session:
        return [
            tuple(row)
            for row in session.execute(
                select(
                    Behavior.ordinal,
                    Technique.attack_id,
                    AttackVersion.version,
                    BehaviorTechnique.review_reason,
                    before_technique.attack_id,
                )
                .join(Behavior, Behavior.id == BehaviorTechnique.behavior_id)
                .join(Technique, Technique.id == BehaviorTechnique.technique_id)
                .join(AttackVersion, AttackVersion.id == BehaviorTechnique.attack_version_id)
                .outerjoin(before, before.id == BehaviorTechnique.remapped_from_id)
                .outerjoin(before_technique, before_technique.id == before.technique_id)
                .where(BehaviorTechnique.is_active)
                .order_by(Behavior.ordinal, Technique.attack_id)
            )
        ]


def remap(client: TestClient, keys) -> dict:
    response = client.post("/attack/remaps", headers=keys["operator"])
    assert response.status_code == 202, response.text
    return response.json()


def test_a_remap_moves_mappings_to_the_current_release(
    client: TestClient, keys, committed: sessionmaker[Session], report_id: int
) -> None:
    answer = remap(client, keys)
    (queued,) = answer["queued"]
    assert (answer["attack_version"], answer["busy"], queued["report_id"]) == (NEW, [], report_id)
    job = client.get(f"/jobs/{queued['job_id']}", headers=keys["operator"]).json()
    assert (job["kind"], job["attack_version"], job["report_id"]) == (
        "attack_remap",
        NEW,
        report_id,
    )

    assert run(committed) == JobKind.ATTACK_REMAP
    assert active(committed) == [
        (1, "T1001", NEW, None, "T1001"),
        (1, "T1003", NEW, None, "T1002"),
        (1, "T1004", NEW, "deprecated", "T1004"),
        # Gone from the release: left where it was, for an operator.
        (1, "T1005", OLD, "left_behind", None),
        (1, "T1006", NEW, "revoked", "T1006"),
        (1, "T1008", NEW, "revoked", "T1008"),
        (1, "T1015", NEW, "revoked", "T1015"),
        (2, "T1001", NEW, None, "T1001"),
        # Two became one: the surer mapping is the one recorded.
        (2, "T1012", NEW, "merged", "T1011"),
        (3, "T1014", NEW, None, None),
    ]
    with committed() as session:
        # A reason is recorded on exactly the mappings that are flagged.
        assert (
            session.scalar(
                select(func.count())
                .select_from(BehaviorTechnique)
                .where(
                    BehaviorTechnique.needs_review != BehaviorTechnique.review_reason.is_not(None)
                )
            )
            == 0
        )
    (done,) = jobs(committed, report_id)
    assert (done.state, done.run_metadata) == (
        "succeeded",
        {
            "attack_version": NEW,
            "carried": 6,
            "moved": 2,
            "merged": 2,
            "flagged": 5,
            "left_behind": 1,
        },
    )
    with committed() as session:
        report = session.get(Report, report_id)
        assert report.state == "ready"
        kept = session.execute(
            select(BehaviorTechnique.classification, BehaviorTechnique.rationale)
            .join(Technique, Technique.id == BehaviorTechnique.technique_id)
            .where(BehaviorTechnique.is_active, Technique.attack_id == "T1012")
        ).one()
        assert tuple(kept) == ("supported", "T1011 for 2")
        last = session.scalars(select(MappingRun).order_by(MappingRun.id.desc()).limit(1)).one()
        assert (last.kind, last.job_id, last.model_id) == ("upgrade_remap", done.id, None)
        assert session.scalars(
            select(AuditLog.action).where(AuditLog.action.like("attack.%"))
        ).all() == ["attack.remap.queue"]

    # Asked again, nothing is queued, although one mapping stayed behind.
    assert remap(client, keys)["queued"] == []
    # A model mapping made against the older release since then is new work.
    with committed() as session:
        model_run(session, session.get(Report, report_id), OLD, {3: [("T1001", "high")]})
        session.commit()
    assert len(remap(client, keys)["queued"]) == 1
    assert run(committed) == JobKind.ATTACK_REMAP
    assert (3, "T1001", NEW, None, "T1001") in active(committed)


# A stage of the chain, and the job that asks a model about a ready report's names.
@pytest.mark.parametrize("kind", [JobKind.INDEXING, JobKind.NAME_DECISION])
def test_a_busy_report_is_left_out_and_others_are_queued(
    client: TestClient, keys, committed: sessionmaker[Session], report_id: int, kind: JobKind
) -> None:
    with committed() as session:
        other = add_report(session, {1: [("T1001", "high")]}).id
        unpublished = add_report(session, {1: [("T1001", "high")]})
        unpublished.state = "enriching"
        queue.enqueue(session, kind=kind, payload={}, report_id=report_id)
        session.commit()
    answer = remap(client, keys)
    assert [item["report_id"] for item in answer["queued"]] == [other]
    assert answer["busy"] == [report_id]
    # The other report's job is queued; a second request does not add one.
    assert remap(client, keys) == {"attack_version": NEW, "queued": [], "busy": [report_id, other]}


def test_a_remap_queued_for_another_release_changes_nothing(
    client: TestClient, keys, committed: sessionmaker[Session], report_id: int
) -> None:
    before = active(committed)
    remap(client, keys)
    made = client.post(f"/attack/versions/{OLD}/current", headers=keys["operator"])
    assert made.status_code == 200, made.text
    assert run(committed) == JobKind.ATTACK_REMAP
    (done,) = jobs(committed, report_id)
    assert (done.state, done.run_metadata) == (
        "succeeded",
        {"attack_version": NEW, "skipped": True},
    )
    assert active(committed) == before
    # Nothing is older than the oldest release, so nothing is owed.
    assert remap(client, keys) == {"attack_version": OLD, "queued": [], "busy": []}


def test_releases_are_listed_and_one_is_made_current(
    client: TestClient, keys, committed: sessionmaker[Session], report_id: int
) -> None:
    listed = client.get("/attack/versions", headers=keys["reader"])
    assert listed.status_code == 200, listed.text
    newer, older = listed.json()
    assert {key: newer[key] for key in ("version", "is_current", "techniques", "reports")} == {
        "version": NEW,
        "is_current": True,
        "techniques": len(NEWER),
        "reports": 1,
    }
    assert (older["version"], older["is_current"], older["techniques"], older["reports"]) == (
        OLD,
        False,
        len(OLDER),
        1,
    )
    assert set(newer) == {
        "version",
        "released_on",
        "imported_at",
        "import_job_id",
        "is_current",
        "techniques",
        "reports",
    }

    path = f"/attack/versions/{OLD}/current"
    assert client.post(path, headers=keys["submitter"]).status_code == 403
    assert client.post("/attack/versions/15.0/current", headers=keys["operator"]).status_code == 404
    assert (
        client.post("/attack/versions/latest/current", headers=keys["operator"]).status_code == 422
    )
    made = client.post(path, headers=keys["operator"])
    assert (made.status_code, made.json()["version"], made.json()["is_current"]) == (200, OLD, True)
    # Again changes nothing and is not recorded twice.
    assert client.post(path, headers=keys["operator"]).status_code == 200
    assert [
        item["is_current"] for item in client.get("/attack/versions", headers=keys["reader"]).json()
    ] == [
        False,
        True,
    ]
    with committed() as session:
        (row,) = session.scalars(select(AuditLog).where(AuditLog.action == "attack.set_current"))
        assert row.detail == {"version": OLD, "was": NEW}


def test_a_remap_needs_a_current_release_and_an_operator(
    client: TestClient, keys, committed: sessionmaker[Session], releases
) -> None:
    assert client.post("/attack/remaps", headers=keys["submitter"]).status_code == 403
    with committed() as session:
        session.scalars(
            select(AttackVersion).where(AttackVersion.is_current)
        ).one().is_current = False
        session.commit()
    refused = client.post("/attack/remaps", headers=keys["operator"])
    assert (refused.status_code, refused.json()["error"]["code"]) == (409, "conflict")
    with committed() as session:
        assert session.scalars(select(Job)).all() == []
