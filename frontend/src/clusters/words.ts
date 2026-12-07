// The words and the small rules of Clusters (the canvas's Clusters
// artboard), with no browser in them: the list's lines, a member's and a
// found report's line, the evidence side by side, what a form refuses
// before anything is sent, the body of each write, and what a write's
// answer changes on the page.
import type { components } from "../api/schema";
import { linesWords } from "../campaigns/words";
import { countOf, formatCount, formatDate } from "../components/formats";
import { behaviorAddress } from "../report/address";
import { DETAIL } from "../search/results";

type Schemas = components["schemas"];
export type Cluster = Schemas["ClusterOut"];
export type ClusterDetail = Schemas["ClusterDetail"];
export type ClusterPatch = Schemas["ClusterPatch"];
export type ReportRow = Schemas["ReportSummary"];

/** How many clusters are asked for: the service's most for one request. */
export const LIST_LIMIT = 200;

/** How many reports "Find" asks for. */
export const FIND_LIMIT = 20;

/** How many rows of evidence are shown before "Show all …". */
export const FIRST = 3;

/** The longest name the service takes. */
export const MAX_NAME = 200;

/** The longest text the service takes as `q`. */
export const MAX_QUERY = 200;

export const LIST = "/clusters";

export function clusterAddress(id: number): string {
  return `/clusters/${id}`;
}

// The list.

/** "3 reports", "1 report". */
export function reportsCount(reports: number): string {
  return countOf(reports, "report");
}

/** The line at the foot of the list. */
export function listNote(listed: number): string {
  return listed >= LIST_LIMIT ? `The newest ${LIST_LIMIT} clusters` : countOf(listed, "cluster");
}

// A cluster.

export function reportTitle(report: Pick<ReportRow, "id" | "title">): string {
  return report.title !== null && report.title.trim() !== "" ? report.title : `Report ${report.id}`;
}

/** "Sample Publisher Five · 2026-10-22", without what is missing. */
export function memberMeta(report: Pick<ReportRow, "publisher" | "published_on">): string {
  const parts: string[] = [];
  if (report.publisher !== null && report.publisher !== "") parts.push(report.publisher);
  if (report.published_on !== null && report.published_on !== "") {
    parts.push(formatDate(report.published_on));
  }
  return parts.join(" · ");
}

export function removeLabel(report: Pick<ReportRow, "id" | "title">): string {
  return `Remove ${reportTitle(report)} from the cluster`;
}

export function noMembers(mayAdd: boolean): string {
  return mayAdd ? "No reports yet. Find one below to add it." : "No reports yet.";
}

/** A report "Find" listed: its line, and what its button does. A report
    of another cluster is moved, since a report is in one at most. */
export function foundWords(
  report: Pick<ReportRow, "publisher" | "published_on" | "cluster_id">,
  clusters: readonly Pick<Cluster, "id" | "name">[],
): { meta: string; moves: boolean; label: string } {
  const meta = memberMeta(report);
  const lead = meta === "" ? "" : `${meta} · `;
  if (report.cluster_id === null) return { meta: `${lead}in no cluster`, moves: false, label: "Add" };
  const owner = clusters.find((one) => one.id === report.cluster_id);
  const where = owner !== undefined ? `"${owner.name}"` : "another cluster";
  return { meta: `${lead}now in ${where}; adding it here moves it`, moves: true, label: "Move here" };
}

/** The reports "Find" offers: those that are not in the cluster already. */
export function offered<T extends Pick<ReportRow, "id">>(
  found: readonly T[],
  cluster: Pick<ClusterDetail, "members">,
): T[] {
  const have = new Set(cluster.members.map((member) => member.id));
  return found.filter((report) => !have.has(report.id));
}

export function nothingFound(q: string): string {
  return q === ""
    ? "No other report is stored."
    : "No other report has a title or publisher matching that.";
}

// The evidence side by side.

export function evidenceNote(reports: number): string {
  if (reports === 0) return "Empty until the cluster has a report.";
  const of = reports === 1 ? "one report" : `${formatCount(reports)} reports`;
  return `The active behaviors and technical details of the ${of}, each with the report it is from. Nothing is merged or stored.`;
}

export type EvidenceRow = {
  key: string;
  text: string;
  /** The text is a technical detail's value: set in the monospace face. */
  mono: boolean;
  source: string;
  to: string;
};

function join(parts: (string | false)[]): string {
  return parts.filter((part) => part !== false && part !== "").join(" · ");
}

/** The members' behaviors, then their technical details, each with the
    report it is from and the address it opens. */
export function evidenceRows(cluster: ClusterDetail): EvidenceRow[] {
  const titles = new Map(cluster.members.map((member) => [member.id, reportTitle(member)]));
  const title = (reportId: number) => titles.get(reportId) ?? `Report ${reportId}`;
  const behaviors = cluster.behaviors.map((behavior) => ({
    key: `b${behavior.id}`,
    text: behavior.statement,
    mono: false,
    source: join([title(behavior.report_id), "behavior", linesWords(behavior.sources)]),
    to: behaviorAddress(behavior.report_id, behavior.id),
  }));
  const details = cluster.technical_details.map((detail) => {
    const known = (DETAIL as Record<string, string | undefined>)[detail.kind];
    const report = `/reports/${detail.report_id}`;
    const to =
      detail.behavior_id !== null
        ? behaviorAddress(detail.report_id, detail.behavior_id)
        : detail.start_line !== null
          ? `${report}/text?lines=${
              detail.end_line !== null && detail.end_line > detail.start_line
                ? `${detail.start_line}-${detail.end_line}`
                : detail.start_line
            }`
          : detail.figure_ordinal !== null
            ? `${report}/figures?figure=${detail.figure_ordinal}`
            : report;
    return {
      key: `d${detail.id}`,
      text: detail.value,
      mono: true,
      source: join([
        title(detail.report_id),
        "technical detail",
        known ?? detail.kind.replace(/_/g, " "),
        linesWords([detail]),
      ]),
      to,
    };
  });
  return [...behaviors, ...details];
}

/** "Show all 57 behaviors and 24 technical details". */
export function showAll(cluster: Pick<ClusterDetail, "behaviors" | "technical_details">): string {
  return `Show all ${countOf(cluster.behaviors.length, "behavior")} and ${countOf(
    cluster.technical_details.length,
    "technical detail",
  )}`;
}

export const NO_EVIDENCE = "The reports of this cluster have no published evidence yet.";

// The writes.

/** What a name's form sends, or what it says in place of sending. */
export function checkName(typed: string): { name: string } | { refusal: string } {
  const name = typed.trim();
  if (name === "") return { refusal: "Give the cluster a name." };
  return { name };
}

/** The body of "Save notes": no text is sent as null, which clears them. */
export function notesPatch(typed: string): ClusterPatch {
  return { notes: typed.trim() === "" ? null : typed };
}

/** The list with a cluster the service answered with: in its row's
    place, or first, as the newest is listed. */
export function withRow(list: readonly Cluster[], row: Cluster): Cluster[] {
  return list.some((one) => one.id === row.id)
    ? list.map((one) => (one.id === row.id ? row : one))
    : [row, ...list];
}

/** The cluster shown with the row a write answered. */
export function withAnswer(cluster: ClusterDetail, row: Cluster): ClusterDetail {
  return { ...cluster, name: row.name, notes: row.notes, updated_at: row.updated_at };
}

/** The cluster shown without a report that was taken out, and without
    its evidence. */
export function withoutMember(cluster: ClusterDetail, reportId: number): ClusterDetail {
  const members = cluster.members.filter((member) => member.id !== reportId);
  return {
    ...cluster,
    members,
    reports: members.length,
    behaviors: cluster.behaviors.filter((one) => one.report_id !== reportId),
    technical_details: cluster.technical_details.filter((one) => one.report_id !== reportId),
  };
}

/** The cluster shown with a report that was put in, newest first as the
    service lists them; its evidence comes with the next read. */
export function withMember(cluster: ClusterDetail, report: ReportRow): ClusterDetail {
  if (cluster.members.some((member) => member.id === report.id)) return cluster;
  const members = [...cluster.members, { ...report, cluster_id: cluster.id }].sort(
    (a, b) => b.id - a.id,
  );
  return { ...cluster, members, reports: members.length };
}

/** The list with a report's move counted: one more here, one fewer
    where it was. */
export function withMove(
  list: readonly Cluster[],
  from: number | null,
  to: number | null,
): Cluster[] {
  if (from === to) return [...list];
  return list.map((one) =>
    one.id === to
      ? { ...one, reports: one.reports + 1 }
      : one.id === from
        ? { ...one, reports: Math.max(0, one.reports - 1) }
        : one,
  );
}
