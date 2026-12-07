// What a report's page sends when it changes something, and what the
// service's answer changes in what the page shows. Pure: the body of each
// write is built here from its form and tested without a browser
// (changes.test.ts).
//
// A write's answer is put into the report or the evidence the page
// shows, so that the page says what the service said at once; the read
// that follows (design 8.6: a page reads again after its own writes)
// replaces it.
import type { components } from "../api/schema";

type Schemas = components["schemas"];
type Report = Schemas["ReportDetail"];
type ReportOut = Schemas["ReportOut"];
type ReportPatch = Schemas["ReportPatch"];
type Evidence = Schemas["EvidenceOut"];
type Behavior = Schemas["BehaviorOut"];
type Mapping = Schemas["MappingOut"];
type Tag = Schemas["TagOut"];
type TagIn = Schemas["TagIn"];
type Job = Schemas["JobOut"];
type ProcedureIn = Schemas["ProcedureIn"];
type CampaignRef = Report["campaigns"][number];

// "Edit report details".

export type Details = { title: string; publisher: string; published_on: string };

/** The form's fields as the report has them: a missing one is empty. */
export function detailsOf(report: Pick<Report, "title" | "publisher" | "published_on">): Details {
  return {
    title: report.title ?? "",
    publisher: report.publisher ?? "",
    published_on: report.published_on ?? "",
  };
}

const NAMES = ["title", "publisher", "published_on"] as const;

/** The body of `PATCH /reports/{id}` for the form: only what differs
    from `before`, since the route leaves alone a field that is left out
    and clears one given as null. Spaces around a text are not sent (the
    route refuses them); a field emptied is sent as null. */
export function detailsPatch(before: Details, now: Details): ReportPatch {
  const patch: ReportPatch = {};
  for (const name of NAMES) {
    const value = now[name].trim();
    if (value === before[name].trim()) continue;
    patch[name] = value === "" ? null : value;
  }
  return patch;
}

/** True when the form would change nothing. */
export function unchanged(patch: ReportPatch): boolean {
  return Object.keys(patch).length === 0;
}

// "Override score".

/** The score typed into "Score, 0 to 1", or null when it is not one. */
export function scoreOf(text: string): number | null {
  const typed = text.trim();
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(typed)) return null;
  const score = Number(typed);
  return Number.isFinite(score) && score >= 0 && score <= 1 ? score : null;
}

export const SCORE_REFUSED = "Enter a number from 0 to 1.";

// "Add tag".

const KEY = /^[a-z0-9][a-z0-9_-]*$/;

/** The tag a form names: the key in lower case, as the form shows it,
    and the value without the spaces around it, null for a key alone. */
export function tagBody(key: string, value: string): TagIn {
  const typed = value.trim();
  return { key: key.trim().toLowerCase(), value: typed === "" ? null : typed };
}

/** What carries tags: a report, or a brief (whose page uses the same form). */
export type Tagged = "report" | "brief";

/** Why the form does not send a tag, in the artboard's words, or null. */
export function tagRefusal(
  key: string,
  value: string,
  applied: readonly Tag[],
  on: Tagged = "report",
): string | null {
  const tag = tagBody(key, value);
  if (tag.key === "") return "Enter a key.";
  if (tag.key === "campaign") {
    return on === "report"
      ? 'The key "campaign" is reserved. Use "Link to campaign" above.'
      : 'The key "campaign" is reserved: a brief belongs to its campaign.';
  }
  if (!KEY.test(tag.key))
    return "A key has lower-case letters, digits, hyphens and underscores only, and starts with a letter or a digit.";
  if (applied.some((one) => one.key === tag.key && (one.value ?? null) === tag.value))
    return `This ${on} already has that tag.`;
  return null;
}

/** The help under the two fields of the tag form. */
export function tagHelp(on: Tagged = "report"): string {
  const key =
    "A key has lower-case letters, digits, hyphens and underscores; capitals are turned into lower case. A key alone is a plain tag.";
  return on === "report"
    ? `${key} The key "campaign" is reserved; link the report to a campaign instead.`
    : `${key} The key "campaign" is reserved.`;
}

// "Create and link".

/** The body of `POST /procedures`: the platform only when one is typed. */
export function procedureBody(name: string, technique: string, platform: string): ProcedureIn {
  const where = platform.trim();
  return {
    name: name.trim(),
    technique_attack_id: technique,
    ...(where === "" ? {} : { platform: where }),
  };
}

// What an answer changes in the report shown.

/** The details as `PATCH /reports/{id}` answered. */
export function withDetails(report: Report, answer: ReportOut): Report {
  return {
    ...report,
    title: answer.title,
    publisher: answer.publisher,
    published_on: answer.published_on,
    updated_at: answer.updated_at,
  };
}

/** The override that was stored: the score in use is the override, or
    the computed one without it (design 8.5). */
export function withOverride(report: Report, override: number | null): Report {
  return { ...report, quality_override: override, quality: override ?? report.quality_score };
}

export function withTags(report: Report, tags: Tag[]): Report {
  return { ...report, tags };
}

export function withoutTag(report: Report, tagId: number): Report {
  return { ...report, tags: report.tags.filter((tag) => tag.id !== tagId) };
}

export function withCluster(report: Report, cluster: Report["cluster"]): Report {
  return { ...report, cluster, cluster_id: cluster?.id ?? null };
}

/** A campaign linked (with no behavior yet) or unlinked. */
export function withCampaign(
  report: Report,
  campaign: Pick<CampaignRef, "id" | "name" | "status">,
  linked: boolean,
): Report {
  const others = report.campaigns.filter((one) => one.id !== campaign.id);
  if (!linked) return { ...report, campaigns: others };
  if (others.length !== report.campaigns.length) return report;
  // Newest first, as the service lists them.
  const campaigns = [...others, { ...campaign, behaviors: 0, superseded_behaviors: 0 }].sort(
    (a, b) => b.id - a.id,
  );
  return { ...report, campaigns };
}

/** The job a re-run queued is the report's newest. */
export function withJob(report: Report, job: Pick<Job, "id" | "kind" | "state" | "error">): Report {
  return {
    ...report,
    latest_job: { id: job.id, kind: job.kind, state: job.state, error: job.error },
  };
}

// And in the evidence shown.

/** The behavior as `PATCH /behaviors/{id}` answered, in its place. */
export function withBehavior(evidence: Evidence, behavior: Behavior): Evidence {
  return {
    ...evidence,
    behaviors: evidence.behaviors.map((one) => (one.id === behavior.id ? behavior : one)),
  };
}

/** The mapping as `PATCH /mappings/{id}` answered, in its place. */
export function withMapping(evidence: Evidence, mapping: Mapping): Evidence {
  return {
    ...evidence,
    behaviors: evidence.behaviors.map((behavior) =>
      behavior.mappings.some((one) => one.id === mapping.id)
        ? {
            ...behavior,
            mappings: behavior.mappings.map((one) => (one.id === mapping.id ? mapping : one)),
          }
        : behavior,
    ),
  };
}
