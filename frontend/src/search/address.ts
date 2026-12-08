// A search and its filters as query parameters of an address, and as the
// body of `POST /search` (design 7.3a, 8.6 "Addresses"). Pure. Reports
// writes the filters chosen before a search into its own address and
// sends them on to `search`; the page after a search reads them back.
//
// The parameters, which stay as they are once pages link to each other:
//
//   q          the query
//   platform   a platform; repeated for several
//   technique  an ATT&CK ID; repeated
//   from, to   the ends of the publish date range, as 2026-11-02
//   actor      an actor's name or alias; repeated
//   tool       a tool's or malware's name or alias; repeated
//   publisher  the publisher
//   tag        `key` (any value) or `key:value`; repeated
//   cluster    a cluster's ID
//   quality    the lowest quality score, 0 to 1
//   verified   `true` or `false`
//   limit      how many reports to return, 1 to 50
//
// What is read from an address is what the service would accept: a value
// it would refuse is left out, so an address somebody edited cannot make
// a request that fails for its form.
import type { components } from "../api/schema";

export type SearchBody = components["schemas"]["SearchIn"];
export type TagFilter = { key: string; value: string | null };

export type Filters = {
  platforms: string[];
  techniques: string[];
  from: string;
  to: string;
  actors: string[];
  tools: string[];
  publisher: string;
  tags: TagFilter[];
  cluster: number | null;
  quality: number | null;
  verified: boolean | null;
};

export type Search = {
  query: string;
  filters: Filters;
  /** Null is the service's own limit (10). */
  limit: number | null;
};

/** The most values one filter takes (`MAX_VALUES` of the service). */
export const MAX_VALUES = 20;
export const MAX_QUERY = 1000;
export const MAX_LIMIT = 50;
const MAX_NAME = 200;
const MAX_TAG_KEY = 100;
const MAX_ID = 9_007_199_254_740_991;

export const NO_FILTERS: Filters = {
  platforms: [],
  techniques: [],
  from: "",
  to: "",
  actors: [],
  tools: [],
  publisher: "",
  tags: [],
  cluster: null,
  quality: null,
  verified: null,
};

/** The parameters this file owns. A page keeps its other parameters. */
const SEARCH_PARAMS = [
  "q",
  "platform",
  "technique",
  "from",
  "to",
  "actor",
  "tool",
  "publisher",
  "tag",
  "cluster",
  "quality",
  "verified",
  "limit",
] as const;
const FILTER_PARAMS = SEARCH_PARAMS.filter((name) => name !== "q" && name !== "limit");

const TECHNIQUE = /^T\d{4}(\.\d{3})?$/;
const TAG_KEY = /^[a-z0-9][a-z0-9_-]*$/;

/** A name as the service takes one: trimmed, 1 to 200 characters, no NUL. */
function name(value: string): string | null {
  const text = value.trim();
  if (text === "" || text.length > MAX_NAME || text.includes("\u0000")) return null;
  return text;
}

/** The names of a list filter: each one once (the service compares them
    ignoring case), 20 at most. */
function names(values: string[]): string[] {
  const kept: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const text = name(value);
    if (text === null || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    kept.push(text);
  }
  return kept.slice(0, MAX_VALUES);
}

/** An ATT&CK ID in the service's spelling, or null. */
export function techniqueId(value: string): string | null {
  const id = value.trim().toUpperCase();
  return TECHNIQUE.test(id) ? id : null;
}

function techniques(values: string[]): string[] {
  const kept: string[] = [];
  for (const value of values) {
    const id = techniqueId(value);
    if (id !== null && !kept.includes(id)) kept.push(id);
  }
  return kept.slice(0, MAX_VALUES);
}

/** A date as `2026-11-02` that is a day of the calendar, or "". */
export function day(value: string | null): string {
  if (value === null || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return "";
  return value;
}

/** `key` or `key:value` as a tag filter, or null. A key has no colon, so
    the first colon ends it. */
export function readTag(text: string): TagFilter | null {
  const at = text.indexOf(":");
  const key = at < 0 ? text : text.slice(0, at);
  if (!TAG_KEY.test(key) || key.length > MAX_TAG_KEY) return null;
  if (at < 0) return { key, value: null };
  const value = name(text.slice(at + 1));
  return value === null ? null : { key, value };
}

/** A tag filter as the address and a chip write it. */
export function writeTag(tag: TagFilter): string {
  return tag.value === null ? tag.key : `${tag.key}:${tag.value}`;
}

function tags(values: string[]): TagFilter[] {
  const kept: TagFilter[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const tag = readTag(value);
    if (tag === null || seen.has(writeTag(tag))) continue;
    seen.add(writeTag(tag));
    kept.push(tag);
  }
  return kept.slice(0, MAX_VALUES);
}

function whole(value: string | null, least: number, most: number): number | null {
  if (value === null || !/^\d{1,16}$/.test(value)) return null;
  const number = Number(value);
  return number >= least && number <= most ? number : null;
}

function quality(value: string | null): number | null {
  if (value === null || !/^(\d+(\.\d*)?|\.\d+)$/.test(value)) return null;
  const number = Number(value);
  return number >= 0 && number <= 1 ? number : null;
}

/** The filters of an address. */
export function readFilters(params: URLSearchParams): Filters {
  const verified = params.get("verified");
  return {
    platforms: names(params.getAll("platform")),
    techniques: techniques(params.getAll("technique")),
    from: day(params.get("from")),
    to: day(params.get("to")),
    actors: names(params.getAll("actor")),
    tools: names(params.getAll("tool")),
    publisher: name(params.get("publisher") ?? "") ?? "",
    tags: tags(params.getAll("tag")),
    cluster: whole(params.get("cluster"), 1, MAX_ID),
    quality: quality(params.get("quality")),
    verified: verified === "true" ? true : verified === "false" ? false : null,
  };
}

/** The search of an address. */
export function readSearch(params: URLSearchParams): Search {
  return {
    query: (params.get("q") ?? "").slice(0, MAX_QUERY),
    filters: readFilters(params),
    limit: whole(params.get("limit"), 1, MAX_LIMIT),
  };
}

/** Writes the filters into `params`, in a fixed order, in place of the
    ones it had. Other parameters stay. */
export function writeFilters(filters: Filters, params = new URLSearchParams()): URLSearchParams {
  for (const param of FILTER_PARAMS) params.delete(param);
  for (const value of filters.platforms) params.append("platform", value);
  for (const value of filters.techniques) params.append("technique", value);
  if (filters.from !== "") params.set("from", filters.from);
  if (filters.to !== "") params.set("to", filters.to);
  for (const value of filters.actors) params.append("actor", value);
  for (const value of filters.tools) params.append("tool", value);
  if (filters.publisher !== "") params.set("publisher", filters.publisher);
  for (const tag of filters.tags) params.append("tag", writeTag(tag));
  if (filters.cluster !== null) params.set("cluster", String(filters.cluster));
  if (filters.quality !== null) params.set("quality", String(filters.quality));
  if (filters.verified !== null) params.set("verified", String(filters.verified));
  return params;
}

/** The query parameters of a search: `q` first, then the filters, then
    `limit`. What is empty is left out. */
export function writeSearch(search: Search): URLSearchParams {
  const params = new URLSearchParams();
  if (search.query.trim() !== "") params.set("q", search.query);
  writeFilters(search.filters, params);
  if (search.limit !== null) params.set("limit", String(search.limit));
  return params;
}

/** The address of the page after a search, under /app/. */
export function searchAddress(search: Search): string {
  const query = writeSearch(search).toString();
  return query === "" ? "/search" : `/search?${query}`;
}

/** The body of `POST /search` for a search. A filter that is not set is
    left out, and so is an empty query: the service then lists every
    report the filters allow. */
export function searchBody(search: Search): SearchBody {
  const { filters } = search;
  // Partial: `mentions` has a default in the service, which the generated
  // type therefore requires; this page does not send it.
  const sent: Partial<NonNullable<SearchBody["filters"]>> = {};
  if (filters.platforms.length > 0) sent.platforms = filters.platforms;
  if (filters.techniques.length > 0) sent.techniques = filters.techniques;
  if (filters.from !== "") sent.published_from = filters.from;
  if (filters.to !== "") sent.published_to = filters.to;
  if (filters.actors.length > 0) sent.actors = filters.actors;
  if (filters.tools.length > 0) sent.tools = filters.tools;
  if (filters.publisher !== "") sent.publisher = filters.publisher;
  if (filters.tags.length > 0) {
    sent.tags = filters.tags.map((tag) =>
      tag.value === null ? { key: tag.key } : { key: tag.key, value: tag.value },
    );
  }
  if (filters.cluster !== null) sent.cluster_id = filters.cluster;
  if (filters.quality !== null) sent.min_quality = filters.quality;
  if (filters.verified !== null) sent.verified = filters.verified;
  const body: Partial<SearchBody> = {};
  const query = search.query.trim();
  if (query !== "") body.query = query;
  if (Object.keys(sent).length > 0) body.filters = sent as NonNullable<SearchBody["filters"]>;
  if (search.limit !== null) body.limit = search.limit;
  return body as SearchBody;
}

/** True when no filter is set. */
export function noFilters(filters: Filters): boolean {
  return writeFilters(filters).toString() === "";
}
