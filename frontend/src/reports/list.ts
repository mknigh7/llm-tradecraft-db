// The Reports list (the canvas's SearchLedger artboard): what of it is in
// the address, which report states each choice of the State filter
// stands for, how the lists of several states become one, and the totals
// of `GET /counts`. Pure.
//
// The list's own query parameters, beside the search filters of
// search/address.ts:
//
//   state   `ready`, `waiting`, `running` or `failed`; left out for all
//   find    text the title or the publisher must contain
//   before  the ID the page ends before (an older page)
import type { components } from "../api/schema";
import { countOf } from "../components/formats";

export type ReportState = components["schemas"]["ReportState"];
export type ReportRow = components["schemas"]["ReportSummary"];
export type Counts = components["schemas"]["CountsOut"];

export const GROUPS = ["all", "ready", "waiting", "running", "failed"] as const;
export type Group = (typeof GROUPS)[number];

/** The report states of each choice. Null is every state. */
export const STATES: Record<Group, readonly ReportState[] | null> = {
  all: null,
  ready: ["ready"],
  waiting: ["awaiting_review", "awaiting_figure_selection"],
  running: ["ingesting", "capturing_figures", "enriching"],
  failed: ["failed"],
};

/** How many rows a page of the list shows. One more is asked for, to
    know whether older ones exist. */
export const PAGE = 50;
/** `q` of `GET /reports` takes at most this many characters. */
const MAX_FIND = 200;
const MAX_ID = 9_007_199_254_740_991;

export type ListView = { group: Group; find: string; before: number | null };

const LIST_PARAMS = ["state", "find", "before"] as const;

/** The list's state from an address. Anything the service would refuse
    is left out. */
export function readList(params: URLSearchParams): ListView {
  const state = params.get("state");
  const before = params.get("before") ?? "";
  const id = /^[1-9]\d{0,15}$/.test(before) ? Number(before) : null;
  return {
    group: GROUPS.find((group) => group !== "all" && group === state) ?? "all",
    find: (params.get("find") ?? "").split("\u0000").join("").slice(0, MAX_FIND),
    before: id !== null && id <= MAX_ID ? id : null,
  };
}

/** Writes the list's state into `params` in place of what it had. Other
    parameters stay. */
export function writeList(view: ListView, params = new URLSearchParams()): URLSearchParams {
  for (const param of LIST_PARAMS) params.delete(param);
  if (view.group !== "all") params.set("state", view.group);
  if (view.find !== "") params.set("find", view.find);
  if (view.before !== null) params.set("before", String(view.before));
  return params;
}

export type ListQuery = { state?: ReportState; q?: string; before?: number; limit: number };

/** The requests of one page of the list: one for a choice of one state
    or of all, one for each state otherwise, since `GET /reports` takes
    one state. */
export function listQueries(view: ListView): ListQuery[] {
  const base: ListQuery = { limit: PAGE + 1 };
  const find = view.find.trim();
  if (find !== "") base.q = find;
  if (view.before !== null) base.before = view.before;
  const states = STATES[view.group];
  return states === null ? [base] : states.map((state) => ({ state, ...base }));
}

/** One page from the answers of `listQueries`: the newest first, as each
    answer is, and whether older rows exist. Every answer holds its
    state's newest 51, so the newest 50 of them all are the newest 50. */
export function mergePages(answers: readonly (readonly ReportRow[])[]): {
  rows: ReportRow[];
  older: boolean;
} {
  const seen = new Set<number>();
  const all: ReportRow[] = [];
  for (const row of answers.flat()) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    all.push(row);
  }
  all.sort((a, b) => b.id - a.id);
  return { rows: all.slice(0, PAGE), older: all.length > PAGE };
}

/** How many reports a choice of the State filter covers. */
export function totalOf(group: Group, counts: Counts): number {
  const states = STATES[group] ?? (Object.keys(counts.reports) as ReportState[]);
  return states.reduce((sum, state) => sum + (counts.reports[state] ?? 0), 0);
}

/** "212 reports", "196 ready reports", "6 reports waiting on you". An
    operator is "you"; for another key the reports wait on an operator. */
export function totalWords(group: Group, counts: Counts, operator: boolean): string {
  const total = totalOf(group, counts);
  switch (group) {
    case "all":
      return countOf(total, "report");
    case "ready":
      return countOf(total, "ready report");
    case "waiting":
      return `${countOf(total, "report")} waiting on ${operator ? "you" : "an operator"}`;
    case "running":
      return `${countOf(total, "report")} in progress`;
    case "failed":
      return countOf(total, "failed report");
  }
}

/** The State filter's chips, as drawn. */
export function groupLabel(group: Group, operator: boolean): string {
  switch (group) {
    case "all":
      return "All";
    case "ready":
      return "Ready";
    case "waiting":
      return operator ? "Waiting on you" : "Waiting on an operator";
    case "running":
      return "In progress";
    case "failed":
      return "Failed";
  }
}

/** What stands for the rows in the list's address-independent state: the
    IDs and states shown, so that a change is seen. */
export function signature(rows: readonly ReportRow[]): string {
  return rows.map((row) => `${row.id}:${row.state}`).join(",");
}
