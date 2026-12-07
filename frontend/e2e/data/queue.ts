// What the review queue reads, as the API gives it: the sample rows of
// the canvas's ReviewQueue artboard (four drafts, two figure selections,
// eleven names of which four are drawn, one failed report), its counts,
// and the entities "Pick existing…" finds.
import type { components } from "../../src/api/schema";
import type { Api, Call } from "../support/api";
import { NOW } from "./intake";
import { COUNTS, entity, report, type Counts, type Entity, type ReportRow } from "./reports";

type Schemas = components["schemas"];
export type Mention = Schemas["QueuedMention"];
export type Candidate = Schemas["CandidateOut"];
export type Suggestion = Schemas["SuggestionOut"];
export type ReportDetail = Schemas["ReportDetail"];

export { COUNTS, NOW };

const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
const HOUR = 60;
const DAY = 24 * HOUR;

function waiting(
  id: number,
  title: string,
  publisher: string,
  mime: string,
  minutes: number,
  state: ReportRow["state"],
): ReportRow {
  return report(id, {
    title,
    publisher,
    state,
    mime_type: mime,
    confirmed_at: state === "awaiting_review" ? null : ago(minutes + HOUR),
    line_count: state === "awaiting_review" ? null : 412,
    ingested_at: ago(minutes + 2 * HOUR),
    updated_at: ago(minutes),
    latest_job: {
      id: 900 + id,
      kind: state === "awaiting_review" ? "ingest" : "figure_capture",
      state: "succeeded",
      error: null,
    },
  });
}

/** "Text to confirm", newest first as the service lists them; the page
    shows the longest wait first. */
export const DRAFTS: ReportRow[] = [
  waiting(224, "Phishing kit targets identity provider sign-in pages", "Sample Publisher Five", "text/html", 6 * HOUR, "awaiting_review"),
  waiting(221, "Cloud snapshot exfiltration through storage replication", "Sample Publisher Two", "application/pdf", DAY, "awaiting_review"),
  waiting(218, "Credential theft from browser stores at scale", "Sample Publisher Three", "text/html", 3 * DAY, "awaiting_review"),
  waiting(216, "Loader chain abuses signed drivers to disable EDR", "Sample Publisher One", "application/pdf", 4 * DAY, "awaiting_review"),
];

/** "Figures to select". */
export const FIGURES: ReportRow[] = [
  waiting(223, "Kernel callback removal in recent intrusions", "Sample Publisher Four", "application/pdf", 9 * HOUR, "awaiting_figure_selection"),
  waiting(219, "OAuth application abuse in mail tenants", "Sample Publisher One", "text/html", 2 * DAY, "awaiting_figure_selection"),
];

/** "Failed": the technique mapping of one report stopped five hours ago. */
export const FAILED_REPORT: ReportRow = report(207, {
  title: "Living-off-the-land lateral movement survey",
  publisher: "Sample Publisher Two",
  state: "failed",
  ingested_at: ago(3 * DAY),
  updated_at: ago(5 * HOUR),
  latest_job: {
    id: 433,
    kind: "technique_mapping",
    state: "failed",
    error: "the model's answer did not match the schema after 3 attempts.",
  },
});
export const FAILED: ReportRow[] = [FAILED_REPORT];

export function candidate(
  entityId: number,
  kind: Candidate["kind"],
  name: string,
  more: Partial<Candidate> = {},
): Candidate {
  return { entity_id: entityId, kind, name, matched_alias: name, reason: "similar_name", ...more };
}

export function mention(id: number, text: string, more: Partial<Mention> = {}): Mention {
  return {
    id,
    surface_text: text,
    entity_kind: "actor",
    status: "unresolved",
    entity: null,
    start_line: 9,
    end_line: 9,
    figure_id: null,
    figure_ordinal: null,
    report: { id: 208, title: "Ransomware affiliate playbook: hypervisor targeting" },
    resolved_at: null,
    decided_by: null,
    reopened_at: null,
    candidates: [],
    // No model was asked, unless the test says what it answered.
    suggestion: null,
    ...more,
  };
}

/** What a model answered about a name (`SuggestionOut`): sure of it, under
    the active policy, and neither applied nor held, unless given otherwise. */
export function suggestion(decision: Suggestion["decision"], more: Partial<Suggestion> = {}): Suggestion {
  return {
    decision,
    kind: null,
    entity: null,
    confidence: decision === null ? null : "high",
    reason: null,
    error: null,
    applied: false,
    held: null,
    current: true,
    job_id: 431,
    model_id: "sample-model",
    policy_id: 3,
    prompt_version: "names-1",
    ...more,
  };
}

export const VOLT = 46;
export const COBALT = 50;
export const RATEL_LOADER = 52;

/** The four names drawn, newest first. */
export const DRAWN: Mention[] = [
  mention(511, "Volt-Typhoon", {
    start_line: 14,
    end_line: 14,
    report: { id: 211, title: "Edge device persistence in telecom networks" },
    candidates: [candidate(VOLT, "actor", "Volt Typhoon")],
  }),
  mention(510, "CobaltStrike", {
    entity_kind: "tool",
    start_line: 88,
    end_line: 88,
    candidates: [candidate(COBALT, "tool", "Cobalt Strike")],
  }),
  mention(509, "Cluster Amber", { start_line: 9, end_line: 9 }),
  mention(508, "the affiliate", { start_line: 31, end_line: 31 }),
];

/** The seven more that "Show 7 more names" stands for. */
export const MORE: Mention[] = [
  mention(507, "Storm 0501", { start_line: 40, end_line: 41 }),
  mention(506, "BruteRatel", { entity_kind: "tool", start_line: 52, end_line: 52 }),
  mention(505, "AnyDesk", { entity_kind: "tool", start_line: null, end_line: null, figure_id: 71, figure_ordinal: 3 }),
  mention(504, "Black Basta", { entity_kind: "malware", start_line: 60, end_line: 60 }),
  mention(503, "UNC3944", { start_line: 61, end_line: 61 }),
  mention(502, "the operators", { start_line: 70, end_line: 70 }),
  mention(501, "ESXiArgs", { entity_kind: "malware", start_line: 77, end_line: 77 }),
];

export const NAMES: Mention[] = [...DRAWN, ...MORE];

/** `count` more names with IDs below `from`, for a queue of several pages. */
export function names(from: number, count: number): Mention[] {
  return Array.from({ length: count }, (_, index) => mention(from - index, `Name ${from - index}`));
}

/** A name as the service answers a decision with it. The entity is of
    the name's kind unless its own is given. `also` is how many other
    waiting names went with the decision: resolved with it, or, for a
    rejection that is remembered, rejected with it. */
export function decided(
  row: Mention,
  status: Mention["status"],
  to: { id: number; name: string; kind?: Mention["entity_kind"] } | null = null,
  also = 0,
): Mention & { also_resolved: number; also_rejected: number } {
  return {
    ...row,
    status,
    entity: to === null ? null : { kind: row.entity_kind, ...to },
    candidates: status === "resolved" ? [] : row.candidates,
    resolved_at: NOW.toISOString(),
    decided_by: "operator",
    // The same name waiting elsewhere that went with the decision.
    also_resolved: status === "rejected" ? 0 : also,
    // Only a remembered rejection takes others with it.
    also_rejected: status === "rejected" ? also : 0,
  };
}

/** A name as the service answers `POST /mentions/{id}/reopen` with it: it
    waits again, and says when it was put back. What a model answered about
    it is kept as it was stored. */
export function reopened(row: Mention, more: Partial<Mention> = {}): Mention {
  return {
    ...row,
    status: "unresolved",
    entity: null,
    resolved_at: null,
    decided_by: null,
    reopened_at: NOW.toISOString(),
    ...more,
  };
}

/** A name a model's answer decided, as `GET /mentions?decided_by=model`
    lists it: resolved to `to` (an entity the answer chose or, with `made`,
    one it created), or rejected when `to` is null. */
export function byModel(
  id: number,
  text: string,
  to: { id: number; name: string; kind: Mention["entity_kind"] } | null,
  more: Partial<Mention> & { reason?: string | null; made?: boolean } = {},
): Mention {
  const { reason = null, made = false, ...rest } = more;
  const answer =
    to === null
      ? suggestion("not_an_entity", { applied: true, reason })
      : made
        ? suggestion("new", { applied: true, kind: to.kind, reason })
        : suggestion("existing", { applied: true, entity: { id: to.id, name: to.name }, reason });
  return mention(id, text, {
    status: to === null ? "rejected" : "resolved",
    entity: to,
    resolved_at: new Date(NOW.getTime() - DAY * 60_000).toISOString(),
    decided_by: "model",
    suggestion: answer,
    ...rest,
  });
}

/** `count` names a model rejected, with IDs below `from`, for a list of
    several pages. */
export function decisions(from: number, count: number): Mention[] {
  return Array.from({ length: count }, (_, index) => byModel(from - index, `Decision ${from - index}`, null));
}

/** What "Pick existing…" finds, as the artboard's samples: two for each kind. */
export const FOUND: Entity[] = [
  entity(45, "actor", "Scattered Spider", { attack_id: "G1015", matched_alias: "Octo Tempest", reports: 3 }),
  entity(47, "actor", "Storm-0501", { source: "operator", reports: 1 }),
  entity(COBALT, "tool", "Cobalt Strike", { attack_id: "S0154", reports: 9 }),
  entity(51, "tool", "Brute Ratel C4", { attack_id: "S1063", reports: 2 }),
  // What a report may call a tool: found for a tool's name too.
  entity(RATEL_LOADER, "malware", "Ratel Loader", { source: "operator", reports: 1 }),
];

/** A report as `GET /reports/{id}` gives it, as far as the queue reads it. */
export function detail(row: ReportRow, more: Partial<ReportRow> = {}): ReportDetail {
  return {
    ...row,
    ...more,
    active_extraction_id: null,
    quality_score: null,
    quality_breakdown: null,
    quality_override: null,
    summary: null,
    techniques: [],
    cluster: null,
    tags: [],
    campaigns: [],
    duplicates: [],
    intake: null,
  };
}

export const EMPTY_COUNTS: Counts = {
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

export type Queue = {
  counts?: Counts;
  drafts?: ReportRow[];
  figures?: ReportRow[];
  failed?: ReportRow[];
  names?: Mention[];
  /** The names a model decided, for the filter that lists them. */
  decided?: Mention[];
};

/** Whether a read of `GET /mentions` is of the names a model decided. */
export const ofDecided = (call: Call) => call.query["decided_by"]?.[0] === "model";

/** One page of the names, as the service pages them: newest first,
    below `before`, `limit` at most. */
export function pageOfNames(all: Mention[], call: Call): Mention[] {
  const before = Number(call.query["before"]?.[0] ?? Number.MAX_SAFE_INTEGER);
  const limit = Number(call.query["limit"]?.[0] ?? 50);
  return all.filter((row) => row.id < before).slice(0, limit);
}

/** Answers what the review queue reads when it opens. A test that is
    about the page gives its own. */
export function answerQueue(api: Api, given: Queue = {}): void {
  const lists: Record<string, ReportRow[]> = {
    awaiting_review: given.drafts ?? DRAFTS,
    awaiting_figure_selection: given.figures ?? FIGURES,
    failed: given.failed ?? FAILED,
  };
  api.answer("get", "/counts", given.counts ?? COUNTS);
  api.answer("get", "/reports", (call) => lists[call.query["state"]?.[0] ?? ""] ?? []);
  api.answer("get", "/mentions", (call) =>
    pageOfNames(ofDecided(call) ? (given.decided ?? []) : (given.names ?? NAMES), call),
  );
}
