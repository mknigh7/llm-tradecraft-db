// The words of a report's page. The closed sets it renders (a report's
// state, a job's kind and state, the reason a mapping is flagged, a
// behavior's classification) are read from the API document, so that a
// member added to the service without words here fails this file.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { reportChip } from "../components/chips";
import {
  behaviorNames,
  availableEmpty,
  availableLabel,
  behaviorLinks,
  behaviorsLinked,
  behaviorTitle,
  busyWords,
  checkNotice,
  citeLabel,
  citeParts,
  CLASSIFICATION,
  clusterMeta,
  compareVersions,
  countLabel,
  deleteLines,
  entityChips,
  extractionDoes,
  extractionIntro,
  isOpen,
  JOB_KIND,
  JOB_STATE,
  jobNotice,
  linkedSummary,
  linkLabel,
  manageLabel,
  mapNow,
  mappingIntro,
  mappingNote,
  mapsAgainst,
  mapState,
  mapWhy,
  metaLine,
  NO_EVIDENCE,
  offersCheck,
  pastLabel,
  periodOf,
  procedureMeta,
  qualityLine,
  qualitySentence,
  REASON_NOTE,
  REASON_WHY,
  recordExtraction,
  recordReport,
  releasesOf,
  remapRelease,
  reportTitle,
  reviewLink,
  tagText,
  techniqueReportMeta,
  techniqueReportsLine,
  techniquesHeading,
  techniqueStatus,
  toCheck,
  unlinkWarning,
  unresolvedCount,
  unresolvedWords,
  whyFlagged,
  type Behavior,
  type Citation,
  type Evidence,
  type JobKind,
  type JobState,
  type Mapping,
  type Report,
  type ReportState,
  type ReviewReason,
} from "./words";

const document = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "..", "openapi.json"), "utf8"),
) as { components: { schemas: Record<string, { enum?: string[] }> } };
const members = (name: string) => document.components.schemas[name]!.enum!;

const MODEL: Mapping["run"] = { id: 1, kind: "model", created_at: "2026-10-23T10:00:00Z" };
const REMAP: Mapping["run"] = { id: 2, kind: "upgrade_remap", created_at: "2026-11-11T10:00:00Z" };

function mapping(attack_id: string, more: Partial<Mapping> = {}): Mapping {
  return {
    id: 1,
    attack_id,
    name: "A technique",
    attack_version: "18.1",
    run: MODEL,
    classification: "supported",
    confidence: "high",
    rationale: null,
    needs_review: false,
    review_reason: null,
    remapped_from: null,
    ...more,
  };
}

function behavior(mappings: Mapping[], more: Partial<Behavior> = {}): Behavior {
  return {
    id: 1,
    ordinal: 7,
    statement: "A statement.",
    classification: "report_supported",
    confidence: "high",
    uncertainties: [],
    verified: false,
    verified_at: null,
    sources: [],
    mappings,
    procedures: [],
    actors: [],
    tools: [],
    targets: [],
    ...more,
  };
}

function evidence(behaviors: Behavior[], more: Partial<Evidence> = {}): Evidence {
  return {
    report_id: 1,
    extraction: {
      id: 2,
      active: true,
      created_at: "2026-10-23T09:00:00Z",
      model_alias: "extraction",
      model_id: "m",
      prompt_version: "p",
    },
    attribution: null,
    targeting: null,
    targets: [],
    notice: "",
    limitations: [],
    behaviors,
    technical_details: [],
    mentions: [],
    ...more,
  };
}

const of = (...mappings: Mapping[]) => evidence([behavior(mappings)]);
const flagged = (reason: ReviewReason | null, more: Partial<Mapping> = {}) =>
  mapping("T1078", {
    attack_version: "20.1",
    run: REMAP,
    needs_review: true,
    review_reason: reason,
    remapped_from: { attack_id: "T1078", attack_version: "18.1" },
    ...more,
  });

describe("the closed sets of the API", () => {
  test("every state of a report has its chip and its words for no evidence", () => {
    for (const state of members("ReportState") as ReportState[]) {
      expect(reportChip(state).label, state).not.toBe("");
      expect(NO_EVIDENCE[state], state).toMatch(/\.$/);
    }
    expect(Object.keys(NO_EVIDENCE).sort()).toEqual([...members("ReportState")].sort());
  });

  test("every kind of job in every state makes a sentence", () => {
    expect(Object.keys(JOB_KIND).sort()).toEqual([...members("JobKind")].sort());
    expect(Object.keys(JOB_STATE).sort()).toEqual([...members("JobState")].sort());
    for (const kind of members("JobKind") as JobKind[]) {
      for (const state of members("JobState") as JobState[]) {
        const notice = jobNotice({ state: "ready", latest_job: { id: 9, kind, state, error: null } });
        if (state === "succeeded") expect(notice).toBeNull();
        else expect(notice!.text, `${kind} ${state}`).toContain(`${JOB_KIND[kind]} ${JOB_STATE[state]} as job #9.`);
      }
    }
  });

  test("every reason a mapping is flagged has its note and its explanation", () => {
    expect(Object.keys(REASON_NOTE).sort()).toEqual([...members("ReviewReason")].sort());
    expect(Object.keys(REASON_WHY).sort()).toEqual([...members("ReviewReason")].sort());
    for (const reason of members("ReviewReason") as ReviewReason[]) {
      expect(mappingNote(flagged(reason), "20.1").text, reason).toMatch(/ · check$/);
      expect(whyFlagged(flagged(reason), "20.1"), reason).toMatch(/re-run technique mapping on the report\.$/);
    }
  });

  test("every classification of a behavior has its word", () => {
    expect(Object.keys(CLASSIFICATION).sort()).toEqual([...members("BehaviorClassification")].sort());
  });
});

describe("the header", () => {
  test("the title, or the report's number", () => {
    expect(reportTitle({ id: 184, title: "Supply chain implant" })).toBe("Supply chain implant");
    expect(reportTitle({ id: 184, title: null })).toBe("Report 184");
    expect(reportTitle({ id: 184, title: "  " })).toBe("Report 184");
  });

  test("the line under it leaves out what is missing", () => {
    expect(
      metaLine({ publisher: "Sample Publisher Five", published_on: "2026-10-22", actors: ["Lazarus Group"] }),
    ).toBe("Sample Publisher Five · published 2026-10-22 · Lazarus Group");
    expect(metaLine({ publisher: null, published_on: "2026-10-22", actors: ["A", "B"] })).toBe(
      "published 2026-10-22 · A, B",
    );
    expect(metaLine({ publisher: "P", published_on: null, actors: [] })).toBe("P");
    expect(metaLine({ publisher: null, published_on: null, actors: [] })).toBe("");
  });
});

describe("the notice of a job", () => {
  const ready = (latest_job: Report["latest_job"]) => jobNotice({ state: "ready", latest_job });

  test("nothing for no job and for one that succeeded", () => {
    expect(ready(null)).toBeNull();
    expect(ready({ id: 1, kind: "indexing", state: "succeeded", error: null })).toBeNull();
  });

  test("the artboard's two sentences", () => {
    expect(ready({ id: 433, kind: "technique_mapping", state: "queued", error: null })).toEqual({
      look: "mapping",
      text: "Technique mapping is queued as job #433. The mappings shown here stay in place until it succeeds.",
      error: null,
      jobId: 433,
    });
    expect(ready({ id: 435, kind: "extraction", state: "queued", error: null })).toEqual({
      look: "work",
      text: "Extraction is queued as job #435. The behaviors shown here stay in place until the whole run has finished.",
      error: null,
      jobId: 435,
    });
  });

  test("running, another kind, and a report that is not ready", () => {
    expect(ready({ id: 5, kind: "extraction", state: "running", error: null })!.text).toBe(
      "Extraction is running as job #5. The behaviors shown here stay in place until the whole run has finished.",
    );
    expect(ready({ id: 5, kind: "attack_remap", state: "running", error: null })!.text).toBe(
      "ATT&CK remap is running as job #5. What is shown here stays in place until it has finished.",
    );
    expect(
      jobNotice({ state: "ingesting", latest_job: { id: 5, kind: "ingest", state: "queued", error: null } }),
    ).toEqual({ look: "work", text: "Ingestion is queued as job #5.", error: null, jobId: 5 });
  });

  test("a queued job with an error waits to be tried again", () => {
    expect(ready({ id: 5, kind: "extraction", state: "queued", error: "The model timed out." })).toEqual({
      look: "work",
      text: "Extraction is waiting to be tried again as job #5. The behaviors shown here stay in place until the whole run has finished.",
      error: "The model timed out.",
      jobId: 5,
    });
  });

  test("failed and cancelled, with the job's error", () => {
    expect(ready({ id: 5, kind: "technique_mapping", state: "failed", error: "No answer." })).toEqual({
      look: "failed",
      text: "Technique mapping failed as job #5. What is shown here is unchanged.",
      error: "No answer.",
      jobId: 5,
    });
    expect(
      jobNotice({ state: "failed", latest_job: { id: 5, kind: "extraction", state: "failed", error: null } }),
    ).toEqual({ look: "failed", text: "Extraction failed as job #5.", error: null, jobId: 5 });
    expect(ready({ id: 5, kind: "extraction", state: "cancelled", error: "" })).toEqual({
      look: "ended",
      text: "Extraction was cancelled as job #5. What is shown here is unchanged.",
      error: null,
      jobId: 5,
    });
  });

  test("the review page a waiting report sends an operator to", () => {
    expect(reviewLink({ id: 7, state: "awaiting_review" })).toEqual({
      label: "Confirm the text",
      to: "/review/7/text",
    });
    expect(reviewLink({ id: 7, state: "awaiting_figure_selection" })).toEqual({
      label: "Select the figures",
      to: "/review/7/figures",
    });
    expect(reviewLink({ id: 7, state: "enriching" })).toBeNull();
  });
});

describe("citations", () => {
  const lines = (start: number, end: number | null): Citation => ({
    start_line: start,
    end_line: end,
    figure_id: null,
    figure_ordinal: null,
  });
  const figure: Citation = { start_line: null, end_line: null, figure_id: 33, figure_ordinal: 3 };

  test("lines open the Full text tab at the range, a figure its number", () => {
    expect(citeParts(7, [lines(96, 117), figure])).toEqual([
      { label: "L96–117", to: "/reports/7/text?lines=96-117" },
      { label: "F3", to: "/reports/7/figures?figure=3" },
    ]);
    expect(citeLabel([lines(96, 117), figure])).toBe("L96–117, F3");
  });

  test("one line, and an end that is missing or before the start", () => {
    expect(citeParts(7, [lines(104, 104)])).toEqual([{ label: "L104", to: "/reports/7/text?lines=104" }]);
    expect(citeParts(7, [lines(104, null)])[0]!.label).toBe("L104");
    expect(citeParts(7, [lines(104, 90)])[0]!.label).toBe("L104");
  });

  test("a citation with lines and a figure gives both, and none gives nothing", () => {
    expect(citeLabel([{ start_line: 5, end_line: 6, figure_id: 1, figure_ordinal: 2 }])).toBe("L5–6, F2");
    expect(citeParts(7, [])).toEqual([]);
    expect(citeLabel([{ start_line: null, end_line: null, figure_id: null, figure_ordinal: null }])).toBe("");
  });

  test("a panel's title", () => {
    expect(behaviorTitle({ ordinal: 7, classification: "report_supported" })).toBe(
      "Behavior B7 · report-supported",
    );
    expect(behaviorTitle({ ordinal: 8, classification: "inferred" })).toBe("Behavior B8 · inferred");
  });
});

describe("a mapping's note", () => {
  test("nothing for a mapping as the model made it or as the remap carried it", () => {
    expect(mappingNote(mapping("T1078"), "20.1")).toEqual({ text: "", check: false });
    expect(
      mappingNote(
        mapping("T1078", { run: REMAP, attack_version: "20.1", remapped_from: { attack_id: "T1078", attack_version: "18.1" } }),
        "20.1",
      ),
    ).toEqual({ text: "", check: false });
  });

  test("a mapping the remap moved says what it replaces", () => {
    expect(
      mappingNote(
        mapping("T1553", { run: REMAP, attack_version: "20.1", remapped_from: { attack_id: "T1553.002", attack_version: "18.1" } }),
        "20.1",
      ),
    ).toEqual({ text: "replaces T1553.002 from 18.1", check: false });
  });

  test("the four reasons, as the artboard writes them", () => {
    expect(mappingNote(flagged("revoked"), "20.1").text).toBe("revoked in 20.1 · check");
    expect(mappingNote(flagged("deprecated"), "20.1").text).toBe("deprecated in 20.1 · check");
    expect(
      mappingNote(flagged("merged", { attack_id: "T1059", remapped_from: { attack_id: "T1059.006", attack_version: "18.1" } }), "20.1").text,
    ).toBe("merged from T1059.006 and another mapping · check");
    expect(mappingNote(flagged("merged", { remapped_from: null }), "20.1").text).toBe(
      "merged from several mappings · check",
    );
    expect(
      mappingNote(mapping("T1055.003", { needs_review: true, review_reason: "left_behind" }), "20.1").text,
    ).toBe("not in 20.1 · still on 18.1 · check");
    expect(
      mappingNote(mapping("T1055.003", { needs_review: true, review_reason: "left_behind" }), null).text,
    ).toBe("not in the current release · still on 18.1 · check");
  });

  test("a flag with no reason recorded", () => {
    expect(mappingNote(flagged(null), "20.1")).toEqual({ text: "flagged by the remap · check", check: true });
    expect(mappingNote(mapping("T1078", { needs_review: true }), "20.1").text).toBe("flagged · check");
    expect(whyFlagged(flagged(null), "20.1")).toBe(
      "The remap to ATT&CK 20.1 flagged this mapping before the service recorded why. Read the technique and the cited lines: if it fits, mark it as checked. Otherwise re-run technique mapping on the report.",
    );
    expect(whyFlagged(mapping("T1078"), "20.1")).toBe("");
  });

  test("why a mapping is flagged names the technique and the releases", () => {
    expect(whyFlagged(flagged("revoked"), "20.1")).toBe(
      "T1078 is revoked in ATT&CK 20.1 and the release names nothing usable in its place, so the remap carried the mapping over as it was. If the technique still fits the cited lines, mark it as checked. Otherwise re-run technique mapping on the report.",
    );
    expect(whyFlagged(mapping("T1055.003", { needs_review: true, review_reason: "left_behind" }), "20.1")).toBe(
      "T1055.003 is not in ATT&CK 20.1, so the remap left this mapping on 18.1. Marking it as checked keeps it on 18.1. To map this behavior against 20.1, re-run technique mapping on the report.",
    );
    expect(
      whyFlagged(flagged("merged", { attack_id: "T1059", remapped_from: { attack_id: "T1059.006", attack_version: "18.1" } }), "20.1"),
    ).toContain("It keeps the confidence and rationale of the stronger one (T1059.006).");
  });
});

describe("the mappings of a report against the current release", () => {
  test("versions compare by their numbers", () => {
    expect(compareVersions("18.1", "20.1")).toBeLessThan(0);
    expect(compareVersions("9.0", "18.1")).toBeLessThan(0);
    expect(compareVersions("18.10", "18.9")).toBeGreaterThan(0);
    expect(compareVersions("18", "18.0")).toBe(0);
    expect(releasesOf(of(mapping("A", { attack_version: "20.1" }), mapping("B", { attack_version: "9.0" }), mapping("C")))).toEqual(
      ["9.0", "18.1", "20.1"],
    );
  });

  test("made against an older release", () => {
    const made = of(mapping("T1078"), mapping("T1195.002"));
    expect(mapState(made, "20.1")).toEqual({
      text: "ATT&CK 20.1 is the current release. These mappings were made against 18.1.",
      warn: true,
    });
    expect(techniquesHeading(made)).toBe("Techniques · ATT&CK 18.1");
    expect(recordExtraction(made, "20.1")).toBe("extraction 2 (active) · mapped against ATT&CK 18.1 on 2026-10-23");
    expect(offersCheck(made)).toBe(false);
    expect(checkNotice(made, "20.1")).toBeNull();
  });

  test("made against the current release", () => {
    const made = of(mapping("T1078", { attack_version: "20.1" }));
    expect(mapState(made, "20.1")).toEqual({ text: "Made against the current release.", warn: false });
    expect(mapState(made, null)).toEqual({ text: "Made against ATT&CK 20.1.", warn: false });
  });

  test("some on the current release and some not, without a remap", () => {
    expect(mapState(of(mapping("A"), mapping("B", { attack_version: "20.1" })), "20.1").text).toBe(
      "ATT&CK 20.1 is the current release. Some of these mappings were made against 18.1.",
    );
    expect(techniquesHeading(of(mapping("A"), mapping("B", { attack_version: "20.1" })))).toBe(
      "Techniques · ATT&CK 18.1 and 20.1",
    );
  });

  test("remapped, with mappings to check and with none", () => {
    const some = of(flagged("revoked"), flagged("deprecated", { id: 2 }));
    expect(toCheck(some)).toBe(2);
    expect(mapState(some, "20.1")).toEqual({
      text: "Carried over from 18.1 by a remap, without a model. 2 mappings need a check.",
      warn: true,
    });
    expect(checkNotice(some, "20.1")).toEqual({
      text: "2 mappings need a check. The remap to ATT&CK 20.1 could not carry them over cleanly. Open each one to see why, then mark it as checked, or re-run technique mapping to replace all mappings.",
      show: "Show them",
    });
    expect(recordExtraction(some, "20.1")).toBe(
      "extraction 2 (active) · remapped to ATT&CK 20.1 on 2026-11-11, from 18.1",
    );
    const one = of(flagged("revoked"));
    expect(checkNotice(one, "20.1")).toEqual({
      text: "1 mapping needs a check. The remap to ATT&CK 20.1 could not carry it over cleanly. Open each one to see why, then mark it as checked, or re-run technique mapping to replace all mappings.",
      show: "Show it",
    });
    const none = of(mapping("T1078", { run: REMAP, attack_version: "20.1", remapped_from: { attack_id: "T1078", attack_version: "18.1" } }));
    expect(mapState(none, "20.1").text).toBe(
      "Carried over from 18.1 by a remap, without a model. No mapping is waiting for a check.",
    );
    expect(offersCheck(none)).toBe(true);
    expect(checkNotice(none, "20.1")).toBeNull();
  });

  test("a mapping left behind is the only sign of the remap", () => {
    const left = of(mapping("T1055.003", { needs_review: true, review_reason: "left_behind" }));
    expect(remapRelease(left, "20.1")).toBe("20.1");
    expect(mapState(left, "20.1").text).toBe(
      "Carried over from 18.1 by a remap, without a model. 1 mapping needs a check.",
    );
    expect(checkNotice(left, null)!.text).toBe(
      "1 mapping needs a check. Open each one to see why, then mark it as checked, or re-run technique mapping to replace all mappings.",
    );
  });

  test("no mapping at all", () => {
    expect(mapState(of(), "20.1")).toEqual({ text: "No technique is mapped.", warn: false });
    expect(techniquesHeading(of())).toBe("Techniques");
    expect(techniquesHeading(undefined)).toBe("Techniques");
    expect(recordExtraction(of(), "20.1")).toBe("extraction 2 (active) · no technique mapped");
  });
});

describe("the details panel", () => {
  const SUMMARY = { behaviors: 31, technical_details: 40, commands: 14, figures: 4 };

  test("the sentence under the score", () => {
    const some = evidence([
      behavior([]),
      behavior([], { id: 2 }),
      behavior([], { id: 3, classification: "inferred" }),
    ]);
    expect(qualitySentence(some, SUMMARY)).toBe(
      "2 report-supported and 1 inferred behaviors, 14 commands and scripts, 4 relevant figures.",
    );
    expect(qualitySentence(evidence([behavior([])]), { ...SUMMARY, commands: 1, figures: 1 })).toBe(
      "1 report-supported and 0 inferred behavior, 1 command or script, 1 relevant figure.",
    );
    expect(qualitySentence(evidence([]), null)).toBe("0 report-supported and 0 inferred behaviors.");
  });

  test("the line on the override", () => {
    expect(qualityLine({ quality_score: 0.91, quality_override: null })).toBe("Computed score. No override.");
    expect(qualityLine({ quality_score: 0.91, quality_override: 0.6 })).toBe(
      "Overridden to 0.60. The computed score is 0.91.",
    );
    expect(qualityLine({ quality_score: null, quality_override: 0.6 })).toBe(
      "Overridden to 0.60. No score was computed.",
    );
    expect(qualityLine({ quality_score: null, quality_override: null })).toBe("Not scored yet.");
  });

  test("the entities: each once under its own kind, resolved ones only, and actors linked directly", () => {
    type Kind = Evidence["mentions"][number]["entity_kind"];
    const mention = (
      id: number,
      entity_kind: Kind,
      // Of the name's kind unless its own is given.
      entity: { id: number; name: string; kind?: Kind } | null,
      status: Evidence["mentions"][number]["status"] = "resolved",
    ): Evidence["mentions"][number] => ({
      id,
      surface_text: "x",
      entity_kind,
      status,
      entity: entity === null ? null : { kind: entity_kind, ...entity },
      start_line: 1,
      end_line: 1,
      figure_id: null,
      figure_ordinal: null,
    });
    const some = evidence([], {
      mentions: [
        mention(1, "actor", { id: 44, name: "Lazarus Group" }),
        mention(2, "tool", { id: 36, name: "Mimikatz" }),
        mention(3, "tool", { id: 36, name: "Mimikatz" }),
        mention(4, "malware", null, "unresolved"),
        mention(5, "tool", null, "rejected"),
        // A name taken as malware that went to the tool: the same chip.
        mention(6, "malware", { id: 36, name: "Mimikatz", kind: "tool" }),
        // A name taken as a tool that went to malware: the chip says malware.
        mention(7, "tool", { id: 60, name: "Cobalt Strike", kind: "malware" }),
        mention(8, "malware", { id: 60, name: "Cobalt Strike" }),
        // Another entity with the same name is another chip.
        mention(9, "malware", { id: 61, name: "Mimikatz" }),
      ],
    });
    expect(entityChips(some, ["Lazarus Group", "Storm-1567"])).toEqual([
      "actor · Lazarus Group",
      "tool · Mimikatz",
      "malware · Cobalt Strike",
      "malware · Mimikatz",
      "actor · Storm-1567",
    ]);
    expect(entityChips(undefined, ["APT29"])).toEqual(["actor · APT29"]);
    expect(unresolvedCount(some)).toBe(1);
    expect(unresolvedWords(1)).toBe("1 mention unresolved");
    expect(unresolvedWords(3)).toBe("3 mentions unresolved");
  });

  test("campaigns, tags and the record", () => {
    expect(linkedSummary(1)).toBe("Linked to 1 campaign");
    expect(linkedSummary(2)).toBe("Linked to 2 campaigns");
    expect(tagText({ key: "sector", value: "software" })).toBe("sector:software");
    expect(tagText({ key: "reviewed", value: null })).toBe("reviewed");
    expect(recordReport({ id: 184, confirmed_at: "2026-10-23T09:12:00Z", line_count: 412 })).toBe(
      "report 184 · confirmed 2026-10-23 · 412 lines",
    );
    expect(recordReport({ id: 6, confirmed_at: null, line_count: null })).toBe("report 6 · not confirmed");
    expect(recordReport({ id: 6, confirmed_at: null, line_count: 1 })).toBe("report 6 · not confirmed · 1 line");
  });
});

describe("the technique panel and the procedures", () => {
  const technique = { deprecated: false, revoked: false, revoked_by: null, attack_version: "18.1" };

  test("a technique's status", () => {
    expect(techniqueStatus(technique, false)).toEqual({ text: "in use", warn: false });
    expect(techniqueStatus({ ...technique, deprecated: true }, false)).toEqual({
      text: "deprecated in this release",
      warn: true,
    });
    expect(techniqueStatus({ ...technique, revoked: true, deprecated: true }, false).text).toBe(
      "revoked in this release",
    );
    expect(
      techniqueStatus({ ...technique, revoked: true, revoked_by: { attack_id: "T1553", name: "x" } }, false).text,
    ).toBe("revoked in this release · replaced by T1553");
    expect(techniqueStatus(technique, true)).toEqual({
      text: "not in the current release · shown from 18.1",
      warn: true,
    });
  });

  test("the reports mapped to it", () => {
    const report = (id: number, behaviors: number, published_on: string | null) => ({
      id,
      title: null,
      publisher: null,
      published_on,
      ingested_at: "2026-11-04T10:00:00Z",
      cluster_id: null,
      quality: null,
      behaviors: Array.from({ length: behaviors }, (_, index) => ({
        id: index,
        ordinal: index,
        statement: "",
        classification: "inferred" as const,
        verified: false,
        sources: [],
        mappings: [],
      })),
    });
    expect(techniqueReportMeta(report(7, 2, "2026-10-22"), 7)).toBe("this report · 2 behaviors");
    expect(techniqueReportMeta(report(8, 1, "2026-11-04"), 7)).toBe("2026-11-04 · 1 behavior");
    expect(techniqueReportMeta(report(8, 3, null), 7)).toBe("3 behaviors");
    expect(techniqueReportsLine(0, false)).toBe("No report with published evidence is mapped to it.");
    expect(techniqueReportsLine(1, false)).toBe("Showing the 1 report mapped to it.");
    expect(techniqueReportsLine(3, false)).toBe("Showing all 3 reports mapped to it.");
    expect(techniqueReportsLine(10, true)).toBe("Showing the newest 10 reports; more are mapped to it.");
  });

  test("a procedure's line, and the count under the behaviors", () => {
    const procedure = { id: 1, name: "n", description: null, technique_attack_id: "T1055.003", platform: "Windows" };
    expect(procedureMeta(procedure, false)).toBe("T1055.003 · Windows");
    expect(procedureMeta({ ...procedure, platform: null }, true)).toBe("T1055.003 · linked");
    expect(countLabel(5, 31)).toBe("Showing 5 of 31 behaviors, in report order");
    expect(countLabel(1, 1)).toBe("Showing 1 of 1 behavior, in report order");
  });
});

describe("what changes a report", () => {
  test("the campaign buttons count the links", () => {
    expect(linkLabel(0)).toBe("Link to campaign");
    expect(linkLabel(2)).toBe("Campaigns · 2");
    expect(manageLabel(0)).toBe("Link to campaign");
    expect(manageLabel(1)).toBe("Change campaign links");
  });

  test("a linked campaign says how many behaviors of the report it holds, the superseded ones too", () => {
    expect(behaviorsLinked({ behaviors: 0, superseded_behaviors: 0 })).toBe("no behaviors linked yet");
    expect(behaviorsLinked({ behaviors: 1, superseded_behaviors: 0 })).toBe(
      "1 behavior from this report linked",
    );
    expect(behaviorsLinked({ behaviors: 2, superseded_behaviors: 0 })).toBe(
      "2 behaviors from this report linked",
    );
    expect(behaviorsLinked({ behaviors: 1, superseded_behaviors: 2 })).toBe(
      "3 behaviors from this report linked, 2 superseded",
    );
    expect(behaviorLinks({ behaviors: 1, superseded_behaviors: 2 })).toBe(3);
    expect(unlinkWarning(1)).toBe(
      "Unlinking also removes the 1 behavior link this report has in the campaign. Briefs already drafted keep their content.",
    );
    expect(unlinkWarning(2)).toContain("the 2 behavior links this report has");
  });

  test("a campaign's period, and which campaigns are offered at first", () => {
    expect(periodOf({ period_start: "2026-12-01", period_end: "2026-12-18" })).toBe(
      "2026-12-01 to 2026-12-18",
    );
    // Every status the service knows is open or over.
    expect(members("CampaignStatus").filter((status) => isOpen({ status: status as never }))).toEqual([
      "planned",
      "active",
    ]);
    expect(availableLabel(false)).toBe("Planned and active campaigns");
    expect(availableLabel(true)).toBe("Other campaigns");
    expect(availableEmpty(false)).toBe("No planned or active campaign is left to link.");
    expect(availableEmpty(true)).toBe("This report is linked to every campaign.");
    expect(pastLabel(false, 3)).toBe("Show completed and cancelled campaigns (3)");
    expect(pastLabel(true, 3)).toBe("Hide completed and cancelled campaigns");
  });

  test("a cluster in the picker says how many reports it has", () => {
    expect(clusterMeta(3, true)).toBe("3 reports, this one included");
    expect(clusterMeta(1, true)).toBe("1 report, this one included");
    expect(clusterMeta(2, false)).toBe("2 reports");
    expect(clusterMeta(0, false)).toBe("0 reports");
  });

  test("a job under way blocks a re-run, queued or running", () => {
    expect(busyWords({ id: 433, state: "queued" })).toBe(
      "Job #433 is already queued for this report. A report can have one queued or running job at a time.",
    );
    expect(busyWords({ id: 435, state: "running" })).toContain("Job #435 is already running");
  });

  test("the mapping dialog says what the mappings are now and why to run again", () => {
    expect(mappingIntro(31)).toBe(
      "The mapping model maps the 31 behaviors of the active extraction again, against the current ATT&CK release.",
    );
    expect(mappingIntro(1)).toContain("the 1 behavior of");
    expect(mappingIntro(null)).toContain("maps the behaviors of");
    expect(mapsAgainst("20.1")).toBe("ATT&CK 20.1 · current release");
    expect(mapsAgainst(null)).toBe("the current ATT&CK release");

    // Made against an older release.
    const stale = of(mapping("T1078"));
    expect(mapNow(stale, "20.1")).toBe("ATT&CK 18.1 · model run, 2026-10-23");
    expect(mapWhy(stale, "20.1")).toBe(
      "These mappings were made against 18.1. A new run maps the behaviors directly against 20.1.",
    );
    // Carried over by a remap, with mappings to check.
    const carried = of(flagged("revoked"), flagged("deprecated", { id: 2 }));
    expect(mapNow(carried, "20.1")).toBe("ATT&CK 20.1 · remap from 18.1, 2026-11-11 · 2 to check");
    expect(mapWhy(carried, "20.1")).toBe(
      "The remap carried the 18.1 mappings over without a model. A new run replaces them all, including any marked for a check.",
    );
    // Made against the current release.
    const fresh = of(mapping("T1078", { attack_version: "20.1" }));
    expect(mapNow(fresh, "20.1")).toBe("ATT&CK 20.1 · model run, 2026-10-23");
    expect(mapWhy(fresh, "20.1")).toBe(
      "The mappings are already on the current release. A new run is only useful after the mapping model or its prompt has changed.",
    );
    // Nothing mapped, and no release known.
    expect(mapNow(of(), "20.1")).toBe("none");
    expect(mapWhy(of(), "20.1")).toContain("No technique is mapped.");
    expect(mapWhy(stale, null)).toBe(
      "A new run maps the behaviors against the current ATT&CK release.",
    );
  });

  test("the extraction dialog counts the figures and the behaviors it replaces", () => {
    const summary = { behaviors: 31, technical_details: 40, commands: 14, figures: 4 };
    expect(extractionIntro(summary)).toBe(
      "The extraction model reads the confirmed text and the 4 described figures again and writes a new set of behaviors. Use it after the extraction model or its prompt has changed.",
    );
    expect(extractionIntro({ ...summary, figures: 1 })).toContain("and the 1 described figure again");
    expect(extractionIntro({ ...summary, figures: 0 })).toContain("reads the confirmed text again");
    expect(extractionDoes(summary)).toHaveLength(5);
    expect(extractionDoes(summary)[1]).toBe(
      "The new behaviors then replace the current 31. The old ones are kept for the record.",
    );
    expect(extractionDoes(null)[1]).toContain("replace the current ones.");
  });

  test("the delete dialog says what goes, by what the report has", () => {
    const summary = { behaviors: 31, technical_details: 40, commands: 14, figures: 4 };
    const link = { id: 1, name: "A campaign", status: "active" as const, behaviors: 0, superseded_behaviors: 0 };
    const none = deleteLines({ summary, campaigns: [] });
    expect(none).toHaveLength(4);
    expect(none[0]).toBe(
      "The original file, the text, the figures, every extraction, 31 behaviors, their mappings and the search entries are deleted.",
    );
    expect(none[1]).toBe("Its links to campaigns, if it had any, are removed.");
    expect(deleteLines({ summary, campaigns: [link] })[1]).toBe(
      "Its links to 1 campaign and the behavior links in them are removed.",
    );
    expect(deleteLines({ summary, campaigns: [link, { ...link, id: 2 }] })[1]).toBe(
      "Its links to 2 campaigns and the behavior links in them are removed.",
    );
    // The service lists 50 at most: more may exist.
    const many = Array.from({ length: 50 }, (_, index) => ({ ...link, id: index + 1 }));
    expect(deleteLines({ summary, campaigns: many })[1]).toBe(
      "Its links to its campaigns and the behavior links in them are removed.",
    );
    expect(deleteLines({ summary: null, campaigns: [] })[0]).toBe(
      "The original file, the text, the figures and everything extracted from them are deleted.",
    );
  });
});

describe("the names a behavior belongs to", () => {
  const name = (
    mention_id: number,
    kind: "actor" | "tool" | "malware",
    written: string,
    entity: string | null = null,
  ) => ({
    mention_id,
    kind,
    name: written,
    entity: entity === null ? null : { id: mention_id + 100, kind, name: entity },
  });

  test("nothing is said of a behavior with no name", () => {
    expect(behaviorNames(behavior([]))).toBe("");
  });

  test("each by its entity's name, or as written while it has none, once", () => {
    expect(
      behaviorNames(
        behavior([], {
          actors: [name(1, "actor", "Cozy Bear", "APT29"), name(2, "actor", "APT29", "APT29")],
          tools: [name(3, "tool", "mimikatz", "Mimikatz"), name(4, "malware", "BuildDrop")],
        }),
      ),
    ).toBe("Actors: APT29 · Tools: Mimikatz, BuildDrop");
    expect(behaviorNames(behavior([], { tools: [name(3, "tool", "PsExec")] }))).toBe(
      "Tools: PsExec",
    );
  });
});
