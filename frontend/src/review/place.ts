// What the two review pages (Confirm text, Select figures) work out the
// same way: a report's place among those that wait for the same thing,
// and how the report is followed. Pure.
import type { ReportRow, ReportState } from "../api/client";
import { formatCount } from "../components/formats";
import type { Mode } from "../follow/schedule";
import { underWay } from "../follow/schedule";
import { oldestFirst } from "./queue";

/** Where a report stands among those that wait, the longest wait first
    as the queue lists them. */
export type Place = {
  /** From 1; null when the list does not have the report. */
  at: number | null;
  of: number;
  /** The report after this one, with its place; null for the last. */
  next: { id: number; at: number } | null;
};

export function placeOf(rows: readonly Pick<ReportRow, "id" | "updated_at">[], id: number): Place {
  const ordered = oldestFirst(rows);
  const index = ordered.findIndex((row) => row.id === id);
  if (index === -1) return { at: null, of: ordered.length, next: null };
  const after = ordered[index + 1];
  return {
    at: index + 1,
    of: ordered.length,
    next: after !== undefined ? { id: after.id, at: index + 2 } : null,
  };
}

/** "Text to confirm · 1 of 4"; `what` alone when the list does not have
    the report. */
export function placeLine(what: string, place: Place | null): string {
  return place === null || place.at === null
    ? what
    : `${what} · ${formatCount(place.at)} of ${formatCount(place.of)}`;
}

/** "Next draft · 2 of 4". */
export function nextLine(what: string, next: { at: number }, of: number): string {
  return `${what} · ${formatCount(next.at)} of ${formatCount(of)}`;
}

/** How a review page follows its report: every 5 seconds while its
    newest job is queued or running (after the confirmation), every 30
    while it waits for the operator in `waiting`, which is how the page
    learns that the report was confirmed or deleted elsewhere; not
    otherwise. */
export function followWhile(
  waiting: ReportState,
  report: Pick<ReportRow, "state" | "latest_job">,
): Mode {
  if (underWay(report.latest_job?.state)) return "active";
  return report.state === waiting ? "idle" : "off";
}
