// The words of the key page (the canvas's KeyEntry artboard), and the
// ones that depend on an answer.
import type { ApiError } from "../api/error";
import type { Role } from "../app/routes";

export const HEADING = { first: "Enter your API key", again: "Enter your API key again" };

export const LEAD = {
  first: "Every page of this service needs a key. Paste yours to start.",
  again:
    "The service no longer accepts the key this session was using. Nothing you had saved is lost. A draft you were editing and had not saved is still in its tab.",
};

export const KEPT =
  "The key is kept for this browser session only and is sent with every request. Closing the tab removes it. An operator creates keys with the admin command or the keys API; this page cannot.";

export const REFUSED =
  "That key was not accepted. The service gives no further reason, whether a key is mistyped, expired or revoked.";

const NUMBERS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** "five minutes" for 300 seconds, rounded up to whole minutes; five
    minutes when the service gave no wait (its window is 300 seconds). */
export function waitWords(seconds: number | null): string {
  const minutes = seconds === null ? 5 : Math.max(1, Math.ceil(seconds / 60));
  const count = NUMBERS[minutes - 1] ?? String(minutes);
  return `${count} ${minutes === 1 ? "minute" : "minutes"}`;
}

export function tooMany(seconds: number | null): string {
  return `Too many failed attempts from this address. Wait ${waitWords(seconds)}, then try again.`;
}

/** What the problem box says when a key could not be accepted. Decided by
    the code, never by the service's wording. */
export function problemOf(error: ApiError): string {
  if (error.code === "unauthenticated") return REFUSED;
  if (error.code === "rate_limited") return tooMany(error.retryAfter);
  if (error.code === "unavailable")
    return "The service is not available. The key could not be checked. Try again.";
  if (error.code === "no_answer" || error.status === 0)
    return "No connection to the service. The key could not be checked. Try again.";
  return "The service could not answer. The key could not be checked. Try again.";
}

export const CAN: Record<Role, string> = {
  operator: "This key can do everything: review, linking, campaigns, briefs, jobs and deletion.",
  submitter:
    "This key can read everything and add reports. The review queue, linking, jobs and every other change are hidden.",
  reader:
    "This key can read: search, reports, evidence, figures, entities, campaigns and briefs. Add report and every other change are hidden.",
};

export const ROLES: readonly { role: Role; text: string }[] = [
  {
    role: "reader",
    text: "Search and read reports, their text, evidence and figures, techniques, entities, clusters, campaigns and briefs. The text and figures of a report can be read once its text is confirmed, before it is ready.",
  },
  { role: "submitter", text: "Everything a reader sees, plus Add report and the job of a report it added." },
  {
    role: "operator",
    text: "Everything: the review queue, linking, campaigns, briefs, the Jobs page, ATT&CK releases, deletion.",
  },
];

/** Where "Continue" goes after a key is accepted, and what it reads.
    `asked` is the address first asked for, from the router's state;
    anything that is not a path of this application is ignored. */
export function destination(asked: unknown): { to: string; label: string } {
  const reports = { to: "/reports", label: "Continue to reports" };
  if (typeof asked !== "string" || !asked.startsWith("/") || asked.startsWith("//")) return reports;
  const path = asked.split(/[?#]/)[0]!.replace(/\/+$/, "");
  if (path === "" || path === "/key") return reports;
  // Reports with its filters is still Reports.
  if (path === "/reports") return { to: asked, label: reports.label };
  return { to: asked, label: "Continue" };
}
