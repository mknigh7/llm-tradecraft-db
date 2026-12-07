import { expect, test } from "vitest";
import {
  countOf,
  formatCount,
  formatDate,
  formatDateTime,
  formatQuality,
  formatSpan,
  formatTime,
} from "./formats";

// An instant written from the local clock, so the test holds in any zone.
const local = new Date(2026, 10, 2, 9, 5, 7).toISOString();

test("a date is written as the artboards write it", () => {
  expect(formatDate(local)).toBe("2026-11-02");
  expect(formatDate(new Date(2027, 0, 31, 23, 59, 59).toISOString())).toBe("2027-01-31");
});

test("a value that is a date already is not moved by a time zone", () => {
  expect(formatDate("2026-10-27")).toBe("2026-10-27");
  expect(formatDate("2026-01-01")).toBe("2026-01-01");
});

test("a time and a date with its time", () => {
  expect(formatTime(local)).toBe("09:05:07");
  expect(formatDateTime(local)).toBe("2026-11-02 09:05");
});

test("nothing readable is written as nothing", () => {
  for (const value of [null, undefined, "", "not a date"]) {
    expect(formatDate(value)).toBe("");
    expect(formatTime(value)).toBe("");
    expect(formatDateTime(value)).toBe("");
  }
});

test("a quality score has two decimals", () => {
  expect(formatQuality(0.91)).toBe("0.91");
  expect(formatQuality(0.3)).toBe("0.30");
  expect(formatQuality(1)).toBe("1.00");
  expect(formatQuality(0)).toBe("0.00");
  expect(formatQuality(0.905)).toBe((0.905).toFixed(2));
  expect(formatQuality(null)).toBe("");
  expect(formatQuality(undefined)).toBe("");
  expect(formatQuality(Number.NaN)).toBe("");
});

test("a count groups its thousands", () => {
  expect(formatCount(0)).toBe("0");
  expect(formatCount(12)).toBe("12");
  expect(formatCount(999)).toBe("999");
  expect(formatCount(2946)).toBe("2,946");
  expect(formatCount(1234567)).toBe("1,234,567");
  expect(formatCount(-1200)).toBe("-1,200");
  expect(formatCount(null)).toBe("");
});

test("a count with its noun", () => {
  expect(countOf(1, "report")).toBe("1 report");
  expect(countOf(0, "report")).toBe("0 reports");
  expect(countOf(2946, "technique")).toBe("2,946 techniques");
  expect(countOf(2, "entity", "entities")).toBe("2 entities");
});

test("a wait is written in minutes, hours or days", () => {
  const now = Date.parse("2026-11-13T10:00:00Z");
  expect(formatSpan("2026-11-13T09:59:30Z", now)).toBe("under 1 min");
  expect(formatSpan("2026-11-13T09:59:00Z", now)).toBe("1 min");
  expect(formatSpan("2026-11-13T09:56:00Z", now)).toBe("4 min");
  expect(formatSpan("2026-11-13T09:00:01Z", now)).toBe("59 min");
  expect(formatSpan("2026-11-13T09:00:00Z", now)).toBe("1 h");
  expect(formatSpan("2026-11-13T04:00:00Z", now)).toBe("6 h");
  expect(formatSpan("2026-11-12T10:00:01Z", now)).toBe("23 h");
  expect(formatSpan("2026-11-12T10:00:00Z", now)).toBe("1 d");
  expect(formatSpan("2026-11-09T09:00:00Z", now)).toBe("4 d");
  expect(formatSpan("2023-02-17T10:00:00Z", now)).toBe("1,365 d");
  // A time still to come (a clock that differs), and nothing readable.
  expect(formatSpan("2026-11-13T10:00:01Z", now)).toBe("");
  expect(formatSpan(null, now)).toBe("");
  expect(formatSpan("soon", now)).toBe("");
});
