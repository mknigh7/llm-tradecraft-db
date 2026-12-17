// What a report's page reads, as the API gives it: the sample report of
// the canvas's ReportDetail artboard, its five behaviors in each option
// of the artboard's `mappings` setting, the lines they cite, the figure,
// the technique and the procedures. The report is number 206 and the
// thread-hijacking behavior is 4117, "B17", as the fixtures of Reports
// and of the page after a search have them.
import type { components } from "../../src/api/schema";
import { raw, type Api, type Call } from "../support/api";
import { PNG } from "./png";
import { CLUSTERS, RELEASES, type Cluster, type Release } from "./reports";

type Schemas = components["schemas"];
export type Report = Schemas["ReportDetail"];
export type Evidence = Schemas["EvidenceOut"];
export type Behavior = Schemas["BehaviorOut"];
export type Mapping = Schemas["MappingOut"];
export type Citation = Schemas["Citation"];
export type LatestJob = Schemas["LatestJob"];
export type TextOut = Schemas["TextOut"];
export type FigureDetail = Schemas["FigureDetail"];
export type TechniqueOut = Schemas["TechniqueOut"];
export type TechniqueReport = Schemas["TechniqueReport"];
export type Procedure = Schemas["ProcedureOut"];
export type Detail = Schemas["DetailOut"];
export type Mention = Schemas["MentionOut"];
export type ReportOut = Schemas["ReportOut"];
export type Campaign = Schemas["CampaignOut"];
export type CampaignRef = Schemas["CampaignRef"];
export type Job = Schemas["JobOut"];

import { figureDetail, figureList, fullText, ordinalOf } from "./tabs";

export const ID = 206;
export const TITLE = "Supply chain implant in build pipelines";

export const JOB_KINDS = [
  "ingest",
  "figure_capture",
  "figure_enrichment",
  "extraction",
  "normalization",
  "technique_mapping",
  "attribution",
  "targeting",
  "entity_resolution",
  "quality_scoring",
  "indexing",
  "duplicate_detection",
  "brief_draft",
  "embedding_backfill",
  "attack_import",
  "attack_remap",
] as const satisfies readonly Schemas["JobKind"][];

export const REPORT_STATES = [
  "ingesting",
  "awaiting_review",
  "capturing_figures",
  "awaiting_figure_selection",
  "enriching",
  "ready",
  "failed",
] as const satisfies readonly Schemas["ReportState"][];

export function latestJob(
  id: number,
  kind: Schemas["JobKind"],
  state: Schemas["JobState"],
  error: string | null = null,
): LatestJob {
  return { id, kind, state, error };
}

export function report(more: Partial<Report> = {}): Report {
  return {
    id: ID,
    state: "ready",
    title: TITLE,
    publisher: "Sample Publisher Five",
    published_on: "2026-10-22",
    source_url: "https://example.invalid/reports/supply-chain",
    final_url: "https://example.invalid/reports/supply-chain",
    filename: "supply-chain.pdf",
    mime_type: "application/pdf",
    content_hash: "c".repeat(64),
    draft_revision: 3,
    line_count: 412,
    cluster_id: 1,
    review_mode: "operator",
    confirmed_at: "2026-10-23T09:12:00Z",
    ingested_at: "2026-10-22T16:40:00Z",
    updated_at: "2026-10-23T10:02:00Z",
    latest_job: latestJob(871, "indexing", "succeeded"),
    quality: 0.91,
    actors: ["Lazarus Group"],
    active_extraction_id: 88,
    quality_score: 0.91,
    quality_breakdown: null,
    quality_override: null,
    summary: { behaviors: 31, technical_details: 40, commands: 14, figures: 4 },
    techniques: [
      "T1027",
      "T1055.003",
      "T1059.004",
      "T1059.006",
      "T1072",
      "T1078",
      "T1105",
      "T1195.002",
      "T1552.001",
      "T1553.002",
      "T1562.001",
      "T1569.002",
      "T1570",
    ],
    cluster: { id: 1, name: "Build pipeline intrusions" },
    tags: [
      { id: 12, key: "priority", value: "high" },
      { id: 11, key: "sector", value: "software" },
    ],
    campaigns: [],
    duplicates: [
      {
        id: 171,
        state: "ready",
        title: "Build pipeline compromise (mirror copy)",
        ingested_at: "2026-10-20T08:00:00Z",
        same_content: true,
        same_url: false,
      },
    ],
    intake: null,
    ...more,
  };
}

/** The report in a state before its evidence: nothing extracted yet. */
export function unready(state: Schemas["ReportState"], more: Partial<Report> = {}): Report {
  return report({
    state,
    active_extraction_id: null,
    quality: null,
    quality_score: null,
    summary: null,
    techniques: [],
    actors: [],
    confirmed_at: state === "ingesting" || state === "awaiting_review" ? null : "2026-10-23T09:12:00Z",
    line_count: state === "ingesting" ? null : 412,
    latest_job: latestJob(860, "ingest", "succeeded"),
    ...more,
  });
}

const MODEL_RUN: Mapping["run"] = { id: 301, kind: "model", created_at: "2026-10-23T10:00:00Z" };
const NEW_RUN: Mapping["run"] = { id: 340, kind: "model", created_at: "2026-11-11T10:00:00Z" };
const REMAP_RUN: Mapping["run"] = {
  id: 322,
  kind: "upgrade_remap",
  created_at: "2026-11-11T10:00:00Z",
};

export function mapping(
  id: number,
  attack_id: string,
  name: string,
  more: Partial<Mapping> = {},
): Mapping {
  return {
    id,
    attack_id,
    name,
    attack_version: "18.1",
    run: MODEL_RUN,
    classification: "supported",
    confidence: "high",
    rationale: null,
    needs_review: false,
    review_reason: null,
    remapped_from: null,
    ...more,
  };
}

const lines = (start: number, end: number): Citation => ({
  start_line: start,
  end_line: end,
  figure_id: null,
  figure_ordinal: null,
});
const figure = (ordinal: number): Citation => ({
  start_line: null,
  end_line: null,
  figure_id: 30 + ordinal,
  figure_ordinal: ordinal,
});

export function behavior(id: number, statement: string, more: Partial<Behavior> = {}): Behavior {
  return {
    id,
    ordinal: id - 4100,
    statement,
    classification: "report_supported",
    confidence: "high",
    uncertainties: [],
    verified: false,
    verified_at: null,
    sources: [],
    mappings: [],
    procedures: [],
    actors: [],
    tools: [],
    targets: [],
    ...more,
  };
}

/** The IDs of the five sample behaviors: B15 to B19. */
export const B = { account: 4115, package: 4116, thread: 4117, signing: 4118, deploy: 4119 };

export type Mappings = "18.1" | "remapped" | "no reasons" | "20.1";

const RATIONALE = {
  account: "the report states the account was accessed with valid credentials and used to publish the package.",
  package: "execution happens inside the package install hook, through the Python interpreter.",
  thread: "the text names suspension of an existing thread and a context rewrite to point it at the mapped section.",
  signing: "inferred from the signed artifact and the agent configuration the report describes.",
  deploy: "delivery relies on the existing deployment mechanism rather than new infrastructure.",
};

function mappingsOf(option: Mappings): Record<keyof typeof B, Mapping[]> {
  if (option === "18.1" || option === "20.1") {
    const on = option === "18.1" ? {} : { attack_version: "20.1", run: NEW_RUN };
    return {
      account: [
        mapping(501, "T1078", "Valid Accounts", { ...on, rationale: RATIONALE.account }),
        mapping(502, "T1195.002", "Compromise Software Supply Chain", on),
      ],
      package: [
        mapping(503, "T1195.002", "Compromise Software Supply Chain", { ...on, rationale: RATIONALE.package }),
        mapping(504, "T1059.006", "Python", on),
        mapping(505, "T1059.004", "Unix Shell", on),
      ],
      thread: [mapping(506, "T1055.003", "Thread Execution Hijacking", { ...on, rationale: RATIONALE.thread })],
      signing: [
        mapping(507, "T1552.001", "Credentials In Files", { ...on, classification: "inferred", rationale: RATIONALE.signing }),
        mapping(508, "T1553.002", "Code Signing", { ...on, classification: "inferred" }),
      ],
      deploy: [mapping(509, "T1072", "Software Deployment Tools", { ...on, classification: "inferred", rationale: RATIONALE.deploy })],
    };
  }
  const reasons = option === "remapped";
  const on = { attack_version: "20.1", run: REMAP_RUN };
  const from = (attack_id: string) => ({ attack_id, attack_version: "18.1" });
  const flag = (reason: Schemas["ReviewReason"]) => ({
    needs_review: true,
    review_reason: reasons ? reason : null,
  });
  return {
    account: [
      mapping(601, "T1078", "Valid Accounts", { ...on, ...flag("revoked"), remapped_from: from("T1078"), rationale: RATIONALE.account }),
      mapping(602, "T1195.002", "Compromise Software Supply Chain", { ...on, remapped_from: from("T1195.002") }),
    ],
    package: [
      mapping(603, "T1195.002", "Compromise Software Supply Chain", { ...on, remapped_from: from("T1195.002"), rationale: RATIONALE.package }),
      mapping(604, "T1059", "Command and Scripting Interpreter", { ...on, ...flag("merged"), remapped_from: from("T1059.006") }),
    ],
    // Not in 20.1: the mapping stays where it was, flagged.
    thread: [mapping(506, "T1055.003", "Thread Execution Hijacking", { ...flag("left_behind"), rationale: RATIONALE.thread })],
    signing: [
      mapping(607, "T1552.001", "Credentials In Files", { ...on, classification: "inferred", remapped_from: from("T1552.001"), rationale: RATIONALE.signing }),
      mapping(608, "T1553", "Subvert Trust Controls", { ...on, classification: "inferred", remapped_from: from("T1553.002") }),
    ],
    deploy: [
      mapping(609, "T1072", "Software Deployment Tools", { ...on, ...flag("deprecated"), classification: "inferred", remapped_from: from("T1072"), rationale: RATIONALE.deploy }),
    ],
  };
}

const DETAILS: Detail[] = [
  {
    id: 921,
    behavior_id: B.thread,
    kind: "api_call",
    value: "NtMapViewOfSection → SetThreadContext → ResumeThread",
    platform: "Windows",
    privilege_required: null,
    start_line: 104,
    end_line: 104,
    figure_id: null,
    figure_ordinal: null,
  },
  {
    id: 922,
    behavior_id: B.package,
    kind: "command_line",
    value: "python setup.py install → base64-decoded exec() → HTTPS GET for stage two",
    platform: "Linux",
    privilege_required: null,
    start_line: 72,
    end_line: 72,
    figure_id: null,
    figure_ordinal: null,
  },
];

function mention(
  id: number,
  kind: Schemas["EntityKind"],
  text: string,
  // Of the name's kind unless its own is given.
  entity: { id: number; name: string; kind?: Schemas["EntityKind"] } | null,
  status: Schemas["MentionStatus"] = "resolved",
): Mention {
  return {
    id,
    surface_text: text,
    entity_kind: kind,
    status,
    entity: entity === null ? null : { kind, ...entity },
    start_line: 14,
    end_line: 14,
    figure_id: null,
    figure_ordinal: null,
  };
}

const MENTIONS: Mention[] = [
  mention(1, "actor", "Lazarus Group", { id: 44, name: "Lazarus Group" }),
  mention(2, "tool", "PyInstaller", { id: 51, name: "PyInstaller" }),
  mention(3, "tool", "mimikatz", { id: 36, name: "Mimikatz" }),
  mention(4, "tool", "Mimikatz", { id: 36, name: "Mimikatz" }),
  mention(5, "malware", "BuildDrop", null, "unresolved"),
  mention(6, "tool", "setup.py", null, "rejected"),
];

export const NOTICE =
  "Behaviors and mappings are a model's reading of an untrusted report. A citation is checked to exist, not to support the statement: read the cited lines before relying on a behavior that is not verified.";

/** The evidence of the sample report, with its mappings as the artboard's
    `mappings` setting has them. */
export function evidence(option: Mappings = "18.1", more: Partial<Evidence> = {}): Evidence {
  const mapped = mappingsOf(option);
  return {
    report_id: ID,
    extraction: {
      id: 88,
      active: true,
      created_at: "2026-10-23T09:40:00Z",
      model_alias: "extraction",
      model_id: "sample-model-1",
      prompt_version: "extraction-3",
    },
    attribution: null,
    targeting: null,
    targets: [],
    notice: NOTICE,
    limitations: [
      "hostnames and account names are redacted in the report",
      "figure F2 was only partly legible.",
    ],
    behaviors: [
      behavior(
        B.account,
        "A maintainer account for a build dependency is taken over through a reused password, and a new package version is published from it.",
        { verified: true, verified_at: "2026-10-24T08:00:00Z", sources: [lines(52, 60)], mappings: mapped.account },
      ),
      behavior(
        B.package,
        "A trojanized Python package runs an obfuscated post-install script on the build agent, which downloads the second stage.",
        { verified: true, verified_at: "2026-10-24T08:05:00Z", sources: [lines(71, 88)], mappings: mapped.package },
      ),
      behavior(
        B.thread,
        "The implant maps a section into the target and redirects an existing thread to it by rewriting the thread context, without creating a remote thread.",
        { sources: [lines(96, 117), figure(3)], mappings: mapped.thread },
      ),
      behavior(
        B.signing,
        "Signing credentials are read from the build agent's environment and used to sign a modified release artifact.",
        {
          classification: "inferred",
          confidence: "medium",
          uncertainties: ["the report shows the signed artifact but not how the credentials were read."],
          sources: [lines(131, 140)],
          mappings: mapped.signing,
        },
      ),
      behavior(
        B.deploy,
        "The modified artifact is pushed to the release channel by the pipeline's own deploy job, so downstream hosts install it as a normal update.",
        {
          classification: "inferred",
          confidence: "low",
          uncertainties: ["distribution is described in one sentence without logs."],
          sources: [lines(152, 158)],
          mappings: mapped.deploy,
        },
      ),
    ],
    // Copies: a test may change what it was given.
    technical_details: DETAILS.map((detail) => ({ ...detail })),
    mentions: MENTIONS.map((mention) => ({ ...mention })),
    ...more,
  };
}

/** The text of the lines the sample behaviors cite; any other line is "Line N of the report." */
const TEXT: Record<number, string> = {
  51: "### Initial access",
  52: "The maintainer account for the dependency was accessed with a",
  53: "password that also appeared in an unrelated credential dump.",
  54: "No second factor was enrolled on the account.",
  55: "",
  59: "Version 4.2.1 was published from the account eleven minutes",
  60: "after the first successful sign-in.",
  61: "",
  95: "### Stage two: in-memory execution",
  96: "The second stage never writes its payload to disk. It starts",
  97: "a signed updater binary that is already present on the build",
  98: "agent and suspends its main thread.",
  99: "",
  100: "A section object backed by the decrypted payload is created",
  101: "and mapped into the updater process with read and execute",
  102: "protection. No remote thread is created.",
  103: "",
  117: "The updater continues to run and exits normally afterwards.",
  118: "",
};

export const LINE_COUNT = 412;

export function lineText(n: number): string {
  return TEXT[n] ?? `Line ${n} of the report.`;
}

/** `GET /reports/{id}/source` for the `lines` of a call, as the service numbers them. */
function source(call: Call): TextOut {
  const asked = call.query["lines"]?.[0] ?? `1-${LINE_COUNT}`;
  const [from, to] = asked.split("-").map(Number) as [number, number | undefined];
  const end = Math.min(to ?? from, LINE_COUNT);
  const text = Array.from({ length: end - from + 1 }, (_, index) => {
    const n = from + index;
    return `L${String(n).padStart(6, "0")}: ${lineText(n)}`;
  }).join("\n");
  return { report_id: ID, line_count: LINE_COUNT, start_line: from, end_line: end, text };
}

/** The enriched text of a report of five lines with one figure, and what
    "Copy enriched Markdown" makes of it. */
export const ENRICHED: TextOut = {
  report_id: ID,
  line_count: 5,
  start_line: 1,
  end_line: 5,
  text: [
    "L000001: # Supply chain implant in build pipelines",
    "L000002: ",
    "L000003: ![Figure 1: intrusion timeline](F1)",
    "<<< figure F1 >>>",
    "Description: Horizontal timeline of the intrusion.",
    "L000009: a line of the figure's own text that looks numbered",
    "<<< end figure F1 >>>",
    "L000004: <b>Hostnames</b> are [redacted](javascript:alert(1)).",
    "L000005:   indented, and L000001: is kept inside a line",
  ].join("\n"),
};

export const ENRICHED_COPIED = [
  "# Supply chain implant in build pipelines",
  "",
  "![Figure 1: intrusion timeline](F1)",
  "<<< figure F1 >>>",
  "Description: Horizontal timeline of the intrusion.",
  "L000009: a line of the figure's own text that looks numbered",
  "<<< end figure F1 >>>",
  "<b>Hostnames</b> are [redacted](javascript:alert(1)).",
  "  indented, and L000001: is kept inside a line",
].join("\n");

export const FIGURE: FigureDetail = {
  id: 33,
  ordinal: 3,
  anchor_line: 110,
  caption: "Injection routine, decompiled",
  source_url: null,
  width: 1200,
  height: 800,
  relevance: "relevant",
  relevance_source: "operator",
  description: "Decompiled routine showing the section mapping call followed by the thread context write.",
  ocr_text: "NtMapViewOfSection(...)",
};

export function technique(more: Partial<TechniqueOut> = {}): TechniqueOut {
  return {
    attack_id: "T1055.003",
    attack_version: "18.1",
    name: "Thread Execution Hijacking",
    description:
      "Adversaries may inject malicious code into hijacked processes in order to evade process-based defenses as well as possibly elevate privileges.",
    tactics: ["defense-evasion", "privilege-escalation"],
    platforms: ["Windows"],
    data_sources: [],
    detection: null,
    url: "https://attack.mitre.org/techniques/T1055/003",
    deprecated: false,
    revoked: false,
    revoked_by: null,
    parent: { attack_id: "T1055", name: "Process Injection" },
    subtechniques: [],
    ...more,
  };
}

function mappedBehavior(id: number): TechniqueReport["behaviors"][number] {
  return {
    id,
    ordinal: id % 100,
    statement: "A behavior mapped to the technique.",
    classification: "report_supported",
    verified: false,
    sources: [],
    mappings: [],
  };
}

export function techniqueReport(
  id: number,
  title: string | null,
  published_on: string | null,
  behaviors: number,
): TechniqueReport {
  return {
    id,
    title,
    publisher: "Sample Publisher Two",
    published_on,
    ingested_at: "2026-11-04T10:00:00Z",
    cluster_id: null,
    quality: 0.8,
    behaviors: Array.from({ length: behaviors }, (_, index) => mappedBehavior(id * 100 + index)),
  };
}

/** The three reports of the artboard's technique panel. */
export const TECHNIQUE_REPORTS: TechniqueReport[] = [
  techniqueReport(211, "Edge device persistence in telecom networks", "2026-11-04", 1),
  techniqueReport(210, "Help desk social engineering to cloud takeover", "2026-11-03", 3),
  techniqueReport(ID, TITLE, "2026-10-22", 2),
];

export function procedure(
  id: number,
  name: string,
  technique_attack_id = "T1055.003",
  platform: string | null = "Windows",
): Procedure {
  return { id, name, technique_attack_id, platform, description: null };
}

export const PROCEDURES: Procedure[] = [
  procedure(72, "Sample procedure two for T1055.003"),
  procedure(71, "Sample procedure one for T1055.003"),
];

export type Given = {
  report?: Report;
  evidence?: Evidence;
  releases?: Release[];
  clusters?: Cluster[];
  campaigns?: Campaign[];
  figures?: Schemas["FigureOut"][];
};

/** Answers what a report's page reads: the report, its evidence, the
    releases, and what its panels ask for. A test that is about one of
    them gives its own answer afterwards. */
export function answerReport(api: Api, given: Given = {}): void {
  const one = given.report ?? report();
  api.answer("get", "/reports/{report_id}", one);
  api.answer("get", "/reports/{report_id}/evidence", given.evidence ?? evidence());
  api.answer("get", "/attack/versions", given.releases ?? RELEASES);
  api.answer("get", "/clusters", given.clusters ?? CLUSTERS);
  // With `lines`, the lines a behavior cites; without, the whole text (the Full text tab).
  api.answer("get", "/reports/{report_id}/source", (call) =>
    call.query["lines"] === undefined ? fullText() : source(call),
  );
  api.answer("get", "/reports/{report_id}/figures", figureList(given.figures));
  api.answer("get", "/reports/{report_id}/figures/{ordinal}", (call) =>
    figureDetail(ordinalOf(call), given.figures),
  );
  api.answer("get", "/reports/{report_id}/figures/{ordinal}/image", () => raw(PNG, "image/png"));
  api.answer("get", "/techniques/{attack_id}", (call) =>
    technique({
      attack_id: call.params["attack_id"]!,
      attack_version: call.query["version"]?.[0] ?? "20.1",
    }),
  );
  api.answer("get", "/techniques/{attack_id}/reports", TECHNIQUE_REPORTS);
  api.answer("get", "/procedures", (call) =>
    PROCEDURES.filter((one) => one.technique_attack_id === call.query["technique"]?.[0]),
  );
  api.answer("get", "/campaigns", given.campaigns ?? CAMPAIGNS);
}

// What changes a report: the campaigns of the artboard's link dialog, and
// what the service answers to each write.

function campaignOf(
  id: number,
  name: string,
  status: Schemas["CampaignStatus"],
  period_start: string,
  period_end: string,
): Campaign {
  return {
    id,
    name,
    status,
    period_start,
    period_end,
    objective: null,
    reports: 0,
    behaviors: 0,
    briefs: 0,
    created_at: "2026-07-01T09:00:00Z",
    updated_at: "2026-07-01T09:00:00Z",
  };
}

/** The six campaigns of the artboard, as `GET /campaigns` lists them: newest first. */
export const CAMPAIGNS: Campaign[] = [
  campaignOf(6, "December 2026 · Remote management tool abuse", "planned", "2026-12-01", "2026-12-18"),
  campaignOf(5, "November 2026 · Mail tenant takeover", "active", "2026-11-02", "2026-11-27"),
  campaignOf(4, "October 2026 · Ransomware precursor activity", "completed", "2026-10-05", "2026-10-30"),
  campaignOf(3, "September 2026 · Cloud storage exfiltration", "completed", "2026-09-07", "2026-09-25"),
  campaignOf(2, "August 2026 · Supplier VPN access", "cancelled", "2026-08-03", "2026-08-21"),
  campaignOf(1, "July 2026 · Web shell persistence", "completed", "2026-07-06", "2026-07-24"),
];

/** A campaign as a report names it: with the behaviors of the report linked in it. */
export function linkedTo(id: number, behaviors = 0, superseded = 0): CampaignRef {
  const campaign = CAMPAIGNS.find((one) => one.id === id)!;
  return {
    id,
    name: campaign.name,
    status: campaign.status,
    behaviors,
    superseded_behaviors: superseded,
  };
}

/** The artboard's `linkDialog: open with links`: December, and October with two behaviors. */
export const LINKS: CampaignRef[] = [linkedTo(6), linkedTo(4, 2)];

/** What `PATCH /reports/{id}` and `PUT /reports/{id}/cluster` answer: the
    report without what only its detail has. */
export function reportOut(of: Report, more: Partial<ReportOut> = {}): ReportOut {
  return {
    id: of.id,
    state: of.state,
    title: of.title,
    publisher: of.publisher,
    published_on: of.published_on,
    source_url: of.source_url,
    final_url: of.final_url,
    filename: of.filename,
    mime_type: of.mime_type,
    content_hash: of.content_hash,
    draft_revision: of.draft_revision,
    line_count: of.line_count,
    cluster_id: of.cluster_id,
    review_mode: of.review_mode,
    confirmed_at: of.confirmed_at,
    ingested_at: of.ingested_at,
    updated_at: "2026-11-13T10:00:05Z",
    ...more,
  };
}

/** The job a re-run queues. */
export function queued(id: number, kind: Schemas["JobKind"]): Job {
  return {
    id,
    kind,
    state: "queued",
    report_id: ID,
    campaign_id: null,
    attack_version: kind === "technique_mapping" ? "20.1" : null,
    attempts: 0,
    error: null,
    import_summary: null,
    feed_item_id: null,
    created_at: "2026-11-13T10:00:05Z",
    run_after: "2026-11-13T10:00:05Z",
    started_at: null,
    heartbeat_at: null,
    finished_at: null,
  };
}
