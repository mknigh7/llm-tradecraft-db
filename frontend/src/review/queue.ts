// The review queue (the canvas's ReviewQueue artboard; design 8.1b, "The
// queue"): its filter in the address, the order and the words of its
// rows, a candidate's hint, the choices a name is given, and the body of
// each decision. Pure.
import type {
  Counts,
  EntityKind,
  EntityListed,
  MentionCandidate,
  QueuedMention,
  ReportRow,
  Resolution,
} from "../api/client";
import { formatCount, formatDate, formatSpan } from "../components/formats";
import { JOB_KIND } from "../report/words";

/** What the queue shows: everything that waits, one of its four sections,
    or the names a model decided, which wait for nobody. */
export type Show = "all" | "drafts" | "figures" | "mentions" | "failed" | "decided";

/** The filters of what waits, each with its number. */
export const SHOWS: readonly Show[] = ["all", "drafts", "figures", "mentions", "failed"];

const LABEL: Record<Show, string> = {
  all: "All",
  drafts: "Text to confirm",
  figures: "Figures to select",
  mentions: "Names to resolve",
  failed: "Failed",
  decided: "Decided by a model",
};

export function showLabel(show: Show): string {
  return LABEL[show];
}

/** The filter of the address: `show`. Anything else is all. */
export function readShow(params: URLSearchParams): Show {
  const value = params.get("show");
  if (value === "decided") return "decided";
  return SHOWS.find((show) => show === value && show !== "all") ?? "all";
}

export function writeShow(show: Show, before: URLSearchParams): URLSearchParams {
  const params = new URLSearchParams(before);
  if (show === "all") params.delete("show");
  else params.set("show", show);
  return params;
}

/** Whether a section is drawn under a filter. The names a model decided
    are not part of "All": nothing in them waits. */
export function shows(show: Show, section: Exclude<Show, "all">): boolean {
  return section === "decided" ? show === "decided" : show === "all" || show === section;
}

/** The number on a chip and in a section's heading, from `GET /counts`. */
export function countFor(show: Show, counts: Counts): number {
  const drafts = counts.reports["awaiting_review"] ?? 0;
  const figures = counts.reports["awaiting_figure_selection"] ?? 0;
  const failed = counts.reports["failed"] ?? 0;
  switch (show) {
    case "drafts":
      return drafts;
    case "figures":
      return figures;
    case "mentions":
      return counts.unresolved_mentions;
    case "failed":
      return failed;
    case "decided":
      // The service counts only what waits.
      return 0;
    case "all":
      return drafts + figures + counts.unresolved_mentions + failed;
  }
}

/** The line under the heading. */
export function leadWords(total: number): string {
  const waiting =
    total === 0
      ? "Nothing is waiting on you."
      : total === 1
        ? "1 item is waiting on you."
        : `${formatCount(total)} items are waiting on you.`;
  return `${waiting} Nothing here moves until you act. Oldest first.`;
}

/** The three report states the queue lists, and how many of each it asks for. */
export const QUEUE_STATES = ["awaiting_review", "awaiting_figure_selection", "failed"] as const;
export const QUEUE_LIMIT = 200;

/** The longest wait first: by `updated_at`, which is when the report
    came to its state unless its details were edited since (design gaps,
    B10), then by ID. */
export function oldestFirst<T extends Pick<ReportRow, "id" | "updated_at">>(rows: readonly T[]): T[] {
  return [...rows].sort(
    (a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at) || a.id - b.id,
  );
}

const SOURCE: Record<string, string> = {
  "application/pdf": "PDF",
  "text/html": "web page",
  "text/plain": "plain text",
  "text/markdown": "Markdown",
};

/** "Sample Publisher One · PDF": the publisher and the kind of source,
    each left out when the report has none. */
export function reportMeta(report: Pick<ReportRow, "publisher" | "mime_type">): string {
  const kind = SOURCE[(report.mime_type ?? "").split(";")[0]!.trim().toLowerCase()];
  return [report.publisher ?? "", kind ?? ""].filter((part) => part !== "").join(" · ");
}

export function reportTitle(report: Pick<ReportRow, "id" | "title">): string {
  return report.title ?? `Report ${report.id}`;
}

/** "waiting 4 d". */
export function waitWords(report: Pick<ReportRow, "updated_at">, now: number): string {
  const span = formatSpan(report.updated_at, now);
  return span === "" ? "waiting" : `waiting ${span}`;
}

/** "failed 5 h ago". */
export function failedAgo(report: Pick<ReportRow, "updated_at">, now: number): string {
  const span = formatSpan(report.updated_at, now);
  return span === "" ? "failed" : `failed ${span} ago`;
}

/** What a failed report's row says of its newest job: the stage and the
    service's error, and what a retry does. */
export function failedWords(job: ReportRow["latest_job"]): { said: string; note: string } {
  if (job === null) {
    return { said: "The report failed.", note: "No job is recorded for it." };
  }
  const kind = JOB_KIND[job.kind];
  const error = job.error !== null && job.error !== "" ? job.error : null;
  const said =
    job.state === "cancelled"
      ? `${kind} was cancelled.`
      : error !== null
        ? `${kind} stopped: ${error}`
        : `${kind} stopped.`;
  const intact =
    job.kind === "ingest"
      ? ""
      : job.kind === "figure_capture"
        ? "The text is intact. "
        : "Text and figures are intact. ";
  return { said, note: `${intact}A retry reruns only this stage.` };
}

/** A failed or cancelled job can be retried (design 6.9). */
export function retryable(job: ReportRow["latest_job"]): boolean {
  return job !== null && (job.state === "failed" || job.state === "cancelled");
}

/** Where a name is cited: "L14", "L14–16", "F3", or nothing. */
export function citedAt(
  mention: Pick<QueuedMention, "start_line" | "end_line" | "figure_ordinal">,
): string {
  if (mention.start_line !== null) {
    return mention.end_line !== null && mention.end_line !== mention.start_line
      ? `L${mention.start_line}–${mention.end_line}`
      : `L${mention.start_line}`;
  }
  return mention.figure_ordinal !== null ? `F${mention.figure_ordinal}` : "";
}

/** "Edge device persistence in telecom networks · L14". */
export function whereWords(mention: QueuedMention): string {
  const title = mention.report.title ?? `Report ${mention.report.id}`;
  const at = citedAt(mention);
  return at === "" ? title : `${title} · ${at}`;
}

const fold = (text: string) => text.toLowerCase().normalize("NFKC");
const spaced = (text: string) => fold(text).replace(/\s+/g, " ").trim();

/** How two written forms of one name differ, as far as the page can
    tell: the service says only that they are similar. */
export function differsBy(written: string, alias: string): string {
  if (fold(written).replace(/\s+/g, "") === fold(alias).replace(/\s+/g, "")) return "spacing";
  const plain = (text: string) => spaced(fold(text).replace(/[^\p{L}\p{N}\s]/gu, " "));
  if (plain(written) === plain(alias)) return "punctuation";
  const bare = (text: string) => fold(text).replace(/[^\p{L}\p{N}]/gu, "");
  if (bare(written) === bare(alias)) return "spacing and punctuation";
  return "";
}

function candidateWords(mention: QueuedMention, candidate: MentionCandidate): string {
  const alias =
    fold(candidate.matched_alias) === fold(candidate.name)
      ? ""
      : ` (alias "${candidate.matched_alias}")`;
  const named = `${candidate.name}${alias}`;
  const how = nameWords(mention, candidate);
  // An entity of another kind is named with its kind. An actor cannot be
  // what a software name is, nor the reverse; a tool can be what a name
  // taken as malware is, and the reverse.
  return candidate.reason === "other_kind" || candidate.kind !== mention.entity_kind
    ? `${named}, ${article(candidate.kind)} ${candidate.kind} with ${how}`
    : `${named}, ${how}`;
}

/** How close the name is to the candidate's. The service says the name is
    the same under another kind (`other_kind`) or under the name's own
    (`same_name`, which only a reopened name has: an alias no longer
    resolves it); any other reason is a similar name, of either kind. */
function nameWords(mention: QueuedMention, candidate: MentionCandidate): string {
  if (candidate.reason === "other_kind" || candidate.reason === "same_name") return "the same name";
  const differs = differsBy(mention.surface_text, candidate.matched_alias);
  return differs === "" ? "a similar name" : `the same name but for ${differs}`;
}

function article(kind: EntityKind): string {
  return kind === "actor" ? "an" : "a";
}

/** The line under a name: its candidates, or that it has none. */
export function hintWords(mention: QueuedMention): string {
  if (mention.candidates.length === 0) return "No candidates.";
  const said = mention.candidates.map((candidate) => candidateWords(mention, candidate));
  return `${said.length === 1 ? "Candidate" : "Candidates"}: ${said.join("; ")}.`;
}

/** What a name can be decided as. */
export type Choice =
  // `entityKind` only for an entity of the other software kind than the
  // name's: the button then says what the entity is.
  | { kind: "is"; entityId: number; name: string; entityKind?: EntityKind }
  // `entityKind` only for a new entity of the other software kind, which
  // only a model's answer proposes.
  | { kind: "new"; entityKind?: EntityKind }
  | { kind: "pick" }
  | { kind: "reject" }
  // Rejected, and never an entity of its kind in any report.
  | { kind: "never" };

/** The kinds of entity a name can be resolved to, its own first. Tool and
    malware are one set of names: a report calls a tool what ATT&CK lists
    as malware. An actor is only ever an actor. */
export function kindsFor(kind: EntityKind): EntityKind[] {
  if (kind === "actor") return ["actor"];
  return kind === "tool" ? ["tool", "malware"] : ["malware", "tool"];
}

/** "Is …" for each candidate the service would resolve the name to: one
    of its own kind, or of the other software kind. */
function candidateChoices(mention: QueuedMention): Extract<Choice, { kind: "is" }>[] {
  const kinds = kindsFor(mention.entity_kind);
  const seen = new Set<number>();
  const is: Extract<Choice, { kind: "is" }>[] = [];
  for (const candidate of mention.candidates) {
    if (!kinds.includes(candidate.kind) || seen.has(candidate.entity_id)) continue;
    seen.add(candidate.entity_id);
    const choice = { kind: "is" as const, entityId: candidate.entity_id, name: candidate.name };
    is.push(candidate.kind === mention.entity_kind ? choice : { ...choice, entityKind: candidate.kind });
  }
  return is;
}

/** The choice a model's answer proposes, when the answer can be taken as
    it is: made under the active policy, neither applied nor held by a
    rule, and of something the name can be. The entity of an `existing`
    answer need not be a candidate: the model is offered entities the queue
    does not list. */
export function suggestedChoice(mention: QueuedMention): Choice | null {
  const answer = mention.suggestion ?? null;
  if (answer === null || !answer.current || answer.applied || answer.held != null) return null;
  const kinds = kindsFor(mention.entity_kind);
  switch (answer.decision) {
    case "existing": {
      if (answer.entity == null) return null;
      const id = answer.entity.id;
      const known = mention.candidates.find((candidate) => candidate.entity_id === id);
      if (known !== undefined && !kinds.includes(known.kind)) return null;
      // The answer does not say what the entity is. Where no candidate
      // does either, what the model takes the name for stands in: an
      // actor for a tool's name is not offered, since the service would
      // refuse it.
      if (known === undefined && answer.kind != null && !kinds.includes(answer.kind)) return null;
      const choice = { kind: "is" as const, entityId: id, name: answer.entity.name };
      // The answer does not say what the entity is; a candidate does.
      return known === undefined || known.kind === mention.entity_kind
        ? choice
        : { ...choice, entityKind: known.kind };
    }
    case "new": {
      const kind = answer.kind ?? mention.entity_kind;
      if (!kinds.includes(kind)) return null;
      // An entity of that kind has the name already: one an operator made
      // of this answer, before the name was reopened. Making it again
      // would be refused.
      const taken = mention.candidates.some(
        (candidate) =>
          candidate.kind === kind &&
          (candidate.reason === "same_name" || candidate.reason === "other_kind"),
      );
      if (taken) return null;
      return kind === mention.entity_kind ? { kind: "new" } : { kind: "new", entityKind: kind };
    }
    case "not_an_entity":
      return { kind: "reject" };
    default:
      return null;
  }
}

/** What a row offers: at most one choice on the row itself, and the
    others when it is opened, as an entity or as none. */
export type Offer = { main: Choice | null; entity: Choice[]; not: Choice[] };

const same = (a: Choice, b: Choice | null) =>
  b !== null &&
  a.kind === b.kind &&
  (a.kind !== "is" || a.entityId === (b as typeof a).entityId) &&
  (a.kind !== "new" || a.entityKind === (b as typeof a).entityKind);

/** The choices of a name. On the row is what a model suggests; with no
    answer of a model to show, the first candidate. A name whose answer
    cannot be taken (held, or applied before the name was reopened) has no
    choice on its row. */
export function offerFor(mention: QueuedMention): Offer {
  const candidates = candidateChoices(mention);
  const main =
    suggestedChoice(mention) ?? (answerOf(mention) === null ? (candidates[0] ?? null) : null);
  // An entity of the name's kind has it exactly, which only a reopened
  // name can wait with: the service would refuse another entity of the
  // name, and the name on the list of those that are never one.
  const taken = mention.candidates.some((candidate) => candidate.reason === "same_name");
  const entity: Choice[] = taken
    ? [...candidates, { kind: "pick" }]
    : [...candidates, { kind: "new" }, { kind: "pick" }];
  const not: Choice[] = taken ? [{ kind: "reject" }] : [{ kind: "reject" }, { kind: "never" }];
  return {
    main,
    entity: entity.filter((choice) => !same(choice, main)),
    not: not.filter((choice) => !same(choice, main)),
  };
}

/** Whether a name can be resolved to an entity that is named on its row. */
export function hasIs(offer: Offer): boolean {
  return [offer.main, ...offer.entity].some((choice) => choice?.kind === "is");
}

/** A stable name for a choice among those of one row. */
export function choiceKey(choice: Choice): string {
  if (choice.kind === "is") return `is-${choice.entityId}`;
  return choice.kind === "new" ? `new-${choice.entityKind ?? "own"}` : choice.kind;
}

const NEVER: Record<EntityKind, string> = {
  actor: "Never an actor",
  tool: "Never a tool",
  malware: "Never malware",
};

export function choiceLabel(choice: Choice, kind: EntityKind): string {
  switch (choice.kind) {
    case "is":
      // A tool and a malware family may have the same name.
      return choice.entityKind === undefined
        ? `Is ${choice.name}`
        : `Is ${choice.name}, ${article(choice.entityKind)} ${choice.entityKind}`;
    case "new":
      return `New ${choice.entityKind ?? kind}`;
    case "pick":
      return "Pick existing…";
    case "reject":
      return "Reject";
    case "never":
      return NEVER[kind];
  }
}

/** The button that opens a row's other choices, and closes them. */
export function toggleWords(open: boolean, offer: Offer): string {
  if (open) return "Close";
  return offer.main === null ? "Choose…" : "Other…";
}

/** Under the two ways to say a name is no entity: what each settles. */
export function neverWords(kind: EntityKind, offer: Offer): string {
  const reject = offer.not.some((choice) => choice.kind === "reject")
    ? "Reject settles this name in this report only. "
    : "";
  if (!offer.not.some((choice) => choice.kind === "never")) {
    return `${reject}${kind === "actor" ? "An" : "A"} ${KIND_WORD[kind]} has this name: it cannot be made again, or rejected for every report.`;
  }
  return `${reject}"${NEVER[kind]}" rejects the name here, where it waits in other reports, and in later ones.`;
}

/** A model's answer about a name, as a row says it. */
export type Answer = {
  /** "Model: is Cobalt Strike". */
  said: string;
  /** "sure", "not sure", "sure, not applied", or nothing. */
  sure: string | null;
  /** Whether `sure` is a caution. */
  warn: boolean;
  /** Why a sure answer was not applied, in the page's words. */
  why: string | null;
  /** The model's sentence, untrusted text. */
  reason: string | null;
};

const KIND_WORD: Record<EntityKind, string> = {
  actor: "actor",
  tool: "tool",
  malware: "malware family",
};

const HELD: Record<string, string> = {
  entity_gone: "The entity it chose has been deleted since.",
  entity_other_kind: "The entity it chose is of a kind this name cannot be.",
  new_other_kind: "It takes the name for a kind this name cannot be.",
  name_unusable: "The name as written cannot be an entity's name.",
  name_taken: "An entity has this name already.",
  name_listed: "The name is on the list of names that are never an entity.",
  unreadable: "The stored answer could not be read.",
  failed: "The service could not store the decision.",
};

type Suggestion = NonNullable<QueuedMention["suggestion"]>;

function answerSaid(answer: Suggestion, kind: EntityKind): string {
  switch (answer.decision) {
    case "existing":
      return answer.entity == null
        ? "an entity that has been deleted since"
        : `is ${answer.entity.name}`;
    case "new":
      return `a new ${KIND_WORD[answer.kind ?? kind]}`;
    default:
      return "not an entity";
  }
}

const sureWords = (answer: Suggestion) =>
  answer.confidence === "high" ? "sure" : answer.confidence === "low" ? "not sure" : null;

/** What a row says of a model's answer, or null when there is none to
    show: no model was asked, it gave no decision, or the answer is from a
    policy that is no longer the active one. A name a model decided says
    what became of it; a name reopened after that says what was decided. */
export function answerOf(mention: QueuedMention): Answer | null {
  const answer = mention.suggestion ?? null;
  const reason = answer?.reason != null && answer.reason !== "" ? `"${answer.reason}"` : null;
  if (mention.status !== "unresolved") {
    if (mention.decided_by !== "model") return null;
    const became =
      mention.status === "rejected"
        ? "rejected"
        : mention.entity == null
          ? "resolved"
          : answer?.decision === "new"
            ? `new ${mention.entity.kind} created, ${mention.entity.name}`
            : `resolved to ${mention.entity.name}`;
    return {
      said: `Model: ${became}`,
      sure: answer === null ? null : sureWords(answer),
      warn: false,
      why: null,
      reason,
    };
  }
  if (answer === null || answer.decision == null) return null;
  const said = answerSaid(answer, mention.entity_kind);
  if (answer.applied) {
    // Only a name that was reopened waits with an answer that was applied.
    return { said: `A model had decided: ${said}`, sure: sureWords(answer), warn: false, why: null, reason };
  }
  if (!answer.current) return null;
  if (answer.held != null) {
    return {
      said: `Model: ${said}`,
      sure: "sure, not applied",
      warn: true,
      why: HELD[answer.held] ?? null,
      reason,
    };
  }
  return {
    said: `Model: ${said}`,
    sure: sureWords(answer),
    warn: answer.confidence === "low",
    why: null,
    reason,
  };
}

/** What has happened to a name, after where it is: "reopened 2026-11-21"
    for one an operator put back, "decided 2026-11-21" for one a model
    decided. */
export function stateWords(mention: QueuedMention): string {
  if (mention.status !== "unresolved") {
    const on = formatDate(mention.resolved_at);
    return on === "" ? "decided" : `decided ${on}`;
  }
  if (mention.reopened_at == null) return "";
  const on = formatDate(mention.reopened_at);
  return on === "" ? "reopened" : `reopened ${on}`;
}

/** The body of each decision (`POST /mentions/{id}/resolve`). */
export function resolveBody(entityId: number, remember = false): Resolution {
  return remember
    ? { action: "resolve", entity_id: entityId, remember: true }
    : { action: "resolve", entity_id: entityId };
}

/** The tick box of a name that can be resolved to an existing entity. */
export function rememberWords(written: string): string {
  return `Keep "${written}" as an alias, for every report`;
}

export const REJECT_BODY: Resolution = { action: "reject" };

/** Rejected, and on the list of names that are never an entity of the kind. */
export const NEVER_BODY: Resolution = { action: "reject", remember: true };

/** A new entity: its name is sent only when it is not the written form,
    which the service uses when none is given, and its kind only when it
    is not the name's. */
export function createBody(written: string, typed: string, kind?: EntityKind): Resolution {
  const name = typed.trim();
  return {
    action: "create",
    ...(name === written ? {} : { name }),
    ...(kind === undefined ? {} : { kind }),
  };
}

/** What the form says of a name it does not send. */
export function nameRefusal(typed: string, kind: EntityKind): string | null {
  return typed.trim() === "" ? `Give the new ${kind} a name.` : null;
}

export function confirmWords(written: string, kind: EntityKind): string {
  return `Create a new ${kind}? Whatever name you give it, "${written}" is kept as an alias.`;
}

/** What a decided name's chip says. */
export function resultWords(
  action: Resolution["action"],
  kind: EntityKind,
  entity: string | null,
  also = 0,
  remembered = false,
): string {
  if (action === "reject") {
    if (!remembered) return "rejected";
    return also < 1 ? "rejected, and remembered" : `rejected, and ${also} more of the same name`;
  }
  const said =
    action === "create" ? `new ${kind} created` : entity === null ? "resolved" : `resolved to ${entity}`;
  // The same name waiting in other places went with it.
  return also < 1 ? said : `${said}, and ${also} more of the same name`;
}

/** The line beside a found entity's name: `actor · G1015 · alias "Octo Tempest"`. */
export function foundMeta(entity: EntityListed): string {
  const parts: string[] = [entity.kind];
  if (entity.attack_id !== null) parts.push(entity.attack_id);
  else if (entity.source !== "attack") parts.push(`${entity.source} entity`);
  if (entity.matched_alias !== null && fold(entity.matched_alias) !== fold(entity.name)) {
    parts.push(`alias "${entity.matched_alias}"`);
  }
  return parts.join(" · ");
}

/** The picker's label. For a tool and for malware it is the same, in the
    words of the search page's picker: the list has both. */
export function pickLabel(kind: EntityKind): string {
  return `Find an existing ${kind === "actor" ? "actor" : "tool or malware"} by name or alias`;
}

/** What the picker's list is of: "actors", "tools and malware". */
export function pickWhat(kind: EntityKind): string {
  return kind === "actor" ? "actors" : "tools and malware";
}

/** What a list is of: "actors", "tools", "malware". */
export function kindPlural(kind: EntityKind): string {
  return kind === "malware" ? "malware" : `${kind}s`;
}

/** How many names are shown at first, and how many more each press adds. */
export const NAMES_STEP = 10;

/** The note over the names that wait. */
export const NAMES_NOTE =
  "Names that no alias settled and no model's answer decided. Take a suggestion with its button, or open the other choices. A decision can be reopened on its row. Newest first.";

/** The note over the names a model decided. */
export const DECIDED_NOTE =
  "Names in published reports that a model's answer resolved or rejected. \"Reopen\" puts a name back to waiting and removes the link its decision made. From then on only an operator decides it. Newest first.";

/** "Show 7 more names". `left` is how many the service still counts
    beyond those shown; when it is not known to be positive, the button
    names no number. */
export function moreWords(left: number): string {
  if (left < 1) return "Show more names";
  const next = Math.min(left, NAMES_STEP);
  return `Show ${next} more ${next === 1 ? "name" : "names"}`;
}
