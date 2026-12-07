// The look of a brief's page against the canvas's Brief artboard: a
// baseline for each state, and the computed values that must hold.
import { deletedBrief, EARLIER, Service } from "./data/briefs";
import { READER } from "./data/keys";
import { expect, test } from "./fixtures";
import {
  action,
  addTag,
  address,
  citeButton,
  deleted,
  exportNote,
  field,
  open,
  outline,
  stepCard,
  superseded,
  tagButton,
  tagForm,
  tagPanel,
  tagRows,
  title,
} from "./support/briefPage";
import { baseline, CANVAS, expectCanvasBasics } from "./support/look";

test.use({ viewport: { width: 1440, height: 900 } });

test("the page as it opens: the artboard's brief, with its two superseded references", async ({
  page,
  api,
}, info) => {
  await open(page, api);
  await expectCanvasBasics(page);
  await expect(stepCard(page, 9)).toBeVisible();

  // The values the canvas fixes: the title, the overlines, a step's
  // number in the accent, the controls' heights.
  await expect(title(page)).toHaveCSS("font-size", "24px");
  await expect(title(page)).toHaveCSS("font-weight", "600");
  await expect(page.locator("#bf-obj")).toHaveCSS("font-family", /JetBrains Mono/);
  await expect(page.locator("#bf-obj")).toHaveCSS("text-transform", "uppercase");
  await expect(stepCard(page, 1).locator("> span")).toHaveCSS("color", CANVAS.accent);
  await expect(addTag(page)).toHaveCSS("color", CANVAS.accent);
  for (const control of [
    action(page, "Copy as Markdown"),
    action(page, "Download .md"),
    tagButton(page, "priority:high"),
    addTag(page),
    citeButton(stepCard(page, 1)),
    outline(page).first(),
  ]) {
    const box = await control.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(CANVAS.control);
  }
  // The superseded steps have the amber edge, the others the panel's.
  await expect(stepCard(page, 6)).toHaveCSS("border-left-color", "rgb(246, 189, 107)");
  await expect(stepCard(page, 1)).toHaveCSS("border-left-color", "rgb(38, 45, 56)");
  await expect(superseded(page)).toHaveCSS("background-color", "rgb(42, 34, 19)");

  await baseline(page, info, "brief-default");
});

test("the first step's cited lines shown, as the artboard opens", async ({ page, api }, info) => {
  await open(page, api);
  await citeButton(stepCard(page, 1)).click();
  await expect(stepCard(page, 1).getByText("The kit relays every request")).toBeVisible();
  await baseline(page, info, "brief-cited");
});

test("a deleted source report", async ({ page, api }, info) => {
  await open(page, api, { service: new Service([deletedBrief()]) });
  await expect(deleted(page)).toBeVisible();
  await citeButton(stepCard(page, 1)).click();
  await expect(stepCard(page, 1).getByText("The kit relays every request")).toBeVisible();
  await baseline(page, info, "brief-deleted");
});

test("a tag's list of briefs open", async ({ page, api }, info) => {
  await open(page, api);
  await tagButton(page, "priority:high").click();
  await expect(tagRows(page)).toHaveCount(2);
  await expect(tagPanel(page)).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await page.mouse.move(0, 0);
  await baseline(page, info, "brief-tag-open");
});

test("the other tag's list, for a reader: nothing that writes", async ({ page, api }, info) => {
  await open(page, api, { who: READER, address: address(undefined, "?tag=32") });
  await expect(tagRows(page)).toHaveCount(3);
  await baseline(page, info, "brief-tag-reader");
});

test("'Add tag' open, refused", async ({ page, api }, info) => {
  await open(page, api);
  await addTag(page).click();
  await field(tagForm(page), "Key").fill("Priority");
  await field(tagForm(page), "Value (optional)").fill("high");
  await tagForm(page).locator("button[type=submit]").click();
  await expect(tagForm(page).locator("[role=alert]")).toHaveText("This brief already has that tag.");
  await baseline(page, info, "brief-tag-form");
});

test("copied: the line under the buttons", async ({ page, api }, info) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: () => Promise.resolve() },
    });
  });
  await open(page, api);
  await action(page, "Copy as Markdown").click();
  await expect(exportNote(page)).toHaveCSS("color", "rgb(127, 214, 168)");
  await baseline(page, info, "brief-copied");
});

test("an earlier version: no superseded reference, one tag, the version before it", async ({
  page,
  api,
}, info) => {
  await open(page, api, { address: address(EARLIER) });
  await expect(action(page, "← Version 1")).toBeVisible();
  await baseline(page, info, "brief-earlier");
});
