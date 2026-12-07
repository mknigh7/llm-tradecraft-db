// The keyboard: every page can be used without a mouse, and the focus can
// always be seen.
//
// The first part walks every page and its main states (support/states.ts)
// with Tab alone (support/tabwalk.ts says what a walk holds a page to).
// The second works by keyboard the kinds of control that no earlier test
// works; each page's own tests work the others.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import * as reviewText from "./support/reviewTextPage";
import { STATES } from "./support/states";
import { walk } from "./support/tabwalk";

// A menu and a picker's list are not walked with Tab: Tab closes them,
// as the library has it, and their items are reached with the arrows
// (report.spec.ts "the menu by keyboard…", reports.pickers.spec.ts
// "Actor: found by an alias as it is typed, chosen by keyboard…",
// trial.spec.ts "a menu works by keyboard").
const WALKED = STATES.filter((state) => state.kind !== "popup");

for (const state of WALKED) {
  test(`${state.name}: Tab reaches every control, in the order drawn, and the focus is seen`, async ({
    page,
    api,
  }) => {
    await state.open(page, api);
    const walked = await walk(page);
    expect(walked.faults, `what Tab found on "${state.name}"`).toEqual([]);
    // The walk walked something: a page with no control at all would pass it.
    expect(walked.stops.length).toBeGreaterThan(0);
    expect(walked.stops.length).toBeGreaterThanOrEqual(walked.expected);
  });
}

// Backwards, on the first state of each page.
const FIRST = WALKED.filter(
  (state, index) => WALKED.findIndex((other) => other.page === state.page) === index,
);

for (const state of FIRST) {
  test(`${state.name}: Shift+Tab goes the same way back`, async ({ page, api }) => {
    await state.open(page, api);
    const walked = await walk(page, "Shift+Tab");
    expect(walked.faults, `what Shift+Tab found on "${state.name}"`).toEqual([]);
    expect(walked.stops.length).toBeGreaterThanOrEqual(walked.expected);
  });
}

// The kinds of control that no earlier test works by keyboard.

const state = (name: string) => {
  const found = STATES.find((one) => one.name === name);
  if (found === undefined) throw new Error(`the catalogue has no state "${name}"`);
  return found;
};

/** Presses Tab until the control has the focus, as a person would. */
async function tabTo(page: Page, control: Locator, most = 120): Promise<void> {
  for (let press = 0; press < most; press += 1) {
    if (await control.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  await expect(control, `reached with Tab in ${most} presses`).toBeFocused();
}

test("a file's field by keyboard: Tab reaches it, Enter opens the browser's chooser, and the file chosen is the form's", async ({
  page,
  api,
}) => {
  await state("Add a report: 'Upload a file' chosen").open(page, api);
  const field = page.locator('form[aria-label="New report"] input[type="file"]');
  await tabTo(page, field);
  // The test asks to be told of the chooser before the key is pressed,
  // and that asking has reached the browser once it has answered again.
  const opened = page.waitForEvent("filechooser");
  await page.evaluate(() => null);
  await page.keyboard.press("Enter");
  const chooser = await opened;
  await chooser.setFiles({
    name: "notes.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Notes\n\nA line.\n"),
  });
  expect(await field.evaluate((input: HTMLInputElement) => input.files?.[0]?.name)).toBe("notes.md");
  // The field keeps the focus, and the form says nothing against the file.
  await expect(field).toBeFocused();
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
});

test("a choice field by keyboard: Tab reaches the tool's kind, an arrow changes it, and Enter on 'Save' sends it", async ({
  page,
  api,
}) => {
  await state("Entities: a tool's notes dialog").open(page, api);
  const dialog = page.getByRole("dialog");
  const kind = dialog.locator("select");
  await tabTo(page, kind);
  const before = await kind.evaluate((select: HTMLSelectElement) => ({
    at: select.selectedIndex,
    values: [...select.options].map((option) => option.value),
  }));
  expect(before.values.length).toBeGreaterThan(1);
  // Down the list, or up from its last entry.
  const last = before.at === before.values.length - 1;
  await page.keyboard.press(last ? "ArrowUp" : "ArrowDown");
  const chosen = before.values[before.at + (last ? -1 : 1)]!;
  await expect(kind).toHaveValue(chosen);
  await expect(kind).toBeFocused();
  await tabTo(page, dialog.getByRole("button", { name: "Save" }));
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  const sent = api.calls("patch", "/entities/{kind}/{entity_id}");
  expect(sent).toHaveLength(1);
  expect((sent[0]!.body as { tool_kind: string | null }).tool_kind).toBe(chosen === "" ? null : chosen);
});

test("a box that scrolls by keyboard: Tab reaches the converter's output, and the keys scroll it to its end and back", async ({
  page,
  api,
}) => {
  // A conversion of more lines than the pane shows.
  const converted = Array.from({ length: 80 }, (_, line) => `Line ${line + 1} of the conversion.`).join("\n");
  await reviewText.open(page, api, { converted });
  await reviewText.showConverted(page);
  const box = page.locator("main section", { hasText: "Converter output" }).locator("div[tabindex='0']");
  await expect(box).toHaveCount(1);
  const more = await box.evaluate((element) => element.scrollHeight - element.clientHeight);
  expect(more, "the pane has more than it shows").toBeGreaterThan(20);
  await tabTo(page, box);
  await page.keyboard.press("End");
  await expect.poll(() => box.evaluate((element) => element.scrollTop)).toBeGreaterThanOrEqual(more - 1);
  await page.keyboard.press("Home");
  await expect.poll(() => box.evaluate((element) => element.scrollTop)).toBe(0);
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => box.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(box).toBeFocused();
});

// At 200% (zoom.spec.ts says how that is made) the two wide tables are
// in boxes that scroll sideways. Without a mouse, what is to the right
// must come into view with the keys.
test.describe("at 200%", () => {
  test.use({ viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 });

  for (const [name, last] of [
    ["Reports", "State"],
    ["Campaigns", "Briefs"],
  ] as const) {
    test(`${name}: with the focus on a row's link, the arrows bring the table's last column into view`, async ({
      page,
      api,
    }) => {
      await state(name).open(page, api);
      const table = page.locator("main table");
      const link = table.locator("tbody tr a").first();
      const cell = table.locator("tbody tr").first().locator("td").last();
      await expect(table.locator("thead th").last()).toHaveText(last);
      const hidden = () =>
        cell.evaluate((element) => {
          const box = element.getBoundingClientRect();
          return Math.max(box.right - window.innerWidth, 0);
        });
      expect(await hidden(), "the last column starts beyond the window").toBeGreaterThan(0);
      await tabTo(page, link);
      for (let press = 0; press < 60 && (await hidden()) > 0; press += 1) {
        await page.keyboard.press("ArrowRight");
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => done(null))));
      }
      await expect.poll(hidden).toBe(0);
      await expect(link).toBeFocused();
    });
  }
});
