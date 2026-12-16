// The words of the Jobs page (the canvas's Jobs artboard), what its
// address holds and the request of its list. Pure: no React, no clock of
// its own. Every time is written in UTC, as the page says ("Times are
// UTC."), whatever the browser's time zone.
import { reportChip } from "../components/chips";
import { countOf, formatCount } from "../components/formats";
import { rowId } from "../report/address";
import type { components } from "../api/schema";

type Schemas = components["schemas"];
export type Job = Schemas["JobOut"];
export type JobKind = Schemas["JobKind"];
export type JobState = Schemas["JobState"];
export type ReportState = Schemas["ReportState"];
export type Summary = Schemas["ImportSummary"];

/** What the page knows of a job's report: read, gone, or not read. */
export type OfReport =
  | { title: string | null; state: ReportState; latest_job: { id: number } | null }
  | null
  | undefined;

/** As many jobs as one request lists. */
export const LIST_LIMIT = 200;

// The address.

export type Filter = JobState | "all";

/** The State filter, in the artboard's order. */
export const FILTERS: readonly Filter[] = [
  "all",
  "queued",
  "running",
  "failed",
  "succeeded",
  "cancelled",
];

export const FILTER_LABEL: Record<Filter, string> = {
  all: "All",
  queued: "Queued",
  running: "Running",
  failed: "Failed",
  succeeded: "Succeeded",
  cancelled: "Cancelled",
};

/** What the address holds: the two filters (the state, and the one kind
    of job listed, null for every kind), the job shown, and the report
    whose jobs alone are listed. */
export type Open = {
  state: Filter;
  kind: JobKind | null;
  job: number | null;
  report: number | null;
};

/** Which list the address asks for: the filters and the report. */
export type Listing = Pick<Open, "state" | "kind" | "report">;

const isState = (text: string | null): text is JobState =>
  text !== null && text !== "all" && (FILTERS as readonly string[]).includes(text);

const isKind = (text: string | null): text is JobKind =>
  text !== null && Object.hasOwn(KIND, text);

/** Reads the address. A value the service would refuse is dropped. */
export function readOpen(params: URLSearchParams): Open {
  const state = params.get("state");
  const kind = params.get("kind");
  return {
    state: isState(state) ? state : "all",
    kind: isKind(kind) ? kind : null,
    job: rowId(params.get("job") ?? ""),
    report: rowId(params.get("report") ?? ""),
  };
}

/** Writes it, keeping whatever else the address carries. */
export function writeOpen(open: Open, before: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(before);
  next.delete("state");
  next.delete("kind");
  next.delete("job");
  next.delete("report");
  if (open.state !== "all") next.set("state", open.state);
  if (open.kind !== null) next.set("kind", open.kind);
  if (open.report !== null) next.set("report", String(open.report));
  if (open.job !== null) next.set("job", String(open.job));
  return next;
}

/** The address of a job among the jobs listed now. */
export function jobAddress(id: number, open: Listing): string {
  return `/jobs?${writeOpen({ ...open, job: id }, new URLSearchParams()).toString()}`;
}

/** The address of the list with another filter, or without one. */
export function listAddress(open: Listing): string {
  const query = writeOpen({ ...open, job: null }, new URLSearchParams()).toString();
  return query === "" ? "/jobs" : `/jobs?${query}`;
}

/** The query of `GET /jobs` for what the address asks for. */
export function listQuery(open: Listing): {
  limit: number;
  state?: JobState;
  kind?: JobKind;
  report_id?: number;
} {
  return {
    limit: LIST_LIMIT,
    ...(open.state !== "all" ? { state: open.state } : {}),
    ...(open.kind !== null ? { kind: open.kind } : {}),
    ...(open.report !== null ? { report_id: open.report } : {}),
  };
}

/** Which list an answer is of. */
export function listKey(open: Listing): string {
  return `${open.state}|${open.kind ?? ""}|${open.report ?? ""}`;
}

// Times, in UTC.

const two = (value: number) => String(value).padStart(2, "0");

function instant(value: string | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

const day = (date: Date) =>
  `${date.getUTCFullYear()}-${two(date.getUTCMonth() + 1)}-${two(date.getUTCDate())}`;

/** `14:36`, in UTC. Nothing readable is "". */
export function utcTime(value: string | null | undefined): string {
  const date = instant(value);
  return date === null ? "" : `${two(date.getUTCHours())}:${two(date.getUTCMinutes())}`;
}

/** `2026-11-10 16:42`, in UTC. */
export function utcMinute(value: string | null | undefined): string {
  const date = instant(value);
  return date === null ? "" : `${day(date)} ${utcTime(value)}`;
}

/** `2026-11-11 14:36:02`, in UTC. */
export function utcSecond(value: string | null | undefined): string {
  const date = instant(value);
  return date === null ? "" : `${utcMinute(value)}:${two(date.getUTCSeconds())}`;
}

// A job.

/** What each kind is called, and what it does. */
export const KIND: Record<JobKind, readonly [string, string]> = {
  ingest: ["Ingest", "Downloads the document, keeps a snapshot and converts it to text for review."],
  figure_capture: [
    "Figure capture",
    "Finds the images the confirmed text refers to, downloads them and normalizes them for selection.",
  ],
  figure_enrichment: [
    "Figure enrichment",
    "Describes and transcribes each figure the operator selected.",
  ],
  extraction: [
    "Extraction",
    "Reads the confirmed text and its figures and produces behaviors with cited lines.",
  ],
  normalization: [
    "Normalization",
    "Stores behaviors, technical details and entity mentions as rows.",
  ],
  technique_mapping: [
    "Technique mapping",
    "Maps behaviors to techniques of the current ATT&CK release.",
  ],
  attribution: [
    "Attribution",
    "Has a model say which actor and which tools each behavior belongs to.",
  ],
  targeting: [
    "Targeting",
    "Has a model read the report for the sectors, countries and regions it says were attacked.",
  ],
  entity_resolution: [
    "Entity resolution",
    "Links names that match an alias exactly; the rest go to the review queue.",
  ],
  quality_scoring: ["Quality scoring", "Scores the report."],
  indexing: ["Indexing", "Builds the search index entries and embeddings for the report."],
  // Not on the artboard: the kind exists and no stage queues it.
  duplicate_detection: [
    "Duplicate detection",
    "Compares the report with the others for the same content.",
  ],
  brief_draft: [
    "Brief drafting",
    "Drafts a new brief version for a campaign from its linked behaviors.",
  ],
  embedding_backfill: [
    "Embedding backfill",
    "Embeds what ready reports lack under the embedding model now configured, 20 reports to a job. A full job queues the next.",
  ],
  attack_import: [
    "ATT&CK import",
    "Downloads one Enterprise ATT&CK release and stores its techniques.",
  ],
  attack_remap: [
    "ATT&CK remap",
    "Carries the technique mappings of one ready report over to a newer ATT&CK release, without a model.",
  ],
  feed_poll: [
    "Feed poll",
    "Downloads one feed and stores the entries it has not seen before.",
  ],
  feed_triage: [
    "Feed triage",
    "Fetches one article of a feed and has a model judge it against the scope. An article in scope becomes a report.",
  ],
  name_decision: [
    "Name decision",
    "Asks a model what each waiting name of one ready report is: an entity there is, a new one, or none.",
  ],
};

export const active = (job: Pick<Job, "state">) =>
  job.state === "queued" || job.state === "running";

const failed = (job: Pick<Job, "error">) => job.error !== null && job.error !== "";

/** A job's failure as the service writes it, `code: message`: the code
    and the message, or the whole text as the message when it has none. */
export function splitError(error: string): { code: string | null; text: string } {
  const found = /^([a-z][a-z0-9_]*): ([\s\S]+)$/.exec(error);
  return found === null ? { code: null, text: error } : { code: found[1]!, text: found[2]! };
}

/** The failures the worker tries again by itself until the attempts run
    out (`jobs/failures.py`, the worker and the handlers). `fetch_status`
    is left out: some of its answers are tried again and some are not. */
const TRIED_AGAIN = new Set([
  "network",
  "rate_limited",
  "database",
  "timeout",
  "worker_lost",
  "worker_crashed",
  "fetch_failed",
  "model_output_invalid",
  "model_changed",
  "brief_indicator",
]);
const MIXED = new Set(["fetch_status"]);

export type Failure = { head: string; code: string | null; text: string; note: string };

/** "Why it failed", or the latest failure of a job that waits to be
    tried again; null for a job with no failure. */
export function failure(job: Pick<Job, "state" | "error">): Failure | null {
  if (!failed(job)) return null;
  const { code, text } = splitError(job.error!);
  if (job.state === "queued") {
    return {
      head: "Latest failure, will be tried again",
      code,
      text,
      note: "This kind of failure usually passes. The wait doubles after each attempt, up to 15 minutes.",
    };
  }
  if (job.state !== "failed") return { head: "Latest failure", code, text, note: "" };
  return {
    head: "Why it failed",
    code,
    text,
    note:
      code === null || MIXED.has(code)
        ? ""
        : TRIED_AGAIN.has(code)
          ? "It was retried automatically until its attempts ran out."
          : "This kind of failure is not retried automatically.",
  };
}

/** How long a running job may go without a heartbeat before the page
    says so (design 6.9: the lease). */
const LEASE_MS = 90_000;

/** True for a running job whose worker last reported more than 90
    seconds before `now`. */
export function isStale(job: Pick<Job, "state" | "heartbeat_at">, now: number): boolean {
  if (job.state !== "running") return false;
  const beat = instant(job.heartbeat_at);
  return beat !== null && now - beat.getTime() > LEASE_MS;
}

export const STALE =
  "No heartbeat for more than 90 seconds. Another worker may take this job over; if its attempts are used up it fails instead.";

/** What a report is called where a job names it: its title; "Report 58,
    no title yet" when it has none; "Report 58" when it was not read. */
export function reportName(id: number, title: string | null | undefined): string {
  if (title === undefined) return `Report ${id}`;
  return title === null || title === "" ? `Report ${id}, no title yet` : title;
}

export type Names = {
  /** The titles of the reports read, by ID. */
  reports: ReadonlyMap<number, string | null>;
  /** The names of the campaigns read, by ID. */
  campaigns: ReadonlyMap<number, string>;
};

function campaignName(id: number, names: Names): string {
  return names.campaigns.get(id) ?? `Campaign ${id}`;
}

const warningsOf = (total: number) => countOf(total, "warning");

/** What a job is about, in its row. */
export function rowAbout(job: Job, names: Names): string {
  if (job.report_id !== null) {
    const name = reportName(job.report_id, names.reports.get(job.report_id));
    return job.kind === "attack_remap" && job.attack_version !== null
      ? `${name} · ATT&CK ${job.attack_version}`
      : name;
  }
  if (job.campaign_id !== null) return campaignName(job.campaign_id, names);
  if (job.attack_version !== null) {
    const total =
      job.state === "succeeded" && job.import_summary !== null
        ? job.import_summary.warnings_total
        : 0;
    return `ATT&CK ${job.attack_version}${total > 0 ? ` · ${warningsOf(total)}` : ""}`;
  }
  return "no report";
}

/** When, in its row: "created 14:35", "not before 14:40", "started
    14:36", "finished 14:20", "stopped 11:42". */
export function rowWhen(job: Job): string {
  if (job.state === "queued") {
    return failed(job) ? `not before ${utcTime(job.run_after)}` : `created ${utcTime(job.created_at)}`;
  }
  if (job.state === "running") return `started ${utcTime(job.started_at ?? job.created_at)}`;
  const at = utcTime(job.finished_at);
  if (at === "") return "";
  return `${job.state === "cancelled" ? "stopped" : "finished"} ${at}`;
}

/** The Kind filter: what stands for every kind, and each kind in the
    order of `KIND`, which is the order the work is done in. */
export const EVERY_KIND = "All kinds";
export const KINDS = Object.keys(KIND) as JobKind[];

/** The heading over the list. */
export function listLabel(open: Listing): string {
  const of = open.report !== null ? ` of report ${open.report}` : "";
  const kind = open.kind !== null ? ` · ${KIND[open.kind][0]}` : "";
  return `${FILTER_LABEL[open.state]} jobs${of}${kind}`;
}

/** What stands in the list when it has no row. */
export function noRows(open: Listing): string {
  const job = open.kind !== null ? "job of this kind" : "job";
  if (open.state === "all") {
    return open.report !== null
      ? `Report ${open.report} has no ${job}.`
      : `No ${job} has been queued yet.`;
  }
  return open.report !== null
    ? `No ${job} of report ${open.report} is ${open.state} right now.`
    : `No ${job} is ${open.state} right now.`;
}

/** The number on the pressed filter: the rows listed, "200+" for a full
    list. No answer counts the jobs of a state. */
export function listedCount(rows: number): string {
  return rows >= LIST_LIMIT ? `${formatCount(LIST_LIMIT)}+` : formatCount(rows);
}

export const LIST_NOTE = "Newest first. A job is deleted together with its report.";
export const FULL_NOTE = `The newest ${LIST_LIMIT} are listed.`;

/** The job that is newer than this one for its report, or null. */
export function newerJob(job: Pick<Job, "id">, report: OfReport): number | null {
  const latest = report?.latest_job ?? null;
  return latest !== null && latest.id > job.id ? latest.id : null;
}

const stateWords = (state: ReportState) => reportChip(state).label;

/** The line under the report's title. */
export function reportNote(job: Job, report: OfReport): string {
  if (job.report_id === null) return "";
  if (report === undefined) return "";
  if (report === null) return "The report was not found. It may have been deleted.";
  const state = stateWords(report.state);
  if (active(job)) {
    return `Report state: ${state}. It can have no other job while this one is queued or running.`;
  }
  if (job.state === "succeeded") return `Report state: ${state}.`;
  if (report.state === "ready") return "Report state: ready. It keeps its previous evidence.";
  const newer = newerJob(job, report);
  if (newer !== null) {
    return `Report state: ${state}. Job #${newer} is the newer job for this report.`;
  }
  if (report.state === "failed") {
    return "Report state: failed. It stays failed until this job is retried.";
  }
  return `Report state: ${state}.`;
}

/** The state a retried job puts its failed report back in, where the
    artboard names it. */
const RUNS_IN: Partial<Record<JobKind, string>> = {
  ingest: "ingesting",
  figure_capture: "capturing figures",
};

export type Actions = {
  canCancel: boolean;
  canRetry: boolean;
  /** "Retry as a new job" is drawn and cannot be pressed. */
  retryBlocked: boolean;
  note: string;
};

/** What can be done with a job, and the line under the buttons.
    `retriedAs` is the job a retry on this page queued for it. */
export function actions(job: Job, report: OfReport, retriedAs: number | null = null): Actions {
  if (job.state === "succeeded") {
    return {
      canCancel: false,
      canRetry: false,
      retryBlocked: false,
      note: "Nothing to do. A finished job cannot be cancelled or retried.",
    };
  }
  const has = job.report_id !== null;
  const known = report !== undefined && report !== null;
  const ready = known && report.state === "ready";
  if (active(job)) {
    return {
      canCancel: true,
      canRetry: false,
      retryBlocked: false,
      note:
        has && known && !ready
          ? "Cancelling marks the report as failed until the job is retried."
          : has && ready
            ? "Cancelling leaves the report ready with its previous evidence."
            : "Cancelling stops this job. It can be retried later.",
    };
  }
  const newer = newerJob(job, report) ?? retriedAs;
  if (newer !== null) {
    return {
      canCancel: false,
      canRetry: false,
      retryBlocked: true,
      note: has
        ? `Only the newest job of a report can be retried. Open job #${newer} instead.`
        : `This job was retried as job #${newer}. Open job #${newer} instead.`,
    };
  }
  const returns = has && known && !ready ? RUNS_IN[job.kind] : undefined;
  return {
    canCancel: false,
    canRetry: true,
    retryBlocked: false,
    note:
      "Retry queues a new job of the same kind with the same inputs. This one stays in the list as history." +
      (returns !== undefined ? ` The report returns to "${returns}".` : ""),
  };
}

/** In the cancel dialog: what cancelling does to the job's report. */
export function cancelEffect(job: Job, report: OfReport): string {
  if (job.report_id === null) return "This job works on no report, so nothing else changes.";
  if (report === undefined || report === null) {
    return "A report that was waiting on this job becomes failed and waits for a retry.";
  }
  const name = reportName(job.report_id, report.title);
  return report.state === "ready"
    ? `The report "${name}" stays ready with its previous evidence.`
    : `The report "${name}" becomes failed and waits for a retry.`;
}

export const CANCEL_NOTE =
  "A job that is already running may work for a few seconds more, but nothing it produces is stored. You can retry a cancelled job later.";

/** In the cancel dialog, in place of its button, once the job has ended. */
export const NOT_ACTIVE = "This job is no longer queued or running, so there is nothing to cancel.";

export type Fact = { k: string; v: string; note: string };

/** "Progress": what the job carries, each with its note. */
export function facts(job: Job, names: Names, now: number): Fact[] {
  const list: Fact[] = [];
  if (job.campaign_id !== null) {
    list.push({
      k: "Campaign",
      v: campaignName(job.campaign_id, names),
      note: "the campaign the brief is drafted for",
    });
  }
  if (job.attack_version !== null) {
    list.push({
      k: "ATT&CK release",
      v: job.attack_version,
      note:
        job.kind === "attack_remap"
          ? "the release mappings were carried over to"
          : "the release to import",
    });
  }
  list.push({ k: "Created", v: utcSecond(job.created_at), note: "" });
  if (job.state === "queued") {
    list.push({
      k: "Not started before",
      v: utcSecond(job.run_after),
      note: failed(job) ? "the wait before the next attempt" : "",
    });
  }
  if (job.started_at !== null) {
    list.push({
      k: job.attempts > 1 || job.state === "queued" ? "Latest attempt started" : "Started",
      v: utcSecond(job.started_at),
      note: "",
    });
  }
  if (job.state === "running" && job.heartbeat_at !== null) {
    list.push({
      k: "Last heartbeat",
      v: utcSecond(job.heartbeat_at),
      note: isStale(job, now) ? "more than 90 seconds ago" : "workers report every 15 seconds",
    });
  }
  if (job.finished_at !== null) {
    list.push({
      k: job.state === "cancelled" ? "Cancelled" : "Finished",
      v: utcSecond(job.finished_at),
      note: "",
    });
  }
  list.push({
    k: "Attempts started",
    v: formatCount(job.attempts),
    note:
      job.state === "queued" && !failed(job)
        ? "not picked up by a worker yet"
        : job.state === "running"
          ? "the current one included"
          : "",
  });
  return list;
}

export type Stored = {
  notice: string;
  facts: Fact[];
  warnHead: string;
  warnings: string[];
  /** "The first 100 of 240. …", or "". */
  more: string;
};

/** "What the import stored": for an import that succeeded, else null. */
export function stored(job: Job): Stored | null {
  const sum = job.state === "succeeded" ? job.import_summary : null;
  if (sum === null) return null;
  const list: Fact[] = [
    {
      k: "Techniques",
      v: formatCount(sum.techniques),
      note: `stored for ATT&CK ${job.attack_version ?? ""}`.trim(),
    },
  ];
  if (sum.entities_seeded) {
    list.push({
      k: "Entities",
      v: `${formatCount(sum.entities_created ?? 0)} created · ${formatCount(sum.entities_updated ?? 0)} updated`,
      note: "actors, tools and malware from the release",
    });
    list.push({
      k: "Aliases",
      v: `${formatCount(sum.aliases_added ?? 0)} added · ${formatCount(sum.aliases_removed ?? 0)} removed`,
      note: "",
    });
  } else {
    list.push({
      k: "Entities",
      v: "not seeded",
      note: "entities come from the newest release only, so this import left them as they were",
    });
  }
  const total = sum.warnings_total;
  return {
    notice: total > 0 ? `This import succeeded with ${warningsOf(total)}.` : "",
    facts: list,
    warnHead: `Warnings · ${formatCount(total)}`,
    warnings: sum.warnings,
    more:
      total > sum.warnings.length
        ? `The first ${formatCount(sum.warnings.length)} of ${formatCount(total)}. The service returns no more than 100.`
        : "",
  };
}

export const WARNINGS_LEAD =
  "The import succeeded, and left these out or changed them. Each line is the service's own text and names an entity or an alias.";
export const NO_WARNINGS = "None. Nothing was skipped or changed.";
export const NO_REPORT = "None. This kind of job works on no single report.";

/** What changes in the list between two reads that the titles beside
    the jobs may have changed with: the newest report named, and how many
    rows are under way. */
export function namesSignature(rows: readonly Job[]): string {
  let newest = 0;
  let campaign = 0;
  let under = 0;
  for (const row of rows) {
    if (row.report_id !== null && row.report_id > newest) newest = row.report_id;
    if (row.campaign_id !== null && row.campaign_id > campaign) campaign = row.campaign_id;
    if (active(row)) under += 1;
  }
  return `${newest}:${campaign}:${under}`;
}
