"""Figure listing, images, selection, and its confirmation over the API (design 6.10)."""

import io

import pytest
from conftest import bearer
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import select, update
from sqlalchemy.orm import Session, sessionmaker
from test_ingest_figures import data_address, image_bytes

from llm_tradecraft_db import cli
from llm_tradecraft_db.config import Settings
from llm_tradecraft_db.db.enums import ApiKeyRole, JobKind
from llm_tradecraft_db.db.models import AuditLog, Blob, Figure, Job, Report
from llm_tradecraft_db.jobs import queue
from llm_tradecraft_db.jobs.registry import HANDLERS
from llm_tradecraft_db.jobs.worker import run_claim
from llm_tradecraft_db.storage.blobs import PostgresBlobStore

SCREENSHOT = image_bytes(colour="blue")
DIAGRAM = image_bytes(colour="green")
ICON = image_bytes((16, 16))
NOTES = "\n".join(
    [
        "# Notes",
        f"![Process tree]({data_address(SCREENSHOT)})",
        "The actor ran whoami.",
        f"![]({data_address(DIAGRAM)})",
        f"![]({data_address(ICON)})",
        "![broken](data:image/png;base64,AAAA)",
    ]
)


@pytest.fixture
def keys(make_key) -> dict[str, dict[str, str]]:
    return {role.value: bearer(make_key(role)[1]) for role in ApiKeyRole}


def work(committed: sessionmaker[Session], kind: JobKind) -> None:
    """Run the queued job as a worker's child would."""
    with committed() as session:
        claim = queue.claim(session, worker="test", kinds=[kind])
        session.commit()
    run_claim(committed, claim, HANDLERS, Settings())


def submit(client: TestClient, keys, committed: sessionmaker[Session], text: str) -> int:
    """Upload, convert, and confirm a Markdown report; its capture job is queued."""
    response = client.post(
        "/reports/upload?filename=notes.md", headers=keys["submitter"], content=text.encode()
    )
    report_id = response.json()["report"]["id"]
    work(committed, JobKind.INGEST)
    confirmed = client.post(
        f"/reports/{report_id}/confirm", headers=keys["operator"], json={"revision": 1}
    )
    assert confirmed.status_code == 202
    return report_id


@pytest.fixture
def selecting(client: TestClient, keys, committed: sessionmaker[Session]) -> int:
    """A report whose figures are captured and await selection."""
    report_id = submit(client, keys, committed, NOTES)
    work(committed, JobKind.FIGURE_CAPTURE)
    return report_id


def test_figures_are_listed_with_what_the_capture_found(
    client: TestClient, keys, committed: sessionmaker[Session]
) -> None:
    operator = keys["operator"]
    report_id = submit(client, keys, committed, NOTES)
    before = client.get(f"/reports/{report_id}/figures", headers=operator)
    assert (before.status_code, before.json()) == (200, {"figures": [], "capture": None})

    work(committed, JobKind.FIGURE_CAPTURE)
    assert client.get(f"/reports/{report_id}", headers=operator).json()["state"] == (
        "awaiting_figure_selection"
    )
    listed = client.get(f"/reports/{report_id}/figures", headers=operator)
    assert listed.status_code == 200
    body = listed.json()
    assert body["capture"] == {
        "references": 4,
        "captured": 3,
        "duplicates": 0,
        "skipped": {"not_an_image": 1},
    }
    assert [
        {key: value for key, value in figure.items() if key != "id"} for figure in body["figures"]
    ] == [
        {
            "ordinal": 1,
            "anchor_line": 2,
            "caption": "Process tree",
            "source_url": None,
            "width": 200,
            "height": 100,
            "relevance": "undecided",
            "relevance_source": None,
        },
        {
            "ordinal": 2,
            "anchor_line": 4,
            "caption": None,
            "source_url": None,
            "width": 200,
            "height": 100,
            "relevance": "undecided",
            "relevance_source": None,
        },
        {
            "ordinal": 3,
            "anchor_line": 5,
            "caption": None,
            "source_url": None,
            "width": 16,
            "height": 16,
            "relevance": "irrelevant",
            "relevance_source": "heuristic",
        },
    ]
    # Open to readers (design 8.5).
    read = client.get(f"/reports/{report_id}/figures", headers=keys["reader"])
    assert read.json() == body
    assert client.get(f"/reports/{report_id}/figures").status_code == 401
    assert client.get("/reports/999999/figures", headers=operator).status_code == 404


def test_a_figure_is_served_as_the_picture_this_service_made(
    client: TestClient, keys, selecting: int
) -> None:
    operator = keys["operator"]
    response = client.get(f"/reports/{selecting}/figures/2/image", headers=operator)
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/webp"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["cache-control"] == "no-store"
    with Image.open(io.BytesIO(response.content)) as image:
        assert (image.format, image.size) == ("WEBP", (200, 100))
        assert image.convert("RGB").getpixel((0, 0)) == (0, 128, 0)
    assert client.get(f"/reports/{selecting}/figures/9/image", headers=operator).status_code == 404
    assert client.get("/reports/999999/figures/1/image", headers=operator).status_code == 404
    read = client.get(f"/reports/{selecting}/figures/2/image", headers=keys["reader"])
    assert read.content == response.content
    assert client.get(f"/reports/{selecting}/figures/1/image").status_code == 401


def test_selection_must_be_complete_before_it_is_confirmed(
    client: TestClient, keys, selecting: int, committed: sessionmaker[Session]
) -> None:
    operator = keys["operator"]
    early = client.post(f"/reports/{selecting}/figures/confirm", headers=operator)
    assert early.status_code == 409
    assert "2 of the report's figures" in early.json()["error"]["message"]

    for ordinal, relevance in ((1, "relevant"), (2, "irrelevant"), (3, "relevant")):
        response = client.put(
            f"/reports/{selecting}/figures/{ordinal}",
            headers=operator,
            json={"relevance": relevance},
        )
        assert response.status_code == 200
        assert (response.json()["relevance"], response.json()["relevance_source"]) == (
            relevance,
            "operator",
        )
    # A decision can be changed until the selection is confirmed.
    client.put(
        f"/reports/{selecting}/figures/3", headers=operator, json={"relevance": "irrelevant"}
    )

    for body in ({"relevance": "undecided"}, {"relevance": "relevant", "extra": 1}, {}):
        assert (
            client.put(f"/reports/{selecting}/figures/1", headers=operator, json=body).status_code
            == 422
        )
    assert (
        client.put(
            f"/reports/{selecting}/figures/9", headers=operator, json={"relevance": "relevant"}
        ).status_code
        == 404
    )
    assert (
        client.put(
            f"/reports/{selecting}/figures/1",
            headers=keys["submitter"],
            json={"relevance": "relevant"},
        ).status_code
        == 403
    )
    assert (
        client.post(f"/reports/{selecting}/figures/confirm", headers=keys["submitter"]).status_code
        == 403
    )

    confirmed = client.post(f"/reports/{selecting}/figures/confirm", headers=operator)
    assert confirmed.status_code == 202
    body = confirmed.json()
    assert body["report"]["state"] == "enriching"
    assert (body["job"]["kind"], body["job"]["state"]) == ("figure_enrichment", "queued")
    with committed() as session:
        first = session.scalars(select(Figure).where(Figure.ordinal == 1)).one()
        assert session.get(Job, body["job"]["id"]).payload == {"figure_ids": [first.id]}
        actions = session.scalars(select(AuditLog.action).order_by(AuditLog.id)).all()
        assert actions[-2:] == ["figure.relevance", "report.figures.confirm"]

    # A page left open cannot change the selection or confirm it again.
    late = client.put(
        f"/reports/{selecting}/figures/2", headers=operator, json={"relevance": "relevant"}
    )
    again = client.post(f"/reports/{selecting}/figures/confirm", headers=operator)
    assert (late.status_code, again.status_code) == (409, 409)
    with committed() as session:
        assert session.scalars(select(Figure.relevance).order_by(Figure.ordinal)).all() == [
            "relevant",
            "irrelevant",
            "irrelevant",
        ]


def test_with_no_relevant_figure_extraction_is_queued(
    client: TestClient, keys, selecting: int, committed: sessionmaker[Session]
) -> None:
    operator = keys["operator"]
    for ordinal in (1, 2):
        client.put(
            f"/reports/{selecting}/figures/{ordinal}",
            headers=operator,
            json={"relevance": "irrelevant"},
        )
    confirmed = client.post(f"/reports/{selecting}/figures/confirm", headers=operator)
    assert confirmed.status_code == 202
    assert (confirmed.json()["report"]["state"], confirmed.json()["job"]["kind"]) == (
        "enriching",
        "extraction",
    )
    with committed() as session:
        assert session.get(Job, confirmed.json()["job"]["id"]).payload == {}


def test_figures_cannot_be_selected_before_they_are_captured(
    client: TestClient, keys, committed: sessionmaker[Session]
) -> None:
    report_id = submit(client, keys, committed, NOTES)
    response = client.post(f"/reports/{report_id}/figures/confirm", headers=keys["operator"])
    assert response.status_code == 409
    assert (
        client.post("/reports/999999/figures/confirm", headers=keys["operator"]).status_code == 404
    )


def test_deleting_a_report_removes_its_figures_and_their_images(
    client: TestClient, keys, selecting: int, committed: sessionmaker[Session]
) -> None:
    with committed() as session:
        assert len(session.scalars(select(Figure)).all()) == 3
        # The file, and each of three images as fetched and as our WebP.
        assert len(session.scalars(select(Blob.hash)).all()) == 7
    assert client.delete(f"/reports/{selecting}", headers=keys["operator"]).status_code == 204
    with committed() as session:
        for model in (Report, Figure, Job, Blob):
            assert session.scalars(select(model.__table__.primary_key.columns[0])).all() == []


def as_png(data: bytes) -> bytes:
    out = io.BytesIO()
    with Image.open(io.BytesIO(data)) as image:
        # Not the bytes of the PNG the picture was fetched as.
        image.save(out, format="PNG", compress_level=1)
    return out.getvalue()


def test_figures_kept_as_pngs_are_served_and_are_recoded_by_the_command(
    client: TestClient, keys, selecting: int, committed: sessionmaker[Session], capsys
) -> None:
    operator = keys["operator"]
    address = f"/reports/{selecting}/figures/{{}}/image"
    # As the rows were before figures were kept as WebP: each copy a PNG, and
    # the first one's the same blob as its original.
    with committed() as session:
        blobs = PostgresBlobStore(session)
        pixels = {}
        for figure in session.scalars(select(Figure).order_by(Figure.ordinal)):
            webp = figure.image_hash
            data = blobs.get(webp)
            with Image.open(io.BytesIO(data)) as image:
                pixels[figure.ordinal] = image.tobytes()
            figure.image_hash = blobs.put(as_png(data), "image/png")
            if figure.ordinal == 1:
                figure.original_hash = figure.image_hash
            session.flush()
            blobs.delete(webp)
        session.commit()
        pngs = set(session.scalars(select(Figure.image_hash)))

    response = client.get(address.format(2), headers=operator)
    assert (response.status_code, response.headers["content-type"]) == (200, "image/png")

    assert cli.main(["figures", "recode"], session_factory=committed) == 0
    out = capsys.readouterr().out
    # The first is its own original, which is kept: a WebP would add to it.
    assert "Re-encoded 2 figures" in out and "1 are left as PNGs" in out
    for ordinal, expected in pixels.items():
        response = client.get(address.format(ordinal), headers=operator)
        kind = "image/png" if ordinal == 1 else "image/webp"
        assert (response.status_code, response.headers["content-type"]) == (200, kind)
        with Image.open(io.BytesIO(response.content)) as image:
            assert image.tobytes() == expected
    with committed() as session:
        first = session.scalars(select(Figure).where(Figure.ordinal == 1)).one()
        # A PNG goes with its last reference; the one that is an original stays.
        assert set(session.scalars(select(Blob.hash))) & pngs == {first.original_hash}
        assert first.image_hash == first.original_hash

    assert cli.main(["figures", "recode"], session_factory=committed) == 0
    assert capsys.readouterr().out.startswith("1 are left as PNGs")

    # A copy that is not a picture of our making is not served.
    with committed() as session:
        other = PostgresBlobStore(session).put(b"<svg/>", "image/svg+xml")
        session.execute(update(Figure).where(Figure.ordinal == 2).values(image_hash=other))
        session.commit()
    assert client.get(address.format(2), headers=operator).status_code == 404
