// The brief page: what it says and works out (words.ts).
import { describe, expect, it } from "vitest";
import { tagHelp, tagRefusal } from "../report/changes";
import {
  actionChip,
  citedFigures,
  citedRanges,
  citeLabel,
  deletedCounts,
  deletedNotice,
  draftedLine,
  emulatedBy,
  lostWords,
  metaRows,
  outline,
  previousVersion,
  quotedBy,
  readTag,
  savedWords,
  sourceNote,
  sourceTitle,
  stepNumber,
  stepSuperseded,
  supersededCount,
  supersededNotice,
  taggedFoot,
  taggedRow,
  taggedTitle,
  titleOf,
  unsourcedWords,
  elsewhereWords,
  withoutTag,
  withTags,
  writeTag,
  type Brief,
  type BriefListed,
  type Reference,
  type TaggedBrief,
} from "./words";

const listed = (id: number, version: number): BriefListed => ({
  id,
  version,
  created_at: "2026-11-09T12:00:00Z",
  prompt_version: "v2",
  model_alias: "brief",
  model_id: "sample-model",
  job_id: 422,
  sources: 3,
  behaviors: 9,
});

const lines = (start: number, end: number | null) => ({
  start_line: start,
  end_line: end,
  figure_id: null,
  figure_ordinal: null,
});
const figure = (ordinal: number) => ({
  start_line: null,
  end_line: null,
  figure_id: 100 + ordinal,
  figure_ordinal: ordinal,
});

const reference = (id: number, reportId: number, more: Partial<Reference> = {}): Reference => ({
  behavior_id: id,
  report_id: reportId,
  deleted: false,
  superseded: false,
  behavior: null,
  ...more,
});

const BRIEF: Brief = {
  ...listed(193, 3),
  campaign: { id: 5, name: "November" },
  latest: true,
  notice: "A notice.",
  content: {
    objective: "An objective.",
    actors: [],
    tools: [],
    steps: [{ title: "One", behavior_ids: [1, 2, 9], procedure: "Do.", actions: [] }],
    platforms: ["Windows", "Linux"],
    uncertainties: ["One."],
    not_reproduced: [],
  },
  source_reports: [
    { report_id: 10, title: "Ten", deleted: false },
    { report_id: 11, title: null, deleted: true },
    { report_id: 12, title: "  ", deleted: false },
  ],
  referenced_behaviors: [
    reference(1, 10, { superseded: true }),
    reference(2, 10),
    reference(3, 11, { deleted: true }),
    reference(4, 11, { deleted: true }),
    reference(5, 12),
  ],
  tags: [
    { id: 31, key: "priority", value: "high" },
    { id: 32, key: "reviewed", value: null },
  ],
};

describe("the address", () => {
  it("reads the open tag's ID, and nothing from what is no row's number", () => {
    expect(readTag(new URLSearchParams("tag=31"))).toBe(31);
    for (const bad of ["", "tag=", "tag=abc", "tag=0", "tag=-1", "tag=1.5", "tag=9007199254740993"]) {
      expect(readTag(new URLSearchParams(bad)), bad).toBeNull();
    }
  });

  it("writes it and takes it away, keeping what else the address holds", () => {
    expect(writeTag(31, new URLSearchParams("x=1")).toString()).toBe("x=1&tag=31");
    expect(writeTag(32, new URLSearchParams("tag=31")).toString()).toBe("tag=32");
    expect(writeTag(null, new URLSearchParams("tag=31&x=1")).toString()).toBe("x=1");
    expect(readTag(writeTag(7, new URLSearchParams()))).toBe(7);
  });
});

describe("the header", () => {
  it("names the version and says what the brief was drafted from", () => {
    expect(titleOf(BRIEF)).toBe("Emulation brief · version 3");
    expect(draftedLine({ created_at: "2026-11-09", sources: 3, behaviors: 9 })).toBe(
      "Drafted 2026-11-09 from 3 reports and 9 behaviors. Read only: to change it, re-link on the campaign and draft a new version.",
    );
    expect(draftedLine({ created_at: "2026-11-09", sources: 1, behaviors: 1 })).toContain(
      "from 1 report and 1 behavior.",
    );
  });

  it("finds the version before this one, whatever the order and the gaps", () => {
    const versions = [listed(193, 3), listed(181, 1), listed(187, 2)];
    expect(previousVersion(versions, { version: 3 })?.id).toBe(187);
    expect(previousVersion(versions, { version: 2 })?.id).toBe(181);
    expect(previousVersion(versions, { version: 1 })).toBeNull();
    expect(previousVersion([listed(193, 5), listed(181, 2)], { version: 5 })?.id).toBe(181);
    expect(previousVersion(undefined, { version: 3 })).toBeNull();
    expect(previousVersion([], { version: 3 })).toBeNull();
  });
});

describe("the notices", () => {
  it("counts the superseded references and words one and several", () => {
    expect(supersededCount(BRIEF)).toBe(1);
    expect(supersededNotice(2)).toEqual({
      strong: "2 references are superseded.",
      rest: " Their report was extracted again after this brief was drafted. The brief keeps its original content; the affected steps are marked below.",
    });
    expect(supersededNotice(1).strong).toBe("1 reference is superseded.");
    expect(supersededNotice(1).rest).toContain("Its report was extracted again");
  });

  it("counts the deleted sources with their behaviors and words one and several", () => {
    expect(deletedCounts(BRIEF)).toEqual({ sources: 1, behaviors: 2 });
    expect(deletedNotice(1, 2)).toEqual({
      strong: "1 source report was deleted.",
      rest: ' The brief keeps its original content. Its 2 behaviors from that report can no longer be opened. The report is marked under "Drafted from".',
    });
    expect(deletedNotice(2, 1)).toEqual({
      strong: "2 source reports were deleted.",
      rest: ' The brief keeps its original content. Their 1 behavior from those reports can no longer be opened. The reports are marked under "Drafted from".',
    });
    expect(deletedNotice(1, 0).rest).toBe(
      ' The brief keeps its original content. The report is marked under "Drafted from".',
    );
  });
});

describe("the steps", () => {
  it("says what a step quotes of a behavior: the lines once each, then the parts", () => {
    const cite = (behavior_id: number, found_in: "lines" | "detail" | "statement", start: number | null = null, end = start) =>
      ({ behavior_id, found_in, start_line: start, end_line: end });
    const step = {
      cites: [cite(1, "detail"), cite(1, "lines", 30, 31), cite(2, "lines", 9), cite(1, "lines", 30, 31), cite(1, "statement"), cite(1, "detail")],
    };
    expect(quotedBy(step, 1, 10)).toEqual({
      lines: [{ label: "lines 30–31", to: "/reports/10/text?lines=30-31" }],
      parts: ["a technical detail", "its statement"],
    });
    expect(quotedBy(step, 2, 10)).toEqual({ lines: [{ label: "line 9", to: "/reports/10/text?lines=9" }], parts: [] });
    expect(quotedBy(step, 3, 10)).toEqual({ lines: [], parts: [] });
    // Drafted before steps had citations: nothing is said.
    expect(quotedBy({ cites: null }, 1, 10)).toBeNull();
    expect(quotedBy({}, 1, 10)).toBeNull();
  });

  it("names the code of a procedure that no behavior of the step holds", () => {
    expect(unsourcedWords({ unsourced: ["a.exe /x", "C:\\b"] })).toBe(
      "Not found in these behaviors: `a.exe /x`, `C:\\b`. The model changed it or made it up.",
    );
    expect([unsourcedWords({ unsourced: [] }), unsourcedWords({ unsourced: null }), unsourcedWords({})]).toEqual(["", "", ""]);
  });

  it("says which other steps hold the code a step carries over", () => {
    const first = { behavior_ids: [1, 2] };
    const second = { behavior_ids: [3] };
    const third = {
      behavior_ids: [4, 1],
      elsewhere: [
        { code: "a.exe  /x", behavior_ids: [3] },
        { code: "b.dll", behavior_ids: [2, 3] },
        // Of this step too, and of a behavior that is in no step.
        { code: "c", behavior_ids: [1, 4] },
        { code: "d", behavior_ids: [9] },
      ],
    };
    expect(elsewhereWords(third, [first, second, third])).toBe(
      "Carried over from another step, not in this step's behaviors: `a.exe  /x` (step 2), `b.dll` (steps 1 and 2), `c` (step 1), `d`.",
    );
    expect([{ elsewhere: [] }, { elsewhere: null }, {}].map((step) => elsewhereWords(step, [first]))).toEqual(["", "", ""]);
  });

  it("numbers them with two digits", () => {
    expect([0, 8, 9, 99].map(stepNumber)).toEqual(["01", "09", "10", "100"]);
  });

  it("gives a step its behaviors in the step's order, and says which the brief has no reference for", () => {
    const emulated = emulatedBy(BRIEF.content.steps[0]!, BRIEF);
    expect(emulated.map((one) => [one.id, one.reference?.report_id ?? null])).toEqual([
      [1, 10],
      [2, 10],
      [9, null],
    ]);
    expect(stepSuperseded(emulated)).toBe(true);
    expect(stepSuperseded(emulated.slice(1))).toBe(false);
    expect(lostWords(emulated[2]!)).toBe("Behavior 9 is not among this brief's references.");
    expect(lostWords({ id: 3, reference: BRIEF.referenced_behaviors[2]! })).toBe(
      "Behavior 3 of report 11 was deleted with its report.",
    );
  });

  it("words an action, a source's title and the button of the cited lines", () => {
    expect(actionChip({ external_id: "A-1890", name: "OAuth consent grant" })).toBe(
      "suggested action · A-1890 OAuth consent grant",
    );
    expect(sourceTitle(BRIEF.source_reports[0], 10)).toBe("Ten");
    expect(sourceTitle(BRIEF.source_reports[1], 11)).toBe("Report 11");
    expect(sourceTitle(BRIEF.source_reports[2], 12)).toBe("Report 12");
    expect(sourceTitle(undefined, 13)).toBe("Report 13");
    expect(citeLabel(false, "Ten", [lines(30, 44)])).toBe("Show cited lines · Ten · lines 30–44");
    expect(citeLabel(true, "Ten", [lines(104, 104), figure(3)])).toBe(
      "Hide cited lines · Ten · line 104, F3",
    );
  });

  it("gives each cited range once, as the service takes it, with its address; and each figure once", () => {
    expect(citedRanges(7, [lines(30, 44), lines(104, null), lines(9, 3), figure(3), lines(30, 44)])).toEqual([
      { start: 30, end: 44, lines: "30-44", to: "/reports/7/text?lines=30-44" },
      { start: 104, end: 104, lines: "104", to: "/reports/7/text?lines=104" },
      { start: 9, end: 9, lines: "9", to: "/reports/7/text?lines=9" },
    ]);
    expect(citedFigures(7, [figure(3), lines(1, 2), figure(3), figure(1)])).toEqual([
      { ordinal: 3, label: "Open figure F3", to: "/reports/7/figures?figure=3" },
      { ordinal: 1, label: "Open figure F1", to: "/reports/7/figures?figure=1" },
    ]);
  });
});

describe("the aside", () => {
  it("lists the six sections, four with their count", () => {
    expect(outline(BRIEF.content)).toEqual([
      { id: "bf-obj", label: "Objective" },
      { id: "bf-scope", label: "Actors and tools in scope" },
      { id: "bf-beh", label: "Behaviors, in order · 1" },
      { id: "bf-plat", label: "Platforms · 2" },
      { id: "bf-unc", label: "Uncertainties · 1" },
      { id: "bf-not", label: "Could not be reproduced · 0" },
    ]);
  });

  it("says of each source how many behaviors came from it, and what became of them", () => {
    const notes = BRIEF.source_reports.map((source) => sourceNote(source, BRIEF.referenced_behaviors));
    expect(notes).toEqual([
      { text: "2 behaviors · 1 superseded since drafting", tone: "amber" },
      { text: "2 behaviors · report deleted, references lost", tone: "red" },
      { text: "1 behavior", tone: "muted" },
    ]);
  });

  it("lists how the brief was drafted, with and without a job", () => {
    expect(metaRows(BRIEF)).toEqual([
      { label: "Brief ID", value: "193" },
      { label: "Prompt", value: "v2" },
      { label: "Model alias", value: "brief" },
      { label: "Model ID", value: "sample-model" },
      { label: "Drafting job", value: "#422" },
      { label: "Fetch", value: "GET /briefs/193" },
    ]);
    expect(metaRows({ ...BRIEF, job_id: null })[4]).toEqual({ label: "Drafting job", value: "not recorded" });
  });
});

describe("the briefs that carry a tag", () => {
  const row = (id: number): TaggedBrief => ({ ...listed(id, 4), campaign: { id: 3, name: "September" } });

  it("titles the list and words a row, marking this brief", () => {
    expect(taggedTitle({ key: "priority", value: "high" })).toBe("Briefs tagged priority:high");
    expect(taggedTitle({ key: "reviewed", value: null })).toBe("Briefs tagged reviewed");
    expect(taggedRow(row(172), 193)).toEqual({ name: "September · version 4", meta: "drafted 2026-11-09" });
    expect(taggedRow(row(193), 193).meta).toBe("this brief · drafted 2026-11-09");
  });

  it("says when the list is as long as the service gives", () => {
    expect(taggedFoot(3)).toBe("Newest first.");
    expect(taggedFoot(199)).toBe("Newest first.");
    expect(taggedFoot(200)).toBe("Newest first. The newest 200 are listed.");
  });
});

describe("what a write changes", () => {
  it("puts the service's tags on the brief, and takes one off, without changing the brief given", () => {
    const tags = [{ id: 40, key: "sector", value: "finance" }];
    expect(withTags(BRIEF, tags).tags).toEqual(tags);
    expect(withoutTag(BRIEF, 31).tags).toEqual([{ id: 32, key: "reviewed", value: null }]);
    expect(withoutTag(BRIEF, 99).tags).toEqual(BRIEF.tags);
    expect(BRIEF.tags).toHaveLength(2);
  });

  it("the tag form's words for a brief", () => {
    expect(tagRefusal("priority", "high", BRIEF.tags, "brief")).toBe("This brief already has that tag.");
    expect(tagRefusal("Reviewed", " ", BRIEF.tags, "brief")).toBe("This brief already has that tag.");
    expect(tagRefusal("campaign", "", [], "brief")).toBe(
      'The key "campaign" is reserved: a brief belongs to its campaign.',
    );
    expect(tagRefusal("sector", "finance", BRIEF.tags, "brief")).toBeNull();
    expect(tagHelp("brief")).not.toContain("link the report");
    expect(tagHelp()).toContain("link the report to a campaign instead.");
  });

  it("names the saved file in its line", () => {
    expect(savedWords("brief-5-v3.md")).toBe("Saved as brief-5-v3.md");
  });
});
