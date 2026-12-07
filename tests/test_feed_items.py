"""`feeds submit`, `feeds retriage`, `feeds show` and `feeds items`: what an
operator does with one feed item (design 6.12)."""

from datetime import UTC, datetime

import pytest
from feeds import Page, add_feed, add_item, get_item, jobs, run_jobs, tick, verdict
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker
from test_ingest_convert import ARTICLE

from llm_tradecraft_db import cli
from llm_tradecraft_db.db.enums import FeedDecision, FeedItemState, JobKind, ReportState
from llm_tradecraft_db.db.models import AuditLog, Feed, Report
from llm_tradecraft_db.jobs.failures import FailureCode, error_text

LINK = "https://vendor.example/blog/a"
FINAL = "https://vendor.example/final"

Committed = sessionmaker[Session]


@pytest.fixture
def admin(committed: Committed, capsys):
    """Run the admin command with real commits; returns its exit code and output."""

    def run(*argv: str) -> tuple[int, str, str]:
        code = cli.main(argv, session_factory=committed)
        captured = capsys.readouterr()
        return code, captured.out, captured.err

    return run


def feed(committed: Committed) -> int:
    """The one feed of these tests, which is never due."""
    with committed() as session:
        found = session.scalar(select(Feed.id).where(Feed.name == "Vendor"))
    if found is not None:
        return found
    return add_feed(committed, next_poll_at=datetime(2100, 1, 1, tzinfo=UTC))


def item_in(committed: Committed, state: FeedItemState, guid: str = "a", **columns) -> int:
    """An item that is in a given state."""
    return add_item(
        committed,
        feed(committed),
        guid,
        link=f"https://vendor.example/blog/{guid}",
        title=f"Item {guid}",
        state=state,
        **columns,
    )


def reports(committed: Committed) -> list[Report]:
    with committed() as session:
        return list(session.scalars(select(Report).order_by(Report.id)))


def snapshot(committed: Committed, item_id: int) -> tuple:
    item = get_item(committed, item_id)
    return (item.state, item.decision, item.report_id, item.triage_job_id, item.error)


def test_submit_makes_a_report_of_an_out_of_scope_item(
    committed: Committed, admin, web, feed_settings
) -> None:
    item_id = item_in(
        committed,
        FeedItemState.OUT_OF_SCOPE,
        decision=FeedDecision.REJECT,
        verdict=verdict(scope="out_of_scope"),
    )
    code, out, err = admin("feeds", "submit", str(item_id))
    assert (code, err) == (0, "")
    (report,) = reports(committed)
    assert f"report {report.id}" in out
    assert (report.source_url, report.normalized_source_url) == (LINK, LINK)
    assert (report.state, report.review_mode) == (ReportState.INGESTING, "operator")
    assert report.created_by_key_prefix == "admin-cli"
    (job,) = jobs(committed, JobKind.INGEST)
    assert (job.state, job.report_id, job.created_by_key_prefix) == (
        "queued",
        report.id,
        "admin-cli",
    )
    item = get_item(committed, item_id)
    assert (item.state, item.decision, item.report_id) == ("ingested", "operator", report.id)
    # What the model said of it stays on the item.
    assert item.verdict["scope"] == "out_of_scope"
    with committed() as session:
        rows = [
            (row.key_prefix, row.action, row.target_id, row.detail)
            for row in session.scalars(select(AuditLog).order_by(AuditLog.id))
        ]
    assert rows == [
        (
            "admin-cli",
            "report.feed_submit",
            report.id,
            {"feed_item_id": item_id, "job_id": job.id},
        ),
        (
            "admin-cli",
            "feed_item.submit",
            item_id,
            {"was": "out_of_scope", "report_id": report.id, "duplicate": False},
        ),
    ]
    web.pages[LINK] = Page(ARTICLE.encode(), "text/html", FINAL)
    assert run_jobs(committed) == [JobKind.INGEST]
    (report,) = reports(committed)
    assert (report.state, report.review_mode) == (ReportState.AWAITING_REVIEW, "operator")
    assert (report.final_url, report.normalized_url) == (FINAL, FINAL)


def test_submit_of_an_item_whose_article_is_a_report_makes_it_a_duplicate(
    committed: Committed, admin, feed_settings
) -> None:
    item_id = item_in(committed, FeedItemState.FAILED, error=error_text(FailureCode.FETCH_STATUS))
    with committed() as session:
        existing = Report(source_url=LINK + "?utm_source=x", normalized_source_url=LINK)
        session.add(existing)
        session.commit()
    code, out, err = admin("feeds", "submit", str(item_id))
    assert (code, err) == (0, "")
    assert f"report {existing.id}" in out and "duplicate" in out
    item = get_item(committed, item_id)
    assert (item.state, item.report_id, item.error) == ("duplicate", existing.id, None)
    assert [report.id for report in reports(committed)] == [existing.id]
    assert jobs(committed) == []


def test_submit_refuses_an_item_that_is_not_settled(
    committed: Committed, admin, feed_settings
) -> None:
    with committed() as session:
        report = Report(source_url="https://other.example/x")
        session.add(report)
        session.commit()
    refused = [
        item_in(committed, FeedItemState.NEW, "a"),
        item_in(committed, FeedItemState.TRIAGING, "b"),
        item_in(committed, FeedItemState.INGESTED, "c", report_id=report.id),
        item_in(committed, FeedItemState.FAILED, "d", report_id=report.id),
    ]
    before = [snapshot(committed, item_id) for item_id in refused]
    for item_id in refused:
        code, out, err = admin("feeds", "submit", str(item_id))
        assert (code, out) == (1, "") and err.startswith("error: Only a failed"), item_id
    code, _, err = admin("feeds", "submit", "999999")
    assert code == 1 and "999999" in err
    assert [snapshot(committed, item_id) for item_id in refused] == before
    assert len(reports(committed)) == 1
    assert jobs(committed) == []


def test_retriage_queues_a_new_job_for_a_failed_item(
    committed: Committed, admin, feed_settings
) -> None:
    item_id = item_in(committed, FeedItemState.FAILED, error=error_text(FailureCode.FETCH_STATUS))
    code, out, err = admin("feeds", "retriage", str(item_id))
    assert (code, err) == (0, "")
    (job,) = jobs(committed, JobKind.FEED_TRIAGE)
    assert f"job {job.id}" in out
    item = get_item(committed, item_id)
    assert (item.state, item.triage_job_id, item.error) == ("triaging", job.id, None)
    assert (job.state, job.created_by_key_prefix) == ("queued", "admin-cli")
    code, _, err = admin("feeds", "retriage", str(item_id))
    assert code == 1 and "triaging" in err
    assert admin("feeds", "retriage", "999999")[0] == 1


def test_show_prints_an_item_and_its_verdict(
    committed: Committed, admin, web, model, feed_settings
) -> None:
    item_id = add_item(committed, feed(committed), "a", link=LINK, title="Item a")
    web.pages[LINK] = Page(ARTICLE.encode(), "text/html", FINAL)
    model.answers.append(
        verdict(
            scope="borderline",
            confidence="medium",
            article_kind="incident_report",
            reasons=["Names techniques, little procedure."],
            summary="An intrusion with a web shell.",
        )
    )
    tick(committed)
    run_jobs(committed)
    (report,) = reports(committed)
    code, out, err = admin("feeds", "show", str(item_id))
    assert (code, err) == (0, "")
    for line in (
        f"Item {item_id} of Vendor: Item a",
        f"link: {LINK}",
        "state: ingested",
        "decision: review",
        f"report: {report.id}",
        "verdict: borderline, confidence medium",
        "kind: incident_report",
        "summary: An intrusion with a web shell.",
        "reason: Names techniques, little procedure.",
    ):
        assert line in out.splitlines(), line
    code, _, err = admin("feeds", "show", "999999")
    assert code == 1 and "999999" in err


def test_items_can_be_listed_by_decision(committed: Committed, admin, feed_settings) -> None:
    with committed() as session:
        report = Report(source_url=LINK, normalized_source_url=LINK)
        session.add(report)
        session.commit()
    item_in(
        committed,
        FeedItemState.INGESTED,
        "a",
        decision=FeedDecision.REVIEW,
        report_id=report.id,
    )
    item_in(committed, FeedItemState.OUT_OF_SCOPE, "b", decision=FeedDecision.REJECT)
    code, out, _ = admin("feeds", "items", "--decision", "review")
    assert code == 0
    (line,) = out.splitlines()
    assert "Item a" in line and "review" in line and f"report {report.id}" in line
    code, out, _ = admin("feeds", "items")
    assert len(out.splitlines()) == 2
