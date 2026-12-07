// The words and the sums of the feed pages: a period's counts from the
// weeks, the list's order and filter, how a feed's reading stands, the
// chart, an article's sentences, a check's sentences, and the form.
import { describe, expect, test } from "vitest";
import type { Feed, FeedCheck, FeedItem, FeedStats, FeedWeek } from "../api/client";
import {
  actionNote,
  addedChip,
  addedWords,
  addressOf,
  articlesLead,
  autoNote,
  backfillHelp,
  backfillWords,
  barOf,
  barWords,
  chartNote,
  chartOf,
  checkWords,
  counted,
  deletedWords,
  deleteHint,
  deleteLines,
  EMPTY_FORM,
  entriesLabel,
  EVERY_REFUSED,
  everyWords,
  failing,
  feedBody,
  groupOf,
  itemChip,
  itemDates,
  itemDay,
  itemFailure,
  itemSub,
  itemTitle,
  itemWhat,
  judgedWords,
  lastArticle,
  listed,
  listLabel,
  mondays,
  noArticles,
  noRows,
  NO_NAME,
  ordered,
  perWeekWords,
  PLOT,
  rateWords,
  readChip,
  readDeleted,
  readFacts,
  readFailure,
  readGroup,
  readingOf,
  readItem,
  readMinutes,
  readPeriod,
  readShow,
  readSort,
  reportNote,
  rowsOf,
  savedWords,
  segmentPath,
  settled,
  shortCount,
  shownItem,
  shows,
  splitWords,
  switchedWords,
  tilesOf,
  totalsWords,
  utcDay,
  verdictFacts,
  weekLabel,
  weeksOf,
  writeGroup,
  writeItem,
  writePeriod,
  writeShow,
  writeSort,
  type Counts,
  type Week,
} from "./words";

const feed = (id: number, more: Partial<Feed> = {}): Feed => ({
  id,
  name: `Feed ${id}`,
  host: "vendor.example",
  url: "https://vendor.example/feed.xml",
  kind: "primary",
  enabled: true,
  auto_confirm: true,
  poll_minutes: 60,
  backfill_limit: 5,
  notes: null,
  next_poll_at: "2026-11-19T15:05:00Z",
  last_polled_at: "2026-11-19T14:05:00Z",
  last_success_at: "2026-11-19T14:05:00Z",
  last_error: null,
  consecutive_failures: 0,
  created_at: "2026-08-12T09:30:00Z",
  items: 61,
  last_item_at: "2026-11-18T16:05:00Z",
  ...more,
});

const week = (monday: string, more: Partial<FeedWeek> = {}): FeedWeek => ({
  week: monday,
  items: 0,
  reports: 0,
  auto: 0,
  review: 0,
  operator: 0,
  out_of_scope: 0,
  duplicate: 0,
  skipped: 0,
  failed: 0,
  waiting: 0,
  input_tokens: 0,
  output_tokens: 0,
  ...more,
});

// Thirteen weeks that end with the week of 16 November 2026.
const STATS: FeedStats = {
  since: "2026-08-24T00:00:00Z",
  weeks: 13,
  feeds: [
    {
      feed_id: 1,
      weeks: [
        // Before the last four.
        week("2026-08-24", { items: 3, reports: 1, auto: 1, out_of_scope: 2, input_tokens: 900 }),
        week("2026-10-26", {
          items: 5,
          reports: 3,
          auto: 1,
          review: 1,
          operator: 1,
          out_of_scope: 1,
          failed: 1,
          input_tokens: 4000,
          output_tokens: 500,
        }),
        week("2026-11-16", {
          items: 4,
          reports: 1,
          auto: 1,
          waiting: 2,
          skipped: 1,
          input_tokens: 1000,
          output_tokens: 100,
        }),
      ],
    },
    { feed_id: 2, weeks: [week("2026-11-09", { items: 10, reports: 2, review: 2, duplicate: 8 })] },
  ],
};

const item = (id: number, more: Partial<FeedItem> = {}): FeedItem => ({
  id,
  feed_id: 1,
  feed_name: "Feed 1",
  title: `Article ${id}`,
  link: `https://vendor.example/blog/${id}`,
  published_at: "2026-11-14T08:00:00Z",
  discovered_at: "2026-11-14T09:05:00Z",
  state: "new",
  decision: null,
  error: null,
  verdict: null,
  scope_id: null,
  prompt_version: null,
  model: null,
  triaged_at: null,
  input_tokens: null,
  output_tokens: null,
  triage_job_id: null,
  report: null,
  ...more,
});

const VERDICT: NonNullable<FeedItem["verdict"]> = {
  scope: "in_scope",
  confidence: "high",
  article_kind: "primary_research",
  reasons: ["It shows the commands."],
  summary: "A loader.",
  behaviors: [],
  names: [],
};

const params = (text = "") => new URLSearchParams(text);

describe("the weeks of an answer", () => {
  test("are every Monday from `since`, and a feed's are put in their places", () => {
    const all = mondays(STATS);
    expect(all).toHaveLength(13);
    expect([all[0], all[9], all[12]]).toEqual(["2026-08-24", "2026-10-26", "2026-11-16"]);
    const weeks = weeksOf(STATS, 1);
    expect(weeks.map((one) => one.week)).toEqual(all);
    expect(weeks[0]).toEqual({ week: "2026-08-24", auto: 1, review: 0, none: 2, tokens: 900 });
    // Everything that is not automatic waited for a person.
    expect(weeks[9]).toEqual({ week: "2026-10-26", auto: 1, review: 2, none: 2, tokens: 4500 });
    // Waiting and skipped articles made no report.
    expect(weeks[12]).toEqual({ week: "2026-11-16", auto: 1, review: 0, none: 3, tokens: 1100 });
    expect(weeks[1]).toEqual({ week: "2026-08-31", auto: 0, review: 0, none: 0, tokens: 0 });
    // A feed the answer does not list found nothing.
    expect(weeksOf(STATS, 9).every((one) => one.auto + one.review + one.none === 0)).toBe(true);
    expect(mondays({ since: "nonsense", weeks: 13 })).toEqual([]);
  });

  test("are summed over the last four or all thirteen", () => {
    const weeks = weeksOf(STATS, 1);
    expect(counted(weeks, 4)).toEqual({ articles: 9, reports: 4, auto: 2, review: 2, tokens: 5600 });
    expect(counted(weeks, 13)).toEqual({ articles: 12, reports: 5, auto: 3, review: 2, tokens: 6500 });
    expect(rateWords({ articles: 9, reports: 4 })).toBe("44%");
    expect(rateWords({ articles: 0, reports: 0 })).toBe("–");
    expect(perWeekWords({ articles: 9 }, 4)).toBe("2.3");
    expect(perWeekWords({ articles: 12 }, 13)).toBe("0.9");
    expect(perWeekWords({ articles: 0 }, 4)).toBe("–");
  });

  test("the period is in the address, four weeks when it says nothing", () => {
    expect(readPeriod(params())).toBe(4);
    expect(readPeriod(params("weeks=13"))).toBe(13);
    expect(readPeriod(params("weeks=52"))).toBe(4);
    expect(writePeriod(13, params("show=failing")).toString()).toBe("show=failing&weeks=13");
    expect(writePeriod(4, params("weeks=13&show=failing")).toString()).toBe("show=failing");
  });
});

describe("the list of feeds", () => {
  const feeds = [
    feed(1, { name: "Vendor One" }),
    feed(2, { name: "News Daily", kind: "aggregator", auto_confirm: false }),
    feed(3, { name: "Advisories", enabled: false }),
    feed(4, { name: "Wire", consecutive_failures: 3, last_error: "feed_invalid: Not a feed." }),
  ];

  test("the filter and the order are in the address", () => {
    expect(readShow(params())).toBeNull();
    expect(readShow(params("show=failing"))).toBe("failing");
    expect(readShow(params("show=all"))).toBeNull();
    expect(writeShow("disabled", params("weeks=13")).toString()).toBe("weeks=13&show=disabled");
    expect(writeShow(null, params("show=disabled")).toString()).toBe("");
    expect(readSort(params())).toBe("reports");
    expect(readSort(params("sort=week"))).toBe("week");
    expect(readSort(params("sort=host"))).toBe("reports");
    expect(writeSort("name", params()).toString()).toBe("sort=name");
    expect(writeSort("reports", params("sort=name")).toString()).toBe("");
  });

  test("a feed is failing only while it is enabled", () => {
    expect(failing(feeds[3]!)).toBe(true);
    expect(failing({ enabled: false, consecutive_failures: 3 })).toBe(false);
    expect(feeds.filter((one) => shows(one, "enabled")).map((one) => one.id)).toEqual([1, 2, 4]);
    expect(feeds.filter((one) => shows(one, "disabled")).map((one) => one.id)).toEqual([3]);
    expect(feeds.filter((one) => shows(one, "failing")).map((one) => one.id)).toEqual([4]);
    expect(feeds.filter((one) => shows(one, null))).toHaveLength(4);
  });

  test("is ordered by a column, and by when a feed was added where that leaves two equal", () => {
    const rows = rowsOf(feeds, STATS, 4);
    const ids = (sort: Parameters<typeof ordered>[1]) => ordered(rows, sort).map((row) => row.feed.id);
    expect(ids("reports")).toEqual([1, 2, 3, 4]);
    expect(ids("articles")).toEqual([2, 1, 3, 4]);
    expect(ids("week")).toEqual([2, 1, 3, 4]);
    // 4 of 9 before 2 of 10; a feed with no article is last.
    expect(ids("rate")).toEqual([1, 2, 3, 4]);
    expect(ids("name")).toEqual([3, 2, 1, 4]);
    expect(ordered(rows, "name")).not.toBe(rows);
  });

  test("says what it lists, and what it does not", () => {
    expect(listLabel(null, 4)).toBe("All feeds · last 4 weeks");
    expect(listLabel("failing", 13)).toBe("Failing feeds · last 13 weeks");
    expect(noRows("failing", 4)).toBe("No enabled feed is failing.");
    expect(noRows("disabled", 4)).toBe("No feed is disabled.");
    expect(noRows(null, 0)).toBe("No feed is added yet.");
    expect(noRows("enabled", 0)).toBe("No feed is added yet.");
  });

  test("a row's split is the period's own, whatever the switch says now", () => {
    const counts: Counts = { articles: 9, reports: 4, auto: 2, review: 2, tokens: 0 };
    expect(splitWords({ auto_confirm: true }, counts)).toBe("2 automatic · 2 to review");
    // Switched off since: the two automatic reports are still said.
    expect(splitWords({ auto_confirm: false }, counts)).toBe("2 automatic · 2 to review");
    expect(splitWords({ auto_confirm: false }, { ...counts, auto: 0, review: 4 })).toBe(
      "all to review",
    );
    expect(splitWords({ auto_confirm: true }, { ...counts, auto: 0, review: 4 })).toBe(
      "0 automatic · 4 to review",
    );
    expect(splitWords({ auto_confirm: true }, { ...counts, reports: 0, auto: 0, review: 0 })).toBe(
      "none",
    );
    expect(barWords(counts)).toBe("2 confirmed automatically, 2 sent to review");
  });

  test("a row's bar is as long as its reports beside the most, and split by its two kinds", () => {
    const counts: Counts = { articles: 9, reports: 4, auto: 1, review: 3, tokens: 0 };
    // A quarter of the bar is automatic, however long the bar is.
    expect(barOf(counts, 8)).toEqual({ width: 50, auto: 25 });
    expect(barOf(counts, 4)).toEqual({ width: 100, auto: 25 });
    expect(barOf({ ...counts, reports: 0 }, 8)).toBeNull();
    expect(barOf(counts, 0)).toEqual({ width: 400, auto: 25 });
    // One automatic report beside a feed with hundreds: too short to
    // measure, and automatic all the same.
    expect(barOf({ ...counts, reports: 1, auto: 1, review: 0 }, 300)).toEqual({
      width: 0,
      auto: 100,
    });
  });

  test("how a feed's reading stands", () => {
    expect(readingOf(feeds[0]!)).toEqual({ chip: "ok", tone: "green", note: "read 14:05 · every 60 min" });
    expect(readingOf(feeds[2]!)).toEqual({ chip: "disabled", tone: "faint", note: "not read" });
    expect(readingOf(feeds[3]!)).toEqual({
      chip: "failing",
      tone: "redJob",
      note: "3 reads failed · not a feed",
    });
    expect(
      readingOf(feed(5, { consecutive_failures: 1, last_error: "fetch_blocked: Refused." })).note,
    ).toBe("1 read failed · fetch_blocked");
    expect(readingOf(feed(5, { consecutive_failures: 2, last_error: null })).note).toBe(
      "2 reads failed",
    );
    expect(readingOf(feed(6, { last_polled_at: null, next_poll_at: null }))).toEqual({
      chip: "never read",
      tone: "grey",
      note: "due at the next tick",
    });
    // While feed intake is off no tick queues its first read.
    expect(
      readingOf(feed(6, { last_polled_at: null, next_poll_at: null }), {
        feeds_enabled: false,
        auto_confirm: true,
        review_queue: true,
      }).note,
    ).toBe("waits for feed intake");
    expect(lastArticle(feeds[0]!)).toBe("2026-11-18");
    expect(lastArticle({ last_item_at: null })).toBe("none yet");
  });

  test("a switch says when the feed is due, from what the service answered", () => {
    const on = { feeds_enabled: true, auto_confirm: true, review_queue: true };
    expect(switchedWords({ name: "Wire", enabled: false, next_poll_at: null }, on)).toBe(
      "Wire is disabled. It is not read until it is enabled again; its articles and reports stay.",
    );
    expect(switchedWords({ name: "Wire", enabled: true, next_poll_at: null }, on)).toBe(
      "Wire is enabled. It is read at the next tick, within five minutes.",
    );
    // The read planned before it was switched off stays.
    expect(
      switchedWords({ name: "Wire", enabled: true, next_poll_at: "2026-11-19T15:05:00Z" }, null),
    ).toBe(
      "Wire is enabled. Its next read is due 2026-11-19 15:05; due feeds are picked up every five minutes.",
    );
    expect(
      switchedWords({ name: "Wire", enabled: true, next_poll_at: null }, { ...on, feeds_enabled: false }),
    ).toBe("Wire is enabled. Nothing is read while feed intake is switched off.");
  });

  test("the totals are of every feed, not of those the filter shows", () => {
    expect(totalsWords(rowsOf(feeds, STATS, 4), 4)).toBe(
      "In the last 4 weeks: 19 articles from 4 feeds, 6 reports made (2 confirmed automatically, 4 sent to review).",
    );
    expect(totalsWords(rowsOf([feeds[2]!], STATS, 13), 13)).toBe(
      "In the last 13 weeks: 0 articles from 1 feed, 0 reports made (0 confirmed automatically, 0 sent to review).",
    );
  });

  test("a deleted feed is carried to the list by name, with no count", () => {
    expect(readDeleted({ deletedFeed: { name: "Wire", items: 4 } })).toEqual({ name: "Wire" });
    for (const state of [null, undefined, {}, { deletedFeed: null }, { deletedFeed: { name: 3 } }, "x"]) {
      expect(readDeleted(state)).toBeNull();
    }
    expect(deletedWords({ name: "Wire" })).toBe(
      '"Wire" is no longer read. Its articles and the verdicts on them were deleted. The reports made from them stay.',
    );
  });
});

describe("a feed's settings and reading", () => {
  test("the interval in words, and what a field of it holds", () => {
    expect(everyWords(60)).toEqual({ text: "60 minutes", also: "1 hour" });
    expect(everyWords(1)).toEqual({ text: "1 minute", also: "" });
    expect(everyWords(90)).toEqual({ text: "90 minutes", also: "" });
    expect(everyWords(2880)).toEqual({ text: "2,880 minutes", also: "2 days" });
    expect(readMinutes(" 30 ")).toBe(30);
    expect(readMinutes("10080")).toBe(10080);
    for (const text of ["", "0", "10081", "1.5", "-3", "ten", "1e3"]) {
      expect(readMinutes(text), text).toBeNull();
    }
    expect(EVERY_REFUSED).toBe("Enter a whole number of minutes, from 1 to 10080.");
  });

  test("a saved interval says which read stays", () => {
    expect(savedWords(feed(1, { poll_minutes: 30 }))).toBe(
      "Saved. The read planned for 2026-11-19 15:05 stays; after it the feed is read every 30 minutes.",
    );
    expect(savedWords(feed(1, { poll_minutes: 1, next_poll_at: null }))).toBe(
      "Saved. The feed is due at the next tick; after it the feed is read every 1 minute.",
    );
    expect(savedWords(feed(1, { enabled: false }))).toBe(
      "Saved. It counts from the first read after the feed is enabled.",
    );
    expect(
      savedWords(feed(1, { poll_minutes: 30 }), {
        feeds_enabled: false,
        auto_confirm: true,
        review_queue: true,
      }),
    ).toBe("Saved. It counts from the first read after feed intake is switched on.");
  });

  test("automatic confirmation says what it comes to under the service's settings", () => {
    const all = { feeds_enabled: true, auto_confirm: true, review_queue: true };
    expect(autoNote(true, all)).toBe(
      "An article judged in scope with the confidence the service asks for (high, unless it is set lower) becomes a ready report with no human step. Everything else in scope waits in review.",
    );
    expect(autoNote(false)).toBe("Every report this feed creates waits in the review queue.");
    expect(autoNote(true, { ...all, auto_confirm: false })).toBe(
      "Automatic confirmation is switched off for all feeds in the service's settings (FEED_AUTO_CONFIRM is false), so every report this feed creates waits in the review queue.",
    );
    expect(autoNote(false, { ...all, review_queue: false })).toBe(
      "Every report this feed creates waits in the review queue. The review queue is switched off (FEED_REVIEW_QUEUE is false): an article in scope that is not confirmed automatically is left out.",
    );
  });

  test("the first read, and the facts of the reading", () => {
    expect(backfillWords(5)).toEqual({ value: "the newest 5", note: "older entries were skipped" });
    expect(backfillWords(0).value).toBe("nothing");
    expect(backfillWords(0).note).toBe("only entries first seen on a later read are judged");
    expect(readFacts(feed(1))).toEqual([
      { key: "Last read", value: "2026-11-19 14:05", note: "succeeded" },
      { key: "Failures in a row", value: "0", note: "" },
      { key: "Next read", value: "2026-11-19 15:05", note: "picked up within five minutes of that" },
    ]);
    const bad = feed(1, {
      consecutive_failures: 3,
      last_polled_at: "2026-11-19T13:05:00Z",
      last_success_at: "2026-11-19T10:05:00Z",
      next_poll_at: "2026-11-19T14:05:00Z",
      last_error: "network: A network request failed.",
    });
    expect(readFacts(bad)).toEqual([
      { key: "Last read", value: "2026-11-19 13:05", note: "failed" },
      { key: "Last success", value: "2026-11-19 10:05", note: "" },
      { key: "Failures in a row", value: "3", note: "" },
      { key: "Next read", value: "2026-11-19 14:05", note: "" },
    ]);
    expect(readFailure(bad)).toEqual({ code: "network", text: "A network request failed." });
    expect(readFailure(feed(1))).toBeNull();
    expect(readChip(bad)).toEqual({ chip: "failing", tone: "redJob" });
    expect(readChip(feed(1))).toEqual({ chip: "ok", tone: "green" });
    expect(readChip(feed(1, { enabled: false, consecutive_failures: 3 }))).toEqual({
      chip: "not read",
      tone: "faint",
    });
    const fresh = feed(1, { last_polled_at: null, next_poll_at: null });
    expect(readChip(fresh)).toEqual({ chip: "never read", tone: "grey" });
    expect(readFacts(fresh)).toEqual([
      { key: "Last read", value: "none yet", note: "" },
      { key: "Failures in a row", value: "0", note: "" },
      { key: "Next read", value: "at the next tick", note: "within five minutes" },
    ]);
    expect(readFacts(feed(1, { enabled: false })).at(-1)).toEqual({
      key: "Next read",
      value: "none",
      note: "the feed is disabled",
    });
    // No read is promised while feed intake is off, planned or not.
    const off = { feeds_enabled: false, auto_confirm: true, review_queue: true };
    for (const one of [feed(1), fresh]) {
      expect(readFacts(one, off).at(-1)).toEqual({
        key: "Next read",
        value: "none",
        note: "feed intake is switched off",
      });
    }
  });

  test("the address is whole for an operator's key and the host for another", () => {
    expect(addressOf(feed(1), true)).toBe("https://vendor.example/feed.xml");
    expect(addressOf(feed(1, { url: null }), true)).toBe("vendor.example");
    // An answer an operator's key read, on a page a lesser key now has.
    expect(addressOf(feed(1), false)).toBe("vendor.example");
  });

  test("the delete says what goes and what stays", () => {
    expect(deleteLines({ items: 61 })[1]).toBe(
      "Its 61 articles are deleted with the model's verdict on each, the ones judged out of scope included.",
    );
    expect(deleteLines({ items: 1 })[1]).toMatch(/^Its 1 article is deleted/);
    expect(deleteLines({ items: 0 })).toHaveLength(4);
    expect(deleteHint({ enabled: true })).toBe(
      "To stop reading it and keep all of this, disable the feed instead.",
    );
    expect(deleteHint({ enabled: false })).toMatch(/^The feed is disabled/);
  });
});

describe("the counts and the chart", () => {
  const weeks = weeksOf(STATS, 1);

  test("the four numbers", () => {
    expect(tilesOf(counted(weeks, 4), 4)).toEqual([
      { key: "Articles", value: "9", note: "2.3 a week" },
      { key: "Reports made", value: "4", note: "2 confirmed automatically · 2 sent to review" },
      { key: "Report rate", value: "44%", note: "4 of 9 articles became a report" },
      { key: "Triage tokens", value: "6k", note: "1k for each report made" },
    ]);
    const none = tilesOf({ articles: 0, reports: 0, auto: 0, review: 0, tokens: 0 }, 13);
    expect(none.map((tile) => [tile.value, tile.note])).toEqual([
      ["0", "0.0 a week"],
      ["0", "0 confirmed automatically · 0 sent to review"],
      ["–", "no article was found"],
      ["0", "no report was made"],
    ]);
    expect(shortCount(930)).toBe("930");
    expect(shortCount(17_820)).toBe("18k");
    expect(shortCount(999_499)).toBe("999k");
    expect(shortCount(1_240_000)).toBe("1.2M");
  });

  test("every week has a bar, scaled to the largest week made even", () => {
    const chart = chartOf(weeks, 4);
    expect([chart.top, chart.mid]).toEqual([6, 3]);
    expect(chart.bars).toHaveLength(13);
    expect(chart.bars.map((bar) => bar.counted)).toEqual([
      ...Array<boolean>(9).fill(false),
      ...Array<boolean>(4).fill(true),
    ]);
    expect(chartOf(weeks, 13).bars.every((bar) => bar.counted)).toBe(true);
    const first = chart.bars[0]!;
    expect(first.label).toBe("24 Aug");
    expect(first.title).toBe(
      "Week of 24 Aug: 1 confirmed automatically, 0 sent to review, 2 with no report",
    );
    // One of six is 27 of the plot's 160, less the gap; two of six, 53 less the gap.
    expect(first.segments).toEqual([
      { series: "auto", y: PLOT - 25, height: 25, top: false },
      { series: "none", y: PLOT - 25 - 2 - 51, height: 51, top: true },
    ]);
    expect(chart.bars[1]!.segments).toEqual([]);
    const tall = chart.bars[9]!.segments;
    expect(tall.map((segment) => segment.series)).toEqual(["auto", "review", "none"]);
    expect(tall.at(-1)!.top).toBe(true);
    // No bar stands taller than the plot, and its parts do not overlap.
    for (const bar of chart.bars) {
      let floor = PLOT;
      for (const segment of bar.segments) {
        expect(segment.y + segment.height).toBeLessThanOrEqual(floor);
        expect(segment.y).toBeGreaterThanOrEqual(0);
        floor = segment.y;
      }
    }
  });

  test("a bar of many short parts gives way at its tallest, and an empty chart has an axis", () => {
    const crowded: Week[] = [{ week: "2026-11-16", auto: 1, review: 1, none: 98, tokens: 0 }];
    const [bar] = chartOf(crowded, 4).bars;
    const heights = bar!.segments.map((segment) => segment.height);
    expect(heights.slice(0, 2)).toEqual([3, 3]);
    expect(bar!.segments.at(-1)!.y).toBe(0);
    expect(heights.reduce((sum, height) => sum + height, 4)).toBe(PLOT);
    const empty = chartOf(weeksOf(STATS, 9), 4);
    expect([empty.top, empty.mid]).toEqual([2, 1]);
    expect(empty.bars.every((one) => one.segments.length === 0)).toBe(true);
    // An odd largest week is rounded up.
    expect(chartOf([{ week: "2026-11-16", auto: 3, review: 0, none: 0, tokens: 0 }], 4).top).toBe(4);
  });

  test("a part's outline is square, or rounded above where it tops its bar", () => {
    expect(segmentPath({ series: "auto", y: 100, height: 60, top: false })).toBe(
      "M0,100H28V160H0Z",
    );
    expect(segmentPath({ series: "none", y: 40, height: 58, top: true })).toBe(
      "M0,98V44Q0,40 4,40H24Q28,40 28,44V98Z",
    );
    // A part lower than the corner is rounded by its own height.
    expect(segmentPath({ series: "none", y: 157, height: 3, top: true })).toBe(
      "M0,160V160Q0,157 3,157H25Q28,157 28,160V160Z",
    );
  });

  test("the note names the week that is not over and every way to no report", () => {
    expect(chartNote(weeks, 4)).toBe(
      'Each bar is the week that starts on that Monday; the week of 16 Nov is not over. The four weeks counted above are at full strength. "No report" is an article judged out of scope, one that is a report already, one that was skipped or still waits, or one whose judging failed.',
    );
    expect(chartNote(weeks, 13)).toContain("All thirteen weeks are counted above.");
    expect(weekLabel("2026-09-07")).toBe("7 Sep");
    expect(utcDay("2026-11-18T23:30:00-05:00")).toBe("2026-11-19");
    expect(utcDay(null)).toBe("");
  });
});

describe("an article", () => {
  const made = item(2, {
    state: "ingested",
    decision: "auto",
    verdict: VERDICT,
    scope_id: 3,
    prompt_version: "triage-1",
    triaged_at: "2026-11-14T09:06:00Z",
    report: { id: 7, title: "A loader", state: "ready", review_mode: "automatic" },
  });
  const rejected = item(3, {
    state: "out_of_scope",
    decision: "reject",
    verdict: { ...VERDICT, scope: "out_of_scope", article_kind: "news_summary" },
  });
  const failed = item(4, { state: "failed", error: "network: A network request failed." });

  test("is listed under one group, a skipped one under none", () => {
    expect(groupOf(made)).toBe("report");
    expect(groupOf(item(1))).toBe("waiting");
    expect(groupOf(item(1, { state: "triaging" }))).toBe("waiting");
    expect(groupOf(rejected)).toBe("out_of_scope");
    expect(groupOf(item(1, { state: "duplicate" }))).toBe("duplicate");
    expect(groupOf(failed)).toBe("failed");
    expect(groupOf(item(1, { state: "skipped" }))).toBeNull();
    const all = [item(1), made, rejected, failed, item(5, { state: "skipped" })];
    expect(listed(all, null)).toHaveLength(5);
    expect(listed(all, "report")).toEqual([made]);
    expect(listed(all, "duplicate")).toEqual([]);
  });

  test("the group and the article shown are in the address", () => {
    expect(readGroup(params("show=out_of_scope"))).toBe("out_of_scope");
    expect(readGroup(params("show=skipped"))).toBeNull();
    expect(writeGroup("failed", params("item=4")).toString()).toBe("item=4&show=failed");
    expect(writeGroup(null, params("show=failed")).toString()).toBe("");
    expect(readItem(params("item=4096"))).toBe(4096);
    for (const text of ["item=0", "item=x", "item=1.5", "item=-2", ""]) {
      expect(readItem(params(text)), text).toBeNull();
    }
    expect(writeItem(9, params("weeks=13")).toString()).toBe("weeks=13&item=9");
    expect(writeItem(null, params("item=9")).toString()).toBe("");
    // The one named if it is listed, else the first.
    expect(shownItem([made, rejected], 3)).toBe(rejected);
    expect(shownItem([made, rejected], 99)).toBe(made);
    expect(shownItem([made, rejected], null)).toBe(made);
    expect(shownItem([], 3)).toBeNull();
  });

  test("its chip and the line under its title", () => {
    expect(itemChip(made)).toEqual({ label: "report · automatic", tone: "blue" });
    expect(itemChip({ state: "ingested", decision: "review" })).toEqual({
      label: "report · to review",
      tone: "amber",
    });
    expect(itemChip({ state: "ingested", decision: "operator" }).label).toBe("report · by operator");
    expect(itemChip({ state: "ingested", decision: null }).label).toBe("report · by operator");
    expect(itemChip(rejected)).toEqual({ label: "out of scope", tone: "faint" });
    expect(itemChip(failed)).toEqual({ label: "failed", tone: "redJob" });
    expect(itemChip({ state: "triaging", decision: null }).label).toBe("being judged");
    expect(itemChip({ state: "new", decision: null }).label).toBe("waiting");
    expect(itemChip({ state: "skipped", decision: null }).label).toBe("skipped");
    expect(itemChip({ state: "duplicate", decision: "operator" }).label).toBe("duplicate");

    expect(itemSub(made)).toBe("Report: ready");
    expect(itemSub({ ...made, report: null })).toBe("Its report was deleted");
    expect(itemSub(rejected)).toBe("news summary · high confidence");
    expect(itemSub(failed)).toBe("Judging failed: network");
    expect(itemSub(item(1, { state: "failed" }))).toBe("Judging failed");
    expect(itemSub(item(1))).toBe("Waits for a triage job");
    expect(itemSub(item(1, { state: "triaging" }))).toBe("A triage job has it");
    expect(itemSub(item(1, { state: "duplicate" }))).toBe("Its article is a report already");
    expect(itemSub(item(1, { state: "skipped" }))).toBe("Older than the first read's limit");
    expect(itemTitle(item(8, { title: "  " }))).toBe("Item 8");
    expect(itemTitle(item(8, { title: null }))).toBe("Item 8");
    expect(itemDay(made)).toBe("2026-11-14");
    expect(itemDay(item(1, { published_at: null, discovered_at: "2026-11-15T00:10:00Z" }))).toBe(
      "2026-11-15",
    );
    expect(itemDates(made)).toBe("published 2026-11-14 · found 2026-11-14 09:05");
    expect(itemDates(item(1, { published_at: null }))).toBe(
      "no date of its own · found 2026-11-14 09:05",
    );
  });

  test("what became of it is said from what the service stored", () => {
    expect(itemWhat(made)).toMatch(/^Judged in scope with high confidence\./);
    // The confidence is the verdict's: the service can confirm at less than high.
    expect(itemWhat({ ...made, verdict: { ...VERDICT, confidence: "medium" } })).toBe(
      "Judged in scope with medium confidence. The report was confirmed with no human step and went on through the pipeline.",
    );
    expect(itemWhat({ ...made, verdict: null })).toMatch(/^Judged in scope\. The report was confirmed/);
    expect(itemWhat(rejected)).toMatch(/^Judged out of scope\./);
    expect(itemWhat(failed)).toBe("Its triage job failed, so the article was never judged.");
    // Left out with the queue off: the verdict says in scope, and so does not the sentence.
    const off = item(6, {
      state: "out_of_scope",
      decision: "reject",
      verdict: VERDICT,
      error: "review_queue_off: The review queue is off.",
    });
    expect(itemWhat(off)).toMatch(/^It would have waited for review, and was left out/);
    expect(itemWhat(off)).not.toContain("out of scope");
    expect(itemSub(off)).toBe("Left out: the review queue is off");
    expect(itemFailure(off)).toEqual({
      head: "Why it was left out",
      code: "review_queue_off",
      text: "The review queue is off.",
    });
    // A report made after the model declined: no verdict to speak of.
    const declined = item(7, {
      state: "ingested",
      decision: "review",
      error: "model_refused: The model declined to answer.",
      report: { id: 8, title: null, state: "awaiting_review", review_mode: "operator" },
    });
    expect(itemWhat(declined)).toMatch(/^The model gave no verdict on it/);
    expect(itemFailure(declined)!.head).toBe("Why it was not judged");
    expect(itemWhat({ ...declined, verdict: { ...VERDICT, scope: "borderline" }, error: null })).toBe(
      "Judged borderline. The report was sent to the review queue.",
    );
    expect(itemWhat({ ...declined, verdict: VERDICT, error: null })).toMatch(
      /^Judged in scope, without what automatic confirmation needs\./,
    );
    expect(itemWhat({ ...made, decision: "operator" })).toMatch(/^An operator made a report of it\./);
    expect(itemWhat(item(1, { state: "skipped" }))).toBe(
      "Older than the first read's limit, so it was never judged.",
    );
    expect(itemFailure(failed)).toEqual({
      head: "Why it was not judged",
      code: "network",
      text: "A network request failed.",
    });
    expect(itemFailure(made)).toBeNull();
    // Judged again, and the new job failed: its verdict is the one from
    // before, and the failure is of the new judging.
    const again = { ...rejected, state: "failed" as const, error: "network: A network request failed." };
    expect(itemWhat(again)).toBe(
      "Its last triage job failed, so it was not judged again. The verdict below is the one from before.",
    );
    expect(itemFailure(again)!.head).toBe("Why it was not judged again");
    // Sent to review because it could not be confirmed automatically: it has a report.
    expect(
      itemFailure({ ...made, decision: "review", error: "auto_confirm_text: The text broke a rule." })!
        .head,
    ).toBe("Why it was not confirmed automatically");
  });

  test("the note of its report follows the report's own state", () => {
    const of = (more: Partial<NonNullable<FeedItem["report"]>>, state = "ingested" as const) =>
      reportNote({
        ...made,
        state,
        decision: "operator",
        report: { id: 7, title: null, state: "ready", review_mode: "operator", ...more },
      });
    expect(reportNote(made)).toBe("Confirmed automatically; no operator read the text.");
    expect(of({ state: "ingesting" })).toBe(
      "Being fetched. It appears in the review queue when the ingest job finishes.",
    );
    // An operator's report that has been confirmed since is not "being fetched".
    expect(of({ state: "ready" })).toBe("Confirmed in the review queue.");
    expect(of({ state: "awaiting_review" })).toBe(
      "Waits in the review queue for its text to be confirmed.",
    );
    expect(of({ state: "failed" })).toBe("Its last job failed. Open the report for the reason.");
    expect(reportNote({ ...made, state: "duplicate" })).toBe(
      "The report that has this article. It was not created by this entry.",
    );
    expect(reportNote({ ...made, report: null })).toBe("");
  });

  test("what can be done with it", () => {
    expect([settled(rejected), settled(failed), settled(made), settled(item(1))]).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(settled({ state: "skipped" })).toBe(false);
    expect(actionNote(rejected)).toMatch(/^"Make a report" fetches the article/);
    expect(actionNote(item(1))).toBe("Nothing to do until it is judged.");
    expect(actionNote(made)).toBe(
      "Nothing to do here. Deleting the report keeps this entry and clears the link.",
    );
    expect(actionNote({ ...made, report: null })).toBe(
      "Nothing to do here. Its report was deleted; this entry stays.",
    );
    expect(actionNote(item(1, { state: "skipped" }))).toBe(
      "Nothing to do here: a skipped entry is never judged.",
    );
  });

  test("its verdict, and when it was judged", () => {
    expect(verdictFacts(made)).toEqual([
      { key: "Scope", value: "in_scope" },
      { key: "Confidence", value: "high" },
      { key: "Kind of article", value: "primary_research" },
    ]);
    expect(verdictFacts(item(1))).toEqual([]);
    expect(judgedWords(made)).toBe("Judged 2026-11-14 against scope version 3, with prompt triage-1.");
    expect(judgedWords(item(1))).toBe("Judged.");
  });

  test("the list says how many it has of how many", () => {
    const lead = "Every entry the feed has shown, newest first, whatever became of it.";
    expect(articlesLead(50, 61)).toBe(`${lead} The newest 50 of 61.`);
    expect(articlesLead(61, 61)).toBe(`${lead} All 61.`);
    expect(articlesLead(0, 0)).toBe(lead);
    expect(noArticles(12)).toBe("None of the newest 12 articles is in this group.");
    expect(noArticles(1)).toBe("The one article is not in this group.");
    expect(noArticles(0)).toBe("The feed has shown no article yet.");
  });
});

describe("Add a feed", () => {
  const check = (more: Partial<FeedCheck> = {}): FeedCheck => ({
    failure: null,
    entries: 20,
    left_out: 0,
    dated: 20,
    oldest_published_at: "2026-10-03T08:00:00Z",
    newest_published_at: "2026-11-18T08:00:00Z",
    newest: Array.from({ length: 20 }, (_, index) => ({
      title: `Entry ${index}`,
      link: `https://vendor.example/blog/${index}`,
      published_at: "2026-11-18T08:00:00Z",
    })),
    ...more,
  });

  test("a check's answer in the sentences drawn", () => {
    expect(checkWords(check())).toEqual({
      head: "20 entries, the newest from 2026-11-18",
      text: "The 20 entries span 46 days, about 3 a week. No entry was left out for its link.",
    });
    expect(entriesLabel(check())).toBe("Newest entries · 5 of 20");
    // Only some have a date; one was left out.
    expect(checkWords(check({ dated: 8, left_out: 1 })).text).toBe(
      "The 8 entries with a date span 46 days, about 1.2 a week. 1 entry was left out for its link.",
    );
    expect(checkWords(check({ left_out: 3 })).text).toMatch(
      /3 entries were left out for their link\.$/,
    );
    // Two entries of one instant span nothing: no rate is worked out.
    const twins = check({
      entries: 2,
      dated: 2,
      oldest_published_at: "2026-11-18T08:00:00Z",
      newest: check().newest.slice(0, 2),
    });
    expect(checkWords(twins)).toEqual({
      head: "2 entries, the newest from 2026-11-18",
      text: "No entry was left out for its link.",
    });
    expect(entriesLabel(twins)).toBe("Newest entries · 2 of 2");
    expect(
      checkWords(check({ dated: 0, oldest_published_at: null, newest_published_at: null })).head,
    ).toBe("20 entries, none with a date");
    expect(checkWords(check({ entries: 1, dated: 1, oldest_published_at: "2026-11-18T08:00:00Z" })).head).toBe(
      "1 entry, the newest from 2026-11-18",
    );
    const empty = check({
      entries: 0,
      dated: 0,
      oldest_published_at: null,
      newest_published_at: null,
      newest: [],
    });
    expect(checkWords(empty)).toEqual({
      head: "No entries",
      text: "A feed can be added once a check finds entries in it. No entry was left out for its link.",
    });
  });

  test("what the first read would judge", () => {
    expect(backfillHelp("5", 20)).toBe(
      "Of the 20 entries in the feed now, 15 older ones would be kept as skipped and never judged.",
    );
    expect(backfillHelp("19", 20)).toMatch(/1 older one would be kept/);
    expect(backfillHelp("50", 20)).toMatch(/0 older ones would be kept/);
    expect(backfillHelp("5", 1)).toMatch(/^Of the 1 entry in the feed now/);
    for (const none of ["0", "", "x"]) {
      expect(backfillHelp(none, 20)).toBe(
        "Nothing that is in the feed at its first read is judged; only entries that appear after it.",
      );
    }
  });

  test("the form becomes the request, or says what it refuses itself", () => {
    const form = {
      ...EMPTY_FORM,
      url: " https://vendor.example/feed.xml ",
      name: "  Vendor Six  ",
      auto: true,
      notes: "  ",
    };
    expect(feedBody(form)).toEqual({
      refused: null,
      body: {
        url: "https://vendor.example/feed.xml",
        name: "Vendor Six",
        kind: "primary",
        auto_confirm: true,
        poll_minutes: 240,
        backfill_limit: 5,
        notes: null,
        enabled: true,
      },
    });
    // An aggregator never confirms automatically, whatever was ticked before.
    const news = feedBody({ ...form, kind: "aggregator", notes: " News ", enabled: false, backfill: "0" });
    expect(news.body).toMatchObject({
      kind: "aggregator",
      auto_confirm: false,
      notes: "News",
      enabled: false,
      backfill_limit: 0,
    });
    expect(feedBody({ ...form, name: " ", every: "0", backfill: "501" })).toEqual({
      body: null,
      refused: {
        name: NO_NAME,
        poll_minutes: EVERY_REFUSED,
        backfill_limit: "Enter a whole number of entries, from 0 to 500.",
      },
    });
    expect(feedBody({ ...form, every: "1.5" }).refused).toEqual({ poll_minutes: EVERY_REFUSED });
  });

  test("the added feed says what becomes of it, as far as the settings are known", () => {
    const on = { feeds_enabled: true, auto_confirm: true, review_queue: true };
    const added = { enabled: true, backfill_limit: 5, auto_confirm: false };
    expect(addedChip(added)).toBe("never read");
    expect(addedChip({ enabled: false })).toBe("disabled");
    expect(addedWords(added, on)).toBe(
      "It is in the feed list and is read at the next tick, within five minutes. At its first read the newest 5 entries are judged and the older ones are kept as skipped. Every article in scope waits in the review queue.",
    );
    expect(addedWords({ ...added, backfill_limit: 1, auto_confirm: true }, on)).toBe(
      "It is in the feed list and is read at the next tick, within five minutes. At its first read the newest 1 entry is judged and the older ones are kept as skipped. Articles in scope are confirmed automatically where the model is sure enough.",
    );
    expect(addedWords({ ...added, backfill_limit: 0 }, { ...on, feeds_enabled: false })).toBe(
      "It is in the feed list. Nothing is read while feed intake is switched off. Nothing in the feed at its first read is judged. Every article in scope waits in the review queue.",
    );
    // The settings were not read: no promise of a read.
    expect(addedWords(added)).toMatch(/within five minutes, if feed intake is switched on\./);
    expect(addedWords({ ...added, auto_confirm: true }, { ...on, auto_confirm: false })).toMatch(
      /Every article in scope waits in the review queue\.$/,
    );
    expect(addedWords(added, { ...on, review_queue: false })).toMatch(
      /An article in scope is left out while the review queue is switched off\.$/,
    );
    expect(addedWords({ ...added, enabled: false }, on)).toBe(
      "It is in the feed list, disabled. It is not read until you enable it on the Feeds page.",
    );
  });
});
