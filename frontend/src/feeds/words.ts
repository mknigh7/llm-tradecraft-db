// The words and the sums of the three feed pages (the canvas's Feeds, Feed
// and AddFeed artboards; design 6.12). Pure: nothing here reads the
// clock, the address bar or the service. Times are written in UTC, as
// the artboards say.
import type {
  Feed,
  FeedCheck,
  FeedIn,
  FeedItem,
  FeedKind,
  FeedList,
  FeedStats,
  ReportState,
} from "../api/client";
import type { Tone } from "../components/chips";
import { reportChip } from "../components/chips";
import { countOf, formatCount } from "../components/formats";
import { splitError, utcMinute, utcTime } from "../jobs/words";

// Days and weeks, in UTC.

const DAY = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (value: number) => String(value).padStart(2, "0");

function instant(value: string | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

const isoDay = (date: Date) =>
  `${date.getUTCFullYear()}-${two(date.getUTCMonth() + 1)}-${two(date.getUTCDate())}`;

/** `2026-11-18`, the day of an instant in UTC. Nothing readable is "". */
export function utcDay(value: string | null | undefined): string {
  const date = instant(value);
  return date === null ? "" : isoDay(date);
}

/** `16 Nov`, as the chart names a week by its Monday. */
export function weekLabel(day: string): string {
  const date = instant(`${day}T00:00:00Z`);
  return date === null ? day : `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

const plural = (count: number, word: string) => countOf(count, word);

// The service's settings every feed stands under.

/** The three settings, or null while they are not read. */
export type Intake = FeedList["intake"] | null;

// The setting stops the scheduler: no feed is read and no article that
// waits is handed out. What an operator asks for on a feed's page is
// queued all the same, and a worker does it.
export const INTAKE_OFF =
  "Feed intake is switched off in the service's settings (FEEDS_ENABLED is false). No read of a feed is queued and no waiting article is handed out for judging until it is turned on. What was queued before, and \"Judge again\" and \"Make a report\" on a feed's page, is still done.";
/** On Feeds, over the list. It says nothing of the numbers: they also
    change as the weeks counted move on. */
export const INTAKE_OFF_NUMBERS = INTAKE_OFF;
/** How sure the model has to be for an automatic confirmation. The
    service's bar is a setting no answer carries: high, unless it was set
    lower (`FEED_AUTO_CONFIRM_MIN_CONFIDENCE`). */
const SURE = "with the confidence the service asks for (high, unless it is set lower)";
const NO_AUTO =
  "Automatic confirmation is switched off for all feeds in the service's settings (FEED_AUTO_CONFIRM is false)";
const NO_QUEUE =
  "The review queue is switched off (FEED_REVIEW_QUEUE is false): an article in scope that is not confirmed automatically is left out.";

// The period counted.

/** How many weeks the service is asked for: what the chart shows. */
export const WEEKS = 13;
export type Period = 4 | 13;
export const PERIODS: readonly Period[] = [4, 13];
export const periodLabel = (period: Period) => `Last ${period} weeks`;

export function readPeriod(params: URLSearchParams): Period {
  return params.get("weeks") === "13" ? 13 : 4;
}

export function writePeriod(period: Period, before: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(before);
  if (period === 13) next.set("weeks", "13");
  else next.delete("weeks");
  return next;
}

/** One week of one feed: what became of the articles found in it. */
export type Week = {
  /** The week's Monday, `2026-11-16`. */
  week: string;
  /** Reports confirmed with no human step. */
  auto: number;
  /** Every other report: each waited for a person. */
  review: number;
  /** Articles that made no report, whatever the reason. */
  none: number;
  tokens: number;
};

const articlesOf = (week: Week) => week.auto + week.review + week.none;

/** The Mondays of the weeks an answer covers, oldest first. */
export function mondays(stats: Pick<FeedStats, "since" | "weeks">): string[] {
  const first = instant(stats.since);
  if (first === null) return [];
  return Array.from({ length: stats.weeks }, (_, index) =>
    isoDay(new Date(first.getTime() + index * 7 * DAY)),
  );
}

/** A feed's weeks, every week of the answer in its place: the service
    lists only the weeks in which the feed found something. */
export function weeksOf(stats: FeedStats, feedId: number): Week[] {
  const found = new Map(
    (stats.feeds.find((feed) => feed.feed_id === feedId)?.weeks ?? []).map((week) => [
      week.week,
      week,
    ]),
  );
  return mondays(stats).map((monday) => {
    const week = found.get(monday);
    if (week === undefined) return { week: monday, auto: 0, review: 0, none: 0, tokens: 0 };
    // A report an operator made of a settled article, and one with no
    // decision recorded, waited for a person as one sent to review did.
    const auto = Math.min(week.auto, week.reports);
    return {
      week: monday,
      auto,
      review: week.reports - auto,
      none: Math.max(0, week.items - week.reports),
      tokens: week.input_tokens + week.output_tokens,
    };
  });
}

export type Counts = {
  articles: number;
  reports: number;
  auto: number;
  review: number;
  tokens: number;
};

/** The sums of the last `period` weeks. */
export function counted(weeks: readonly Week[], period: Period): Counts {
  const sum = { articles: 0, reports: 0, auto: 0, review: 0, tokens: 0 };
  for (const week of weeks.slice(-period)) {
    sum.articles += articlesOf(week);
    sum.reports += week.auto + week.review;
    sum.auto += week.auto;
    sum.review += week.review;
    sum.tokens += week.tokens;
  }
  return sum;
}

/** `39%`, or "–" where nothing was found. */
export function rateWords(counts: Pick<Counts, "articles" | "reports">): string {
  return counts.articles === 0 ? "–" : `${Math.round((counts.reports / counts.articles) * 100)}%`;
}

// Feeds: the list.

export const SHOWS = ["enabled", "disabled", "failing"] as const;
export type Show = (typeof SHOWS)[number];
export const FILTERS: readonly (Show | null)[] = [null, ...SHOWS];
const SHOW_LABEL: Record<Show, string> = {
  enabled: "Enabled",
  disabled: "Disabled",
  failing: "Failing",
};
export const showLabel = (show: Show | null) => (show === null ? "All" : SHOW_LABEL[show]);

export function readShow(params: URLSearchParams): Show | null {
  const show = params.get("show");
  return show !== null && (SHOWS as readonly string[]).includes(show) ? (show as Show) : null;
}

export function writeShow(show: Show | null, before: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(before);
  if (show === null) next.delete("show");
  else next.set("show", show);
  return next;
}

/** An enabled feed whose last reads failed. */
export const failing = (feed: Pick<Feed, "enabled" | "consecutive_failures">) =>
  feed.enabled && feed.consecutive_failures > 0;

export function shows(feed: Feed, show: Show | null): boolean {
  if (show === "enabled") return feed.enabled;
  if (show === "disabled") return !feed.enabled;
  if (show === "failing") return failing(feed);
  return true;
}

export const SORTS = ["name", "articles", "reports", "rate", "week"] as const;
export type Sort = (typeof SORTS)[number];
export const DEFAULT_SORT: Sort = "reports";

export function readSort(params: URLSearchParams): Sort {
  const sort = params.get("sort");
  return sort !== null && (SORTS as readonly string[]).includes(sort)
    ? (sort as Sort)
    : DEFAULT_SORT;
}

export function writeSort(sort: Sort, before: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(before);
  if (sort === DEFAULT_SORT) next.delete("sort");
  else next.set("sort", sort);
  return next;
}

/** The columns in the order drawn; a column with no `sort` is not ordered by. */
export const COLUMNS: readonly { label: string; sort: Sort | null }[] = [
  { label: "Feed", sort: "name" },
  { label: "Articles", sort: "articles" },
  { label: "Reports made", sort: "reports" },
  { label: "Report rate", sort: "rate" },
  { label: "A week", sort: "week" },
  { label: "Last article", sort: null },
  { label: "Reading", sort: null },
  { label: "Enabled", sort: null },
];

/** The name goes up; every number goes down, the most first. */
export const sortDirection = (sort: Sort) => (sort === "name" ? "ascending" : "descending");

export type Row = { feed: Feed; counts: Counts; weeks: Week[] };

export function rowsOf(feeds: readonly Feed[], stats: FeedStats, period: Period): Row[] {
  return feeds.map((feed) => {
    const weeks = weeksOf(stats, feed.id);
    return { feed, weeks, counts: counted(weeks, period) };
  });
}

const rate = (row: Row) =>
  row.counts.articles === 0 ? -1 : row.counts.reports / row.counts.articles;

export function ordered(rows: readonly Row[], sort: Sort): Row[] {
  const by: Record<Sort, (a: Row, b: Row) => number> = {
    name: (a, b) => a.feed.name.localeCompare(b.feed.name),
    articles: (a, b) => b.counts.articles - a.counts.articles,
    reports: (a, b) => b.counts.reports - a.counts.reports || rate(b) - rate(a),
    rate: (a, b) => rate(b) - rate(a) || b.counts.reports - a.counts.reports,
    week: (a, b) => b.counts.articles - a.counts.articles,
  };
  // The order they were added in settles what the column leaves equal.
  return [...rows].sort((a, b) => by[sort](a, b) || a.feed.id - b.feed.id);
}

export function listLabel(show: Show | null, period: Period): string {
  return `${show === null ? "All feeds" : `${SHOW_LABEL[show]} feeds`} · last ${period} weeks`;
}

/** What the list says when it has no row. */
export function noRows(show: Show | null, all: number): string {
  if (all === 0) return "No feed is added yet.";
  if (show === "failing") return "No enabled feed is failing.";
  return `No feed is ${show ?? "listed"}.`;
}

/** The split under a row's count of reports. */
export function splitWords(feed: Pick<Feed, "auto_confirm">, counts: Counts): string {
  if (counts.reports === 0) return "none";
  // A feed that confirmed automatically in the period says so, also after
  // the setting was switched off.
  if (!feed.auto_confirm && counts.auto === 0) return "all to review";
  return `${formatCount(counts.auto)} automatic · ${formatCount(counts.review)} to review`;
}

export const barWords = (counts: Counts) =>
  `${formatCount(counts.auto)} confirmed automatically, ${formatCount(counts.review)} sent to review`;

/** A row's bar of reports: how long it is beside the longest, in
    hundredths of the cell, and how much of the bar itself, in
    hundredths, is its first colour. */
export function barOf(counts: Counts, most: number): { width: number; auto: number } | null {
  if (counts.reports === 0) return null;
  const width = Math.round((counts.reports / Math.max(1, most)) * 100);
  return { width, auto: (counts.auto / counts.reports) * 100 };
}

/** Articles a week over the period, `2.8`, or "–" with none. */
export function perWeekWords(counts: Pick<Counts, "articles">, period: Period): string {
  return counts.articles === 0 ? "–" : (counts.articles / period).toFixed(1);
}

export const lastArticle = (feed: Pick<Feed, "last_item_at">) =>
  utcDay(feed.last_item_at) || "none yet";

/** The page's short words for why a read failed. */
const READ_FAILED: Record<string, string> = {
  feed_invalid: "not a feed",
  network: "network",
  fetch_status: "server error",
  too_large: "too large",
};

export type Reading = { chip: string; tone: Tone; note: string };

/** How a feed's reading stands, as a row of the list says it. */
export function readingOf(feed: Feed, intake: Intake = null): Reading {
  if (!feed.enabled) return { chip: "disabled", tone: "faint", note: "not read" };
  if (feed.last_polled_at === null) {
    return {
      chip: "never read",
      tone: "grey",
      // No tick queues a read while feed intake is off.
      note: intake?.feeds_enabled === false ? "waits for feed intake" : "due at the next tick",
    };
  }
  if (feed.consecutive_failures > 0) {
    const code = feed.last_error === null ? null : splitError(feed.last_error).code;
    const why = code === null ? "" : ` · ${READ_FAILED[code] ?? code}`;
    return {
      chip: "failing",
      tone: "redJob",
      note: `${plural(feed.consecutive_failures, "read")} failed${why}`,
    };
  }
  return {
    chip: "ok",
    tone: "green",
    note: `read ${utcTime(feed.last_polled_at)} · every ${formatCount(feed.poll_minutes)} min`,
  };
}

/** What is said when a feed was switched. A feed switched on is due when
    the service says it is: the read planned before it was switched off
    stays. */
export function switchedWords(
  feed: Pick<Feed, "name" | "enabled" | "next_poll_at">,
  intake: Intake,
): string {
  if (!feed.enabled) {
    return `${feed.name} is disabled. It is not read until it is enabled again; its articles and reports stay.`;
  }
  if (intake?.feeds_enabled === false) {
    return `${feed.name} is enabled. Nothing is read while feed intake is switched off.`;
  }
  const due = utcMinute(feed.next_poll_at);
  return due === ""
    ? `${feed.name} is enabled. It is read at the next tick, within five minutes.`
    : `${feed.name} is enabled. Its next read is due ${due}; due feeds are picked up every five minutes.`;
}

export function totalsWords(rows: readonly Row[], period: Period): string {
  const sum = (pick: (counts: Counts) => number) =>
    rows.reduce((total, row) => total + pick(row.counts), 0);
  return (
    `In the last ${period} weeks: ${plural(
      sum((counts) => counts.articles),
      "article",
    )} from ${plural(rows.length, "feed")}, ` +
    `${plural(
      sum((counts) => counts.reports),
      "report",
    )} made ` +
    `(${formatCount(sum((counts) => counts.auto))} confirmed automatically, ` +
    `${formatCount(sum((counts) => counts.review))} sent to review).`
  );
}

/** What Feeds says of a feed that was deleted on its own page. No count:
    the service's answer gives none. */
export type Deleted = { name: string };

export function deletedWords(deleted: Deleted): string {
  return `"${deleted.name}" is no longer read. Its articles and the verdicts on them were deleted. The reports made from them stay.`;
}

/** A deleted feed carried in a history entry, or null for anything else. */
export function readDeleted(state: unknown): Deleted | null {
  const carried = (state as { deletedFeed?: unknown } | null)?.deletedFeed as
    | Partial<Deleted>
    | undefined;
  return carried !== undefined && carried !== null && typeof carried.name === "string"
    ? { name: carried.name }
    : null;
}

// Feed: the settings.

export const MIN_MINUTES = 1;
export const MAX_MINUTES = 10_080;
export const EVERY_HELP =
  "From 1 minute to 7 days (10,080). Due feeds are picked up every five minutes.";
export const EVERY_REFUSED = "Enter a whole number of minutes, from 1 to 10080.";

/** `60 minutes`, and beside it `1 hour` where the minutes are whole hours or days. */
export function everyWords(minutes: number): { text: string; also: string } {
  const also =
    minutes % 1440 === 0
      ? plural(minutes / 1440, "day")
      : minutes % 60 === 0
        ? plural(minutes / 60, "hour")
        : "";
  return { text: plural(minutes, "minute"), also };
}

/** The minutes a field holds, or null for what is no whole number in range. */
export function readMinutes(text: string): number | null {
  const typed = text.trim();
  if (!/^[0-9]+$/.test(typed)) return null;
  const minutes = Number(typed);
  return minutes >= MIN_MINUTES && minutes <= MAX_MINUTES ? minutes : null;
}

/** What is said under the interval once it is saved. */
export function savedWords(
  feed: Pick<Feed, "enabled" | "poll_minutes" | "next_poll_at">,
  intake: Intake = null,
): string {
  if (!feed.enabled) return "Saved. It counts from the first read after the feed is enabled.";
  if (intake?.feeds_enabled === false) {
    return "Saved. It counts from the first read after feed intake is switched on.";
  }
  const every = plural(feed.poll_minutes, "minute");
  const planned = utcMinute(feed.next_poll_at);
  return planned === ""
    ? `Saved. The feed is due at the next tick; after it the feed is read every ${every}.`
    : `Saved. The read planned for ${planned} stays; after it the feed is read every ${every}.`;
}

/** What a feed's automatic confirmation comes to, under the service's settings. */
export function autoNote(on: boolean, intake: Intake = null): string {
  const queue = intake?.review_queue === false ? ` ${NO_QUEUE}` : "";
  if (on && intake?.auto_confirm === false) {
    return `${NO_AUTO}, so every report this feed creates waits in the review queue.${queue}`;
  }
  return on
    ? `An article judged in scope ${SURE} becomes a ready report with no human step. Everything else in scope waits in review.${queue}`
    : `Every report this feed creates waits in the review queue.${queue}`;
}

export const NOT_FOR_AGGREGATOR = "Not offered for an aggregator.";

/** "First read judged": the value and the note beside it. */
export function backfillWords(limit: number): { value: string; note: string } {
  return limit === 0
    ? { value: "nothing", note: "only entries first seen on a later read are judged" }
    : { value: `the newest ${formatCount(limit)}`, note: "older entries were skipped" };
}

export type Fact = { key: string; value: string; note: string };

/** The facts of "Reading", in the order drawn. */
export function readFacts(feed: Feed, intake: Intake = null): Fact[] {
  const bad = feed.consecutive_failures > 0;
  const facts: Fact[] = [
    {
      key: "Last read",
      value: utcMinute(feed.last_polled_at) || "none yet",
      note: feed.last_polled_at === null ? "" : bad ? "failed" : "succeeded",
    },
  ];
  if (bad) {
    facts.push({ key: "Last success", value: utcMinute(feed.last_success_at) || "none", note: "" });
  }
  facts.push({ key: "Failures in a row", value: formatCount(feed.consecutive_failures), note: "" });
  facts.push(
    !feed.enabled
      ? { key: "Next read", value: "none", note: "the feed is disabled" }
      : intake?.feeds_enabled === false
        ? // A read that was planned is not queued while feed intake is off.
          { key: "Next read", value: "none", note: "feed intake is switched off" }
        : feed.next_poll_at === null
        ? { key: "Next read", value: "at the next tick", note: "within five minutes" }
        : {
            key: "Next read",
            value: utcMinute(feed.next_poll_at),
            note: bad ? "" : "picked up within five minutes of that",
          },
  );
  return facts;
}

/** The chip of "Reading" on a feed's own page. */
export function readChip(feed: Feed): { chip: string; tone: Tone } {
  if (!feed.enabled) return { chip: "not read", tone: "faint" };
  if (feed.consecutive_failures > 0) return { chip: "failing", tone: "redJob" };
  if (feed.last_polled_at === null) return { chip: "never read", tone: "grey" };
  return { chip: "ok", tone: "green" };
}

/** The last failure of a failing feed: its code and the service's fixed words. */
export function readFailure(feed: Feed): { code: string | null; text: string } | null {
  if (feed.consecutive_failures === 0 || feed.last_error === null) return null;
  return splitError(feed.last_error);
}

/** The address shown under a feed's name: whole for an operator's key,
    the host for another. The key in use decides, not only what the
    answer holds: a page that an operator's key read stays when a lesser
    key takes its place, and the address can carry a subscriber's token. */
export const addressOf = (feed: Pick<Feed, "url" | "host">, operator: boolean) =>
  operator && feed.url !== null ? feed.url : feed.host;

// Feed: the counts and the chart.

/** `1.2M`, `214k`, `930`. */
export function shortCount(value: number): string {
  if (value >= 999_500) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1000) return `${Math.round(value / 1000)}k`;
  return String(Math.round(value));
}

export type Tile = { key: string; value: string; note: string };

export function tilesOf(counts: Counts, period: Period): Tile[] {
  return [
    {
      key: "Articles",
      value: formatCount(counts.articles),
      note: `${(counts.articles / period).toFixed(1)} a week`,
    },
    {
      key: "Reports made",
      value: formatCount(counts.reports),
      note: `${formatCount(counts.auto)} confirmed automatically · ${formatCount(counts.review)} sent to review`,
    },
    {
      key: "Report rate",
      value: rateWords(counts),
      note:
        counts.articles === 0
          ? "no article was found"
          : `${formatCount(counts.reports)} of ${plural(counts.articles, "article")} became a report`,
    },
    {
      key: "Triage tokens",
      value: shortCount(counts.tokens),
      note:
        counts.reports === 0
          ? "no report was made"
          : `${shortCount(counts.tokens / counts.reports)} for each report made`,
    },
  ];
}

/** The plot's height and a bar's width, in pixels, as drawn. */
export const PLOT = 160;
export const BAR = 28;
const GAP = 2;

export type Series = "auto" | "review" | "none";
export type Segment = { series: Series; y: number; height: number; top: boolean };
export type Bar = { week: string; label: string; counted: boolean; title: string; segments: Segment[] };
export type Chart = { top: number; mid: number; bars: Bar[] };

/** The chart of a feed's weeks: every week a bar, the weeks the period
    does not count marked. The axis ends at the largest week, made even. */
export function chartOf(weeks: readonly Week[], period: Period): Chart {
  const most = Math.max(0, ...weeks.map(articlesOf));
  const top = Math.max(2, most + (most % 2));
  const bars = weeks.map((week, index) => {
    const parts = (
      [
        ["auto", week.auto],
        ["review", week.review],
        ["none", week.none],
      ] as const
    ).filter(([, count]) => count > 0);
    const heights = parts.map(([, count]) =>
      Math.max(3, Math.round((count / top) * PLOT) - GAP),
    );
    // A bar of several short parts, each drawn at its least height, may
    // not stand taller than the plot: the tallest part gives way.
    const over = heights.reduce((sum, height) => sum + height, GAP * (parts.length - 1)) - PLOT;
    if (over > 0) {
      const tallest = heights.indexOf(Math.max(...heights));
      heights[tallest] = Math.max(1, heights[tallest]! - over);
    }
    let floor = PLOT;
    const segments = parts.map(([series], part) => {
      const height = heights[part]!;
      const y = floor - height;
      floor = y - GAP;
      return { series, y, height, top: part === parts.length - 1 };
    });
    const label = weekLabel(week.week);
    return {
      week: week.week,
      label,
      counted: index >= weeks.length - period,
      title:
        `Week of ${label}: ${formatCount(week.auto)} confirmed automatically, ` +
        `${formatCount(week.review)} sent to review, ${formatCount(week.none)} with no report`,
      segments,
    };
  });
  return { top, mid: top / 2, bars };
}

/** The outline of a chart segment `width` wide: square, or with its two
    upper corners rounded where it is the top of its bar. */
export function segmentPath(segment: Segment, width = BAR, radius = 4): string {
  const { y, height } = segment;
  const bottom = y + height;
  if (!segment.top) return `M0,${y}H${width}V${bottom}H0Z`;
  const r = Math.min(radius, height, width / 2);
  return `M0,${bottom}V${y + r}Q0,${y} ${r},${y}H${width - r}Q${width},${y} ${width},${y + r}V${bottom}Z`;
}

export function chartNote(weeks: readonly Week[], period: Period): string {
  const last = weeks.at(-1);
  const open = last === undefined ? "" : `; the week of ${weekLabel(last.week)} is not over`;
  const which =
    period === 13
      ? "All thirteen weeks are counted above."
      : "The four weeks counted above are at full strength.";
  return (
    `Each bar is the week that starts on that Monday${open}. ${which} ` +
    '"No report" is an article judged out of scope, one that is a report already, ' +
    "one that was skipped or still waits, or one whose judging failed."
  );
}

// Feed: the articles.

/** How many articles one request asks for. */
export const ITEMS_PAGE = 50;

export const GROUPS = ["report", "out_of_scope", "duplicate", "failed", "waiting"] as const;
export type Group = (typeof GROUPS)[number];
export const ITEM_FILTERS: readonly (Group | null)[] = [null, ...GROUPS];
const GROUP_LABEL: Record<Group, string> = {
  report: "Report made",
  out_of_scope: "Out of scope",
  duplicate: "Duplicate",
  failed: "Failed",
  waiting: "Waiting",
};
export const groupLabel = (group: Group | null) => (group === null ? "All" : GROUP_LABEL[group]);

/** The group an article is listed under; a skipped one is under "All" only. */
export function groupOf(item: Pick<FeedItem, "state">): Group | null {
  if (item.state === "ingested") return "report";
  if (item.state === "new" || item.state === "triaging") return "waiting";
  if (item.state === "skipped") return null;
  return item.state;
}

export function readGroup(params: URLSearchParams): Group | null {
  const show = params.get("show");
  return show !== null && (GROUPS as readonly string[]).includes(show) ? (show as Group) : null;
}

export function writeGroup(group: Group | null, before: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(before);
  if (group === null) next.delete("show");
  else next.set("show", group);
  return next;
}

/** The article the address names, or null. */
export function readItem(params: URLSearchParams): number | null {
  const item = params.get("item");
  return item !== null && /^[1-9]\d{0,17}$/.test(item) ? Number(item) : null;
}

export function writeItem(item: number | null, before: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(before);
  if (item === null) next.delete("item");
  else next.set("item", String(item));
  return next;
}

export const listed = (items: readonly FeedItem[], group: Group | null) =>
  group === null ? [...items] : items.filter((item) => groupOf(item) === group);

/** The article shown beside the list: the one named if it is listed, else the first. */
export function shownItem(rows: readonly FeedItem[], named: number | null): FeedItem | null {
  return rows.find((item) => item.id === named) ?? rows[0] ?? null;
}

export function noArticles(loaded: number): string {
  if (loaded === 0) return "The feed has shown no article yet.";
  if (loaded === 1) return "The one article is not in this group.";
  return `None of the newest ${plural(loaded, "article")} is in this group.`;
}

/** The sentence under "Articles and their reports". */
export function articlesLead(loaded: number, total: number): string {
  const lead = "Every entry the feed has shown, newest first, whatever became of it.";
  if (total === 0) return lead;
  return loaded >= total
    ? `${lead} All ${formatCount(total)}.`
    : `${lead} The newest ${formatCount(loaded)} of ${formatCount(total)}.`;
}

export const itemTitle = (item: Pick<FeedItem, "id" | "title">) =>
  item.title !== null && item.title.trim() !== "" ? item.title : `Item ${item.id}`;

/** The day an article is listed under: its own, or the day it was found. */
export const itemDay = (item: Pick<FeedItem, "published_at" | "discovered_at">) =>
  utcDay(item.published_at) || utcDay(item.discovered_at);

export function itemChip(item: Pick<FeedItem, "state" | "decision">): { label: string; tone: Tone } {
  switch (item.state) {
    case "ingested":
      if (item.decision === "auto") return { label: "report · automatic", tone: "blue" };
      if (item.decision === "review") return { label: "report · to review", tone: "amber" };
      return { label: "report · by operator", tone: "grey" };
    case "out_of_scope":
      return { label: "out of scope", tone: "faint" };
    case "duplicate":
      return { label: "duplicate", tone: "faint" };
    case "failed":
      return { label: "failed", tone: "redJob" };
    case "triaging":
      return { label: "being judged", tone: "blue" };
    case "skipped":
      return { label: "skipped", tone: "faint" };
    default:
      return { label: "waiting", tone: "grey" };
  }
}

const spaced = (value: string) => value.replaceAll("_", " ");

/** The words of a report's state, as its chip has them. */
export const reportStateWords = (state: ReportState) => reportChip(state).label;

const errorCode = (item: Pick<FeedItem, "error">) =>
  item.error === null ? null : splitError(item.error).code;

const NOTHING_STORED =
  "No report was made and nothing of the article is stored but this entry and the verdict.";

/** The line under an article's title in the list. */
export function itemSub(item: FeedItem): string {
  switch (item.state) {
    case "ingested":
      return item.report === null
        ? "Its report was deleted"
        : `Report: ${reportStateWords(item.report.state)}`;
    case "out_of_scope":
      if (errorCode(item) === "review_queue_off") return "Left out: the review queue is off";
      if (item.verdict === null) return "Left out";
      return `${spaced(item.verdict.article_kind)} · ${item.verdict.confidence} confidence`;
    case "duplicate":
      return "Its article is a report already";
    case "failed": {
      const code = item.error === null ? null : splitError(item.error).code;
      return code === null ? "Judging failed" : `Judging failed: ${code}`;
    }
    case "triaging":
      return "A triage job has it";
    case "skipped":
      return "Older than the first read's limit";
    default:
      return "Waits for a triage job";
  }
}

/** The sentence under an article's head: what became of it. */
export function itemWhat(item: FeedItem): string {
  switch (item.state) {
    case "new":
      return "Found at the last read and not judged yet. Triage jobs are handed out newest first, within the daily limit.";
    case "triaging":
      return "A new triage job has it. The article is fetched again and judged against the scope as it is now.";
    case "out_of_scope":
      // What the service stored, not the state's name: an article can be
      // left out with a verdict that says it is in scope.
      if (errorCode(item) === "review_queue_off") {
        return `It would have waited for review, and was left out because the review queue is switched off. ${NOTHING_STORED}`;
      }
      if (item.verdict?.scope === "out_of_scope") return `Judged out of scope. ${NOTHING_STORED}`;
      return "Left out. No report was made and nothing of the article is stored but this entry.";
    case "failed":
      // Judged again and failed: the verdict it has is the one before.
      return item.verdict === null
        ? "Its triage job failed, so the article was never judged."
        : "Its last triage job failed, so it was not judged again. The verdict below is the one from before.";
    case "duplicate":
      return "Its article is a report already, so no second report was made. The report came from a link an operator submitted, or from another address that leads to the same article.";
    case "skipped":
      return "Older than the first read's limit, so it was never judged.";
    default:
      if (item.decision === "auto") {
        // The confidence the verdict has: the service can be set to
        // confirm automatically at less than high.
        const judged =
          item.verdict === null
            ? "Judged in scope."
            : `Judged in scope with ${item.verdict.confidence} confidence.`;
        return `${judged} The report was confirmed with no human step and went on through the pipeline.`;
      }
      if (item.decision === "review") {
        if (item.verdict === null) {
          return "The model gave no verdict on it, so the report was sent to the review queue for a person to judge.";
        }
        if (item.verdict.scope === "borderline") {
          return "Judged borderline. The report was sent to the review queue.";
        }
        return "Judged in scope, without what automatic confirmation needs. The report was sent to the review queue.";
      }
      return "An operator made a report of it. It is fetched like a link that was submitted and then waits for review.";
  }
}

/** The line under the report an article made or is a duplicate of. */
export function reportNote(item: FeedItem): string {
  const report = item.report;
  if (report === null) return "";
  if (item.state === "duplicate") {
    return "The report that has this article. It was not created by this entry.";
  }
  if (report.review_mode === "automatic") {
    return "Confirmed automatically; no operator read the text.";
  }
  if (report.state === "ingesting") {
    return "Being fetched. It appears in the review queue when the ingest job finishes.";
  }
  if (report.state === "awaiting_review") {
    return "Waits in the review queue for its text to be confirmed.";
  }
  if (report.state === "failed") return "Its last job failed. Open the report for the reason.";
  return "Confirmed in the review queue.";
}

/** An article that an operator can make a report of, or have judged again. */
export const settled = (item: Pick<FeedItem, "state">) =>
  item.state === "out_of_scope" || item.state === "failed";

export function actionNote(item: FeedItem): string {
  if (settled(item)) {
    return '"Make a report" fetches the article like a link you submit; the report then waits for review. "Judge again" queues a new triage job against the scope as it is now.';
  }
  if (item.state === "new" || item.state === "triaging") return "Nothing to do until it is judged.";
  if (item.state === "skipped") return "Nothing to do here: a skipped entry is never judged.";
  if (item.report === null) return "Nothing to do here. Its report was deleted; this entry stays.";
  return "Nothing to do here. Deleting the report keeps this entry and clears the link.";
}

/** The failure an article carries: the heading it is shown under, its
    code and the service's fixed words. An article can carry one without
    having failed: one the model declined, one left out with the queue
    off, one whose report was sent to review because it could not be
    confirmed automatically. */
export function itemFailure(
  item: FeedItem,
): { head: string; code: string | null; text: string } | null {
  if (item.error === null) return null;
  const head =
    item.state === "failed"
      ? item.verdict === null
        ? "Why it was not judged"
        : "Why it was not judged again"
      : item.verdict === null
        ? "Why it was not judged"
        : item.state === "ingested"
          ? "Why it was not confirmed automatically"
          : "Why it was left out";
  return { head, ...splitError(item.error) };
}

/** The three facts of a verdict, in the order drawn. */
export function verdictFacts(item: FeedItem): { key: string; value: string }[] {
  const verdict = item.verdict;
  if (verdict === null) return [];
  return [
    { key: "Scope", value: verdict.scope },
    { key: "Confidence", value: verdict.confidence },
    { key: "Kind of article", value: verdict.article_kind },
  ];
}

/** "Judged 2026-11-14 against scope version 3, with prompt triage-1." */
export function judgedWords(item: FeedItem): string {
  const day = utcDay(item.triaged_at);
  const scope = item.scope_id === null ? "" : ` against scope version ${item.scope_id}`;
  const prompt = item.prompt_version === null ? "" : `, with prompt ${item.prompt_version}`;
  return `Judged${day === "" ? "" : ` ${day}`}${scope}${prompt}.`;
}

/** "published 2026-11-14 · found 2026-11-14 09:05" */
export function itemDates(item: Pick<FeedItem, "published_at" | "discovered_at">): string {
  const published = utcDay(item.published_at);
  const found = `found ${utcMinute(item.discovered_at)}`;
  return published === "" ? `no date of its own · ${found}` : `published ${published} · ${found}`;
}

/** The lines of "Delete this feed?". */
export function deleteLines(feed: Pick<Feed, "items">): string[] {
  return [
    "The feed is no longer read.",
    `Its ${plural(feed.items, "article")} ${feed.items === 1 ? "is" : "are"} deleted with the model's verdict on each, the ones judged out of scope included.`,
    "The reports made from them stay. They no longer say which feed and which verdict they came from.",
    "An article of this feed that another feed shows later is treated as new and judged again.",
  ];
}

export function deleteHint(feed: Pick<Feed, "enabled">): string {
  return feed.enabled
    ? "To stop reading it and keep all of this, disable the feed instead."
    : "The feed is disabled, so it is not read now. All of this is kept for as long as the feed is.";
}

// Add a feed.

export const NO_ADDRESS = "Enter the address of the feed.";
export const NO_NAME = "Give the feed a name.";
export const ADDRESS_HELP =
  "RSS 2.0, Atom or RSS 1.0 (RDF), over http or https on the standard port. The address of the feed itself, not of the site.";
export const NAME_HELP =
  "One line. A report this feed creates names it as the publisher when the article does not name one.";
export const MAX_NAME = 200;
export const MAX_NOTES = 2000;
export const MAX_BACKFILL = 500;
export const BACKFILL_REFUSED = "Enter a whole number of entries, from 0 to 500.";
/** How many of a checked feed's entries the page lists. */
export const ENTRIES_SHOWN = 5;

/** What a check found, in the sentences drawn. */
export function checkWords(check: FeedCheck): { head: string; text: string } {
  const newest = utcDay(check.newest_published_at);
  const entries = plural(check.entries, "entry").replace(/entrys$/, "entries");
  const head =
    check.entries === 0
      ? "No entries"
      : newest === ""
        ? `${entries}, none with a date`
        : `${entries}, the newest from ${newest}`;
  const parts: string[] = [];
  const first = instant(check.oldest_published_at);
  const last = instant(check.newest_published_at);
  if (check.dated >= 2 && first !== null && last !== null && last.getTime() > first.getTime()) {
    const days = Math.max(1, Math.round((last.getTime() - first.getTime()) / DAY));
    const weekly = (check.dated / days) * 7;
    const about = weekly >= 10 ? String(Math.round(weekly)) : String(Math.round(weekly * 10) / 10);
    const which =
      check.dated === check.entries
        ? `The ${entries}`
        : `The ${formatCount(check.dated)} entries with a date`;
    parts.push(`${which} span ${plural(days, "day")}, about ${about} a week.`);
  }
  if (check.entries === 0) {
    parts.push("A feed can be added once a check finds entries in it.");
  }
  parts.push(
    check.left_out === 0
      ? "No entry was left out for its link."
      : check.left_out === 1
        ? "1 entry was left out for its link."
        : `${formatCount(check.left_out)} entries were left out for their link.`,
  );
  return { head, text: parts.join(" ") };
}

export const entriesLabel = (check: FeedCheck) =>
  `Newest entries · ${Math.min(ENTRIES_SHOWN, check.newest.length)} of ${formatCount(check.entries)}`;

/** A link as the artboards write one: without its scheme. */
export const bare = (link: string) => link.replace(/^https?:\/\//i, "");

export function autoHelp(kind: FeedKind): string {
  return kind === "aggregator"
    ? NOT_FOR_AGGREGATOR
    : `Only an article judged in scope ${SURE}, long enough to be an article and not a summary of others' research, becomes a ready report with no human step. Everything else in scope waits in review. Unticked, every report waits in review.`;
}

/** The whole number a field holds from `least` to `most`, or null. */
export function readWhole(text: string, least: number, most: number): number | null {
  const typed = text.trim();
  if (!/^[0-9]+$/.test(typed)) return null;
  const value = Number(typed);
  return value >= least && value <= most ? value : null;
}

/** The first read that succeeds is the boundary, and the feed can change
    before it: the check's count is what it would come to now. */
export function backfillHelp(backfill: string, entries: number): string {
  const judged = readWhole(backfill, 0, MAX_BACKFILL) ?? 0;
  if (judged === 0) {
    return "Nothing that is in the feed at its first read is judged; only entries that appear after it.";
  }
  const older = Math.max(0, entries - judged);
  return `Of the ${plural(entries, "entry").replace(/entrys$/, "entries")} in the feed now, ${formatCount(older)} older ${older === 1 ? "one" : "ones"} would be kept as skipped and never judged.`;
}

/** What the form holds, as it is typed. */
export type Form = {
  url: string;
  name: string;
  kind: FeedKind;
  auto: boolean;
  every: string;
  backfill: string;
  notes: string;
  enabled: boolean;
};

export const EMPTY_FORM: Form = {
  url: "",
  name: "",
  kind: "primary",
  auto: false,
  every: "240",
  backfill: "5",
  notes: "",
  enabled: true,
};

/** The fields of the form that the service may name in a refusal. */
export const FEED_FIELDS = ["url", "name", "kind", "auto_confirm", "poll_minutes", "backfill_limit", "notes", "enabled"];

/** The body of `POST /feeds`, or what the page refuses itself, by field. */
export function feedBody(
  form: Form,
): { body: FeedIn; refused: null } | { body: null; refused: Record<string, string> } {
  const refused: Record<string, string> = {};
  const name = form.name.trim();
  if (name === "") refused["name"] = NO_NAME;
  const every = readMinutes(form.every);
  if (every === null) refused["poll_minutes"] = EVERY_REFUSED;
  const backfill = readWhole(form.backfill, 0, MAX_BACKFILL);
  if (backfill === null) refused["backfill_limit"] = BACKFILL_REFUSED;
  if (every === null || backfill === null || name === "") return { body: null, refused };
  const notes = form.notes.trim();
  return {
    refused: null,
    body: {
      url: form.url.trim(),
      name,
      kind: form.kind,
      auto_confirm: form.kind === "primary" && form.auto,
      poll_minutes: every,
      backfill_limit: backfill,
      notes: notes === "" ? null : notes,
      enabled: form.enabled,
    },
  };
}

export const addedChip = (feed: Pick<Feed, "enabled">) => (feed.enabled ? "never read" : "disabled");

/** What becomes of the feed that was added, under the service's
    settings as far as they are known. */
export function addedWords(
  feed: Pick<Feed, "enabled" | "backfill_limit" | "auto_confirm">,
  intake: Intake = null,
): string {
  if (!feed.enabled) {
    return "It is in the feed list, disabled. It is not read until you enable it on the Feeds page.";
  }
  const read =
    intake === null
      ? "It is in the feed list and is read at the next tick, within five minutes, if feed intake is switched on."
      : intake.feeds_enabled
        ? "It is in the feed list and is read at the next tick, within five minutes."
        : "It is in the feed list. Nothing is read while feed intake is switched off.";
  const judged =
    feed.backfill_limit === 0
      ? "Nothing in the feed at its first read is judged."
      : `At its first read the newest ${formatCount(feed.backfill_limit)}${feed.backfill_limit === 1 ? " entry is" : " entries are"} judged and the older ones are kept as skipped.`;
  const confirmed =
    feed.auto_confirm && intake?.auto_confirm !== false
      ? " Articles in scope are confirmed automatically where the model is sure enough."
      : intake?.review_queue === false
        ? " An article in scope is left out while the review queue is switched off."
        : " Every article in scope waits in the review queue.";
  return `${read} ${judged}${confirmed}`;
}

/** "What happens to its articles", as drawn. */
export const STEPS: readonly { title: string; what: string }[] = [
  { title: "Read", what: "The feed is downloaded on its interval and every new entry is kept." },
  { title: "Judge", what: "Each article is fetched and a model judges it against the scope." },
  {
    title: "In scope: a report",
    what: "Confirmed automatically where the feed allows it and the model is sure; otherwise it waits in the review queue.",
  },
  {
    title: "Out of scope: kept",
    what: "No report is made. The entry stays on the feed's page with the verdict, and you can make a report of it there.",
  },
];
