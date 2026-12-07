// The words and rules of ATT&CK releases: a release's row, the mappings
// on other releases, what the import form refuses and sends, the notices
// of an import and of a remap, and when a remap is over.
import { describe, expect, test } from "vitest";
import {
  afterRemap,
  behind,
  checkFoot,
  checkHead,
  checkMeta,
  checkTitle,
  checkVersion,
  currentHint,
  detectionLoaded,
  followMode,
  followRemap,
  importBody,
  importNotice,
  listLabel,
  makeCurrentText,
  remapLead,
  remapLines,
  remapWords,
  rowWords,
  underWay,
  versionKey,
  warningsOf,
  willBeCurrent,
  withCurrent,
  type Follow,
  type Followed,
  type Job,
  type Release,
  type Remap,
  type Summary,
} from "./words";

const release = (version: string, more: Partial<Release> = {}): Release => ({
  version,
  released_on: "2026-11-04",
  imported_at: "2026-11-10T16:42:20Z",
  import_job_id: null,
  is_current: false,
  techniques: 898,
  reports: 0,
  ...more,
});

const summary = (more: Partial<Summary> = {}): Summary => ({
  techniques: 898,
  entities_seeded: true,
  entities_created: 14,
  entities_updated: 163,
  aliases_added: 37,
  aliases_removed: 2,
  warnings_total: 4,
  warnings: ["a", "b", "c", "d"],
  ...more,
});

const job = (more: Partial<Job> = {}): Job => ({
  id: 432,
  kind: "attack_import",
  state: "queued",
  report_id: null,
  campaign_id: null,
  attack_version: "19.0",
  import_summary: null,
  feed_item_id: null,
  attempts: 0,
  error: null,
  created_at: "2026-11-11T14:40:00Z",
  run_after: "2026-11-11T14:40:00Z",
  started_at: null,
  heartbeat_at: null,
  finished_at: null,
  ...more,
});

const answer = (queued: number, busy: number, version = "20.1"): Remap => ({
  attack_version: version,
  queued: Array.from({ length: queued }, (_, index) => ({ report_id: index + 1, job_id: 500 + index })),
  busy: Array.from({ length: busy }, (_, index) => 900 + index),
});

describe("a release", () => {
  test("versions are ordered by their parts, not as text", () => {
    expect(versionKey("9.1")).toBeLessThan(versionKey("10.0"));
    expect(versionKey("20.1")).toBeGreaterThan(versionKey("20.0"));
    expect(versionKey("18.10")).toBeGreaterThan(versionKey("18.9"));
  });

  test("detection text is loaded before ATT&CK 18", () => {
    expect(detectionLoaded("16.1")).toBe(true);
    expect(detectionLoaded("17.9")).toBe(true);
    expect(detectionLoaded("18.0")).toBe(false);
    expect(detectionLoaded("20.1")).toBe(false);
  });

  test("its row, with times in UTC and a release with no date", () => {
    expect(rowWords(release("20.1", { techniques: 1898, reports: 214 }))).toEqual({
      released: "2026-11-04",
      techniques: "1,898",
      reports: "214",
      imported: "2026-11-10 16:42",
      detection: "Not loaded",
    });
    expect(rowWords(release("16.1", { released_on: null })).released).toBe("unknown");
    expect(rowWords(release("16.1")).detection).toBe("Loaded");
    expect(rowWords(release("20.1", { imported_at: "2026-11-11T01:05:00+02:00" })).imported).toBe(
      "2026-11-10 23:05",
    );
  });

  test("its import warnings, from its import job", () => {
    const with_ = release("20.1", { import_job_id: 402 });
    expect(warningsOf(release("18.1"), null)).toEqual({ link: false, text: "not kept: no import job" });
    expect(warningsOf(with_, null)).toEqual({ link: false, text: "not kept: no import job" });
    expect(warningsOf(with_, undefined)).toEqual({ link: false, text: "" });
    expect(warningsOf(with_, job({ state: "succeeded" }))).toEqual({ link: false, text: "not kept" });
    const stored = (sum: Summary) => warningsOf(with_, job({ state: "succeeded", import_summary: sum }));
    expect(stored(summary())).toEqual({ link: true, text: "4 warnings" });
    expect(stored(summary({ warnings_total: 0, warnings: [] }))).toEqual({ link: false, text: "none" });
    expect(stored(summary({ warnings_total: 1, entities_seeded: false }))).toEqual({
      link: true,
      text: "1 warning · entities not seeded",
    });
  });

  test("the list's heading", () => {
    expect(listLabel(4)).toBe("Imported releases · 4");
    expect(listLabel(0)).toBe("Imported releases");
  });
});

describe("mappings on other releases", () => {
  const NOTHING =
    "Nothing to remap. After another release is made current, the reports still mapped against this one are listed here.";

  test("no release is current: nothing is said", () => {
    expect(behind([])).toBeNull();
    expect(behind([release("20.1")])).toBeNull();
  });

  test("every mapped report is on the current release", () => {
    expect(behind([release("20.1"), release("18.1", { is_current: true, reports: 214 })])).toEqual({
      head: "All 214 mapped reports are on ATT&CK 18.1.",
      text: NOTHING,
      canRemap: false,
      older: [],
    });
    expect(behind([release("18.1", { is_current: true, reports: 1 })])!.head).toBe(
      "The 1 mapped report is on ATT&CK 18.1.",
    );
    expect(behind([release("18.1", { is_current: true })])!.head).toBe(
      "No report has technique mappings yet.",
    );
    expect(behind([release("18.1", { is_current: true, reports: 2946 })])!.head).toBe(
      "All 2,946 mapped reports are on ATT&CK 18.1.",
    );
  });

  test("an older release is behind the current one: a remap is offered", () => {
    expect(behind([release("20.1", { is_current: true }), release("18.1", { reports: 214 })])).toEqual({
      head: "214 reports have mappings made against ATT&CK 18.1.",
      text: "A remap carries them over to 20.1 without a model: unchanged techniques stay, revoked ones are replaced by their successor, and anything unclear is marked for a check.",
      canRemap: true,
      older: ["18.1"],
    });
    const several = behind([
      release("20.1", { is_current: true, reports: 9 }),
      release("16.1", { reports: 3 }),
      release("18.1", { reports: 1 }),
      release("9.1", { reports: 2 }),
    ])!;
    expect(several.head).toBe(
      "1 report has mappings made against ATT&CK 18.1, 3 against ATT&CK 16.1 and 2 against ATT&CK 9.1.",
    );
    expect(several.older).toEqual(["18.1", "16.1", "9.1"]);
  });

  test("a newer release than the current one: a remap only goes forward", () => {
    const newer = behind([release("20.1", { reports: 214 }), release("18.1", { is_current: true })])!;
    expect(newer).toEqual({
      head: "214 reports have mappings made against ATT&CK 20.1.",
      text: "ATT&CK 20.1 is newer than the current release, and a remap only goes forward. To map a report against 18.1, re-run technique mapping on that report.",
      canRemap: false,
      older: [],
    });
    const both = behind([
      release("21.0", { reports: 1 }),
      release("20.1", { reports: 2 }),
      release("19.1", { is_current: true }),
      release("18.1", { reports: 5 }),
    ])!;
    expect(both.canRemap).toBe(true);
    expect(both.older).toEqual(["18.1"]);
    expect(both.text).toBe(
      "A remap carries them over to 19.1 without a model: unchanged techniques stay, revoked ones are replaced by their successor, and anything unclear is marked for a check. ATT&CK 21.0 and 20.1 are newer than the current release, and a remap only goes forward. To map a report against 19.1, re-run technique mapping on that report.",
    );
  });

  test("the remap dialog's words name the releases", () => {
    expect(remapLead("20.1", ["18.1"])).toBe(
      "Carries the mappings made against 18.1 over to 20.1, following the changes ATT&CK itself records between releases. No model is used.",
    );
    expect(remapLead("20.1", ["18.1", "16.1"])).toContain("made against 18.1 and 16.1 over to 20.1");
    expect(remapLead("20.1", [])).toContain("made against older releases over to 20.1");
    expect(remapLines("20.1", ["18.1"])).toHaveLength(7);
    expect(remapLines("20.1", ["18.1"])[3]).toBe(
      "A technique that is not in 20.1 at all keeps its 18.1 mapping, marked for a check.",
    );
    expect(remapLines("20.1", ["18.1", "16.1"])[3]).toBe(
      "A technique that is not in 20.1 at all keeps the mapping it has, marked for a check.",
    );
  });
});

describe("the remap the page queued", () => {
  test("what was queued and what was left out", () => {
    expect(remapWords(afterRemap(null, answer(211, 3)))).toBe(
      "Remap to ATT&CK 20.1 is queued: one remap job for each of 211 reports. Each report moves to 20.1 when its job succeeds. 3 reports were left out because they had a job queued or running. Queue the remap again when those jobs have finished.",
    );
    expect(remapWords(afterRemap(null, answer(1, 0)))).toBe(
      "Remap to ATT&CK 20.1 is queued: one remap job for 1 report. The report moves to 20.1 when its job succeeds.",
    );
    expect(remapWords(afterRemap(null, answer(0, 0)))).toBe(
      "Nothing was queued: no report has mappings to carry over to ATT&CK 20.1.",
    );
    expect(remapWords(afterRemap(null, answer(0, 1)))).toBe(
      "No remap job was queued for ATT&CK 20.1. 1 report was left out because it had a job queued or running. Queue the remap again when that job has finished.",
    );
    expect(remapWords(afterRemap(null, answer(2946, 0)))).toContain("each of 2,946 reports");
  });

  test("asked again: the jobs add up, the reports left out are the latest answer's", () => {
    const first = afterRemap(null, answer(211, 3));
    expect(first).toEqual({ version: "20.1", queued: 211, busy: 3, again: "" });
    const same = afterRemap(first, answer(0, 3));
    expect(same).toEqual({
      version: "20.1",
      queued: 211,
      busy: 3,
      again: "Asked again: no new jobs. The 3 reports are still busy.",
    });
    expect(afterRemap(first, answer(0, 1)).again).toBe(
      "Asked again: no new jobs. The 1 report is still busy.",
    );
    expect(afterRemap(first, answer(0, 0)).again).toBe("Asked again: no new jobs. No report is left out.");
    expect(afterRemap(same, answer(2, 1))).toEqual({ version: "20.1", queued: 213, busy: 1, again: "" });
    // Another release was made current meanwhile: it is another remap.
    expect(afterRemap(first, answer(4, 0, "21.0"))).toEqual({
      version: "21.0",
      queued: 4,
      busy: 0,
      again: "",
    });
  });
});

describe("is the remap over", () => {
  const round = (queued: boolean, running: boolean) => ({ queued, running });

  test("a remap is under way while either request has a job", () => {
    for (const before of ["none", "under", "settling", "over"] as Follow[]) {
      expect(followRemap(before, round(true, false))).toBe("under");
      expect(followRemap(before, round(false, true))).toBe("under");
      expect(followRemap(before, round(true, true))).toBe("under");
    }
  });

  test("it is over after two rounds with no job, one after another", () => {
    expect(followRemap("under", round(false, false))).toBe("settling");
    expect(followRemap("settling", round(false, false))).toBe("over");
    // A job seen again between them: under way, and two more rounds are needed.
    expect(followRemap("settling", round(false, true))).toBe("under");
    expect(followRemap(followRemap("under", round(false, false)), round(true, false))).toBe("under");
  });

  test("with nothing seen, nothing is over; what is over stays over", () => {
    expect(followRemap("none", round(false, false))).toBe("none");
    expect(followRemap("over", round(false, false))).toBe("over");
  });

  test("the page asks again every 5 seconds only while a remap is under way", () => {
    expect(followMode("under")).toBe("active");
    expect(followMode("settling")).toBe("active");
    expect(followMode("none")).toBe("off");
    expect(followMode("over")).toBe("off");
    expect(underWay("settling")).toBe(true);
    expect(underWay("over")).toBe(false);
  });
});

describe("the import", () => {
  const LIST = [release("20.1", { is_current: true }), release("18.1")];

  test("the form refuses what it can tell itself, in the artboard's order", () => {
    expect(checkVersion("", LIST, [])).toEqual({ refusal: "Enter a version number." });
    expect(checkVersion("   ", LIST, [])).toEqual({ refusal: "Enter a version number." });
    for (const typed of ["20", "20.", ".1", "v20.1", "20.1.1", "20,1", "12345.1", "1.12345", "٢٠.١"]) {
      expect(checkVersion(typed, LIST, []), typed).toEqual({
        refusal: "Use a release number with both parts, such as 20.1.",
      });
    }
    expect(checkVersion("18.1", LIST, [])).toEqual({ refusal: "That ATT&CK release is already imported." });
    expect(checkVersion("19.0", LIST, ["19.0"])).toEqual({
      refusal: "An import of that ATT&CK release is already queued.",
    });
    expect(checkVersion(" 19.0 ", LIST, ["17.1"])).toEqual({ version: "19.0" });
    expect(checkVersion("1234.5678", [], [])).toEqual({ version: "1234.5678" });
  });

  test("the body: the version, and 'make_current' only when the box is ticked", () => {
    expect(importBody("19.0", false)).toEqual({ version: "19.0" });
    expect(importBody("19.0", true)).toEqual({ version: "19.0", make_current: true });
  });

  test("the hint under the box, and whether the import will be current", () => {
    expect(currentHint("20.1")).toBe("Left unticked, ATT&CK 20.1 stays current.");
    expect(currentHint(null)).toBe("No release is current yet, so this one becomes current either way.");
    const under: Followed = { id: 432, version: "20.1", current: true, job: job() };
    expect(willBeCurrent(true, "20.1", [])).toBe(true);
    expect(willBeCurrent(false, "20.1", [])).toBe(false);
    expect(willBeCurrent(false, null, [])).toBe(true);
    expect(willBeCurrent(false, null, [under])).toBe(false);
    expect(willBeCurrent(true, null, [under])).toBe(true);
    // An import that failed will not make anything current.
    expect(willBeCurrent(false, null, [{ ...under, job: job({ state: "failed" }) }])).toBe(true);
    expect(willBeCurrent(false, null, [{ ...under, current: false }])).toBe(true);
  });

  test("its notice, as its job stands", () => {
    const one = (more: Partial<Job>, current = false): Followed => ({
      id: 432,
      version: "19.0",
      current,
      job: job(more),
    });
    expect(importNotice(one({}))).toEqual({
      look: "work",
      text: "Import of ATT&CK 19.0 is queued as job #432. It appears below when the job succeeds.",
      error: null,
    });
    expect(importNotice(one({}, true)).text).toBe(
      "Import of ATT&CK 19.0 is queued as job #432. It appears below, as the current release, when the job succeeds.",
    );
    expect(importNotice(one({ state: "running" })).text).toBe(
      "Import of ATT&CK 19.0 is running as job #432. It appears below when the job succeeds.",
    );
    expect(importNotice(one({ error: "network: A network request failed." }))).toEqual({
      look: "work",
      text: "Import of ATT&CK 19.0 is waiting to be tried again as job #432. It appears below when the job succeeds.",
      error: "A network request failed.",
    });
    expect(importNotice(one({ state: "succeeded", import_summary: summary() }))).toEqual({
      look: "done",
      text: "ATT&CK 19.0 is imported, by job #432: 898 techniques stored. The import succeeded with 4 warnings.",
      error: null,
    });
    expect(
      importNotice(
        one({
          state: "succeeded",
          import_summary: summary({ techniques: 1, entities_seeded: false, warnings_total: 0 }),
        }),
      ).text,
    ).toBe("ATT&CK 19.0 is imported, by job #432: 1 technique stored, entities not seeded. No warnings.");
    expect(importNotice(one({ state: "succeeded" })).text).toBe("ATT&CK 19.0 is imported, by job #432.");
    expect(
      importNotice(one({ state: "failed", error: "attack_release_not_found: No ATT&CK release with that version was found." })),
    ).toEqual({
      look: "failed",
      text: "Import of ATT&CK 19.0 failed as job #432.",
      error: "No ATT&CK release with that version was found.",
    });
    expect(importNotice(one({ state: "failed" })).error).toBeNull();
    expect(importNotice(one({ state: "cancelled" }))).toEqual({
      look: "ended",
      text: "Import of ATT&CK 19.0 was cancelled as job #432.",
      error: null,
    });
    expect(importNotice(one({}), true)).toEqual({
      look: "ended",
      text: "Job #432, the import of ATT&CK 19.0, was not found.",
      error: null,
    });
  });
});

describe("making a release current", () => {
  test("the dialog's first line names the release that stays imported", () => {
    expect(makeCurrentText("19.1", "20.1")).toBe(
      "New technique mappings will be made against 19.1, and technique filters in search will be read against it. ATT&CK 20.1 stays imported.",
    );
    expect(makeCurrentText("19.1", null)).toBe(
      "New technique mappings will be made against 19.1, and technique filters in search will be read against it.",
    );
  });

  test("the answer makes its release the only current one", () => {
    const list = [release("20.1", { is_current: true, reports: 4 }), release("19.1"), release("18.1")];
    const next = withCurrent(list, release("19.1", { is_current: true, techniques: 890 }));
    expect(next.map((one) => [one.version, one.is_current])).toEqual([
      ["20.1", false],
      ["19.1", true],
      ["18.1", false],
    ]);
    expect(next[1]!.techniques).toBe(890);
    expect(next[0]!.reports).toBe(4);
    // The list given is not changed.
    expect(list[0]!.is_current).toBe(true);
  });
});

describe("reports with mappings to check", () => {
  test("the heading and the line under the list, for a list that is whole and one that is full", () => {
    expect(checkHead(9)).toBe("Reports with mappings to check · 9");
    expect(checkFoot(9)).toBe("Showing 9 of 9 reports");
    expect(checkFoot(1)).toBe("Showing 1 of 1 report");
    expect(checkHead(50)).toBe("Reports with mappings to check · 50+");
    expect(checkFoot(50)).toBe("Showing the newest 50 reports");
  });

  test("a report's title and the line under it", () => {
    expect(checkTitle({ id: 7, title: "A title" })).toBe("A title");
    expect(checkTitle({ id: 7, title: null })).toBe("Report 7");
    expect(checkMeta({ publisher: "Publisher", published_on: "2026-10-22" })).toBe(
      "Publisher · published 2026-10-22",
    );
    expect(checkMeta({ publisher: null, published_on: "2026-10-22" })).toBe("published 2026-10-22");
    expect(checkMeta({ publisher: "Publisher", published_on: null })).toBe("Publisher");
    expect(checkMeta({ publisher: null, published_on: null })).toBe("");
  });
});
