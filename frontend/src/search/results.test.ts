// The words of a search result: the canvas's sentences for each of its
// states, and the addresses a citation opens.
import { describe, expect, test } from "vitest";
import { NO_FILTERS } from "./address";
import {
  askedOf,
  canShowMore,
  citation,
  clusterWords,
  footer,
  headline,
  hitMeta,
  hitTitle,
  passage,
  summaryWords,
  wordsOnly,
  type Hit,
  type SearchResult,
  type Snippet,
} from "./results";

function hit(id: number, more: Partial<Hit> = {}): Hit {
  return {
    id,
    title: `Report ${id}`,
    publisher: "Sample Publisher Five",
    published_on: "2026-10-22",
    quality: 0.91,
    cluster_id: null,
    cluster_name: null,
    actors: [],
    techniques: [],
    sectors: [],
    locations: [],
    summary: { behaviors: 31, technical_details: 40, commands: 14, figures: 4, techniques: 0 },
    score: 0.04,
    words: "some",
    snippets: [],
    ...more,
  };
}

function result(count: number, more: Partial<SearchResult> = {}): SearchResult {
  return {
    results: Array.from({ length: count }, (_, index) => hit(index + 1)),
    min_quality: 0.3,
    below_quality: 1,
    has_more: false,
    semantic: true,
    unmatched: [],
    ...more,
  };
}

function snippet(kind: string, more: Partial<Snippet> = {}): Snippet {
  return {
    kind,
    id: 7,
    text: "text",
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

const QUERY = { query: true, limit: 10 };
const NONE = { query: false, limit: 10 };

describe("what a result was asked with", () => {
  test("a query of spaces is no query, and no limit is the service's ten", () => {
    expect(askedOf({ query: "  ", filters: NO_FILTERS, limit: null })).toEqual(NONE);
    expect(askedOf({ query: "lsass", filters: NO_FILTERS, limit: 50 })).toEqual({
      query: true,
      limit: 50,
    });
  });
});

describe("the headline", () => {
  test("the five states of the artboard", () => {
    expect(headline(result(4), QUERY)).toBe(
      "Top 4 reports · matched by words and by meaning · quality 0.30 and above",
    );
    expect(headline(result(4, { semantic: false }), QUERY)).toBe(
      "Top 4 reports · matched by words only · quality 0.30 and above",
    );
    expect(headline(result(10, { has_more: true }), QUERY)).toBe(
      "Top 10 reports · matched by words and by meaning · quality 0.30 and above",
    );
    expect(headline(result(4, { semantic: false }), NONE)).toBe(
      "4 reports · newest first · quality 0.30 and above",
    );
    expect(headline(result(0, { semantic: false }), NONE)).toBe("No reports · quality 0.30 and above");
    expect(headline(result(0), QUERY)).toBe("No reports · quality 0.30 and above");
  });

  test("one report, and the threshold the service used", () => {
    expect(headline(result(1, { min_quality: 0.5 }), QUERY)).toBe(
      "Top 1 report · matched by words and by meaning · quality 0.50 and above",
    );
    expect(headline(result(1, { min_quality: 0, semantic: false }), NONE)).toBe(
      "1 report · newest first · quality 0 and above",
    );
  });

  test("words only is said of a query, never of a search without one", () => {
    expect(wordsOnly(result(4, { semantic: false }), QUERY)).toBe(true);
    expect(wordsOnly(result(4, { semantic: false }), NONE)).toBe(false);
    expect(wordsOnly(result(4), QUERY)).toBe(false);
  });
});

describe("the footer", () => {
  test("the four sentences of the artboard", () => {
    expect(footer(result(4), QUERY)).toBe(
      'A search returns the 10 best-matching reports; this one found 4. 1 more report matches below quality 0.30; lower "Quality ≥" to include it.',
    );
    expect(footer(result(10, { has_more: true }), QUERY)).toBe(
      "These are the 10 best-matching reports, and more reports match. Narrow the search with a filter, or show up to 50. 1 more report matches below quality 0.30.",
    );
    expect(footer(result(4, { semantic: false }), NONE)).toBe(
      "Every report that meets the filters. Without a query there are no matched passages. 1 more report meets the filters below quality 0.30.",
    );
    expect(footer(result(0, { semantic: false }), NONE)).toBe(
      '1 report meets the filters below quality 0.30; lower "Quality ≥" to include it.',
    );
  });

  test("nothing below the threshold leaves that sentence out", () => {
    expect(footer(result(4, { below_quality: 0 }), QUERY)).toBe(
      "A search returns the 10 best-matching reports; this one found 4.",
    );
    expect(footer(result(10, { has_more: true, below_quality: 0 }), QUERY)).toBe(
      "These are the 10 best-matching reports, and more reports match. Narrow the search with a filter, or show up to 50.",
    );
    expect(footer(result(4, { below_quality: 0 }), NONE)).toBe(
      "Every report that meets the filters. Without a query there are no matched passages.",
    );
    expect(footer(result(0, { below_quality: 0 }), NONE)).toBe("");
  });

  test("several below the threshold", () => {
    expect(footer(result(4, { below_quality: 3, min_quality: 0.5 }), QUERY)).toBe(
      'A search returns the 10 best-matching reports; this one found 4. 3 more reports match below quality 0.50; lower "Quality ≥" to include them.',
    );
    expect(footer(result(4, { below_quality: 2 }), NONE)).toBe(
      "Every report that meets the filters. Without a query there are no matched passages. 2 more reports meet the filters below quality 0.30.",
    );
    expect(footer(result(0, { below_quality: 2 }), QUERY)).toBe(
      '2 reports meet the filters below quality 0.30; lower "Quality ≥" to include them.',
    );
  });

  test("the limit that was asked for is the one named", () => {
    expect(footer(result(12, { below_quality: 0 }), { query: true, limit: 50 })).toBe(
      "A search returns the 50 best-matching reports; this one found 12.",
    );
    expect(footer(result(1, { below_quality: 0 }), { query: true, limit: 1 })).toBe(
      "A search returns the best-matching report; this one found 1.",
    );
  });

  test("at 50 there is nothing more to show, and the footer does not offer it", () => {
    const full = result(50, { has_more: true, below_quality: 0 });
    expect(canShowMore(full, { query: true, limit: 50 })).toBe(false);
    expect(footer(full, { query: true, limit: 50 })).toBe(
      "These are the 50 best-matching reports, and more reports match. Narrow the search with a filter.",
    );
    expect(canShowMore(result(10, { has_more: true }), QUERY)).toBe(true);
    expect(canShowMore(result(10), QUERY)).toBe(false);
  });

  test("one report asked for, and more to come", () => {
    expect(footer(result(1, { has_more: true, below_quality: 0 }), { query: true, limit: 1 })).toBe(
      "This is the best-matching report, and more reports match. Narrow the search with a filter, or show up to 50.",
    );
    expect(
      footer(result(1, { has_more: true, below_quality: 0, semantic: false }), { query: false, limit: 1 }),
    ).toBe(
      "This is the newest report that meets the filters, and more reports meet them. Narrow the search with a filter, or show up to 50. Without a query there are no matched passages.",
    );
  });

  test("cut off without a query", () => {
    expect(footer(result(10, { has_more: true, semantic: false }), NONE)).toBe(
      "These are the newest 10 reports that meet the filters, and more reports meet them. Narrow the search with a filter, or show up to 50. Without a query there are no matched passages. 1 more report meets the filters below quality 0.30.",
    );
  });
});

describe("a hit", () => {
  test("its title, or its number when it has none", () => {
    expect(hitTitle(hit(7, { title: "Supply chain implant" }))).toBe("Supply chain implant");
    expect(hitTitle(hit(7, { title: null }))).toBe("Report 7");
  });

  test("publisher, date and quality; what is missing is left out", () => {
    expect(hitMeta(hit(7))).toBe("Sample Publisher Five · 2026-10-22 · quality 0.91");
    expect(hitMeta(hit(7, { publisher: null }))).toBe("2026-10-22 · quality 0.91");
    expect(hitMeta(hit(7, { publisher: null, published_on: null, quality: 0.3 }))).toBe(
      "quality 0.30",
    );
  });

  test("the summary counts, in the singular too", () => {
    expect(summaryWords(hit(7).summary)).toBe("31 behaviors · 14 commands and scripts · 4 figures");
    expect(summaryWords({ behaviors: 1, technical_details: 1, commands: 1, figures: 1, techniques: 0 })).toBe(
      "1 behavior · 1 command or script · 1 figure",
    );
    expect(summaryWords({ behaviors: 0, technical_details: 0, commands: 0, figures: 0, techniques: 0 })).toBe(
      "0 behaviors · 0 commands and scripts · 0 figures",
    );
  });

  test("the cluster chip", () => {
    expect(clusterWords(hit(7))).toBeNull();
    expect(clusterWords(hit(7, { cluster_id: 3, cluster_name: "Build pipeline intrusions" }))).toBe(
      "cluster · Build pipeline intrusions",
    );
    expect(clusterWords(hit(7, { cluster_id: 3, cluster_name: null }))).toBe("cluster · 3");
  });
});

describe("a passage", () => {
  test("each kind in the canvas's words", () => {
    expect(passage(snippet("behavior"))).toEqual({ kind: "behavior", sub: "", mono: false });
    expect(passage(snippet("section", { heading: "Process injection" }))).toEqual({
      kind: "report text",
      sub: "Process injection",
      mono: false,
    });
    expect(passage(snippet("technical_detail", { detail_kind: "api_call" }))).toEqual({
      kind: "technical detail",
      sub: "API call",
      mono: true,
    });
    expect(passage(snippet("figure", { heading: "Injection routine, decompiled" }))).toEqual({
      kind: "figure",
      sub: "Injection routine, decompiled",
      mono: false,
    });
    expect(passage(snippet("mention", { detail_kind: "tool" }))).toEqual({
      kind: "name in the report",
      sub: "tool",
      mono: false,
    });
  });

  test("every kind of technical detail has words", () => {
    const words = (kind: string) => passage(snippet("technical_detail", { detail_kind: kind })).sub;
    expect(
      [
        "command_line",
        "file_path",
        "registry_key",
        "lolbin",
        "service_name",
        "scheduled_task",
        "script",
        "api_call",
        "named_pipe",
        "mutex",
        "other",
      ].map(words),
    ).toEqual([
      "command line",
      "file path",
      "registry key",
      "LOLBin",
      "service name",
      "scheduled task",
      "script",
      "API call",
      "named pipe",
      "mutex",
      "other",
    ]);
  });

  test("a kind the page does not know is shown in its own words", () => {
    expect(passage(snippet("procedure_step", { heading: "Step 2" }))).toEqual({
      kind: "procedure step",
      sub: "Step 2",
      mono: false,
    });
    expect(passage(snippet("technical_detail", { detail_kind: "etw_provider" })).sub).toBe(
      "etw provider",
    );
    expect(passage(snippet("section")).sub).toBe("");
  });
});

describe("a citation", () => {
  test("a behavior: its number to the behavior, its lines to the full text", () => {
    expect(
      citation(206, snippet("behavior", { id: 4117, behavior_ordinal: 17, start_line: 96, end_line: 117 })),
    ).toEqual([
      { label: "B17", to: "/reports/206?behavior=4117" },
      { label: "L96–117", to: "/reports/206/text?lines=96-117" },
    ]);
  });

  test("one line, and a range", () => {
    expect(citation(206, snippet("technical_detail", { start_line: 104, end_line: 104 }))).toEqual([
      { label: "L104", to: "/reports/206/text?lines=104" },
    ]);
    expect(citation(206, snippet("section", { start_line: 338, end_line: 346 }))).toEqual([
      { label: "L338–346", to: "/reports/206/text?lines=338-346" },
    ]);
    expect(citation(206, snippet("mention", { start_line: 188, end_line: null }))).toEqual([
      { label: "L188", to: "/reports/206/text?lines=188" },
    ]);
  });

  test("a figure is cited by its number, not by the line it is anchored to", () => {
    expect(
      citation(206, snippet("figure", { start_line: 110, end_line: 110, figure_id: 33, figure_ordinal: 3 })),
    ).toEqual([{ label: "F3", to: "/reports/206/figures?figure=3" }]);
  });

  test("a behavior or a detail cited to a figure", () => {
    expect(
      citation(206, snippet("behavior", { id: 9, behavior_ordinal: 2, figure_id: 33, figure_ordinal: 3 })),
    ).toEqual([
      { label: "B2", to: "/reports/206?behavior=9" },
      { label: "F3", to: "/reports/206/figures?figure=3" },
    ]);
    expect(
      citation(206, snippet("technical_detail", { figure_id: 33, figure_ordinal: 3 })),
    ).toEqual([{ label: "F3", to: "/reports/206/figures?figure=3" }]);
  });

  test("nothing to cite gives nothing", () => {
    expect(citation(206, snippet("section"))).toEqual([]);
    expect(citation(206, snippet("figure", { start_line: 5, end_line: 5 }))).toEqual([
      { label: "L5", to: "/reports/206/text?lines=5" },
    ]);
  });
});
