// The accessibility check: axe on every page
// and its main states (support/states.ts). A serious or critical finding
// fails the test unless it is one of the recorded exclusions below, each
// one rule on one element. Moderate and minor findings do not fail it;
// each test writes them into its annotations.
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { STATES } from "./support/states";

// What axe checks: the rules of WCAG 2.0, 2.1 and 2.2 at levels A and AA,
// and its best practices.
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

type Exclusion = {
  /** The one rule. */
  rule: string;
  /** The one element, as a selector that axe's target must match. */
  element: RegExp;
  /** The states it is on; every state when left out. */
  states?: string[];
  why: string;
};

// Named in design 8.6, "As built", and in docs/known-limitations.md.
const EXCLUSIONS: Exclusion[] = [
  // A cited line of the full text is a button as high as a line of the
  // text, 22px, where WCAG 2.5.8 asks 24px of a target. The artboard
  // (ReportText) draws the text with a line height of 22px, and the lines
  // stand one under another with nothing between them, so the height
  // cannot be given without changing the look. The criterion excepts a
  // target whose size is set by the line height of text; axe does not
  // know that these are lines of a text. Known gap.
  {
    rule: "target-size",
    element: /^#L\d+$/,
    states: ["Report, full text: a citation's card"],
    why: "a cited line is as high as the text's line, 22px, as drawn",
  },
  // While a find field's list is open, Base UI's combobox marks everything
  // outside the field and the list `aria-hidden` (its focus manager is
  // modal whenever the field is outside the list; no property changes
  // that). Those parts of the page still hold controls, which is what the
  // rule refuses. Tab closes the list of a picker of one item; a picker of
  // several keeps its list open until Escape. Known gap. One
  // entry for each part of Reports that is hidden so.
  ...[
    /^header$/,
    /^form$/,
    /^\._chips_\w+$/,
    /^\._head_\w+$/,
    /^\._values_\w+$/,
    /^\._cards_\w+$/,
    /^\._inventory_\w+$/,
  ].map((element) => ({
    rule: "aria-hidden-focus",
    element,
    states: ["Reports: a find field with its list open"],
    why: "Base UI hides the page outside an open list from assistive technology",
  })),
];

function excluded(state: string, rule: string, target: string): boolean {
  return EXCLUSIONS.some(
    (one) =>
      one.rule === rule &&
      one.element.test(target) &&
      (one.states === undefined || one.states.includes(state)),
  );
}

// Firefox as Playwright builds it (159) ends the page's process when the
// property that reflects an ARIA attribute naming other elements
// (`ariaLabelledByElements` and the like) is read on an element React
// made, and axe reads it to work out an accessible name. Setting each
// such attribute again to the value it has, on the element as it stands
// in the page, makes the read safe. The attributes, and so what axe
// checks, are the same before and after; nothing of the application
// reads these properties.
const NAMING = [
  "aria-labelledby",
  "aria-describedby",
  "aria-controls",
  "aria-owns",
  "aria-activedescendant",
  "aria-details",
  "aria-errormessage",
  "aria-flowto",
];

async function settleNaming(page: Page): Promise<void> {
  await page.evaluate((names) => {
    for (const name of names) {
      for (const element of document.querySelectorAll(`[${name}]`)) {
        element.setAttribute(name, element.getAttribute(name)!);
      }
    }
  }, NAMING);
}

for (const state of STATES) {
  test(`${state.name}: no serious or critical finding`, async ({ page, api, browserName }, info) => {
    await state.open(page, api);
    if (browserName === "firefox") await settleNaming(page);
    const { violations, incomplete } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    // What axe could not decide by itself is not a finding; it is printed
    // with the rest.
    for (const one of incomplete) {
      console.log(`axe undecided | ${state.page} | ${one.id} | ${one.nodes.length} | ${state.name}`);
    }

    const grave: string[] = [];
    for (const violation of violations) {
      const nodes = violation.nodes.map((node) => node.target.join(" "));
      if (violation.impact === "serious" || violation.impact === "critical") {
        for (const node of violation.nodes) {
          const target = node.target.join(" ");
          if (excluded(state.name, violation.id, target)) continue;
          grave.push(`${violation.impact} ${violation.id}: ${target}\n    ${node.failureSummary ?? ""}`);
        }
      } else {
        const found = `${state.page} | ${violation.id} | ${nodes.length}`;
        info.annotations.push({ type: `axe ${violation.impact ?? "unrated"}`, description: found });
        // One line for each.
        console.log(`axe ${violation.impact ?? "unrated"} | ${found} | ${state.name}`);
      }
    }
    expect(grave, `serious and critical findings on "${state.name}"`).toEqual([]);
  });
}
