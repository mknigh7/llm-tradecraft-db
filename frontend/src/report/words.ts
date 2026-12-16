// The words of a report's page (the canvas's ReportDetail artboard): the
// line under the title, a job's sentence, what a mapping's note and its
// "why" say, citations and where they go, and the sentences of the
// details panel. Pure, so that every member of every closed set the page
// renders has its words under test (words.test.ts reads the sets from the
// API document).
import type { components } from "../api/schema";
import { countOf, formatDate, formatQuality } from "../components/formats";

type Schemas = components["schemas"];
export type Report = Schemas["ReportDetail"];
export type Evidence = Schemas["EvidenceOut"];
export type Behavior = Schemas["BehaviorOut"];
export type Mapping = Schemas["MappingOut"];
export type Citation = Schemas["Citation"];
export type LatestJob = Schemas["LatestJob"];
export type JobKind = Schemas["JobKind"];
export type JobState = Schemas["JobState"];
export type ReportState = Schemas["ReportState"];
export type ReviewReason = Schemas["ReviewReason"];
export type Classification = Schemas["BehaviorClassification"];
export type TechniqueDetail = Schemas["TechniqueOut"];
export type TechniqueReport = Schemas["TechniqueReport"];
export type Tag = Schemas["TagOut"];
export type EntityKind = Schemas["EntityKind"];
export type CampaignRef = Report["campaigns"][number];
export type Campaign = Schemas["CampaignOut"];

const join = (parts: (string | null | undefined | false)[], by: string) =>
  parts.filter((part) => typeof part === "string" && part !== "").join(by);

const list = (items: string[]) =>
  items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

/** The heading: the title, or the report's number when it has none. */
export function reportTitle(report: { id: number; title: string | null }): string {
  return report.title !== null && report.title.trim() !== "" ? report.title : `Report ${report.id}`;
}

/** "Sample Publisher Five · published 2026-10-22 · Lazarus Group". */
export function metaLine(report: Pick<Report, "publisher" | "published_on" | "actors">): string {
  return join(
    [
      report.publisher,
      report.published_on !== null && `published ${formatDate(report.published_on)}`,
      report.actors.join(", "),
    ],
    " · ",
  );
}

/** "Actors: APT29 · Tools: Mimikatz, PsExec" for a behavior: who the
    report says did it and what it was done with, each by its entity's name
    or, while it has none, as the report writes it. "" when it has neither. */
export function behaviorNames(behavior: Pick<Behavior, "actors" | "tools">): string {
  const named = (found: Behavior["actors"]): string =>
    [...new Set(found.map((name) => name.entity?.name ?? name.name))].join(", ");
  const parts: string[] = [];
  if (behavior.actors.length > 0) parts.push(`Actors: ${named(behavior.actors)}`);
  if (behavior.tools.length > 0) parts.push(`Tools: ${named(behavior.tools)}`);
  return parts.join(" · ");
}

// A job.

/** What each kind of job is called at the start of a sentence. */
export const JOB_KIND: Record<JobKind, string> = {
  ingest: "Ingestion",
  figure_capture: "Figure capture",
  figure_enrichment: "Figure description",
  extraction: "Extraction",
  normalization: "Normalization",
  technique_mapping: "Technique mapping",
  attribution: "Attribution",
  targeting: "Targeting",
  entity_resolution: "Name resolution",
  quality_scoring: "Quality scoring",
  indexing: "Indexing",
  duplicate_detection: "Duplicate detection",
  brief_draft: "Brief drafting",
  embedding_backfill: "Embedding backfill",
  attack_import: "ATT&CK import",
  attack_remap: "ATT&CK remap",
  feed_poll: "Feed poll",
  feed_triage: "Feed triage",
  name_decision: "Name decision",
};

/** How a job's state reads after its kind: "Extraction is queued as job #435." */
export const JOB_STATE: Record<JobState, string> = {
  queued: "is queued",
  running: "is running",
  succeeded: "succeeded",
  failed: "failed",
  cancelled: "was cancelled",
};

export type JobNotice = {
  /** `mapping` and `work` are the artboard's two notices of a queued job;
      `failed` is the red pair, `ended` the muted one. */
  look: "mapping" | "work" | "failed" | "ended";
  text: string;
  /** The job's own error, shown as text after the sentence. */
  error: string | null;
  jobId: number;
};

/** The notice under the header for the report's newest job, or null when
    there is nothing to say: no job, or one that succeeded. */
export function jobNotice(report: Pick<Report, "state" | "latest_job">): JobNotice | null {
  const job = report.latest_job;
  if (job === null || job.state === "succeeded") return null;
  const kind = JOB_KIND[job.kind];
  const ready = report.state === "ready";
  const waitingToRetry = job.state === "queued" && job.error !== null && job.error !== "";
  const said = `${kind} ${waitingToRetry ? "is waiting to be tried again" : JOB_STATE[job.state]} as job #${job.id}.`;
  if (job.state === "queued" || job.state === "running") {
    const stays = !ready
      ? ""
      : job.kind === "technique_mapping"
        ? "The mappings shown here stay in place until it succeeds."
        : job.kind === "extraction"
          ? "The behaviors shown here stay in place until the whole run has finished."
          : "What is shown here stays in place until it has finished.";
    return {
      look: job.kind === "technique_mapping" ? "mapping" : "work",
      text: join([said, stays], " "),
      error: waitingToRetry ? job.error : null,
      jobId: job.id,
    };
  }
  return {
    look: job.state === "failed" ? "failed" : "ended",
    text: join([said, ready && "What is shown here is unchanged."], " "),
    error: job.error !== null && job.error !== "" ? job.error : null,
    jobId: job.id,
  };
}

/** What a report without published evidence waits for, by its state. */
export const NO_EVIDENCE: Record<ReportState, string> = {
  ingesting: "The report is being fetched and converted.",
  awaiting_review: "The converted text waits to be confirmed. The evidence is extracted after that.",
  capturing_figures: "The figures of the report are being captured.",
  awaiting_figure_selection:
    "The figures wait to be selected. The evidence is extracted after that.",
  enriching: "The evidence is being extracted.",
  ready: "The report has no published evidence.",
  failed: "A stage failed before any evidence was published.",
};

/** The review page an operator goes to for a report that waits on one. */
export function reviewLink(report: Pick<Report, "id" | "state">): { label: string; to: string } | null {
  if (report.state === "awaiting_review")
    return { label: "Confirm the text", to: `/review/${report.id}/text` };
  if (report.state === "awaiting_figure_selection")
    return { label: "Select the figures", to: `/review/${report.id}/figures` };
  return null;
}

// Behaviors and citations.

export const CLASSIFICATION: Record<Classification, string> = {
  report_supported: "report-supported",
  inferred: "inferred",
};

/** "B7": the behavior's number in its extraction (design 8.5a). */
export function behaviorLabel(behavior: Pick<Behavior, "ordinal">): string {
  return `B${behavior.ordinal}`;
}

/** The panel's title: "Behavior B7 · report-supported". */
export function behaviorTitle(behavior: Pick<Behavior, "ordinal" | "classification">): string {
  return `Behavior ${behaviorLabel(behavior)} · ${CLASSIFICATION[behavior.classification]}`;
}

export type CitePart = { label: string; to: string };

/** The parts of a behavior's citations: "L96–117" opens the Full text tab
    at those lines, "F3" the figure (the addresses of frontend/README.md). */
export function citeParts(reportId: number, sources: readonly Citation[]): CitePart[] {
  const parts: CitePart[] = [];
  for (const source of sources) {
    if (source.start_line !== null) {
      const start = source.start_line;
      const end = source.end_line === null || source.end_line < start ? start : source.end_line;
      parts.push(
        end === start
          ? { label: `L${start}`, to: `/reports/${reportId}/text?lines=${start}` }
          : { label: `L${start}–${end}`, to: `/reports/${reportId}/text?lines=${start}-${end}` },
      );
    }
    if (source.figure_ordinal !== null) {
      parts.push({
        label: `F${source.figure_ordinal}`,
        to: `/reports/${reportId}/figures?figure=${source.figure_ordinal}`,
      });
    }
  }
  return parts;
}

/** "L96–117, F3". */
export function citeLabel(sources: readonly Citation[]): string {
  return citeParts(0, sources)
    .map((part) => part.label)
    .join(", ");
}

// Mappings.

/** A release's number as the service compares it: by its parts, as numbers. */
function versionKey(version: string): number[] {
  return version.split(".").map((part) => (/^\d+$/.test(part) ? Number(part) : 0));
}

export function compareVersions(a: string, b: string): number {
  const [x, y] = [versionKey(a), versionKey(b)];
  for (let index = 0; index < Math.max(x.length, y.length); index += 1) {
    const difference = (x[index] ?? 0) - (y[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

const distinct = (values: string[]) => [...new Set(values)];
const byVersion = (values: string[]) => distinct(values).sort(compareVersions);

function mappingsOf(evidence: Evidence): Mapping[] {
  return evidence.behaviors.flatMap((behavior) => behavior.mappings);
}

/** The short note beside a mapped technique, for each reason a remap
    flags one (design 8.5a) and for a mapping it moved. */
export const REASON_NOTE: Record<ReviewReason, (mapping: Mapping, current: string | null) => string> = {
  revoked: (mapping) => `revoked in ${mapping.attack_version}`,
  deprecated: (mapping) => `deprecated in ${mapping.attack_version}`,
  merged: (mapping) =>
    mapping.remapped_from !== null && mapping.remapped_from.attack_id !== mapping.attack_id
      ? `merged from ${mapping.remapped_from.attack_id} and another mapping`
      : "merged from several mappings",
  left_behind: (mapping, current) =>
    `not in ${current ?? "the current release"} · still on ${mapping.attack_version}`,
};

export function mappingNote(
  mapping: Mapping,
  current: string | null,
): { text: string; check: boolean } {
  if (mapping.needs_review) {
    const said =
      mapping.review_reason !== null
        ? REASON_NOTE[mapping.review_reason](mapping, current)
        : mapping.run.kind === "upgrade_remap" || mapping.remapped_from !== null
          ? "flagged by the remap"
          : "flagged";
    return { text: `${said} · check`, check: true };
  }
  if (mapping.remapped_from !== null && mapping.remapped_from.attack_id !== mapping.attack_id) {
    return {
      text: `replaces ${mapping.remapped_from.attack_id} from ${mapping.remapped_from.attack_version}`,
      check: false,
    };
  }
  return { text: "", check: false };
}

const CHECK_OR_RERUN =
  "If the technique still fits the cited lines, mark it as checked. Otherwise re-run technique mapping on the report.";

/** Why a flagged mapping is to be checked, from the remap's rules (design 8.5). */
export const REASON_WHY: Record<ReviewReason, (mapping: Mapping, current: string | null) => string> = {
  revoked: (mapping) =>
    `${mapping.attack_id} is revoked in ATT&CK ${mapping.attack_version} and the release names nothing usable in its place, so the remap carried the mapping over as it was. ${CHECK_OR_RERUN}`,
  deprecated: (mapping) =>
    `${mapping.attack_id} is deprecated in ATT&CK ${mapping.attack_version} and names no replacement, so the remap carried the mapping over as it was. ${CHECK_OR_RERUN}`,
  merged: (mapping) =>
    `In ATT&CK ${mapping.attack_version} several mappings of this behavior arrive at ${mapping.attack_id}, so the remap wrote one mapping for them. It keeps the confidence and rationale of the stronger one${mapping.remapped_from !== null ? ` (${mapping.remapped_from.attack_id})` : ""}. The replaced mappings are kept, inactive. If ${mapping.attack_id} fits the cited lines, mark it as checked. Otherwise re-run technique mapping on the report.`,
  left_behind: (mapping, current) =>
    `${mapping.attack_id} is not in ${current !== null ? `ATT&CK ${current}` : "the current ATT&CK release"}, so the remap left this mapping on ${mapping.attack_version}. Marking it as checked keeps it on ${mapping.attack_version}. To map this behavior against ${current ?? "the current release"}, re-run technique mapping on the report.`,
};

export function whyFlagged(mapping: Mapping, current: string | null): string {
  if (!mapping.needs_review) return "";
  if (mapping.review_reason !== null) return REASON_WHY[mapping.review_reason](mapping, current);
  return `${mapping.run.kind === "upgrade_remap" || mapping.remapped_from !== null ? `The remap to ATT&CK ${mapping.attack_version} flagged this mapping before the service recorded why.` : "This mapping is flagged for a check and the service recorded no reason."} Read the technique and the cited lines: if it fits, mark it as checked. Otherwise re-run technique mapping on the report.`;
}

export function needsCheck(behavior: Pick<Behavior, "mappings">): boolean {
  return behavior.mappings.some((mapping) => mapping.needs_review);
}

/** How many mappings of the evidence are flagged. */
export function toCheck(evidence: Evidence): number {
  return mappingsOf(evidence).filter((mapping) => mapping.needs_review).length;
}

/** True when a remap made or flagged one of the mappings. */
function remapped(evidence: Evidence): boolean {
  return mappingsOf(evidence).some(
    (mapping) =>
      mapping.run.kind === "upgrade_remap" ||
      mapping.remapped_from !== null ||
      mapping.review_reason !== null,
  );
}

/** Whether the filter "Mapping to check" is offered. */
export function offersCheck(evidence: Evidence): boolean {
  return remapped(evidence) || toCheck(evidence) > 0;
}

/** The release the remap went to: the newest that a remap's mapping is on. */
export function remapRelease(evidence: Evidence, current: string | null): string | null {
  const made = byVersion(
    mappingsOf(evidence)
      .filter((mapping) => mapping.run.kind === "upgrade_remap")
      .map((mapping) => mapping.attack_version),
  );
  return made[made.length - 1] ?? current;
}

function checkCount(count: number): string {
  return count === 1 ? "1 mapping needs a check" : `${count} mappings need a check`;
}

/** The amber notice over the tabs, and what its button says. */
export function checkNotice(
  evidence: Evidence,
  current: string | null,
): { text: string; show: string } | null {
  const count = toCheck(evidence);
  if (count === 0) return null;
  const release = remapped(evidence) ? remapRelease(evidence, current) : null;
  const them = count === 1 ? "it" : "them";
  return {
    text: join(
      [
        `${checkCount(count)}.`,
        release !== null && `The remap to ATT&CK ${release} could not carry ${them} over cleanly.`,
        "Open each one to see why, then mark it as checked, or re-run technique mapping to replace all mappings.",
      ],
      " ",
    ),
    show: count === 1 ? "Show it" : "Show them",
  };
}

/** The releases the active mappings are on, oldest first. */
export function releasesOf(evidence: Evidence): string[] {
  return byVersion(mappingsOf(evidence).map((mapping) => mapping.attack_version));
}

/** The releases the remap carried mappings over from. */
function remappedFrom(evidence: Evidence, current: string | null): string[] {
  return byVersion(
    mappingsOf(evidence).flatMap((mapping) =>
      mapping.remapped_from !== null
        ? [mapping.remapped_from.attack_version]
        : mapping.review_reason === "left_behind" ||
            (current !== null && compareVersions(mapping.attack_version, current) < 0)
          ? [mapping.attack_version]
          : [],
    ),
  );
}

/** "Techniques · ATT&CK 18.1". */
export function techniquesHeading(evidence: Evidence | undefined): string {
  const releases = evidence === undefined ? [] : releasesOf(evidence);
  return releases.length === 0 ? "Techniques" : `Techniques · ATT&CK ${list(releases)}`;
}

/** The sentence under the technique chips of the details panel: how the
    mappings stand against the current release. `warn` sets it in amber. */
export function mapState(evidence: Evidence, current: string | null): { text: string; warn: boolean } {
  const releases = releasesOf(evidence);
  if (releases.length === 0) return { text: "No technique is mapped.", warn: false };
  if (remapped(evidence)) {
    const from = remappedFrom(evidence, current);
    const count = toCheck(evidence);
    return {
      text: `Carried over from ${from.length > 0 ? list(from) : "an earlier release"} by a remap, without a model. ${count > 0 ? `${checkCount(count)}.` : "No mapping is waiting for a check."}`,
      warn: true,
    };
  }
  if (current === null) return { text: `Made against ATT&CK ${list(releases)}.`, warn: false };
  const older = releases.filter((release) => release !== current);
  if (older.length === 0) return { text: "Made against the current release.", warn: false };
  return {
    text: `ATT&CK ${current} is the current release. ${older.length === releases.length ? "These mappings were" : "Some of these mappings were"} made against ${list(older)}.`,
    warn: true,
  };
}

/** The second line of "Record": the extraction, and its newest mapping run. */
export function recordExtraction(evidence: Evidence, current: string | null): string {
  const extraction = `extraction ${evidence.extraction.id}${evidence.extraction.active ? " (active)" : ""}`;
  const mappings = mappingsOf(evidence);
  if (mappings.length === 0) return `${extraction} · no technique mapped`;
  const newest = mappings.reduce((a, b) => (b.run.id > a.run.id ? b : a));
  const on = formatDate(newest.run.created_at);
  const ofRun = byVersion(
    mappings.filter((mapping) => mapping.run.id === newest.run.id).map((m) => m.attack_version),
  );
  if (newest.run.kind === "upgrade_remap") {
    const from = remappedFrom(evidence, current);
    return `${extraction} · remapped to ATT&CK ${list(ofRun)} on ${on}${from.length > 0 ? `, from ${list(from)}` : ""}`;
  }
  return `${extraction} · mapped against ATT&CK ${list(ofRun)} on ${on}`;
}

// The details panel.

/** "26 report-supported and 5 inferred behaviors, 14 commands and scripts, 4 relevant figures." */
export function qualitySentence(evidence: Evidence, summary: Report["summary"]): string {
  const supported = evidence.behaviors.filter((b) => b.classification === "report_supported").length;
  const inferred = evidence.behaviors.length - supported;
  const behaviors = `${supported} report-supported and ${inferred} inferred ${supported + inferred === 1 ? "behavior" : "behaviors"}`;
  if (summary === null) return `${behaviors}.`;
  return `${behaviors}, ${summary.commands === 1 ? "1 command or script" : `${summary.commands} commands and scripts`}, ${countOf(summary.figures, "relevant figure")}.`;
}

/** "Computed score. No override." */
export function qualityLine(report: Pick<Report, "quality_score" | "quality_override">): string {
  if (report.quality_override !== null) {
    return `Overridden to ${formatQuality(report.quality_override)}. ${report.quality_score !== null ? `The computed score is ${formatQuality(report.quality_score)}.` : "No score was computed."}`;
  }
  return report.quality_score !== null ? "Computed score. No override." : "Not scored yet.";
}

/** The entity chips: every entity a name of the evidence was resolved to,
    once, in the order found, and the actors linked to the report directly.
    A chip says what the entity is, which for a name taken as a tool may be
    malware and the reverse; an entity reached from both is one chip. */
export function entityChips(evidence: Evidence | undefined, actors: readonly string[]): string[] {
  const seen = new Set<string>();
  const chips: string[] = [];
  const add = (kind: EntityKind, name: string, key: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    chips.push(`${kind} · ${name}`);
  };
  const names = new Set<string>();
  for (const mention of evidence?.mentions ?? []) {
    if (mention.status !== "resolved" || mention.entity === null) continue;
    if (mention.entity.kind === "actor") names.add(mention.entity.name);
    add(mention.entity.kind, mention.entity.name, `entity:${mention.entity.id}`);
  }
  for (const actor of actors) if (!names.has(actor)) add("actor", actor, `actor-name:${actor}`);
  return chips;
}

export function unresolvedCount(evidence: Evidence | undefined): number {
  return (evidence?.mentions ?? []).filter((mention) => mention.status === "unresolved").length;
}

export function unresolvedWords(count: number): string {
  return count === 1 ? "1 mention unresolved" : `${count} mentions unresolved`;
}

/** How many technique chips the details panel shows before "+ N more". */
export const TECHNIQUES_SHOWN = 6;

export function linkedSummary(count: number): string {
  return count === 1 ? "Linked to 1 campaign" : `Linked to ${count} campaigns`;
}

/** A tag as the canvas writes it: `sector:software`, or the key alone. */
export function tagText(tag: Pick<Tag, "key" | "value">): string {
  return tag.value !== null && tag.value !== "" ? `${tag.key}:${tag.value}` : tag.key;
}

/** "report 184 · confirmed 2026-10-23 · 412 lines". */
export function recordReport(report: Pick<Report, "id" | "confirmed_at" | "line_count">): string {
  return join(
    [
      `report ${report.id}`,
      report.confirmed_at !== null ? `confirmed ${formatDate(report.confirmed_at)}` : "not confirmed",
      report.line_count !== null && countOf(report.line_count, "line"),
    ],
    " · ",
  );
}

// The technique panel.

/** The technique's status in the release the mapping records. A mapping
    the remap left behind is on a technique the current release does not
    have. */
export function techniqueStatus(
  technique: Pick<TechniqueDetail, "deprecated" | "revoked" | "revoked_by" | "attack_version">,
  leftBehind: boolean,
): { text: string; warn: boolean } {
  if (leftBehind) {
    return {
      text: `not in the current release · shown from ${technique.attack_version}`,
      warn: true,
    };
  }
  if (technique.revoked) {
    return {
      text: `revoked in this release${technique.revoked_by !== null ? ` · replaced by ${technique.revoked_by.attack_id}` : ""}`,
      warn: true,
    };
  }
  if (technique.deprecated) return { text: "deprecated in this release", warn: true };
  return { text: "in use", warn: false };
}

/** How many reports the technique panel lists. */
export const TECHNIQUE_REPORTS = 10;

/** The line beside a report in the technique panel. */
export function techniqueReportMeta(report: TechniqueReport, thisReport: number): string {
  const behaviors = countOf(report.behaviors.length, "behavior");
  if (report.id === thisReport) return `this report · ${behaviors}`;
  return join([report.published_on !== null && formatDate(report.published_on), behaviors], " · ");
}

/** The line under the technique panel's list. */
export function techniqueReportsLine(listed: number, more: boolean): string {
  if (listed === 0) return "No report with published evidence is mapped to it.";
  return more
    ? `Showing the newest ${listed} reports; more are mapped to it.`
    : `Showing ${listed === 1 ? "the 1 report" : `all ${listed} reports`} mapped to it.`;
}

/** The line under a procedure's name: "T1055.003 · Windows". */
export function procedureMeta(procedure: Schemas["ProcedureOut"], linked: boolean): string {
  return join([procedure.technique_attack_id, procedure.platform, linked && "linked"], " · ");
}

/** "Showing 5 of 31 behaviors, in report order". */
export function countLabel(shown: number, all: number): string {
  return `Showing ${shown} of ${all} ${all === 1 ? "behavior" : "behaviors"}, in report order`;
}

// What changes a report: the words of its dialogs.

/** The header's primary button: "Link to campaign", or "Campaigns · 2". */
export function linkLabel(linked: number): string {
  return linked > 0 ? `Campaigns · ${linked}` : "Link to campaign";
}

/** The same in the details panel. */
export function manageLabel(linked: number): string {
  return linked > 0 ? "Change campaign links" : "Link to campaign";
}

/** How many links an unlink takes with it: the current and the superseded ones. */
export function behaviorLinks(campaign: Pick<CampaignRef, "behaviors" | "superseded_behaviors">): number {
  return campaign.behaviors + campaign.superseded_behaviors;
}

/** "2 behaviors from this report linked", "no behaviors linked yet". */
export function behaviorsLinked(
  campaign: Pick<CampaignRef, "behaviors" | "superseded_behaviors">,
): string {
  const all = behaviorLinks(campaign);
  if (all === 0) return "no behaviors linked yet";
  const superseded =
    campaign.superseded_behaviors > 0 ? `, ${campaign.superseded_behaviors} superseded` : "";
  return `${countOf(all, "behavior")} from this report linked${superseded}`;
}

/** What unlinking takes with it, asked before it is done. */
export function unlinkWarning(links: number): string {
  return `Unlinking also removes the ${links} ${links === 1 ? "behavior link" : "behavior links"} this report has in the campaign. Briefs already drafted keep their content.`;
}

/** "2026-12-01 to 2026-12-18". */
export function periodOf(campaign: Pick<Campaign, "period_start" | "period_end">): string {
  return `${formatDate(campaign.period_start)} to ${formatDate(campaign.period_end)}`;
}

/** True for a campaign the dialog offers at first: one still to come or under way. */
export function isOpen(campaign: Pick<Campaign, "status">): boolean {
  return campaign.status === "planned" || campaign.status === "active";
}

/** The heading of the campaigns that can be linked. */
export function availableLabel(showPast: boolean): string {
  return showPast ? "Other campaigns" : "Planned and active campaigns";
}

/** What stands where the campaigns to link would be when there is none. */
export function availableEmpty(showPast: boolean): string {
  return showPast
    ? "This report is linked to every campaign."
    : "No planned or active campaign is left to link.";
}

export function pastLabel(showPast: boolean, past: number): string {
  return showPast
    ? "Hide completed and cancelled campaigns"
    : `Show completed and cancelled campaigns (${past})`;
}

/** A cluster's line in the picker: "3 reports, this one included", "2 reports". */
export function clusterMeta(reports: number, current: boolean): string {
  return current ? `${countOf(reports, "report")}, this one included` : countOf(reports, "report");
}

/** The amber box of a re-run's dialog when the report has a job under way. */
export function busyWords(job: Pick<LatestJob, "id" | "state">): string {
  return `Job #${job.id} is already ${job.state === "running" ? "running" : "queued"} for this report. A report can have one queued or running job at a time.`;
}

/** The line under the mapping dialog's title. */
export function mappingIntro(behaviors: number | null): string {
  return `The mapping model maps the ${behaviors === null ? "behaviors" : countOf(behaviors, "behavior")} of the active extraction again, against the current ATT&CK release.`;
}

/** "ATT&CK 20.1 · current release". */
export function mapsAgainst(current: string | null): string {
  return current !== null ? `ATT&CK ${current} · current release` : "the current ATT&CK release";
}

/** "Mappings now": the release, the run and its day, and what waits for a check. */
export function mapNow(evidence: Evidence, current: string | null): string {
  const mappings = mappingsOf(evidence);
  if (mappings.length === 0) return "none";
  const newest = mappings.reduce((a, b) => (b.run.id > a.run.id ? b : a));
  const on = formatDate(newest.run.created_at);
  const release = `ATT&CK ${list(releasesOf(evidence))}`;
  if (remapped(evidence)) {
    const from = remappedFrom(evidence, current);
    return join(
      [
        release,
        `remap${from.length > 0 ? ` from ${list(from)}` : ""}, ${on}`,
        `${toCheck(evidence)} to check`,
      ],
      " · ",
    );
  }
  return `${release} · model run, ${on}`;
}

/** Why a new mapping run would be made, by how the mappings stand. */
export function mapWhy(evidence: Evidence, current: string | null): string {
  const releases = releasesOf(evidence);
  if (releases.length === 0)
    return "No technique is mapped. A new run maps the behaviors against the current release.";
  if (remapped(evidence)) {
    const from = remappedFrom(evidence, current);
    return `The remap carried the ${from.length > 0 ? `${list(from)} ` : ""}mappings over without a model. A new run replaces them all, including any marked for a check.`;
  }
  // Which release is current is not known (its read failed).
  if (current === null) return "A new run maps the behaviors against the current ATT&CK release.";
  const older = releases.filter((release) => release !== current);
  if (older.length > 0) {
    return `${older.length === releases.length ? "These mappings were" : "Some of these mappings were"} made against ${list(older)}. A new run maps the behaviors directly against ${current}.`;
  }
  return "The mappings are already on the current release. A new run is only useful after the mapping model or its prompt has changed.";
}

export const MAPPING_RUN_DOES: readonly string[] = [
  "It runs as a job. The report stays ready and keeps its current mappings until the job succeeds.",
  "The new mappings then replace the current ones in one step. The replaced ones are kept for the record, but are no longer shown or searched.",
  "If the job fails, nothing changes.",
  "Behaviors, cited lines, verified marks and campaign links are not touched.",
];

/** The first sentences of "Re-run extraction". */
export function extractionIntro(summary: Report["summary"]): string {
  const figures = summary?.figures ?? 0;
  return `The extraction model reads the confirmed text${figures > 0 ? ` and the ${figures} described ${figures === 1 ? "figure" : "figures"}` : ""} again and writes a new set of behaviors. Use it after the extraction model or its prompt has changed.`;
}

export function extractionDoes(summary: Report["summary"]): string[] {
  return [
    "It runs as a chain of jobs: extraction, technique mapping, name resolution, scoring and indexing. The report stays ready and keeps what it shows now until the whole chain has finished.",
    `The new behaviors then replace the current ${summary?.behaviors ?? "ones"}. The old ones are kept for the record.`,
    "Verified marks and procedure links belong to the old behaviors and are not carried over.",
    "Campaign links to the old behaviors stay and are shown as superseded, so you can choose replacements on the campaign page.",
    "If a job fails, nothing changes.",
  ];
}

/** How many campaigns `GET /reports/{id}` lists at most. */
const MOST_CAMPAIGNS = 50;

/** What "Delete this report?" says goes with the report. */
export function deleteLines(report: Pick<Report, "summary" | "campaigns">): string[] {
  const linked = report.campaigns.length;
  const campaigns =
    linked === 0
      ? "campaigns, if it had any,"
      : `${linked >= MOST_CAMPAIGNS ? "its campaigns" : countOf(linked, "campaign")} and the behavior links in them`;
  return [
    report.summary !== null
      ? `The original file, the text, the figures, every extraction, ${countOf(report.summary.behaviors, "behavior")}, their mappings and the search entries are deleted.`
      : "The original file, the text, the figures and everything extracted from them are deleted.",
    `Its links to ${campaigns} are removed.`,
    "Briefs that cite it keep their content. Their references to this report are marked as lost.",
    "A job running for this report is stopped.",
  ];
}
