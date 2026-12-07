// A brief as `GET /briefs/{id}` gives it: the sample of the canvas's Brief
// artboard, version 3 of the November campaign, with its nine steps, its
// three source reports and its two superseded references; the same with
// the third source deleted (the artboard's `sourceReportDeleted`); the
// briefs that carry each of its two tags; and the lines its behaviors
// cite. Typed with the API types, so a fixture that does not match the
// API fails the type check.
import type { components } from "../../src/api/schema";
import type { Api, Call } from "../support/api";
import { empty, refuse } from "../support/api";
import { B, BRIEFS, CURRENT, ID as CAMPAIGN, NOVEMBER, R, REPORTS, SUPERSEDED } from "./campaigns";

type Schemas = components["schemas"];
export type Brief = Schemas["BriefOut"];
export type BriefListed = Schemas["BriefListed"];
export type TaggedBrief = Schemas["TaggedBrief"];
export type Reference = Schemas["BriefBehaviorOut"];
export type Behavior = Schemas["BehaviorOut"];
export type Step = Schemas["Step"];
export type Tag = Schemas["TagOut"];
export type TagIn = Schemas["TagIn"];
export type Text = Schemas["TextOut"];

export { CAMPAIGN, NOVEMBER, R, B, BRIEFS };

/** The brief the artboard draws. */
export const ID = 193;
/** The version before it. */
export const EARLIER = 187;

export const NOTICE =
  "A brief is a model's outline, drafted from behaviors that are themselves a model's reading of untrusted reports. A citation is checked to exist, not to support the statement: read the cited lines before relying on a behavior that is not verified.";

export const OBJECTIVE =
  "Gain mailbox access in the mail tenant without the user's password, through a consented application and a stolen session, keep that access through a password reset, and collect finance mail while hiding the replies.";

const all = [...Object.values(CURRENT).flat(), ...SUPERSEDED];
const behaviorOf = (id: number): Behavior => structuredClone(all.find((one) => one.id === id)!);

type Sample = { id: number; report: number; title: string; procedure: string; quote: string; action?: string };

// The artboard's nine steps, each emulating one behavior.
const SAMPLES: Sample[] = [
  {
    id: B.b5,
    report: R.kit,
    title: "Send a link to a reverse-proxy sign-in page and capture the session cookie after MFA.",
    procedure:
      "Stand up the proxy in front of the lab identity provider. The victim completes the real sign-in, including MFA, and the proxy keeps the session cookie.",
    quote:
      "The kit relays every request to the real sign-in page.\nAfter the second factor is accepted, the session cookie is\nwritten to the operator panel.",
  },
  {
    id: B.b6,
    report: R.kit,
    title: "Replay the captured session cookie to open the mail web client.",
    procedure:
      "Import the cookie into a clean browser profile on the operator host and load the mail web client. No password or MFA prompt should appear.",
    quote: "The actor imported the cookie into a fresh browser profile\nand reached the mailbox without a new prompt.",
  },
  {
    id: B.b7,
    report: R.kit,
    title: "Register a new authenticator device on the compromised account.",
    procedure:
      "From the replayed session, open the security settings and add an authenticator app as an extra sign-in method.",
    quote: "Within minutes a second authenticator was enrolled from the\nsame session.",
  },
  {
    id: B.b1,
    report: R.oauth,
    title:
      "Register a multi-tenant OAuth application and send a consent link so the victim grants mail read access.",
    procedure:
      "Register the application in the operator tenant with delegated Mail.Read and offline_access. Send the consent link to the victim from the replayed session context.",
    quote:
      "The application requested Mail.Read and offline_access.\nVictims saw a standard consent prompt naming a\ndocument-viewer application.",
    action: "A-1890 OAuth consent grant",
  },
  {
    id: B.b2,
    report: R.oauth,
    title: "Add a credential to an existing service principal to keep access after a password reset.",
    procedure:
      "With a consented admin role, add a client secret to a service principal that already exists in the tenant, then authenticate as that principal.",
    quote:
      "A new secret was added to a service principal created\nyears earlier. Access continued after the user password\nwas reset.",
  },
  {
    id: B.b3,
    report: R.oauth,
    title: "Read mailboxes through the mail API with the application token, filtering on finance keywords.",
    procedure:
      "Use the refresh token to call the mail API and search for invoice, payment and remittance. Record the query strings used.",
    quote: "Searches ran through the API for the terms invoice,\npayment and remittance, never through the web client.",
  },
  {
    id: B.b4,
    report: R.oauth,
    title: "Create an inbox rule that moves replies from the finance team to a rarely viewed folder.",
    procedure:
      "Create a rule matching the finance distribution list as sender and move matches to the RSS Subscriptions folder, marked as read.",
    quote: "A rule moved any reply from the finance list to\nRSS Subscriptions and marked it read.",
  },
  {
    id: B.b8,
    report: R.helpdesk,
    title: "Install a commercial remote management agent through a signed installer that the user launches.",
    procedure:
      "Phone the user as the help desk and have them run the signed installer. Confirm the agent service is created and survives a reboot.",
    quote:
      "The caller asked the employee to run a signed installer\nfor a remote support tool. It registered a service that\nstarted at boot.",
  },
  {
    id: B.b9,
    report: R.helpdesk,
    title: "Run discovery commands through the agent remote shell.",
    procedure:
      'From the agent remote shell run: whoami /all, net group "Domain Admins" /domain, nltest /dclist:<domain>.',
    quote: 'whoami /all\nnet group "Domain Admins" /domain\nnltest /dclist:',
  },
];

const SUPERSEDED_IDS = new Set(SUPERSEDED.map((one) => one.id));

export function reference(id: number, reportId: number, more: Partial<Reference> = {}): Reference {
  return {
    behavior_id: id,
    report_id: reportId,
    deleted: false,
    superseded: SUPERSEDED_IDS.has(id),
    behavior: behaviorOf(id),
    ...more,
  };
}

export function step(title: string, behaviorIds: number[], procedure: string, more: Partial<Step> = {}): Step {
  return { title, behavior_ids: behaviorIds, procedure, actions: [], ...more };
}

const TAGS: Tag[] = [
  { id: 31, key: "priority", value: "high" },
  { id: 32, key: "status", value: "reviewed" },
];

/** The artboard's brief. */
export function brief(more: Partial<Brief> = {}): Brief {
  return {
    ...structuredClone(BRIEFS[0]!),
    campaign: { id: CAMPAIGN, name: NOVEMBER },
    latest: true,
    notice: NOTICE,
    content: {
      objective: OBJECTIVE,
      actors: ["Cluster Amber"],
      tools: ["Evilginx", "ScreenConnect"],
      steps: SAMPLES.map((sample) =>
        step(sample.title, [sample.id], sample.procedure, {
          actions:
            sample.action === undefined
              ? []
              : [{ external_id: sample.action.split(" ")[0]!, name: sample.action.split(" ").slice(1).join(" ") }],
        }),
      ),
      platforms: ["Identity Provider", "Office Suite", "Windows"],
      uncertainties: [
        "The reports disagree on whether the consent link is sent before or after the session is stolen. This brief puts session theft first.",
        "No report states which admin role was held when the service principal secret was added.",
        "The remote management agent version is not given, so installer behavior may differ.",
      ],
      not_reproduced: [
        {
          what: "The exact phishing kit configuration",
          why: "The report describes its behavior but does not include the configuration, and hosting details are network indicators that a brief does not carry.",
        },
        {
          what: "The help-desk call script",
          why: "Only summarized in the report; no wording is quoted, so the pretext has to be written for the exercise.",
        },
      ],
    },
    // As the service orders them: by the report's ID, by the behavior's ID.
    source_reports: [REPORTS.helpdesk, REPORTS.kit, REPORTS.oauth].map((report) => ({
      report_id: report.id,
      title: report.title,
      deleted: false,
    })),
    referenced_behaviors: [...SAMPLES]
      .sort((a, b) => a.id - b.id)
      .map((sample) => reference(sample.id, sample.report)),
    tags: structuredClone(TAGS),
    ...more,
  };
}

/** The same brief after its third source report was deleted: its two
    behaviors went with it. */
export function deletedBrief(more: Partial<Brief> = {}): Brief {
  const one = brief();
  return {
    ...one,
    source_reports: one.source_reports.map((source) =>
      source.report_id === R.helpdesk ? { ...source, deleted: true } : source,
    ),
    referenced_behaviors: one.referenced_behaviors.map((each) =>
      each.report_id === R.helpdesk ? { ...each, deleted: true, superseded: false, behavior: null } : each,
    ),
    ...more,
  };
}

/** Version 2 of the campaign: an earlier brief, with nothing superseded. */
export function earlierBrief(more: Partial<Brief> = {}): Brief {
  const one = brief();
  const kept = SAMPLES.filter((sample) => sample.report !== R.helpdesk && !SUPERSEDED_IDS.has(sample.id));
  return {
    ...one,
    ...structuredClone(BRIEFS[1]!),
    latest: false,
    content: {
      ...one.content,
      steps: kept.map((sample) => step(sample.title, [sample.id], sample.procedure)),
    },
    source_reports: one.source_reports.filter((source) => source.report_id !== R.helpdesk),
    referenced_behaviors: kept
      .sort((a, b) => a.id - b.id)
      .map((sample) => reference(sample.id, sample.report)),
    sources: 2,
    behaviors: kept.length,
    tags: [structuredClone(TAGS[0]!)],
    ...more,
  };
}

export function tagged(
  id: number,
  version: number,
  campaignId: number,
  campaign: string,
  createdAt: string,
): TaggedBrief {
  return {
    ...structuredClone(BRIEFS[0]!),
    id,
    version,
    created_at: createdAt,
    job_id: 400 + id,
    campaign: { id: campaignId, name: campaign },
  };
}

const THIS = tagged(ID, 3, CAMPAIGN, NOVEMBER, "2026-11-09T12:00:00Z");

/** The briefs that carry each of the two tags, newest first, as the artboard lists them. */
export const TAGGED: Record<number, TaggedBrief[]> = {
  31: [THIS, tagged(172, 4, 3, "September 2026 · Cloud storage exfiltration", "2026-09-22T12:00:00Z")],
  32: [
    THIS,
    tagged(EARLIER, 2, CAMPAIGN, NOVEMBER, "2026-11-05T12:00:00Z"),
    tagged(151, 1, 6, "July 2026 · Web shell persistence", "2026-07-10T12:00:00Z"),
  ],
};

/** `GET /reports/{id}/source?lines=…` for a behavior of the sample: the
    lines numbered as the service numbers them. */
function sourceLines(reportId: number, lines: string): Text {
  const [first, last] = lines.split("-").map(Number);
  const start = first ?? 1;
  const end = last ?? start;
  const sample = SAMPLES.find(
    (one) => one.report === reportId && behaviorOf(one.id).sources.some((source) => source.start_line === start),
  );
  const quote = (sample?.quote ?? `Line ${start} of report ${reportId}.`).split("\n");
  const text = quote.map((line, index) => `L${String(start + index).padStart(6, "0")}: ${line}`).join("\n");
  return { report_id: reportId, line_count: 140, start_line: start, end_line: end, text };
}

export const QUOTE = (id: number) => SAMPLES.find((sample) => sample.id === id)!.quote;

const copy = <T>(value: T): T => structuredClone(value);

/** Holds briefs as a service does: a tag that is added or removed is
    stored, and what is read afterwards has it. */
export class Service {
  briefs = new Map<number, Brief>();
  tagged = new Map<number, TaggedBrief[]>();
  /** Every tag the service knows, by "key:value". */
  tags = new Map<string, Tag>();
  private next = 40;

  constructor(given: Brief[] = [brief(), earlierBrief()]) {
    for (const one of given) this.briefs.set(one.id, copy(one));
    for (const [id, rows] of Object.entries(TAGGED)) this.tagged.set(Number(id), copy(rows));
    for (const tag of TAGS) this.tags.set(`${tag.key}:${tag.value ?? ""}`, copy(tag));
    this.tags.set("exercise:", { id: 35, key: "exercise", value: null });
    this.tagged.set(35, [tagged(151, 1, 6, "July 2026 · Web shell persistence", "2026-07-10T12:00:00Z")]);
  }

  get brief(): Brief {
    return this.briefs.get(ID)!;
  }

  private row(one: Brief): TaggedBrief {
    return { ...copy(BRIEFS[0]!), id: one.id, version: one.version, created_at: one.created_at, campaign: one.campaign };
  }

  /** `POST /briefs/{id}/tags`: the brief's tags, ordered by key and value. */
  add(id: number, body: TagIn): Tag[] {
    const one = this.briefs.get(id)!;
    const name = `${body.key}:${body.value ?? ""}`;
    let tag = this.tags.get(name);
    if (tag === undefined) {
      tag = { id: this.next++, key: body.key, value: body.value ?? null };
      this.tags.set(name, tag);
    }
    if (!one.tags.some((each) => each.id === tag.id)) {
      one.tags = [...one.tags, copy(tag)].sort(
        (a, b) => a.key.localeCompare(b.key) || (a.value ?? "").localeCompare(b.value ?? ""),
      );
      const rows = this.tagged.get(tag.id) ?? [];
      this.tagged.set(tag.id, [this.row(one), ...rows].sort((a, b) => b.id - a.id));
    }
    return copy(one.tags);
  }

  /** `DELETE /briefs/{id}/tags/{tag_id}`: false when the brief does not carry it. */
  remove(id: number, tagId: number): boolean {
    const one = this.briefs.get(id)!;
    if (!one.tags.some((tag) => tag.id === tagId)) return false;
    one.tags = one.tags.filter((tag) => tag.id !== tagId);
    this.tagged.set(tagId, (this.tagged.get(tagId) ?? []).filter((row) => row.id !== id));
    return true;
  }
}

const numbered = (call: Call, name: string) => Number(call.params[name]);

/** Answers everything a brief's page reads and writes, from `service`. */
export function answerBrief(api: Api, service: Service = new Service()): Service {
  api.answer("get", "/briefs/{brief_id}", (call) => {
    const one = service.briefs.get(numbered(call, "brief_id"));
    return one === undefined ? refuse(404, "not_found", "Brief not found.") : copy(one);
  });
  api.answer("get", "/campaigns/{campaign_id}/briefs", (call) =>
    numbered(call, "campaign_id") === CAMPAIGN ? copy(BRIEFS) : [],
  );
  api.answer("get", "/tags/{tag_id}/briefs", (call) => {
    const rows = service.tagged.get(numbered(call, "tag_id"));
    return rows === undefined ? refuse(404, "not_found", "Tag not found.") : copy(rows);
  });
  api.answer("get", "/reports/{report_id}/source", (call) =>
    sourceLines(numbered(call, "report_id"), call.query["lines"]?.[0] ?? "1"),
  );
  api.answer("post", "/briefs/{brief_id}/tags", (call) =>
    service.add(numbered(call, "brief_id"), call.body as TagIn),
  );
  api.answer("delete", "/briefs/{brief_id}/tags/{tag_id}", (call) =>
    service.remove(numbered(call, "brief_id"), numbered(call, "tag_id"))
      ? empty()
      : refuse(404, "not_found", "Tag on this brief not found."),
  );
  return service;
}
