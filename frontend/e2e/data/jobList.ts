// Jobs as `GET /jobs` and `GET /jobs/{id}` give them: the fifteen sample
// jobs of the canvas's Jobs artboard, with the reports and campaigns
// they work on, and a `Service` that holds them as a service does: a
// job that is cancelled is stored, a retry queues a NEW job, and what is
// read afterwards has both. Typed with the API types, so a fixture that
// does not match the API fails the type check.
import type { components } from "../../src/api/schema";
import type { Api, Call } from "../support/api";
import { refuse, reply } from "../support/api";
import { campaign } from "./campaigns";
import { report as detail } from "./report";
import { report as row } from "./reports";

type Schemas = components["schemas"];
export type Job = Schemas["JobOut"];
export type JobKind = Schemas["JobKind"];
export type JobState = Schemas["JobState"];
export type Summary = Schemas["ImportSummary"];
export type Report = Schemas["ReportDetail"];
export type ReportRow = Schemas["ReportSummary"];
export type ReportState = Schemas["ReportState"];
export type Campaign = Schemas["CampaignOut"];

/** The time of the page in these tests: just after the artboard's jobs. */
export const NOW = new Date("2026-11-11T14:40:00Z");

/** The fixed texts of `jobs/failures.py`, as the `error` column has them. */
export const ERRORS = {
  network: "network: A network request failed.",
  conversion_empty:
    "conversion_empty: The document has no text that could be extracted. A page built by JavaScript or a scanned PDF gives this result.",
  rate_limited: "rate_limited: A provider asked for requests to slow down.",
  timeout: "timeout: The job ran past its time limit and was stopped.",
  attack_already_imported: "attack_already_imported: That ATT&CK release is already imported.",
  model_refused: "model_refused: The model declined to answer.",
} as const;

const at = (time: string, day = "2026-11-11") => `${day}T${time}Z`;

export function job(id: number, kind: JobKind, state: JobState, more: Partial<Job> = {}): Job {
  return {
    id,
    kind,
    state,
    report_id: null,
    campaign_id: null,
    attack_version: null,
    import_summary: null,
    feed_item_id: null,
    attempts: 1,
    error: null,
    created_at: at("14:00:00"),
    run_after: at("14:00:00"),
    started_at: state === "queued" ? null : at("14:00:01"),
    heartbeat_at: null,
    finished_at: state === "queued" || state === "running" ? null : at("14:01:00"),
    ...more,
  };
}

/** The artboard's reports, by a short name. */
export const R = { kit: 61, edge: 60, untitled: 58, empty: 57, helpdesk: 55, supply: 52, oauth: 50 } as const;
/** The artboard's campaigns. */
const C = { december: 8, november: 7 } as const;

export const TITLES: Record<number, string | null> = {
  [R.kit]: "Phishing kit targets identity provider sign-in pages",
  [R.edge]: "Edge device access to utility networks",
  [R.untitled]: null,
  [R.empty]: null,
  [R.helpdesk]: "Help-desk impersonation leads to remote tool installs",
  [R.supply]: "Supply chain implant in build pipelines",
  [R.oauth]: "OAuth application abuse in mail tenants",
};

const STATES: Record<number, ReportState> = {
  [R.kit]: "enriching",
  [R.edge]: "capturing_figures",
  [R.untitled]: "ingesting",
  [R.empty]: "failed",
  [R.helpdesk]: "failed",
  [R.supply]: "ready",
  [R.oauth]: "ready",
};

const CAMPAIGNS: Campaign[] = [
  campaign(C.december, "December 2026 · Build pipeline implant"),
  campaign(C.november, "November 2026 · Mail tenant takeover"),
];

const SUM_403: Summary = {
  techniques: 890,
  entities_seeded: false,
  entities_created: null,
  entities_updated: null,
  aliases_added: null,
  aliases_removed: null,
  warnings_total: 1,
  warnings: ["entities not seeded: ATT&CK 20.1 is newer and already imported"],
};

export const SUM_402: Summary = {
  techniques: 898,
  entities_seeded: true,
  entities_created: 14,
  entities_updated: 163,
  aliases_added: 37,
  aliases_removed: 2,
  warnings_total: 4,
  warnings: [
    "alias 'Sample Alias A' is shared by Sample Group One, Sample Group Two; not added to Sample Group One",
    "alias 'Sample Alias A' is shared by Sample Group One, Sample Group Two; not added to Sample Group Two",
    "alias 'Sample Tool B' of Sample Tool A is the name of Sample Tool B; not added",
    "alias 'Sample Loader' of Sample Malware C is the name of Sample Loader; not added",
  ],
};

/** The artboard's jobs, newest first. */
export const JOBS: Job[] = [
  job(431, "extraction", "running", {
    report_id: R.kit,
    created_at: at("14:36:02"),
    run_after: at("14:36:02"),
    started_at: at("14:36:04"),
    heartbeat_at: at("14:39:49"),
  }),
  job(430, "attack_import", "queued", {
    attack_version: "19.0",
    attempts: 0,
    created_at: at("14:35:20"),
    run_after: at("14:35:20"),
  }),
  job(429, "ingest", "queued", {
    report_id: R.untitled,
    error: ERRORS.network,
    created_at: at("14:33:41"),
    run_after: at("14:40:25"),
    started_at: at("14:39:20"),
  }),
  job(428, "figure_capture", "running", {
    report_id: R.edge,
    created_at: at("14:31:08"),
    run_after: at("14:31:08"),
    started_at: at("14:31:10"),
    heartbeat_at: at("14:37:05"),
  }),
  job(427, "ingest", "failed", {
    report_id: R.empty,
    error: ERRORS.conversion_empty,
    created_at: at("14:20:15"),
    run_after: at("14:20:15"),
    started_at: at("14:20:16"),
    finished_at: at("14:20:31"),
  }),
  job(426, "technique_mapping", "failed", {
    report_id: R.supply,
    attempts: 3,
    error: ERRORS.rate_limited,
    created_at: at("13:48:00"),
    run_after: at("14:04:12"),
    started_at: at("14:04:13"),
    finished_at: at("14:04:40"),
  }),
  job(425, "attack_remap", "succeeded", {
    report_id: R.oauth,
    attack_version: "20.1",
    created_at: at("13:30:10"),
    run_after: at("13:30:10"),
    started_at: at("13:30:11"),
    finished_at: at("13:31:02"),
  }),
  job(424, "brief_draft", "failed", {
    campaign_id: C.december,
    error: ERRORS.model_refused,
    created_at: at("13:11:40"),
    run_after: at("13:11:40"),
    started_at: at("13:11:41"),
    finished_at: at("13:11:44"),
  }),
  job(423, "ingest", "failed", {
    report_id: R.untitled,
    attempts: 3,
    error: ERRORS.timeout,
    created_at: at("13:02:27"),
    run_after: at("13:20:44"),
    started_at: at("13:20:45"),
    finished_at: at("13:30:45"),
  }),
  job(422, "brief_draft", "succeeded", {
    campaign_id: C.november,
    created_at: at("12:51:09"),
    run_after: at("12:51:09"),
    started_at: at("12:51:10"),
    finished_at: at("12:53:37"),
  }),
  job(421, "extraction", "cancelled", {
    report_id: R.helpdesk,
    created_at: at("11:40:02"),
    run_after: at("11:40:02"),
    started_at: at("11:40:03"),
    finished_at: at("11:42:19"),
  }),
  job(420, "embedding_backfill", "succeeded", {
    created_at: at("10:15:30"),
    run_after: at("10:15:30"),
    started_at: at("10:15:31"),
    finished_at: at("10:15:52"),
  }),
  job(419, "attack_import", "failed", {
    attack_version: "18.1",
    error: ERRORS.attack_already_imported,
    created_at: at("09:02:11"),
    run_after: at("09:02:11"),
    started_at: at("09:02:12"),
    finished_at: at("09:02:25"),
  }),
  job(403, "attack_import", "succeeded", {
    attack_version: "19.1",
    import_summary: SUM_403,
    created_at: at("17:04:30", "2026-11-10"),
    run_after: at("17:04:30", "2026-11-10"),
    started_at: at("17:04:31", "2026-11-10"),
    finished_at: at("17:05:12", "2026-11-10"),
  }),
  job(402, "attack_import", "succeeded", {
    attack_version: "20.1",
    import_summary: SUM_402,
    created_at: at("16:41:02", "2026-11-10"),
    run_after: at("16:41:02", "2026-11-10"),
    started_at: at("16:41:03", "2026-11-10"),
    finished_at: at("16:42:20", "2026-11-10"),
  }),
];

/** The rows as the artboard draws them: id, kind, about, chip, when. */
export const DRAWN: [number, string, string, string, string][] = [
  [431, "Extraction", "Phishing kit targets identity provider sign-in pages", "running", "started 14:36"],
  [430, "ATT&CK import", "ATT&CK 19.0", "queued", "created 14:35"],
  [429, "Ingest", "Report 58, no title yet", "waiting to retry", "not before 14:40"],
  [428, "Figure capture", "Edge device access to utility networks", "running", "started 14:31"],
  [427, "Ingest", "Report 57, no title yet", "failed", "finished 14:20"],
  [426, "Technique mapping", "Supply chain implant in build pipelines", "failed", "finished 14:04"],
  [425, "ATT&CK remap", "OAuth application abuse in mail tenants · ATT&CK 20.1", "succeeded", "finished 13:31"],
  [424, "Brief drafting", "December 2026 · Build pipeline implant", "failed", "finished 13:11"],
  [423, "Ingest", "Report 58, no title yet", "failed", "finished 13:30"],
  [422, "Brief drafting", "November 2026 · Mail tenant takeover", "succeeded", "finished 12:53"],
  [421, "Extraction", "Help-desk impersonation leads to remote tool installs", "cancelled", "stopped 11:42"],
  [420, "Embedding backfill", "no report", "succeeded", "finished 10:15"],
  [419, "ATT&CK import", "ATT&CK 18.1", "failed", "finished 09:02"],
  [403, "ATT&CK import", "ATT&CK 19.1 · 1 warning", "succeeded", "finished 17:05"],
  [402, "ATT&CK import", "ATT&CK 20.1 · 4 warnings", "succeeded", "finished 16:42"],
];

const copy = <T,>(value: T): T => structuredClone(value);

/** The service's words for what it refuses. */
const FINISHED = "The job has already finished.";
const NOT_RETRYABLE = "Only a failed or cancelled job can be retried.";
const NEWER = "The report has a newer job; retry that one.";

export type Held = { title: string | null; state: ReportState };

export class Service {
  jobs = new Map<number, Job>();
  reports = new Map<number, Held>();
  campaigns: Campaign[];
  /** The time a cancelled or new job carries. */
  stamp = NOW.toISOString();

  constructor(given: { jobs?: Job[]; reports?: Record<number, Held>; campaigns?: Campaign[] } = {}) {
    for (const one of given.jobs ?? JOBS) this.jobs.set(one.id, copy(one));
    const reports =
      given.reports ??
      Object.fromEntries(
        Object.keys(TITLES).map((id) => [id, { title: TITLES[Number(id)]!, state: STATES[Number(id)]! }]),
      );
    for (const [id, held] of Object.entries(reports)) this.reports.set(Number(id), { ...held });
    this.campaigns = copy(given.campaigns ?? CAMPAIGNS);
  }

  /** Puts a job in, or changes one. */
  set(one: Job): Job {
    this.jobs.set(one.id, copy(one));
    return one;
  }

  change(id: number, more: Partial<Job>): Job {
    const next = { ...this.jobs.get(id)!, ...more };
    this.jobs.set(id, next);
    return next;
  }

  private latest(reportId: number): Job | null {
    const of = [...this.jobs.values()].filter((one) => one.report_id === reportId);
    return of.length === 0 ? null : of.reduce((a, b) => (a.id > b.id ? a : b));
  }

  /** `GET /jobs`: newest first. */
  list(query: Call["query"] = {}): Job[] {
    const state = query["state"]?.[0];
    const kind = query["kind"]?.[0];
    const report = query["report_id"]?.[0];
    const limit = Number(query["limit"]?.[0] ?? 50);
    return [...this.jobs.values()]
      .filter((one) => state === undefined || one.state === state)
      .filter((one) => kind === undefined || one.kind === kind)
      .filter((one) => report === undefined || one.report_id === Number(report))
      .sort((a, b) => b.id - a.id)
      .slice(0, limit)
      .map(copy);
  }

  /** `GET /reports/{id}`, or null. */
  report(id: number): Report | null {
    const held = this.reports.get(id);
    if (held === undefined) return null;
    const latest = this.latest(id);
    return detail({
      id,
      title: held.title,
      state: held.state,
      latest_job:
        latest === null
          ? null
          : { id: latest.id, kind: latest.kind, state: latest.state, error: latest.error },
    });
  }

  /** `GET /reports`: the rows beside the jobs. */
  rows(): ReportRow[] {
    return [...this.reports.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([id, held]) => row(id, { title: held.title, state: held.state }));
  }

  /** `POST /jobs/{id}/cancel`: the job, the service's refusal, or null. */
  cancel(id: number): Job | string | null {
    const one = this.jobs.get(id);
    if (one === undefined) return null;
    if (one.state === "cancelled") return copy(one);
    if (one.state !== "queued" && one.state !== "running") return FINISHED;
    one.state = "cancelled";
    one.finished_at = this.stamp;
    const held = one.report_id !== null ? this.reports.get(one.report_id) : undefined;
    if (held !== undefined && held.state !== "ready") held.state = "failed";
    return copy(one);
  }

  /** `POST /jobs/{id}/retry`: the NEW job, the service's refusal, or null. */
  retry(id: number): Job | string | null {
    const old = this.jobs.get(id);
    if (old === undefined) return null;
    if (old.state !== "failed" && old.state !== "cancelled") return NOT_RETRYABLE;
    if (old.report_id !== null) {
      const latest = this.latest(old.report_id)!;
      if (latest.id !== old.id) return NEWER;
      const held = this.reports.get(old.report_id);
      if (held !== undefined && held.state === "failed") {
        held.state =
          old.kind === "ingest"
            ? "ingesting"
            : old.kind === "figure_capture"
              ? "capturing_figures"
              : "enriching";
      }
    }
    const next = Math.max(...this.jobs.keys()) + 1;
    return this.set(
      job(next, old.kind, "queued", {
        report_id: old.report_id,
        campaign_id: old.campaign_id,
        attack_version: old.attack_version,
        attempts: 0,
        created_at: this.stamp,
        run_after: this.stamp,
      }),
    );
  }
}

const notFound = (what = "Job") => refuse(404, "not_found", `${what} not found.`);
const refused = (message: string) => refuse(409, "conflict", message);

const numbered = (call: Call, name: string) => Number(call.params[name]);

/** Answers everything Jobs reads and writes, from `service`. */
export function answerJobs(api: Api, service: Service = new Service()): Service {
  api.answer("get", "/jobs", (call) => service.list(call.query));
  api.answer("get", "/jobs/{job_id}", (call) => {
    const one = service.jobs.get(numbered(call, "job_id"));
    return one === undefined ? notFound() : copy(one);
  });
  api.answer("get", "/reports", () => service.rows());
  api.answer("get", "/campaigns", () => copy(service.campaigns));
  api.answer("get", "/reports/{report_id}", (call) => service.report(numbered(call, "report_id")) ?? notFound("Report"));
  api.answer("post", "/jobs/{job_id}/cancel", (call) => {
    const answer = service.cancel(numbered(call, "job_id"));
    if (answer === null) return notFound();
    return typeof answer === "string" ? refused(answer) : answer;
  });
  api.answer("post", "/jobs/{job_id}/retry", (call) => {
    const answer = service.retry(numbered(call, "job_id"));
    if (answer === null) return notFound();
    return typeof answer === "string" ? refused(answer) : reply(answer, 202);
  });
  return service;
}
