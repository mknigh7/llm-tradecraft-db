// Where an error is shown and in which words (design 8.6, "Which error
// text is shown"; the canvas's Errors sheet). Decided by the error's code
// and by where the request came from, never by the wording of `message`.
//
// The five places:
//   fields   under the field a `fields` entry names, the rest beside the
//            form's button
//   control  beside the control that sent the request
//   notice   the notice at the top of the page, with the retry
//   page     the whole page: nothing is loaded to keep showing
//   key      the key dialog; the page shows nothing of its own
import type { ApiError } from "../api/error";
import type { Role } from "../app/routes";

/** Where the request came from. */
export type Origin =
  /** A page's read. `shown` says whether an earlier answer is on the page.
      `subject` is what the page is of, for the heading of a 404
      ("Report 184"); `name` is the page's name, for a 403. */
  | { from: "read"; shown: boolean; subject?: string; name?: string }
  /** A control's write. `needs` is the role the control is for. */
  | { from: "control"; needs?: Role }
  /** A form's write, with the names of its fields. */
  | { from: "form"; fields: readonly string[]; needs?: Role };

/** The wait before the page tries again by itself: seconds, "now" while
    it is trying, or null when it will not (a write is never sent again). */
export type Wait = number | "now" | null;

export type Placed =
  | { place: "fields"; fields: Record<string, string>; beside: string | null }
  | { place: "control"; text: string }
  | { place: "notice"; head: string; text: string; retries: boolean }
  | {
      place: "page";
      head: string;
      text: string;
      /** The page tries again by itself, and offers "Try again now". */
      retries: boolean;
      /** What the page was of is gone or was never there. */
      gone: boolean;
    }
  | { place: "key" };

type Kind = "service" | "passing" | "forbidden" | "unauthenticated";

/** The row of the 8.6 table an error belongs to. A code the table does
    not know is placed by its status: a fault of the service passes, any
    other refusal is the service's to explain. */
export function kindOf(error: ApiError): Kind {
  switch (error.code) {
    case "conflict":
    case "invalid_request":
    case "too_large":
    case "timeout":
    case "not_found":
      return "service";
    case "rate_limited":
    case "unavailable":
    case "internal":
    case "no_answer":
      return "passing";
    case "forbidden":
      return "forbidden";
    case "unauthenticated":
      return "unauthenticated";
    default:
      return error.status === 0 || error.status >= 500 ? "passing" : "service";
  }
}

/** True for a failure that may pass by itself, so a read is tried again
    (design 8.6, "Following work"): no answer, 500, 503, 429. */
export function passes(error: ApiError): boolean {
  return kindOf(error) === "passing";
}

/** "The page tries again in N seconds.", or what stands for it. */
export function retrySentence(wait: Wait): string {
  if (wait === null) return "";
  if (wait === "now") return "Trying again now.";
  const seconds = Math.max(1, Math.ceil(wait));
  return `The page tries again in ${seconds} ${seconds === 1 ? "second" : "seconds"}.`;
}

/** A notice's text in three parts: what stands before the sentence that
    counts down, that sentence, and what follows it. The notice is a live
    region, and the count changes every second: drawn apart, it can be
    kept from being announced each time (Reading.tsx). */
export function partWait(text: string): [string, string, string] {
  const found = /The page tries again in \d+ seconds?\./.exec(text);
  if (found === null) return [text, "", ""];
  return [text.slice(0, found.index), found[0], text.slice(found.index + found[0].length)];
}

const join = (...parts: string[]) => parts.filter((part) => part !== "").join(" ");

/** The frontend's own words for a failure that may pass, from the Errors
    sheet. `head` is the bold start of the notice. */
function passing(error: ApiError): { head: string; said: string } {
  if (error.code === "rate_limited")
    return { head: "Too many requests.", said: "This key has reached its request limit." };
  if (error.code === "unavailable")
    return { head: "The service is not available.", said: "Nothing was changed." };
  if (error.code === "no_answer" || error.status === 0)
    return { head: "No connection to the service.", said: "Nothing was changed." };
  return {
    head: "The service could not answer.",
    said: "This is a fault in the service, not in what you did. If it happens again, tell whoever runs it and give the time.",
  };
}

function needed(role: Role | undefined): string {
  return role === "submitter"
    ? "A submitter or operator key is needed."
    : "An operator key is needed.";
}

/** The name of a form field from a `fields` entry: `body.name` is `name`. */
export function fieldName(field: string): string {
  return field.replace(/^(body|query|path)\./, "");
}

export function placeError(error: ApiError, origin: Origin, wait: Wait = null): Placed {
  const kind = kindOf(error);
  if (kind === "unauthenticated") return { place: "key" };

  if (origin.from === "read") {
    if (kind === "passing") {
      const { head, said } = passing(error);
      if (origin.shown) {
        // What is on the page stays and may be out of date.
        const kept =
          error.code === "rate_limited"
            ? join(said, retrySentence(wait), "What you see may be out of date.")
            : error.code === "unavailable" || error.code === "no_answer" || error.status === 0
              ? join(said, "What you see was loaded earlier.", retrySentence(wait))
              : join(said, retrySentence(wait));
        return { place: "notice", head, text: kept, retries: true };
      }
      return {
        place: "page",
        head: "The page could not be loaded",
        text: join(head, said, retrySentence(wait)),
        retries: true,
        gone: false,
      };
    }
    if (kind === "forbidden") {
      return {
        place: "page",
        head: `This key cannot open ${origin.name ?? "this page"}`,
        text: "The role of the key in use does not allow it.",
        retries: false,
        gone: false,
      };
    }
    // The service's own message, on the whole page: the page cannot show
    // what it was asked for, whether or not it showed it before.
    const gone = error.code === "not_found";
    return {
      place: "page",
      head: gone
        ? `${origin.subject ?? "This page"} was not found`
        : "The page could not be loaded",
      text: error.message,
      retries: false,
      gone,
    };
  }

  // A write. It is never sent again by the page.
  if (kind === "passing") {
    const { head, said } = passing(error);
    if (error.code === "rate_limited") {
      const seconds = error.retryAfter;
      return {
        place: "notice",
        head,
        text: join(
          said,
          "Nothing was changed.",
          seconds === null
            ? "Try again in a while."
            : `Try again in ${seconds} ${seconds === 1 ? "second" : "seconds"}.`,
        ),
        retries: false,
      };
    }
    if (error.code === "unavailable") {
      return { place: "notice", head, text: join(said, "Try again in a while."), retries: false };
    }
    if (error.code === "no_answer" || error.status === 0) {
      // It may have been stored (design 8.6): the page does not say that
      // nothing was changed.
      return {
        place: "notice",
        head,
        text: "It is not known whether the change was stored. Read the page again before trying once more.",
        retries: false,
      };
    }
    return { place: "notice", head, text: said, retries: false };
  }
  if (kind === "forbidden") {
    return {
      place: "control",
      text: `This key is not allowed to do that. ${needed(origin.needs)}`,
    };
  }
  if (origin.from === "form") {
    const fields: Record<string, string> = {};
    const rest: string[] = [];
    for (const entry of error.fields) {
      const name = fieldName(entry.field);
      if (origin.fields.includes(name)) {
        fields[name] = fields[name] === undefined ? entry.message : `${fields[name]} ${entry.message}`;
      } else {
        rest.push(entry.message);
      }
    }
    if (Object.keys(fields).length > 0) {
      return { place: "fields", fields, beside: rest.length > 0 ? rest.join(" ") : null };
    }
  }
  // No field of this form is named: the message, and each named field's
  // message as well, beside the control.
  const others = error.fields
    .map((entry) => entry.message)
    .filter((message) => message !== error.message);
  return { place: "control", text: join(error.message, ...others) };
}
