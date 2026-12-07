// The look of a page against the canvas: the baseline
// picture of a page state, and the few computed values that must hold
// whatever else changes.
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";

/** Compares the page with its baseline, `e2e/baselines/{name}.png`. Only
    Chromium has baselines: fonts render the same each time in its
    container, and one picture for each state is enough to catch a shared
    component moving an earlier page. */
export async function baseline(
  page: Page,
  info: TestInfo,
  name: string,
  /** `window` pictures what the window shows and not the whole page: for
      a state with a floating list open. Picturing the whole page changes
      the window's measures for a moment, and a list that follows them
      can come to rest on the other side of its field. */
  options: { window?: boolean } = {},
): Promise<void> {
  if (info.project.name !== "chromium") return;
  await page.evaluate(() => document.fonts.ready);
  await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: options.window !== true });
}

// The canvas's values (src/styles/global.css takes them from the artboards).
export const CANVAS = {
  page: "rgb(14, 17, 22)",
  text: "rgb(230, 233, 238)",
  accent: "rgb(242, 163, 58)",
  fontSize: "14px",
  control: 44,
};

/** The page background and the body's font, and that the canvas's two
    typefaces were loaded from the origin and are the ones in use. */
export async function expectCanvasBasics(page: Page): Promise<void> {
  const body = page.locator("body");
  await expect(body).toHaveCSS("background-color", CANVAS.page);
  await expect(body).toHaveCSS("font-size", CANVAS.fontSize);
  await expect(body).toHaveCSS("font-family", /^"?Inter"?,/);
  await page.evaluate(() => document.fonts.ready);
  const loaded = await page.evaluate(() => ({
    inter: document.fonts.check('400 14px "Inter"'),
    families: [...document.fonts]
      .filter((face) => face.status === "loaded")
      .map((face) => face.family.replace(/"/g, "")),
  }));
  expect(loaded.inter).toBe(true);
  expect(loaded.families).toContain("Inter");
}

/** A primary button: the accent behind it, and tall enough to press. */
export async function expectPrimary(button: Locator): Promise<void> {
  await expect(button).toHaveCSS("background-color", CANVAS.accent);
  const box = await button.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(CANVAS.control);
}
