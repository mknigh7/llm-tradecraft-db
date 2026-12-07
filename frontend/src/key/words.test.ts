import { expect, test } from "vitest";
import { ApiError } from "../api/error";
import { destination, problemOf, REFUSED, tooMany, waitWords } from "./words";

test("the wait is the service's, rounded up to minutes, and five minutes without one", () => {
  expect(waitWords(300)).toBe("five minutes");
  expect(waitWords(null)).toBe("five minutes");
  expect(waitWords(1)).toBe("one minute");
  expect(waitWords(60)).toBe("one minute");
  expect(waitWords(61)).toBe("two minutes");
  expect(waitWords(173)).toBe("three minutes");
  expect(waitWords(600)).toBe("ten minutes");
  expect(waitWords(601)).toBe("11 minutes");
  expect(tooMany(300)).toBe(
    "Too many failed attempts from this address. Wait five minutes, then try again.",
  );
});

test("the problem is chosen by the code, not by the message", () => {
  const error = (status: number, code: string, wait: number | null = null) =>
    new ApiError(status, code, "Too many failed attempts", [], wait);
  expect(problemOf(error(401, "unauthenticated"))).toBe(REFUSED);
  expect(problemOf(error(429, "rate_limited", 120))).toBe(
    "Too many failed attempts from this address. Wait two minutes, then try again.",
  );
  expect(problemOf(error(429, "rate_limited"))).toContain("Wait five minutes");
  expect(problemOf(error(503, "unavailable"))).toBe(
    "The service is not available. The key could not be checked. Try again.",
  );
  expect(problemOf(error(0, "no_answer"))).toBe(
    "No connection to the service. The key could not be checked. Try again.",
  );
  expect(problemOf(error(500, "internal"))).toBe(
    "The service could not answer. The key could not be checked. Try again.",
  );
});

test("Continue goes to the address first asked for", () => {
  const reports = { to: "/reports", label: "Continue to reports" };
  expect(destination(undefined)).toEqual(reports);
  expect(destination(null)).toEqual(reports);
  expect(destination("/")).toEqual(reports);
  expect(destination("/key")).toEqual(reports);
  expect(destination("/reports")).toEqual(reports);
  expect(destination("/reports?state=ready")).toEqual({
    to: "/reports?state=ready",
    label: "Continue to reports",
  });
  expect(destination("/campaigns/3")).toEqual({ to: "/campaigns/3", label: "Continue" });
  expect(destination("/reports/7/text?lines=120-134")).toEqual({
    to: "/reports/7/text?lines=120-134",
    label: "Continue",
  });
  // Only a path of this application.
  expect(destination("https://example.com/")).toEqual(reports);
  expect(destination("//example.com/")).toEqual(reports);
  expect(destination(7)).toEqual(reports);
});
