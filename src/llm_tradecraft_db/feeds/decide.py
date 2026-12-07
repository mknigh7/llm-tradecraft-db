"""What becomes of an article once the model has judged it (design 6.12).

A pure function: the decision is made in code from the verdict, the feed's
policy and the settings, so a page can at most push one report into the
ordinary pipeline.
"""

from llm_tradecraft_db.config import Settings
from llm_tradecraft_db.db.enums import Confidence, FeedDecision
from llm_tradecraft_db.feeds.verdict import ArticleKind, Scope, Verdict

_CONFIDENCE = {Confidence.LOW: 0, Confidence.MEDIUM: 1, Confidence.HIGH: 2}


def decide(
    verdict: Verdict | None,
    *,
    refused: bool,
    feed_auto_confirm: bool,
    markdown_characters: int,
    settings: Settings,
) -> FeedDecision:
    """`auto`, `review` or `reject`.

    `auto` needs everything at once: an in-scope verdict of enough
    confidence on something that is not a summary of others' work, a text
    long enough to be an article, and both switches on, the one for all
    feeds and the feed's own. An aggregator's own switch is never on.
    """
    if refused or verdict is None:
        return FeedDecision.REVIEW
    if verdict.scope == Scope.OUT_OF_SCOPE:
        return FeedDecision.REJECT
    confident = (
        _CONFIDENCE[verdict.confidence] >= _CONFIDENCE[settings.feed_auto_confirm_min_confidence]
    )
    if (
        verdict.scope == Scope.IN_SCOPE
        and confident
        and verdict.article_kind != ArticleKind.NEWS_SUMMARY
        and settings.feed_auto_confirm
        and feed_auto_confirm
        and markdown_characters >= settings.feed_auto_min_markdown_characters
    ):
        return FeedDecision.AUTO
    return FeedDecision.REVIEW
