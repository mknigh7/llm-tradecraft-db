import { expect, test } from "vitest";
import { NO_FILTERS, type Filters } from "./address";
import {
  chipLabel,
  entityLabel,
  isSet,
  KINDS,
  limitLine,
  note,
  qualityLabel,
  tagLabel,
  tagOptions,
  techniqueLabel,
  without,
} from "./words";

const set = (filters: Partial<Filters>): Filters => ({ ...NO_FILTERS, ...filters });

test("a chip with no filter says its name, in the artboard's order", () => {
  expect(KINDS.map((kind) => chipLabel(kind, NO_FILTERS))).toEqual([
    "Platform",
    "Technique",
    "Published",
    "Actor",
    "Tool",
    "Publisher",
    "Tag",
    "Cluster",
    "Quality ≥",
    "Verified",
  ]);
  expect(KINDS.some((kind) => isSet(kind, NO_FILTERS))).toBe(false);
});

test("a chip that is set says its value, with 'and' between several", () => {
  expect(chipLabel("platform", set({ platforms: ["Windows", "Linux"] }))).toBe(
    "Platform: Windows and Linux",
  );
  expect(chipLabel("technique", set({ techniques: ["T1055"] }))).toBe(
    "Technique: T1055 and sub-techniques",
  );
  expect(chipLabel("technique", set({ techniques: ["T1055", "T1059"] }))).toBe(
    "Technique: T1055 and T1059, with sub-techniques",
  );
  expect(chipLabel("published", set({ from: "2026-01-01", to: "2026-06-30" }))).toBe(
    "Published: 2026-01-01 to 2026-06-30",
  );
  expect(chipLabel("published", set({ from: "2026-01-01" }))).toBe("Published: from 2026-01-01");
  expect(chipLabel("published", set({ to: "2026-06-30" }))).toBe("Published: until 2026-06-30");
  expect(chipLabel("actor", set({ actors: ["APT29", "FIN7"] }))).toBe("Actor: APT29 and FIN7");
  expect(chipLabel("tool", set({ tools: ["Mimikatz"] }))).toBe("Tool: Mimikatz");
  expect(chipLabel("publisher", set({ publisher: "Sample Publisher One" }))).toBe(
    "Publisher: Sample Publisher One",
  );
  expect(
    chipLabel(
      "tag",
      set({
        tags: [
          { key: "priority", value: null },
          { key: "sector", value: "finance" },
        ],
      }),
    ),
  ).toBe("Tag: priority and sector:finance");
  expect(chipLabel("cluster", set({ cluster: 3 }), "Build pipeline intrusions")).toBe(
    "Cluster: Build pipeline intrusions",
  );
  expect(chipLabel("cluster", set({ cluster: 3 }))).toBe("Cluster: 3");
  expect(chipLabel("quality", set({ quality: 0.3 }))).toBe("Quality ≥ 0.30");
  expect(chipLabel("quality", set({ quality: 0 }))).toBe("Quality ≥ 0");
  expect(chipLabel("verified", set({ verified: true }))).toBe("Verified: with a verified behavior");
  expect(chipLabel("verified", set({ verified: false }))).toBe(
    "Verified: without a verified behavior",
  );
});

test("each filter is set by its own values and taken off by its own chip", () => {
  const every: Filters = {
    platforms: ["Windows"],
    techniques: ["T1055"],
    from: "2026-01-01",
    to: "",
    actors: ["APT29"],
    tools: ["Mimikatz"],
    publisher: "One",
    tags: [{ key: "sector", value: null }],
    cluster: 1,
    quality: 0,
    verified: false,
  };
  for (const kind of KINDS) {
    expect(isSet(kind, every)).toBe(true);
    const rest = without(kind, every);
    expect(isSet(kind, rest)).toBe(false);
    expect(KINDS.filter((other) => other !== kind).every((other) => isSet(other, rest))).toBe(true);
  }
  expect(isSet("published", set({ to: "2026-06-30" }))).toBe(true);
});

test("the technique note names the release when it is known", () => {
  expect(note("technique", "20.1")).toMatch(/^Techniques of the current ATT&CK release, 20\.1\. /);
  expect(note("technique")).toMatch(/^Techniques of the current ATT&CK release\. /);
  for (const kind of ["platform", "technique", "actor", "tool", "tag"] as const) {
    expect(note(kind)).toMatch(/ With several chosen, a report must have all of them\.$/);
  }
});

test("the limit line turns into the warning at 20 values", () => {
  expect(limitLine(0)).toEqual({ text: "Up to 20 values.", full: false });
  expect(limitLine(19).full).toBe(false);
  expect(limitLine(20)).toEqual({
    text: "This filter has 20 values, the most it takes. Remove one to add another.",
    full: true,
  });
});

test("a value is named as the artboard names it", () => {
  expect(qualityLabel(0)).toBe("0 · every report");
  expect(qualityLabel(0.3)).toBe("0.30 · the default");
  expect(qualityLabel(0.5)).toBe("0.50");
  expect(tagLabel({ key: "sector", value: null })).toBe("sector · any value");
  expect(tagLabel({ key: "sector", value: "finance" })).toBe("sector:finance");
  expect(entityLabel({ name: "APT29", matched_alias: "Cozy Bear" })).toBe("APT29 · alias Cozy Bear");
  expect(entityLabel({ name: "APT29", matched_alias: "apt29" })).toBe("APT29");
  expect(entityLabel({ name: "APT29", matched_alias: null })).toBe("APT29");
  const technique = { attack_id: "T1055.001", name: "Dynamic-link Library Injection" };
  expect(
    techniqueLabel(
      { ...technique, parent: { name: "Process Injection" }, deprecated: false, revoked: false },
      "20.1",
    ),
  ).toBe("T1055.001 Dynamic-link Library Injection · under Process Injection");
  expect(
    techniqueLabel(
      { attack_id: "T1072", name: "Software Deployment Tools", parent: null, deprecated: true, revoked: false },
      "20.1",
    ),
  ).toBe("T1072 Software Deployment Tools · deprecated in 20.1");
  expect(
    techniqueLabel({ attack_id: "T1078", name: "Valid Accounts", parent: null, deprecated: true, revoked: true }),
  ).toBe("T1078 Valid Accounts · revoked");
});

test("the tags a picker offers: each key by itself, then its values, in use on reports only", () => {
  const tag = (key: string, value: string | null, reports = 1) => ({ key, value, reports });
  expect(
    tagOptions([
      tag("status", "reviewed"),
      tag("sector", "telecom"),
      tag("sector", "finance"),
      tag("reviewed", null),
      tag("exercise", "spring-2026", 0),
    ]),
  ).toEqual([
    { key: "reviewed", value: null },
    { key: "sector", value: null },
    { key: "sector", value: "finance" },
    { key: "sector", value: "telecom" },
    { key: "status", value: null },
    { key: "status", value: "reviewed" },
  ]);
  expect(tagOptions([])).toEqual([]);
});
