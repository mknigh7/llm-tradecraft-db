// A brief as Markdown (design 8.6, "A brief as Markdown"): what "Copy as
// Markdown" copies and "Download .md" saves. No endpoint returns
// Markdown; this builds it from `GET /briefs/{id}`.
//
// The layout is the design's, line for line, so that two exports of one
// brief are the same bytes: nothing here reads the time, the time zone or
// the locale. The date is the day of `created_at` in UTC. Lines end with
// a line feed and the file ends with one.
//
// Every string from the API is untrusted and is escaped so that it cannot
// become markup (`one`, `prose`): it cannot add a link, an image, a
// heading, a list, a table, emphasis or HTML to the file.
//
// - The characters that can start markup anywhere are written with a
//   backslash before them; what can start markup only at the start of a
//   line (a list's marker, the line under a heading) is escaped there.
// - A word that holds an address (`://`, `www.`, `@`) is written as code,
//   between backticks. A backslash does not stop a Markdown reader from
//   making a link of a bare address: GitHub's flavour finds addresses in
//   the text after the escapes are taken away. Code is never searched.
// - A string that stands on one line (a title, a statement, a name) has
//   its line breaks and runs of white space turned into one space. The
//   objective and a procedure keep their lines: each ends with two spaces,
//   which is a line break in Markdown, and an empty line stays one.
import type { components } from "../api/schema";
import { carriedOver } from "./words";

type Schemas = components["schemas"];
export type Brief = Schemas["BriefOut"];
type Reference = Schemas["BriefBehaviorOut"];
type Behavior = Schemas["BehaviorOut"];
type Step = Schemas["Step"];

/** The name of the saved file. */
export function briefFileName(brief: Pick<Brief, "campaign" | "version">): string {
  return `brief-${brief.campaign.id}-v${brief.version}.md`;
}

// What can open markup wherever it stands: an escape, code, emphasis, a
// link or an image, HTML and a quote, a table, a strike-through, an
// entity, a heading (and the closing marks of one). An underscore between
// two letters or digits (`report_supported`, `C2_HOST`) opens and closes
// nothing in Markdown, and stays as it is.
const ANYWHERE = /[\\`*[\]<>|~&#]|(?<![A-Za-z0-9])_|_(?![A-Za-z0-9])/g;
// A word a Markdown reader would make a link of by itself.
const ADDRESS = /:\/\/|www\.|@/i;

/** A word as code: more backticks around it than it holds in a row. */
function code(word: string): string {
  const longest = Math.max(0, ...(word.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  const pad = word.startsWith("`") || word.endsWith("`") ? " " : "";
  return `${fence}${pad}${word}${pad}${fence}`;
}

/** One line of text, with nothing in it that is markup. */
function line(text: string): string {
  const words = text.split(/( +)/).map((word) => {
    if (word === "" || word.startsWith(" ")) return word;
    return ADDRESS.test(word) ? code(word) : word.replace(ANYWHERE, "\\$&");
  });
  return (
    words
      .join("")
      // What is markup only at the start of a line: a list's marker, a
      // numbered item, the line that makes a heading of the one above, a
      // rule, a table's alignment row.
      .replace(/^([-+=:])/, "\\$1")
      .replace(/^(\d+)([.)])/, "$1\\$2")
  );
}

/** A string that stands on one line: a name, a title, a statement. */
export function one(text: string): string {
  return line(text.replace(/\s+/g, " ").trim());
}

/** A string that keeps its lines: the objective, a procedure. */
export function prose(text: string): string {
  const lines = text
    .split(/\r\n|[\r\n\u2028\u2029]/)
    .map((each) => line(each.replace(/[\t\v\f ]+/g, " ").trim()));
  const kept: string[] = [];
  for (const each of lines) {
    // One empty line between paragraphs; none at either end.
    if (each === "" && (kept.length === 0 || kept[kept.length - 1] === "")) continue;
    kept.push(each);
  }
  while (kept[kept.length - 1] === "") kept.pop();
  return kept
    .map((each, index) => {
      const next = kept[index + 1];
      return each !== "" && next !== undefined && next !== "" ? `${each}  ` : each;
    })
    .join("\n");
}

// An instant as the service writes it: a date, a time and its zone.
const INSTANT = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;

/** The day of an instant, in UTC whatever the machine's time zone. One
    that names no zone is taken at its word, and nothing else is read as a
    date: the browser would read it by its own rules and zone. */
function day(instant: string): string {
  const found = INSTANT.exec(instant.trim());
  if (found === null) return one(instant);
  const written = found[1] ?? "";
  if (found[2] === undefined) return written;
  const time = new Date(instant.trim());
  return Number.isNaN(time.getTime()) ? written : time.toISOString().slice(0, 10);
}

const NONE = "None.";

/** "L120-L134", "L104", "F3". */
function cited(behavior: Behavior): string {
  const parts: string[] = [];
  for (const source of behavior.sources) {
    if (source.start_line !== null) {
      const end = source.end_line ?? source.start_line;
      parts.push(
        end === source.start_line ? `L${source.start_line}` : `L${source.start_line}-L${end}`,
      );
    } else if (source.figure_ordinal !== null) {
      parts.push(`F${source.figure_ordinal}`);
    }
  }
  return parts.join(", ");
}

const PARTS: Record<string, string> = {
  detail: "a technical detail",
  statement: "its statement",
  procedure: "a linked procedure",
};

/** " Step quotes: L120-L121, a technical detail.", or that it quotes
    nothing; "" for a brief drafted before steps had citations. */
function quotes(step: Step, id: number): string {
  if (step.cites === undefined || step.cites === null) return "";
  const parts: string[] = [];
  for (const cite of step.cites) {
    if (cite.behavior_id !== id) continue;
    let part = PARTS[cite.found_in] ?? "";
    if (cite.found_in === "lines" && cite.start_line !== null) {
      const end = cite.end_line === null || cite.end_line < cite.start_line ? cite.start_line : cite.end_line;
      part = end === cite.start_line ? `L${cite.start_line}` : `L${cite.start_line}-L${end}`;
    }
    if (part !== "" && !parts.includes(part)) parts.push(part);
  }
  return parts.length > 0 ? ` Step quotes: ${parts.join(", ")}.` : " Step quotes nothing of it.";
}

/** The line of one behavior a step emulates. */
function emulated(id: number, reference: Reference | undefined, step: Step): string {
  if (reference === undefined) return `- behavior ${id}: not among the brief's references.`;
  const behavior = reference.behavior;
  if (reference.deleted || behavior === null) {
    return `- behavior ${reference.behavior_id}, report ${reference.report_id}: deleted with its report.`;
  }
  const techniques = [...new Set(behavior.mappings.map((mapping) => one(mapping.attack_id)))];
  const lines = cited(behavior);
  return [
    `- B${behavior.ordinal}, report ${reference.report_id}: ${one(behavior.statement)}`,
    ` (${one(behavior.classification)}, ${one(behavior.confidence)}${behavior.verified ? "; verified" : ""}).`,
    techniques.length > 0 ? ` ${techniques.join(", ")}.` : "",
    lines !== "" ? ` Cited: ${lines}.` : "",
    quotes(step, id),
    reference.superseded ? " (superseded)" : "",
  ].join("");
}

function were(count: number, thing: string): string {
  return count === 1 ? `1 ${thing} was` : `${count} ${thing}s were`;
}

/** The whole file. */
export function briefMarkdown(brief: Brief): string {
  const { content } = brief;
  const out: string[] = [];
  const list = (items: string[]) => out.push(...(items.length > 0 ? items : [NONE]), "");
  const names = (items: string[]) => (items.length > 0 ? items.map(one).join(", ") : NONE);

  out.push(`# ${one(brief.campaign.name)}: emulation brief, version ${brief.version}`, "");
  out.push(
    `Brief ${brief.id}, drafted ${day(brief.created_at)} by ${one(brief.model_id)}, prompt ${one(brief.prompt_version)}.`,
    "",
  );

  out.push(`> ${one(brief.notice)}`);
  const deleted = brief.source_reports.filter((source) => source.deleted).length;
  const superseded = brief.referenced_behaviors.filter((reference) => reference.superseded).length;
  if (deleted > 0) out.push(`> ${were(deleted, "source report")} deleted after the brief was drafted.`);
  if (superseded > 0) {
    out.push(`> ${were(superseded, "behavior")} superseded after the brief was drafted.`);
  }
  out.push("");

  out.push("## Objective", "", prose(content.objective) || NONE, "");

  out.push("## Actors and tools in scope", "");
  out.push(`- Actors: ${names(content.actors)}`, `- Tools: ${names(content.tools)}`, "");

  out.push("## Steps", "");
  if (content.steps.length === 0) out.push(NONE, "");
  const references = new Map(
    brief.referenced_behaviors.map((reference) => [reference.behavior_id, reference]),
  );
  content.steps.forEach((step, index) => {
    out.push(`### ${index + 1}. ${one(step.title)}`, "");
    out.push(prose(step.procedure) || NONE, "");
    const unsourced = step.unsourced ?? [];
    if (unsourced.length > 0) {
      out.push(`Not found in the behaviors of this step: ${unsourced.map((each) => code(each.replace(/[\r\n]+/g, " "))).join(", ")}`, "");
    }
    const carried = carriedOver(step, content.steps);
    if (carried.length > 0) {
      const each = carried.map((one) => `${code(one.code.replace(/[\r\n]+/g, " "))}${one.where}`);
      out.push(`Carried over from another step, not in the behaviors of this step: ${each.join(", ")}`, "");
    }
    out.push("Emulates:", "");
    list(step.behavior_ids.map((id) => emulated(id, references.get(id), step)));
    if (step.actions.length > 0) {
      out.push("Suggested actions:", "");
      list(step.actions.map((action) => `- ${one(action.external_id)} ${one(action.name)}`));
    }
  });

  out.push("## Platforms", "");
  list(content.platforms.map((platform) => `- ${one(platform)}`));

  out.push("## Uncertainties", "");
  list(content.uncertainties.map((uncertainty) => `- ${one(uncertainty)}`));

  out.push("## Not reproduced", "");
  list(content.not_reproduced.map((item) => `- ${one(item.what)}: ${one(item.why)}`));

  out.push("## Sources", "");
  list(
    brief.source_reports.map((source) => {
      const title = source.title === null || source.title.trim() === "" ? "no title recorded" : one(source.title);
      return `- Report ${source.report_id}: ${title}${source.deleted ? " (deleted)" : ""}`;
    }),
  );

  // One line feed at the end of the file.
  while (out[out.length - 1] === "") out.pop();
  return `${out.join("\n")}\n`;
}
