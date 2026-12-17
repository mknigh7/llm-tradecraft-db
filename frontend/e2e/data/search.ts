// What the page after a search reads, as the API gives it: the sample
// hits of the canvas's SearchResults artboard and an answer for each of
// its five states.
import type { components } from "../../src/api/schema";
import type { Api } from "../support/api";
import {
  ACTORS,
  CLUSTERS,
  COUNTS,
  MALWARE,
  RELEASES,
  TAGS,
  TOOLS,
  VALUES,
  type Counts,
  type Release,
} from "./reports";
import { technique } from "./techniques";

type Schemas = components["schemas"];
export type SearchResult = Schemas["SearchOut"];
export type Hit = Schemas["HitOut"];
export type Snippet = Schemas["SnippetOut"];

/** The kinds of passage the service has (design 7.3a). The API document
    types `kind` as text, so the set is written here once. */
export type SnippetKind = "section" | "behavior" | "technical_detail" | "figure" | "mention";

export function snippet(
  kind: SnippetKind,
  id: number,
  text: string,
  more: Partial<Snippet> = {},
): Snippet {
  return {
    kind,
    id,
    text,
    heading: null,
    detail_kind: null,
    start_line: null,
    end_line: null,
    figure_id: null,
    figure_ordinal: null,
    behavior_ordinal: null,
    extraction_id: null,
    ...more,
  };
}

const detail = (kind: Schemas["TechnicalDetailKind"]) => kind;
const entity = (kind: Schemas["EntityKind"]) => kind;

export function hit(id: number, more: Partial<Hit> = {}): Hit {
  return {
    id,
    title: `Report number ${id}`,
    publisher: "Sample Publisher One",
    published_on: "2026-11-02",
    quality: 0.5,
    cluster_id: null,
    cluster_name: null,
    actors: [],
    techniques: [],
    sectors: [],
    locations: [],
    summary: { behaviors: 9, technical_details: 4, commands: 2, figures: 1, techniques: 0 },
    score: 0.04,
    words: "some",
    snippets: [],
    ...more,
  };
}

/** The four hits of the artboard, best first. */
export const FOUR: Hit[] = [
  hit(206, {
    title: "Supply chain implant in build pipelines",
    publisher: "Sample Publisher Five",
    published_on: "2026-10-22",
    quality: 0.91,
    cluster_id: 1,
    cluster_name: "Build pipeline intrusions",
    actors: ["Lazarus Group"],
    techniques: ["T1055.003", "T1195.002"],
    summary: { behaviors: 31, technical_details: 40, commands: 14, figures: 4, techniques: 2 },
    score: 0.0489,
    snippets: [
      snippet(
        "behavior",
        4117,
        "The implant maps a section into the target and redirects an existing thread to it by rewriting the thread context, without creating a remote thread.",
        { start_line: 96, end_line: 117, behavior_ordinal: 17, extraction_id: 88 },
      ),
      snippet("technical_detail", 921, "NtMapViewOfSection → SetThreadContext → ResumeThread", {
        detail_kind: detail("api_call"),
        start_line: 104,
        end_line: 104,
      }),
      snippet(
        "figure",
        33,
        "Decompiled routine that maps a section into the target process and sets the instruction pointer of an existing thread to the mapped view.",
        {
          heading: "Injection routine, decompiled",
          start_line: 110,
          end_line: 110,
          figure_id: 33,
          figure_ordinal: 3,
        },
      ),
    ],
  }),
  hit(211, {
    title: "Edge device persistence in telecom networks",
    publisher: "Sample Publisher Two",
    published_on: "2026-11-04",
    quality: 0.82,
    actors: ["Volt Typhoon"],
    summary: { behaviors: 22, technical_details: 12, commands: 6, figures: 2, techniques: 0 },
    score: 0.0331,
    snippets: [
      snippet(
        "behavior",
        4209,
        "Shellcode is written into a hollowed service host process started with a spoofed parent, which the report infers from process telemetry.",
        { start_line: 340, end_line: 351, behavior_ordinal: 9, extraction_id: 91 },
      ),
      snippet(
        "section",
        702,
        "…the service host was started suspended and its image unmapped before the payload was written, so no new thread was created in the target…",
        { heading: "Process injection", start_line: 338, end_line: 346 },
      ),
    ],
  }),
  hit(210, {
    title: "Help desk social engineering to cloud takeover",
    publisher: "Sample Publisher Three",
    published_on: "2026-11-03",
    quality: 0.74,
    actors: ["Scattered Spider"],
    summary: { behaviors: 18, technical_details: 7, commands: 3, figures: 1, techniques: 0 },
    score: 0.0325,
    snippets: [
      snippet(
        "behavior",
        4312,
        "A remote management agent is loaded into an already running browser process through an asynchronous procedure call queued to one of its threads.",
        { start_line: 201, end_line: 209, behavior_ordinal: 12, extraction_id: 90 },
      ),
      snippet("mention", 511, "Sample Injection Toolkit", {
        detail_kind: entity("tool"),
        start_line: 188,
        end_line: 188,
      }),
    ],
  }),
  hit(203, {
    title: "Kernel callback removal in recent intrusions",
    publisher: "Sample Publisher Four",
    published_on: "2026-10-19",
    quality: 0.58,
    summary: { behaviors: 12, technical_details: 15, commands: 9, figures: 5, techniques: 0 },
    score: 0.0164,
    snippets: [
      snippet(
        "section",
        655,
        "…a callback pointer in a thread pool work item is overwritten so the payload runs on a worker thread the process already owns…",
        { heading: "Execution", start_line: 58, end_line: 64 },
      ),
    ],
  }),
];

const MORE: [string, string, string, number, number, number][] = [
  ["Signed installer side-loading in finance", "Sample Publisher One", "2026-10-14", 0.71, 77, 83],
  ["Browser extension stealer distribution", "Sample Publisher Three", "2026-10-09", 0.66, 120, 131],
  ["Hypervisor management plane intrusions", "Sample Publisher Two", "2026-09-30", 0.63, 41, 49],
  ["Remote monitoring tool abuse by affiliates", "Sample Publisher Four", "2026-09-24", 0.55, 205, 212],
  ["Mail gateway appliance implants", "Sample Publisher Five", "2026-09-12", 0.47, 15, 22],
  ["Phishing kit reuse across tenants", "Sample Publisher One", "2026-09-03", 0.36, 310, 316],
];

/** The six further hits of the artboard's "at the limit" state. */
const SIX: Hit[] = MORE.map(([title, publisher, published_on, quality, start, end], index) =>
  hit(199 - index, {
    title,
    publisher,
    published_on,
    quality,
    score: 0.016 - index * 0.001,
    snippets: [
      snippet(
        "section",
        600 - index,
        "…sample passage: the nearest text of this report to the query, which may share none of its words…",
        { heading: "Sample section", start_line: start, end_line: end },
      ),
    ],
  }),
);

export function result(hits: Hit[], more: Partial<SearchResult> = {}): SearchResult {
  return {
    results: hits,
    min_quality: 0.3,
    below_quality: 1,
    has_more: false,
    semantic: true,
    unmatched: [],
    ...more,
  };
}

/** The address of the artboard's sample search, and its body. */
export const QUERY = "process injection that avoids CreateRemoteThread";
export const SAMPLE_ADDRESS =
  "/app/search?q=process+injection+that+avoids+CreateRemoteThread&platform=Windows&technique=T1055";
export const FILTERS_ADDRESS = "/app/search?platform=Windows&technique=T1055";
export const SAMPLE_FILTERS = { platforms: ["Windows"], techniques: ["T1055"] };

/** `state: results`. */
export const RESULTS = result(FOUR);
/** `state: words only`. */
export const WORDS_ONLY = result(FOUR, { semantic: false });
/** `state: at the limit`. */
export const AT_LIMIT = result([...FOUR, ...SIX], { has_more: true });
/** `state: filters only`: newest first, no passages, no score. */
export const FILTERS_ONLY = result(
  [...FOUR]
    .sort((a, b) => (a.published_on! < b.published_on! ? 1 : -1))
    .map((one) => ({ ...one, snippets: [], score: null, words: null })),
  { semantic: false },
);
/** `state: no results`. */
export const NO_RESULTS = result([], { semantic: false });

/** `count` hits, for a search that asked for more than ten. */
export function hits(count: number, from = 500): Hit[] {
  return Array.from({ length: count }, (_, index) =>
    hit(from - index, {
      snippets: [
        snippet("section", 9000 - index, `Passage of report ${from - index}.`, {
          heading: "Overview",
          start_line: 10 + index,
          end_line: 12 + index,
        }),
      ],
    }),
  );
}

/** Answers what the page after a search reads when it opens: the search,
    the counts and the releases. A test about the page gives its own. */
export function answerSearch(
  api: Api,
  given: { result?: SearchResult; counts?: Counts; releases?: Release[] } = {},
): void {
  api.answer("post", "/search", given.result ?? RESULTS);
  api.answer("get", "/counts", given.counts ?? COUNTS);
  api.answer("get", "/attack/versions", given.releases ?? RELEASES);
}

/** Answers what the filter pickers read (the lists of data/reports.ts). */
export function answerPickers(api: Api): void {
  api.answer("get", "/search/values", VALUES);
  api.answer("get", "/clusters", CLUSTERS);
  api.answer("get", "/tags", (call) => {
    const key = call.query["key"]?.[0];
    return key === undefined ? TAGS : TAGS.filter((one) => one.key === key);
  });
  api.answer("get", "/entities", (call) => {
    const kind = call.query["kind"]?.[0];
    const all = kind === "actor" ? ACTORS : kind === "tool" ? TOOLS : MALWARE;
    const q = call.query["q"]?.[0]?.toLowerCase();
    return q === undefined ? all : all.filter((one) => one.name.toLowerCase().includes(q));
  });
  api.answer("get", "/techniques", [
    technique("T1055", "Process Injection"),
    technique("T1055.001", "Dynamic-link Library Injection", {
      parent: { attack_id: "T1055", name: "Process Injection" },
    }),
    technique("T1055.012", "Process Hollowing", {
      parent: { attack_id: "T1055", name: "Process Injection" },
    }),
  ]);
}
