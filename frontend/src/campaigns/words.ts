// The words and the small rules of the two campaign pages (the canvas's
// Campaigns and Campaign artboards), with no browser in them: the order
// and the numbers of the list, what a form refuses before anything is
// sent, the body of each write, a linked behavior's lines, a brief's
// row, the row of a draft that is under way or failed, what the draft
// dialog allows, and what a write's answer changes on the page.
import type { components } from "../api/schema";
import { DRAFT_FAILED, DRAFTING, type ChipLook } from "../components/chips";
import { countOf, formatDate } from "../components/formats";

type Schemas = components["schemas"];
export type Campaign = Schemas["CampaignOut"];
export type CampaignDetail = Schemas["CampaignDetail"];
export type CampaignIn = Schemas["CampaignIn"];
export type CampaignPatch = Schemas["CampaignPatch"];
export type Linked = Schemas["CampaignReportOut"];
export type LinkedBehavior = Schemas["LinkedBehavior"];
export type Behavior = Schemas["BehaviorOut"];
export type BriefListed = Schemas["BriefListed"];
export type LatestJob = Schemas["LatestJob"];
export type Status = Schemas["CampaignStatus"];
export type ReportRow = Schemas["ReportSummary"];
export type ReportState = Schemas["ReportState"];
export type Citation = Schemas["Citation"];

/** The statuses in the order the artboards list them. */
export const STATUSES: readonly Status[] = ["planned", "active", "completed", "cancelled"];

// The list.

/** The status filter of the address, or null for all. */
export function readStatus(params: URLSearchParams): Status | null {
  const status = params.get("status");
  return status !== null && (STATUSES as readonly string[]).includes(status)
    ? (status as Status)
    : null;
}

/** `before` with the status filter written into it. */
export function writeStatus(status: Status | null, before: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(before);
  if (status === null) next.delete("status");
  else next.set("status", status);
  return next;
}

/** "Newest period first": by the start of the period, then its end, then
    the newest campaign. The service lists by creation. */
export function newestPeriodFirst<T extends Pick<Campaign, "id" | "period_start" | "period_end">>(
  rows: readonly T[],
): T[] {
  return [...rows].sort(
    (a, b) =>
      b.period_start.localeCompare(a.period_start) ||
      b.period_end.localeCompare(a.period_end) ||
      b.id - a.id,
  );
}

/** A filter chip's word. */
export function filterLabel(status: Status | null): string {
  return status === null ? "All" : status.charAt(0).toUpperCase() + status.slice(1);
}

/** How many campaigns a filter chip stands for. */
export function filterCount(rows: readonly Pick<Campaign, "status">[], status: Status | null): number {
  return status === null ? rows.length : rows.filter((row) => row.status === status).length;
}

export function objectiveOf(campaign: Pick<Campaign, "objective">): string {
  return campaign.objective !== null && campaign.objective !== ""
    ? campaign.objective
    : "No objective recorded.";
}

/** The Briefs column: "none yet", "1 version", "3 versions". */
export function briefsWords(briefs: number): string {
  return briefs === 0 ? "none yet" : countOf(briefs, "version");
}

export function emptyWords(all: number): string {
  return all === 0 ? "No campaigns yet." : "No campaigns have this status.";
}

// The two forms.

export type Form = { name: string; start: string; end: string; objective: string; status: Status };

/** The names the service gives the fields of a campaign. */
export const FIELDS = ["name", "period_start", "period_end", "objective", "status"] as const;
export type FieldName = (typeof FIELDS)[number];

/** What a form refuses itself, as the artboards do: the words, whether
    they stand under the name or under the period, and the fields outlined. */
export type Refusal = { text: string; under: "name" | "period"; outlined: FieldName[] };

export const EMPTY_FORM: Form = { name: "", start: "", end: "", objective: "", status: "planned" };

export function checkForm(form: Form): Refusal | null {
  if (form.name.trim() === "") {
    return { text: "Give the campaign a name.", under: "name", outlined: ["name"] };
  }
  if (form.start === "" || form.end === "") {
    const outlined: FieldName[] = [];
    if (form.start === "") outlined.push("period_start");
    if (form.end === "") outlined.push("period_end");
    return { text: "Set both the period start and the period end.", under: "period", outlined };
  }
  if (form.end < form.start) {
    return {
      text: "The period end is before the period start.",
      under: "period",
      outlined: ["period_end"],
    };
  }
  return null;
}

/** The body of `POST /campaigns`: an objective only when one was typed. */
export function createBody(form: Form): CampaignIn {
  const objective = form.objective.trim();
  return {
    name: form.name.trim(),
    period_start: form.start,
    period_end: form.end,
    status: form.status,
    ...(objective === "" ? {} : { objective }),
  };
}

/** A campaign as the edit form holds it. */
export function formOf(
  campaign: Pick<Campaign, "name" | "period_start" | "period_end" | "objective" | "status">,
): Form {
  return {
    name: campaign.name,
    start: campaign.period_start,
    end: campaign.period_end,
    objective: campaign.objective ?? "",
    status: campaign.status,
  };
}

/** The body of `PATCH /campaigns/{id}`: only what differs from what the
    form opened with. An emptied objective is sent as null, which clears it. */
export function editPatch(before: Form, now: Form): CampaignPatch {
  const patch: CampaignPatch = {};
  if (now.name.trim() !== before.name.trim()) patch.name = now.name.trim();
  if (now.start !== before.start) patch.period_start = now.start;
  if (now.end !== before.end) patch.period_end = now.end;
  if (now.objective.trim() !== before.objective.trim()) {
    patch.objective = now.objective.trim() === "" ? null : now.objective.trim();
  }
  if (now.status !== before.status) patch.status = now.status;
  return patch;
}

export function unchanged(patch: CampaignPatch): boolean {
  return Object.keys(patch).length === 0;
}

/** True when a form holds something typed that closing it would lose. */
export function typed(before: Form, now: Form): boolean {
  return (
    now.name !== before.name ||
    now.start !== before.start ||
    now.end !== before.end ||
    now.objective !== before.objective ||
    now.status !== before.status
  );
}

/** The line under the edit form's status buttons. */
export const STATUS_NOTE: Record<Status, string> = {
  planned: "Planned: the default for a new campaign.",
  active: "Active: the campaign is running.",
  completed:
    "Completed: the campaign has finished. It stays in the list with its reports, behaviors and briefs.",
  cancelled:
    "Cancelled: the campaign was called off. It stays in the list with its reports, behaviors and briefs.",
};

/** The service's messages for the two period fields, as one line under them. */
export function periodMessage(under: Record<string, string>): string | null {
  const said = [under["period_start"], under["period_end"]].filter(
    (text): text is string => text !== undefined && text !== "",
  );
  return said.length === 0 ? null : said.join(" ");
}

// A campaign's page.

export function periodOf(campaign: Pick<Campaign, "period_start" | "period_end">): string {
  return `${formatDate(campaign.period_start)} to ${formatDate(campaign.period_end)}`;
}

export function reportTitle(report: Pick<ReportRow, "id" | "title">): string {
  return report.title !== null && report.title !== "" ? report.title : `Report ${report.id}`;
}

/** "Sample Publisher One · published 2026-10-21", without what is missing. */
export function reportMeta(report: Pick<ReportRow, "publisher" | "published_on">): string {
  const parts: string[] = [];
  if (report.publisher !== null && report.publisher !== "") parts.push(report.publisher);
  if (report.published_on !== null && report.published_on !== "") {
    parts.push(`published ${formatDate(report.published_on)}`);
  }
  return parts.join(" · ");
}

export function currentOf(entry: Pick<Linked, "behaviors">): LinkedBehavior[] {
  return entry.behaviors.filter((behavior) => !behavior.superseded);
}

export function supersededOf(entry: Pick<Linked, "behaviors">): LinkedBehavior[] {
  return entry.behaviors.filter((behavior) => behavior.superseded);
}

/** What is linked: reports, behaviors (superseded ones included, as the
    artboard counts), and the superseded ones. */
export function linkCounts(linked: readonly Linked[]): {
  reports: number;
  behaviors: number;
  superseded: number;
} {
  let behaviors = 0;
  let superseded = 0;
  for (const entry of linked) {
    behaviors += entry.behaviors.length;
    superseded += supersededOf(entry).length;
  }
  return { reports: linked.length, behaviors, superseded };
}

export function supersededWords(superseded: number): string {
  return superseded === 1
    ? "1 linked behavior is superseded."
    : `${superseded} linked behaviors are superseded.`;
}

/** What a report that has no published evidence yet is doing. */
const NOT_READY: Record<ReportState, string> = {
  ingesting: "still ingesting",
  awaiting_review: "still awaiting review",
  capturing_figures: "still capturing figures",
  awaiting_figure_selection: "still awaiting figure selection",
  enriching: "still enriching",
  ready: "",
  failed: "failed",
};

/** "4 behaviors linked", and for a report that is not ready what it waits for. */
export function linkedLine(entry: Linked): string {
  const linked = `${countOf(entry.behaviors.length, "behavior")} linked`;
  return entry.report.state === "ready"
    ? linked
    : `${linked} · ${NOT_READY[entry.report.state]}, no behaviors yet`;
}

/** A chip for each technique a behavior is mapped to. */
export function techniqueChips(behavior: Pick<Behavior, "mappings">): string[] {
  return behavior.mappings.map((mapping) => `${mapping.attack_id} · ${mapping.name}`);
}

/** "lines 41–52", "line 104", "F3": where a behavior is cited from. */
export function linesWords(sources: readonly Citation[]): string {
  const parts: string[] = [];
  for (const source of sources) {
    if (source.start_line !== null) {
      const end = source.end_line ?? source.start_line;
      parts.push(
        end === source.start_line
          ? `line ${source.start_line}`
          : `lines ${source.start_line}–${end}`,
      );
    } else if (source.figure_ordinal !== null) {
      parts.push(`F${source.figure_ordinal}`);
    }
  }
  return parts.join(", ");
}

/** The line under a superseded behavior in "Choose a replacement". */
export function behaviorMeta(behavior: Pick<Behavior, "mappings" | "sources">): string {
  return [...techniqueChips(behavior), linesWords(behavior.sources)]
    .filter((part) => part !== "")
    .join(" · ");
}

export function linkMoreLabel(entry: Pick<Linked, "behaviors">): string {
  return entry.behaviors.length > 0 ? "Link more behaviors" : "Link behaviors";
}

// The briefs.

/** "2026-11-09 · from 3 reports, 9 behaviors". */
export function briefWhen(brief: Pick<BriefListed, "created_at" | "sources" | "behaviors">): string {
  return `${formatDate(brief.created_at)} · ${scopeWords(brief.sources, brief.behaviors)}`;
}

export function scopeWords(reports: number, behaviors: number): string {
  return `from ${countOf(reports, "report")}, ${countOf(behaviors, "behavior")}`;
}

/** "prompt v2 · alias brief · sample-model-2026-10". */
export function briefMade(
  brief: Pick<BriefListed, "prompt_version" | "model_alias" | "model_id">,
): string {
  return `prompt ${brief.prompt_version} · alias ${brief.model_alias} · ${brief.model_id}`;
}

/** The number the next draft will have. */
export function nextVersion(briefs: readonly BriefListed[] | undefined, counted: number): number {
  if (briefs === undefined || briefs.length === 0) return counted + 1;
  return Math.max(...briefs.map((brief) => brief.version)) + 1;
}

/** A draft this page started: its job and what it drafts from. */
export type Mine = { jobId: number; scope: string | null; retried: boolean };

export type DraftRow =
  | { kind: "drafting"; chip: ChipLook; when: string; made: string }
  | {
      kind: "ended";
      chip: ChipLook;
      jobId: number;
      when: string;
      /** The failure's code, as the job's `error` starts with it. */
      code: string | null;
      /** The service's sentence for it. */
      reason: string | null;
      advice: string | null;
    };

const DRAFT_CANCELLED: ChipLook = { tone: "faint", label: "draft cancelled" };

/** The artboard's line of advice under the three failures it draws. */
export const ADVICE: Record<string, string> = {
  model_refused:
    "A provider safeguard can block a drafting request. The job is not tried again by itself.",
  brief_indicator: "Three attempts were made. Nothing of the drafts was kept.",
  brief_links_changed: "A report or behavior was unlinked while the job ran.",
};

/** A job's `error` is "{code}: {sentence}" (the service's fixed texts). */
export function errorParts(error: string | null): { code: string | null; reason: string | null } {
  if (error === null || error === "") return { code: null, reason: null };
  const found = /^([a-z][a-z0-9_]*): ([\s\S]+)$/.exec(error);
  return found ? { code: found[1]!, reason: found[2]! } : { code: null, reason: error };
}

/** The row that stands over the versions for the newest drafting job:
    under way, failed or cancelled. One that succeeded is a version. */
export function draftRow(job: LatestJob | null, mine: Mine | null): DraftRow | null {
  if (job === null) return null;
  const own = mine !== null && mine.jobId === job.id ? mine : null;
  if (job.state === "queued" || job.state === "running") {
    const waiting = job.state === "queued" && job.error !== null && job.error !== "";
    const state =
      job.state === "running" ? "Running" : waiting ? "Waiting to be tried again" : "Queued";
    return {
      kind: "drafting",
      chip: DRAFTING,
      when: own !== null && own.scope !== null ? `${state} · ${own.scope}` : state,
      made: `job #${job.id} ${
        job.state === "running" ? "running" : own !== null && own.retried ? "queued again" : "queued"
      }`,
    };
  }
  if (job.state === "failed") {
    const { code, reason } = errorParts(job.error);
    return {
      kind: "ended",
      chip: DRAFT_FAILED,
      jobId: job.id,
      when: `Job #${job.id} failed`,
      code,
      reason,
      advice: code !== null ? (ADVICE[code] ?? null) : null,
    };
  }
  if (job.state === "cancelled") {
    return {
      kind: "ended",
      chip: DRAFT_CANCELLED,
      jobId: job.id,
      when: `Job #${job.id} was cancelled`,
      code: null,
      reason: null,
      advice: null,
    };
  }
  return null;
}

/** The fourth number: "3", "3 + 1 drafting", "3 + 1 draft failed". */
export function briefStat(versions: number, row: DraftRow | null): string {
  return row === null ? String(versions) : `${versions} + 1 ${row.chip.label}`;
}

// The draft dialog.

/** The most reports and the most behaviors one draft takes. */
const MOST = 200;

/** "3 linked behaviors · 2 superseded, left out". */
export function sourceCount(entry: Pick<Linked, "behaviors">): string {
  const current = currentOf(entry).length;
  const superseded = entry.behaviors.length - current;
  const linked = countOf(current, "linked behavior");
  return superseded > 0 ? `${linked} · ${superseded} superseded, left out` : linked;
}

export type DraftChoice = {
  can: boolean;
  label: string;
  /** The included reports, lowest ID first: `report_ids`. */
  reportIds: number[];
  /** The current linked behaviors in them. */
  behaviors: number;
};

export function draftChoice(linked: readonly Linked[], left: ReadonlySet<number>): DraftChoice {
  const picked = linked.filter((entry) => !left.has(entry.report.id));
  const behaviors = picked.reduce((sum, entry) => sum + currentOf(entry).length, 0);
  const can =
    picked.length > 0 && picked.length <= MOST && behaviors > 0 && behaviors <= MOST;
  const label = can
    ? `Draft from ${countOf(picked.length, "report")}`
    : picked.length === 0
      ? "Include at least one report"
      : picked.length > MOST
        ? `More than ${MOST} reports: leave a report out`
        : behaviors > 0
          ? `More than ${MOST} behaviors: leave a report out`
          : "No current linked behavior in these reports";
  return {
    can,
    label,
    reportIds: picked.map((entry) => entry.report.id).sort((a, b) => a - b),
    behaviors,
  };
}

// The pickers.

/** How many reports "Link a report" asks for. */
export const PICK_LIMIT = 50;

export function pickLabel(searched: string): string {
  return searched === "" ? "Not yet linked, newest first" : `Reports matching "${searched}"`;
}

export function pickEmpty(searched: string, found: number): string {
  if (searched !== "") return "No unlinked report matches that search.";
  return found === 0
    ? "There are no reports yet."
    : found >= PICK_LIMIT
      ? `The newest ${PICK_LIMIT} reports are already linked to this campaign. Search for another by its title or publisher.`
      : "Every report is already linked to this campaign.";
}

/** The reports a search found that the campaign does not have yet. */
export function unlinked(rows: readonly ReportRow[], linked: readonly Linked[]): ReportRow[] {
  const have = new Set(linked.map((entry) => entry.report.id));
  return rows.filter((row) => !have.has(row.id));
}

/** Beside a report's state chip in the picker: what a report that is not
    ready has. A ready report's count is not served with the list. */
export function pickCount(row: Pick<ReportRow, "state">): string | null {
  return row.state === "ready" ? null : "no behaviors yet";
}

export function linkReportsLabel(chosen: number): string {
  return chosen > 0 ? `Link ${countOf(chosen, "report")}` : "Select a report";
}

export function linkBehaviorsLabel(chosen: number): string {
  return chosen > 0 ? `Link ${countOf(chosen, "behavior")}` : "Select a behavior";
}

/** The behaviors of the published evidence that the campaign does not
    have yet, in report order. */
export function available<T extends Pick<Behavior, "id" | "ordinal">>(
  behaviors: readonly T[],
  entry: Pick<Linked, "behaviors"> | undefined,
): T[] {
  const have = new Set((entry?.behaviors ?? []).map((behavior) => behavior.id));
  return behaviors
    .filter((behavior) => !have.has(behavior.id))
    .sort((a, b) => a.ordinal - b.ordinal);
}

export function notReadyWords(state: ReportState): string {
  return state === "failed"
    ? "This report has failed. Its behaviors can be linked once extraction finishes."
    : `This report is ${NOT_READY[state]}. Its behaviors can be linked once extraction finishes.`;
}

export const ALL_LINKED = "Every behavior in the current extraction is already linked.";
export const ALL_LINKED_REPLACE =
  "Every behavior in the current extraction is already linked. Unlink the superseded one instead.";

/** What follows the report's title in "Unlink this report?". */
export function unlinkBody(links: number): string {
  return links > 0
    ? `and its ${countOf(links, "behavior link")} will be removed from this campaign.`
    : "will be removed from this campaign. It has no behavior links.";
}

// What a write's answer changes on the page, until it is read again.

export function withDetails(detail: CampaignDetail, answer: Campaign): CampaignDetail {
  return { ...detail, ...answer };
}

export function withJob(detail: CampaignDetail, job: LatestJob): CampaignDetail {
  return {
    ...detail,
    latest_draft_job: { id: job.id, kind: job.kind, state: job.state, error: job.error },
  };
}

export function withoutReport(detail: CampaignDetail, reportId: number): CampaignDetail {
  return { ...detail, linked: detail.linked.filter((entry) => entry.report.id !== reportId) };
}

export function withoutBehavior(detail: CampaignDetail, behaviorId: number): CampaignDetail {
  return {
    ...detail,
    linked: detail.linked.map((entry) =>
      entry.behaviors.some((behavior) => behavior.id === behaviorId)
        ? { ...entry, behaviors: entry.behaviors.filter((behavior) => behavior.id !== behaviorId) }
        : entry,
    ),
  };
}

/** Reports just linked, with no behaviors, the newest report first. */
export function withReports(
  detail: CampaignDetail,
  rows: readonly ReportRow[],
  at: string,
): CampaignDetail {
  const have = new Set(detail.linked.map((entry) => entry.report.id));
  const added = rows
    .filter((row) => !have.has(row.id))
    .map((report) => ({ report, linked_at: at, behaviors: [] }));
  return {
    ...detail,
    linked: [...detail.linked, ...added].sort((a, b) => b.report.id - a.report.id),
  };
}

/** Behaviors just linked under their report: current ones first, each
    group in the report's order. */
export function withBehaviors(
  detail: CampaignDetail,
  reportId: number,
  behaviors: readonly Behavior[],
  at: string,
): CampaignDetail {
  return {
    ...detail,
    linked: detail.linked.map((entry) => {
      if (entry.report.id !== reportId) return entry;
      const have = new Set(entry.behaviors.map((behavior) => behavior.id));
      const added = behaviors
        .filter((behavior) => !have.has(behavior.id))
        .map((behavior) => ({ ...behavior, superseded: false, linked_at: at }));
      const all = [...entry.behaviors, ...added];
      return {
        ...entry,
        behaviors: [
          ...all.filter((behavior) => !behavior.superseded).sort((a, b) => a.ordinal - b.ordinal),
          ...all.filter((behavior) => behavior.superseded).sort((a, b) => a.ordinal - b.ordinal),
        ],
      };
    }),
  };
}
