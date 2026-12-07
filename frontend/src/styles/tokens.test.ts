// The look comes from the canvas through the custom properties of
// global.css, which holds the canvas's values. A CSS Module that
// writes a colour itself would drift from it, so none may.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const SRC = join(import.meta.dirname, "..");

function modules(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return modules(path);
    return entry.name.endsWith(".module.css") ? [path] : [];
  });
}

// CSS's named colours that a rule could plausibly use. `transparent`,
// `currentColor` and `inherit` carry no colour of their own and are allowed.
const NAMED =
  "black|white|red|green|blue|yellow|orange|purple|gray|grey|silver|maroon|navy|teal|olive|lime|aqua|fuchsia|pink|brown|gold|crimson|tomato|coral|salmon|khaki|indigo|violet|orchid|plum|tan|beige|ivory|azure|lavender|cyan|magenta";

/** The literal colours in a stylesheet's declarations. */
export function literalColours(css: string): string[] {
  const found: string[] = [];
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, value] of text.matchAll(/:\s*([^;{}]+)[;}]/g)) {
    if (value === undefined) continue;
    // What is inside var(...) is a name, not a colour.
    const bare = value.replace(/var\(\s*--[\w-]+/g, "var(");
    for (const [match] of bare.matchAll(
      new RegExp(
        `#[0-9a-fA-F]{3,8}\\b|\\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\\(|(?<![\\w-])(?:${NAMED})(?![\\w-])`,
        "gi",
      ),
    )) {
      found.push(match);
    }
  }
  return found;
}

test("the check finds colours written out and passes tokens", () => {
  expect(literalColours(".a { color: #F2A33A; background: rgb(0 0 0 / 30%) }")).toEqual([
    "#F2A33A",
    "rgb(",
  ]);
  expect(literalColours(".a { border: 1px solid white }")).toEqual(["white"]);
  expect(literalColours(".a { color: var(--red); background: transparent }")).toEqual([]);
  expect(literalColours(".white-space { white-space: nowrap; color: var(--text-strong) }")).toEqual(
    [],
  );
});

test("no CSS Module contains a literal colour", () => {
  const files = modules(SRC);
  expect(files.length).toBeGreaterThan(0);
  const offenders = files.flatMap((file) =>
    literalColours(readFileSync(file, "utf8")).map((colour) => `${file}: ${colour}`),
  );
  expect(offenders).toEqual([]);
});
