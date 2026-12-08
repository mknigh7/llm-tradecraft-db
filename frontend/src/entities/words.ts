// The words and the small rules of Entities (the canvas's Entities
// artboard), with no browser in them: what is in the address, the order
// and the numbers of the list, a row's lines, an entity's header, how a
// name in a report was linked, what "Add alias" refuses before anything
// is sent, and the body of each write.
import type { components } from "../api/schema";
import { countOf, formatCount, formatDate } from "../components/formats";

type Schemas = components["schemas"];
export type EntityKind = Schemas["EntityKind"];
export type EntityListed = Schemas["EntityListed"];
export type EntityDetail = Schemas["EntityDetail"];
export type EntityPatch = Schemas["EntityPatch"];
export type EntitySource = Schemas["EntitySource"];
export type AliasSource = Schemas["AliasSource"];
export type ToolKind = Schemas["ToolKind"];
export type LinkedReport = Schemas["LinkedReport"];
export type LinkedMention = Schemas["LinkedMention"];

/** The kinds in the order the artboard lists them. */
export const KINDS: readonly EntityKind[] = ["actor", "tool", "malware"];

/** How many entities are asked for: the service's most for one request. */
export const LIST_LIMIT = 200;

/** The longest text the service takes as `q`. */
export const MAX_QUERY = 200;

/** The longest name the service takes as an alias. */
export const MAX_NAME = 200;

const WORD: Record<EntityKind, string> = {
  actor: "actor",
  tool: "tool",
  malware: "malware family",
};

const PLURAL: Record<EntityKind, string> = {
  actor: "Actors",
  tool: "Tools",
  malware: "Malware",
};

/** "actor", "tool", "malware family". */
export function kindWord(kind: EntityKind): string {
  return WORD[kind];
}

/** "Actors", "Tools", "Malware". */
export function kindPlural(kind: EntityKind): string {
  return PLURAL[kind];
}

export function isKind(text: string | null | undefined): text is EntityKind {
  return typeof text === "string" && (KINDS as readonly string[]).includes(text);
}

// The address.

/** The kind listed at `entities`: `kind`, or actors. */
export function readKind(params: URLSearchParams): EntityKind {
  const kind = params.get("kind");
  return isKind(kind) ? kind : "actor";
}

/** The text searched for: `q` without the spaces around it, and no
    longer than the service takes. */
export function readSearch(params: URLSearchParams): string {
  return cut(params.get("q") ?? "");
}

function cut(text: string): string {
  return text.trim().slice(0, MAX_QUERY).trim();
}

/** Whose entities are listed: everyone's, or those of one source. */
export type SourceFilter = "all" | EntitySource;

export const SOURCES: readonly SourceFilter[] = ["all", "attack", "operator", "model"];

const SOURCE_LABEL: Record<SourceFilter, string> = {
  all: "All",
  attack: "ATT&CK",
  operator: "Operator",
  model: "Model",
};

export function sourceLabel(source: SourceFilter): string {
  return SOURCE_LABEL[source];
}

/** The source listed: `source`, or all. */
export function readSource(params: URLSearchParams): SourceFilter {
  const value = params.get("source");
  return SOURCES.find((source) => source === value && source !== "all") ?? "all";
}

/** What a list asks the service for. */
export function sourceQuery(source: SourceFilter): { source?: EntitySource } {
  return source === "all" ? {} : { source };
}

function query(kind: EntityKind | null, q: string, source: SourceFilter): string {
  const params = new URLSearchParams();
  if (kind !== null && kind !== "actor") params.set("kind", kind);
  if (source !== "all") params.set("source", source);
  const text = cut(q);
  if (text !== "") params.set("q", text);
  const written = params.toString();
  return written === "" ? "" : `?${written}`;
}

/** The address of a kind's list, under the application's base. */
export function listAddress(kind: EntityKind, q = "", source: SourceFilter = "all"): string {
  return `/entities${query(kind, q, source)}`;
}

/** The address of an entity; the search and the source stay with it, so
    that the list beside it is the one it was opened from. */
export function entityAddress(
  kind: EntityKind,
  id: number,
  q = "",
  source: SourceFilter = "all",
): string {
  return `/entities/${kind}/${id}${query(null, q, source)}`;
}

// The notice, the kinds and the list.

/** The notice of names that wait, or null when none does. */
export function waiting(names: number): { head: string; text: string } | null {
  if (names <= 0) return null;
  return {
    head:
      names === 1
        ? "1 name is waiting to be resolved."
        : `${formatCount(names)} names are waiting to be resolved.`,
    text: "A name that is not an exact alias match stays unlinked until you resolve it to an entity, create a new entity from it, or reject it.",
  };
}

/** The number on a kind's button: how many the list has, "200+" when it
    is as long as one request can be. */
export function kindCount(listed: number): string {
  return listed >= LIST_LIMIT ? `${LIST_LIMIT}+` : String(listed);
}

/** "Actors, by name", or 'Actors with a name matching "bear"'. */
export function listLabel(kind: EntityKind, q: string): string {
  return q === "" ? `${PLURAL[kind]}, by name` : `${PLURAL[kind]} with a name matching "${q}"`;
}

function fold(text: string): string {
  return text.toLowerCase();
}

/** By name, ignoring case, whatever the browser's language; then the
    newest. The service lists by creation. */
export function byName<T extends Pick<EntityListed, "id" | "name">>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => {
    const left = fold(a.name);
    const right = fold(b.name);
    if (left < right) return -1;
    if (left > right) return 1;
    return b.id - a.id;
  });
}

/** The line under a row's name: the alias a search matched, when it is
    not the name itself. The list carries no other names. */
export function alsoLine(row: Pick<EntityListed, "name" | "matched_alias">): string {
  if (row.matched_alias === null || fold(row.matched_alias) === fold(row.name)) return "";
  return `also ${row.matched_alias}`;
}

/** A row's mark at the right: its ATT&CK ID, or who made it. */
export function rowMark(row: Pick<EntityListed, "attack_id" | "source">): string {
  if (row.attack_id !== null && row.attack_id !== "") return row.attack_id;
  return row.source === "attack" ? "no ATT&CK ID" : sourceChip(row.source);
}

/** "7 reports", "1 report". */
export function reportsCount(reports: number): string {
  return countOf(reports, "report");
}

const MADE: Record<EntitySource, string> = {
  attack: "from ATT&CK",
  operator: "made by an operator",
  model: "made by a model",
};

/** What the list says when it has no row. */
export function emptyWords(kind: EntityKind, q: string, source: SourceFilter = "all"): string {
  const what = source === "all" ? WORD[kind] : `${WORD[kind]} ${MADE[source]}`;
  if (q !== "") {
    // Under a source an entity of another source may have the name, and
    // a report that uses it is then linked, not waiting.
    const none = `No ${what} has a name matching that.`;
    return source === "all"
      ? `${none} If a report uses it, it will be waiting in the review queue.`
      : none;
  }
  return source === "all" ? `No ${what} is stored yet.` : `No ${what} is stored.`;
}

/** Said under a list that is as long as one request can be. */
export const FULL = `The newest ${LIST_LIMIT} are listed. Find one that is not here by its name or an alias.`;

/** Under the list. A model's answer makes an entity only where answers
    are applied (`NAME_AUTO_DECIDE`); the page is not told whether they are. */
export const CREATED =
  "New entities are created from a name in a report: by an operator in the review queue, or from a model's answer about the name.";

// Deleting an entity.

/** What becomes of the names that were resolved to a deleted entity. */
export type DeleteChoice = "again" | "reject";

/** The service deletes only what was made here: not an entity ATT&CK lists. */
export function deletable(entity: Pick<EntityDetail, "source" | "attack_id">): boolean {
  return entity.source !== "attack" && (entity.attack_id === null || entity.attack_id === "");
}

export function deleteTitle(kind: EntityKind): string {
  return `Delete this ${WORD[kind]}?`;
}

export function deleteIntro(entity: Pick<EntityDetail, "name" | "reports">): string {
  return `"${entity.name}" is removed with its aliases and its links to ${countOf(entity.reports, "report")}. This cannot be undone.`;
}

export const DELETE_LEGEND = "What becomes of the names that were resolved to it";

export const DELETE_AGAIN = {
  label: "Decide its names again",
  text: "Each is decided as a new name is: one that another entity has as an alias goes to that entity, one on the list of names that are never an entity is rejected, and the rest wait in the review queue. A model may be asked about those, and may make this entity again.",
};

export function deleteReject(kind: EntityKind): { label: string; text: string } {
  return {
    label: `It is not ${kind === "actor" ? "an" : "a"} ${WORD[kind]}: reject its names`,
    text: "The names are rejected. Its own names, and each name a report wrote for it, are remembered as never an entity: it is not made again from the next report, and the same names are rejected where they wait in other reports. A name that another entity has is not remembered.",
  };
}

export const DELETE_CHOOSE = "Choose what becomes of its names first.";

/** The parameters of `DELETE /entities/{kind}/{id}` for a choice. */
export function deleteQuery(choice: DeleteChoice): {
  mentions: "reopen" | "reject";
  remember?: boolean;
} {
  return choice === "again" ? { mentions: "reopen" } : { mentions: "reject", remember: true };
}

/** What the page says after a deletion, from the service's answer: how
    many names were resolved to the entity, and how many names it put on
    the list. It does not say how many of the first went to another entity. */
export function deletedWords(
  name: string,
  choice: DeleteChoice,
  answer: { mentions: number; remembered: number },
): string {
  const n = answer.mentions;
  const names = (did: string, done: string) =>
    n === 0
      ? "No name was resolved to it"
      : n === 1
        ? `The 1 name that was resolved to it ${did}`
        : `The ${formatCount(n)} names that were resolved to it ${done}`;
  if (choice === "again") {
    const said = names("is decided again", "are decided again");
    return n === 0
      ? `Deleted "${name}". ${said}.`
      : `Deleted "${name}". ${said}; what nothing settles waits in the review queue.`;
  }
  const kept = `${countOf(answer.remembered, "name")} ${answer.remembered === 1 ? "is" : "are"} remembered as never an entity`;
  return `Deleted "${name}". ${names("is rejected", "are rejected")}, and ${kept}.`;
}

// An entity.

export function sourceChip(source: EntitySource): string {
  if (source === "attack") return "from ATT&CK";
  return source === "model" ? "model-made" : "operator-made";
}

export function attackLine(entity: Pick<EntityDetail, "attack_id">): string {
  return entity.attack_id !== null && entity.attack_id !== ""
    ? `ATT&CK ${entity.attack_id}`
    : "No ATT&CK ID";
}

export function sourceNote(source: EntitySource): string {
  if (source === "attack") {
    return "Name and description follow ATT&CK and are updated when a newer release is imported.";
  }
  const ours = "Name and description are ours and are kept across ATT&CK imports.";
  return source === "model" ? `A model's answer about a name made this entity. ${ours}` : ours;
}

export function aliasSource(source: AliasSource): string {
  return source === "attack" ? "ATT&CK" : source;
}

/** Whether an alias is the entity's name: its box has the stronger edge. */
export function isName(entity: Pick<EntityDetail, "name">, alias: string): boolean {
  return alias === entity.name;
}

export function aliasHelp(kind: EntityKind): string {
  return `A name can belong to only one ${WORD[kind]}, ignoring case. Names in reports that match an alias exactly are linked without review.`;
}

/** The words of a tool's kinds, in the order the form lists them. */
export const TOOL_KIND: Record<ToolKind, string> = {
  open_source: "open source",
  commercial: "commercial",
  custom: "custom",
  lolbin: "LOLBin",
};

export const TOOL_KINDS = Object.keys(TOOL_KIND) as ToolKind[];

export function toolKindWord(kind: ToolKind | null): string {
  return kind === null ? "not set" : TOOL_KIND[kind];
}

export function notesHead(kind: EntityKind): string {
  return kind === "tool" ? "Can we use it" : "Notes";
}

export function notesWords(entity: Pick<EntityDetail, "reproducibility_notes">): string {
  const notes = entity.reproducibility_notes;
  return notes !== null && notes.trim() !== "" ? notes : "None written yet.";
}

/** The note over the linked reports. A model is named in it only where a
    name shown was decided by one. */
export function linkedHelp(kind: EntityKind, byModel = false): string {
  const how = byModel
    ? "whether a name matched an alias exactly, an operator chose, or a model decided"
    : "whether a name matched an alias exactly or an operator chose";
  return `Under each report: the names in it that were linked to this ${WORD[kind]}, and ${how}. Up to 20 names for a report.`;
}

/** How many of a report's behaviors belong to the entity, as a model read
    the report; "" while no model has said whose the report's behaviors are,
    and for a report an operator linked that does not name the entity. */
export function behaviorsLine(
  report: Pick<LinkedReport, "behaviors" | "mentions">,
  kind: EntityKind,
): string {
  if (report.behaviors === null) return "";
  // A link an operator made by hand has no name in the report to go by.
  if (report.behaviors === 0 && report.mentions.length === 0) return "";
  if (report.behaviors === 0) return "Named only: no behavior of the report is linked to it.";
  const count = report.behaviors === 1 ? "1 behavior" : `${formatCount(report.behaviors)} behaviors`;
  return kind === "actor" ? `${count} attributed to it` : `${count} done with it`;
}

/** Whether a name shown under these reports was decided by a model. */
export function anyByModel(reports: readonly Pick<LinkedReport, "mentions">[]): boolean {
  return reports.some((report) =>
    report.mentions.some((mention) => mention.resolved_by === "model"),
  );
}

/** "Sample Publisher One · published 2026-10-21", without what is missing. */
export function reportMeta(report: Pick<LinkedReport, "publisher" | "published_on">): string {
  const parts: string[] = [];
  if (report.publisher !== null && report.publisher !== "") parts.push(report.publisher);
  if (report.published_on !== null && report.published_on !== "") {
    parts.push(`published ${formatDate(report.published_on)}`);
  }
  return parts.join(" · ");
}

export function reportTitle(report: Pick<LinkedReport, "id" | "title">): string {
  return report.title !== null && report.title.trim() !== "" ? report.title : `Report ${report.id}`;
}

function where(mention: LinkedMention): string {
  if (mention.start_line !== null) {
    const end = mention.end_line ?? mention.start_line;
    return end === mention.start_line
      ? `line ${mention.start_line}`
      : `lines ${mention.start_line}–${end}`;
  }
  if (mention.figure_ordinal !== null) return `figure F${mention.figure_ordinal}`;
  return "";
}

const DECIDED: Record<Exclude<LinkedMention["resolved_by"], "alias">, string> = {
  operator: "chosen by an operator",
  model: "decided by a model",
};

/** 'written as "Blue Kitsune" · line 9 · chosen by an operator on 2026-10-22'. */
export function mentionLine(mention: LinkedMention): string {
  const on =
    mention.resolved_at !== null && formatDate(mention.resolved_at) !== ""
      ? ` on ${formatDate(mention.resolved_at)}`
      : "";
  const how =
    mention.resolved_by === "alias" ? "exact alias match" : `${DECIDED[mention.resolved_by]}${on}`;
  return [`written as "${mention.surface_text}"`, where(mention), how]
    .filter((part) => part !== "")
    .join(" · ");
}

/** "Showing 2 of 7 linked reports.", or "" when all are listed. */
export function moreReports(listed: number, total: number): string {
  return total > listed
    ? `Showing ${formatCount(listed)} of ${formatCount(total)} linked reports.`
    : "";
}

// The writes.

/** What "Add alias" sends, or what it says in place of sending. */
export function checkAlias(typed: string): { alias: string } | { refusal: string } {
  const alias = typed.trim();
  if (alias === "") return { refusal: "Type a name first." };
  return { alias };
}

/** The notes' form: a tool's kind ("" is "not set") and the notes. */
export type NotesForm = { toolKind: ToolKind | ""; notes: string };

export function formOf(entity: Pick<EntityDetail, "tool_kind" | "reproducibility_notes">): NotesForm {
  return { toolKind: entity.tool_kind ?? "", notes: entity.reproducibility_notes ?? "" };
}

export function typed(before: NotesForm, form: NotesForm): boolean {
  return before.toolKind !== form.toolKind || before.notes !== form.notes;
}

/** The body of `PATCH /entities/{kind}/{id}`: the notes, and for a tool
    its kind. Null clears a field: no kind chosen, no text written. Only
    a tool is sent a kind, since the service refuses one on another entity. */
export function notesPatch(kind: EntityKind, form: NotesForm): EntityPatch {
  const notes = form.notes.trim() === "" ? null : form.notes;
  return kind === "tool"
    ? { tool_kind: form.toolKind === "" ? null : form.toolKind, reproducibility_notes: notes }
    : { reproducibility_notes: notes };
}

/** The title of the notes' dialog. */
export function notesTitle(kind: EntityKind): string {
  return kind === "tool" ? "Edit tool kind and notes" : "Edit notes";
}
