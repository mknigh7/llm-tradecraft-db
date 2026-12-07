"""`feeds/decide.py`: the whole truth table of what becomes of an article."""

import pytest

from llm_tradecraft_db.config import Settings
from llm_tradecraft_db.db.enums import FeedDecision
from llm_tradecraft_db.feeds.decide import decide
from llm_tradecraft_db.feeds.verdict import Verdict

MINIMUM = 2000


def decided(
    *,
    refused: bool = False,
    feed_auto_confirm: bool = True,
    characters: int = MINIMUM,
    settings: dict | None = None,
    **verdict: str,
) -> FeedDecision:
    fields = {
        "scope": "in_scope",
        "confidence": "high",
        "article_kind": "primary_research",
        "reasons": ["It shows command lines."],
        "summary": "A loader.",
        "behaviors": [],
        "names": [],
        **verdict,
    }
    configured = Settings(
        **{
            "feed_auto_confirm": True,
            "feed_auto_confirm_min_confidence": "high",
            "feed_auto_min_markdown_characters": MINIMUM,
            **(settings or {}),
        }
    )
    return decide(
        None if refused else Verdict.model_validate(fields),
        refused=refused,
        feed_auto_confirm=feed_auto_confirm,
        markdown_characters=characters,
        settings=configured,
    )


@pytest.mark.parametrize(
    ("row", "expected"),
    [
        ({}, "auto"),
        ({"article_kind": "incident_report"}, "auto"),
        ({"refused": True}, "review"),
        ({"scope": "out_of_scope"}, "reject"),
        ({"scope": "borderline"}, "review"),
        ({"confidence": "medium"}, "review"),
        ({"characters": MINIMUM - 1}, "review"),
        ({"settings": {"feed_auto_confirm": False}}, "review"),
        ({"feed_auto_confirm": False}, "review"),
        ({"article_kind": "news_summary"}, "review"),
        ({"article_kind": "news_summary", "scope": "out_of_scope"}, "reject"),
    ],
    ids=[
        "the-defaults",
        "an-incident-report",
        "the-model-refused",
        "out-of-scope",
        "borderline",
        "medium-confidence",
        "one-character-short",
        "automatic-confirmation-off",
        "the-feeds-own-switch-off",
        "a-news-summary",
        "a-news-summary-out-of-scope",
    ],
)
def test_decide(row: dict, expected: str) -> None:
    assert decided(**row) == FeedDecision(expected)


def test_a_lower_bar_for_confidence_can_be_configured() -> None:
    lower = {"feed_auto_confirm_min_confidence": "medium"}
    assert decided(confidence="medium", settings=lower) == FeedDecision.AUTO
    assert decided(confidence="low", settings=lower) == FeedDecision.REVIEW


def test_out_of_scope_is_rejected_whatever_else_holds() -> None:
    assert decided(scope="out_of_scope", confidence="low", characters=0) == FeedDecision.REJECT
    assert decided(scope="out_of_scope", feed_auto_confirm=False) == FeedDecision.REJECT
