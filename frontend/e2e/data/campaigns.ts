// What the two campaign pages read and write, as the API gives it: the
// six sample campaigns of the canvas's Campaigns artboard, the November
// campaign of the Campaign artboard with its three linked reports and
// nine links, its three brief versions, and the catalog of reports and
// behaviors its pickers show. `Service` holds them as a service does: a
// write is stored, and what is read afterwards has it.
import type { components } from "../../src/api/schema";
import type { Api, Call } from "../support/api";
import { reply, refuse } from "../support/api";
import { behavior, evidence, mapping } from "./report";
import { report } from "./reports";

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
export type Job = Schemas["JobOut"];
export type ReportRow = Schemas["ReportSummary"];
export type Evidence = Schemas["EvidenceOut"];

/** The time the fixtures are of. */
export const NOW = new Date("2026-11-14T10:00:00Z");

export function campaign(id: number, name: string, more: Partial<Campaign> = {}): Campaign {
  return {
    id,
    name,
    objective: null,
    period_start: "2026-11-02",
    period_end: "2026-11-27",
    status: "planned",
    reports: 0,
    behaviors: 0,
    briefs: 0,
    created_at: "2026-10-20T09:00:00Z",
    updated_at: "2026-10-20T09:00:00Z",
    ...more,
  };
}

export const NOVEMBER = "November 2026 · Mail tenant takeover";
export const NOVEMBER_OBJECTIVE =
  "Emulate consent phishing and session theft against the mail tenant, then test whether mailbox access through an application token is detected.";
/** The campaign the Campaign artboard draws. */
export const ID = 5;

/** The artboard's six rows as the service lists them: newest created
    first, which is not their order by period. */
export const CAMPAIGNS: Campaign[] = [
  campaign(6, "July 2026 · Web shell persistence", {
    objective:
      "Emulate web shell placement and later use on an internet-facing application server.",
    period_start: "2026-07-06",
    period_end: "2026-07-24",
    status: "completed",
    reports: 3,
    behaviors: 8,
    briefs: 1,
  }),
  campaign(ID, NOVEMBER, {
    objective: NOVEMBER_OBJECTIVE,
    period_start: "2026-11-02",
    period_end: "2026-11-27",
    status: "active",
    reports: 3,
    behaviors: 9,
    briefs: 3,
  }),
  campaign(4, "December 2026 · Remote management tool abuse", {
    objective:
      "Test detection of commercial remote management agents installed after a help-desk pretext call.",
    period_start: "2026-12-01",
    period_end: "2026-12-18",
    status: "planned",
    reports: 2,
  }),
  campaign(3, "October 2026 · Ransomware precursor activity", {
    objective:
      "Emulate the discovery and staging steps reported before encryption, stopping short of impact.",
    period_start: "2026-10-05",
    period_end: "2026-10-30",
    status: "completed",
    reports: 4,
    behaviors: 13,
    briefs: 2,
  }),
  campaign(2, "August 2026 · Supplier VPN access", {
    objective:
      "Emulate access through a supplier VPN account. Cancelled when the test environment was withdrawn.",
    period_start: "2026-08-03",
    period_end: "2026-08-21",
    status: "cancelled",
    reports: 1,
    behaviors: 2,
  }),
  campaign(1, "September 2026 · Cloud storage exfiltration", {
    objective: "Emulate bulk download from cloud storage with stolen sync client tokens.",
    period_start: "2026-09-07",
    period_end: "2026-09-25",
    status: "completed",
    reports: 5,
    behaviors: 16,
    briefs: 4,
  }),
];

/** The names in the order the page shows them: newest period first. */
export const BY_PERIOD = [
  "December 2026 · Remote management tool abuse",
  NOVEMBER,
  "October 2026 · Ransomware precursor activity",
  "September 2026 · Cloud storage exfiltration",
  "August 2026 · Supplier VPN access",
  "July 2026 · Web shell persistence",
];

// The reports of the Campaign artboard's catalog. The three linked ones
// are listed newest first, as the service lists them.
export const R = { oauth: 226, kit: 224, helpdesk: 215, device: 229, delegation: 228, token: 227 };

export const REPORTS: Record<keyof typeof R, ReportRow> = {
  oauth: report(R.oauth, {
    title: "OAuth application abuse in mail tenants",
    publisher: "Sample Publisher One",
    published_on: "2026-10-21",
  }),
  kit: report(R.kit, {
    title: "Phishing kit targets identity provider sign-in pages",
    publisher: "Sample Publisher Five",
    published_on: "2026-10-30",
  }),
  helpdesk: report(R.helpdesk, {
    title: "Help-desk impersonation leads to remote tool installs",
    publisher: "Sample Publisher Two",
    published_on: "2026-09-18",
  }),
  device: report(R.device, {
    title: "Device code phishing against cloud tenants",
    publisher: "Sample Publisher Three",
    published_on: "2026-11-04",
  }),
  delegation: report(R.delegation, {
    title: "Mailbox delegation abuse after tenant compromise",
    publisher: "Sample Publisher One",
    published_on: "2026-10-12",
  }),
  token: report(R.token, {
    title: "Token theft from developer workstations",
    publisher: "Sample Publisher Four",
    published_on: "2026-11-10",
    state: "enriching",
    confirmed_at: "2026-11-10T09:00:00Z",
  }),
};

function made(
  id: number,
  ordinal: number,
  statement: string,
  attackId: string,
  name: string,
  start: number,
  end: number,
): Behavior {
  return behavior(id, statement, {
    ordinal,
    mappings: [mapping(id + 4000, attackId, name)],
    sources: [{ start_line: start, end_line: end, figure_id: null, figure_ordinal: null }],
  });
}

/** The IDs of the catalog's behaviors, by the artboard's own names. */
export const B = {
  b1: 5101, n3: 5102, b2: 5103, n1: 5104, n2: 5105, n4: 5106,
  b3: 5003, b4: 5004,
  n5: 5201, b5: 5202, b6: 5203, b7: 5204, n6: 5205,
  n7: 5301, b8: 5302, b9: 5303, n8: 5304,
  n9: 5401, n10: 5402, n11: 5403,
  n12: 5501, n13: 5502,
};

/** The behaviors of each report's published evidence, in report order. */
export const CURRENT: Record<number, Behavior[]> = {
  [R.oauth]: [
    made(B.b1, 1, "Registers a multi-tenant OAuth application and sends consent links so the victim grants mail read access.", "T1528", "Steal Application Access Token", 41, 52),
    made(B.n3, 2, "Enumerates directory roles and group membership with the granted token.", "T1087.004", "Cloud Account", 60, 68),
    made(B.b2, 3, "Adds a credential to an existing service principal to keep access after the user password is reset.", "T1098.001", "Additional Cloud Credentials", 77, 85),
    made(B.n1, 4, "Reads mailboxes through the mail API with the application token, searching for invoice and payment keywords.", "T1114.002", "Remote Email Collection", 98, 111),
    made(B.n2, 5, "Creates an inbox rule that moves replies from the finance team to the RSS Subscriptions folder.", "T1564.008", "Email Hiding Rules", 115, 121),
    made(B.n4, 6, "Sends internal phishing mail from the compromised mailbox to finance contacts.", "T1534", "Internal Spearphishing", 126, 134),
  ],
  [R.kit]: [
    made(B.n5, 1, "Places the sign-in page behind a redirect that checks the visitor user agent before showing it.", "T1566.002", "Spearphishing Link", 18, 26),
    made(B.b5, 2, "Sends a link to a reverse-proxy sign-in page that relays the session and captures the session cookie after MFA.", "T1557", "Adversary-in-the-Middle", 30, 44),
    made(B.b6, 3, "Replays the captured session cookie from its own host to open the mail web client.", "T1550.004", "Web Session Cookie", 58, 63),
    made(B.b7, 4, "Registers a new authenticator device on the compromised account.", "T1098.005", "Device Registration", 70, 74),
    made(B.n6, 5, "Deletes the sign-in notification email from the victim mailbox.", "T1070.008", "Clear Mailbox Data", 80, 84),
  ],
  [R.helpdesk]: [
    made(B.n7, 1, "Calls the user while posing as the help desk and asks them to open a support session.", "T1566.004", "Spearphishing Voice", 10, 18),
    made(B.b8, 2, "Installs a commercial remote management agent through a signed installer that the user launches.", "T1219", "Remote Access Software", 22, 31),
    made(B.b9, 3, "Runs discovery commands through the agent remote shell: whoami /all, net group, nltest /dclist.", "T1059.003", "Windows Command Shell", 49, 57),
    made(B.n8, 4, "Copies browser credential stores through the agent file transfer.", "T1555.003", "Credentials from Web Browsers", 62, 70),
  ],
  [R.device]: [
    made(B.n9, 1, "Sends a device code sign-in prompt by chat message and waits for the victim to enter the code.", "T1566", "Phishing", 24, 35),
    made(B.n10, 2, "Exchanges the device code for a refresh token and requests mail scopes.", "T1528", "Steal Application Access Token", 40, 49),
    made(B.n11, 3, "Registers a device with the refresh token to obtain a longer-lived token.", "T1098.005", "Device Registration", 55, 63),
  ],
  [R.delegation]: [
    made(B.n12, 1, "Grants full-access delegation on executive mailboxes to a compromised account.", "T1098.002", "Additional Email Delegate Permissions", 33, 41),
    made(B.n13, 2, "Sets a mailbox rule that forwards incoming mail outside the organisation.", "T1114.003", "Email Forwarding Rule", 47, 52),
  ],
  [R.token]: [],
};

/** The two links to the earlier extraction of the first report. */
export const SUPERSEDED: Behavior[] = [
  made(B.b3, 3, "Reads mailboxes through the mail API with the granted application token, filtering on finance keywords.", "T1114.002", "Remote Email Collection", 96, 108),
  made(B.b4, 4, "Creates an inbox rule that moves replies from the finance team to a rarely viewed folder.", "T1564.008", "Email Hiding Rules", 112, 119),
];

const LINKED_AT = "2026-11-03T09:00:00Z";

const linked = (one: Behavior, superseded = false): LinkedBehavior => ({
  ...one,
  superseded,
  linked_at: LINKED_AT,
});

const pick = (reportId: number, ...ids: number[]): LinkedBehavior[] =>
  CURRENT[reportId]!.filter((one) => ids.includes(one.id)).map((one) => linked(one));

/** The November campaign's links, as the artboard starts: nine, two superseded. */
export function links(): Linked[] {
  return [
    {
      report: REPORTS.oauth,
      linked_at: LINKED_AT,
      behaviors: [...pick(R.oauth, B.b1, B.b2), ...SUPERSEDED.map((one) => linked(one, true))],
    },
    { report: REPORTS.kit, linked_at: LINKED_AT, behaviors: pick(R.kit, B.b5, B.b6, B.b7) },
    { report: REPORTS.helpdesk, linked_at: LINKED_AT, behaviors: pick(R.helpdesk, B.b8, B.b9) },
  ];
}

export function detail(more: Partial<CampaignDetail> = {}): CampaignDetail {
  return {
    ...CAMPAIGNS.find((one) => one.id === ID)!,
    linked: links(),
    latest_draft_job: null,
    ...more,
  };
}

export function brief(id: number, version: number, more: Partial<BriefListed> = {}): BriefListed {
  return {
    id,
    version,
    created_at: "2026-11-09T12:00:00Z",
    prompt_version: "v2",
    model_alias: "brief",
    model_id: "sample-model-2026-10",
    job_id: 400 + id,
    sources: 3,
    behaviors: 9,
    ...more,
  };
}

/** The three versions of the artboard, newest first. */
export const BRIEFS: BriefListed[] = [
  brief(193, 3),
  brief(187, 2, { created_at: "2026-11-05T12:00:00Z", sources: 2, behaviors: 7 }),
  brief(181, 1, {
    created_at: "2026-11-03T12:00:00Z",
    sources: 2,
    behaviors: 5,
    prompt_version: "v1",
    model_id: "sample-model-2026-09",
  }),
];

/** A job's `error` as the service writes it: the code, then its sentence. */
export const ERRORS = {
  model_refused: "model_refused: The model declined to answer.",
  brief_indicator:
    "brief_indicator: The draft contained a domain, an IP address, a URL, or an email address, which a brief must not repeat.",
  brief_links_changed:
    "brief_links_changed: The campaign's links changed while the brief was drafted. Draft it again.",
} as const;

/** The failed job of the artboard's `draftJob` setting. */
export const FAILED_JOB = 436;
/** The job a draft or a retry queues. */
export const QUEUED_JOB = 437;

export function draftJob(
  state: LatestJob["state"],
  more: Partial<LatestJob> = {},
): LatestJob {
  return { id: state === "failed" ? FAILED_JOB : QUEUED_JOB, kind: "brief_draft", state, error: null, ...more };
}

export const failedJob = (code: keyof typeof ERRORS): LatestJob =>
  draftJob("failed", { error: ERRORS[code] });

function jobOut(id: number, state: Job["state"] = "queued", more: Partial<Job> = {}): Job {
  return {
    id,
    kind: "brief_draft",
    state,
    report_id: null,
    campaign_id: ID,
    attack_version: null,
    attempts: 0,
    error: null,
    import_summary: null,
    feed_item_id: null,
    created_at: "2026-11-14T10:00:05Z",
    run_after: "2026-11-14T10:00:05Z",
    started_at: null,
    heartbeat_at: null,
    finished_at: null,
    ...more,
  };
}

function evidenceOf(reportId: number): Evidence {
  return evidence("18.1", {
    report_id: reportId,
    behaviors: CURRENT[reportId] ?? [],
    technical_details: [],
    mentions: [],
  });
}

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** The campaign as a service holds it: what is written is stored, and
    what is read afterwards has it. */
export class Service {
  campaign: CampaignDetail;
  briefs: BriefListed[];
  /** Every report the service has, newest first. */
  reports: ReportRow[];
  /** The behaviors of each report's published evidence. */
  current: Record<number, Behavior[]>;
  nextJob = QUEUED_JOB;

  constructor(given: { campaign?: CampaignDetail; briefs?: BriefListed[] } = {}) {
    this.campaign = copy(given.campaign ?? detail());
    this.briefs = copy(given.briefs ?? BRIEFS);
    this.reports = copy(Object.values(REPORTS)).sort((a, b) => b.id - a.id);
    this.current = copy(CURRENT);
  }

  /** `GET /campaigns/{id}`. */
  detail(): CampaignDetail {
    const linked = this.campaign.linked;
    return copy({
      ...this.campaign,
      reports: linked.length,
      behaviors: linked.reduce((sum, entry) => sum + entry.behaviors.length, 0),
      briefs: this.briefs.length,
    });
  }

  entry(reportId: number): Linked | undefined {
    return this.campaign.linked.find((one) => one.report.id === reportId);
  }

  linkedIds(reportId: number): number[] {
    return (this.entry(reportId)?.behaviors ?? []).map((one) => one.id);
  }

  /** `PUT /campaigns/{id}/reports/{rid}`. */
  linkReport(reportId: number, on: boolean): void {
    const without = this.campaign.linked.filter((one) => one.report.id !== reportId);
    if (!on) {
      this.campaign.linked = without;
      return;
    }
    if (this.entry(reportId) !== undefined) return;
    const row = this.reports.find((one) => one.id === reportId)!;
    this.campaign.linked = [...without, { report: row, linked_at: LINKED_AT, behaviors: [] }].sort(
      (a, b) => b.report.id - a.report.id,
    );
  }

  /** `PUT /campaigns/{id}/behaviors/{bid}`. */
  linkBehavior(behaviorId: number, on: boolean): void {
    for (const entry of this.campaign.linked) {
      const has = entry.behaviors.some((one) => one.id === behaviorId);
      if (!on) {
        if (has) entry.behaviors = entry.behaviors.filter((one) => one.id !== behaviorId);
        continue;
      }
      const found = this.current[entry.report.id]?.find((one) => one.id === behaviorId);
      if (found === undefined || has) continue;
      const all = [...entry.behaviors, linked(found)];
      entry.behaviors = [
        ...all.filter((one) => !one.superseded).sort((a, b) => a.ordinal - b.ordinal),
        ...all.filter((one) => one.superseded),
      ];
    }
  }

  /** `PATCH /campaigns/{id}`: what the service answers. */
  patch(body: CampaignPatch): Campaign {
    for (const [name, value] of Object.entries(body)) {
      (this.campaign as Record<string, unknown>)[name] = value;
    }
    this.campaign.updated_at = "2026-11-14T10:00:05Z";
    const row: Partial<CampaignDetail> = this.detail();
    delete row.linked;
    delete row.latest_draft_job;
    return row as Campaign;
  }

  /** `POST /campaigns/{id}/briefs` and `POST /jobs/{id}/retry`: a queued job. */
  queue(): Job {
    const job = jobOut(this.nextJob++);
    this.campaign.latest_draft_job = { id: job.id, kind: job.kind, state: job.state, error: null };
    return job;
  }

  /** The followed job moves on. A job that succeeded has drafted a version. */
  job(state: LatestJob["state"], error: string | null = null): void {
    const job = this.campaign.latest_draft_job!;
    this.campaign.latest_draft_job = { ...job, state, error };
    if (state === "succeeded") {
      const version = Math.max(0, ...this.briefs.map((one) => one.version)) + 1;
      this.briefs = [
        brief(200 + version, version, { created_at: "2026-11-14T10:01:00Z", job_id: job.id }),
        ...this.briefs,
      ];
    }
  }
}

const numbered = (call: Call, name: string) => Number(call.params[name]);

/** Answers what Campaigns reads. */
export function answerCampaigns(api: Api, campaigns: Campaign[] = CAMPAIGNS): void {
  api.answer("get", "/campaigns", campaigns);
}

/** Answers everything a campaign's page reads and writes, from `service`. */
export function answerCampaign(api: Api, service: Service = new Service()): Service {
  const missing = () => refuse(404, "not_found", "Campaign not found.");
  const own = (call: Call) => numbered(call, "campaign_id") === service.campaign.id;
  api.answer("get", "/campaigns/{campaign_id}", (call) => (own(call) ? service.detail() : missing()));
  api.answer("get", "/campaigns/{campaign_id}/briefs", (call) =>
    own(call) ? copy(service.briefs) : missing(),
  );
  api.answer("patch", "/campaigns/{campaign_id}", (call) => service.patch(call.body as CampaignPatch));
  api.answer("put", "/campaigns/{campaign_id}/reports/{report_id}", (call) => {
    const on = (call.body as { linked: boolean }).linked;
    service.linkReport(numbered(call, "report_id"), on);
    return {
      campaign_id: numbered(call, "campaign_id"),
      report_id: numbered(call, "report_id"),
      linked: on,
    };
  });
  api.answer("put", "/campaigns/{campaign_id}/behaviors/{behavior_id}", (call) => {
    const on = (call.body as { linked: boolean }).linked;
    const behaviorId = numbered(call, "behavior_id");
    const reportId =
      service.campaign.linked.find(
        (entry) =>
          entry.behaviors.some((one) => one.id === behaviorId) ||
          (service.current[entry.report.id] ?? []).some((one) => one.id === behaviorId),
      )?.report.id ?? 0;
    service.linkBehavior(behaviorId, on);
    return {
      campaign_id: numbered(call, "campaign_id"),
      report_id: reportId,
      behavior_id: behaviorId,
      linked: on,
    };
  });
  api.answer("post", "/campaigns/{campaign_id}/briefs", () => reply(service.queue(), 202));
  api.answer("post", "/jobs/{job_id}/retry", () => reply(service.queue(), 202));
  api.answer("get", "/reports", (call) => {
    const text = (call.query["q"]?.[0] ?? "").toLowerCase();
    return service.reports.filter(
      (row) => text === "" || `${row.title} ${row.publisher}`.toLowerCase().includes(text),
    );
  });
  api.answer("get", "/reports/{report_id}/evidence", (call) => ({
    ...evidenceOf(numbered(call, "report_id")),
    behaviors: copy(service.current[numbered(call, "report_id")] ?? []),
  }));
  return service;
}
