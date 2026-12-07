// What the Full text and Figures tabs of a report have open, in their
// addresses, and what they make of the text, the evidence and the list
// of figures (design 8.6, "Addresses": a citation is an address of the
// Full text tab with its line range). Pure.
//
//   reports/7/text?lines=96-117            the range, marked and in view
//   reports/7/text?lines=96-117&cited=4117 and the card of that behavior
//   reports/7/figures?figure=3             the viewer on F3
import type { components } from "../api/schema";
import { countOf, formatCount, formatDate } from "../components/formats";
import type { Behavior, ReportState } from "./words";
import type { Line } from "./text";

type Schemas = components["schemas"];
export type FigureRow = Schemas["FigureOut"];
export type FigureDetail = Schemas["FigureDetail"];
export type Relevance = Schemas["FigureRelevance"];

export type Range = { start: number; end: number };

const LINES = /^([1-9]\d{0,8})(?:-([1-9]\d{0,8}))?$/;

/** The range `lines` names: `104` or `96-117`, as `GET /reports/{id}/source`
    takes it. Anything else, a line 0 and a range that ends before it
    starts are no range. */
export function readLines(text: string | null): Range | null {
  const found = text === null ? null : LINES.exec(text);
  if (!found) return null;
  const start = Number(found[1]);
  const end = found[2] === undefined ? start : Number(found[2]);
  return end < start ? null : { start, end };
}

/** `96-117`, or `104` for one line. */
export function linesParam(range: Range): string {
  return range.end === range.start ? String(range.start) : `${range.start}-${range.end}`;
}

/** "L96–117", "L104". */
export function rangeLabel(range: Range): string {
  return range.end === range.start ? `L${range.start}` : `L${range.start}–${range.end}`;
}

/** The range inside a text of `total` lines: its end is the last line at
    most, as the service has it. Null when it starts after the last line. */
export function within(range: Range | null, total: number): Range | null {
  if (range === null || range.start > total) return null;
  return { start: range.start, end: Math.min(range.end, total) };
}

/** What the page says of a range the text does not have. */
export function outsideWords(range: Range, total: number): string {
  return `${range.end === range.start ? `Line ${range.start} is` : `Lines ${range.start}–${range.end} are`} not in this text, which has ${countOf(total, "line")}.`;
}

const ROW = /^[1-9]\d{0,17}$/;

/** A behavior's ID from `cited`, or null. */
export function readCited(text: string | null): number | null {
  if (text === null || !ROW.test(text)) return null;
  const id = Number(text);
  return Number.isSafeInteger(id) ? id : null;
}

/** A figure's number from `figure`: 1 to what the service takes, or null. */
export function readFigure(text: string | null): number | null {
  if (text === null || !/^[1-9]\d{0,9}$/.test(text)) return null;
  const ordinal = Number(text);
  return ordinal <= 2 ** 31 - 1 ? ordinal : null;
}

// The outline.

export type Heading = { label: string; line: number; deep: boolean };

const ATX = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** The lines that are headings: outside code fences. */
export function headingLines(lines: readonly Line[]): Set<number> {
  const found = new Set<number>();
  let fence: string | null = null;
  for (const line of lines) {
    const mark = FENCE.exec(line.text)?.[1];
    if (fence !== null) {
      if (mark !== undefined && mark[0] === fence[0] && mark.length >= fence.length) fence = null;
      continue;
    }
    if (mark !== undefined) {
      fence = mark;
      continue;
    }
    if (ATX.test(line.text)) found.add(line.n);
  }
  return found;
}

/** The outline of a text: its headings with their lines. A single
    first-level heading that comes first is the title and is left out;
    a heading deeper than the shallowest of the rest is indented. */
export function outline(lines: readonly Line[]): Heading[] {
  const at = headingLines(lines);
  let found = lines
    .filter((line) => at.has(line.n))
    .map((line) => {
      const [, marks, label] = ATX.exec(line.text)!;
      return { level: marks!.length, label: label!.trim(), line: line.n };
    })
    .filter((heading) => heading.label !== "");
  const tops = found.filter((heading) => heading.level === 1);
  if (tops.length === 1 && found[0] === tops[0]) found = found.slice(1);
  const base = Math.min(...found.map((heading) => heading.level));
  return found.map((heading) => ({
    label: heading.label,
    line: heading.line,
    deep: heading.level > base,
  }));
}

// Citations.

/** The line ranges a behavior cites. */
export function rangesOf(behavior: Pick<Behavior, "sources">): Range[] {
  return behavior.sources.flatMap((source) =>
    source.start_line === null
      ? []
      : [
          {
            start: source.start_line,
            end:
              source.end_line === null || source.end_line < source.start_line
                ? source.start_line
                : source.end_line,
          },
        ],
  );
}

export type Cited = {
  /** The behaviors that cite the line, in report order. */
  by: Behavior[];
  /** Those of them whose range starts on it. */
  starts: Behavior[];
};

/** Which lines are cited, and by which behaviors. */
export function citedLines(behaviors: readonly Behavior[], total: number): Map<number, Cited> {
  const lines = new Map<number, Cited>();
  for (const behavior of behaviors) {
    for (const range of rangesOf(behavior)) {
      for (let n = range.start; n <= Math.min(range.end, total); n += 1) {
        let cited = lines.get(n);
        if (cited === undefined) lines.set(n, (cited = { by: [], starts: [] }));
        if (!cited.by.includes(behavior)) cited.by.push(behavior);
        if (n === range.start && !cited.starts.includes(behavior)) cited.starts.push(behavior);
      }
    }
  }
  return lines;
}

/** The range of `behavior` that holds line `n`. */
export function rangeAt(behavior: Pick<Behavior, "sources">, n: number): Range | null {
  return rangesOf(behavior).find((range) => n >= range.start && n <= range.end) ?? null;
}

/** The behavior whose card is open: the one `cited` names, or without
    it the first that cites exactly the range of the address. */
export function chosen(
  behaviors: readonly Behavior[],
  range: Range | null,
  cited: number | null,
): Behavior | null {
  if (cited !== null) {
    const named = behaviors.find((behavior) => behavior.id === cited);
    if (named !== undefined) return named;
  }
  if (range === null) return null;
  return (
    behaviors.find((behavior) =>
      rangesOf(behavior).some((one) => one.start === range.start && one.end === range.end),
    ) ?? null
  );
}

/** The behavior a press on a cited line chooses: the first that cites
    it, or, when the chosen one cites it already, the next, so that every
    behavior of a line cited by several can be reached. */
export function pressed(by: readonly Behavior[], current: Behavior | null): Behavior {
  const at = current === null ? -1 : by.indexOf(current);
  return by[(at + 1) % by.length]!;
}

/** "Line 52 Injects a thread B5, cited by behavior B5"; "… B5+, cited by
    behaviors B5 and B7". */
export function lineLabel(
  n: number,
  text: string,
  badge: string,
  by: readonly Pick<Behavior, "ordinal">[],
): string {
  const names = by.map((behavior) => `B${behavior.ordinal}`);
  const list =
    names.length === 1
      ? `behavior ${names[0]}`
      : `behaviors ${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  // The name holds what the line shows, its number, its text and its
  // badge in that order: a name that left the text out would hide a cited
  // line's words from a screen reader, and could not be asked for by what
  // is read on it (WCAG 2.5.3).
  // A line without text, and one without a badge (only the first line
  // of a citation has one), leave that part out.
  const shown = [`Line ${n}`, text.trim(), badge].filter((part) => part !== "").join(" ");
  return `${shown}, cited by ${list}`;
}

// The Full text tab's words.

/** How many lines are shown before "Show the remaining N lines". */
export const FIRST_LINES = 300;

/** "confirmed text · 412 lines · frozen 2026-10-23". */
export function textMeta(lineCount: number, confirmedAt: string | null): string {
  const frozen = formatDate(confirmedAt);
  return `confirmed text · ${countOf(lineCount, "line")}${frozen !== "" ? ` · frozen ${frozen}` : ""}`;
}

export function remainingWords(count: number): string {
  return count === 1 ? "Show the remaining line" : `Show the remaining ${formatCount(count)} lines`;
}

/** What a report whose text is not confirmed waits for. */
export const NO_TEXT: Record<ReportState, string> = {
  ingesting: "The report is being fetched and converted.",
  awaiting_review: "The converted text waits to be confirmed.",
  capturing_figures: "The report has no confirmed text.",
  awaiting_figure_selection: "The report has no confirmed text.",
  enriching: "The report has no confirmed text.",
  ready: "The report has no confirmed text.",
  failed: "A stage failed before the text was confirmed.",
};

// Figures.

/** The relevant figures after each line of a text of `total` lines: a
    figure with no line of its own comes after the last, as in the
    service's enriched text. */
export function figuresAfter<F extends Pick<FigureRow, "anchor_line" | "relevance">>(
  figures: readonly F[],
  total: number,
): Map<number, F[]> {
  const after = new Map<number, F[]>();
  for (const figure of figures) {
    if (figure.relevance !== "relevant") continue;
    const line = Math.min(figure.anchor_line ?? total, total);
    after.set(line, [...(after.get(line) ?? []), figure]);
  }
  return after;
}

export const figureLabel = (figure: Pick<FigureRow, "ordinal">) => `F${figure.ordinal}`;

/** "L18", or "no line" for a figure that is on none. */
export function anchorLabel(figure: Pick<FigureRow, "anchor_line">): string {
  return figure.anchor_line === null ? "no line" : `L${figure.anchor_line}`;
}

export function captionOf(figure: Pick<FigureRow, "caption">): string {
  return figure.caption !== null && figure.caption.trim() !== "" ? figure.caption : "No caption";
}

/** "Figure F3: Injection routine": what an image is called. */
export function figureAlt(figure: Pick<FigureRow, "ordinal" | "caption">): string {
  return figure.caption !== null && figure.caption.trim() !== ""
    ? `Figure F${figure.ordinal}: ${figure.caption}`
    : `Figure F${figure.ordinal}`;
}

/** The behaviors that cite a figure, in report order. */
export function citing(behaviors: readonly Behavior[], ordinal: number): Behavior[] {
  return behaviors.filter((behavior) =>
    behavior.sources.some((source) => source.figure_ordinal === ordinal),
  );
}

/** "cited by B4, B7" or "not cited". */
export function citedByLabel(by: readonly Pick<Behavior, "ordinal">[]): string {
  return by.length > 0 ? `cited by ${by.map((one) => `B${one.ordinal}`).join(", ")}` : "not cited";
}

/** "Figure F3 · anchored at L109". */
export function viewerTitle(figure: Pick<FigureRow, "ordinal" | "anchor_line">): string {
  return figure.anchor_line === null
    ? `Figure F${figure.ordinal} · not anchored to a line`
    : `Figure F${figure.ordinal} · anchored at L${figure.anchor_line}`;
}

export const RELEVANCE: Record<Relevance, string> = {
  relevant: "relevant",
  irrelevant: "not relevant",
  undecided: "not decided",
};

/** "L109 · relevant (operator)". */
export function relevanceLine(
  figure: Pick<FigureRow, "anchor_line" | "relevance" | "relevance_source">,
): string {
  return `${anchorLabel(figure)} · ${RELEVANCE[figure.relevance]}${figure.relevance_source !== null ? ` (${figure.relevance_source})` : ""}`;
}

/** Why a figure has no description, by its relevance. */
export const NOT_DESCRIBED: Record<Relevance, string> = {
  irrelevant:
    "Marked not relevant, so it has no description or transcription and is left out of the enriched Markdown.",
  undecided:
    "Not decided yet, so it has no description or transcription and is left out of the enriched Markdown.",
  relevant:
    "Not described yet, so it has no description or transcription and is left out of the enriched Markdown.",
};

/** The groups of the Figures tab, in the order drawn. */
export const GROUPS: { relevance: Relevance; label: string; head: string }[] = [
  { relevance: "relevant", label: "Relevant figures", head: "Relevant · described and searchable" },
  { relevance: "undecided", label: "Figures not decided yet", head: "Not decided yet · waiting for the selection" },
  { relevance: "irrelevant", label: "Figures marked not relevant", head: "Not relevant · kept, not described" },
];
