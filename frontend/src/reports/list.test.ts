import { expect, test } from "vitest";
import {
  groupLabel,
  GROUPS,
  listQueries,
  mergePages,
  PAGE,
  readList,
  signature,
  STATES,
  totalOf,
  totalWords,
  writeList,
  type Counts,
  type ReportRow,
  type ReportState,
} from "./list";

const params = (text: string) => new URLSearchParams(text);

const row = (id: number, state: ReportState = "ready") => ({ id, state }) as ReportRow;

const COUNTS: Counts = {
  reports: {
    ingesting: 3,
    awaiting_review: 4,
    capturing_figures: 1,
    awaiting_figure_selection: 2,
    enriching: 5,
    ready: 196,
    failed: 1,
  },
  unresolved_mentions: 11,
};

test("every report state belongs to exactly one choice of the State filter", () => {
  const states: ReportState[] = [
    "ingesting",
    "awaiting_review",
    "capturing_figures",
    "awaiting_figure_selection",
    "enriching",
    "ready",
    "failed",
  ];
  const covered = GROUPS.flatMap((group) => STATES[group] ?? []);
  expect([...covered].sort()).toEqual([...states].sort());
});

test("the list's state is read from the address and written back", () => {
  expect(readList(params(""))).toEqual({ group: "all", find: "", before: null });
  expect(readList(params("state=waiting&find=edr&before=120"))).toEqual({
    group: "waiting",
    find: "edr",
    before: 120,
  });
  for (const group of GROUPS) {
    const view = { group, find: "a b", before: 7 };
    expect(readList(writeList(view))).toEqual(view);
  }
  expect(writeList({ group: "all", find: "", before: null }).toString()).toBe("");
  expect(writeList({ group: "ready", find: "", before: null }).toString()).toBe("state=ready");
});

test("what the service would refuse is left out of the list's state", () => {
  expect(readList(params("state=all")).group).toBe("all");
  expect(readList(params("state=enriching")).group).toBe("all");
  expect(readList(params("before=0")).before).toBeNull();
  expect(readList(params("before=-3")).before).toBeNull();
  expect(readList(params("before=1.5")).before).toBeNull();
  expect(readList(params(`find=${"x".repeat(300)}`)).find).toHaveLength(200);
  expect(readList(params("find=a%00b")).find).toBe("ab");
});

test("writing the list's state keeps the search filters", () => {
  const address = params("platform=Windows&state=ready&before=9");
  writeList({ group: "failed", find: "", before: null }, address);
  expect(address.toString()).toBe("platform=Windows&state=failed");
});

test("one request for all or for one state, one for each state otherwise", () => {
  expect(listQueries({ group: "all", find: "", before: null })).toEqual([{ limit: 51 }]);
  expect(listQueries({ group: "ready", find: " edr ", before: 40 })).toEqual([
    { state: "ready", limit: 51, q: "edr", before: 40 },
  ]);
  expect(listQueries({ group: "waiting", find: "", before: null })).toEqual([
    { state: "awaiting_review", limit: 51 },
    { state: "awaiting_figure_selection", limit: 51 },
  ]);
  expect(listQueries({ group: "running", find: "", before: 9 }).map((query) => query.state)).toEqual([
    "ingesting",
    "capturing_figures",
    "enriching",
  ]);
  expect(listQueries({ group: "failed", find: "", before: null })).toEqual([
    { state: "failed", limit: 51 },
  ]);
});

test("several lists become one, newest first", () => {
  const merged = mergePages([
    [row(9, "awaiting_review"), row(4, "awaiting_review")],
    [row(7, "awaiting_figure_selection"), row(5, "awaiting_figure_selection")],
  ]);
  expect(merged.rows.map((one) => one.id)).toEqual([9, 7, 5, 4]);
  expect(merged.older).toBe(false);
  expect(mergePages([]).rows).toEqual([]);
  expect(mergePages([[row(3)], [row(3)]]).rows).toHaveLength(1);
});

test("a page shows 50 rows and says when older ones exist", () => {
  const ids = (from: number, count: number) =>
    Array.from({ length: count }, (_, index) => row(from - index));
  const full = mergePages([ids(100, 51)]);
  expect(full.rows).toHaveLength(PAGE);
  expect(full.rows.at(-1)!.id).toBe(51);
  expect(full.older).toBe(true);
  expect(mergePages([ids(100, 50)]).older).toBe(false);
  // Two states with 30 rows each: the newest 50 of the 60.
  const even = Array.from({ length: 30 }, (_, index) => row(200 - 2 * index));
  const odd = Array.from({ length: 30 }, (_, index) => row(199 - 2 * index));
  const two = mergePages([even, odd]);
  expect(two.rows.map((one) => one.id)).toEqual(Array.from({ length: 50 }, (_, index) => 200 - index));
  expect(two.older).toBe(true);
});

test("the totals of the State filter come from the counts", () => {
  expect(totalOf("all", COUNTS)).toBe(212);
  expect(totalWords("all", COUNTS, true)).toBe("212 reports");
  expect(totalWords("ready", COUNTS, true)).toBe("196 ready reports");
  expect(totalWords("waiting", COUNTS, true)).toBe("6 reports waiting on you");
  expect(totalWords("waiting", COUNTS, false)).toBe("6 reports waiting on an operator");
  expect(totalWords("running", COUNTS, true)).toBe("9 reports in progress");
  expect(totalWords("failed", COUNTS, true)).toBe("1 failed report");
  expect(totalWords("all", { reports: { ready: 1 }, unresolved_mentions: 0 }, true)).toBe("1 report");
  expect(totalWords("ready", { reports: {}, unresolved_mentions: 0 }, true)).toBe("0 ready reports");
});

test("the State chips are named as drawn, and for whom the reports wait", () => {
  expect(GROUPS.map((group) => groupLabel(group, true))).toEqual([
    "All",
    "Ready",
    "Waiting on you",
    "In progress",
    "Failed",
  ]);
  expect(groupLabel("waiting", false)).toBe("Waiting on an operator");
});

test("the signature changes when a row's state does", () => {
  expect(signature([row(2, "ready"), row(1, "enriching")])).toBe("2:ready,1:enriching");
  expect(signature([])).toBe("");
});
