"""The feeds that are read for articles, and the items they showed (design 6.12)."""

from dataclasses import asdict
from datetime import UTC, date, datetime
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import APIRouter, Query, Request, Response
from pydantic import AfterValidator, BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from llm_tradecraft_db.api import errors
from llm_tradecraft_db.api.deps import (
    MAX_ID,
    ROLE_RANK,
    BoundedBodyRoute,
    Operator,
    Principal,
    Reader,
    RowId,
    SessionDep,
)
from llm_tradecraft_db.api.params import PAGE_SIZE, Limit
from llm_tradecraft_db.api.routes.jobs import JobOut
from llm_tradecraft_db.db.enums import (
    ApiKeyRole,
    FeedDecision,
    FeedItemState,
    FeedKind,
    ReportState,
    ReviewMode,
)
from llm_tradecraft_db.db.models import Feed, FeedItem, Job, Report
from llm_tradecraft_db.feeds import admin, check, stats
from llm_tradecraft_db.feeds import items as feed_items
from llm_tradecraft_db.feeds.parse import FeedError
from llm_tradecraft_db.feeds.verdict import Verdict, stored_verdict
from llm_tradecraft_db.ingest.fetch import MAX_URL_LENGTH
from llm_tradecraft_db.jobs import queue
from llm_tradecraft_db.jobs.failures import MESSAGES, FailureCode, JobFailure

router = APIRouter(
    tags=["feeds"],
    route_class=BoundedBodyRoute,
    responses=errors.responses(401, 403, 422, 429),
)

# How long a write waits for a feed's row. A worker holds it for the moment
# in which it stores what a poll found.
LOCK_WAIT_SECONDS = 5.0
# How long a check of an address may take to transfer the feed. A job that
# reads a feed has longer; a person is waiting for this one.
CHECK_SECONDS = 20.0
# How many of a checked feed's entries are shown.
CHECK_ENTRIES = 20
MAX_WEEKS = 53
# Feed items are listed by their date, which no ID can page through, so
# they are paged by position: `offset`, which has no limit of its own.


class FeedOut(BaseModel):
    """A feed, how it is read, and how its last read went."""

    id: int
    name: str
    host: str = Field(description="The host name of the feed's address.")
    url: str | None = Field(
        description="The feed's address. Null unless the key is an operator's: an "
        "address can carry a subscriber's token."
    )
    kind: FeedKind
    enabled: bool = Field(description="False: the feed is not read.")
    auto_confirm: bool = Field(
        description="Whether an article of this feed that is in scope may become a "
        "ready report with no review. Never true for an aggregator."
    )
    poll_minutes: int = Field(description="The feed is read this often.")
    backfill_limit: int = Field(
        description="Of the entries the first read finds, how many of the newest are judged."
    )
    notes: str | None
    next_poll_at: datetime | None = Field(
        description="When the feed is due to be read next. Null for a feed never read, "
        "which is due at once."
    )
    last_polled_at: datetime | None
    last_success_at: datetime | None
    last_error: str | None = Field(
        description="Why the last read failed: a failure code and its fixed message. "
        "Null after a read that worked."
    )
    consecutive_failures: int = Field(description="Reads that failed since the last that worked.")
    created_at: datetime
    items: int = Field(description="Articles the feed has shown, whatever became of them.")
    last_item_at: datetime | None = Field(
        description="When a read of the feed last found an entry it had not shown "
        "before. Null for a feed that has shown none."
    )


class IntakeOut(BaseModel):
    """The service's settings that every feed stands under."""

    feeds_enabled: bool = Field(
        description="False: no feed is read, whatever its own switch says (FEEDS_ENABLED)."
    )
    auto_confirm: bool = Field(
        description="False: no article is confirmed automatically, whatever a feed "
        "allows (FEED_AUTO_CONFIRM)."
    )
    review_queue: bool = Field(
        description="False: an article that would wait for review makes no report "
        "(FEED_REVIEW_QUEUE)."
    )


class FeedList(BaseModel):
    intake: IntakeOut
    feeds: list[FeedOut]


class FeedIn(admin.FeedSpec):
    """A feed to read. An aggregator cannot have `auto_confirm`."""


class FeedPatch(BaseModel):
    """Fields left out are not changed. `notes` given as null is cleared."""

    model_config = ConfigDict(extra="forbid")

    enabled: bool | None = None
    auto_confirm: bool | None = None
    poll_minutes: Annotated[int | None, Field(ge=1, le=admin.MAX_POLL_MINUTES)] = None
    backfill_limit: Annotated[int | None, Field(ge=0, le=admin.MAX_BACKFILL)] = None
    notes: Annotated[str | None, Field(max_length=admin.MAX_NOTES)] = None


class CheckIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    url: Annotated[
        str, Field(min_length=1, max_length=MAX_URL_LENGTH), AfterValidator(admin.fetchable)
    ]


class CheckFailure(BaseModel):
    code: FailureCode
    message: str = Field(description="The fixed message of the code.")


class CheckEntry(BaseModel):
    title: str | None
    link: str
    published_at: datetime | None


class FeedCheck(BaseModel):
    """What reading the address found. Nothing of it is stored."""

    failure: CheckFailure | None = Field(
        description="Why the address could not be read as a feed. Null when it could; "
        "the other fields then describe the feed."
    )
    entries: int = Field(
        description="Entries the feed holds that could become items. A feed is read to "
        "its 500th entry, as a poll reads it: of a longer one, the counts and the dates "
        "are of those 500."
    )
    left_out: int = Field(description="Entries with no link this service would fetch.")
    dated: int = Field(description="Of `entries`, those with a date that could be read.")
    oldest_published_at: datetime | None = Field(description="Of all the dated entries.")
    newest_published_at: datetime | None
    newest: list[CheckEntry] = Field(
        description="The first entries, newest first and those without a date last; "
        f"at most {CHECK_ENTRIES}."
    )


class WeekOut(BaseModel):
    """One feed's items of one week, by what became of them. `reports`,
    `out_of_scope`, `duplicate`, `skipped`, `failed` and `waiting` add up
    to `items`."""

    model_config = ConfigDict(from_attributes=True)

    week: date = Field(description="The week's Monday. A week starts at 00:00 UTC.")
    items: int = Field(description="Items the feed found in the week.")
    reports: int = Field(description="Items that made a report.")
    auto: int = Field(description="Of `reports`: confirmed automatically.")
    review: int = Field(description="Of `reports`: sent to an operator's review.")
    operator: int = Field(description="Of `reports`: made by an operator from a settled item.")
    out_of_scope: int
    duplicate: int = Field(description="Items whose article was a report already.")
    skipped: int = Field(description="Older than the feed's backfill limit; never judged.")
    failed: int
    waiting: int = Field(description="Not judged yet, or being judged.")
    input_tokens: int = Field(description="Tokens the triage model read for the week's items.")
    output_tokens: int


class FeedWeeks(BaseModel):
    feed_id: int
    weeks: list[WeekOut] = Field(description="Oldest first. A week with no item is left out.")


class FeedStats(BaseModel):
    since: date = Field(description="The Monday the first of the weeks starts on.")
    weeks: int = Field(description="How many weeks are counted, the current one included.")
    feeds: list[FeedWeeks] = Field(description="A feed with no item in the weeks is left out.")


class ItemReport(BaseModel):
    """The report an item made, or the one its article was already."""

    id: int
    title: str | None
    state: ReportState
    review_mode: ReviewMode = Field(
        description="`automatic` for a report that was confirmed with no human step."
    )


class FeedItemOut(BaseModel):
    """One entry a feed showed, and what became of it."""

    id: int
    feed_id: int
    feed_name: str
    title: str | None
    link: str
    published_at: datetime | None = Field(description="The entry's own date, if it has one.")
    discovered_at: datetime = Field(description="When a read of the feed first found it.")
    state: FeedItemState
    decision: FeedDecision | None = Field(
        description="What was decided from the verdict, or `operator` for an item an "
        "operator made a report of."
    )
    error: str | None = Field(description="For a failed item: the failure code and its message.")
    verdict: Verdict | None = Field(
        description="The triage model's verdict. Null for an article that was never "
        "judged or that the model declined to judge."
    )
    scope_id: int | None = Field(description="The version of the scope it was judged against.")
    prompt_version: str | None
    model: str | None = Field(description="The model that judged it.")
    triaged_at: datetime | None
    input_tokens: int | None
    output_tokens: int | None
    triage_job_id: int | None = Field(description="The item's latest triage job.")
    report: ItemReport | None = Field(
        description="For `ingested`, the report the item made; for `duplicate`, the "
        "report its article was already. Null otherwise, and once that report is deleted."
    )


class FeedItemList(BaseModel):
    total: int = Field(description="How many items match, whatever `limit` and `offset` are.")
    items: list[FeedItemOut]


class ItemAction(BaseModel):
    item: FeedItemOut
    job: JobOut | None = Field(description="The job that was queued, if one was.")


_ITEMS = (
    select(func.count()).select_from(FeedItem).where(FeedItem.feed_id == Feed.id).scalar_subquery()
)
_LAST_ITEM = (
    select(func.max(FeedItem.discovered_at)).where(FeedItem.feed_id == Feed.id).scalar_subquery()
)


def _said(problem: admin.FeedProblem) -> str:
    """A feed problem as a sentence. Its text never repeats a value given."""
    text = str(problem)
    return f"{text[0].upper()}{text[1:]}."


def _feed_out(
    feed: Feed, items: int, last_item_at: datetime | None, principal: Principal
) -> FeedOut:
    operator = ROLE_RANK[principal.role] >= ROLE_RANK[ApiKeyRole.OPERATOR]
    return FeedOut(
        id=feed.id,
        name=feed.name,
        host=urlsplit(feed.url).hostname or "",
        url=feed.url if operator else None,
        kind=feed.kind,
        enabled=feed.enabled,
        auto_confirm=feed.auto_confirm,
        poll_minutes=feed.poll_minutes,
        backfill_limit=feed.backfill_limit,
        notes=feed.notes,
        next_poll_at=feed.next_poll_at,
        last_polled_at=feed.last_polled_at,
        last_success_at=feed.last_success_at,
        last_error=feed.last_error,
        consecutive_failures=feed.consecutive_failures,
        created_at=feed.created_at,
        items=items,
        last_item_at=last_item_at,
    )


def _counted(session, feed: Feed, principal: Principal) -> FeedOut:
    items, last_item_at = session.execute(
        select(func.count(), func.max(FeedItem.discovered_at)).where(FeedItem.feed_id == feed.id)
    ).one()
    return _feed_out(feed, items, last_item_at, principal)


@router.get("/feeds", operation_id="list_feeds")
def list_feeds(request: Request, session: SessionDep, principal: Reader) -> FeedList:
    """Every feed, in the order they were added, with the settings of the
    service they stand under. Unpaged."""
    settings = request.app.state.settings
    rows = session.execute(select(Feed, _ITEMS, _LAST_ITEM).order_by(Feed.id))
    return FeedList(
        intake=IntakeOut(
            feeds_enabled=settings.feeds_enabled,
            auto_confirm=settings.feed_auto_confirm,
            review_queue=settings.feed_review_queue,
        ),
        feeds=[_feed_out(feed, items, last, principal) for feed, items, last in rows],
    )


@router.post(
    "/feeds", operation_id="create_feed", status_code=201, responses=errors.responses(409, 503)
)
def create_feed(body: FeedIn, session: SessionDep, principal: Operator) -> FeedOut:
    """Add a feed. It is read at the next pass of the scheduler, unless it
    is added disabled.

    The address is not fetched here: check it first with `POST /feeds/check`.
    An address that is no feed shows as a failed read.
    """
    # An import that holds the name or the address and has not committed
    # would otherwise be waited for as long as it takes.
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    try:
        feed = admin.add(session, body, actor=principal.prefix)
    except admin.FeedProblem as problem:
        raise errors.conflict(_said(problem), field=problem.field) from None
    # Read before the commit: afterwards the feed is anybody's to change or delete.
    session.refresh(feed)
    created = _feed_out(feed, 0, None, principal)
    session.commit()
    return created


@router.post("/feeds/check", operation_id="check_feed", responses=errors.responses(503))
def check_feed(body: CheckIn, request: Request, principal: Operator) -> FeedCheck:
    """Read the feed at an address and say what it holds. Nothing is stored.

    For before a feed is added. An address that cannot be read as a feed
    is an answer too: `failure` then has the code. Answers 503 while as
    many checks are running as may run at once.
    """
    permits = request.app.state.feed_check_permits
    # Without waiting: a check holds a thread of the API while it fetches.
    if not permits.acquire(blocking=False):
        raise errors.unavailable()
    try:
        parsed = check.read(body.url, request.app.state.settings, total_seconds=CHECK_SECONDS)
    except (JobFailure, FeedError) as failure:
        return FeedCheck(
            failure=CheckFailure(code=failure.code, message=MESSAGES[failure.code]),
            entries=0,
            left_out=0,
            dated=0,
            oldest_published_at=None,
            newest_published_at=None,
            newest=[],
        )
    finally:
        permits.release()
    dates = [entry.published_at for entry in parsed.items if entry.published_at is not None]
    return FeedCheck(
        failure=None,
        entries=len(parsed.items),
        left_out=parsed.left_out,
        dated=len(dates),
        oldest_published_at=min(dates, default=None),
        newest_published_at=max(dates, default=None),
        newest=[
            CheckEntry(title=entry.title, link=entry.link, published_at=entry.published_at)
            for entry in parsed.items[:CHECK_ENTRIES]
        ],
    )


@router.get("/feeds/stats", operation_id="get_feed_stats")
def get_feed_stats(
    session: SessionDep,
    principal: Reader,
    weeks: Annotated[
        int, Query(ge=1, le=MAX_WEEKS, description="How many weeks, the current one included.")
    ] = 13,
    feed_id: Annotated[
        int | None, Query(ge=1, le=MAX_ID, description="Only this feed's counts.")
    ] = None,
) -> FeedStats:
    """What each feed found, week by week, and what became of it.

    An item counts in the week it was found. An article has one item,
    whichever feed showed it first, so a feed that repeats another's
    articles counts fewer than it shows.
    """
    now = datetime.now(UTC)
    found = stats.weekly(session, now=now, weeks=weeks, feed_id=feed_id)
    return FeedStats(
        since=stats.since(now, weeks).date(),
        weeks=weeks,
        feeds=[
            FeedWeeks(feed_id=feed, weeks=[WeekOut(**asdict(week)) for week in listed])
            for feed, listed in found.items()
        ],
    )


@router.get("/feeds/{feed_id}", operation_id="get_feed", responses=errors.responses(404))
def get_feed(feed_id: RowId, session: SessionDep, principal: Reader) -> FeedOut:
    feed = session.get(Feed, feed_id)
    if feed is None:
        raise errors.not_found("Feed")
    return _counted(session, feed, principal)


@router.patch("/feeds/{feed_id}", operation_id="update_feed", responses=errors.responses(404, 503))
def update_feed(
    feed_id: RowId, body: FeedPatch, session: SessionDep, principal: Operator
) -> FeedOut:
    """Enable or disable a feed, or change how it is read.

    A new interval counts from the next read; the read already planned
    stays. A feed's name, address and kind are not changed here.
    """
    changes = {name: getattr(body, name) for name in body.model_fields_set}
    for name, value in changes.items():
        if value is None and name != "notes":
            raise errors.invalid(f"A feed has a value for {name}.")
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    try:
        feed = admin.update(session, feed_id, changes, actor=principal.prefix)
    except admin.FeedProblem as problem:
        raise errors.invalid(_said(problem)) from None
    if feed is None:
        raise errors.not_found("Feed")
    # Read under the feed's lock: after the commit it is anybody's to
    # change or delete.
    changed = _counted(session, feed, principal)
    session.commit()
    return changed


@router.delete(
    "/feeds/{feed_id}",
    operation_id="delete_feed",
    status_code=204,
    responses=errors.responses(404, 503),
)
def delete_feed(feed_id: RowId, session: SessionDep, principal: Operator) -> None:
    """Delete a feed with its items and the verdicts on them.

    The reports made from its items stay. The items were also the record
    that an article was seen: one that another feed shows later is judged
    again. To stop reading a feed and keep its items, disable it.
    """
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    if admin.delete(session, feed_id, actor=principal.prefix) is None:
        raise errors.not_found("Feed")
    session.commit()


# Feed items

_REPORT = (Report.id, Report.title, Report.state, Report.review_mode)


def _item_out(item: FeedItem, feed_name: str, report: tuple | None) -> FeedItemOut:
    return FeedItemOut(
        id=item.id,
        feed_id=item.feed_id,
        feed_name=feed_name,
        title=item.title,
        link=item.link,
        published_at=item.published_at,
        discovered_at=item.discovered_at,
        state=item.state,
        decision=item.decision,
        error=item.error,
        verdict=stored_verdict(item.verdict),
        scope_id=item.scope_id,
        prompt_version=item.prompt_version,
        model=item.model_id or item.model_alias,
        triaged_at=item.triaged_at,
        input_tokens=item.input_tokens,
        output_tokens=item.output_tokens,
        triage_job_id=item.triage_job_id,
        report=None
        if report is None or report[0] is None
        else ItemReport(id=report[0], title=report[1], state=report[2], review_mode=report[3]),
    )


def _action(session: Session, item: FeedItem, job: Job | None) -> ItemAction:
    """What an action on an item answers with, read before the commit."""
    session.flush()
    feed_name = session.scalar(select(Feed.name).where(Feed.id == item.feed_id))
    report = (
        None
        if item.report_id is None
        else session.execute(select(*_REPORT).where(Report.id == item.report_id)).one_or_none()
    )
    if job is not None:
        session.refresh(job)
    return ItemAction(
        item=_item_out(item, feed_name, report),
        job=None if job is None else JobOut.model_validate(job),
    )


@router.get("/feed-items", operation_id="list_feed_items")
def list_feed_items(
    session: SessionDep,
    principal: Operator,
    feed_id: Annotated[int | None, Query(ge=1, le=MAX_ID)] = None,
    state: FeedItemState | None = None,
    decision: FeedDecision | None = None,
    limit: Limit = PAGE_SIZE,
    offset: Annotated[
        int, Query(ge=0, le=MAX_ID, description="How many of the matching items to pass over.")
    ] = 0,
) -> FeedItemList:
    """The entries feeds have shown, the newest article first, each with
    the model's verdict and the report it led to.

    Ordered by the entry's date, those without one last. Paged by `offset`,
    with the count of all that match.
    """
    filters = []
    if feed_id is not None:
        filters.append(FeedItem.feed_id == feed_id)
    if state is not None:
        filters.append(FeedItem.state == state)
    if decision is not None:
        filters.append(FeedItem.decision == decision)
    total = session.scalar(select(func.count()).select_from(FeedItem).where(*filters))
    rows = session.execute(
        select(FeedItem, Feed.name, *_REPORT)
        .join(Feed, Feed.id == FeedItem.feed_id)
        .outerjoin(Report, Report.id == FeedItem.report_id)
        .where(*filters)
        .order_by(FeedItem.published_at.desc().nulls_last(), FeedItem.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return FeedItemList(
        total=total,
        items=[_item_out(item, feed_name, tuple(report)) for item, feed_name, *report in rows],
    )


@router.post(
    "/feed-items/{item_id}/submit",
    operation_id="submit_feed_item",
    status_code=202,
    responses={200: {"model": ItemAction}, **errors.responses(404, 409, 503)},
)
def submit_feed_item(
    item_id: RowId, response: Response, session: SessionDep, principal: Operator
) -> ItemAction:
    """Make a report of an item that was judged out of scope or that failed.

    The report is created from the item's link with an ingest job, as a URL
    submission creates one, and waits for review. If the article is a
    report already, the item becomes a duplicate of that report: no job is
    queued and the answer is 200, not 202.
    """
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    try:
        found = feed_items.submit(session, item_id, actor=principal.prefix)
    except feed_items.ItemConflict as conflict:
        raise errors.conflict(str(conflict)) from None
    if found is None:
        raise errors.not_found("Feed item")
    item, job = found
    answer = _action(session, item, job)
    session.commit()
    if job is None:
        response.status_code = 200
    return answer


@router.post(
    "/feed-items/{item_id}/retriage",
    operation_id="retriage_feed_item",
    status_code=202,
    responses=errors.responses(404, 409, 503),
)
def retriage_feed_item(
    item_id: RowId, request: Request, session: SessionDep, principal: Operator
) -> ItemAction:
    """Have an item that was judged out of scope or that failed judged
    again, by a new triage job.

    This, not a retry of the old job, is how a triage is tried again.
    Refused while as many triage jobs are queued or running as may be at
    once. The day's budget does not hold it back, but it counts in it.
    """
    queue.bound_waits(session, LOCK_WAIT_SECONDS)
    try:
        found = feed_items.retriage(
            session,
            item_id,
            actor=principal.prefix,
            limit=request.app.state.settings.feed_triage_max_in_flight,
        )
    except feed_items.ItemConflict as conflict:
        raise errors.conflict(str(conflict)) from None
    if found is None:
        raise errors.not_found("Feed item")
    answer = _action(session, *found)
    session.commit()
    return answer
