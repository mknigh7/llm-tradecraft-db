// What the Reports page reads, as the API gives it: the sample rows of
// the canvas's SearchLedger artboard, its counts, and the lists its
// filter pickers show.
import type { components } from "../../src/api/schema";
import type { Api } from "../support/api";

type Schemas = components["schemas"];
export type ReportRow = Schemas["ReportSummary"];
export type Counts = Schemas["CountsOut"];
export type Release = Schemas["AttackVersionOut"];
export type Entity = Schemas["EntityListed"];
export type Tag = Schemas["TagListed"];
export type Cluster = Schemas["ClusterOut"];
export type SearchValues = Schemas["FilterValuesOut"];

export function report(id: number, more: Partial<ReportRow> = {}): ReportRow {
  return {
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
    line_count: 412,
    cluster_id: null,
    review_mode: "operator",
    confirmed_at: "2026-11-02T14:31:08Z",
    ingested_at: "2026-11-02T14:31:08Z",
    updated_at: "2026-11-02T14:31:08Z",
    latest_job: null,
    quality: null,
    actors: [],
    ...more,
  };
}

const done = (id: number, kind: Schemas["JobKind"] = "quality_scoring"): ReportRow["latest_job"] => ({
  id,
  kind,
  state: "succeeded",
  error: null,
});

/** The seven rows of the artboard, newest first. None has work under way. */
export const SAMPLE: ReportRow[] = [
  report(212, {
    title: "Loader chain abuses signed drivers to disable EDR",
    publisher: "Sample Publisher One",
    published_on: "2026-11-06",
    actors: ["FIN7"],
    state: "awaiting_review",
    latest_job: done(901, "ingest"),
  }),
  report(211, {
    title: "Edge device persistence in telecom networks",
    publisher: "Sample Publisher Two",
    published_on: "2026-11-04",
    actors: ["Volt Typhoon"],
    quality: 0.82,
    latest_job: done(899),
  }),
  report(210, {
    title: "Help desk social engineering to cloud takeover",
    publisher: "Sample Publisher Three",
    published_on: "2026-11-03",
    actors: ["Scattered Spider"],
    quality: 0.74,
    latest_job: done(894),
  }),
  report(209, {
    title: "OAuth application abuse in mail tenants",
    publisher: "Sample Publisher One",
    published_on: "2026-10-30",
    actors: ["APT29"],
    state: "awaiting_figure_selection",
    latest_job: done(890, "figure_capture"),
  }),
  report(208, {
    title: "Ransomware affiliate playbook: hypervisor targeting",
    publisher: "Sample Publisher Four",
    published_on: "2026-10-28",
    state: "enriching",
    // The chain stopped here; nothing is queued or running.
    latest_job: { id: 885, kind: "extraction", state: "cancelled", error: null },
  }),
  report(207, {
    title: "Living-off-the-land lateral movement survey",
    publisher: "Sample Publisher Two",
    published_on: "2026-10-27",
    state: "failed",
    latest_job: { id: 880, kind: "extraction", state: "failed", error: "The model gave no usable answer." },
  }),
  report(206, {
    title: "Supply chain implant in build pipelines",
    publisher: "Sample Publisher Five",
    published_on: "2026-10-22",
    actors: ["Lazarus Group"],
    quality: 0.91,
    latest_job: done(871),
  }),
];

/** The numbers of the artboard: 212 reports, 196 of them ready. */
export const COUNTS: Counts = {
  reports: {
    ingesting: 3,
    awaiting_review: 4,
    capturing_figures: 1,
    awaiting_figure_selection: 2,
    enriching: 5,
    ready: 196,
    failed: 1,
  },
  unresolved_mentions: 11,
};

export const NO_REPORTS: Counts = {
  reports: {
    ingesting: 0,
    awaiting_review: 0,
    capturing_figures: 0,
    awaiting_figure_selection: 0,
    enriching: 0,
    ready: 0,
    failed: 0,
  },
  unresolved_mentions: 0,
};

export const RELEASES: Release[] = [
  {
    version: "20.1",
    released_on: "2026-10-28",
    imported_at: "2026-11-01T09:00:00Z",
    import_job_id: 36,
    is_current: true,
    techniques: 898,
    reports: 120,
  },
  {
    version: "18.1",
    released_on: "2025-11-12",
    imported_at: "2026-01-10T09:00:00Z",
    import_job_id: 1,
    is_current: false,
    techniques: 867,
    reports: 80,
  },
];

export const VALUES: SearchValues = {
  platforms: ["Entra ID", "ESXi", "Linux", "macOS", "network devices", "Windows"],
  publishers: [
    "Sample Publisher One",
    "Sample Publisher Two",
    "Sample Publisher Three",
    "Sample Publisher Four",
    "Sample Publisher Five",
    "Sample Publisher Six",
  ],
  sectors: [],
  locations: [],
};

export function entity(
  id: number,
  kind: Entity["kind"],
  name: string,
  more: Partial<Entity> = {},
): Entity {
  return { id, kind, name, attack_id: null, source: "attack", reports: 1, matched_alias: null, ...more };
}

/** Newest first, as the service lists them. */
export const ACTORS: Entity[] = [
  entity(46, "actor", "Volt Typhoon"),
  entity(45, "actor", "Scattered Spider"),
  entity(44, "actor", "Lazarus Group"),
  entity(43, "actor", "FIN7"),
  entity(42, "actor", "Cluster Amber", { source: "operator" }),
  entity(41, "actor", "APT29"),
];

export const TOOLS: Entity[] = [
  entity(38, "tool", "ScreenConnect"),
  entity(36, "tool", "Mimikatz"),
  entity(34, "tool", "Evilginx"),
  entity(32, "tool", "certutil"),
];

export const MALWARE: Entity[] = [
  entity(39, "malware", "SUNBURST"),
  entity(37, "malware", "QakBot"),
  entity(35, "malware", "Cobalt Strike"),
  entity(33, "malware", "BlackCat"),
];

export function tag(id: number, key: string, value: string | null, reports = 1): Tag {
  return { id, key, value, reports, briefs: 0 };
}

export const TAGS: Tag[] = [
  tag(6, "status", "reviewed"),
  tag(5, "sector", "telecom"),
  tag(4, "sector", "finance"),
  tag(3, "priority", "high"),
  // On briefs only: the report filter does not offer it.
  tag(2, "exercise", "spring-2026", 0),
];

export function cluster(id: number, name: string, reports = 2): Cluster {
  return {
    id,
    name,
    notes: null,
    reports,
    created_at: "2026-10-02T14:31:08Z",
    updated_at: "2026-10-02T14:31:08Z",
  };
}

export const CLUSTERS: Cluster[] = [
  cluster(3, "Hypervisor ransomware, autumn 2026"),
  cluster(2, "Mail tenant consent phishing"),
  cluster(1, "Build pipeline intrusions"),
];

/** Rows `from` down to `from - count + 1`, newest first. */
export function rows(from: number, count: number, more: Partial<ReportRow> = {}): ReportRow[] {
  return Array.from({ length: count }, (_, index) => report(from - index, more));
}

/** Answers what the Reports page reads when it opens: the list, the
    counts and the releases. A test that is about the page gives its own. */
export function answerReports(
  api: Api,
  given: { rows?: ReportRow[]; counts?: Counts; releases?: Release[] } = {},
): void {
  const list = given.rows ?? SAMPLE;
  api.answer("get", "/reports", (call) => {
    const state = call.query["state"]?.[0];
    return state === undefined ? list : list.filter((row) => row.state === state);
  });
  api.answer("get", "/counts", given.counts ?? COUNTS);
  api.answer("get", "/attack/versions", given.releases ?? RELEASES);
}
