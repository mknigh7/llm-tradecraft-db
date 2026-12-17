// Clusters as `GET /clusters` and `GET /clusters/{id}` give them: the
// sample of the canvas's Clusters artboard (three clusters, seven
// reports), and a `Service` that holds them as a service does: a cluster
// that is created, renamed or annotated is stored and answered
// afterwards, and a report is in one cluster at most. Typed with the API
// types, so a fixture that does not match the API fails the type check.
import type { components } from "../../src/api/schema";
import type { Api, Call } from "../support/api";
import { refuse, reply } from "../support/api";
import { report } from "./reports";

type Schemas = components["schemas"];
export type Cluster = Schemas["ClusterOut"];
export type ClusterDetail = Schemas["ClusterDetail"];
export type ClusterBehavior = Schemas["ClusterBehavior"];
export type ClusterDetailRow = Schemas["ClusterDetailRow"];
export type ReportRow = Schemas["ReportSummary"];

/** The service's words for a name that is taken. */
export const NAME_TAKEN = "Another cluster has that name.";

/** The artboard's reports, by a short name. */
export const R = { supply: 184, mirror: 171, signed: 160, oauth: 140, kit: 133, feeds: 120, runner: 118 } as const;

export const REPORTS: ReportRow[] = [
  report(R.supply, { title: "Supply chain implant in build pipelines", publisher: "Sample Publisher Five", published_on: "2026-10-22" }),
  report(R.mirror, { title: "Build pipeline compromise (mirror copy)", publisher: "Sample Publisher Six", published_on: "2026-10-24" }),
  report(R.signed, { title: "Signed update abused after maintainer account takeover", publisher: "Sample Publisher Two", published_on: "2026-10-18" }),
  report(R.oauth, { title: "OAuth application abuse in mail tenants", publisher: "Sample Publisher One", published_on: "2026-10-30" }),
  report(R.kit, { title: "Phishing kit targets identity provider sign-in pages", publisher: "Sample Publisher Five", published_on: "2026-10-12" }),
  report(R.feeds, { title: "Dependency confusion in internal package feeds", publisher: "Sample Publisher Three", published_on: "2026-09-29" }),
  report(R.runner, { title: "CI runner tokens harvested from pipeline logs", publisher: "Sample Publisher Four", published_on: "2026-09-21" }),
];

/** The artboard's clusters; the newest is listed first. */
export const K = { build: 3, mail: 2, hypervisor: 1 } as const;

export const BUILD_NOTES =
  "Publisher Five and Publisher Two describe the same intrusion. They disagree on initial access: a reused password (Five) against a stolen session token (Two). Publisher Six is a mirror of Five with the same content.";

type Held = { id: number; name: string; notes: string | null; members: number[] };

const SAMPLE: Held[] = [
  { id: K.build, name: "Build pipeline intrusions", notes: BUILD_NOTES, members: [R.supply, R.mirror, R.signed] },
  { id: K.mail, name: "Mail tenant consent phishing", notes: "Same lure pages and application name in both reports.", members: [R.oauth, R.kit] },
  { id: K.hypervisor, name: "Hypervisor ransomware, autumn 2026", notes: null, members: [] },
];

export function behavior(
  id: number,
  reportId: number,
  ordinal: number,
  statement: string,
  sources: ClusterBehavior["sources"] = [{ start_line: 30, end_line: 44, figure_id: null, figure_ordinal: null }],
): ClusterBehavior {
  return {
    id,
    report_id: reportId,
    ordinal,
    statement,
    classification: "report_supported",
    confidence: "high",
    uncertainties: [],
    verified: false,
    verified_at: null,
    sources,
    mappings: [],
    procedures: [],
    actors: [],
    tools: [],
    targets: [],
  };
}

function detail(
  id: number,
  reportId: number,
  value: string,
  more: Partial<ClusterDetailRow> = {},
): ClusterDetailRow {
  return {
    id,
    report_id: reportId,
    behavior_id: null,
    kind: "command_line",
    value,
    platform: "windows",
    privilege_required: null,
    start_line: 61,
    end_line: 61,
    figure_id: null,
    figure_ordinal: null,
    ...more,
  };
}

/** The published evidence of the artboard's reports: the three
    statements it draws, and more than the three rows it shows. */
const BEHAVIORS: ClusterBehavior[] = [
  behavior(4101, R.supply, 1, "A maintainer account for a build dependency is taken over and a new package version is published from it."),
  behavior(4102, R.supply, 2, "The build agent installs the modified dependency and runs its setup script with the pipeline credentials.", [
    { start_line: 52, end_line: 52, figure_id: null, figure_ordinal: null },
    { start_line: null, end_line: null, figure_id: 9, figure_ordinal: 2 },
  ]),
  behavior(4051, R.mirror, 1, "The build agent installs the modified dependency and runs its setup script with the pipeline credentials."),
  behavior(4001, R.signed, 1, "Signing credentials on the build host are used to sign the modified release.", []),
  behavior(3901, R.oauth, 1, "A consent prompt for a look-alike application is sent to mail users."),
];

const DETAILS: ClusterDetailRow[] = [
  detail(801, R.supply, "npm publish --tag latest", { behavior_id: 4101 }),
  detail(802, R.signed, "HKLM\\Software\\Vendor\\Signing", { kind: "registry_key", start_line: 70, end_line: 72 }),
  detail(803, R.signed, "signer.exe", { kind: "lolbin", start_line: null, end_line: null, figure_id: 12, figure_ordinal: 4 }),
];

const fold = (text: string) => text.toLowerCase();
const copy = <T,>(value: T): T => structuredClone(value);

export class Service {
  clusters = new Map<number, Held>();
  reports = new Map<number, ReportRow>();
  behaviors: ClusterBehavior[];
  details: ClusterDetailRow[];
  private next = 10;

  constructor(
    given: {
      clusters?: Held[];
      reports?: ReportRow[];
      behaviors?: ClusterBehavior[];
      details?: ClusterDetailRow[];
    } = {},
  ) {
    for (const one of given.reports ?? REPORTS) this.reports.set(one.id, copy(one));
    for (const one of given.clusters ?? SAMPLE) {
      this.clusters.set(one.id, copy(one));
      for (const id of one.members) this.reports.get(id)!.cluster_id = one.id;
    }
    this.behaviors = copy(given.behaviors ?? BEHAVIORS);
    this.details = copy(given.details ?? DETAILS);
  }

  private members(id: number): ReportRow[] {
    return [...this.reports.values()].filter((one) => one.cluster_id === id).sort((a, b) => b.id - a.id);
  }

  row(id: number): Cluster {
    const one = this.clusters.get(id)!;
    return {
      id: one.id,
      name: one.name,
      notes: one.notes,
      reports: this.members(id).length,
      created_at: "2026-10-01T09:00:00Z",
      updated_at: "2026-11-01T09:00:00Z",
    };
  }

  /** `GET /clusters`: newest first. */
  list(limit = 50): Cluster[] {
    return [...this.clusters.keys()]
      .sort((a, b) => b - a)
      .slice(0, limit)
      .map((id) => this.row(id));
  }

  /** `GET /clusters/{id}`, or null. */
  detail(id: number): ClusterDetail | null {
    if (!this.clusters.has(id)) return null;
    const members = this.members(id);
    const ids = members.map((one) => one.id);
    const order = (a: { report_id: number }, b: { report_id: number }) => b.report_id - a.report_id;
    return copy({
      ...this.row(id),
      members,
      behaviors: this.behaviors.filter((one) => ids.includes(one.report_id)).sort(order),
      technical_details: this.details.filter((one) => ids.includes(one.report_id)).sort(order),
    });
  }

  private taken(name: string, but?: number): boolean {
    return [...this.clusters.values()].some((one) => one.id !== but && fold(one.name) === fold(name));
  }

  /** `POST /clusters`: null when the name is taken. */
  create(name: string): Cluster | null {
    if (this.taken(name)) return null;
    const id = this.next++;
    this.clusters.set(id, { id, name, notes: null, members: [] });
    return this.row(id);
  }

  /** `PATCH /clusters/{id}`: null when the name is taken. */
  update(id: number, body: { name?: string | null; notes?: string | null }): Cluster | null {
    const one = this.clusters.get(id)!;
    if (typeof body.name === "string") {
      if (this.taken(body.name, id)) return null;
      one.name = body.name;
    }
    if ("notes" in body) one.notes = body.notes ?? null;
    return this.row(id);
  }

  /** `PUT /reports/{id}/cluster`. */
  assign(reportId: number, clusterId: number | null): ReportRow {
    const one = this.reports.get(reportId)!;
    one.cluster_id = clusterId;
    return copy(one);
  }

  /** `GET /reports?q=`: the title or the publisher contains it. */
  find(q: string, limit: number): ReportRow[] {
    return [...this.reports.values()]
      .filter((one) => fold(one.title ?? "").includes(fold(q)) || fold(one.publisher ?? "").includes(fold(q)))
      .sort((a, b) => b.id - a.id)
      .slice(0, limit)
      .map(copy);
  }
}

export const notFound = (what = "Cluster") => refuse(404, "not_found", `${what} not found.`);
const taken = () => refuse(409, "conflict", NAME_TAKEN, [{ field: "body.name", message: NAME_TAKEN }]);

const numbered = (call: Call, name: string) => Number(call.params[name]);

/** Answers everything Clusters reads and writes, from `service`. */
export function answerClusters(api: Api, service: Service = new Service()): Service {
  api.answer("get", "/clusters", (call) => service.list(Number(call.query["limit"]?.[0] ?? 50)));
  api.answer("get", "/clusters/{cluster_id}", (call) => service.detail(numbered(call, "cluster_id")) ?? notFound());
  api.answer("post", "/clusters", (call) => {
    const made = service.create((call.body as { name: string }).name);
    return made === null ? taken() : reply(made, 201);
  });
  api.answer("patch", "/clusters/{cluster_id}", (call) => {
    const id = numbered(call, "cluster_id");
    if (!service.clusters.has(id)) return notFound();
    return service.update(id, call.body as { name?: string; notes?: string | null }) ?? taken();
  });
  api.answer("put", "/reports/{report_id}/cluster", (call) => {
    const id = numbered(call, "report_id");
    const to = (call.body as { cluster_id: number | null }).cluster_id;
    if (!service.reports.has(id)) return notFound("Report");
    if (to !== null && !service.clusters.has(to)) return notFound();
    return service.assign(id, to);
  });
  api.answer("get", "/reports", (call) =>
    service.find(call.query["q"]?.[0] ?? "", Number(call.query["limit"]?.[0] ?? 50)),
  );
  return service;
}
