// Several reports of "Text to confirm" decided at once (the review
// queue): the words of the bar, the two questions and what a run came
// to, and the run itself, one request after another. No canvas artboard
// draws it.
import { ApiError } from "../api/error";
import { countOf, formatCount } from "../components/formats";
import { kindOf } from "../errors/place";

/** What is done to every report selected: its draft is confirmed as the
    service holds it, or the report is deleted. */
export type Bulk = "confirm" | "reject";

/** "3 selected", beside "Select all". */
export function selectedWords(count: number): string {
  return count === 0 ? "None selected" : `${formatCount(count)} selected`;
}

/** The name of a row's tick box. */
export function pickLabel(title: string): string {
  return `Select "${title}"`;
}

/** The question a dialog asks before anything is sent. */
export function bulkTitle(action: Bulk, count: number): string {
  if (action === "confirm") {
    return count === 1
      ? "Confirm and freeze the text of 1 report?"
      : `Confirm and freeze the text of ${formatCount(count)} reports?`;
  }
  return `Reject ${countOf(count, "report")}?`;
}

/** What the dialog says under its title. */
export function bulkText(action: Bulk, count: number): string {
  if (action === "confirm") {
    return count === 1
      ? "Its draft is confirmed as it is saved now, without being read here. Every behavior and citation will point at its line numbers, so the text cannot be edited afterwards."
      : "Each draft is confirmed as it is saved now, without being read here. Every behavior and citation will point at its line numbers, so the texts cannot be edited afterwards.";
  }
  return count === 1
    ? "The report is removed for good. This cannot be undone."
    : "The reports are removed for good. This cannot be undone.";
}

/** The dialog's list. */
export function bulkLines(action: Bulk, count: number): string[] {
  const one = count === 1;
  if (action === "confirm") {
    return [
      "Figure capture starts straight away.",
      one
        ? "The report comes back to this queue once, for figure selection."
        : "Each report comes back to this queue once, for figure selection.",
      "A draft that was saved again since this list was read is not confirmed.",
    ];
  }
  return [
    one
      ? "The original file, the text and everything made from them are deleted."
      : "The original files, the texts and everything made from them are deleted.",
    one ? "A job running for the report is stopped." : "A job running for one of them is stopped.",
  ];
}

/** The dialog's two buttons: the one that leaves, and the one that sends. */
export function bulkButtons(action: Bulk, count: number): { keep: string; send: string } {
  const one = count === 1;
  if (action === "confirm") {
    return {
      keep: one ? "Keep it waiting" : "Keep them waiting",
      send: one ? "Confirm and freeze" : `Confirm and freeze ${formatCount(count)}`,
    };
  }
  return {
    keep: one ? "Keep the report" : "Keep the reports",
    send: `Delete ${countOf(count, "report")}`,
  };
}

/** "Confirming 3 of 12…", while the requests are made. */
export function progressWords(action: Bulk, at: number, of: number): string {
  return `${action === "confirm" ? "Confirming" : "Deleting"} ${formatCount(at)} of ${formatCount(of)}…`;
}

/** What a run came to. */
export type BulkResult<T> = {
  /** The reports the service confirmed or deleted. */
  done: T[];
  /** Those it refused, each with its own words: the run went on. */
  refused: { row: T; text: string }[];
  /** What the run stopped at, or null when every report was tried. */
  stopped: unknown;
  /** The reports not decided when it stopped, the one it stopped at first. */
  left: T[];
};

/** Sends one request for each row, one after another, each once. A
    refusal that is about the one report (a conflict, a report that is
    gone, a text the service will not take) is recorded and the run goes
    on. Anything else would meet every report left (the key, the request
    limit, the service or the connection), so the run stops there. */
export async function sendEach<T>(
  rows: readonly T[],
  send: (row: T) => Promise<unknown>,
  onStep: (index: number) => void,
  /** Asked before each request: false ends the run with the rest unsent. */
  goOn: () => boolean = () => true,
): Promise<BulkResult<T>> {
  const done: T[] = [];
  const refused: BulkResult<T>["refused"] = [];
  for (const [index, row] of rows.entries()) {
    if (!goOn()) return { done, refused, stopped: null, left: rows.slice(index) };
    onStep(index);
    try {
      await send(row);
      done.push(row);
    } catch (failure) {
      if (!(failure instanceof ApiError) || kindOf(failure) !== "service") {
        return { done, refused, stopped: failure, left: rows.slice(index) };
      }
      refused.push({ row, text: failure.message });
    }
  }
  return { done, refused, stopped: null, left: [] };
}

/** What the page says of a run: how many were done, how many the service
    refused (their list follows), and how many were left when it stopped.
    The first of those was sent: whether it was stored is not always
    known, so they are not said to be untouched. */
export function outcomeWords(
  action: Bulk,
  done: number,
  refused: number,
  left: number,
): { done: string; refused: string | null; left: string | null } {
  const did = action === "confirm" ? "confirmed" : "deleted";
  return {
    done:
      done === 0
        ? // The request a run stopped at may have been stored.
          left > 0
          ? `No report is known to be ${did}.`
          : `No report was ${did}.`
        : action === "confirm"
          ? `${countOf(done, "text was", "texts were")} confirmed and frozen.`
          : `${countOf(done, "report was", "reports were")} deleted.`,
    refused: refused === 0 ? null : `${countOf(refused, "report was", "reports were")} not ${did}:`,
    left:
      left === 0
        ? null
        : `The run stopped with ${countOf(left, "report")} left; those still listed stay selected.`,
  };
}
