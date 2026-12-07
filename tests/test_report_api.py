"""Report intake, review, confirmation, and deletion over the API (design 6.10)."""

import pytest
from conftest import bearer
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.orm import Session, sessionmaker
from test_ingest_convert import ARTICLE

from llm_tradecraft_db.config import Settings
from llm_tradecraft_db.db.enums import ApiKeyRole, JobKind
from llm_tradecraft_db.db.models import AuditLog, Blob, Job, Report, RequestReceipt
from llm_tradecraft_db.ingest import intake
from llm_tradecraft_db.jobs import queue
from llm_tradecraft_db.jobs.registry import HANDLERS
from llm_tradecraft_db.jobs.worker import run_claim

URL = "https://vendor.example/blog/post?token=private-token"


@pytest.fixture
def keys(make_key) -> dict[str, dict[str, str]]:
    return {role.value: bearer(make_key(role)[1]) for role in ApiKeyRole}


def count(committed: sessionmaker[Session], model: type) -> int:
    with committed() as session:
        return len(session.scalars(select(model)).all())


def ingest(committed: sessionmaker[Session]) -> None:
    """Run the queued ingest job as a worker's child would."""
    with committed() as session:
        claim = queue.claim(session, worker="test", kinds=[JobKind.INGEST])
        session.commit()
    run_claim(committed, claim, HANDLERS, Settings())


@pytest.fixture
def reviewable(client: TestClient, keys, committed: sessionmaker[Session]) -> int:
    """An uploaded report that has been converted and awaits review."""
    response = client.post(
        "/reports/upload?filename=post.html", headers=keys["submitter"], content=ARTICLE.encode()
    )
    assert response.status_code == 202
    ingest(committed)
    return response.json()["report"]["id"]


# Intake


def test_submitting_a_url_creates_a_report_and_its_ingest_job(
    client: TestClient, keys, committed: sessionmaker[Session]
) -> None:
    response = client.post(
        "/reports/url",
        headers=keys["submitter"],
        json={"url": URL, "publisher": "Vendor Labs", "published_on": "2024-08-26"},
    )
    assert response.status_code == 202
    body = response.json()
    assert body["report"]["state"] == "ingesting"
    assert (body["report"]["source_url"], body["report"]["publisher"]) == (URL, "Vendor Labs")
    assert (body["job"]["kind"], body["job"]["state"]) == ("ingest", "queued")
    assert body["job"]["report_id"] == body["report"]["id"]
    with committed() as session:
        audit = session.scalars(
            select(AuditLog).where(AuditLog.action == "report.submit_url")
        ).one()
        assert audit.target_id == body["report"]["id"]
        assert "private-token" not in str(audit.detail)
        # The address is in its one form already (`ingest/urls.py`).
        assert session.get(Report, body["report"]["id"]).normalized_source_url == URL
    assert count(committed, RequestReceipt) == 0


def test_intake_needs_a_submitter(client: TestClient, keys, committed) -> None:
    assert client.post("/reports/url", headers=keys["reader"], json={"url": URL}).status_code == 403
    assert client.post("/reports/url", json={"url": URL}).status_code == 401
    upload = client.post("/reports/upload?filename=a.txt", headers=keys["reader"], content=b"x")
    assert upload.status_code == 403
    assert client.post("/reports/upload?filename=a.txt", content=b"x").status_code == 401
    assert count(committed, Report) == 0


@pytest.mark.parametrize(
    "body",
    [
        {"url": "ftp://vendor.example/secret-path"},
        {"url": "http://user:secret-pass@vendor.example/"},
        {"url": "https://vendor.example:8443/secret-path"},
        {"url": "https://vendor.example/" + "a" * 2000},
        {"url": "not a url secret-path"},
        {"url": URL, "title": "two\nlines secret-path"},
        {"url": URL, "extra": "secret-path"},
        {"url": URL, "published_on": "secret-path"},
        {},
    ],
)
def test_an_invalid_submission_is_refused_without_repeating_it(
    client: TestClient, keys, committed, body
) -> None:
    response = client.post("/reports/url", headers=keys["submitter"], json=body)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_request"
    assert "secret" not in response.text
    assert count(committed, Report) == 0


def test_a_repeated_request_with_the_same_key_returns_the_first_result(
    client: TestClient, keys, make_key, committed: sessionmaker[Session]
) -> None:
    headers = {**keys["submitter"], "Idempotency-Key": "feed-item-1"}
    first = client.post("/reports/url", headers=headers, json={"url": URL, "title": "T"})
    # Field order and an explicit default are not differences.
    again = client.post(
        "/reports/url", headers=headers, json={"title": "T", "published_on": None, "url": URL}
    )
    assert (first.status_code, again.status_code) == (202, 200)
    assert again.json()["report"]["id"] == first.json()["report"]["id"]
    assert again.json()["job"]["id"] == first.json()["job"]["id"]
    assert (count(committed, Report), count(committed, Job)) == (1, 1)

    different = client.post("/reports/url", headers=headers, json={"url": URL, "title": "Other"})
    assert (different.status_code, different.json()["error"]["code"]) == (409, "conflict")

    # Another key of the same role, and another operation, are other namespaces.
    other = {**headers, **bearer(make_key(ApiKeyRole.SUBMITTER, name="feed two")[1])}
    assert client.post("/reports/url", headers=other, json={"url": URL}).status_code == 202
    upload = client.post("/reports/upload?filename=a.txt", headers=headers, content=b"text")
    assert upload.status_code == 202
    assert count(committed, Report) == 3

    for bad in ("", "has space", "x" * 201, "café".encode()):
        refused = client.post(
            "/reports/url", headers={**keys["submitter"], "Idempotency-Key": bad}, json={"url": URL}
        )
        assert refused.status_code == 422, bad


def test_two_requests_racing_on_one_key_create_one_report(
    client: TestClient, keys, committed: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    headers = {**keys["submitter"], "Idempotency-Key": "race"}
    first = client.post("/reports/upload?filename=a.txt", headers=headers, content=b"same bytes")

    # The second request looks for a receipt before the first has committed
    # and finds none, as it would in a real race; the constraint decides.
    real, calls = intake._replay, []

    def miss_once(*arguments: object):
        calls.append(1)
        return None if len(calls) == 1 else real(*arguments)

    monkeypatch.setattr(intake, "_replay", miss_once)
    second = client.post("/reports/upload?filename=a.txt", headers=headers, content=b"same bytes")
    assert (first.status_code, second.status_code, len(calls)) == (202, 200, 2)
    assert second.json() == first.json()
    assert (count(committed, Report), count(committed, Job), count(committed, Blob)) == (1, 1, 1)
    assert count(committed, RequestReceipt) == 1

    calls.clear()
    third = client.post("/reports/upload?filename=a.txt", headers=headers, content=b"other bytes")
    assert third.status_code == 409
    assert (count(committed, Report), count(committed, Blob)) == (1, 1)


def test_an_upload_stores_the_file_with_the_report(
    client: TestClient, keys, committed: sessionmaker[Session]
) -> None:
    response = client.post(
        "/reports/upload",
        params={"filename": "Vendor report.pdf", "title": "A title", "published_on": "2024-01-02"},
        headers={**keys["submitter"], "Content-Type": "application/pdf"},
        content=b"%PDF-1.7 bytes",
    )
    assert response.status_code == 202
    report = response.json()["report"]
    assert (report["filename"], report["title"], report["mime_type"]) == (
        "Vendor report.pdf",
        "A title",
        "application/pdf",
    )
    assert report["source_url"] is None and report["published_on"] == "2024-01-02"
    with committed() as session:
        blob = session.get(Blob, report["content_hash"])
        assert blob.size == len(b"%PDF-1.7 bytes")


@pytest.mark.parametrize(
    ("params", "content"),
    [
        ({"filename": "a.txt"}, b""),
        ({}, b"x"),
        ({"filename": "../etc/passwd"}, b"x"),
        ({"filename": "a\\b.txt"}, b"x"),
        ({"filename": "x" * 256}, b"x"),
        ({"filename": "a.txt", "title": "two\nlines"}, b"x"),
        ({"filename": "a.txt", "published_on": "soon"}, b"x"),
    ],
)
def test_an_invalid_upload_is_refused(client: TestClient, keys, committed, params, content) -> None:
    response = client.post(
        "/reports/upload", params=params, headers=keys["submitter"], content=content
    )
    assert response.status_code == 422
    assert (count(committed, Report), count(committed, Blob)) == (0, 0)


def test_an_upload_over_the_limit_is_refused_while_it_arrives(
    make_client, keys, committed: sessionmaker[Session]
) -> None:
    client = make_client(upload_max_bytes=1000)
    assert (
        client.post(
            "/reports/upload?filename=a.txt", headers=keys["submitter"], content=b"x" * 1000
        ).status_code
        == 202
    )

    def pieces():
        for _ in range(20):
            yield b"y" * 100  # no Content-Length: the size is known only as it arrives

    for content in (b"x" * 1001, pieces()):
        response = client.post(
            "/reports/upload?filename=a.txt", headers=keys["submitter"], content=content
        )
        assert (response.status_code, response.json()["error"]["code"]) == (413, "too_large")
    assert (count(committed, Report), count(committed, Blob)) == (1, 1)


def test_uploads_beyond_the_permits_are_turned_away_after_the_role_check(
    make_client, keys, committed: sessionmaker[Session]
) -> None:
    client = make_client(upload_concurrency=0, upload_max_bytes=10)
    busy = client.post("/reports/upload?filename=a.txt", headers=keys["submitter"], content=b"x")
    assert (busy.status_code, busy.json()["error"]["code"]) == (503, "unavailable")
    # A reader is refused before a permit is taken or a byte is read.
    reader = client.post(
        "/reports/upload?filename=a.txt", headers=keys["reader"], content=b"x" * 100
    )
    assert reader.status_code == 403
    assert client.app.state.uploads_in_progress == 0


def test_a_large_body_on_another_report_endpoint_is_refused_before_it_is_parsed(
    make_client, keys, reviewable: int
) -> None:
    client = make_client(request_body_max_bytes=2000)
    response = client.put(
        f"/reports/{reviewable}/draft",
        headers=keys["operator"],
        json={"revision": 1, "markdown": "x" * 3000},
    )
    assert (response.status_code, response.json()["error"]["code"]) == (413, "too_large")


# Review


def test_reports_are_listed_and_fetched(
    client: TestClient, keys, reviewable: int, committed: sessionmaker[Session]
) -> None:
    other = client.post("/reports/url", headers=keys["submitter"], json={"url": URL}).json()
    listed = client.get("/reports", headers=keys["reader"]).json()
    assert [report["id"] for report in listed] == [other["report"]["id"], reviewable]
    waiting = client.get("/reports?state=awaiting_review", headers=keys["reader"]).json()
    assert [report["id"] for report in waiting] == [reviewable]
    page = client.get(f"/reports?before={other['report']['id']}&limit=1", headers=keys["reader"])
    assert [report["id"] for report in page.json()] == [reviewable]
    assert client.get("/reports?state=nonsense", headers=keys["reader"]).status_code == 422

    detail = client.get(f"/reports/{other['report']['id']}", headers=keys["reader"]).json()
    assert detail["state"] == "ingesting"
    assert detail["latest_job"] == {
        "id": other["job"]["id"],
        "kind": "ingest",
        "state": "queued",
        "error": None,
    }
    assert listed[0]["latest_job"] == detail["latest_job"]
    assert "markdown" not in str(detail)
    assert client.get("/reports/999999", headers=keys["reader"]).status_code == 404
    assert client.get("/reports").status_code == 401


def test_the_draft_is_read_and_saved_by_revision(
    client: TestClient, keys, reviewable: int, committed: sessionmaker[Session]
) -> None:
    operator = keys["operator"]
    assert client.get(f"/reports/{reviewable}/draft", headers=keys["submitter"]).status_code == 403
    draft = client.get(f"/reports/{reviewable}/draft", headers=operator).json()
    assert draft["revision"] == 1 and "# Operation Example" in draft["markdown"]

    # Stored exactly: decomposed characters, a tab, and trailing newlines survive.
    edited = "# Edited\r\n\r\nprintf 'é'\t# as pasted\r\n\r\n"
    saved = client.put(
        f"/reports/{reviewable}/draft", headers=operator, json={"revision": 1, "markdown": edited}
    )
    assert saved.status_code == 200
    assert saved.json() == {"revision": 2, "markdown": edited.replace("\r\n", "\n")}
    assert client.get(f"/reports/{reviewable}/draft", headers=operator).json() == saved.json()
    # The converter's output is kept for comparison.
    converted = client.get(f"/reports/{reviewable}/converted", headers=operator).json()
    assert converted["markdown"] == draft["markdown"]

    stale = client.put(
        f"/reports/{reviewable}/draft", headers=operator, json={"revision": 1, "markdown": "late"}
    )
    assert (stale.status_code, stale.json()["error"]["code"]) == (409, "conflict")
    for bad, where in (("ok\nform\x0cfeed", "line 2"), ("a b", "line 1"), (" \n ", "empty")):
        refused = client.put(
            f"/reports/{reviewable}/draft", headers=operator, json={"revision": 2, "markdown": bad}
        )
        assert refused.status_code == 422 and where in refused.json()["error"]["message"]
    assert client.get(f"/reports/{reviewable}/draft", headers=operator).json()["revision"] == 2


def test_a_report_that_is_not_converted_has_no_draft(client: TestClient, keys) -> None:
    report = client.post("/reports/url", headers=keys["submitter"], json={"url": URL}).json()
    report_id = report["report"]["id"]
    operator = keys["operator"]
    for path in ("draft", "converted", "original"):
        assert client.get(f"/reports/{report_id}/{path}", headers=operator).status_code == 409
    save = client.put(
        f"/reports/{report_id}/draft", headers=operator, json={"revision": 0, "markdown": "x"}
    )
    confirm = client.post(f"/reports/{report_id}/confirm", headers=operator, json={"revision": 0})
    assert (save.status_code, confirm.status_code) == (409, 409)


def test_the_original_is_served_only_as_a_download(
    client: TestClient, keys, reviewable: int
) -> None:
    response = client.get(f"/reports/{reviewable}/original", headers=keys["operator"])
    assert response.status_code == 200 and response.content == ARTICLE.encode()
    assert response.headers["content-type"] == "application/octet-stream"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["content-disposition"] == (
        f'attachment; filename="report-{reviewable}-post.html"'
    )
    assert (
        client.get(f"/reports/{reviewable}/original", headers=keys["submitter"]).status_code == 403
    )


def test_metadata_is_edited(client: TestClient, keys, reviewable: int, committed) -> None:
    operator = keys["operator"]
    patched = client.patch(
        f"/reports/{reviewable}", headers=operator, json={"title": "Better", "publisher": None}
    )
    assert patched.status_code == 200
    body = patched.json()
    # A field left out is unchanged; one given as null is cleared.
    assert (body["title"], body["publisher"], body["published_on"]) == (
        "Better",
        None,
        "2024-08-26",
    )
    for bad in ({"title": ""}, {"title": "a\nb"}, {"state": "ready"}, {"published_on": "x"}):
        assert client.patch(f"/reports/{reviewable}", headers=operator, json=bad).status_code == 422
    assert (
        client.patch(f"/reports/{reviewable}", headers=keys["submitter"], json={}).status_code
        == 403
    )
    assert client.patch("/reports/999999", headers=operator, json={}).status_code == 404


def test_confirming_freezes_the_text_and_queues_figure_capture(
    client: TestClient, keys, reviewable: int, committed: sessionmaker[Session]
) -> None:
    operator = keys["operator"]
    text_ = "# Final\n\nline three\n"
    client.put(
        f"/reports/{reviewable}/draft", headers=operator, json={"revision": 1, "markdown": text_}
    )
    stale = client.post(f"/reports/{reviewable}/confirm", headers=operator, json={"revision": 1})
    assert stale.status_code == 409
    assert (
        client.post(
            f"/reports/{reviewable}/confirm", headers=keys["submitter"], json={"revision": 2}
        ).status_code
        == 403
    )

    confirmed = client.post(
        f"/reports/{reviewable}/confirm", headers=operator, json={"revision": 2}
    )
    assert confirmed.status_code == 202
    body = confirmed.json()
    # "# Final", "", "line three", and the empty line after the last newline.
    assert (body["report"]["state"], body["report"]["line_count"]) == ("capturing_figures", 4)
    assert body["report"]["confirmed_at"] is not None
    assert (body["job"]["kind"], body["job"]["state"]) == ("figure_capture", "queued")
    with committed() as session:
        report = session.get(Report, reviewable)
        assert report.confirmed_markdown == text_
        assert [job.kind for job in session.scalars(select(Job).order_by(Job.id))] == [
            "ingest",
            "figure_capture",
        ]
        actions = session.scalars(select(AuditLog.action).order_by(AuditLog.id)).all()
        assert actions[-2:] == ["report.draft.save", "report.confirm"]

    # Neither again, nor a further edit.
    again = client.post(f"/reports/{reviewable}/confirm", headers=operator, json={"revision": 2})
    edit = client.put(
        f"/reports/{reviewable}/draft", headers=operator, json={"revision": 2, "markdown": "x"}
    )
    assert (again.status_code, edit.status_code) == (409, 409)
    assert count(committed, Job) == 2


def test_deleting_a_report_removes_what_it_owns_and_frees_its_key(
    client: TestClient, keys, committed: sessionmaker[Session]
) -> None:
    headers = {**keys["submitter"], "Idempotency-Key": "once"}
    first = client.post("/reports/upload?filename=a.txt", headers=headers, content=b"shared bytes")
    twin = client.post(
        "/reports/upload?filename=b.txt", headers=keys["submitter"], content=b"shared bytes"
    )
    first_id, twin_id = first.json()["report"]["id"], twin.json()["report"]["id"]
    assert count(committed, Blob) == 1

    assert client.delete(f"/reports/{first_id}", headers=keys["submitter"]).status_code == 403
    assert client.delete(f"/reports/{first_id}", headers=keys["operator"]).status_code == 204
    assert client.get(f"/reports/{first_id}", headers=keys["reader"]).status_code == 404
    assert (
        client.get(f"/jobs/{first.json()['job']['id']}", headers=keys["operator"]).status_code
        == 404
    )
    # The other report still refers to the same bytes, so they stay.
    assert (count(committed, Report), count(committed, Blob)) == (1, 1)
    assert count(committed, RequestReceipt) == 0
    reused = client.post("/reports/upload?filename=a.txt", headers=headers, content=b"shared bytes")
    assert reused.status_code == 202 and reused.json()["report"]["id"] != first_id

    for report_id in (twin_id, reused.json()["report"]["id"]):
        assert client.delete(f"/reports/{report_id}", headers=keys["operator"]).status_code == 204
    assert (count(committed, Report), count(committed, Job), count(committed, Blob)) == (0, 0, 0)
    assert client.delete(f"/reports/{twin_id}", headers=keys["operator"]).status_code == 404


def test_a_running_job_of_a_deleted_report_can_store_nothing(
    client: TestClient, keys, committed: sessionmaker[Session]
) -> None:
    response = client.post(
        "/reports/upload?filename=post.html", headers=keys["submitter"], content=ARTICLE.encode()
    )
    with committed() as session:
        claim = queue.claim(session, worker="test", kinds=[JobKind.INGEST])
        session.commit()
    report_id = response.json()["report"]["id"]
    assert client.delete(f"/reports/{report_id}", headers=keys["operator"]).status_code == 204
    run_claim(committed, claim, HANDLERS, Settings())
    assert (count(committed, Report), count(committed, Job), count(committed, Blob)) == (0, 0, 0)


def test_a_write_that_cannot_lock_the_report_answers_unavailable(
    client: TestClient, keys, reviewable: int, committed: sessionmaker[Session], monkeypatch
) -> None:
    from llm_tradecraft_db.api.routes import reports

    monkeypatch.setattr(reports, "LOCK_WAIT_SECONDS", 0.2)
    with committed() as holder:
        holder.execute(text("SELECT 1 FROM report WHERE id = :id FOR UPDATE"), {"id": reviewable})
        response = client.put(
            f"/reports/{reviewable}/draft",
            headers=keys["operator"],
            json={"revision": 1, "markdown": "x"},
        )
        assert (response.status_code, response.json()["error"]["code"]) == (503, "unavailable")
        assert client.delete(f"/reports/{reviewable}", headers=keys["operator"]).status_code == 503
