// The service's numbered text (design 7.4, 8.1a): every line of a report
// arrives as `L000123: ` and the line. Pure.

export type Line = { n: number; text: string };

const NUMBERED = /^L(\d{6,}): ?(.*)$/;
const FIGURE_START = /^<<< figure F\d+ >>>$/;
const FIGURE_END = /^<<< end figure F\d+ >>>$/;

/** The lines of a numbered text, each with its number. A line that carries
    no number (there is none in `/source`) is left out. */
export function numberedLines(text: string): Line[] {
  const lines: Line[] = [];
  for (const raw of text.split("\n")) {
    const found = NUMBERED.exec(raw);
    if (found) lines.push({ n: Number(found[1]), text: found[2] ?? "" });
  }
  return lines;
}

/** The enriched text without the line numbers: the report's Markdown, with
    each figure's block where the service put it. The lines of a figure's
    block carry no number and are kept as they are, also one that happens
    to look numbered. */
export function withoutNumbers(text: string): string {
  let inFigure = false;
  return text
    .split("\n")
    .map((raw) => {
      if (inFigure) {
        if (FIGURE_END.test(raw)) inFigure = false;
        return raw;
      }
      if (FIGURE_START.test(raw)) {
        inFigure = true;
        return raw;
      }
      const found = NUMBERED.exec(raw);
      return found ? (found[2] ?? "") : raw;
    })
    .join("\n");
}

/** The `lines` to ask `/source` for around a citation: one line before
    and one after, from line 1. The service ends a range at the last line. */
export function around(start: number, end: number | null): string {
  const last = end === null || end < start ? start : end;
  return `${Math.max(1, start - 1)}-${last + 1}`;
}
