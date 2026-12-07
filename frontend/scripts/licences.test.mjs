import { expect, test } from "vitest";
import { accepted, isFontPackage } from "./licences.mjs";

test("allowed licences and choices that include one are accepted", () => {
  for (const expression of [
    "MIT",
    "(MIT OR Apache-2.0)",
    "MIT AND ISC",
    "(MIT OR AGPL-3.0-only)",
    "AGPL-3.0-only OR MIT",
    "(MIT AND ISC) OR GPL-3.0-only",
  ]) {
    expect(accepted(expression), expression).toBe(true);
  }
});

test("anything that needs another licence is refused", () => {
  for (const expression of [
    "AGPL-3.0-only",
    "AGPL-3.0-or-later",
    "GPL-3.0-only",
    "MIT AND AGPL-3.0-only",
    "(MIT OR Apache-2.0) AND AGPL-3.0-only",
    "AGPL-3.0-only AND (MIT OR Apache-2.0)",
    "MIT OR (Apache-2.0 AND",
    "GPL-2.0-only WITH Classpath-exception-2.0",
    "SEE LICENSE IN LICENSE",
    "UNLICENSED",
    "",
    undefined,
  ]) {
    expect(accepted(expression), String(expression)).toBe(false);
  }
});

test("the font licence is accepted for a font package and for nothing else", () => {
  expect(accepted("OFL-1.1")).toBe(false);
  expect(accepted("OFL-1.1", { fonts: true })).toBe(true);
  expect(accepted("AGPL-3.0-only", { fonts: true })).toBe(false);
  expect(isFontPackage("node_modules/@fontsource/inter")).toBe(true);
  expect(isFontPackage("node_modules/x/node_modules/@fontsource/jetbrains-mono")).toBe(true);
  expect(isFontPackage("node_modules/@fontsource/inter/node_modules/other")).toBe(false);
  expect(isFontPackage("node_modules/fontsource-inter")).toBe(false);
  expect(isFontPackage("node_modules/react")).toBe(false);
});
