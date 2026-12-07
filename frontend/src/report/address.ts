// What a report's page has open, in its address (design 8.6, "Addresses"):
//
//   reports/7?behavior=4117   the panel of the behavior with that ID
//   reports/7?panel=details   the details panel (on each of the three tabs)
//   reports/7?show=check      the filter of the behaviors
//
// `behavior` wins over `panel`. A value the page does not know is dropped
// when the address is read. Pure.

export type Show = "all" | "unverified" | "inferred" | "check";
export const SHOWS: readonly Show[] = ["all", "unverified", "inferred", "check"];

export type Open = {
  /** The ID of the behavior whose panel is open, or null. */
  behavior: number | null;
  /** The details panel is open. */
  details: boolean;
  show: Show;
};

const ROW = /^[1-9]\d{0,17}$/;

/** A row's number from an address, or null when it is not one the page
    can name exactly (the service's IDs go beyond what a number holds). */
export function rowId(text: string): number | null {
  if (!ROW.test(text)) return null;
  const id = Number(text);
  return Number.isSafeInteger(id) ? id : null;
}

export function readOpen(params: URLSearchParams): Open {
  const id = params.get("behavior");
  const behavior = id !== null ? rowId(id) : null;
  const show = params.get("show");
  return {
    behavior,
    details: behavior === null && params.get("panel") === "details",
    show: show !== null && (SHOWS as readonly string[]).includes(show) && show !== "all"
      ? (show as Show)
      : "all",
  };
}

/** `before` with what is open written into it; every other parameter stays. */
export function writeOpen(open: Open, before: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(before);
  next.delete("behavior");
  next.delete("panel");
  next.delete("show");
  if (open.show !== "all") next.set("show", open.show);
  if (open.behavior !== null) next.set("behavior", String(open.behavior));
  else if (open.details) next.set("panel", "details");
  return next;
}

/** The three tabs of a report, and the address of each. */
export type Tab = "evidence" | "text" | "figures";

/** The tab an address under `reports/{id}` is of. */
export function tabOf(pathname: string): Tab {
  const last = pathname.split("/").filter((part) => part !== "").pop();
  return last === "text" || last === "figures" ? last : "evidence";
}

export function tabAddress(id: number, tab: Tab): string {
  return tab === "evidence" ? `/reports/${id}` : `/reports/${id}/${tab}`;
}

/** The address of a behavior on a report's evidence. */
export function behaviorAddress(reportId: number, behaviorId: number): string {
  return `/reports/${reportId}?behavior=${behaviorId}`;
}

/** Where "← Back to results" goes: the search a history entry carries, when
    it is an address of the page after a search and of nothing else. */
export function resultsOf(state: unknown): string | null {
  if (state === null || typeof state !== "object") return null;
  const results = (state as { results?: unknown }).results;
  return typeof results === "string" && /^\/search(\?|$)/.test(results) ? results : null;
}
