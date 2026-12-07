// Confirm text (the canvas's ReviewText artboard): what the page says and
// works out, with no browser in it. The page is ReviewTextPage.tsx.
import type { ReportRow, ReportState } from "../api/client";
import { formatCount, formatDate } from "../components/formats";
import type { Mode } from "../follow/schedule";
import { deleteLines } from "../report/words";
import { followWhile, nextLine, placeLine, type Place } from "./place";
import { QUEUE_LIMIT, reportMeta } from "./queue";

/** How long the preview waits after the last key before it is drawn
    again: a text of thousands of lines takes a moment to render. */
export const PREVIEW_WAIT_MS = 250;

/** What the list of drafts is asked with: the queue's own request. */
export const DRAFTS_QUERY = { state: "awaiting_review", limit: QUEUE_LIMIT } as const;

/** The lines of a text, as the service counts them (design 6.10): the
    text between `\n` characters. An empty text is one empty line. */
export function lineCount(text: string): number {
  let count = 1;
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) count += 1;
  return count;
}

/** "1\n2\n3": the numbers of a gutter, one for each line. */
export function gutter(from: number, to: number): string {
  const numbers: string[] = [];
  for (let line = from; line <= to; line += 1) numbers.push(String(line));
  return numbers.join("\n");
}

/** "412 lines", "1 line". */
export function linesWords(count: number): string {
  return `${formatCount(count)} ${count === 1 ? "line" : "lines"}`;
}

/** The line under the title: "Sample Publisher One · published
    2026-11-06 · PDF · converted to 412 lines of Markdown", each part left
    out when the report has none; `converted` is null until the
    conversion is read. A report a feed made names the feed after its
    kind: "web page · from the feed Sample feed one". */
export function metaWords(
  report: Pick<ReportRow, "publisher" | "published_on" | "mime_type">,
  converted: number | null,
  feed: string | null = null,
): string {
  const kind = reportMeta({ publisher: null, mime_type: report.mime_type });
  return [
    report.publisher ?? "",
    report.published_on != null ? `published ${formatDate(report.published_on)}` : "",
    kind,
    feed !== null && feed !== "" ? `from the feed ${feed}` : "",
    converted !== null ? `converted to ${linesWords(converted)} of Markdown` : "",
  ]
    .filter((part) => part !== "")
    .join(" · ");
}

/** "Download original PDF" for a PDF, "Download original" otherwise. */
export function downloadWords(mime: string | null | undefined): string {
  const type = (mime ?? "").split(";")[0]!.trim().toLowerCase();
  return type === "application/pdf" ? "Download original PDF" : "Download original";
}

export { placeOf, type Place } from "./place";

/** "Text to confirm · 1 of 4". */
export function placeWords(place: Place | null): string {
  return placeLine("Text to confirm", place);
}

/** "Next draft · 2 of 4". */
export function nextWords(next: { at: number }, of: number): string {
  return nextLine("Next draft", next, of);
}

/** "· editable · 412 lines" beside the text area's label. */
export function draftWords(lines: number, state: "editable" | "confirmed" | "read only"): string {
  return `· ${state} · ${linesWords(lines)}`;
}

/** The dialog's sentence, with the lines of the text as it is typed. */
export function freezeWords(lines: number): string {
  const start =
    lines === 1
      ? "The one line is frozen as it is now."
      : `All ${formatCount(lines)} lines are frozen as they are now.`;
  return `${start} Every behavior and citation will point at these line numbers, so the text cannot be edited afterwards.`;
}

/** The green bar's sentence after "Text confirmed." */
export function confirmedWords(lines: number | null | undefined): string {
  if (lines == null) return "The text is frozen and figure capture has started.";
  return lines === 1
    ? "1 line is frozen and figure capture has started."
    : `${formatCount(lines)} lines are frozen and figure capture has started.`;
}

export const SAVED_WORDS = "Draft saved. Models see nothing until you confirm.";
export const UNSAVED_WORDS = "Not saved yet. Models see nothing until you confirm.";
export const UNEDITED_WORDS =
  "This is the conversion, not edited. Models see nothing until you confirm.";

/** What the text on the page is, for the words beside "Preview" and in
    the bar: the operator's with changes not saved, the converter's
    output as it came, or a draft that was edited and saved. `conversion`
    is null until the conversion is read. */
export function textIs(
  text: string,
  saved: string,
  conversion: string | null,
): "unsaved" | "unedited" | "saved" {
  if (text !== saved) return "unsaved";
  return conversion !== null && saved === conversion ? "unedited" : "saved";
}

/** The bar's words while the text can be sent. */
export function barWords(is: ReturnType<typeof textIs>): string {
  return is === "unsaved" ? UNSAVED_WORDS : is === "unedited" ? UNEDITED_WORDS : SAVED_WORDS;
}

/** Beside "Preview" while the page opens on it alone. */
export function previewWords(
  is: ReturnType<typeof textIs>,
  state: "editable" | "confirmed" | "read only",
): string {
  if (state === "confirmed") return "· the confirmed text";
  if (is === "unsaved") return "· your text as it will be shown · changes not saved";
  if (state === "read only") return "· read only · the draft as it will be shown";
  return is === "unedited"
    ? "· the text as it will be shown · not edited"
    : "· the saved draft as it will be shown";
}

/** Beside the two buttons that choose what stands next to the editor. */
export function sideWords(side: "preview" | "converted"): string {
  return side === "preview"
    ? "follows the draft as you type"
    : "read only · not changed by your edits";
}

/** Why a text that is on the page can no longer be sent. */
export function withdrawnWords(why: "moved" | "deleted" | "role" | "no key"): string {
  switch (why) {
    case "moved":
      return "This report is no longer awaiting review, so the text cannot be saved or confirmed. It stays here to read and copy.";
    case "deleted":
      return "This report no longer exists, so the text cannot be saved or confirmed. It stays here to read and copy.";
    case "role":
      return "This key cannot save or confirm the text: an operator key is needed. It stays here to read and copy.";
    case "no key":
      return "No key is in use, so the text cannot be saved or confirmed. It stays here to read and copy.";
  }
}

/** What "Reject this report?" says goes with the report: what its
    deletion takes, as the report's own page says it, and before that the
    text that is not saved. */
export function rejectLines(
  report: Parameters<typeof deleteLines>[0],
  unsaved: boolean,
): string[] {
  const lines = deleteLines(report);
  return unsaved
    ? ["The text you changed is not saved, and is lost with the report.", ...lines]
    : lines;
}

/** What the page says of a report whose text is not waiting to be
    confirmed when it is opened. */
export function notWaiting(report: Pick<ReportRow, "id" | "state" | "confirmed_at">): {
  head: string;
  text: string;
  /** Where the report's own page has something to show. */
  to: string;
} {
  const head = "This report's text is not waiting to be confirmed";
  if (report.confirmed_at != null) {
    return {
      head,
      text: `Its text was confirmed on ${formatDate(report.confirmed_at)} and is frozen.`,
      to: `/reports/${report.id}/text`,
    };
  }
  const text: Partial<Record<ReportState, string>> = {
    ingesting: "The report is still being fetched and converted. Its text can be reviewed when that is done.",
    failed: "The report failed before its text could be reviewed.",
  };
  return {
    head,
    text: text[report.state] ?? "The report is not awaiting review.",
    to: `/reports/${report.id}`,
  };
}

/** How the report is followed: every 5 seconds while its newest job is
    queued or running (after the confirmation), every 30 while it awaits
    review, which is how the page learns that the text was confirmed or
    the report deleted elsewhere; not otherwise. */
export function followMode(report: Pick<ReportRow, "state" | "latest_job">): Mode {
  return followWhile("awaiting_review", report);
}

/** A match of Find: where it starts and ends in the text, and its line. */
export type Match = { start: number; end: number; line: number };

/** The most matches Find counts: a letter typed into a long text matches
    tens of thousands of times, and nobody steps through them. */
const MATCH_LIMIT = 5000;

/** Every place `query` stands in `text`, as it is written, ignoring
    case; matches do not overlap. Nothing for an empty query. */
export function findAll(text: string, query: string, limit = MATCH_LIMIT): Match[] {
  if (query === "") return [];
  const hay = text.toLowerCase();
  const needle = query.toLowerCase();
  // A letter whose lower case is longer or shorter would move every
  // place after it: such a text is searched as it is written.
  const [source, wanted] =
    hay.length === text.length && needle.length === query.length ? [hay, needle] : [text, query];
  const found: Match[] = [];
  let line = 1;
  let counted = 0;
  for (
    let at = source.indexOf(wanted);
    at !== -1 && found.length < limit;
    at = source.indexOf(wanted, at + wanted.length)
  ) {
    for (let next = text.indexOf("\n", counted); next !== -1 && next < at; next = text.indexOf("\n", counted)) {
      line += 1;
      counted = next + 1;
    }
    found.push({ start: at, end: at + wanted.length, line });
  }
  return found;
}

/** "3 of 12", "No matches", "5,000 or more". */
export function matchWords(count: number, at: number | null, limit = MATCH_LIMIT): string {
  if (count === 0) return "No matches";
  const of = count >= limit ? `${formatCount(limit)} or more` : formatCount(count);
  return at === null ? of : `${formatCount(at + 1)} of ${of}`;
}

/** The match to go to from `at`: the next or the one before, going round. */
export function step(count: number, at: number | null, by: 1 | -1): number | null {
  if (count === 0) return null;
  if (at === null) return by === 1 ? 0 : count - 1;
  return (at + by + count) % count;
}

/** The first match at or after a place in the text (the caret), or the first. */
export function matchFrom(matches: readonly Match[], caret: number): number | null {
  if (matches.length === 0) return null;
  const index = matches.findIndex((match) => match.start >= caret);
  return index === -1 ? 0 : index;
}
