// The campaign pages: what they say and work out (words.ts).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ADVICE,
  ALL_LINKED,
  available,
  behaviorMeta,
  briefMade,
  briefStat,
  briefsWords,
  briefWhen,
  checkForm,
  createBody,
  currentOf,
  draftChoice,
  draftRow,
  editPatch,
  EMPTY_FORM,
  emptyWords,
  errorParts,
  FIELDS,
  filterCount,
  filterLabel,
  formOf,
  linesWords,
  linkBehaviorsLabel,
  linkCounts,
  linkedLine,
  linkMoreLabel,
  linkReportsLabel,
  newestPeriodFirst,
  nextVersion,
  notReadyWords,
  objectiveOf,
  periodMessage,
  periodOf,
  pickCount,
  pickEmpty,
  pickLabel,
  readStatus,
  reportMeta,
  reportTitle,
  sourceCount,
  STATUS_NOTE,
  STATUSES,
  supersededWords,
  techniqueChips,
  typed,
  unchanged,
  unlinkBody,
  unlinked,
  withBehaviors,
  withDetails,
  withJob,
  withoutBehavior,
  withoutReport,
  withReports,
  writeStatus,
  type Behavior,
  type BriefListed,
  type Campaign,
  type CampaignDetail,
  type Form,
  type LatestJob,
  type Linked,
  type LinkedBehavior,
  type ReportRow,
  type ReportState,
} from "./words";

const document = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "..", "openapi.json"), "utf8"),
) as {
  components: {
    schemas: Record<string, { enum?: string[]; properties?: Record<string, unknown> }>;
  };
};
const members = (name: string) => document.components.schemas[name]!.enum!;

function campaign(id: number, more: Partial<Campaign> = {}): Campaign {
  return {
    id,
    name: `Campaign ${id}`,
    objective: null,
    period_start: "2026-11-02",
    period_end: "2026-11-27",
    status: "planned",
    reports: 0,
    behaviors: 0,
    briefs: 0,
    created_at: "2026-10-20T09:00:00Z",
    updated_at: "2026-10-20T09:00:00Z",
    ...more,
  };
}

function row(id: number, more: Partial<ReportRow> = {}): ReportRow {
  return {
    id,
    state: "ready",
    title: `Report ${id} title`,
    publisher: "Sample Publisher One",
    published_on: "2026-10-21",
    source_url: null,
    final_url: null,
    filename: null,
    mime_type: null,
    content_hash: null,
    draft_revision: 1,
    line_count: 100,
    cluster_id: null,
    review_mode: "operator",
    confirmed_at: null,
    ingested_at: "2026-10-21T09:00:00Z",
    updated_at: "2026-10-21T09:00:00Z",
    latest_job: null,
    quality: null,
    actors: [],
    ...more,
  };
}

function behavior(id: number, ordinal: number, more: Partial<Behavior> = {}): Behavior {
  return {
    id,
    ordinal,
    statement: `Behavior ${id}`,
    classification: "report_supported",
    confidence: "high",
    uncertainties: [],
    verified: false,
    verified_at: null,
    sources: [],
    mappings: [],
    procedures: [],
    actors: [],
    tools: [],
    targets: [],
    ...more,
  };
}

const linkedBehavior = (id: number, ordinal: number, superseded = false): LinkedBehavior => ({
  ...behavior(id, ordinal),
  superseded,
  linked_at: "2026-11-03T09:00:00Z",
});

const entry = (report: ReportRow, ...behaviors: LinkedBehavior[]): Linked => ({
  report,
  linked_at: "2026-11-03T09:00:00Z",
  behaviors,
});

function detail(linked: Linked[], more: Partial<CampaignDetail> = {}): CampaignDetail {
  return { ...campaign(5), linked, latest_draft_job: null, ...more };
}

const lines = (start: number, end: number | null) => ({
  start_line: start,
  end_line: end,
  figure_id: null,
  figure_ordinal: null,
});

const job = (state: LatestJob["state"], error: string | null = null, id = 436): LatestJob => ({
  id,
  kind: "brief_draft",
  state,
  error,
});

describe("the list", () => {
  it("has words for every status the service knows, in the artboard's order", () => {
    expect([...STATUSES].sort()).toEqual([...members("CampaignStatus")].sort());
    expect(STATUSES).toEqual(["planned", "active", "completed", "cancelled"]);
    expect(Object.keys(STATUS_NOTE).sort()).toEqual([...members("CampaignStatus")].sort());
    expect([null, ...STATUSES].map(filterLabel)).toEqual([
      "All",
      "Planned",
      "Active",
      "Completed",
      "Cancelled",
    ]);
  });

  it("reads the status filter from the address, and drops what is no status", () => {
    expect(readStatus(new URLSearchParams("status=active"))).toBe("active");
    expect(readStatus(new URLSearchParams("status=done"))).toBeNull();
    expect(readStatus(new URLSearchParams(""))).toBeNull();
    expect(writeStatus("completed", new URLSearchParams("x=1")).toString()).toBe(
      "x=1&status=completed",
    );
    expect(writeStatus(null, new URLSearchParams("status=active&x=1")).toString()).toBe("x=1");
  });

  it("orders by the newest period, not by creation", () => {
    const rows = [
      campaign(6, { period_start: "2026-07-06", period_end: "2026-07-24" }),
      campaign(5, { period_start: "2026-11-02", period_end: "2026-11-27" }),
      campaign(4, { period_start: "2026-12-01", period_end: "2026-12-18" }),
      campaign(3, { period_start: "2026-11-02", period_end: "2026-11-30" }),
      campaign(2, { period_start: "2026-11-02", period_end: "2026-11-27" }),
    ];
    expect(newestPeriodFirst(rows).map((one) => one.id)).toEqual([4, 3, 5, 2, 6]);
    // The list given is left as it was.
    expect(rows.map((one) => one.id)).toEqual([6, 5, 4, 3, 2]);
  });

  it("counts the campaigns of each status", () => {
    const rows = [campaign(1), campaign(2, { status: "active" }), campaign(3)];
    expect(filterCount(rows, null)).toBe(3);
    expect(filterCount(rows, "planned")).toBe(2);
    expect(filterCount(rows, "cancelled")).toBe(0);
  });

  it("says what a row lacks", () => {
    expect(objectiveOf(campaign(1))).toBe("No objective recorded.");
    expect(objectiveOf(campaign(1, { objective: "Test it." }))).toBe("Test it.");
    expect([0, 1, 3].map(briefsWords)).toEqual(["none yet", "1 version", "3 versions"]);
    expect(emptyWords(0)).toBe("No campaigns yet.");
    expect(emptyWords(4)).toBe("No campaigns have this status.");
  });
});

describe("the forms", () => {
  const filled: Form = {
    name: "December 2026 · Remote tools",
    start: "2026-12-01",
    end: "2026-12-18",
    objective: "",
    status: "planned",
  };

  it("refuses what the artboard refuses, under the name or the period", () => {
    expect(checkForm({ ...filled, name: "   " })).toEqual({
      text: "Give the campaign a name.",
      under: "name",
      outlined: ["name"],
    });
    expect(checkForm({ ...filled, start: "", end: "" })).toEqual({
      text: "Set both the period start and the period end.",
      under: "period",
      outlined: ["period_start", "period_end"],
    });
    expect(checkForm({ ...filled, start: "" })?.outlined).toEqual(["period_start"]);
    expect(checkForm({ ...filled, end: "" })?.outlined).toEqual(["period_end"]);
    expect(checkForm({ ...filled, end: "2026-11-30" })).toEqual({
      text: "The period end is before the period start.",
      under: "period",
      outlined: ["period_end"],
    });
    expect(checkForm(filled)).toBeNull();
    expect(checkForm({ ...filled, end: filled.start })).toBeNull();
    // The name is asked for first.
    expect(checkForm(EMPTY_FORM)?.under).toBe("name");
  });

  it("builds the body of a new campaign: an objective only when one was typed", () => {
    expect(createBody({ ...filled, name: "  December  " })).toEqual({
      name: "December",
      period_start: "2026-12-01",
      period_end: "2026-12-18",
      status: "planned",
    });
    expect(createBody({ ...filled, objective: "  Test it. ", status: "active" })).toEqual({
      name: filled.name,
      period_start: "2026-12-01",
      period_end: "2026-12-18",
      status: "active",
      objective: "Test it.",
    });
  });

  it("names the fields as the service's models do", () => {
    const fields = (name: string) => Object.keys(document.components.schemas[name]!.properties!);
    expect([...FIELDS].sort()).toEqual(fields("CampaignIn").sort());
    expect([...FIELDS].sort()).toEqual(fields("CampaignPatch").sort());
  });

  it("sends only what an edit changed, and null for an emptied objective", () => {
    const before = formOf(
      campaign(5, { name: "November", objective: "Test it.", status: "active" }),
    );
    expect(before).toEqual({
      name: "November",
      start: "2026-11-02",
      end: "2026-11-27",
      objective: "Test it.",
      status: "active",
    });
    expect(editPatch(before, before)).toEqual({});
    expect(unchanged(editPatch(before, before))).toBe(true);
    // Spaces around a text are no change.
    expect(editPatch(before, { ...before, name: " November ", objective: "Test it. " })).toEqual({});
    expect(editPatch(before, { ...before, name: "November two" })).toEqual({ name: "November two" });
    expect(editPatch(before, { ...before, objective: "  " })).toEqual({ objective: null });
    expect(editPatch(before, { ...before, objective: "Other." })).toEqual({ objective: "Other." });
    expect(
      editPatch(before, { ...before, start: "2026-11-03", end: "2026-11-28", status: "completed" }),
    ).toEqual({ period_start: "2026-11-03", period_end: "2026-11-28", status: "completed" });
    expect(unchanged({ status: "completed" })).toBe(false);
    // A campaign without an objective opens with an empty field.
    expect(formOf(campaign(5)).objective).toBe("");
    expect(editPatch(formOf(campaign(5)), formOf(campaign(5)))).toEqual({});
  });

  it("knows typed text that closing would lose", () => {
    expect(typed(EMPTY_FORM, EMPTY_FORM)).toBe(false);
    expect(typed(EMPTY_FORM, { ...EMPTY_FORM, objective: " " })).toBe(true);
    expect(typed(EMPTY_FORM, { ...EMPTY_FORM, status: "active" })).toBe(true);
  });

  it("puts the service's words for the two dates on one line", () => {
    expect(periodMessage({})).toBeNull();
    expect(periodMessage({ period_end: "Not before the start." })).toBe("Not before the start.");
    expect(periodMessage({ period_start: "A date.", period_end: "A date too." })).toBe(
      "A date. A date too.",
    );
  });
});

describe("a campaign's links", () => {
  const oauth = entry(
    row(226),
    linkedBehavior(1, 1),
    linkedBehavior(2, 3),
    linkedBehavior(3, 3, true),
    linkedBehavior(4, 4, true),
  );
  const kit = entry(row(224), linkedBehavior(5, 2));

  it("writes the period, a report's title and its line", () => {
    expect(periodOf(campaign(5))).toBe("2026-11-02 to 2026-11-27");
    expect(reportTitle(row(7))).toBe("Report 7 title");
    expect(reportTitle(row(7, { title: null }))).toBe("Report 7");
    expect(reportMeta(row(7))).toBe("Sample Publisher One · published 2026-10-21");
    expect(reportMeta(row(7, { publisher: null }))).toBe("published 2026-10-21");
    expect(reportMeta(row(7, { published_on: null }))).toBe("Sample Publisher One");
    expect(reportMeta(row(7, { publisher: null, published_on: null }))).toBe("");
  });

  it("counts what is linked, the superseded ones among the behaviors", () => {
    expect(linkCounts([oauth, kit])).toEqual({ reports: 2, behaviors: 5, superseded: 2 });
    expect(linkCounts([])).toEqual({ reports: 0, behaviors: 0, superseded: 0 });
    expect(currentOf(oauth).map((one) => one.id)).toEqual([1, 2]);
    expect(supersededWords(1)).toBe("1 linked behavior is superseded.");
    expect(supersededWords(2)).toBe("2 linked behaviors are superseded.");
  });

  it("says how many behaviors a report has linked, and what a report that is not ready waits for", () => {
    expect(linkedLine(oauth)).toBe("4 behaviors linked");
    expect(linkedLine(kit)).toBe("1 behavior linked");
    expect(linkedLine(entry(row(9, { state: "enriching" })))).toBe(
      "0 behaviors linked · still enriching, no behaviors yet",
    );
    expect(linkedLine(entry(row(9, { state: "failed" })))).toBe(
      "0 behaviors linked · failed, no behaviors yet",
    );
    // Every state the service knows has words.
    for (const state of members("ReportState") as ReportState[]) {
      expect(linkedLine(entry(row(9, { state })))).not.toContain("undefined");
      if (state !== "ready") expect(notReadyWords(state)).toMatch(/^This report (is still|has failed)/);
    }
    expect(notReadyWords("enriching")).toBe(
      "This report is still enriching. Its behaviors can be linked once extraction finishes.",
    );
    expect(linkMoreLabel(oauth)).toBe("Link more behaviors");
    expect(linkMoreLabel(entry(row(9)))).toBe("Link behaviors");
  });

  it("writes a behavior's techniques and lines", () => {
    const mapped = behavior(1, 1, {
      mappings: [
        { attack_id: "T1528", name: "Steal Application Access Token" } as Behavior["mappings"][number],
        { attack_id: "T1087.004", name: "Cloud Account" } as Behavior["mappings"][number],
      ],
      sources: [
        lines(41, 52),
        lines(104, 104),
        lines(7, null),
        { start_line: null, end_line: null, figure_id: 33, figure_ordinal: 3 },
      ],
    });
    expect(techniqueChips(mapped)).toEqual([
      "T1528 · Steal Application Access Token",
      "T1087.004 · Cloud Account",
    ]);
    expect(linesWords(mapped.sources)).toBe("lines 41–52, line 104, line 7, F3");
    expect(linesWords([])).toBe("");
    expect(behaviorMeta(mapped)).toBe(
      "T1528 · Steal Application Access Token · T1087.004 · Cloud Account · lines 41–52, line 104, line 7, F3",
    );
    expect(behaviorMeta(behavior(2, 2))).toBe("");
  });

  it("puts a write's answer into the campaign shown", () => {
    const shown = detail([oauth, kit]);
    expect(withDetails(shown, campaign(5, { name: "Renamed", status: "completed" }))).toMatchObject({
      name: "Renamed",
      status: "completed",
      linked: shown.linked,
      latest_draft_job: null,
    });
    expect(withJob(shown, job("queued", null, 437)).latest_draft_job).toEqual({
      id: 437,
      kind: "brief_draft",
      state: "queued",
      error: null,
    });
    expect(withoutReport(shown, 226).linked.map((one) => one.report.id)).toEqual([224]);
    expect(withoutBehavior(shown, 3).linked[0]!.behaviors.map((one) => one.id)).toEqual([1, 2, 4]);
    expect(withoutBehavior(shown, 3).linked[1]).toBe(kit);
    // Reports just linked: without behaviors, newest report first, none twice.
    const more = withReports(shown, [row(229), row(215), row(224)], "2026-11-14T10:00:00Z");
    expect(more.linked.map((one) => one.report.id)).toEqual([229, 226, 224, 215]);
    expect(more.linked[0]).toEqual({
      report: row(229),
      linked_at: "2026-11-14T10:00:00Z",
      behaviors: [],
    });
    // Behaviors just linked: current ones first, in report order, none twice.
    const added = withBehaviors(
      shown,
      226,
      [behavior(9, 2), behavior(8, 6), behavior(1, 1)],
      "2026-11-14T10:00:00Z",
    );
    expect(added.linked[0]!.behaviors.map((one) => [one.id, one.superseded])).toEqual([
      [1, false],
      [9, false],
      [2, false],
      [8, false],
      [3, true],
      [4, true],
    ]);
    expect(added.linked[1]).toBe(kit);
    // The campaign given is left as it was.
    expect(shown.linked[0]!.behaviors).toHaveLength(4);
  });
});

describe("the briefs", () => {
  const brief = (version: number, more: Partial<BriefListed> = {}): BriefListed => ({
    id: 190 + version,
    version,
    created_at: "2026-11-09T12:00:00Z",
    prompt_version: "v2",
    model_alias: "brief",
    model_id: "sample-model-2026-10",
    job_id: 431,
    sources: 3,
    behaviors: 9,
    ...more,
  });

  it("writes a version's two lines", () => {
    expect(briefWhen(brief(3))).toBe("2026-11-09 · from 3 reports, 9 behaviors");
    expect(briefWhen(brief(1, { sources: 1, behaviors: 1 }))).toBe(
      "2026-11-09 · from 1 report, 1 behavior",
    );
    expect(briefMade(brief(3))).toBe("prompt v2 · alias brief · sample-model-2026-10");
  });

  it("numbers the next version after the newest one", () => {
    expect(nextVersion([brief(3), brief(2), brief(1)], 3)).toBe(4);
    expect(nextVersion([brief(7)], 1)).toBe(8);
    expect(nextVersion([], 0)).toBe(1);
    // Until the versions are read, by the campaign's own count.
    expect(nextVersion(undefined, 3)).toBe(4);
  });

  it("reads a job's error as its code and the service's sentence", () => {
    expect(errorParts("model_refused: The model declined to answer.")).toEqual({
      code: "model_refused",
      reason: "The model declined to answer.",
    });
    expect(errorParts("Something else")).toEqual({ code: null, reason: "Something else" });
    expect(errorParts("network: A request failed. <b>x</b>\nmore")).toEqual({
      code: "network",
      reason: "A request failed. <b>x</b>\nmore",
    });
    expect(errorParts(null)).toEqual({ code: null, reason: null });
    expect(errorParts("")).toEqual({ code: null, reason: null });
  });

  it("draws no row without a drafting job, or for one that succeeded", () => {
    expect(draftRow(null, null)).toBeNull();
    expect(draftRow(job("succeeded"), null)).toBeNull();
  });

  it("draws a draft under way, with what it drafts from when the page started it", () => {
    expect(draftRow(job("queued", null, 437), null)).toEqual({
      kind: "drafting",
      chip: { tone: "blue", label: "drafting" },
      when: "Queued",
      made: "job #437 queued",
    });
    expect(draftRow(job("running", null, 437), null)).toMatchObject({
      when: "Running",
      made: "job #437 running",
    });
    expect(
      draftRow(job("queued", "rate_limited: A provider asked for requests to slow down.", 437), null),
    ).toMatchObject({ when: "Waiting to be tried again", made: "job #437 queued" });
    const mine = { jobId: 437, scope: "from 3 reports, 9 behaviors", retried: false };
    expect(draftRow(job("queued", null, 437), mine)).toMatchObject({
      when: "Queued · from 3 reports, 9 behaviors",
      made: "job #437 queued",
    });
    expect(draftRow(job("running", null, 437), mine)).toMatchObject({
      when: "Running · from 3 reports, 9 behaviors",
    });
    // Another job is not the page's.
    expect(draftRow(job("queued", null, 440), mine)).toMatchObject({ when: "Queued" });
    expect(
      draftRow(job("queued", null, 438), { jobId: 438, scope: null, retried: true }),
    ).toMatchObject({ when: "Queued", made: "job #438 queued again" });
  });

  it("draws a failed draft with the artboard's advice for its three codes", () => {
    for (const [code, advice] of Object.entries(ADVICE)) {
      expect(draftRow(job("failed", `${code}: The service's sentence.`), null)).toEqual({
        kind: "ended",
        chip: { tone: "redDraft", label: "draft failed" },
        jobId: 436,
        when: "Job #436 failed",
        code,
        reason: "The service's sentence.",
        advice,
      });
    }
    expect(Object.keys(ADVICE)).toEqual(["model_refused", "brief_indicator", "brief_links_changed"]);
    expect(draftRow(job("failed", "timeout: The job ran past its time limit."), null)).toMatchObject({
      code: "timeout",
      reason: "The job ran past its time limit.",
      advice: null,
    });
    expect(draftRow(job("failed"), null)).toMatchObject({ code: null, reason: null, advice: null });
    expect(draftRow(job("cancelled"), null)).toEqual({
      kind: "ended",
      chip: { tone: "faint", label: "draft cancelled" },
      jobId: 436,
      when: "Job #436 was cancelled",
      code: null,
      reason: null,
      advice: null,
    });
    // Every state a job can have is drawn or left out on purpose.
    for (const state of members("JobState") as LatestJob["state"][]) {
      expect(draftRow(job(state), null) === null).toBe(state === "succeeded");
    }
  });

  it("writes the fourth number", () => {
    expect(briefStat(3, null)).toBe("3");
    expect(briefStat(3, draftRow(job("queued"), null))).toBe("3 + 1 drafting");
    expect(briefStat(3, draftRow(job("failed"), null))).toBe("3 + 1 draft failed");
    expect(briefStat(0, draftRow(job("cancelled"), null))).toBe("0 + 1 draft cancelled");
  });
});

describe("the draft dialog", () => {
  const oauth = entry(row(226), linkedBehavior(1, 1), linkedBehavior(2, 3), linkedBehavior(3, 3, true));
  const kit = entry(row(224), linkedBehavior(5, 2), linkedBehavior(6, 3), linkedBehavior(7, 4));
  const old = entry(row(215), linkedBehavior(8, 1, true));

  it("counts a source's current behaviors, and the superseded ones as left out", () => {
    expect(sourceCount(oauth)).toBe("2 linked behaviors · 1 superseded, left out");
    expect(sourceCount(kit)).toBe("3 linked behaviors");
    expect(sourceCount(old)).toBe("0 linked behaviors · 1 superseded, left out");
    expect(sourceCount(entry(row(1), linkedBehavior(1, 1)))).toBe("1 linked behavior");
  });

  it("allows a draft from the included reports, lowest ID first", () => {
    expect(draftChoice([oauth, kit, old], new Set())).toEqual({
      can: true,
      label: "Draft from 3 reports",
      reportIds: [215, 224, 226],
      behaviors: 5,
    });
    expect(draftChoice([oauth, kit], new Set([226]))).toEqual({
      can: true,
      label: "Draft from 1 report",
      reportIds: [224],
      behaviors: 3,
    });
  });

  it("refuses with no report, with no current behavior, and with more than 200", () => {
    expect(draftChoice([oauth, kit], new Set([226, 224]))).toMatchObject({
      can: false,
      label: "Include at least one report",
      reportIds: [],
    });
    expect(draftChoice([], new Set())).toMatchObject({
      can: false,
      label: "Include at least one report",
    });
    expect(draftChoice([oauth, old], new Set([226]))).toMatchObject({
      can: false,
      label: "No current linked behavior in these reports",
    });
    const many = entry(
      row(300),
      ...Array.from({ length: 201 }, (_, index) => linkedBehavior(1000 + index, index + 1)),
    );
    expect(draftChoice([many, kit], new Set())).toMatchObject({
      can: false,
      label: "More than 200 behaviors: leave a report out",
    });
    expect(draftChoice([many, kit], new Set([300]))).toMatchObject({ can: true });
    const two = entry(row(301), ...many.behaviors.slice(0, 200));
    expect(draftChoice([two], new Set())).toMatchObject({ can: true, behaviors: 200 });
    const reports = Array.from({ length: 201 }, (_, index) =>
      entry(row(400 + index), linkedBehavior(2000 + index, 1)),
    );
    expect(draftChoice(reports, new Set())).toMatchObject({
      can: false,
      label: "More than 200 reports: leave a report out",
    });
  });
});

describe("the pickers", () => {
  it("labels the list of reports and says why it is empty", () => {
    expect(pickLabel("")).toBe("Not yet linked, newest first");
    expect(pickLabel("mail")).toBe('Reports matching "mail"');
    expect(pickEmpty("mail", 0)).toBe("No unlinked report matches that search.");
    expect(pickEmpty("", 3)).toBe("Every report is already linked to this campaign.");
    expect(pickEmpty("", 0)).toBe("There are no reports yet.");
    expect(pickEmpty("", 50)).toContain("The newest 50 reports are already linked");
  });

  it("offers the reports the campaign does not have", () => {
    const linked = [entry(row(226)), entry(row(224))];
    expect(unlinked([row(229), row(226), row(221)], linked).map((one) => one.id)).toEqual([229, 221]);
    expect(pickCount(row(1))).toBeNull();
    expect(pickCount(row(1, { state: "enriching" }))).toBe("no behaviors yet");
    expect([0, 1, 2].map(linkReportsLabel)).toEqual([
      "Select a report",
      "Link 1 report",
      "Link 2 reports",
    ]);
    expect([0, 1, 2].map(linkBehaviorsLabel)).toEqual([
      "Select a behavior",
      "Link 1 behavior",
      "Link 2 behaviors",
    ]);
  });

  it("offers the published behaviors that are not linked, in report order", () => {
    const published = [behavior(13, 3), behavior(11, 1), behavior(12, 2), behavior(14, 4)];
    const linked = entry(row(226), linkedBehavior(12, 2), linkedBehavior(3, 3, true));
    expect(available(published, linked).map((one) => one.id)).toEqual([11, 13, 14]);
    expect(available(published, undefined).map((one) => one.id)).toEqual([11, 12, 13, 14]);
    expect(ALL_LINKED).toBe("Every behavior in the current extraction is already linked.");
  });

  it("says what unlinking a report removes", () => {
    expect(unlinkBody(4)).toBe("and its 4 behavior links will be removed from this campaign.");
    expect(unlinkBody(1)).toBe("and its 1 behavior link will be removed from this campaign.");
    expect(unlinkBody(0)).toBe("will be removed from this campaign. It has no behavior links.");
  });
});
