// The brief page: what it says and what it works out from the service's
// answers. Pure: no React, no requests.
import type { components } from "../api/schema";
import { linesWords, techniqueChips } from "../campaigns/words";
import { countOf, formatCount, formatDate } from "../components/formats";
import { rowId } from "../report/address";
import { tagText } from "../report/words";

type Schemas = components["schemas"];
export type Brief = Schemas["BriefOut"];
export type BriefListed = Schemas["BriefListed"];
export type TaggedBrief = Schemas["TaggedBrief"];
export type Reference = Schemas["BriefBehaviorOut"];
export type Source = Schemas["BriefSourceOut"];
export type Step = Schemas["Step"];
export type Tag = Schemas["TagOut"];
export type Citation = Schemas["Citation"];

export { linesWords, tagText, techniqueChips };

// The address: `tag` is the ID of the tag whose list of briefs is open.

export function readTag(params: URLSearchParams): number | null {
  return rowId(params.get("tag") ?? "");
}

export function writeTag(tagId: number | null, before: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(before);
  if (tagId === null) next.delete("tag");
  else next.set("tag", String(tagId));
  return next;
}

// The header.

export function titleOf(brief: Pick<Brief, "version">): string {
  return `Emulation brief · version ${brief.version}`;
}

/** "Drafted 2026-11-09 from 3 reports and 9 behaviors. Read only: …". */
export function draftedLine(brief: Pick<Brief, "created_at" | "sources" | "behaviors">): string {
  return `Drafted ${formatDate(brief.created_at)} from ${countOf(brief.sources, "report")} and ${countOf(brief.behaviors, "behavior")}. Read only: to change it, re-link on the campaign and draft a new version.`;
}

/** The version before this one, for "← Version 2": the newest of the
    campaign's versions that is older. Null for the first. */
export function previousVersion(
  versions: readonly BriefListed[] | undefined,
  brief: Pick<Brief, "version">,
): BriefListed | null {
  let found: BriefListed | null = null;
  for (const one of versions ?? []) {
    if (one.version < brief.version && (found === null || one.version > found.version)) found = one;
  }
  return found;
}

// The two notices.

export type NoticeWords = { strong: string; rest: string };

export function supersededCount(brief: Pick<Brief, "referenced_behaviors">): number {
  return brief.referenced_behaviors.filter((reference) => reference.superseded).length;
}

/** "2 references are superseded. Their report was extracted again …". */
export function supersededNotice(count: number): NoticeWords {
  return count === 1
    ? {
        strong: "1 reference is superseded.",
        rest: " Its report was extracted again after this brief was drafted. The brief keeps its original content; the affected step is marked below.",
      }
    : {
        strong: `${formatCount(count)} references are superseded.`,
        rest: " Their report was extracted again after this brief was drafted. The brief keeps its original content; the affected steps are marked below.",
      };
}

export function deletedCounts(brief: Pick<Brief, "source_reports" | "referenced_behaviors">): {
  sources: number;
  behaviors: number;
} {
  return {
    sources: brief.source_reports.filter((source) => source.deleted).length,
    behaviors: brief.referenced_behaviors.filter((reference) => reference.deleted).length,
  };
}

/** "1 source report was deleted. The brief keeps its original content. …". */
export function deletedNotice(sources: number, behaviors: number): NoticeWords {
  const one = sources === 1;
  const lost =
    behaviors === 0
      ? ""
      : ` ${one ? "Its" : "Their"} ${countOf(behaviors, "behavior")} from ${one ? "that report" : "those reports"} can no longer be opened.`;
  return {
    strong: one ? "1 source report was deleted." : `${formatCount(sources)} source reports were deleted.`,
    rest: ` The brief keeps its original content.${lost} ${one ? "The report is" : "The reports are"} marked under "Drafted from".`,
  };
}

// The steps.

/** "01", "02", … "10". */
export function stepNumber(index: number): string {
  return String(index + 1).padStart(2, "0");
}

/** "suggested action · A-1890 OAuth consent grant". */
export function actionChip(action: Step["actions"][number]): string {
  return `suggested action · ${action.external_id} ${action.name}`;
}

/** One behavior a step emulates, as the page has it: the reference of the
    brief, or nothing when the brief has no reference for the ID. */
export type Emulated = { id: number; reference: Reference | null };

export function emulatedBy(step: Pick<Step, "behavior_ids">, brief: Pick<Brief, "referenced_behaviors">): Emulated[] {
  return step.behavior_ids.map((id) => ({
    id,
    reference: brief.referenced_behaviors.find((one) => one.behavior_id === id) ?? null,
  }));
}

/** A step is marked when a behavior it emulates was superseded. */
export function stepSuperseded(emulated: readonly Emulated[]): boolean {
  return emulated.some((one) => one.reference?.superseded === true);
}

/** What stands for a behavior that cannot be shown. */
export function lostWords(emulated: Emulated): string {
  return emulated.reference === null
    ? `Behavior ${emulated.id} is not among this brief's references.`
    : `Behavior ${emulated.reference.behavior_id} of report ${emulated.reference.report_id} was deleted with its report.`;
}

/** What a step quotes of one of its behaviors: where the words the model
    copied were found when the brief was drafted. */
export type Quoted = {
  /** The report lines quoted, each with the address that opens them. */
  lines: { label: string; to: string }[];
  /** The other parts of the behavior quoted: "a technical detail". */
  parts: string[];
};

const PARTS: Record<string, string> = {
  detail: "a technical detail",
  statement: "its statement",
  procedure: "a linked procedure",
};

/** Null for a brief drafted before steps had citations: nothing is said. */
export function quotedBy(step: Pick<Step, "cites">, behaviorId: number, reportId: number): Quoted | null {
  if (step.cites === undefined || step.cites === null) return null;
  const quoted: Quoted = { lines: [], parts: [] };
  for (const cite of step.cites) {
    if (cite.behavior_id !== behaviorId) continue;
    if (cite.found_in === "lines" && cite.start_line !== null) {
      const [range] = citedRanges(reportId, [
        { start_line: cite.start_line, end_line: cite.end_line, figure_id: null, figure_ordinal: null },
      ]);
      if (range === undefined) continue;
      const label = range.start === range.end ? `line ${range.start}` : `lines ${range.start}–${range.end}`;
      if (!quoted.lines.some((one) => one.to === range.to)) quoted.lines.push({ label, to: range.to });
    } else {
      const part = PARTS[cite.found_in];
      if (part !== undefined && !quoted.parts.includes(part)) quoted.parts.push(part);
    }
  }
  return quoted;
}

export const QUOTES = "This step quotes ";
export const QUOTES_NOTHING =
  "This step quotes nothing of this behavior: check that it is the one the step describes.";

/** "Not found in these behaviors: `a`, `b`. …", or "" when all was found. */
export function unsourcedWords(step: Pick<Step, "unsourced">): string {
  const codes = step.unsourced ?? [];
  if (codes.length === 0) return "";
  return `Not found in these behaviors: ${codes.map((code) => `\`${code}\``).join(", ")}. The model changed it or made it up.`;
}

/** The code a step carries over, each with the numbers of the brief's
    other steps whose behaviors hold it. A behavior that is in none of the
    steps gives no number. */
export function carriedOver(
  step: Pick<Step, "elsewhere">,
  steps: readonly Pick<Step, "behavior_ids">[],
): { code: string; where: string }[] {
  return (step.elsewhere ?? []).map((one) => {
    const numbers = steps.flatMap((other, index) =>
      other !== step && other.behavior_ids.some((id) => one.behavior_ids.includes(id)) ? [index + 1] : [],
    );
    const where =
      numbers.length === 0
        ? ""
        : numbers.length === 1
          ? ` (step ${numbers[0]})`
          : ` (steps ${numbers.slice(0, -1).join(", ")} and ${numbers[numbers.length - 1]})`;
    return { code: one.code, where };
  });
}

/** "Carried over from another step, …: `a` (step 2), `b` (steps 1 and 3).",
    or "" when the step carries nothing over. */
export function elsewhereWords(step: Pick<Step, "elsewhere">, steps: readonly Pick<Step, "behavior_ids">[]): string {
  const each = carriedOver(step, steps).map((one) => `\`${one.code}\`${one.where}`);
  if (each.length === 0) return "";
  return `Carried over from another step, not in this step's behaviors: ${each.join(", ")}.`;
}

/** A source's title as drafted, or "Report 215" when none was kept. */
export function sourceTitle(source: Pick<Source, "report_id" | "title"> | undefined, reportId: number): string {
  const title = source?.title ?? null;
  return title !== null && title.trim() !== "" ? title : `Report ${reportId}`;
}

/** "Show cited lines · {report} · lines 30–44". */
export function citeLabel(open: boolean, report: string, sources: readonly Citation[]): string {
  return `${open ? "Hide" : "Show"} cited lines · ${report} · ${linesWords(sources)}`;
}

export type Range = { start: number; end: number; lines: string; to: string };

/** The line ranges a behavior cites, each as `GET …/source` takes it and
    with the address of the Full text tab at those lines. */
export function citedRanges(reportId: number, sources: readonly Citation[]): Range[] {
  const ranges: Range[] = [];
  for (const source of sources) {
    if (source.start_line === null) continue;
    const start = source.start_line;
    const end = source.end_line === null || source.end_line < start ? start : source.end_line;
    const lines = end === start ? String(start) : `${start}-${end}`;
    if (ranges.some((one) => one.lines === lines)) continue;
    ranges.push({ start, end, lines, to: `/reports/${reportId}/text?lines=${lines}` });
  }
  return ranges;
}

export type FigureLink = { ordinal: number; label: string; to: string };

/** The figures a behavior cites, each with the address that opens it. */
export function citedFigures(reportId: number, sources: readonly Citation[]): FigureLink[] {
  const ordinals = [
    ...new Set(sources.flatMap((source) => (source.figure_ordinal === null ? [] : [source.figure_ordinal]))),
  ];
  return ordinals.map((ordinal) => ({
    ordinal,
    label: `Open figure F${ordinal}`,
    to: `/reports/${reportId}/figures?figure=${ordinal}`,
  }));
}

// The aside.

export type OutlineEntry = { id: string; label: string };

/** "On this page": the six sections, four with a count. */
export function outline(content: Brief["content"]): OutlineEntry[] {
  return [
    { id: "bf-obj", label: "Objective" },
    { id: "bf-scope", label: "Actors and tools in scope" },
    { id: "bf-beh", label: `Behaviors, in order · ${formatCount(content.steps.length)}` },
    { id: "bf-plat", label: `Platforms · ${formatCount(content.platforms.length)}` },
    { id: "bf-unc", label: `Uncertainties · ${formatCount(content.uncertainties.length)}` },
    { id: "bf-not", label: `Could not be reproduced · ${formatCount(content.not_reproduced.length)}` },
  ];
}

export type SourceNote = { text: string; tone: "muted" | "amber" | "red" };

/** "4 behaviors · 2 superseded since drafting", "3 behaviors",
    "2 behaviors · report deleted, references lost". */
export function sourceNote(source: Source, references: readonly Reference[]): SourceNote {
  const own = references.filter((reference) => reference.report_id === source.report_id);
  const count = countOf(own.length, "behavior");
  if (source.deleted) return { text: `${count} · report deleted, references lost`, tone: "red" };
  const superseded = own.filter((reference) => reference.superseded).length;
  return superseded > 0
    ? { text: `${count} · ${formatCount(superseded)} superseded since drafting`, tone: "amber" }
    : { text: count, tone: "muted" };
}

/** "How it was drafted". */
export function metaRows(brief: Brief): { label: string; value: string }[] {
  return [
    { label: "Brief ID", value: String(brief.id) },
    { label: "Prompt", value: brief.prompt_version },
    { label: "Model alias", value: brief.model_alias },
    { label: "Model ID", value: brief.model_id },
    { label: "Drafting job", value: brief.job_id === null ? "not recorded" : `#${brief.job_id}` },
    { label: "Fetch", value: `GET /briefs/${brief.id}` },
  ];
}

// The briefs that carry a tag.

/** How many briefs the list of a tag asks for: the most the service gives. */
export const TAGGED_LIMIT = 200;

export function taggedTitle(tag: Pick<Tag, "key" | "value">): string {
  return `Briefs tagged ${tagText(tag)}`;
}

/** A row of the list: "campaign · version 3", "this brief · drafted 2026-11-09". */
export function taggedRow(row: TaggedBrief, briefId: number): { name: string; meta: string } {
  const drafted = `drafted ${formatDate(row.created_at)}`;
  return {
    name: `${row.campaign.name} · version ${row.version}`,
    meta: row.id === briefId ? `this brief · ${drafted}` : drafted,
  };
}

/** The line under the list. */
export function taggedFoot(rows: number): string {
  return rows >= TAGGED_LIMIT ? `Newest first. The newest ${TAGGED_LIMIT} are listed.` : "Newest first.";
}

export const NO_TAGGED = "No brief carries this tag now.";

// What a write's answer changes on the page.

export function withTags(brief: Brief, tags: Tag[]): Brief {
  return { ...brief, tags };
}

export function withoutTag(brief: Brief, tagId: number): Brief {
  return { ...brief, tags: brief.tags.filter((tag) => tag.id !== tagId) };
}

// The export's line.

export const COPIED =
  "Copied. The Markdown has the outline, every step with its citations, and the superseded marks.";
export const NOT_COPIED =
  'Not copied: the browser did not allow this page to write to the clipboard. "Download .md" saves the same text.';

export function savedWords(name: string): string {
  return `Saved as ${name}`;
}

export const NOT_SAVED = "Not saved: the browser did not make the file.";
