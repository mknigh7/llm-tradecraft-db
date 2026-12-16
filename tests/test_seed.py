"""The seed of the frontend's test database, the server that keeps it
ready, and the stand-in embedding server (`llm_tradecraft_db.testing`).

The seed empties the database it is given, so these tests have a scratch
database of their own. Its name starts `llm_tradecraft_test_`, which the
command line refuses; the tests pass the seed a rule that allows it.
"""

import hashlib
import json
import os
import stat
import struct
import subprocess
import sys
import threading
import urllib.error
import urllib.request
import zlib
from collections.abc import Iterator
from pathlib import Path
from types import SimpleNamespace

import pytest
from alembic import command
from conftest import alembic_config, bearer, scratch_database
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, func, select, text
from sqlalchemy.orm import Session

from llm_tradecraft_db.api.app import create_app
from llm_tradecraft_db.attack import remap
from llm_tradecraft_db.attack.loader import lock_reference_data
from llm_tradecraft_db.config import Settings
from llm_tradecraft_db.db.base import Base
from llm_tradecraft_db.db.enums import (
    AliasSource,
    ApiKeyRole,
    EntityKind,
    FeedItemState,
    FigureRelevance,
    JobKind,
    JobState,
    MentionStatus,
    ReportState,
    ReviewReason,
)
from llm_tradecraft_db.db.models import (
    AttackVersion,
    BehaviorTechnique,
    Embedding,
    Entity,
    EntityAlias,
    EntityMention,
    FeedItem,
    Figure,
    Job,
    Report,
    Technique,
)
from llm_tradecraft_db.jobs.failures import FailureCode, RetryLater
from llm_tradecraft_db.llm import client as model_client
from llm_tradecraft_db.names import policy as names_policy
from llm_tradecraft_db.names import settle
from llm_tradecraft_db.storage.blobs import PostgresBlobStore
from llm_tradecraft_db.testing import database, embedding_standin, seed, seeder, texts, vectors

# What differs between two runs, and is left out of the comparison: the
# keys, the audit rows that name them, and the one time the storage
# interface sets itself.
VARYING_COLUMNS = {"api_key": ("prefix", "key_hash"), "blob": ("created_at",)}
VARYING_ROWS = {"audit_log": "target_type <> 'api_key'"}


def scratch_allowed(name: str | None) -> bool:
    return bool(name) and name.startswith("llm_tradecraft_test_")


def digests(engine: Engine) -> dict[str, str]:
    """A digest of every table's rows."""
    found = {}
    with engine.connect() as connection:
        for table in Base.metadata.sorted_tables:
            row = "to_jsonb(t)" + "".join(
                f" - '{column}'" for column in VARYING_COLUMNS.get(table.name, ())
            )
            where = VARYING_ROWS.get(table.name, "true")
            rows = connection.scalars(
                text(f'SELECT ({row})::text FROM "{table.name}" t WHERE {where} ORDER BY 1')
            ).all()
            found[table.name] = (
                f"{len(rows)}:{hashlib.sha256(chr(10).join(rows).encode()).hexdigest()}"
            )
    return found


@pytest.fixture(scope="module")
def seeded(tmp_path_factory: pytest.TempPathFactory) -> Iterator[SimpleNamespace]:
    """A scratch database seeded twice, with what each run left."""
    out = tmp_path_factory.mktemp("seed") / "stack"
    with scratch_database() as url:
        command.upgrade(alembic_config(url), "head")
        engine = create_engine(url)
        try:
            runs = []
            for _ in range(2):
                manifest = seed.seed(url, out, allowed=scratch_allowed)
                keys = json.loads((out / "keys.json").read_text())
                runs.append(SimpleNamespace(manifest=manifest, keys=keys, digests=digests(engine)))
            yield SimpleNamespace(
                url=url,
                engine=engine,
                out=out,
                first=runs[0],
                manifest=manifest,
                keys=keys,
                digests=runs[1].digests,
            )
        finally:
            engine.dispose()


@pytest.fixture
def api(seeded: SimpleNamespace) -> Iterator[TestClient]:
    with TestClient(create_app(Settings(), engine=seeded.engine)) as client:
        yield client


@pytest.fixture
def session(seeded: SimpleNamespace) -> Iterator[Session]:
    with Session(seeded.engine) as session:
        yield session


@pytest.fixture
def embedder(monkeypatch: pytest.MonkeyPatch):
    """The embedding call answered as the stand-in server answers it."""

    def embed(**call) -> model_client.Embeddings:
        if embed.down:
            raise RetryLater(FailureCode.NETWORK)
        return model_client.Embeddings(
            [vectors.vector(words) for words in call["texts"]], call["alias"], vectors.MODEL_ID, 3
        )

    embed.down = False
    monkeypatch.setattr(model_client, "embed", embed)
    return embed


def decode_png(data: bytes) -> tuple[int, int]:
    """Read a PNG as a decoder would, as far as the standard library goes:
    the chunks and their checksums, the header, and the inflated pixel
    rows. Returns the width and height."""
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    position, chunks = 8, []
    while position < len(data):
        (length,) = struct.unpack(">I", data[position : position + 4])
        kind = data[position + 4 : position + 8]
        body = data[position + 8 : position + 8 + length]
        (checksum,) = struct.unpack(">I", data[position + 8 + length : position + 12 + length])
        assert zlib.crc32(kind + body) & 0xFFFFFFFF == checksum
        chunks.append((kind, body))
        position += 12 + length
    assert chunks[0][0] == b"IHDR" and chunks[-1] == (b"IEND", b"")
    width, height, depth, colour, compression, filtering, interlace = struct.unpack(
        ">IIBBBBB", chunks[0][1]
    )
    assert (depth, colour, compression, filtering, interlace) == (8, 2, 0, 0, 0)
    pixels = zlib.decompress(b"".join(body for kind, body in chunks if kind == b"IDAT"))
    row = 1 + width * 3
    assert len(pixels) == height * row
    # Every row says how it is filtered; the seed writes them unfiltered.
    assert set(pixels[::row]) == {0}
    # A picture, not one flat colour: the row across the middle has several.
    middle = (height // 2) * row
    assert len({pixels[at : at + 3] for at in range(middle + 1, middle + row, 3)}) > 1
    return width, height


def test_the_seed_refuses_a_database_that_is_not_a_test_database(
    seeded: SimpleNamespace, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys
) -> None:
    before = digests(seeded.engine)
    with pytest.raises(database.WrongDatabase, match="ends in '_e2e'"):
        seed.seed(seeded.url, tmp_path / "out")
    with pytest.raises(database.WrongDatabase):
        seed.empty(seeded.engine)
    # The command line has no way to allow another name.
    monkeypatch.setattr(seed, "get_settings", lambda: Settings(database_url=seeded.url))
    assert seed.main(["--out", str(tmp_path / "out")]) == 2
    assert "refused" in capsys.readouterr().out
    assert not (tmp_path / "out").exists()
    assert digests(seeded.engine) == before


def test_a_right_name_in_the_address_is_not_enough(seeded: SimpleNamespace) -> None:
    """The connection is asked too: an address can say one thing and the
    server another."""
    with seeded.engine.connect() as connection:
        with pytest.raises(database.WrongDatabase, match="the connection is to"):
            database.require_allowed(
                seeded.engine.url.set(database="llm_tradecraft_e2e"), connection
            )
        assert database.require_allowed(seeded.url, connection, scratch_allowed)
    assert database.is_e2e("llm_tradecraft_e2e")
    assert not any(map(database.is_e2e, ("llm_tradecraft", "llm_tradecraft_e2e_old", "", None)))
    assert database.e2e_url().database == "llm_tradecraft_e2e"
    container = database.e2e_url(container=True)
    assert (container.host, container.port, container.database) == (
        "db",
        5432,
        "llm_tradecraft_e2e",
    )
    # A role of the stack's own: not the owner, and not the role of the
    # development services, whose password the stack would otherwise set.
    assert container.username == "llm_tradecraft_e2e_app"
    assert container.username not in (database.e2e_url().username, "llm_tradecraft_app")


def test_two_runs_leave_the_same_rows(seeded: SimpleNamespace) -> None:
    assert seeded.first.digests == seeded.digests
    # Every table the seed is meant to fill has rows.
    empty = {name for name, digest in seeded.digests.items() if digest.startswith("0:")}
    # The seed has no rejected name until a page shows them, and no
    # report read for its targets, for the same reason.
    assert empty == {
        "request_receipt",
        "behavior_tag",
        "figure_tag",
        "rejected_name",
        "targeting_run",
        "target",
        "target_mention",
    }
    # The keys are new each time, and nothing else in the manifest is.
    assert set(seeded.first.keys.values()).isdisjoint(seeded.keys.values())

    def without_prefixes(manifest: dict) -> dict:
        keys = {role: {**key, "prefix": None} for role, key in manifest["keys"].items()}
        return {**manifest, "keys": keys}

    assert without_prefixes(seeded.first.manifest) == without_prefixes(seeded.manifest)


def test_the_keys_are_in_a_private_file_and_nowhere_else(seeded: SimpleNamespace) -> None:
    assert stat.S_IMODE((seeded.out / "keys.json").stat().st_mode) == 0o600
    assert set(seeded.keys) == {role.value for role in ApiKeyRole}
    manifest = (seeded.out / "manifest.json").read_text()
    assert json.loads(manifest) == seeded.manifest
    for role, key in seeded.keys.items():
        assert key not in manifest
        listed = seeded.manifest["keys"][role]
        assert key.startswith(listed["prefix"]) and listed["name"] == f"e2e-{role}"


def test_figures_are_pngs_of_the_stored_size(seeded: SimpleNamespace, session: Session) -> None:
    figures = session.scalars(select(Figure).order_by(Figure.id)).all()
    blobs = PostgresBlobStore(session)
    sizes = set()
    for figure in figures:
        assert figure.image_hash and figure.anchor_line and figure.caption
        assert decode_png(blobs.get(figure.image_hash)) == (figure.width, figure.height)
        sizes.add((figure.width, figure.height))
    assert {(640, 360), (800, 600), (300, 900)} <= sizes
    # No two figures are the same picture.
    assert len({figure.image_hash for figure in figures}) == len(figures)
    assert {figure.relevance for figure in figures} == set(FigureRelevance)
    described = [figure for figure in figures if figure.description and figure.ocr_text]
    assert len(described) >= 3
    # Each stands on the line of the text that refers to it.
    rich = session.get(Report, seeded.manifest["reports"]["rich"]["id"])
    lines = rich.confirmed_markdown.split("\n")
    for figure in (figure for figure in figures if figure.report_id == rich.id):
        assert lines[figure.anchor_line - 1].startswith(f"![{figure.caption}](")


def test_a_resolved_name_has_the_kind_of_its_entity(session: Session) -> None:
    rows = session.execute(
        select(EntityMention.entity_kind, EntityMention.resolved_kind, Entity.kind).outerjoin(
            Entity, Entity.id == EntityMention.entity_id
        )
    ).all()
    resolved = [row for row in rows if row[2] is not None]
    assert resolved and len(resolved) < len(rows)
    # The seed gives every name to an entity of the name's own kind.
    assert all(taken_as == kind == entity_kind for taken_as, kind, entity_kind in resolved)
    assert all(kind is None for _, kind, entity_kind in rows if entity_kind is None)
    # No name of published evidence waits that the order of precedence
    # would decide, unless an operator put it back: the seed is what the
    # service leaves.
    lock_reference_data(session)
    waiting = session.scalars(
        select(EntityMention)
        .join(Report, Report.active_extraction_id == EntityMention.extraction_id)
        .where(EntityMention.status == "unresolved", EntityMention.reopened_at.is_(None))
    ).all()
    resolved_now, rejected_now = settle.by_rule(session, [mention.id for mention in waiting])
    assert waiting and (resolved_now, rejected_now) == ({}, set())
    put_back = session.scalars(
        select(EntityMention.surface_text).where(EntityMention.reopened_at.is_not(None))
    ).all()
    assert put_back == ["Mimikatz"]
    session.rollback()


def test_a_models_answers_about_names_are_seeded(session: Session) -> None:
    """One name waits with an answer a model was not sure of, and one was
    rejected by an answer it was sure of: both made under the active policy,
    as the review queue shows them."""
    active = names_policy.active(session)
    assert active is not None and active.created_by == seed.SEED_ACTOR
    answered = sorted(
        session.scalars(select(EntityMention).where(EntityMention.suggestion.is_not(None))),
        key=lambda mention: mention.surface_text,
    )
    assert [mention.surface_text for mention in answered] == ["PSEXESVC", "comsvcs.dll"]
    by_model, waiting = answered
    assert all(mention.suggestion["policy_id"] == active.id for mention in answered)
    assert (by_model.status, settle.decided_by(by_model)) == ("rejected", "model")
    assert by_model.resolved_at is not None
    assert by_model.suggestion["applied"] is True
    assert by_model.suggestion["confidence"] == "high"
    assert (waiting.status, settle.decided_by(waiting)) == ("unresolved", None)
    assert waiting.suggestion["applied"] is False
    assert waiting.suggestion["confidence"] == "low"
    # Nothing else was decided by a model.
    assert session.scalars(
        select(EntityMention.surface_text).where(settle.decided_by_is("model"))
    ).all() == ["PSEXESVC"]


def test_every_state_and_reason_is_present(seeded: SimpleNamespace, session: Session) -> None:
    manifest = seeded.manifest
    assert set(session.scalars(select(Report.state))) == set(ReportState)
    assert set(session.scalars(select(Job.state))) == set(JobState)
    kinds = set(session.scalars(select(Job.kind)))
    assert {JobKind.ATTACK_IMPORT, JobKind.ATTACK_REMAP, JobKind.BRIEF_DRAFT} <= kinds
    flagged = session.execute(
        select(BehaviorTechnique.review_reason, func.count())
        .where(BehaviorTechnique.needs_review, BehaviorTechnique.is_active)
        .group_by(BehaviorTechnique.review_reason)
    ).all()
    assert dict(flagged) == {None: 1, **dict.fromkeys(ReviewReason, 1)}
    # A remapped mapping names the one it replaced, which is kept inactive.
    clean = session.get(BehaviorTechnique, manifest["mappings"]["remapped_clean"]["id"])
    replaced = session.get(BehaviorTechnique, clean.remapped_from_id)
    assert (clean.is_active, clean.needs_review, replaced.is_active) == (True, False, False)

    # Each report's newest job is the one its state goes with.
    expected = {
        "ingesting": ("ingest", "queued"),
        "capturing": ("figure_capture", "running"),
        "failed": ("ingest", "failed"),
        "rich": ("attack_remap", "succeeded"),
        "ransomware": ("quality_scoring", "succeeded"),
    }
    for key, (kind, state) in expected.items():
        latest = manifest["reports"][key]["latest_job"]
        assert (latest["kind"], latest["state"]) == (kind, state)
    failed = session.get(Job, manifest["reports"]["failed"]["latest_job"]["id"])
    assert failed.error.startswith("fetch_status: ")

    releases = {row.version: row for row in session.scalars(select(AttackVersion))}
    assert {version: row.is_current for version, row in releases.items()} == {
        seed.OLDER_RELEASE: False,
        seed.CURRENT_RELEASE: True,
    }
    for release in releases.values():
        of_release = Technique.attack_version_id == release.id
        assert session.scalar(select(func.count()).where(of_release, Technique.deprecated)) >= 1
        assert session.scalar(select(func.count()).where(of_release, Technique.revoked)) >= 1
        assert session.scalar(
            select(func.count()).where(of_release, Technique.parent_id.is_not(None))
        )

    # The ransomware report is the one a remap would take: its mappings are
    # all on the older release. The rich report has been remapped already.
    conditions = remap.needs_remap(
        releases[seed.CURRENT_RELEASE].id, [releases[seed.OLDER_RELEASE].id]
    )
    eligible = session.scalars(select(Report.id).where(*conditions)).all()
    assert eligible == [manifest["reports"]["ransomware"]["id"]]

    assert set(session.scalars(select(Entity.kind))) == set(EntityKind)
    # No entity of the seed is a model's: nothing decides a name by one yet.
    assert set(session.scalars(select(EntityAlias.source))) == {
        AliasSource.ATTACK,
        AliasSource.OPERATOR,
    }
    assert set(session.scalars(select(EntityMention.status))) == set(MentionStatus)


def test_each_key_reads_what_its_role_may(seeded: SimpleNamespace, api: TestClient) -> None:
    manifest = seeded.manifest
    rich = manifest["reports"]["rich"]["id"]
    review = manifest["reports"]["review"]["id"]
    for role, key in seeded.keys.items():
        headers = bearer(key)
        current = api.get("/keys/current", headers=headers)
        assert current.status_code == 200, current.text
        assert (current.json()["role"], current.json()["name"]) == (role, f"e2e-{role}")

        report = api.get(f"/reports/{rich}", headers=headers)
        assert report.status_code == 200
        assert (
            report.json()["state"] == "ready"
            and report.json()["latest_job"]["kind"] == "attack_remap"
        )

        image = api.get(f"/reports/{rich}/figures/1/image", headers=headers)
        assert image.status_code == 200
        assert image.headers["content-type"] == "image/png"
        assert decode_png(image.content) == (640, 360)

        # The draft is the operator's; the job list too; one job is a submitter's as well.
        operator, submitter = role == "operator", role != "reader"
        assert api.get(f"/reports/{review}/draft", headers=headers).status_code == (
            200 if operator else 403
        )
        assert api.get("/jobs", headers=headers).status_code == (200 if operator else 403)
        job = api.get(f"/jobs/{manifest['jobs']['running']}", headers=headers)
        assert job.status_code == (200 if submitter else 403)
    assert api.get(f"/reports/{rich}").status_code == 401


def test_the_seeded_rows_are_served(seeded: SimpleNamespace, api: TestClient) -> None:
    """What the pages will ask for is there, read through the API."""
    manifest = seeded.manifest
    headers = bearer(seeded.keys["operator"])

    def get(path: str, **params):
        response = api.get(path, headers=headers, params=params)
        assert response.status_code == 200, (path, response.text)
        return response.json()

    reports = manifest["reports"]
    rich = get(f"/reports/{reports['rich']['id']}")
    assert rich["line_count"] >= 60 and rich["publisher"] and rich["published_on"]
    assert rich["quality_breakdown"]["parts"] and rich["quality_score"] == rich["quality"]
    assert rich["actors"] == ["APT29"] and rich["cluster"]["name"]
    assert [(tag["key"], tag["value"]) for tag in rich["tags"]] == [
        ("reviewed", None),
        ("sector", "government"),
    ]
    assert [row["id"] for row in rich["duplicates"]] == [reports["duplicate"]["id"]]
    assert [row["superseded_behaviors"] for row in rich["campaigns"]] == [1]
    assert get(f"/reports/{reports['ransomware']['id']}")["quality"] == 0.9
    assert len(get("/reports")) == len(reports) - 1
    assert api.get(f"/reports/{reports['deleted']['id']}", headers=headers).status_code == 404

    evidence = get(f"/reports/{reports['rich']['id']}/evidence")
    assert evidence["extraction"]["id"] == manifest["extractions"]["rich_active"]
    assert len(evidence["limitations"]) == 2 and len(evidence["technical_details"]) >= 10
    behaviors = {row["id"]: row for row in evidence["behaviors"]}
    lsass = behaviors[manifest["behaviors"]["with_figure_citation"]]
    assert lsass["verified"] and lsass["procedures"]
    assert any(source["figure_ordinal"] == 1 for source in lsass["sources"])
    assert any(source["start_line"] for source in lsass["sources"])
    assert not all(row["verified"] for row in behaviors.values())
    reasons = {
        mapping["review_reason"]
        for row in behaviors.values()
        for mapping in row["mappings"]
        if mapping["needs_review"]
    }
    assert reasons == {None, *(reason.value for reason in ReviewReason)}
    merged = manifest["mappings"]["flagged"]["merged"]
    (mapping,) = behaviors[merged["behavior_id"]]["mappings"]
    assert mapping["remapped_from"] == {"attack_id": "T1086", "attack_version": "18.1"}
    older = get(
        f"/reports/{reports['rich']['id']}/evidence",
        extraction=manifest["extractions"]["rich_older"],
    )
    assert not older["extraction"]["active"] and len(older["behaviors"]) == 3

    # Text review: the converter's text, and the draft saved over it.
    review = reports["review"]["id"]
    draft = get(f"/reports/{review}/draft")
    assert draft["revision"] == 2 and draft["markdown"] == texts.REVIEW_DRAFT
    assert get(f"/reports/{review}/converted")["markdown"] == texts.REVIEW_CONVERTED
    # Figure selection: some are still to be decided.
    listed = get(f"/reports/{reports['selection']['id']}/figures")
    assert json.dumps(listed).count('"undecided"') == 3

    campaign = get(f"/campaigns/{manifest['campaigns']['spring']['id']}")
    assert campaign["latest_draft_job"]["state"] == "failed"
    assert campaign["latest_draft_job"]["error"].startswith("brief_indicator: ")
    linked = [behavior for row in campaign["linked"] for behavior in row["behaviors"]]
    assert sum(behavior["superseded"] for behavior in linked) == 1 and len(linked) == 6
    assert get(f"/campaigns/{manifest['campaigns']['empty']['id']}")["linked"] == []
    assert len(get("/campaigns")) == 3

    latest = manifest["briefs"]["latest"]
    brief = get(f"/briefs/{latest['id']}")
    content = brief["content"]
    assert brief["latest"] and brief["version"] == 2 and brief["tags"]
    assert all(content[part] for part in content), "every section of the brief is filled"
    assert all(step["behavior_ids"] and step["procedure"] for step in content["steps"])
    assert [row["report_id"] for row in brief["source_reports"] if row["deleted"]] == [
        latest["deleted_report_id"]
    ]
    referenced = {row["behavior_id"]: row for row in brief["referenced_behaviors"]}
    assert referenced[latest["deleted_behavior_id"]]["deleted"]
    assert referenced[latest["deleted_behavior_id"]]["behavior"] is None
    assert [behavior_id for behavior_id, row in referenced.items() if row["superseded"]] == latest[
        "superseded_behavior_ids"
    ]
    assert any(not row["deleted"] and not row["superseded"] for row in referenced.values())
    assert len(get(f"/campaigns/{manifest['campaigns']['spring']['id']}/briefs")) == 2

    jobs = get("/jobs", limit=100)
    assert len(jobs) == manifest["jobs"]["total"]
    by_id = {job["id"]: job for job in jobs}
    summary = by_id[manifest["jobs"]["import_with_warnings"]]["import_summary"]
    assert summary["warnings_total"] == 3 and summary["entities_seeded"]
    assert by_id[manifest["jobs"]["remap"]]["attack_version"] == seed.CURRENT_RELEASE
    assert by_id[manifest["jobs"]["queued_waiting_for_retry"]]["error"].startswith("rate_limited")
    assert by_id[manifest["campaigns"]["spring"]["latest_draft_job"]["id"]]["campaign_id"] == 1

    versions = {row["version"]: row for row in get("/attack/versions")}
    assert versions["20.1"]["is_current"] and versions["18.1"]["reports"] == 2
    assert get("/techniques/T1038")["revoked"]
    assert len(get("/entities", kind="actor")) == 3
    unresolved = get("/mentions", status="unresolved")
    assert {row["id"] for row in unresolved} == {
        row["id"] for row in manifest["mentions"]["unresolved"]
    }
    assert sum(bool(row["candidates"]) for row in unresolved) == 2
    assert get("/counts")["unresolved_mentions"] == 4
    clusters = get("/clusters")
    assert len(clusters) == 2
    cluster = get(f"/clusters/{manifest['clusters']['blizzard']['id']}")
    assert len(cluster["members"]) == 2 and cluster["behaviors"] and cluster["notes"]
    assert len(get("/tags")) == len(manifest["tags"])
    assert len(get("/procedures")) == 3

    # The markup is stored as written, for the pages to show as text.
    markup = manifest["markup"]
    assert markup["html"] in get(f"/reports/{markup['report_title']}")["title"]
    assert markup["markdown"] in by_id[markup["job_error"]]["error"]
    assert markup["html"] in by_id[markup["job_error"]]["error"]
    tool = get(f"/entities/tool/{markup['entity_name']}")
    assert markup["html"] in tool["name"] and markup["markdown"] in tool["name"]
    phishing = get(f"/reports/{markup['report_title']}/evidence")
    (statement,) = [
        row["statement"]
        for row in phishing["behaviors"]
        if row["id"] == markup["behavior_statement"]
    ]
    assert markup["html"] in statement and markup["markdown"] in statement


def test_search_finds_each_report_by_meaning_and_by_words(
    seeded: SimpleNamespace, api: TestClient, embedder
) -> None:
    headers = bearer(seeded.keys["reader"])

    def search(query: str, **filters) -> dict:
        response = api.post("/search", headers=headers, json={"query": query, "filters": filters})
        assert response.status_code == 200, response.text
        return response.json()

    for key, query in seeded.manifest["search"]["queries"].items():
        # A word of the subject that no report contains: found by vectors alone.
        embedder.down = False
        by_meaning = search(query["meaning"])
        assert by_meaning["semantic"] is True
        assert by_meaning["results"][0]["id"] == query["report_id"], key
        assert by_meaning["results"][0]["snippets"]
        by_words = search(query["words"])
        assert by_words["results"][0]["id"] == query["report_id"], key
        # The model cannot be reached: the search still answers, from words.
        embedder.down = True
        assert search(query["meaning"]) == {
            **by_meaning,
            "results": [],
            "semantic": False,
            "below_quality": 0,
        }
        only_words = search(query["words"])
        assert only_words["semantic"] is False
        assert only_words["results"][0]["id"] == query["report_id"], key

    # The advisory scores below the default threshold: counted, not shown.
    embedder.down = False
    shown = search("passwords")
    advisory = seeded.manifest["reports"]["advisory"]["id"]
    assert shown["below_quality"] == 1 and advisory not in [hit["id"] for hit in shown["results"]]
    assert advisory in [hit["id"] for hit in search("passwords", min_quality=0)["results"]]


def test_no_two_stored_vectors_are_equally_far_from_a_query(
    seeded: SimpleNamespace, session: Session
) -> None:
    stored = session.scalars(select(Embedding)).all()
    assert {(row.model_id, row.dimension) for row in stored} == {(vectors.MODEL_ID, 1024)}
    # Sections and behaviors of each published report.
    assert sum(row.report_section_id is not None for row in stored) >= 20
    assert sum(row.behavior_id is not None for row in stored) >= 20
    queries = [q[kind] for q in seed.SEARCH_QUERIES.values() for kind in ("words", "meaning")]
    for query in [*queries, "something no subject covers"]:
        asked = vectors.vector(query)
        distances = session.scalars(
            select(Embedding.embedding.cosine_distance(asked)).order_by(Embedding.id)
        ).all()
        assert len(set(distances)) == len(distances) == len(stored), query


def test_the_stand_in_answers_the_embedding_call_and_can_be_made_to_fail() -> None:
    server = embedding_standin.make_server("127.0.0.1", 0)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    address = f"http://127.0.0.1:{server.server_address[1]}"
    settings = Settings(litellm_base_url=address, litellm_api_key="not-a-key")

    def embed(*queries: str) -> model_client.Embeddings:
        return model_client.embed(
            alias="embedding",
            texts=list(queries),
            input_type="search_query",
            dimension=1024,
            timeout=5,
            settings=settings,
        )

    def control(body: dict | None = None) -> dict:
        request = urllib.request.Request(
            address + "/_control",
            data=None if body is None else json.dumps(body).encode(),
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(request, timeout=5) as response:
            return json.loads(response.read())

    try:
        answer = embed("dumping lsass", "extortion")
        # The model a search will look for among the stored vectors.
        assert answer.model_id == vectors.MODEL_ID
        assert answer.vectors == [vectors.vector("dumping lsass"), vectors.vector("extortion")]
        assert vectors.subjects("Dumping LSASS, then extortion.") == {0: 2, 1: 1}
        assert control() == {"fail": False, "requests": 1}

        assert control({"fail": True}) == {"fail": True, "requests": 1}
        with pytest.raises(RetryLater):
            embed("dumping lsass")
        assert control({"fail": False})["fail"] is False
        assert embed("dumping lsass").vectors == [answer.vectors[0]]

        # It is not a model service: it answers nothing else.
        for path, body in (("/v1/chat/completions", b"{}"), ("/_control", b'{"fail": "yes"}')):
            with pytest.raises(urllib.error.HTTPError) as refused:
                urllib.request.urlopen(urllib.request.Request(address + path, data=body), timeout=5)
            assert refused.value.code in (404, 422)
            refused.value.close()
        with pytest.raises(urllib.error.HTTPError) as missing:
            urllib.request.urlopen(address + "/", timeout=5)
        assert missing.value.code == 404
        missing.value.close()
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


def test_the_seeder_seeds_when_it_is_asked_and_takes_nothing_from_the_request(
    seeded: SimpleNamespace, tmp_path: Path
) -> None:
    """It empties its database, so it has one of its own here: the other
    tests go on reading the keys of `seeded`."""
    out = tmp_path / "stack"

    def ask(method: str, path: str = "/seed", body: bytes | None = None) -> tuple[int, dict]:
        request = urllib.request.Request(address + path, data=body, method=method)
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return response.status, json.loads(response.read())
        except urllib.error.HTTPError as refused:
            with refused:
                return refused.code, json.loads(refused.read())

    with scratch_database() as url:
        command.upgrade(alembic_config(url), "head")
        engine = create_engine(url)
        name = engine.url.database
        server = seeder.make_server(url, out, 0, allowed=scratch_allowed)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        host, port = server.server_address
        address = f"http://{host}:{port}"
        try:
            # Only this host reaches it, and asking how it stands writes nothing.
            assert host == "127.0.0.1"
            assert ask("GET") == (200, {"database": name, "seeds": 0})
            assert not out.exists()
            assert digests(engine)["report"].startswith("0:")

            assert ask("POST") == (200, {"database": name, "seeds": 1})
            assert digests(engine) == seeded.digests
            first = json.loads((out / "keys.json").read_text())
            assert stat.S_IMODE((out / "keys.json").stat().st_mode) == 0o600

            # A scenario's writes are gone after the next seeding, and the
            # keys are new. What a request sends changes nothing: the
            # database and the directory are the ones it was started with.
            with engine.begin() as connection:
                connection.execute(text("DELETE FROM campaign_report"))
                connection.execute(text("UPDATE report SET title = 'changed by a scenario'"))
            assert digests(engine) != seeded.digests
            status, answer = ask("POST", body=b'{"out": "/tmp/elsewhere", "database": "postgres"}')
            assert (status, answer) == (200, {"database": name, "seeds": 2})
            assert digests(engine) == seeded.digests
            second = json.loads((out / "keys.json").read_text())
            assert set(first.values()).isdisjoint(second.values())
            assert sorted(path.name for path in out.iterdir()) == [
                ".gitignore",
                "keys.json",
                "manifest.json",
            ]
            # No key is in an answer.
            assert not any(key in json.dumps(answer) for key in second.values())

            # It answers nothing else.
            for method, path in (("GET", "/"), ("POST", "/"), ("POST", "/seed/other")):
                assert ask(method, path)[0] == 404
            assert ask("GET")[1]["seeds"] == 2
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=5)
            engine.dispose()


def test_the_seeder_refuses_a_database_that_is_not_a_test_database(
    seeded: SimpleNamespace, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys
) -> None:
    before = digests(seeded.engine)
    # It does not start: nothing listens that could be asked.
    with pytest.raises(database.WrongDatabase, match="ends in '_e2e'"):
        seeder.make_server(seeded.url, tmp_path / "out", 0)
    # The command line has no way to allow another name.
    monkeypatch.setattr(seeder, "get_settings", lambda: Settings(database_url=seeded.url))
    assert seeder.main(["--out", str(tmp_path / "out"), "--port", "0"]) == 2
    assert "refused" in capsys.readouterr().err
    assert not (tmp_path / "out").exists()
    assert digests(seeded.engine) == before


def test_the_seeder_stops_when_the_process_that_started_it_is_gone(
    seeded: SimpleNamespace, tmp_path: Path
) -> None:
    gone = subprocess.Popen([sys.executable, "-c", "pass"])
    gone.wait()
    assert seeder.alive(gone.pid) is False
    server = seeder.make_server(seeded.url, tmp_path / "out", 0, allowed=scratch_allowed)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        watch = seeder.stop_with(server, gone.pid, every=0.05)
        watch.join(timeout=5)
        thread.join(timeout=5)
        assert not watch.is_alive() and not thread.is_alive()
    finally:
        server.server_close()
    # While its owner lives it goes on: this process is its own.
    assert seeder.alive(os.getpid())


def test_the_feeds_are_served_with_weeks_that_are_counted(
    seeded: SimpleNamespace, api: TestClient, session: Session
) -> None:
    """The feed pages' reads (design 6.12). The feeds' items are dated from
    the week the seed ran in, so the weeks counted are not empty."""
    manifest = seeded.manifest
    operator, reader = bearer(seeded.keys["operator"]), bearer(seeded.keys["reader"])
    feeds, items = manifest["feeds"], manifest["feed_items"]
    # Every state but the one that needs a triage job under way: the seed
    # writes no job for a feed.
    assert set(session.scalars(select(FeedItem.state))) == set(FeedItemState) - {
        FeedItemState.TRIAGING
    }

    listed = api.get("/feeds", headers=operator).json()
    by_id = {feed["id"]: feed for feed in listed["feeds"]}
    assert [feed["id"] for feed in listed["feeds"]] == [feed["id"] for feed in feeds.values()]
    vendor, wire = by_id[feeds["vendor"]["id"]], by_id[feeds["wire"]["id"]]
    assert (vendor["items"], vendor["enabled"], vendor["auto_confirm"]) == (9, True, True)
    assert (wire["kind"], wire["consecutive_failures"]) == ("aggregator", 2)
    assert wire["last_error"].startswith("feed_invalid: ")
    assert by_id[feeds["advisories"]["id"]]["enabled"] is False
    unread = by_id[feeds["unread"]["id"]]
    assert (unread["last_polled_at"], unread["last_item_at"], unread["items"]) == (None, None, 0)
    # The whole address is the operator's; a reader gets the host.
    assert "seed-token" in vendor["url"]
    seen = api.get(f"/feeds/{vendor['id']}", headers=reader).json()
    assert (seen["url"], seen["host"]) == (None, feeds["vendor"]["host"])

    stats = api.get("/feeds/stats", headers=reader, params={"weeks": 13}).json()
    weeks = {entry["feed_id"]: entry["weeks"] for entry in stats["feeds"]}
    counted = weeks[vendor["id"]]
    # Every item but the one found fourteen weeks ago.
    assert sum(week["items"] for week in counted) == 8
    assert sum(week["reports"] for week in counted) == 3
    assert [sum(week[name] for week in counted) for name in ("auto", "review", "operator")] == [
        1,
        1,
        1,
    ]
    assert sum(week["input_tokens"] for week in counted) == 4 * 16_400
    assert feeds["unread"]["id"] not in weeks
    this_week = api.get("/feeds/stats", headers=reader, params={"weeks": 1}).json()
    (now,) = next(e["weeks"] for e in this_week["feeds"] if e["feed_id"] == vendor["id"])
    assert (now["items"], now["waiting"], now["auto"]) == (2, 1, 1)

    answer = api.get("/feed-items", headers=operator, params={"feed_id": vendor["id"]}).json()
    assert answer["total"] == 9
    served = {item["id"]: item for item in answer["items"]}
    automatic = served[items["automatic"]["id"]]
    assert (automatic["state"], automatic["decision"]) == ("ingested", "auto")
    assert automatic["verdict"]["scope"] == "in_scope"
    assert automatic["report"]["id"] == manifest["reports"]["advisory"]["id"]
    assert automatic["report"]["review_mode"] == "automatic"
    assert served[items["review"]["id"]]["report"]["state"] == "awaiting_review"
    assert served[items["failed"]["id"]]["error"].startswith("network: ")
    assert api.get("/feed-items", headers=reader).status_code == 403

    # The report says which item made it.
    made = api.get(f"/reports/{manifest['reports']['advisory']['id']}", headers=operator).json()
    assert (made["review_mode"], made["intake"]["feed_item_id"]) == (
        "automatic",
        items["automatic"]["id"],
    )
