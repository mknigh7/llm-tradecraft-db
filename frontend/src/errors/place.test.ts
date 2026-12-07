// Every row of the table in design 8.6 ("Which error text is shown") and
// every code, from each place a request comes from.
import { expect, test } from "vitest";
import { ApiError } from "../api/error";
import { fieldName, kindOf, partWait, passes, placeError, retrySentence, type Origin } from "./place";

// The service's wording is deliberately misleading in these: nothing may
// be decided by it.
const SAID = "A valid API key is required. Too many requests. Not found.";

const make = (
  status: number,
  code: string,
  message = SAID,
  fields: { field: string; message: string }[] = [],
  retryAfter: number | null = null,
) => new ApiError(status, code, message, fields, retryAfter);

const FIRST: Origin = { from: "read", shown: false };
const AGAIN: Origin = { from: "read", shown: true };
const CONTROL: Origin = { from: "control" };
const FORM: Origin = { from: "form", fields: ["name", "period_end"] };

const SERVICE: [number, string][] = [
  [409, "conflict"],
  [422, "invalid_request"],
  [413, "too_large"],
  [408, "timeout"],
  [404, "not_found"],
];

// Row 1: the service's message.
for (const [status, code] of SERVICE) {
  test(`${code}: a control's write shows the service's message beside the control`, () => {
    expect(placeError(make(status, code, "Job #431 is the newer job."), CONTROL)).toEqual({
      place: "control",
      text: "Job #431 is the newer job.",
    });
  });

  test(`${code}: a form shows each named field's message under its field`, () => {
    const error = make(status, code, "Another campaign has that name.", [
      { field: "body.name", message: "Another campaign has that name." },
      { field: "body.period_end", message: "The period end is before the period start." },
    ]);
    expect(placeError(error, FORM)).toEqual({
      place: "fields",
      fields: {
        name: "Another campaign has that name.",
        period_end: "The period end is before the period start.",
      },
      beside: null,
    });
  });

  test(`${code}: a form with no field named shows the message beside its button`, () => {
    expect(placeError(make(status, code, "Line 212 contains a control character."), FORM)).toEqual({
      place: "control",
      text: "Line 212 contains a control character.",
    });
  });

  test(`${code}: a page that cannot load shows the service's message as the whole page`, () => {
    const placed = placeError(make(status, code, "Report not found."), FIRST);
    expect(placed).toMatchObject({ place: "page", text: "Report not found.", retries: false });
  });
}

test("a field the form does not have goes beside the button, with the others under theirs", () => {
  const error = make(422, "invalid_request", "The request is not valid.", [
    { field: "body.name", message: "The name is empty." },
    { field: "body.status", message: "The status is not one of the four." },
  ]);
  expect(placeError(error, FORM)).toEqual({
    place: "fields",
    fields: { name: "The name is empty." },
    beside: "The status is not one of the four.",
  });
});

test("fields named to a control, or to a form without them, are said beside it, once each", () => {
  const error = make(409, "conflict", "Another campaign has that name.", [
    { field: "body.name", message: "Another campaign has that name." },
    { field: "body.other", message: "And this as well." },
  ]);
  const text = "Another campaign has that name. And this as well.";
  expect(placeError(error, CONTROL)).toEqual({ place: "control", text });
  expect(placeError(error, { from: "form", fields: ["objective"] })).toEqual({
    place: "control",
    text,
  });
});

test("`body.name` is the name field", () => {
  expect(fieldName("body.name")).toBe("name");
  expect(fieldName("query.q")).toBe("q");
  expect(fieldName("path.report_id")).toBe("report_id");
  expect(fieldName("body.period.end")).toBe("period.end");
  expect(fieldName("name")).toBe("name");
});

test("not_found for the thing followed is the whole page and says it is gone", () => {
  for (const origin of [FIRST, AGAIN]) {
    expect(placeError(make(404, "not_found", "Report not found."), { ...origin, subject: "Report 184" })).toEqual({
      place: "page",
      head: "Report 184 was not found",
      text: "Report not found.",
      retries: false,
      gone: true,
    });
  }
  expect(placeError(make(404, "not_found", "Not found."), FIRST)).toMatchObject({
    head: "This page was not found",
    gone: true,
  });
  expect(placeError(make(422, "invalid_request", "The filter is not valid."), AGAIN)).toEqual({
    place: "page",
    head: "The page could not be loaded",
    text: "The filter is not valid.",
    retries: false,
    gone: false,
  });
});

// Row 2: the frontend's own wording, in the notice, with the retry.
test("rate_limited: the notice, with the wait", () => {
  expect(placeError(make(429, "rate_limited", SAID, [], 20), AGAIN, 20)).toEqual({
    place: "notice",
    head: "Too many requests.",
    text: "This key has reached its request limit. The page tries again in 20 seconds. What you see may be out of date.",
    retries: true,
  });
});

test("unavailable: the notice", () => {
  expect(placeError(make(503, "unavailable"), AGAIN, 5)).toEqual({
    place: "notice",
    head: "The service is not available.",
    text: "Nothing was changed. What you see was loaded earlier. The page tries again in 5 seconds.",
    retries: true,
  });
});

test("no answer at all: the notice", () => {
  expect(placeError(make(0, "no_answer"), AGAIN, 10)).toEqual({
    place: "notice",
    head: "No connection to the service.",
    text: "Nothing was changed. What you see was loaded earlier. The page tries again in 10 seconds.",
    retries: true,
  });
});

test("internal: the notice", () => {
  expect(placeError(make(500, "internal"), AGAIN, 40)).toEqual({
    place: "notice",
    head: "The service could not answer.",
    text: "This is a fault in the service, not in what you did. If it happens again, tell whoever runs it and give the time. The page tries again in 40 seconds.",
    retries: true,
  });
});

test("the retry sentence counts, and says when the page is trying", () => {
  expect(retrySentence(20)).toBe("The page tries again in 20 seconds.");
  expect(retrySentence(1)).toBe("The page tries again in 1 second.");
  expect(retrySentence(0.2)).toBe("The page tries again in 1 second.");
  expect(retrySentence(4.1)).toBe("The page tries again in 5 seconds.");
  expect(retrySentence("now")).toBe("Trying again now.");
  expect(retrySentence(null)).toBe("");
  // The sentence that counts, apart from what is around it.
  expect(partWait("Nothing was changed. The page tries again in 20 seconds. What you see may be out of date.")).toEqual([
    "Nothing was changed. ",
    "The page tries again in 20 seconds.",
    " What you see may be out of date.",
  ]);
  expect(partWait(`Nothing was changed. ${retrySentence(0.2)}`)).toEqual([
    "Nothing was changed. ",
    "The page tries again in 1 second.",
    "",
  ]);
  expect(partWait("Nothing was changed. Trying again now.")).toEqual([
    "Nothing was changed. Trying again now.",
    "",
    "",
  ]);
  expect(placeError(make(503, "unavailable"), AGAIN, "now")).toMatchObject({
    text: "Nothing was changed. What you see was loaded earlier. Trying again now.",
  });
});

test("a first load that fails for a passing reason is the whole page, with the retry", () => {
  const page = { place: "page", head: "The page could not be loaded", retries: true, gone: false };
  expect(placeError(make(503, "unavailable"), FIRST, 5)).toEqual({
    ...page,
    text: "The service is not available. Nothing was changed. The page tries again in 5 seconds.",
  });
  expect(placeError(make(0, "no_answer"), FIRST, 10)).toEqual({
    ...page,
    text: "No connection to the service. Nothing was changed. The page tries again in 10 seconds.",
  });
  expect(placeError(make(429, "rate_limited", SAID, [], 7), FIRST, 7)).toEqual({
    ...page,
    text: "Too many requests. This key has reached its request limit. The page tries again in 7 seconds.",
  });
  expect(placeError(make(500, "internal"), FIRST, 20)).toEqual({
    ...page,
    text: "The service could not answer. This is a fault in the service, not in what you did. If it happens again, tell whoever runs it and give the time. The page tries again in 20 seconds.",
  });
});

test("a write that fails for a passing reason is the notice, and is not tried again", () => {
  for (const origin of [CONTROL, FORM]) {
    expect(placeError(make(503, "unavailable"), origin)).toEqual({
      place: "notice",
      head: "The service is not available.",
      text: "Nothing was changed. Try again in a while.",
      retries: false,
    });
    expect(placeError(make(429, "rate_limited", SAID, [], 12), origin)).toEqual({
      place: "notice",
      head: "Too many requests.",
      text: "This key has reached its request limit. Nothing was changed. Try again in 12 seconds.",
      retries: false,
    });
    expect(placeError(make(500, "internal"), origin)).toEqual({
      place: "notice",
      head: "The service could not answer.",
      text: "This is a fault in the service, not in what you did. If it happens again, tell whoever runs it and give the time.",
      retries: false,
    });
    // A write with no answer may have been stored (design 8.6).
    const lost = placeError(make(0, "no_answer"), origin);
    expect(lost).toEqual({
      place: "notice",
      head: "No connection to the service.",
      text: "It is not known whether the change was stored. Read the page again before trying once more.",
      retries: false,
    });
  }
});

// Row 3.
test("forbidden: beside the control, in the frontend's words", () => {
  expect(placeError(make(403, "forbidden"), CONTROL)).toEqual({
    place: "control",
    text: "This key is not allowed to do that. An operator key is needed.",
  });
  expect(placeError(make(403, "forbidden"), FORM)).toEqual({
    place: "control",
    text: "This key is not allowed to do that. An operator key is needed.",
  });
  expect(placeError(make(403, "forbidden"), { from: "control", needs: "submitter" })).toEqual({
    place: "control",
    text: "This key is not allowed to do that. A submitter or operator key is needed.",
  });
});

test("forbidden for a page's read is the whole page, not tried again", () => {
  expect(placeError(make(403, "forbidden"), { from: "read", shown: false, name: "Jobs" })).toEqual({
    place: "page",
    head: "This key cannot open Jobs",
    text: "The role of the key in use does not allow it.",
    retries: false,
    gone: false,
  });
  expect(placeError(make(403, "forbidden"), AGAIN)).toMatchObject({
    place: "page",
    head: "This key cannot open this page",
  });
});

// Row 4.
test("unauthenticated: the key dialog, from anywhere, and no text of the page's", () => {
  for (const origin of [FIRST, AGAIN, CONTROL, FORM]) {
    expect(placeError(make(401, "unauthenticated"), origin)).toEqual({ place: "key" });
  }
});

test("the row is chosen by the code alone", () => {
  expect(kindOf(make(200, "conflict"))).toBe("service");
  expect(kindOf(make(500, "not_found"))).toBe("service");
  expect(kindOf(make(404, "unavailable"))).toBe("passing");
  expect(kindOf(make(200, "no_answer"))).toBe("passing");
  expect(kindOf(make(500, "forbidden"))).toBe("forbidden");
  expect(kindOf(make(500, "unauthenticated"))).toBe("unauthenticated");
});

test("a code the table does not know is placed by its status", () => {
  expect(kindOf(make(405, "method_not_allowed"))).toBe("service");
  expect(kindOf(make(502, "bad_gateway"))).toBe("passing");
  expect(kindOf(make(0, "something"))).toBe("passing");
  expect(placeError(make(405, "method_not_allowed", "Method not allowed."), CONTROL)).toEqual({
    place: "control",
    text: "Method not allowed.",
  });
});

test("only a passing failure is tried again", () => {
  const tried = (status: number, code: string) => passes(make(status, code));
  expect(tried(0, "no_answer")).toBe(true);
  expect(tried(500, "internal")).toBe(true);
  expect(tried(503, "unavailable")).toBe(true);
  expect(tried(429, "rate_limited")).toBe(true);
  expect(tried(401, "unauthenticated")).toBe(false);
  expect(tried(403, "forbidden")).toBe(false);
  expect(tried(404, "not_found")).toBe(false);
  expect(tried(422, "invalid_request")).toBe(false);
  expect(tried(409, "conflict")).toBe(false);
  expect(tried(413, "too_large")).toBe(false);
  expect(tried(408, "timeout")).toBe(false);
});
