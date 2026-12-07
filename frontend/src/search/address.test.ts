import { expect, test } from "vitest";
import {
  day,
  MAX_VALUES,
  NO_FILTERS,
  noFilters,
  readFilters,
  readSearch,
  readTag,
  searchAddress,
  searchBody,
  writeFilters,
  writeSearch,
  writeTag,
  type Filters,
  type Search,
} from "./address";

const params = (text: string) => new URLSearchParams(text);

const EVERY: Filters = {
  platforms: ["Windows", "Linux"],
  techniques: ["T1055", "T1059.001"],
  from: "2026-01-01",
  to: "2026-06-30",
  actors: ["APT29", "Scattered Spider"],
  tools: ["Mimikatz", "Cobalt Strike"],
  publisher: "Sample Publisher One",
  tags: [
    { key: "priority", value: null },
    { key: "sector", value: "finance" },
  ],
  cluster: 3,
  quality: 0.5,
  verified: true,
};

test("no filter and no query make an empty address and an empty body", () => {
  const search: Search = { query: "", filters: NO_FILTERS, limit: null };
  expect(writeSearch(search).toString()).toBe("");
  expect(searchAddress(search)).toBe("/search");
  expect(searchBody(search)).toEqual({});
  expect(noFilters(NO_FILTERS)).toBe(true);
  expect(readSearch(params(""))).toEqual(search);
});

test("every filter is written under its name, in a fixed order", () => {
  expect(writeSearch({ query: "process injection", filters: EVERY, limit: 50 }).toString()).toBe(
    "q=process+injection" +
      "&platform=Windows&platform=Linux" +
      "&technique=T1055&technique=T1059.001" +
      "&from=2026-01-01&to=2026-06-30" +
      "&actor=APT29&actor=Scattered+Spider" +
      "&tool=Mimikatz&tool=Cobalt+Strike" +
      "&publisher=Sample+Publisher+One" +
      "&tag=priority&tag=sector%3Afinance" +
      "&cluster=3&quality=0.5&verified=true&limit=50",
  );
  expect(noFilters(EVERY)).toBe(false);
});

test("an address read back gives the search it was written from", () => {
  const search: Search = { query: "process injection", filters: EVERY, limit: 50 };
  expect(readSearch(writeSearch(search))).toEqual(search);
  expect(readSearch(params(searchAddress(search).split("?")[1]!))).toEqual(search);
  // Each filter by itself, and each falsy value that is still a value.
  const singles: Partial<Filters>[] = [
    { platforms: ["network devices"] },
    { techniques: ["T1003"] },
    { from: "2026-02-28" },
    { to: "2026-02-28" },
    { actors: ["Storm-1567"] },
    { tools: ["a & b = c"] },
    { publisher: "A/B: news, weekly" },
    { tags: [{ key: "sector", value: "a:b" }] },
    { cluster: 1 },
    { quality: 0 },
    { verified: false },
  ];
  for (const one of singles) {
    const filters = { ...NO_FILTERS, ...one };
    expect(readFilters(writeFilters(filters))).toEqual(filters);
    expect(noFilters(filters)).toBe(false);
  }
});

test("the request body carries every filter under the service's names", () => {
  expect(searchBody({ query: "  process injection ", filters: EVERY, limit: 50 })).toEqual({
    query: "process injection",
    filters: {
      platforms: ["Windows", "Linux"],
      techniques: ["T1055", "T1059.001"],
      published_from: "2026-01-01",
      published_to: "2026-06-30",
      actors: ["APT29", "Scattered Spider"],
      tools: ["Mimikatz", "Cobalt Strike"],
      publisher: "Sample Publisher One",
      tags: [{ key: "priority" }, { key: "sector", value: "finance" }],
      cluster_id: 3,
      min_quality: 0.5,
      verified: true,
    },
    limit: 50,
  });
});

test("each filter by itself is the only thing in the body", () => {
  const one = (filters: Partial<Filters>) =>
    searchBody({ query: "", filters: { ...NO_FILTERS, ...filters }, limit: null });
  expect(one({ platforms: ["Windows"] })).toEqual({ filters: { platforms: ["Windows"] } });
  expect(one({ techniques: ["T1055"] })).toEqual({ filters: { techniques: ["T1055"] } });
  expect(one({ from: "2026-01-01" })).toEqual({ filters: { published_from: "2026-01-01" } });
  expect(one({ to: "2026-06-30" })).toEqual({ filters: { published_to: "2026-06-30" } });
  expect(one({ actors: ["APT29"] })).toEqual({ filters: { actors: ["APT29"] } });
  expect(one({ tools: ["Mimikatz"] })).toEqual({ filters: { tools: ["Mimikatz"] } });
  expect(one({ publisher: "One" })).toEqual({ filters: { publisher: "One" } });
  expect(one({ tags: [{ key: "sector", value: null }] })).toEqual({
    filters: { tags: [{ key: "sector" }] },
  });
  expect(one({ cluster: 7 })).toEqual({ filters: { cluster_id: 7 } });
  // Zero asks for every report, and false for reports with no verified
  // behavior: neither is the same as leaving the filter out.
  expect(one({ quality: 0 })).toEqual({ filters: { min_quality: 0 } });
  expect(one({ verified: false })).toEqual({ filters: { verified: false } });
  expect(searchBody({ query: "lsass", filters: NO_FILTERS, limit: null })).toEqual({
    query: "lsass",
  });
  expect(searchBody({ query: "   ", filters: NO_FILTERS, limit: 10 })).toEqual({ limit: 10 });
});

test("what the service would refuse is left out when an address is read", () => {
  const read = (text: string) => readFilters(params(text));
  expect(read("technique=process&technique=t1055&technique=T1055.1&technique=T1055").techniques).toEqual([
    "T1055",
  ]);
  expect(read("platform=&platform=+Windows+&platform=windows&platform=Linux").platforms).toEqual([
    "Windows",
    "Linux",
  ]);
  expect(read(`actor=${"a".repeat(201)}&actor=ok`).actors).toEqual(["ok"]);
  expect(read("tool=a%00b").tools).toEqual([]);
  expect(read("from=2026-02-30&to=yesterday")).toMatchObject({ from: "", to: "" });
  expect(read("cluster=0").cluster).toBeNull();
  expect(read("cluster=-1").cluster).toBeNull();
  expect(read("cluster=1.5").cluster).toBeNull();
  expect(read("cluster=12").cluster).toBe(12);
  expect(read("quality=2").quality).toBeNull();
  expect(read("quality=-0.1").quality).toBeNull();
  expect(read("quality=abc").quality).toBeNull();
  expect(read("quality=0.30").quality).toBe(0.3);
  expect(read("quality=1").quality).toBe(1);
  expect(read("verified=yes").verified).toBeNull();
  expect(read("tag=Sector&tag=sector:&tag=campaign-1&tag=a:b:c").tags).toEqual([
    { key: "campaign-1", value: null },
    { key: "a", value: "b:c" },
  ]);
  expect(readSearch(params("limit=0")).limit).toBeNull();
  expect(readSearch(params("limit=51")).limit).toBeNull();
  expect(readSearch(params("limit=50")).limit).toBe(50);
  expect(readSearch(params(`q=${"x".repeat(1200)}`)).query).toHaveLength(1000);
});

test("a list filter read from an address holds 20 values at most", () => {
  const many = Array.from({ length: 30 }, (_, index) => `platform=p${index}`).join("&");
  expect(readFilters(params(many)).platforms).toHaveLength(MAX_VALUES);
  const ids = Array.from({ length: 30 }, (_, index) => `technique=T${1000 + index}`).join("&");
  expect(readFilters(params(ids)).techniques).toHaveLength(MAX_VALUES);
  const tags = Array.from({ length: 30 }, (_, index) => `tag=k${index}`).join("&");
  expect(readFilters(params(tags)).tags).toHaveLength(MAX_VALUES);
});

test("writing the filters keeps a page's other parameters", () => {
  const address = params("state=ready&platform=Old&find=edr&cluster=9");
  writeFilters({ ...NO_FILTERS, platforms: ["Windows"] }, address);
  expect(address.toString()).toBe("state=ready&find=edr&platform=Windows");
});

test("a tag is a key, or a key and a value after the first colon", () => {
  expect(readTag("sector")).toEqual({ key: "sector", value: null });
  expect(readTag("sector:finance")).toEqual({ key: "sector", value: "finance" });
  expect(readTag("sector: a b ")).toEqual({ key: "sector", value: "a b" });
  expect(readTag(":finance")).toBeNull();
  expect(readTag("Sector:finance")).toBeNull();
  expect(writeTag({ key: "sector", value: null })).toBe("sector");
  expect(writeTag({ key: "sector", value: "finance" })).toBe("sector:finance");
});

test("a day is a date of the calendar", () => {
  expect(day("2026-11-02")).toBe("2026-11-02");
  expect(day("2026-13-02")).toBe("");
  expect(day("2026-11-31")).toBe("");
  expect(day("02/11/2026")).toBe("");
  expect(day(null)).toBe("");
});
