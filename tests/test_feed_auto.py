"""The automatic path (design 6.12): an in-scope article of a feed that
allows it reaches `ready` with no human step, and everything that says
"review" keeps it waiting for an operator."""

from datetime import UTC, datetime

import pytest
import test_enrich
from conftest import bearer
from fastapi.testclient import TestClient
from feeds import (
    Page,
    add_feed,
    add_item,
    get_item,
    items,
    jobs,
    run_jobs,
    run_one,
    tick,
    verdict,
)
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker
from test_enrich import EVIDENCE, MAPPINGS, png
from test_ingest_convert import ARTICLE

from llm_tradecraft_db.db.enums import JobKind, ReportState
from llm_tradecraft_db.db.models import AuditLog, Blob, Feed, Figure, Job, Report
from llm_tradecraft_db.ingest import job as ingest_job
from llm_tradecraft_db.ingest.convert import Converted
from llm_tradecraft_db.jobs import queue
from llm_tradecraft_db.jobs.failures import FailureCode, error_text
from llm_tradecraft_db.llm import client as model_client

# The ATT&CK release the mapping stage needs.
release = test_enrich.release

FEED_URL = "https://vendor.example/feed.xml"
LINK = "https://vendor.example/blog/a"
FINAL = "https://vendor.example/final"
# Where the two pictures of ARTICLE are, once their addresses are absolute.
FIRST = "https://vendor.example/blog/post/images/tree.png"
SECOND = "https://vendor.example/cdn/image?id=42"
NO_PICTURES = "\n".join(line for line in ARTICLE.split("\n") if "<img" not in line)
DESCRIBED = {"description": "A process tree.", "text": "cmd.exe"}
AFTER_EXTRACTION = [
    JobKind.NORMALIZATION,
    JobKind.TECHNIQUE_MAPPING,
    JobKind.ATTRIBUTION,
    JobKind.TARGETING,
    JobKind.ENTITY_RESOLUTION,
    JobKind.INDEXING,
    JobKind.QUALITY_SCORING,
]

Committed = sessionmaker[Session]


@pytest.fixture(autouse=True)
def short_articles_count(feed_settings) -> None:
    """ARTICLE is shorter than the default minimum for an automatic confirmation."""
    feed_settings(feed_auto_min_markdown_characters=200)


def article(
    committed: Committed,
    web,
    *,
    body: str = ARTICLE,
    sides: tuple[int, int] = (300, 100),
    **feed: object,
) -> int:
    """A feed that confirms automatically, with one new item whose article
    and pictures are served."""
    feed.setdefault("auto_confirm", True)
    feed_id = add_feed(committed, next_poll_at=datetime(2100, 1, 1, tzinfo=UTC), **feed)
    web.pages[LINK] = Page(body.encode(), "text/html; charset=utf-8", FINAL)
    for address, side in zip((FIRST, SECOND), sides, strict=True):
        web.pages[address] = Page(png(side, side + 10), "image/png")
    return add_item(committed, feed_id, "a", link=LINK, title="Item a")


def triage(committed: Committed) -> list[JobKind]:
    tick(committed)
    return run_jobs(committed)


def the_report(committed: Committed) -> Report:
    with committed() as session:
        return session.scalars(select(Report)).one()


def figures(committed: Committed) -> list[tuple]:
    with committed() as session:
        return [
            (figure.width, figure.relevance, figure.relevance_source, figure.description)
            for figure in session.scalars(select(Figure).order_by(Figure.ordinal))
        ]


def report_jobs(committed: Committed, report_id: int) -> list[Job]:
    with committed() as session:
        return list(session.scalars(select(Job).where(Job.report_id == report_id).order_by(Job.id)))


def waits_for_review(committed: Committed, item_id: int) -> Report:
    """The article became a report that an operator has to confirm."""
    report = the_report(committed)
    assert (report.state, report.review_mode) == (ReportState.AWAITING_REVIEW, "operator")
    with committed() as session:
        assert session.get(Report, report.id).confirmed_markdown is None
    assert report_jobs(committed, report.id) == []
    item = get_item(committed, item_id)
    assert (item.state, item.decision, item.report_id) == ("ingested", "review", report.id)
    (job,) = jobs(committed, JobKind.FEED_TRIAGE)
    assert (job.state, job.error) == ("succeeded", None)
    return report


def test_an_in_scope_article_goes_from_the_feed_to_ready_with_no_human_step(
    committed: Committed, web, model, release, feed_settings
) -> None:
    feed_id = add_feed(committed, url=FEED_URL, auto_confirm=True)
    web.pages[FEED_URL] = Page(
        b'<rss version="2.0"><channel><item><title>Item a</title>'
        b"<link>https://vendor.example/blog/a</link><guid>a</guid></item></channel></rss>",
        "application/rss+xml",
    )
    web.pages[LINK] = Page(ARTICLE.encode(), "text/html; charset=utf-8", FINAL)
    web.pages[FIRST] = Page(png(300, 300), "image/png")
    web.pages[SECOND] = Page(png(100, 100), "image/png")
    model.answers += [verdict(), DESCRIBED, EVIDENCE, MAPPINGS]

    ran = triage(committed) + triage(committed)
    assert ran == [
        JobKind.FEED_POLL,
        JobKind.FEED_TRIAGE,
        JobKind.FIGURE_CAPTURE,
        JobKind.FIGURE_ENRICHMENT,
        JobKind.EXTRACTION,
        *AFTER_EXTRACTION,
    ]
    report = the_report(committed)
    assert (report.state, report.review_mode) == (ReportState.READY, "automatic")
    assert (report.created_by_key_prefix, report.active_extraction_id is not None) == (
        "feed-intake",
        True,
    )
    assert figures(committed) == [
        (300, "relevant", "heuristic", "A process tree."),
        (100, "irrelevant", "heuristic", None),
    ]
    made = report_jobs(committed, report.id)
    assert [job.kind for job in made] == [
        JobKind.FIGURE_CAPTURE,
        JobKind.FIGURE_ENRICHMENT,
        JobKind.EXTRACTION,
        *AFTER_EXTRACTION,
    ]
    assert {job.state for job in made} == {"succeeded"}
    assert {job.created_by_key_prefix for job in jobs(committed)} == {"feed-intake"}
    with committed() as session:
        rows = session.scalars(
            select(AuditLog)
            .where(AuditLog.target_type == "report", AuditLog.target_id == report.id)
            .order_by(AuditLog.id)
        ).all()
        assert [row.action for row in rows] == [
            "report.confirm",
            "report.feed_ingest",
            "report.figures.auto",
        ]
        assert {row.key_prefix for row in rows} == {"feed-intake"}
        assert rows[1].detail["decision"] == "auto"
        assert rows[2].detail == {"figures": 2, "relevant": 1}
    (item,) = items(committed, feed_id)
    assert (item.state, item.decision, item.report_id, item.error) == (
        "ingested",
        "auto",
        report.id,
        None,
    )
    # One model call for the one figure that was kept.
    assert len(model.calls) == 4


def test_an_article_with_no_picture_needs_no_figure_stage(
    committed: Committed, web, model, release, feed_settings
) -> None:
    article(committed, web, body=NO_PICTURES)
    model.answers += [verdict(), EVIDENCE, MAPPINGS]
    assert triage(committed) == [
        JobKind.FEED_TRIAGE,
        JobKind.FIGURE_CAPTURE,
        JobKind.EXTRACTION,
        *AFTER_EXTRACTION,
    ]
    report = the_report(committed)
    assert (report.state, report.review_mode) == (ReportState.READY, "automatic")
    assert figures(committed) == []


def test_pictures_under_the_minimum_side_are_left_out(
    committed: Committed, web, model, release, feed_settings
) -> None:
    article(committed, web, sides=(100, 150))
    model.answers += [verdict(), EVIDENCE, MAPPINGS]
    ran = triage(committed)
    assert JobKind.FIGURE_ENRICHMENT not in ran and ran[-1] == JobKind.QUALITY_SCORING
    assert the_report(committed).state == ReportState.READY
    assert figures(committed) == [
        (100, "irrelevant", "heuristic", None),
        (150, "irrelevant", "heuristic", None),
    ]


def test_too_many_figures_wait_for_an_operators_selection(
    committed: Committed, web, model, release, feed_settings, client: TestClient, make_key
) -> None:
    article(committed, web, sides=(300, 400))
    feed_settings(feed_auto_max_figures=1)
    model.answers += [verdict(), DESCRIBED, EVIDENCE, MAPPINGS]
    assert triage(committed) == [JobKind.FEED_TRIAGE, JobKind.FIGURE_CAPTURE]
    report = the_report(committed)
    assert (report.state, report.review_mode) == (
        ReportState.AWAITING_FIGURE_SELECTION,
        "automatic",
    )
    # As an operator's report has them: nothing decided for it.
    assert figures(committed) == [
        (300, "undecided", None, None),
        (400, "undecided", None, None),
    ]
    operator = bearer(make_key()[1])
    for ordinal, relevance in ((1, "relevant"), (2, "irrelevant")):
        decided = client.put(
            f"/reports/{report.id}/figures/{ordinal}",
            headers=operator,
            json={"relevance": relevance},
        )
        assert decided.status_code == 200
    confirmed = client.post(f"/reports/{report.id}/figures/confirm", headers=operator)
    assert confirmed.status_code == 202
    assert run_jobs(committed) == [
        JobKind.FIGURE_ENRICHMENT,
        JobKind.EXTRACTION,
        *AFTER_EXTRACTION,
    ]
    assert the_report(committed).state == ReportState.READY


def test_a_text_that_breaks_the_rules_waits_for_review(
    committed: Committed, web, model, feed_settings, monkeypatch
) -> None:
    item_id = article(committed, web)
    # A form feed, as a draft with one is refused when an operator saves it.
    broken = Converted(markdown="first line\nsecond\x0cline\n" * 20, converter="test")
    monkeypatch.setattr(ingest_job, "convert", lambda *arguments, **options: broken)
    model.answers.append(verdict())
    assert triage(committed) == [JobKind.FEED_TRIAGE]
    report = waits_for_review(committed, item_id)
    assert report.draft_revision == 1
    assert get_item(committed, item_id).error == error_text(FailureCode.AUTO_CONFIRM_TEXT)
    (job,) = jobs(committed, JobKind.FEED_TRIAGE)
    assert job.run_metadata["auto_confirm_failed"] == "auto_confirm_text"
    assert job.run_metadata["decision"] == "review"
    with committed() as session:
        actions = session.scalars(select(AuditLog.action).order_by(AuditLog.id)).all()
    assert actions == ["report.feed_ingest"]


def test_with_the_review_queue_off_an_in_scope_article_is_still_confirmed(
    committed: Committed, web, model, feed_settings
) -> None:
    item_id = article(committed, web, body=NO_PICTURES)
    feed_settings(feed_review_queue=False)
    model.answers.append(verdict())
    tick(committed)
    assert run_one(committed) == JobKind.FEED_TRIAGE
    report = the_report(committed)
    assert (report.state, report.review_mode) == (ReportState.CAPTURING_FIGURES, "automatic")
    item = get_item(committed, item_id)
    assert (item.state, item.decision, item.error) == ("ingested", "auto", None)


def test_with_the_review_queue_off_a_text_that_breaks_the_rules_leaves_no_report(
    committed: Committed, web, model, feed_settings, monkeypatch
) -> None:
    item_id = article(committed, web)
    feed_settings(feed_review_queue=False)
    broken = Converted(markdown="first line\nsecond\x0cline\n" * 20, converter="test")
    monkeypatch.setattr(ingest_job, "convert", lambda *arguments, **options: broken)
    model.answers.append(verdict())
    assert triage(committed) == [JobKind.FEED_TRIAGE]
    item = get_item(committed, item_id)
    assert (item.state, item.decision, item.report_id) == ("out_of_scope", "reject", None)
    assert item.error == error_text(FailureCode.REVIEW_QUEUE_OFF)
    # What the model said and what it cost are on the item all the same.
    assert (item.verdict, item.input_tokens) == (verdict(), 100)
    with committed() as session:
        assert session.scalars(select(Report)).all() == []
        assert session.scalars(select(Blob)).all() == []
        assert session.scalars(select(AuditLog)).all() == []
    (job,) = jobs(committed, JobKind.FEED_TRIAGE)
    assert (job.state, job.error) == ("succeeded", None)
    assert job.run_metadata["auto_confirm_failed"] == "auto_confirm_text"
    assert job.run_metadata["left_out"] == "review_queue_off"


def test_a_confirmation_that_conflicts_waits_for_review(
    committed: Committed, web, model, feed_settings, monkeypatch
) -> None:
    item_id = article(committed, web)
    enqueue = queue.enqueue

    def no_capture(session: Session, *, kind: JobKind, **arguments):
        if kind == JobKind.FIGURE_CAPTURE:
            raise queue.ActiveJobExists
        return enqueue(session, kind=kind, **arguments)

    model.answers.append(verdict())
    tick(committed)
    monkeypatch.setattr(queue, "enqueue", no_capture)
    assert run_jobs(committed) == [JobKind.FEED_TRIAGE]
    waits_for_review(committed, item_id)
    assert get_item(committed, item_id).error == error_text(FailureCode.AUTO_CONFIRM_CONFLICT)


def test_automatic_confirmation_switched_off_for_all_feeds(
    committed: Committed, web, model, feed_settings
) -> None:
    item_id = article(committed, web)
    feed_settings(feed_auto_confirm=False)
    model.answers.append(verdict())
    assert triage(committed) == [JobKind.FEED_TRIAGE]
    waits_for_review(committed, item_id)
    assert get_item(committed, item_id).error is None


def test_a_feed_that_does_not_confirm_automatically(
    committed: Committed, web, model, feed_settings
) -> None:
    item_id = article(committed, web, auto_confirm=False)
    model.answers.append(verdict())
    assert triage(committed) == [JobKind.FEED_TRIAGE]
    waits_for_review(committed, item_id)


def test_the_feeds_policy_is_read_when_the_decision_is_made(
    committed: Committed, web, model, feed_settings, monkeypatch
) -> None:
    item_id = article(committed, web)
    answering = model_client.complete

    def switch_off_then_answer(**call):
        with committed() as session:
            session.scalars(select(Feed)).one().auto_confirm = False
            session.commit()
        return answering(**call)

    monkeypatch.setattr(model_client, "complete", switch_off_then_answer)
    model.answers.append(verdict())
    assert triage(committed) == [JobKind.FEED_TRIAGE]
    waits_for_review(committed, item_id)


def test_a_news_summary_is_not_confirmed_automatically(
    committed: Committed, web, model, feed_settings
) -> None:
    item_id = article(committed, web)
    model.answers.append(verdict(article_kind="news_summary"))
    assert triage(committed) == [JobKind.FEED_TRIAGE]
    waits_for_review(committed, item_id)


def test_an_operators_report_still_has_its_figures_chosen_by_an_operator(
    committed: Committed, web, model, feed_settings, client: TestClient, make_key
) -> None:
    web.pages[LINK] = Page(ARTICLE.encode(), "text/html; charset=utf-8", FINAL)
    web.pages[FIRST] = Page(png(300, 300), "image/png")
    web.pages[SECOND] = Page(png(100, 100), "image/png")
    operator = bearer(make_key()[1])
    report_id = client.post("/reports/url", headers=operator, json={"url": LINK}).json()["report"][
        "id"
    ]
    assert run_one(committed) == JobKind.INGEST
    confirmed = client.post(f"/reports/{report_id}/confirm", headers=operator, json={"revision": 1})
    assert confirmed.status_code == 202
    assert run_jobs(committed) == [JobKind.FIGURE_CAPTURE]
    report = the_report(committed)
    assert (report.state, report.review_mode) == (
        ReportState.AWAITING_FIGURE_SELECTION,
        "operator",
    )
    assert figures(committed) == [
        (300, "undecided", None, None),
        (100, "undecided", None, None),
    ]
    with committed() as session:
        actions = session.scalars(select(AuditLog.action)).all()
    assert "report.figures.auto" not in actions
