// Select figures (the canvas's ReviewFigures artboard): what the page
// says and works out, with no browser in it. The page is
// ReviewFiguresPage.tsx.
import type {
  FigureDecision,
  FigureList,
  FigureRow,
  ReportRow,
  ReportState,
} from "../api/client";
import { formatCount } from "../components/formats";
import type { Mode } from "../follow/schedule";
import { followWhile, nextLine, placeLine, type Place } from "./place";
import { QUEUE_LIMIT } from "./queue";

export type Relevance = FigureRow["relevance"];
export type Capture = NonNullable<FigureList["capture"]>;

/** What the list of reports that wait is asked with: the queue's own request. */
export const FIGURES_QUERY = { state: "awaiting_figure_selection", limit: QUEUE_LIMIT } as const;

/** Every 30 seconds while the report awaits figure selection, every 5
    while its newest job is queued or running, not otherwise. */
export function followMode(report: Pick<ReportRow, "state" | "latest_job">): Mode {
  return followWhile("awaiting_figure_selection", report);
}

/** "Figures to select · 1 of 2". */
export function placeWords(place: Place | null): string {
  return placeLine("Figures to select", place);
}

/** "Next report · 2 of 2". */
export function nextWords(next: { at: number }, of: number): string {
  return nextLine("Next report", next, of);
}

export const SKIP_WORDS = "Skip to next report →";

/** What "Keep" and "Drop" store. */
export const KEEP: FigureDecision = "relevant";
export const DROP: FigureDecision = "irrelevant";

/** A decision the service stored, and when its answer arrived, on the
    page's count of requests and answers. */
export type Stored = { figure: FigureRow; at: number };

/** The figures as the page holds them: the list as it was read, with
    every decision that was stored after that list was asked for. A list
    asked before a decision was stored can still say "undecided" of the
    figure when it arrives; the decision's own answer is the newer word. */
export function withStored(
  list: readonly FigureRow[],
  asked: number,
  stored: ReadonlyMap<number, Stored>,
): FigureRow[] {
  return list.map((figure) => {
    const decided = stored.get(figure.id);
    return decided !== undefined && decided.at > asked ? decided.figure : figure;
  });
}

export type Counts = { kept: number; dropped: number; undecided: number };

export function countsOf(figures: readonly Pick<FigureRow, "relevance">[]): Counts {
  const counts = { kept: 0, dropped: 0, undecided: 0 };
  for (const figure of figures) {
    if (figure.relevance === "relevant") counts.kept += 1;
    else if (figure.relevance === "irrelevant") counts.dropped += 1;
    else counts.undecided += 1;
  }
  return counts;
}

/** "Decide the remaining 6 figures to continue." */
export function blockedWords(undecided: number): string {
  return undecided === 1
    ? "Decide the remaining figure to continue."
    : `Decide the remaining ${formatCount(undecided)} figures to continue.`;
}

/** "Confirm selection · describe 6 figures". */
export function confirmWords(kept: number): string {
  const what =
    kept === 0 ? "no figures" : kept === 1 ? "1 figure" : `${formatCount(kept)} figures`;
  return `Confirm selection · describe ${what}`;
}

/** The green bar's sentence after "Selection confirmed." */
export function confirmedWords(kept: number): string {
  const end = "Nothing more is needed from you on this report.";
  if (kept === 0) return `No figure was kept, so extraction runs next. ${end}`;
  return kept === 1
    ? `1 figure is being described, then extraction runs. ${end}`
    : `${formatCount(kept)} figures are being described, then extraction runs. ${end}`;
}

/** Why the capture job left a reference out, in words. The reasons are
    fixed words of the service (`ingest/capture.py`, the fetcher's
    codes); the API document does not list them, so one the page does
    not know is shown in its own words. */
const SKIPPED: Record<string, string> = {
  too_large: "too large",
  not_an_image: "not an image",
  invalid_reference: "not a usable reference",
  unsupported_reference: "a reference of a kind that is not captured",
  unreachable: "could not be reached",
  over_limit: "beyond the limit of references",
  not_reached: "not reached in time",
  over_budget: "beyond the space allowed",
  fetch_blocked: "blocked",
  fetch_failed: "could not be fetched",
  fetch_status: "refused by its host",
  unsupported_type: "not a supported type",
};

export function reasonWords(reason: string): string {
  return SKIPPED[reason] ?? reason.replace(/_/g, " ");
}

/** "1 skipped (too large)", "3 skipped (2 too large, 1 not an image)";
    empty when nothing was skipped. */
export function skippedWords(skipped: Readonly<Record<string, number>>): string {
  const reasons = Object.entries(skipped)
    .filter(([, count]) => count > 0)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const total = reasons.reduce((sum, [, count]) => sum + count, 0);
  if (total === 0) return "";
  const why =
    reasons.length === 1
      ? reasonWords(reasons[0]![0])
      : reasons.map(([reason, count]) => `${formatCount(count)} ${reasonWords(reason)}`).join(", ");
  return `${formatCount(total)} skipped (${why})`;
}

const KEPT_WORDS =
  "Kept figures get a description and a text transcription and become searchable. Dropped figures are stored but not described.";

/** The line under the title: "Sample Publisher One · 9 image references
    found · 7 captured · 1 repeated image · 1 skipped (too large). Kept
    figures get …". The counts are left out while the capture job's are
    not known, and a count of none repeated or none skipped is left out. */
export function metaWords(publisher: string | null | undefined, capture: Capture | null): string {
  const parts = [publisher ?? ""];
  if (capture !== null) {
    parts.push(
      `${formatCount(capture.references)} image ${capture.references === 1 ? "reference" : "references"} found`,
      `${formatCount(capture.captured)} captured`,
      capture.duplicates === 0
        ? ""
        : `${formatCount(capture.duplicates)} repeated ${capture.duplicates === 1 ? "image" : "images"}`,
      skippedWords(capture.skipped),
    );
  }
  const counts = parts.filter((part) => part !== "").join(" · ");
  return counts === "" ? KEPT_WORDS : `${counts}. ${KEPT_WORDS}`;
}

export const figureLabel = (figure: Pick<FigureRow, "ordinal">) => `F${figure.ordinal}`;

/** "anchors at L18"; "no line" for a figure on none. */
export function anchorWords(figure: Pick<FigureRow, "anchor_line">): string {
  return figure.anchor_line === null ? "no line" : `anchors at L${figure.anchor_line}`;
}

/** "1280×720"; empty when the size is not known. */
export function sizeWords(figure: Pick<FigureRow, "width" | "height">): string {
  return figure.width === null || figure.height === null ? "" : `${figure.width}×${figure.height}`;
}

/** "F1 · anchors at L18 · 1280×720". */
export function metaLine(figure: Pick<FigureRow, "ordinal" | "anchor_line" | "width" | "height">): string {
  return [figureLabel(figure), anchorWords(figure), sizeWords(figure)]
    .filter((part) => part !== "")
    .join(" · ");
}

/** What stands in the viewer's box until the picture is there: "F3 · 1100×420". */
export function viewerLabel(figure: Pick<FigureRow, "ordinal" | "width" | "height">): string {
  return [figureLabel(figure), sizeWords(figure)].filter((part) => part !== "").join(" · ");
}

/** "Figure 3 of 7": the figure's place among the report's. */
export function viewerTitle(at: number, of: number): string {
  return `Figure ${formatCount(at)} of ${formatCount(of)}`;
}

/** What the page first saw of a figure: what the capture job (or
    another client) had made of it before any decision made here. */
export type Seen = Pick<FigureRow, "relevance" | "relevance_source">;

function choiceOf(relevance: Relevance): "keep" | "drop" | null {
  return relevance === "relevant" ? "keep" : relevance === "irrelevant" ? "drop" : null;
}

/** "Suggested drop · smaller than 64 pixels on one side": a decision
    that is not an operator's. The service's one heuristic marks an image
    under 64 pixels on a side irrelevant (design 6.10). */
function suggested(seen: Seen): string {
  const choice = choiceOf(seen.relevance);
  if (choice === null) return "No suggestion";
  if (seen.relevance_source === "heuristic") {
    return choice === "drop"
      ? "Suggested drop · smaller than 64 pixels on one side"
      : "Suggested keep";
  }
  if (seen.relevance_source === "model") return `Suggested ${choice} · by a model`;
  return choice === "keep" ? "Kept" : "Dropped";
}

/** The line under a figure's numbers, and whether it is the amber of a
    figure that still has to be decided.
    - Not decided: "No suggestion".
    - Decided by the capture job: its suggestion.
    - Decided by an operator: "Your decision · there was no suggestion"
      or "Your decision · suggestion was drop" when the decision was made
      on this page and differs from what the page first saw; the
      suggestion itself when it agrees with it; "Your decision" alone
      when the page never saw what was suggested (the service keeps the
      operator's decision in its place); "Decided by an operator" for a
      decision this page did not make. */
export function noteOf(
  figure: Seen,
  seen: Seen | undefined,
  mine: boolean,
): { text: string; decided: boolean } {
  const choice = choiceOf(figure.relevance);
  if (choice === null) return { text: "No suggestion", decided: false };
  if (figure.relevance_source !== "operator") return { text: suggested(figure), decided: true };
  if (!mine) return { text: "Decided by an operator", decided: true };
  if (seen === undefined || seen.relevance_source === "operator") {
    return { text: "Your decision", decided: true };
  }
  const before = choiceOf(seen.relevance);
  if (before === null) return { text: "Your decision · there was no suggestion", decided: true };
  if (before === choice) return { text: suggested(seen), decided: true };
  return { text: `Your decision · suggestion was ${before}`, decided: true };
}

/** What stands for the two buttons once nothing can be sent. */
export const DECISION: Record<Relevance, string> = {
  relevant: "Kept",
  irrelevant: "Dropped",
  undecided: "Not decided",
};

/** The figure to go to from `at`: the next or the one before, round the
    ends, as the artboard's "←" and "→" go. */
export function step(count: number, at: number, by: 1 | -1): number {
  return (at + by + count) % count;
}

/** The figure the viewer goes to by itself once the one at `at` has been
    decided in it: the next in order, and none after the last. It does
    not go round the ends as the arrows do. */
export function following(count: number, at: number): number | null {
  return at >= 0 && at < count - 1 ? at + 1 : null;
}

/** How long after the viewer has gone on by itself a press on its "Keep"
    or "Drop" is not taken, in milliseconds: the second press of a double
    click arrives on the next figure's button, which is where the first
    one's was. */
export const MOVED_ON_MS = 300;

/** Why the figures on the page can no longer be decided. */
export function withdrawnWords(why: "moved" | "deleted" | "role" | "no key" | "refused"): string {
  switch (why) {
    case "moved":
      return "This report is no longer awaiting figure selection, so its figures cannot be decided or confirmed here. They stay as they were last read.";
    case "deleted":
      return "This report no longer exists, so its figures cannot be decided or confirmed. They stay as they were last read.";
    case "role":
      return "This key cannot decide figures or confirm the selection: an operator key is needed.";
    case "no key":
      return "No key is in use, so no figure can be decided and the selection cannot be confirmed.";
    case "refused":
      return "The service refused the last request, so nothing more is sent until the report has been read again.";
  }
}

const NOT_WAITING: Record<ReportState, string> = {
  ingesting: "The report is still being fetched and converted. Its figures are captured after its text is confirmed.",
  awaiting_review: "Its text has to be confirmed first. The figures are captured after that.",
  capturing_figures: "Its figures are still being captured. The report comes back to the queue when that is done.",
  awaiting_figure_selection: "",
  enriching: "Its figures were selected, and the selection cannot be changed.",
  ready: "Its figures were selected, and the selection cannot be changed.",
  failed: "The report failed, so there is nothing to select.",
};

/** What the page says of a report whose figures are not waiting to be
    selected when it is opened. */
export function notWaiting(report: Pick<ReportRow, "id" | "state" | "confirmed_at">): {
  head: string;
  text: string;
  /** Where the report's own page has something to show. */
  to: string;
} {
  const selected = report.state === "enriching" || report.state === "ready";
  return {
    head: "This report's figures are not waiting to be selected",
    text: NOT_WAITING[report.state],
    to: selected ? `/reports/${report.id}/figures` : `/reports/${report.id}`,
  };
}
