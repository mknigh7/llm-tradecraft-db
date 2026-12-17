"""The API skeleton: errors, authentication, roles, rate limits, keys, jobs."""

import asyncio
import logging
import threading
from datetime import UTC, datetime, timedelta

import pytest
from conftest import bearer, scratch_database
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, sessionmaker

from llm_tradecraft_db import audit, keys
from llm_tradecraft_db.api import errors
from llm_tradecraft_db.api.app import create_app
from llm_tradecraft_db.config import Settings
from llm_tradecraft_db.db.enums import ApiKeyRole, JobKind, JobState
from llm_tradecraft_db.db.migrations import SchemaVersionError
from llm_tradecraft_db.db.models import ApiKey, AuditLog, Job

UNAUTHENTICATED = {"error": {"code": "unauthenticated", "message": "A valid API key is required."}}
HOUR = timedelta(hours=1)


def audit_rows(committed: sessionmaker[Session]) -> list[tuple[str, str, int | None]]:
    with committed() as session:
        rows = session.scalars(select(AuditLog).order_by(AuditLog.id))
        return [(row.key_prefix, row.action, row.target_id) for row in rows]


# Service


def test_health_needs_no_key(client: TestClient) -> None:
    response = client.get("/health")
    assert (response.status_code, response.json()) == (200, {"status": "ok"})


def test_health_reports_an_unreachable_database() -> None:
    engine = create_engine(
        "postgresql+psycopg://nobody@127.0.0.1:1/none", connect_args={"connect_timeout": 2}
    )
    # Not entered as a context manager, so the startup check does not run.
    client = TestClient(create_app(Settings(), engine=engine))
    response = client.get("/health")
    assert response.status_code == 503
    assert response.json() == {
        "error": {"code": "unavailable", "message": "The service is temporarily unavailable."}
    }


def test_startup_refuses_a_database_that_is_not_migrated() -> None:
    with scratch_database() as url:
        engine = create_engine(url)
        try:
            with (
                pytest.raises(SchemaVersionError, match="is at migration none"),
                TestClient(create_app(Settings(), engine=engine)),
            ):
                pass
        finally:
            engine.dispose()


def test_framework_errors_use_the_error_shape(client: TestClient) -> None:
    response = client.get("/no/such/path")
    assert (response.status_code, response.json()) == (
        404,
        {"error": {"code": "not_found", "message": "Not found."}},
    )
    response = client.delete("/health")
    assert (response.status_code, response.json()) == (
        405,
        {"error": {"code": "method_not_allowed", "message": "Method not allowed."}},
    )


def test_validation_errors_name_the_field_and_do_not_repeat_the_value(
    client: TestClient, make_key
) -> None:
    _, key = make_key()
    response = client.post(
        "/keys", headers=bearer(key), json={"name": "x", "role": "s3cret-value", "extra": 1}
    )
    assert response.status_code == 422
    error = response.json()["error"]
    assert (error["code"], error["message"]) == ("invalid_request", "The request is not valid.")
    assert [field["field"] for field in error["fields"]] == ["body.role"]
    assert "s3cret-value" not in response.text

    response = client.get("/jobs/not-a-number", headers=bearer(key))
    assert response.status_code == 422
    assert response.json()["error"]["fields"][0]["field"] == "path.job_id"
    assert "not-a-number" not in response.text

    # IDs the database could not hold are invalid, not server errors.
    too_big = 2**63
    for method, path, field in (
        ("GET", f"/jobs/{too_big}", "path.job_id"),
        ("GET", "/jobs/0", "path.job_id"),
        ("POST", f"/keys/{too_big}/revoke", "path.key_id"),
        ("GET", f"/keys?after={too_big}", "query.after"),
    ):
        response = client.request(method, path, headers=bearer(key))
        assert response.status_code == 422, path
        assert response.json()["error"]["fields"][0]["field"] == field
    assert client.get(f"/jobs/{too_big - 1}", headers=bearer(key)).status_code == 404


def test_unexpected_errors_are_not_described_in_the_response_or_the_log(
    client: TestClient, make_key, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    _, key = make_key()
    # The log shows the lines of code an exception passed through, so the
    # value is built at run time, as a request value or a parameter would be.
    secret = "secret-detail"

    def fail(*args: object, **kwargs: object) -> None:
        raise RuntimeError(secret)

    monkeypatch.setattr(keys, "create_key", fail)
    # The client would raise an exception that left the application; none
    # does, so the server has nothing of its own to log.
    with caplog.at_level(logging.DEBUG):
        response = client.post("/keys", headers=bearer(key), json={"name": "x", "role": "reader"})
    assert response.status_code == 500
    assert response.json() == {"error": {"code": "internal", "message": "Internal error."}}

    [record] = [record for record in caplog.records if record.levelno >= logging.ERROR]
    message = record.getMessage()
    assert message.startswith("unexpected RuntimeError in POST /keys\n")
    assert "routes/keys.py" in message  # where it happened
    assert secret not in caplog.text and key not in caplog.text
    assert record.exc_info is None


def test_a_failure_to_send_the_error_response_does_not_carry_the_exception(
    caplog: pytest.LogCaptureFixture,
) -> None:
    secret = "secret-detail"

    async def failing_app(scope, receive, send) -> None:
        raise RuntimeError(secret)

    async def closed(message) -> None:
        raise OSError("connection closed")

    async def receive() -> dict:
        return {"type": "http.request"}

    middleware = errors.UnexpectedErrorMiddleware(failing_app)
    scope = {"type": "http", "method": "GET", "path": "/x", "headers": []}
    # Nothing is raised to the server, which would log it with its context.
    asyncio.run(middleware(scope, receive, closed))
    assert "could not send the error response: OSError" in caplog.text
    assert secret not in caplog.text and "connection closed" not in caplog.text

    # A cancellation while sending does propagate, and without the first
    # exception attached for the server to log.
    async def cancelled(message) -> None:
        raise asyncio.CancelledError

    with pytest.raises(asyncio.CancelledError) as raised:
        asyncio.run(middleware(scope, receive, cancelled))
    assert raised.value.__context__ is None and raised.value.__cause__ is None

    # Nor does a failure of the logging itself let anything out.
    class Broken(logging.Handler):
        def handle(self, record: logging.LogRecord) -> bool:
            raise ValueError("handler failed")

    sent = []

    async def collect(message) -> None:
        sent.append(message)

    handler = Broken()
    errors.logger.addHandler(handler)
    try:
        asyncio.run(middleware({"type": "http", "route": object()}, receive, collect))
    finally:
        errors.logger.removeHandler(handler)
    assert sent[0]["status"] == 500


def test_database_library_logs_lose_their_exception_text(
    client: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    secret = "secret-parameter"
    pool_log = logging.getLogger("sqlalchemy.pool.impl.QueuePool")
    psycopg_log = logging.getLogger("psycopg")
    inner = ValueError(secret)
    try:
        try:
            raise inner
        except ValueError:
            raise OSError("reset failed")
    except OSError as error:
        pool_log.error("Exception during reset or similar", exc_info=True)
        pool_log.error("Error closing cursor: %s", error)
        # An exception as an argument and as the active exception at once,
        # which is how psycopg reports a failed notice callback.
        psycopg_log.exception("error processing notice: %s", inner)
        pool_log.error("%(what)s: %(error)s", {"what": "mapping", "error": error})
        pool_log.error("nested: %r", ([inner, "kept"],))
        pool_log.error(inner)
        pool_log.error("bad format: %d", inner, exc_info=True)
        logging.getLogger("llm_tradecraft_db.other").error("ours: %s", "kept")
    assert [record.getMessage() for record in caplog.records] == [
        "Exception during reset or similar [OSError]",
        "Error closing cursor: OSError",
        "error processing notice: ValueError [OSError]",
        "mapping: OSError",
        "nested: (['ValueError', 'kept'],)",
        "ValueError",
        "bad format: %d (not formatted) [OSError]",
        "ours: kept",
    ]
    assert secret not in caplog.text and "reset failed" not in caplog.text
    assert all(record.exc_info is None for record in caplog.records)


def test_database_errors_do_not_log_their_parameters(
    client: TestClient, make_key, committed, caplog: pytest.LogCaptureFixture
) -> None:
    # A row the model allows and the database refuses, raised from SQLAlchemy
    # with the statement's parameters in its text.
    operator, key = make_key()
    with committed() as session:
        session.execute(text("ALTER TABLE audit_log ADD CONSTRAINT refuse CHECK (false) NOT VALID"))
        session.commit()
    try:
        with caplog.at_level(logging.DEBUG):
            response = client.post(
                "/keys", headers=bearer(key), json={"name": "private-name", "role": "reader"}
            )
    finally:
        with committed() as session:
            session.execute(text("ALTER TABLE audit_log DROP CONSTRAINT refuse"))
            session.commit()
    assert response.status_code == 500
    assert "unexpected IntegrityError in POST /keys" in caplog.text
    assert "private-name" not in caplog.text and operator.prefix not in caplog.text
    with committed() as session:
        assert session.scalars(select(ApiKey.name)).all() == ["test operator"]


def test_openapi_document_is_stable_and_public(client: TestClient) -> None:
    response = client.get("/openapi.json")
    assert response.status_code == 200
    document = response.json()
    operations = {
        (method, path): operation
        for path, item in document["paths"].items()
        for method, operation in item.items()
    }
    assert {key: operation["operationId"] for key, operation in operations.items()} == {
        ("get", "/health"): "get_health",
        ("post", "/keys"): "create_key",
        ("get", "/keys"): "list_keys",
        ("post", "/keys/{key_id}/revoke"): "revoke_key",
        ("get", "/jobs/{job_id}"): "get_job",
        ("post", "/jobs/{job_id}/cancel"): "cancel_job",
        ("post", "/jobs/{job_id}/retry"): "retry_job",
        ("post", "/attack/imports"): "import_attack_release",
        ("post", "/reports/url"): "submit_report_url",
        ("post", "/reports/upload"): "submit_report_upload",
        ("get", "/reports"): "list_reports",
        ("get", "/reports/{report_id}"): "get_report",
        ("patch", "/reports/{report_id}"): "update_report",
        ("delete", "/reports/{report_id}"): "delete_report",
        ("get", "/reports/{report_id}/draft"): "get_report_draft",
        ("put", "/reports/{report_id}/draft"): "save_report_draft",
        ("get", "/reports/{report_id}/converted"): "get_report_converted",
        ("get", "/reports/{report_id}/original"): "get_report_original",
        ("post", "/reports/{report_id}/confirm"): "confirm_report",
        ("get", "/reports/{report_id}/figures"): "list_report_figures",
        ("get", "/reports/{report_id}/figures/{ordinal}"): "get_report_figure",
        ("get", "/reports/{report_id}/figures/{ordinal}/image"): "get_report_figure_image",
        ("get", "/reports/{report_id}/source"): "get_report_source",
        ("get", "/reports/{report_id}/enriched"): "get_report_enriched",
        ("get", "/reports/{report_id}/evidence"): "get_report_evidence",
        ("get", "/counts"): "get_counts",
        ("get", "/keys/current"): "get_current_key",
        ("put", "/reports/{report_id}/figures/{ordinal}"): "set_report_figure_relevance",
        ("post", "/reports/{report_id}/figures/confirm"): "confirm_report_figures",
        ("post", "/search"): "search",
        ("get", "/search/values"): "list_search_values",
        ("post", "/search/techniques"): "count_techniques",
        ("post", "/search/targets"): "count_targets",
        ("get", "/targets/vocabulary"): "list_target_vocabulary",
        ("get", "/jobs"): "list_jobs",
        ("get", "/techniques"): "list_techniques",
        ("get", "/techniques/{attack_id}"): "get_technique",
        ("get", "/techniques/{attack_id}/reports"): "list_technique_reports",
        ("get", "/entities"): "list_entities",
        ("get", "/entities/{kind}/{entity_id}"): "get_entity",
        ("patch", "/entities/{kind}/{entity_id}"): "update_entity",
        ("post", "/entities/{kind}/{entity_id}/aliases"): "add_entity_alias",
        ("get", "/mentions"): "list_mentions",
        ("post", "/mentions/{mention_id}/resolve"): "resolve_mention",
        ("post", "/mentions/{mention_id}/reopen"): "reopen_mention",
        ("delete", "/entities/{kind}/{entity_id}"): "delete_entity",
        ("get", "/rejected-names"): "list_rejected_names",
        ("delete", "/rejected-names/{name_id}"): "remove_rejected_name",
        ("get", "/procedures"): "list_procedures",
        ("post", "/procedures"): "create_procedure",
        ("patch", "/behaviors/{behavior_id}"): "update_behavior",
        ("patch", "/mappings/{mapping_id}"): "update_mapping",
        ("get", "/tags"): "list_tags",
        ("get", "/tags/{tag_id}/reports"): "list_tag_reports",
        ("get", "/tags/{tag_id}/briefs"): "list_tag_briefs",
        ("post", "/reports/{report_id}/tags"): "add_report_tag",
        ("delete", "/reports/{report_id}/tags/{tag_id}"): "remove_report_tag",
        ("get", "/clusters"): "list_clusters",
        ("post", "/clusters"): "create_cluster",
        ("get", "/clusters/{cluster_id}"): "get_cluster",
        ("patch", "/clusters/{cluster_id}"): "update_cluster",
        ("put", "/reports/{report_id}/cluster"): "set_report_cluster",
        ("get", "/attack/versions"): "list_attack_versions",
        ("post", "/attack/versions/{version}/current"): "set_current_attack_version",
        ("post", "/attack/remaps"): "remap_attack_mappings",
        ("post", "/reports/{report_id}/analyses"): "analyze_report",
        ("post", "/reports/{report_id}/mappings"): "map_report",
        ("post", "/reports/{report_id}/attributions"): "attribute_report",
        ("post", "/reports/{report_id}/targetings"): "target_report",
        ("post", "/reports/{report_id}/figures/{ordinal}/descriptions"): "redescribe_report_figure",
        ("post", "/embeddings/backfills"): "backfill_embeddings",
        ("get", "/campaigns"): "list_campaigns",
        ("post", "/campaigns"): "create_campaign",
        ("get", "/campaigns/{campaign_id}"): "get_campaign",
        ("patch", "/campaigns/{campaign_id}"): "update_campaign",
        ("put", "/campaigns/{campaign_id}/reports/{report_id}"): "link_campaign_report",
        ("put", "/campaigns/{campaign_id}/behaviors/{behavior_id}"): "link_campaign_behavior",
        ("get", "/campaigns/{campaign_id}/briefs"): "list_campaign_briefs",
        ("post", "/campaigns/{campaign_id}/briefs"): "draft_brief",
        ("get", "/briefs/{brief_id}"): "get_brief",
        ("post", "/briefs/{brief_id}/tags"): "add_brief_tag",
        ("delete", "/briefs/{brief_id}/tags/{tag_id}"): "remove_brief_tag",
        ("get", "/feeds"): "list_feeds",
        ("post", "/feeds"): "create_feed",
        ("post", "/feeds/check"): "check_feed",
        ("get", "/feeds/stats"): "get_feed_stats",
        ("get", "/feeds/{feed_id}"): "get_feed",
        ("patch", "/feeds/{feed_id}"): "update_feed",
        ("delete", "/feeds/{feed_id}"): "delete_feed",
        ("get", "/feed-items"): "list_feed_items",
        ("post", "/feed-items/{item_id}/submit"): "submit_feed_item",
        ("post", "/feed-items/{item_id}/retriage"): "retriage_feed_item",
    }
    schemes = document["components"]["securitySchemes"]
    assert [(scheme["type"], scheme["scheme"]) for scheme in schemes.values()] == [
        ("http", "bearer")
    ]
    assert "security" not in operations[("get", "/health")]
    # Every error is declared with the one error shape, not the framework's.
    assert "HTTPValidationError" not in document["components"]["schemas"]
    for key, operation in operations.items():
        if key == ("get", "/health"):
            continue
        assert operation["security"], key
        for status in ("401", "403", "422", "429"):
            schema = operation["responses"][status]["content"]["application/json"]["schema"]
            assert schema == {"$ref": "#/components/schemas/ErrorResponse"}, (key, status)
    assert client.get("/docs").status_code == 200
    # No other page is served without a key.
    for path in ("/redoc", "/docs/oauth2-redirect"):
        assert client.get(path).status_code == 404, path


# Authentication


def test_every_authentication_failure_is_the_same_response(make_client, make_key) -> None:
    client = make_client(failed_auth_limit=100)
    now = datetime.now(UTC)
    good, key = make_key()
    _, expired = make_key(expires_at=now - HOUR)
    _, revoked = make_key(revoked_at=now - HOUR)
    prefix, _, _ = key.rpartition("_")
    cases = {
        "missing": {},
        "empty": {"Authorization": ""},
        "wrong scheme": {"Authorization": f"Basic {key}"},
        "no key": {"Authorization": "Bearer"},
        "unknown": bearer("ltdb_00000000_" + "a" * 43),
        "right prefix, wrong secret": bearer(f"{prefix}_{'a' * 43}"),
        "prefix only": bearer(good.prefix),
        "padded": {"Authorization": f"Bearer {key}x"},
        "expired": bearer(expired),
        "revoked": bearer(revoked),
    }
    responses = {name: client.get("/keys", headers=headers) for name, headers in cases.items()}
    for name, response in responses.items():
        assert response.status_code == 401, name
        assert response.json() == UNAUTHENTICATED, name
        assert response.headers["www-authenticate"] == "Bearer", name
    assert len({tuple(sorted(response.headers.items())) for response in responses.values()}) == 1

    assert client.get("/keys", headers=bearer(key)).status_code == 200


def test_authentication_comes_before_validation(client: TestClient, make_key) -> None:
    for response in (
        client.get("/jobs/not-a-number"),
        client.get("/keys?limit=0"),
        client.post("/keys", json={"role": "nonsense"}),
        client.post("/keys", content=b"{not json", headers={"Content-Type": "application/json"}),
    ):
        assert (response.status_code, response.json()) == (401, UNAUTHENTICATED)

    # The same holds for a key whose role is too low.
    _, reader = make_key(ApiKeyRole.READER)
    response = client.post("/keys", headers=bearer(reader), json={"role": "nonsense"})
    assert response.status_code == 403


def test_roles_include_the_ones_below(client: TestClient, make_key, committed) -> None:
    with committed() as session:
        job = Job(kind=JobKind.INGEST)
        session.add(job)
        session.commit()
    allowed = {
        ApiKeyRole.READER: {"list keys": 403, "get job": 403},
        ApiKeyRole.SUBMITTER: {"list keys": 403, "get job": 200},
        ApiKeyRole.OPERATOR: {"list keys": 200, "get job": 200},
    }
    for role, expected in allowed.items():
        _, key = make_key(role)
        got = {
            "list keys": client.get("/keys", headers=bearer(key)).status_code,
            "get job": client.get(f"/jobs/{job.id}", headers=bearer(key)).status_code,
        }
        assert got == expected, role
    _, reader = make_key(ApiKeyRole.READER)
    assert client.get("/keys", headers=bearer(reader)).json() == {
        "error": {
            "code": "forbidden",
            "message": "This API key's role does not allow the request.",
        }
    }


# Rate limits


def test_failed_authentication_is_limited_per_address(make_client, make_key) -> None:
    client = make_client(failed_auth_limit=3)
    # Varying the key does not help: the count is per address.
    for attempt in range(3):
        assert client.get("/keys", headers=bearer(f"guess-{attempt}")).status_code == 401
    response = client.get("/keys", headers=bearer("guess-again"))
    assert response.status_code == 429
    assert response.json() == {
        "error": {"code": "rate_limited", "message": "Too many requests. Try again later."}
    }
    assert 1 <= int(response.headers["retry-after"]) <= 300
    # Unauthenticated endpoints stay reachable.
    assert client.get("/health").status_code == 200


def test_a_usable_key_gets_through_from_an_address_at_its_limit(
    make_client, make_key, committed, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Many people can share one address; one of them failing does not
    lock the others out."""
    client = make_client(failed_auth_limit=3)
    _, key = make_key()
    revoked_row, revoked = make_key()
    with committed() as session:
        session.get(ApiKey, revoked_row.id).revoked_at = func.now()
        session.commit()
    for _ in range(3):
        assert client.get("/keys", headers=bearer(revoked)).status_code == 401
    for _ in range(3):
        assert client.get("/keys", headers=bearer(key)).status_code == 200
    # Everything else from the address is still refused: a key that is
    # not usable, one that does not exist, and no key at all.
    unknown = keys.generate_key()[1]
    assert keys.is_well_formed(unknown) and keys.is_well_formed(key)
    for headers in (bearer(revoked), bearer(unknown), bearer("guess"), {}):
        assert client.get("/keys", headers=headers).status_code == 429

    # What has not the shape of a key is refused without a lookup.
    lookups = []
    find_key = keys.find_key

    def counted(session: Session, presented: str):
        lookups.append(presented)
        return find_key(session, presented)

    monkeypatch.setattr(keys, "find_key", counted)
    for shapeless in ("guess", key + "x", key[:-1], "ltdb_zzzzzzzz_" + "a" * 43, ""):
        assert client.get("/keys", headers=bearer(shapeless)).status_code == 429
    assert lookups == []
    # Nor is a key that was rejected a moment ago: a script that tries a
    # revoked key over and over costs one lookup, not one each time.
    for _ in range(5):
        assert client.get("/keys", headers=bearer(revoked)).status_code == 429
        assert client.get("/keys", headers=bearer(unknown)).status_code == 429
    assert lookups == []
    another = keys.generate_key()[1]
    for _ in range(3):
        assert client.get("/keys", headers=bearer(another)).status_code == 429
    assert lookups == [another]
    assert client.get("/keys", headers=bearer(key)).status_code == 200
    assert lookups == [another, key]

    # Many different keys of the right shape: the lookups end too, at ten
    # times the limit, and the address is then refused whatever it sends.
    # Two were rejected at the limit before these: `unknown` and `another`.
    lookups.clear()
    for _ in range(40):
        assert client.get("/keys", headers=bearer(keys.generate_key()[1])).status_code == 429
    assert len(lookups) == 3 * 10 - 2
    assert client.get("/keys", headers=bearer(key)).status_code == 429
    assert len(lookups) == 28


def test_simultaneous_failures_cannot_outrun_the_limit(
    make_client, monkeypatch: pytest.MonkeyPatch
) -> None:
    client = make_client(failed_auth_limit=3)
    lookups = []
    held = threading.Event()
    finished = threading.Semaphore(0)

    def find_key(session: Session, key: str) -> None:
        lookups.append(key)
        held.wait(timeout=30)  # stays in progress until the test lets go

    monkeypatch.setattr(keys, "find_key", find_key)
    statuses = []

    def attempt(number: int) -> None:
        statuses.append(client.get("/keys", headers=bearer(f"guess-{number}")).status_code)
        finished.release()

    threads = [threading.Thread(target=attempt, args=(number,)) for number in range(12)]
    try:
        for thread in threads:
            thread.start()
        # Nine are refused while the three that got through are still being
        # looked up, so none of those three has been counted as a failure
        # yet. If the count were taken after the lookup, all twelve would be
        # held in the lookup and none would finish.
        refused = [finished.acquire(timeout=10) for _ in range(9)]
        assert all(refused)
        assert statuses == [429] * 9 and len(lookups) == 3
    finally:
        held.set()
        for thread in threads:
            thread.join(timeout=30)
    assert not any(thread.is_alive() for thread in threads)
    assert len(lookups) == 3
    assert sorted(statuses) == [401] * 3 + [429] * 9


def test_a_database_failure_is_not_a_failed_authentication(
    make_client, make_key, monkeypatch: pytest.MonkeyPatch
) -> None:
    client = make_client(failed_auth_limit=2)
    _, key = make_key()
    find_key = keys.find_key

    def unavailable(session: Session, key: str) -> None:
        raise OperationalError("SELECT", {}, Exception("connection lost"))

    monkeypatch.setattr(keys, "find_key", unavailable)
    for _ in range(5):
        assert client.get("/keys", headers=bearer(key)).status_code == 503
    monkeypatch.setattr(keys, "find_key", find_key)
    # The database is back, and the address is not locked out.
    assert client.get("/keys", headers=bearer(key)).status_code == 200
    assert client.get("/keys", headers=bearer("guess")).status_code == 401
    assert client.get("/keys", headers=bearer("guess")).status_code == 401
    assert client.get("/keys", headers=bearer("guess")).status_code == 429
    assert client.get("/keys", headers=bearer(key)).status_code == 200


def test_successful_requests_do_not_count_as_failures(make_client, make_key) -> None:
    client = make_client(failed_auth_limit=2)
    _, key = make_key()
    assert client.get("/keys", headers=bearer("guess")).status_code == 401
    for _ in range(5):
        assert client.get("/keys", headers=bearer(key)).status_code == 200


def test_requests_are_limited_per_key(make_client, make_key) -> None:
    client = make_client(rate_limit_requests=3)
    _, first = make_key()
    _, second = make_key(ApiKeyRole.READER)
    for _ in range(3):
        assert client.get("/keys", headers=bearer(first)).status_code == 200
    response = client.get("/keys", headers=bearer(first))
    assert response.status_code == 429 and "retry-after" in response.headers
    # Counted before the role check, and separately for each key.
    assert client.get("/keys", headers=bearer(second)).status_code == 403
    # Being over the limit is not an authentication failure.
    assert client.get("/keys", headers=bearer("guess")).status_code == 401


# Keys


def test_create_key(client: TestClient, make_key, committed) -> None:
    operator, operator_key = make_key()
    expires = datetime.now(UTC) + HOUR
    response = client.post(
        "/keys",
        headers=bearer(operator_key),
        json={"name": "feed", "role": "submitter", "expires_at": expires.isoformat()},
    )
    assert response.status_code == 201
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    assert set(body) == {
        "id", "name", "prefix", "role", "created_at", "expires_at", "revoked_at", "key",
    }  # fmt: skip
    assert (body["name"], body["role"], body["revoked_at"]) == ("feed", "submitter", None)
    assert body["key"].startswith(body["prefix"] + "_")

    # Committed: a separate connection sees the key and its audit row.
    with committed() as session:
        row = session.get(ApiKey, body["id"])
        assert row.key_hash == keys.hash_key(body["key"]) and row.expires_at == expires
        assert row.key_hash not in response.text
    assert audit_rows(committed)[-1] == (operator.prefix, "api_key.create", body["id"])

    # The new key works, with its own role.
    assert client.get("/keys", headers=bearer(body["key"])).status_code == 403


def test_create_key_rejects_bad_expiry(client: TestClient, make_key, committed) -> None:
    _, key = make_key()
    past = (datetime.now(UTC) - HOUR).isoformat()
    naive = (datetime.now() + HOUR).isoformat()
    for expires_at in (past, naive, "tomorrow"):
        response = client.post(
            "/keys",
            headers=bearer(key),
            json={"name": "x", "role": "reader", "expires_at": expires_at},
        )
        assert response.status_code == 422, expires_at
        assert response.json()["error"]["code"] == "invalid_request"
    for name in ("", "x" * 201, "nul\x00byte", "two\nlines"):
        response = client.post("/keys", headers=bearer(key), json={"name": name, "role": "reader"})
        assert response.status_code == 422, name
        assert response.json()["error"]["fields"][0]["field"] == "body.name"
    with committed() as session:
        assert session.scalar(select(func.count()).select_from(ApiKey)) == 1


def test_a_key_is_not_created_without_its_audit_row(
    client: TestClient, make_key, committed, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, key = make_key()
    before = audit_rows(committed)

    def fail(*args: object, **kwargs: object) -> None:
        raise RuntimeError("audit failed")

    monkeypatch.setattr(audit, "record", fail)
    response = client.post("/keys", headers=bearer(key), json={"name": "x", "role": "reader"})
    assert response.status_code == 500
    with committed() as session:
        assert session.scalars(select(ApiKey.name)).all() == ["test operator"]
    assert audit_rows(committed) == before


def test_list_keys(client: TestClient, make_key) -> None:
    now = datetime.now(UTC)
    first, key = make_key(name="first")
    second, _ = make_key(ApiKeyRole.READER, name="second", revoked_at=now)
    third, _ = make_key(ApiKeyRole.SUBMITTER, name="third", expires_at=now - HOUR)

    response = client.get("/keys", headers=bearer(key))
    listed = response.json()["keys"]
    assert [(row["id"], row["name"], row["role"]) for row in listed] == [
        (first.id, "first", "operator"),
        (second.id, "second", "reader"),
        (third.id, "third", "submitter"),
    ]
    assert set(listed[0]) == {
        "id", "name", "prefix", "role", "created_at", "expires_at", "revoked_at",
    }  # fmt: skip
    assert listed[1]["revoked_at"] is not None and listed[2]["expires_at"] is not None
    for row in (first, second, third):
        assert row.key_hash not in response.text
    assert key not in response.text

    def ids(query: str) -> list[int]:
        return [
            row["id"] for row in client.get(f"/keys?{query}", headers=bearer(key)).json()["keys"]
        ]

    assert ids("limit=2") == [first.id, second.id]
    assert ids(f"limit=2&after={second.id}") == [third.id]
    assert client.get("/keys?limit=501", headers=bearer(key)).status_code == 422


def test_revoke_key(client: TestClient, make_key, committed) -> None:
    operator, operator_key = make_key()
    target, target_key = make_key(ApiKeyRole.READER)
    assert client.get("/keys", headers=bearer(target_key)).status_code == 403

    response = client.post(f"/keys/{target.id}/revoke", headers=bearer(operator_key))
    assert response.status_code == 200
    first = response.json()
    assert first["id"] == target.id and first["revoked_at"] is not None
    assert "key" not in first
    assert client.get("/keys", headers=bearer(target_key)).status_code == 401
    revocations = [row for row in audit_rows(committed) if row[1] == "api_key.revoke"]
    assert revocations == [(operator.prefix, "api_key.revoke", target.id)]

    # Again: succeeds, changes nothing, and is not audited again.
    again = client.post(f"/keys/{target.id}/revoke", headers=bearer(operator_key))
    assert (again.status_code, again.json()) == (200, first)
    assert [row for row in audit_rows(committed) if row[1] == "api_key.revoke"] == revocations

    missing = client.post("/keys/999999999/revoke", headers=bearer(operator_key))
    assert (missing.status_code, missing.json()) == (
        404,
        {"error": {"code": "not_found", "message": "Key not found."}},
    )


# Jobs


def test_get_job(client: TestClient, make_key, committed) -> None:
    _, key = make_key(ApiKeyRole.SUBMITTER)
    with committed() as session:
        job = Job(
            kind=JobKind.EXTRACTION,
            state=JobState.FAILED,
            attempts=2,
            error="model call timed out",
            run_metadata={"model": "internal"},
            payload={"internal": True},
            created_by_key_prefix="ltdb_feedfeed",
            started_at=datetime.now(UTC),
            heartbeat_at=datetime.now(UTC),
        )
        session.add(job)
        session.commit()

    response = client.get(f"/jobs/{job.id}", headers=bearer(key))
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {
        "id", "kind", "state", "report_id", "attack_version", "campaign_id", "feed_item_id", "import_summary", "attempts",
            "error",
        "created_at", "run_after", "started_at", "heartbeat_at", "finished_at",
    }  # fmt: skip
    assert (body["id"], body["kind"], body["state"]) == (job.id, "extraction", "failed")
    assert (body["attempts"], body["error"]) == (2, "model call timed out")
    assert (body["report_id"], body["finished_at"]) == (None, None)

    missing = client.get("/jobs/999999999", headers=bearer(key))
    assert (missing.status_code, missing.json()) == (
        404,
        {"error": {"code": "not_found", "message": "Job not found."}},
    )
