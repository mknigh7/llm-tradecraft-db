// The pure parts of the Full text and Figures tabs: what the address
// names, the outline, which behavior cites which line, and the words.
import { expect, test } from "vitest";
import spec from "../../openapi.json";
import {
  anchorLabel,
  chosen,
  citedByLabel,
  citedLines,
  citing,
  figureAlt,
  figuresAfter,
  GROUPS,
  headingLines,
  lineLabel,
  linesParam,
  NOT_DESCRIBED,
  outline,
  outsideWords,
  pressed,
  rangeAt,
  rangeLabel,
  readCited,
  readFigure,
  readLines,
  RELEVANCE,
  relevanceLine,
  remainingWords,
  textMeta,
  viewerTitle,
  within,
} from "./tabs";
import type { Behavior } from "./words";

test("`lines` is a line or a range, as the source endpoint takes it; anything else is no range", () => {
  expect(readLines("104")).toEqual({ start: 104, end: 104 });
  expect(readLines("96-117")).toEqual({ start: 96, end: 117 });
  expect(readLines("7-7")).toEqual({ start: 7, end: 7 });
  for (const text of [null, "", "0", "0-4", "117-96", "abc", "96-", "-5", "9 6", "1.5", "96-117-120", "96–117", "L96", "1e3", "12345678901"])
    expect(readLines(text), String(text)).toBeNull();
});

test("a range goes back into an address as it came, and has its label", () => {
  expect(linesParam({ start: 96, end: 117 })).toBe("96-117");
  expect(linesParam({ start: 104, end: 104 })).toBe("104");
  expect(rangeLabel({ start: 96, end: 117 })).toBe("L96–117");
  expect(rangeLabel({ start: 104, end: 104 })).toBe("L104");
  for (const text of ["104", "96-117"]) expect(linesParam(readLines(text)!)).toBe(text);
});

test("a range ends at the last line at most, and one that starts after it is none", () => {
  expect(within({ start: 96, end: 117 }, 412)).toEqual({ start: 96, end: 117 });
  expect(within({ start: 400, end: 500 }, 412)).toEqual({ start: 400, end: 412 });
  expect(within({ start: 412, end: 412 }, 412)).toEqual({ start: 412, end: 412 });
  expect(within({ start: 413, end: 420 }, 412)).toBeNull();
  expect(within(null, 412)).toBeNull();
  expect(outsideWords({ start: 500, end: 510 }, 412)).toBe(
    "Lines 500–510 are not in this text, which has 412 lines.",
  );
  expect(outsideWords({ start: 2, end: 2 }, 1)).toBe("Line 2 is not in this text, which has 1 line.");
});

test("`cited` and `figure` are numbers the service can have, or nothing", () => {
  expect(readCited("4117")).toBe(4117);
  for (const text of [null, "", "0", "-1", "abc", "9007199254740993", "1.5"]) expect(readCited(text)).toBeNull();
  expect(readFigure("3")).toBe(3);
  expect(readFigure("2147483647")).toBe(2147483647);
  for (const text of [null, "", "0", "-3", "F3", "3.0", "2147483648", "99999999999"])
    expect(readFigure(text)).toBeNull();
});

const numbered = (texts: string[]) => texts.map((text, index) => ({ n: index + 1, text }));

test("the outline is the headings with their lines; the title is left out and sub-headings are deep", () => {
  const lines = numbered([
    "# Supply chain implant",
    "",
    "## Summary",
    "text",
    "## Intrusion ##",
    "### Initial access",
    "#hashtag is no heading",
    "```",
    "## inside a code block",
    "```",
    "   ## Indented by three",
    "    ## Indented by four is code",
    "##",
  ]);
  expect(outline(lines)).toEqual([
    { label: "Summary", line: 3, deep: false },
    { label: "Intrusion", line: 5, deep: false },
    { label: "Initial access", line: 6, deep: true },
    { label: "Indented by three", line: 11, deep: false },
  ]);
  expect([...headingLines(lines)]).toEqual([1, 3, 5, 6, 11]);
});

test("a text whose sections are first-level headings keeps them all; one without headings has no outline", () => {
  expect(outline(numbered(["# One", "# Two", "## Under two"]))).toEqual([
    { label: "One", line: 1, deep: false },
    { label: "Two", line: 2, deep: false },
    { label: "Under two", line: 3, deep: true },
  ]);
  expect(outline(numbered(["no heading", "~~~", "# in a fence", "~~~~"]))).toEqual([]);
  // A fence is closed only by its own mark, as long or longer.
  expect(outline(numbered(["````", "```", "# still code", "````", "## Out"]))).toEqual([
    { label: "Out", line: 5, deep: false },
  ]);
});

function behavior(id: number, sources: [number | null, number | null, number?][]): Behavior {
  return {
    id,
    ordinal: id - 4100,
    statement: `Statement ${id}`,
    classification: "report_supported",
    confidence: "high",
    uncertainties: [],
    verified: false,
    verified_at: null,
    sources: sources.map(([start, end, figure]) => ({
      start_line: start,
      end_line: end,
      figure_id: figure === undefined ? null : 30 + figure,
      figure_ordinal: figure ?? null,
    })),
    mappings: [],
    procedures: [],
    actors: [],
    tools: [],
    targets: [],
  };
}

const B5 = behavior(4105, [[52, 60]]);
const B6 = behavior(4106, [[58, 61], [70, null]]);
const B7 = behavior(4107, [[96, 117], [null, null, 3]]);
const B8 = behavior(4108, [[52, 60], [410, 500]]);
const ALL = [B5, B6, B7, B8];

test("each cited line knows the behaviors that cite it and those that start on it", () => {
  const lines = citedLines(ALL, 412);
  expect(lines.get(51)).toBeUndefined();
  expect(lines.get(52)).toEqual({ by: [B5, B8], starts: [B5, B8] });
  expect(lines.get(58)).toEqual({ by: [B5, B6, B8], starts: [B6] });
  expect(lines.get(61)).toEqual({ by: [B6], starts: [] });
  // A citation of one line, and one that runs past the end of the text.
  expect(lines.get(70)).toEqual({ by: [B6], starts: [B6] });
  expect(lines.get(412)).toEqual({ by: [B8], starts: [] });
  expect(lines.has(413)).toBe(false);
  expect(rangeAt(B6, 70)).toEqual({ start: 70, end: 70 });
  expect(rangeAt(B6, 59)).toEqual({ start: 58, end: 61 });
  expect(rangeAt(B6, 62)).toBeNull();
});

test("the card is of the behavior the address names, or of the first that cites exactly its range", () => {
  expect(chosen(ALL, { start: 52, end: 60 }, null)).toBe(B5);
  expect(chosen(ALL, { start: 52, end: 60 }, 4108)).toBe(B8);
  expect(chosen(ALL, { start: 96, end: 117 }, null)).toBe(B7);
  expect(chosen(ALL, { start: 96, end: 116 }, null)).toBeNull();
  expect(chosen(ALL, null, null)).toBeNull();
  expect(chosen(ALL, null, 4106)).toBe(B6);
  // A behavior the evidence does not have is as none.
  expect(chosen(ALL, { start: 52, end: 60 }, 9999)).toBe(B5);
  expect(chosen(ALL, { start: 1, end: 2 }, 9999)).toBeNull();
});

test("a press on a line chooses the first behavior that cites it, and the next when that one is chosen", () => {
  const by = [B5, B6, B8];
  expect(pressed(by, null)).toBe(B5);
  expect(pressed(by, B7)).toBe(B5);
  expect(pressed(by, B5)).toBe(B6);
  expect(pressed(by, B6)).toBe(B8);
  expect(pressed(by, B8)).toBe(B5);
  expect(pressed([B5], B5)).toBe(B5);
  // The name holds what the line shows: its number, its text, its badge.
  expect(lineLabel(52, "Injects a thread.", "B5", [B5])).toBe(
    "Line 52 Injects a thread. B5, cited by behavior B5",
  );
  expect(lineLabel(58, "", "B5+", by)).toBe("Line 58 B5+, cited by behaviors B5, B6 and B8");
  expect(lineLabel(59, " then ", "", [B5])).toBe("Line 59 then, cited by behavior B5");
  expect(lineLabel(60, "", "", [B5])).toBe("Line 60, cited by behavior B5");
});

test("the words of the Full text tab", () => {
  expect(textMeta(412, "2026-10-23")).toBe("confirmed text · 412 lines · frozen 2026-10-23");
  expect(textMeta(1, null)).toBe("confirmed text · 1 line");
  expect(textMeta(2946, null)).toBe("confirmed text · 2,946 lines");
  expect(remainingWords(349)).toBe("Show the remaining 349 lines");
  expect(remainingWords(1)).toBe("Show the remaining line");
  expect(remainingWords(1200)).toBe("Show the remaining 1,200 lines");
});

test("the relevant figures come after their lines; one with no line, or a line past the end, after the last", () => {
  const figure = (ordinal: number, anchor: number | null, relevance: "relevant" | "irrelevant" | "undecided" = "relevant") => ({
    ordinal,
    anchor_line: anchor,
    relevance,
  });
  const figures = [figure(1, 18), figure(2, 18), figure(3, null), figure(4, 900), figure(5, 1, "irrelevant"), figure(6, 2, "undecided")];
  const after = figuresAfter(figures, 412);
  expect([...after.keys()]).toEqual([18, 412]);
  expect(after.get(18)!.map((one) => one.ordinal)).toEqual([1, 2]);
  expect(after.get(412)!.map((one) => one.ordinal)).toEqual([3, 4]);
});

test("the words of a figure", () => {
  expect(anchorLabel({ anchor_line: 18 })).toBe("L18");
  expect(anchorLabel({ anchor_line: null })).toBe("no line");
  expect(figureAlt({ ordinal: 3, caption: "Injection routine" })).toBe("Figure F3: Injection routine");
  expect(figureAlt({ ordinal: 3, caption: null })).toBe("Figure F3");
  expect(viewerTitle({ ordinal: 3, anchor_line: 109 })).toBe("Figure F3 · anchored at L109");
  expect(viewerTitle({ ordinal: 3, anchor_line: null })).toBe("Figure F3 · not anchored to a line");
  expect(relevanceLine({ anchor_line: 109, relevance: "relevant", relevance_source: "operator" })).toBe(
    "L109 · relevant (operator)",
  );
  expect(relevanceLine({ anchor_line: null, relevance: "undecided", relevance_source: null })).toBe(
    "no line · not decided",
  );
  expect(citing(ALL, 3)).toEqual([B7]);
  expect(citing(ALL, 4)).toEqual([]);
  expect(citedByLabel([B7, B8])).toBe("cited by B7, B8");
  expect(citedByLabel([])).toBe("not cited");
});

test("every relevance of the API has its words and its group", () => {
  const relevances = (spec.components.schemas.FigureRelevance as { enum: string[] }).enum;
  expect(Object.keys(RELEVANCE).sort()).toEqual([...relevances].sort());
  expect(Object.keys(NOT_DESCRIBED).sort()).toEqual([...relevances].sort());
  expect(GROUPS.map((group) => group.relevance).sort()).toEqual([...relevances].sort());
});
