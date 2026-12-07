// The words of a search result (the canvas's SearchResults artboard;
// design 7.3a and 8.5a for what the answer of `POST /search` means): the
// headline, the footer, a hit's line, what a passage is called, its
// citation and where the citation goes. Pure.
//
// What the answer does not say and the page must know: whether a query
// was sent (without one the reports are listed newest first, with no
// passages), and the limit that was asked for. Both are of the request
// the answer belongs to.
import type { components } from "../api/schema";
import { countOf, formatCount, formatDate, formatQuality } from "../components/formats";
import { MAX_LIMIT, type Search } from "./address";

type Schemas = components["schemas"];
export type SearchResult = Schemas["SearchOut"];
export type Hit = Schemas["HitOut"];
export type Snippet = Schemas["SnippetOut"];
export type Summary = Schemas["SummaryOut"];

/** How many reports the service returns when no limit is asked for. */
const DEFAULT_LIMIT = 10;

/** What a result was asked with. */
export type Asked = {
  /** A query was sent. */
  query: boolean;
  /** The most reports the answer may hold. */
  limit: number;
};

export function askedOf(search: Search): Asked {
  return { query: search.query.trim() !== "", limit: search.limit ?? DEFAULT_LIMIT };
}

/** A threshold as the canvas writes it: `0.30`, and `0` for none. */
function threshold(value: number): string {
  return value === 0 ? "0" : formatQuality(value);
}

/** True for a query the service could match by its words only. */
export function wordsOnly(result: SearchResult, asked: Asked): boolean {
  return asked.query && !result.semantic;
}

/** The line over the hits. */
export function headline(result: SearchResult, asked: Asked): string {
  const count = result.results.length;
  const quality = `quality ${threshold(result.min_quality)} and above`;
  if (count === 0) return `No reports · ${quality}`;
  if (!asked.query) return `${countOf(count, "report")} · newest first · ${quality}`;
  const how = result.semantic ? "matched by words and by meaning" : "matched by words only";
  return `Top ${countOf(count, "report")} · ${how} · ${quality}`;
}

/** True when the list was cut off and a longer one can be asked for. */
export function canShowMore(result: SearchResult, asked: Asked): boolean {
  return result.has_more && asked.limit < MAX_LIMIT;
}

/** The line under the hits; "" when there is nothing to say. */
export function footer(result: SearchResult, asked: Asked): string {
  const count = result.results.length;
  const below = result.below_quality;
  const quality = `below quality ${threshold(result.min_quality)}`;
  const lower = `lower "Quality ≥" to include ${below === 1 ? "it" : "them"}.`;
  if (count === 0) {
    if (below === 0) return "";
    return `${countOf(below, "report")} ${below === 1 ? "meets" : "meet"} the filters ${quality}; ${lower}`;
  }
  const more = canShowMore(result, asked) ? ", or show up to 50." : ".";
  if (!asked.query) {
    const rest =
      below === 0
        ? ""
        : ` ${formatCount(below)} more ${below === 1 ? "report meets" : "reports meet"} the filters ${quality}.`;
    if (result.has_more) {
      const newest =
        asked.limit === 1
          ? "This is the newest report that meets the filters"
          : `These are the newest ${formatCount(asked.limit)} reports that meet the filters`;
      return (
        `${newest}, and more reports meet them. ` +
        `Narrow the search with a filter${more} Without a query there are no matched passages.${rest}`
      );
    }
    return `Every report that meets the filters. Without a query there are no matched passages.${rest}`;
  }
  const matches = `${formatCount(below)} more ${below === 1 ? "report matches" : "reports match"} ${quality}`;
  const best =
    asked.limit === 1
      ? "the best-matching report"
      : `the ${formatCount(asked.limit)} best-matching reports`;
  if (result.has_more) {
    return (
      `${asked.limit === 1 ? "This is" : "These are"} ${best}, and more reports match. Narrow the search with a filter${more}` +
      (below === 0 ? "" : ` ${matches}.`)
    );
  }
  return (
    `A search returns ${best}; this one found ${formatCount(count)}.` +
    (below === 0 ? "" : ` ${matches}; ${lower}`)
  );
}

/** A hit's title: a report without one is named by its number. */
export function hitTitle(hit: Hit): string {
  return hit.title ?? `Report ${hit.id}`;
}

/** "Sample Publisher Five · 2026-10-22 · quality 0.91"; what the report
    lacks is left out. */
export function hitMeta(hit: Hit): string {
  const parts: string[] = [];
  if (hit.publisher !== null) parts.push(hit.publisher);
  if (hit.published_on !== null) parts.push(formatDate(hit.published_on));
  parts.push(`quality ${formatQuality(hit.quality)}`);
  return parts.join(" · ");
}

/** "31 behaviors · 14 commands and scripts · 4 figures". */
export function summaryWords(summary: Summary): string {
  return [
    countOf(summary.behaviors, "behavior"),
    countOf(summary.commands, "command or script", "commands and scripts"),
    countOf(summary.figures, "figure"),
  ].join(" · ");
}

/** "cluster · Build pipeline intrusions"; null for a hit in no cluster. */
export function clusterWords(hit: Hit): string | null {
  if (hit.cluster_id === null) return null;
  return `cluster · ${hit.cluster_name ?? hit.cluster_id}`;
}

/** A technical detail's kind in words. */
export const DETAIL: Record<Schemas["TechnicalDetailKind"], string> = {
  command_line: "command line",
  file_path: "file path",
  registry_key: "registry key",
  lolbin: "LOLBin",
  service_name: "service name",
  scheduled_task: "scheduled task",
  script: "script",
  api_call: "API call",
  named_pipe: "named pipe",
  mutex: "mutex",
  other: "other",
};

/** A vocabulary's value in words, when the page has none of its own. */
const plain = (value: string) => value.replace(/_/g, " ");

/** What a passage is: its kind in the canvas's words, the line under it
    (a section's heading, a detail's kind, a figure's caption, the kind of
    a named entity), and whether its text is set in the monospace face. */
export function passage(snippet: Snippet): { kind: string; sub: string; mono: boolean } {
  switch (snippet.kind) {
    case "behavior":
      return { kind: "behavior", sub: "", mono: false };
    case "section":
      return { kind: "report text", sub: snippet.heading ?? "", mono: false };
    case "technical_detail": {
      const kind = snippet.detail_kind ?? "";
      const known = (DETAIL as Record<string, string | undefined>)[kind];
      return { kind: "technical detail", sub: known ?? plain(kind), mono: true };
    }
    case "figure":
      return { kind: "figure", sub: snippet.heading ?? "", mono: false };
    case "mention":
      return { kind: "name in the report", sub: plain(snippet.detail_kind ?? ""), mono: false };
    default:
      // A kind added to the service after this page was written.
      return { kind: plain(snippet.kind), sub: snippet.heading ?? "", mono: false };
  }
}

/** One part of a citation: its label and the address it opens. */
export type CitePart = { label: string; to: string };

/** `L104`, or `L96–117`, and the Full text tab at those lines. */
function lines(reportId: number, start: number, end: number | null): CitePart {
  const last = end === null || end < start ? start : end;
  return last === start
    ? { label: `L${start}`, to: `/reports/${reportId}/text?lines=${start}` }
    : { label: `L${start}–${last}`, to: `/reports/${reportId}/text?lines=${start}-${last}` };
}

function figure(reportId: number, ordinal: number): CitePart {
  return { label: `F${ordinal}`, to: `/reports/${reportId}/figures?figure=${ordinal}` };
}

/** A passage's citation, as the canvas writes it: "B17 · L96–117",
    "L104", "F3". A behavior's number opens the behavior on the report's
    evidence, by its ID (design 8.5a); lines open the Full text tab with
    the range; a figure's number opens the figure. A figure is cited by
    its number alone; anything else by its lines, or by the figure it is
    cited to when it has no lines. */
export function citation(reportId: number, snippet: Snippet): CitePart[] {
  const parts: CitePart[] = [];
  if (snippet.kind === "behavior" && snippet.behavior_ordinal !== null) {
    parts.push({
      label: `B${snippet.behavior_ordinal}`,
      to: `/reports/${reportId}?behavior=${snippet.id}`,
    });
  }
  if (snippet.kind === "figure" && snippet.figure_ordinal !== null) {
    parts.push(figure(reportId, snippet.figure_ordinal));
  } else if (snippet.start_line !== null) {
    parts.push(lines(reportId, snippet.start_line, snippet.end_line));
  } else if (snippet.figure_ordinal !== null) {
    parts.push(figure(reportId, snippet.figure_ordinal));
  }
  return parts;
}
