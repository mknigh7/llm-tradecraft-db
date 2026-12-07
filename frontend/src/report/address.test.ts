// What a report's page has open, in its address and back.
import { expect, test } from "vitest";
import {
  behaviorAddress,
  readOpen,
  resultsOf,
  rowId,
  tabAddress,
  tabOf,
  writeOpen,
  type Open,
} from "./address";

const params = (text: string) => new URLSearchParams(text);
const CLOSED: Open = { behavior: null, details: false, show: "all" };

test("an address with nothing in it has nothing open", () => {
  expect(readOpen(params(""))).toEqual(CLOSED);
});

test("the behavior, the details panel and the filter are read", () => {
  expect(readOpen(params("behavior=4117"))).toEqual({ ...CLOSED, behavior: 4117 });
  expect(readOpen(params("panel=details"))).toEqual({ ...CLOSED, details: true });
  expect(readOpen(params("show=check"))).toEqual({ ...CLOSED, show: "check" });
  expect(readOpen(params("show=inferred&behavior=7"))).toEqual({
    behavior: 7,
    details: false,
    show: "inferred",
  });
});

test("a behavior wins over the details panel", () => {
  expect(readOpen(params("behavior=7&panel=details"))).toEqual({ ...CLOSED, behavior: 7 });
});

test("a value the page does not know is dropped", () => {
  for (const text of ["behavior=abc", "behavior=0", "behavior=-3", "behavior=1.5", "behavior=", "behavior=07"]) {
    expect(readOpen(params(text)).behavior).toBeNull();
  }
  expect(readOpen(params("panel=other")).details).toBe(false);
  expect(readOpen(params("show=everything")).show).toBe("all");
  expect(readOpen(params("show=all")).show).toBe("all");
});

test("what is open is written into the address and read back the same", () => {
  const cases: Open[] = [
    CLOSED,
    { behavior: 4117, details: false, show: "all" },
    { behavior: null, details: true, show: "all" },
    { behavior: null, details: false, show: "unverified" },
    { behavior: 12, details: false, show: "check" },
    { behavior: null, details: true, show: "inferred" },
  ];
  for (const open of cases) {
    expect(readOpen(writeOpen(open, params("")))).toEqual(open);
  }
  expect(writeOpen(CLOSED, params("behavior=7&show=check&panel=details")).toString()).toBe("");
  expect(writeOpen({ behavior: 9, details: true, show: "check" }, params("")).toString()).toBe(
    "show=check&behavior=9",
  );
});

test("every other parameter of the address stays", () => {
  expect(writeOpen({ ...CLOSED, details: true }, params("other=1&behavior=3")).toString()).toBe(
    "other=1&panel=details",
  );
});

test("the addresses of the tabs and of a behavior", () => {
  expect(tabAddress(7, "evidence")).toBe("/reports/7");
  expect(tabAddress(7, "text")).toBe("/reports/7/text");
  expect(tabAddress(7, "figures")).toBe("/reports/7/figures");
  expect(behaviorAddress(7, 4117)).toBe("/reports/7?behavior=4117");
});

test("the way back is a search's address and nothing else", () => {
  expect(resultsOf({ results: "/search?q=thread" })).toBe("/search?q=thread");
  expect(resultsOf({ results: "/search" })).toBe("/search");
  for (const state of [
    null,
    undefined,
    "text",
    {},
    { results: 3 },
    { results: "https://example.invalid/search" },
    { results: "/searching" },
    { results: "//example.invalid/search?q=x" },
    { results: "/reports" },
    { from: "/search" },
  ]) {
    expect(resultsOf(state)).toBeNull();
  }
});

test("a row's number is one a number holds exactly", () => {
  expect(rowId("7")).toBe(7);
  expect(rowId("9007199254740991")).toBe(9007199254740991);
  // Beyond that a number would name another row.
  expect(rowId("9007199254740993")).toBeNull();
  expect(rowId("900719925474099312")).toBeNull();
  for (const text of ["", "0", "07", "-1", "1.5", "abc", "1e3"]) expect(rowId(text)).toBeNull();
  expect(readOpen(params("behavior=9007199254740993")).behavior).toBeNull();
});

test("the tab an address is of", () => {
  expect(tabOf("/reports/7")).toBe("evidence");
  expect(tabOf("/reports/7/")).toBe("evidence");
  expect(tabOf("/reports/7/text")).toBe("text");
  expect(tabOf("/reports/7/figures")).toBe("figures");
  expect(tabOf("/reports/7/figures/")).toBe("figures");
});
