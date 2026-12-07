// The ATT&CK releases page's data as the API gives it: the four sample
// releases of the canvas's AttackReleases artboard in its three
// `mappingsState` states, the import jobs of two of them, the reports
// with mappings to check, and a `Service` that holds them as a service
// does: an import queues a job, "make current" moves the flag, and a
// remap queues one job for each eligible report. Typed with the API
// types, so a fixture that does not match the API fails the type check.
import type { components } from "../../src/api/schema";
import type { Api, Call } from "../support/api";
import { refuse, reply } from "../support/api";
import { job, JOBS, type Job } from "./jobList";
import { report } from "./reports";

type Schemas = components["schemas"];
export type Release = Schemas["AttackVersionOut"];
export type Remap = Schemas["RemapOut"];
export type ReportRow = Schemas["ReportSummary"];
export type ImportBody = Schemas["ImportPayload"];

/** The time of the page in these tests. */
export const NOW = new Date("2026-11-11T14:40:00Z");

/** The artboard's `mappingsState`. */
export type Mappings = "all on 18.1" | "18.1 is behind 20.1" | "remapped to 20.1";

export function release(version: string, more: Partial<Release> = {}): Release {
  return {
    version,
    released_on: "2026-11-04",
    imported_at: "2026-11-10T16:42:20Z",
    import_job_id: null,
    is_current: false,
    techniques: 898,
    reports: 0,
    ...more,
  };
}

/** The artboard's four releases, newest version first. */
export function releases(mode: Mappings = "all on 18.1"): Release[] {
  const current = mode === "all on 18.1" ? "18.1" : "20.1";
  const on = mode === "remapped to 20.1" ? "20.1" : "18.1";
  const of = (version: string, more: Partial<Release>) =>
    release(version, {
      ...more,
      is_current: version === current,
      reports: version === on ? 214 : 0,
    });
  return [
    of("20.1", { released_on: "2026-11-04", techniques: 898, imported_at: "2026-11-10T16:42:20Z", import_job_id: 402 }),
    of("19.1", { released_on: "2026-05-06", techniques: 890, imported_at: "2026-11-10T17:05:12Z", import_job_id: 403 }),
    of("18.1", { released_on: "2025-11-18", techniques: 882, imported_at: "2026-11-09T11:05:40Z" }),
    of("16.1", { released_on: "2024-11-12", techniques: 844, imported_at: "2026-11-09T10:58:03Z" }),
  ];
}

/** The rows as the artboard draws them, cell by cell, but for "Reports
    mapped" and the last cell, which depend on the state. */
export const DRAWN: Record<string, string[]> = {
  "20.1": ["2026-11-04", "898", "2026-11-10 16:42", "#402", "4 warnings", "Not loaded"],
  "19.1": ["2026-05-06", "890", "2026-11-10 17:05", "#403", "1 warning · entities not seeded", "Not loaded"],
  "18.1": ["2025-11-18", "882", "2026-11-09 11:05", "none, admin command", "not kept: no import job", "Not loaded"],
  "16.1": ["2024-11-12", "844", "2026-11-09 10:58", "none, admin command", "not kept: no import job", "Loaded"],
};

/** The artboard's reports with mappings to check, and five more: nine. */
export const TO_CHECK: ReportRow[] = [
  report(214, { title: "Supply chain implant in build pipelines", publisher: "Sample Publisher Five", published_on: "2026-10-22" }),
  report(209, { title: "Remote management tools in help desk fraud", publisher: "Sample Publisher Two", published_on: "2026-09-30" }),
  report(201, { title: "Mail rule persistence after tenant takeover", publisher: "Sample Publisher One", published_on: "2026-09-12" }),
  report(197, { title: "Loader campaign against logistics firms", publisher: "Sample Publisher Four", published_on: "2026-08-19" }),
  report(190, { title: "Token theft from developer workstations", publisher: "Sample Publisher Three", published_on: "2026-08-02" }),
  report(183, { title: "Driver abuse to stop endpoint agents", publisher: "Sample Publisher One", published_on: "2026-07-21" }),
  report(176, { title: "Consent phishing against finance teams", publisher: "Sample Publisher Two", published_on: "2026-07-03" }),
  report(170, { title: "Ransomware affiliates and edge appliances", publisher: "Sample Publisher Six", published_on: "2026-06-18" }),
  report(162, { title: "Untitled advisory", publisher: null, published_on: null }),
];

/** The service's words for what it refuses. */
export const IMPORTED = "That ATT&CK release is already imported.";
export const QUEUED = "An import of that ATT&CK release is already queued.";
export const NO_CURRENT = "No ATT&CK release is current.";

const copy = <T,>(value: T): T => structuredClone(value);

export class Service {
  releases: Release[];
  jobs = new Map<number, Job>();
  toCheck: ReportRow[];
  /** The reports a remap would queue, and those it would leave out as busy. */
  eligible: number[] = [];
  busy: number[] = [];
  private next = 432;

  constructor(
    given: { mode?: Mappings; releases?: Release[]; jobs?: Job[]; toCheck?: ReportRow[] } = {},
  ) {
    const mode = given.mode ?? "all on 18.1";
    this.releases = copy(given.releases ?? releases(mode));
    for (const one of given.jobs ?? JOBS.filter((each) => each.id === 402 || each.id === 403)) {
      this.jobs.set(one.id, copy(one));
    }
    this.toCheck = copy(given.toCheck ?? (mode === "remapped to 20.1" ? TO_CHECK : []));
  }

  get current(): Release | undefined {
    return this.releases.find((one) => one.is_current);
  }

  change(id: number, more: Partial<Job>): Job {
    const next = { ...this.jobs.get(id)!, ...more };
    this.jobs.set(id, next);
    return next;
  }

  /** `GET /jobs`: newest first, by kind and state. */
  list(query: Call["query"]): Job[] {
    const state = query["state"]?.[0];
    const kind = query["kind"]?.[0];
    const limit = Number(query["limit"]?.[0] ?? 50);
    return [...this.jobs.values()]
      .filter((one) => state === undefined || one.state === state)
      .filter((one) => kind === undefined || one.kind === kind)
      .sort((a, b) => b.id - a.id)
      .slice(0, limit)
      .map(copy);
  }

  /** `POST /attack/imports`: the queued job, or the service's refusal. */
  import(body: ImportBody): Job | string {
    if (this.releases.some((one) => one.version === body.version)) return IMPORTED;
    const under = [...this.jobs.values()].some(
      (one) =>
        one.kind === "attack_import" &&
        one.attack_version === body.version &&
        (one.state === "queued" || one.state === "running"),
    );
    if (under) return QUEUED;
    const made = job(this.next++, "attack_import", "queued", {
      attack_version: body.version,
      attempts: 0,
      created_at: NOW.toISOString(),
      run_after: NOW.toISOString(),
    });
    this.jobs.set(made.id, made);
    return copy(made);
  }

  /** The worker ends an import: the release is in the list. */
  finishImport(id: number, more: Partial<Release> = {}, makeCurrent = false): void {
    const one = this.jobs.get(id)!;
    this.change(id, {
      state: "succeeded",
      attempts: 1,
      started_at: NOW.toISOString(),
      finished_at: NOW.toISOString(),
      import_summary: {
        techniques: 894,
        entities_seeded: false,
        entities_created: null,
        entities_updated: null,
        aliases_added: null,
        aliases_removed: null,
        warnings_total: 1,
        warnings: ["entities not seeded: ATT&CK 20.1 is newer and already imported"],
      },
    });
    if (makeCurrent) for (const each of this.releases) each.is_current = false;
    this.releases.push(
      release(one.attack_version!, {
        released_on: "2026-07-14",
        techniques: 894,
        imported_at: NOW.toISOString(),
        import_job_id: id,
        is_current: makeCurrent,
        ...more,
      }),
    );
    const key = (version: string) => {
      const [major, minor] = version.split(".");
      return Number(major) * 10_000 + Number(minor);
    };
    this.releases.sort((a, b) => key(b.version) - key(a.version));
  }

  /** `POST /attack/versions/{version}/current`, or null. */
  makeCurrent(version: string): Release | null {
    const one = this.releases.find((each) => each.version === version);
    if (one === undefined) return null;
    for (const each of this.releases) each.is_current = each === one;
    return copy(one);
  }

  /** `POST /attack/remaps`, or the service's refusal. */
  remap(): Remap | string {
    const current = this.current;
    if (current === undefined) return NO_CURRENT;
    const queued = this.eligible.map((reportId) => {
      const made = job(this.next++, "attack_remap", "queued", {
        report_id: reportId,
        attack_version: current.version,
        attempts: 0,
      });
      this.jobs.set(made.id, made);
      return { report_id: reportId, job_id: made.id };
    });
    this.eligible = [];
    return { attack_version: current.version, queued, busy: [...this.busy] };
  }

  remapJobs(): Job[] {
    return [...this.jobs.values()].filter((one) => one.kind === "attack_remap");
  }

  /** The worker ends every remap job: the reports are on the current release. */
  finishRemap(): void {
    for (const one of this.remapJobs()) this.change(one.id, { state: "succeeded" });
    const current = this.current!;
    for (const each of this.releases) {
      if (each !== current) {
        current.reports += each.reports;
        each.reports = 0;
      }
    }
  }
}

const notFound = (what: string) => refuse(404, "not_found", `${what} not found.`);
const refused = (message: string) => refuse(409, "conflict", message);

/** Answers everything the ATT&CK releases page reads and writes, from `service`. */
export function answerAttack(api: Api, service: Service = new Service()): Service {
  api.answer("get", "/attack/versions", () => copy(service.releases));
  api.answer("get", "/jobs", (call) => service.list(call.query));
  api.answer("get", "/jobs/{job_id}", (call) => {
    const one = service.jobs.get(Number(call.params["job_id"]));
    return one === undefined ? notFound("Job") : copy(one);
  });
  api.answer("get", "/reports", () => copy(service.toCheck));
  api.answer("post", "/attack/imports", (call) => {
    const answer = service.import(call.body as ImportBody);
    return typeof answer === "string" ? refused(answer) : reply(answer, 202);
  });
  api.answer("post", "/attack/versions/{version}/current", (call) => {
    return service.makeCurrent(call.params["version"]!) ?? notFound("ATT&CK release");
  });
  api.answer("post", "/attack/remaps", () => {
    const answer = service.remap();
    return typeof answer === "string" ? refused(answer) : reply(answer, 202);
  });
  return service;
}
