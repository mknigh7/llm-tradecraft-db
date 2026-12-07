// Every rule of "Following work" (design 8.6) that is about when to ask
// again. The rules about the tab, overlap and late answers are in
// follower.test.ts.
import { expect, test } from "vitest";
import { ApiError } from "../api/error";
import { afterFailure, afterSuccess, jobMode, listMode, underWay } from "./schedule";

const failure = (status: number, code: string, retryAfter: number | null = null) =>
  new ApiError(status, code, "said", [], retryAfter);

test("a page with a list asks every 5 seconds while a row has work queued or running", () => {
  expect(listMode(["succeeded", "queued", null])).toBe("active");
  expect(listMode(["running"])).toBe("active");
  expect(afterSuccess("active")).toEqual({ then: "wait", ms: 5000, failures: 0, failed: false });
});

test("a page with a list asks every 30 seconds otherwise", () => {
  expect(listMode([])).toBe("idle");
  expect(listMode([null, undefined, "succeeded", "failed", "cancelled"])).toBe("idle");
  expect(afterSuccess("idle")).toEqual({ then: "wait", ms: 30000, failures: 0, failed: false });
});

test("a report or campaign page asks every 5 seconds only while its job is queued or running", () => {
  expect(jobMode("queued")).toBe("active");
  expect(jobMode("running")).toBe("active");
  expect(underWay("queued")).toBe(true);
  expect(underWay("running")).toBe(true);
});

test("it stops at a final state", () => {
  for (const state of ["succeeded", "failed", "cancelled", null, undefined]) {
    expect(jobMode(state), String(state)).toBe("off");
    expect(underWay(state)).toBe(false);
  }
  expect(afterSuccess("off")).toEqual({ then: "rest", failures: 0 });
});

test("after a 429 it waits as Retry-After says", () => {
  expect(afterFailure(failure(429, "rate_limited", 20), 0)).toEqual({
    then: "wait",
    ms: 20000,
    failures: 0,
    failed: true,
  });
  // The service's wait is not one of the growing waits and does not reset them.
  expect(afterFailure(failure(429, "rate_limited", 3), 2)).toMatchObject({ ms: 3000, failures: 2 });
  // Without the header it is a failure like the others.
  expect(afterFailure(failure(429, "rate_limited"), 0)).toMatchObject({ ms: 5000, failures: 1 });
});

for (const [status, code] of [
  [503, "unavailable"],
  [500, "internal"],
  [0, "no_answer"],
] as const) {
  test(`after ${code} it waits 5, 10, 20, 40 and then 60 seconds`, () => {
    const waits: number[] = [];
    let failures = 0;
    for (let turn = 0; turn < 7; turn++) {
      const step = afterFailure(failure(status, code), failures);
      if (step.then !== "wait") throw new Error("expected a wait");
      expect(step.failed).toBe(true);
      waits.push(step.ms);
      failures = step.failures;
    }
    expect(waits).toEqual([5000, 10000, 20000, 40000, 60000, 60000, 60000]);
  });
}

test("after one success it is back to its rate", () => {
  let failures = 0;
  for (let turn = 0; turn < 3; turn++) {
    const step = afterFailure(failure(503, "unavailable"), failures);
    if (step.then === "wait") failures = step.failures;
  }
  expect(failures).toBe(3);
  const back = afterSuccess("idle");
  expect(back).toEqual({ then: "wait", ms: 30000, failures: 0, failed: false });
  // The next failure starts from 5 seconds again.
  if (back.then !== "wait") throw new Error("expected a wait");
  expect(afterFailure(failure(503, "unavailable"), back.failures)).toMatchObject({ ms: 5000 });
});

test("a 401 stops it", () => {
  expect(afterFailure(failure(401, "unauthenticated"), 0)).toEqual({
    then: "stop",
    why: "unauthenticated",
  });
});

test("a 404 for the thing followed stops it", () => {
  expect(afterFailure(failure(404, "not_found"), 0)).toEqual({ then: "stop", why: "gone" });
});

test("a refusal that will not pass is not tried again", () => {
  for (const [status, code] of [
    [403, "forbidden"],
    [422, "invalid_request"],
    [409, "conflict"],
  ] as const) {
    expect(afterFailure(failure(status, code), 0)).toEqual({ then: "stop", why: "refused" });
  }
});
