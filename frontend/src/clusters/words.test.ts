// The words and rules of Clusters: the list's lines, a member's and a
// found report's line, the evidence side by side with the address each
// row opens, what a form refuses, the body of each write, and what a
// write's answer changes on the page.
import { describe, expect, test } from "vitest";
import {
  checkName,
  clusterAddress,
  evidenceNote,
  evidenceRows,
  foundWords,
  LIST_LIMIT,
  listNote,
  memberMeta,
  noMembers,
  notesPatch,
  nothingFound,
  offered,
  removeLabel,
  reportsCount,
  reportTitle,
  showAll,
  withAnswer,
  withMember,
  withMove,
  withoutMember,
  withRow,
  type Cluster,
  type ClusterDetail,
  type ReportRow,
} from "./words";

const row = (id: number, name: string, reports = 0): Cluster => ({
  id,
  name,
  notes: null,
  reports,
  created_at: "2026-10-01T09:00:00Z",
  updated_at: "2026-10-01T09:00:00Z",
});

const report = (id: number, more: Partial<ReportRow> = {}): ReportRow => ({
  id,
  state: "ready",
  title: `Report number ${id}`,
  publisher: "Sample Publisher One",
  published_on: "2026-11-02",
  source_url: null,
  final_url: null,
  filename: null,
  mime_type: "text/html",
  content_hash: null,
  draft_revision: 1,
  line_count: 10,
  cluster_id: null,
  review_mode: "operator",
  confirmed_at: null,
  ingested_at: "2026-11-02T14:31:08Z",
  updated_at: "2026-11-02T14:31:08Z",
  latest_job: null,
  quality: null,
  actors: [],
  ...more,
});

const cite = (start: number | null, end: number | null, figure: number | null = null) => ({
  start_line: start,
  end_line: end,
  figure_id: figure === null ? null : 90 + figure,
  figure_ordinal: figure,
});

const detail = (): ClusterDetail => ({
  ...row(3, "Build pipeline intrusions", 2),
  members: [report(184, { title: "Supply chain", cluster_id: 3 }), report(160, { title: null, cluster_id: 3 })],
  behaviors: [
    {
      id: 41, report_id: 184, ordinal: 1, statement: "First.", classification: "report_supported",
      confidence: "high", uncertainties: [], verified: false, verified_at: null,
      sources: [cite(30, 44), cite(null, null, 2)], mappings: [], procedures: [], actors: [], tools: [], targets: [],
    },
    {
      id: 40, report_id: 160, ordinal: 1, statement: "Second.", classification: "report_supported",
      confidence: "high", uncertainties: [], verified: false, verified_at: null,
      sources: [], mappings: [], procedures: [], actors: [], tools: [], targets: [],
    },
  ],
  technical_details: [
    { id: 8, report_id: 184, behavior_id: 41, kind: "command_line", value: "npm publish", platform: null, privilege_required: null, ...cite(61, 61) },
    { id: 9, report_id: 160, behavior_id: null, kind: "registry_key", value: "HKLM\\x", platform: null, privilege_required: null, ...cite(70, 72) },
    { id: 10, report_id: 160, behavior_id: null, kind: "lolbin", value: "signer.exe", platform: null, privilege_required: null, ...cite(null, null, 4) },
    { id: 11, report_id: 160, behavior_id: null, kind: "other", value: "x", platform: null, privilege_required: null, ...cite(5, null) },
    { id: 12, report_id: 999, behavior_id: null, kind: "mutex", value: "m", platform: null, privilege_required: null, ...cite(null, null) },
  ],
});

describe("the list", () => {
  test("a row's count and the line at the list's foot", () => {
    expect(reportsCount(0)).toBe("0 reports");
    expect(reportsCount(1)).toBe("1 report");
    expect(listNote(0)).toBe("0 clusters");
    expect(listNote(1)).toBe("1 cluster");
    expect(listNote(3)).toBe("3 clusters");
    expect(listNote(LIST_LIMIT)).toBe("The newest 200 clusters");
    expect(clusterAddress(4)).toBe("/clusters/4");
  });
});

describe("a cluster's reports", () => {
  test("a member's title, line and the label of its 'Remove'", () => {
    expect(reportTitle(report(7))).toBe("Report number 7");
    expect(reportTitle(report(7, { title: null }))).toBe("Report 7");
    expect(memberMeta(report(7, { publisher: "Sample Publisher Five", published_on: "2026-10-22" }))).toBe(
      "Sample Publisher Five · 2026-10-22",
    );
    expect(memberMeta(report(7, { publisher: null }))).toBe("2026-11-02");
    expect(memberMeta(report(7, { publisher: "", published_on: null }))).toBe("");
    expect(removeLabel(report(7, { title: "Supply chain" }))).toBe("Remove Supply chain from the cluster");
    expect(removeLabel(report(7, { title: null }))).toBe("Remove Report 7 from the cluster");
    expect(noMembers(true)).toBe("No reports yet. Find one below to add it.");
    expect(noMembers(false)).toBe("No reports yet.");
  });

  test("a found report: in no cluster it is added; in another it is moved, and the line says from where", () => {
    const clusters = [row(2, "Mail tenant consent phishing")];
    expect(foundWords(report(7), clusters)).toEqual({
      meta: "Sample Publisher One · 2026-11-02 · in no cluster",
      moves: false,
      label: "Add",
    });
    expect(foundWords(report(7, { cluster_id: 2 }), clusters)).toEqual({
      meta: 'Sample Publisher One · 2026-11-02 · now in "Mail tenant consent phishing"; adding it here moves it',
      moves: true,
      label: "Move here",
    });
    // A cluster the list does not have: it is moved all the same.
    expect(foundWords(report(7, { cluster_id: 9 }), clusters).meta).toBe(
      "Sample Publisher One · 2026-11-02 · now in another cluster; adding it here moves it",
    );
    expect(foundWords(report(7, { publisher: null, published_on: null }), clusters).meta).toBe(
      "in no cluster",
    );
  });

  test("the cluster's own reports are not offered", () => {
    expect(offered([report(184), report(120), report(160)], detail()).map((one) => one.id)).toEqual([120]);
    expect(nothingFound("")).toBe("No other report is stored.");
    expect(nothingFound("x")).toBe("No other report has a title or publisher matching that.");
  });
});

describe("the evidence side by side", () => {
  test("the line beside the heading, by the number of reports", () => {
    expect(evidenceNote(0)).toBe("Empty until the cluster has a report.");
    expect(evidenceNote(1)).toBe(
      "The active behaviors and technical details of the one report, each with the report it is from. Nothing is merged or stored.",
    );
    expect(evidenceNote(3)).toContain("of the 3 reports, each");
  });

  test("the behaviors, then the technical details, each with its report, its lines and the address it opens", () => {
    expect(evidenceRows(detail())).toEqual([
      { key: "b41", text: "First.", mono: false, source: "Supply chain · behavior · lines 30–44, F2", to: "/reports/184?behavior=41" },
      { key: "b40", text: "Second.", mono: false, source: "Report 160 · behavior", to: "/reports/160?behavior=40" },
      // A detail of a behavior opens that behavior.
      { key: "d8", text: "npm publish", mono: true, source: "Supply chain · technical detail · command line · line 61", to: "/reports/184?behavior=41" },
      // One with lines, the full text at them.
      { key: "d9", text: "HKLM\\x", mono: true, source: "Report 160 · technical detail · registry key · lines 70–72", to: "/reports/160/text?lines=70-72" },
      // One cited to a figure, the figure.
      { key: "d10", text: "signer.exe", mono: true, source: "Report 160 · technical detail · LOLBin · F4", to: "/reports/160/figures?figure=4" },
      { key: "d11", text: "x", mono: true, source: "Report 160 · technical detail · other · line 5", to: "/reports/160/text?lines=5" },
      // One with neither, and of a report the members do not name: the report.
      { key: "d12", text: "m", mono: true, source: "Report 999 · technical detail · mutex", to: "/reports/999" },
    ]);
  });

  test("'Show all …' counts both", () => {
    expect(showAll(detail())).toBe("Show all 2 behaviors and 5 technical details");
    expect(showAll({ behaviors: detail().behaviors.slice(0, 1), technical_details: [] })).toBe(
      "Show all 1 behavior and 0 technical details",
    );
  });
});

describe("the writes", () => {
  test("a name is sent without the spaces around it, and none is refused", () => {
    expect(checkName("  Build pipelines ")).toEqual({ name: "Build pipelines" });
    expect(checkName("")).toEqual({ refusal: "Give the cluster a name." });
    expect(checkName("  ")).toEqual({ refusal: "Give the cluster a name." });
  });

  test("the notes are sent as typed; no text is null, and the name is not sent with them", () => {
    expect(notesPatch(" Two reports.\n")).toEqual({ notes: " Two reports.\n" });
    expect(notesPatch("  \n ")).toEqual({ notes: null });
    expect("name" in notesPatch("x")).toBe(false);
  });

  test("a row the service answered with replaces its row, or stands first", () => {
    const list = [row(3, "A"), row(2, "B")];
    expect(withRow(list, row(2, "B2")).map((one) => one.name)).toEqual(["A", "B2"]);
    expect(withRow(list, row(9, "New")).map((one) => one.name)).toEqual(["New", "A", "B"]);
    expect(list.map((one) => one.name)).toEqual(["A", "B"]);
  });

  test("a rename or the notes saved: the cluster shown has the answer's name and notes, and keeps its reports", () => {
    const shown = withAnswer(detail(), { ...row(3, "Renamed", 99), notes: "N", updated_at: "2026-11-14T10:00:00Z" });
    expect(shown.name).toBe("Renamed");
    expect(shown.notes).toBe("N");
    expect(shown.updated_at).toBe("2026-11-14T10:00:00Z");
    expect(shown.members).toHaveLength(2);
    expect(shown.reports).toBe(2);
  });

  test("a report taken out: gone with its evidence; one put in: among the members, newest first, once", () => {
    const without = withoutMember(detail(), 184);
    expect(without.members.map((one) => one.id)).toEqual([160]);
    expect(without.reports).toBe(1);
    expect(without.behaviors.map((one) => one.id)).toEqual([40]);
    expect(without.technical_details.map((one) => one.id)).toEqual([9, 10, 11, 12]);

    const added = withMember(detail(), report(171, { cluster_id: 2 }));
    expect(added.members.map((one) => one.id)).toEqual([184, 171, 160]);
    expect(added.members[1]!.cluster_id).toBe(3);
    expect(added.reports).toBe(3);
    expect(withMember(added, report(171)).members).toHaveLength(3);
  });

  test("a report's move is counted in the list: one more here, one fewer where it was", () => {
    const list = [row(3, "A", 3), row(2, "B", 2), row(1, "C", 0)];
    expect(withMove(list, 2, 3).map((one) => one.reports)).toEqual([4, 1, 0]);
    expect(withMove(list, null, 1).map((one) => one.reports)).toEqual([3, 2, 1]);
    expect(withMove(list, 3, null).map((one) => one.reports)).toEqual([2, 2, 0]);
    expect(withMove(list, 1, null).map((one) => one.reports)).toEqual([3, 2, 0]);
    expect(withMove(list, 3, 3).map((one) => one.reports)).toEqual([3, 2, 0]);
  });
});
