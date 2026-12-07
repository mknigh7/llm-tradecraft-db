// The look of Confirm text: a baseline for each state,
// and the computed values and measures that must hold. The page opens on
// the Preview alone and the editor is opened beside it (design 8.6,
// "Addresses, the editor and the check"); the measures of the
// editor, the bar and the dialogs are those of the canvas's ReviewText
// artboard. The states are pictured in a window of 1440 by 1160.
import type { Locator, Page } from "@playwright/test";
import { afterConfirmation, answerReviewText, confirmedAs, DRAFT, NOW, reviewed } from "./data/reviewText";
import { expect, reply, setVisible, signIn, test } from "./fixtures";
import type { Api } from "./support/api";
import { baseline, expectCanvasBasics, expectPrimary } from "./support/look";
import {
  alert,
  area,
  back,
  bar,
  barState,
  button,
  cannot,
  chip,
  closeEditor,
  confirmText,
  conflict,
  converted,
  down,
  download,
  editText,
  find,
  findField,
  freeze,
  gutter,
  invalid,
  loadSaved,
  meta,
  notices,
  open,
  pane,
  place,
  preview,
  reject,
  rejecting,
  restore,
  save,
  showConverted,
  side,
  skip,
  title,
} from "./support/reviewTextPage";

const AS_DRAWN = { width: 1440, height: 1160 };
/** The canvas's red: a control that deletes. */
const RED = "rgb(255, 154, 143)";

/** The page with its editor open; with `reading`, as it opens. */
async function drawn(page: Page, api: Api, reading = false) {
  await page.setViewportSize(AS_DRAWN);
  await open(page, api, { reading });
}

/** The focus ring is not part of a state's picture. */
async function rest(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

const box = async (locator: Locator) => (await locator.first().boundingBox())!;

test("Confirm text as it opens: the Preview alone, and the way to the editor", async ({ page, api }, info) => {
  await drawn(page, api, true);
  await expectCanvasBasics(page);
  // One pane as wide as the page, its text in a column of 860 in the middle.
  const only = pane(page, "Preview");
  const onlyBox = await box(only);
  expect(onlyBox.x).toBe(48);
  expect(onlyBox.width).toBe(1344);
  await expect(only).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(only).toHaveCSS("border", "1px solid rgb(38, 45, 56)");
  await expect(only).toHaveCSS("border-radius", "8px");
  await expect(only.locator("> div:first-child > h2")).toHaveCSS("font-size", "13px");
  await expect(only.locator("> div:first-child > h2 > span")).toHaveCSS("color", "rgb(169, 178, 191)");
  await expect(preview(page)).toHaveCSS("font-size", "16px");
  await expect(preview(page)).toHaveCSS("overflow", "visible");
  const column = await box(preview(page).locator("> *"));
  expect(column.width).toBe(860);
  expect(Math.abs(column.x + column.width / 2 - 720)).toBeLessThanOrEqual(1);
  // "Edit text" at the pane's right, after the download: a bordered button, 44 high.
  const editBox = await box(editText(page));
  expect(editBox.height).toBe(44);
  expect(editBox.y).toBeGreaterThanOrEqual(onlyBox.y);
  expect(editBox.x).toBeGreaterThan((await box(download(page))).x);
  await expect(editText(page)).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
  await expect(editText(page).locator("svg")).toHaveCSS("width", "16px");
  // The bar: no "Save draft" while there is nothing to save.
  await expect(bar(page).locator("button")).toHaveText(["Reject report…", "Confirm text…"]);
  const foot = await box(bar(page));
  expect(foot.y + foot.height).toBe(AS_DRAWN.height);
  await rest(page);
  await baseline(page, info, "review-text", { window: true });
});

test("the editor open: its measures, its type and its colours", async ({ page, api }, info) => {
  await drawn(page, api);
  await expectCanvasBasics(page);
  const main = page.getByRole("main");

  // The page: 1344 wide inside its gutters, 20 under the header, 18 between its parts.
  await expect(main).toHaveCSS("padding", "20px 24px 24px");
  await expect(main).toHaveCSS("row-gap", "18px");
  const mainBox = await box(main);
  expect(mainBox.width).toBe(1392);
  expect(mainBox.x).toBe(24);
  // The header is as wide as the window here: its content starts 24 in.
  expect((await box(page.locator("header a").first())).x).toBe(24);

  expect(await box(back(page))).toMatchObject({ x: 48, y: 68 + 20, height: 44 });
  await expect(back(page)).toHaveCSS("color", "rgb(242, 163, 58)");
  await expect(place(page)).toHaveCSS("font-family", /JetBrains Mono/);
  await expect(place(page)).toHaveCSS("font-size", "12px");
  await expect(place(page)).toHaveCSS("text-transform", "uppercase");
  await expect(place(page)).toHaveCSS("letter-spacing", "0.72px");
  await expect(place(page)).toHaveCSS("color", "rgb(169, 178, 191)");
  const skipBox = await box(skip(page));
  expect(Math.abs(skipBox.x + skipBox.width - 1392)).toBeLessThanOrEqual(1);
  expect(skipBox.height).toBe(44);

  await expect(title(page)).toHaveCSS("font-size", "22px");
  await expect(title(page)).toHaveCSS("font-weight", "600");
  await expect(title(page)).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(chip(page)).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(chip(page)).toHaveCSS("color", "rgb(246, 189, 107)");
  await expect(meta(page)).toHaveCSS("font-size", "13px");
  await expect(meta(page)).toHaveCSS("color", "rgb(169, 178, 191)");

  // The two buttons beside the editor: the one that is on is white over the accent.
  await expect(side(page, "Preview")).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(side(page, "Preview")).toHaveCSS("border-bottom", "2px solid rgb(242, 163, 58)");
  await expect(side(page, "Converter output")).toHaveCSS("color", "rgb(169, 178, 191)");
  expect((await box(side(page, "Converter output"))).height).toBe(44);
  await expect(closeEditor(page)).toHaveCSS("color", "rgb(242, 163, 58)");
  expect((await box(closeEditor(page))).height).toBe(44);
  await rest(page);
  await baseline(page, info, "review-text-editing", { window: true });

  // Two panes of the same width, 16 apart; the converter's box 617 high, the draft's 660.
  await showConverted(page);
  const left = pane(page, "Draft Markdown");
  const right = pane(page, "Converter output");
  const leftBox = await box(left);
  const rightBox = await box(right);
  expect(leftBox.x).toBe(48);
  expect(Math.abs(leftBox.width - 664)).toBeLessThanOrEqual(1);
  expect(Math.abs(rightBox.x - (leftBox.x + leftBox.width + 16))).toBeLessThanOrEqual(1);
  expect(Math.abs(rightBox.width - leftBox.width)).toBeLessThanOrEqual(1);
  expect(leftBox.y).toBe(rightBox.y);
  for (const section of [left, right]) {
    await expect(section).toHaveCSS("background-color", "rgb(22, 27, 34)");
    await expect(section).toHaveCSS("border", "1px solid rgb(38, 45, 56)");
    await expect(section).toHaveCSS("border-radius", "8px");
  }
  await expect(left.locator("h2")).toHaveCSS("font-size", "13px");
  await expect(left.locator("h2")).toHaveCSS("font-weight", "600");
  await expect(left.locator("h2 > span")).toHaveCSS("font-weight", "400");
  await expect(left.locator("h2 > span")).toHaveCSS("color", "rgb(169, 178, 191)");
  expect((await box(converted(page).locator("xpath=.."))).height).toBe(617);
  expect((await box(area(page).locator("xpath=.."))).height).toBe(660);
  // The text area is as high as its 30 lines, as its gutter is.
  expect((await box(area(page))).height).toBe(660);
  expect((await box(gutter(page, "Draft Markdown"))).height).toBe(660);
  for (const text of [converted(page), area(page)]) {
    await expect(text).toHaveCSS("font-family", /JetBrains Mono/);
    await expect(text).toHaveCSS("font-size", "13px");
    await expect(text).toHaveCSS("line-height", "22px");
    await expect(text).toHaveCSS("white-space", "pre");
  }
  await expect(converted(page)).toHaveCSS("color", "rgb(201, 209, 219)");
  await expect(area(page)).toHaveCSS("color", "rgb(230, 233, 238)");
  await expect(area(page)).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(area(page)).toHaveCSS("resize", "none");
  for (const name of ["Converter output", "Draft Markdown"] as const) {
    await expect(gutter(page, name)).toHaveCSS("width", "52px");
    await expect(gutter(page, name)).toHaveCSS("text-align", "right");
    await expect(gutter(page, name)).toHaveCSS("color", "rgb(136, 146, 160)");
  }
  await expect(download(page)).toHaveCSS("color", "rgb(242, 163, 58)");
  await expect(download(page)).toHaveCSS("font-size", "13px");
  expect((await box(download(page))).height).toBe(44);
  for (const control of [find(page), restore(page)]) {
    await expect(control).toHaveCSS("font-size", "13px");
    await expect(control).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    expect((await box(control)).height).toBe(44);
  }

  // The bar: at the foot of the window, as wide as the header, its buttons at its right:
  // the two the artboard draws, and before them "Reject report…", which it does not.
  const foot = await box(bar(page));
  expect(foot.x).toBe(0);
  expect(foot.width).toBe(1440);
  expect(foot.y + foot.height).toBe(AS_DRAWN.height);
  await expect(bar(page)).toHaveCSS("position", "sticky");
  await expect(bar(page)).toHaveCSS("background-color", "rgb(18, 22, 28)");
  await expect(bar(page)).toHaveCSS("border-top", "1px solid rgb(38, 45, 56)");
  expect((await box(barState(page))).x).toBe(24);
  await expect(barState(page)).toHaveCSS("font-size", "13px");
  await expect(barState(page)).toHaveCSS("color", "rgb(169, 178, 191)");
  await expectPrimary(confirmText(page));
  const confirmBox = await box(confirmText(page));
  expect(Math.abs(confirmBox.x + confirmBox.width - 1416)).toBeLessThanOrEqual(1);
  expect(confirmBox.height).toBe(44);
  const saveBox = await box(save(page));
  expect(saveBox.height).toBe(44);
  await expect(save(page)).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
  const rejectBox = await box(reject(page));
  expect(rejectBox.height).toBe(44);
  expect(rejectBox.y).toBe(saveBox.y);
  expect(rejectBox.x + rejectBox.width).toBeLessThan(saveBox.x);
  await expect(reject(page)).toHaveCSS("color", RED);
  await expect(reject(page)).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");

});

test("a save refused by the revision check, and one refused by a text rule", async ({ page, api }, info) => {
  await drawn(page, api);
  api.answer("put", "/reports/{report_id}/draft", () =>
    conflict("The draft has changed since that revision. Fetch it again before saving."),
  );
  // A line taken out of the middle: the text is not what was saved, and the box stays where it was.
  await area(page).fill(DRAFT.replace("\n## Summary\n", "\n## Summary \n"));
  await area(page).locator("xpath=..").evaluate((scroller) => (scroller.scrollTop = 0));
  await save(page).click();
  await expect(alert(page)).toHaveText(
    "Not saved. The draft has changed since that revision. Fetch it again before saving.Load the saved draft",
  );
  // The alert takes the bar's first row; the buttons stand under it, at the left.
  const said = await box(alert(page));
  expect(said.x).toBe(24);
  expect(said.width).toBe(1392);
  await expect(alert(page)).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(alert(page)).toHaveCSS("border", "1px solid rgb(90, 69, 32)");
  await expect(alert(page)).toHaveCSS("border-radius", "8px");
  await expect(alert(page).locator("span")).toHaveCSS("color", "rgb(246, 189, 107)");
  await expect(alert(page).locator("strong")).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(loadSaved(page)).toHaveCSS("border", "1px solid rgb(246, 189, 107)");
  await expect(loadSaved(page)).toHaveCSS("color", "rgb(246, 189, 107)");
  expect((await box(loadSaved(page))).height).toBe(44);
  // The buttons under it, from the left: "Reject report…" first.
  expect((await box(reject(page))).x).toBe(24);
  expect((await box(save(page))).x).toBeGreaterThan(24);
  expect((await box(save(page))).y).toBeGreaterThan(said.y + said.height);
  await rest(page);
  await baseline(page, info, "review-text-changed-elsewhere", { window: true });

  api.answer("put", "/reports/{report_id}/draft", () =>
    invalid("A line contains a control character or line separator that is not allowed. (line 212)"),
  );
  await save(page).click();
  await expect(loadSaved(page)).toHaveCount(0);
  await expect(alert(page)).toHaveText(
    "Not saved. A line contains a control character or line separator that is not allowed. (line 212)",
  );
  await rest(page);
  await baseline(page, info, "review-text-refused", { window: true });
});

test("the dialog that asks before the text is frozen", async ({ page, api }, info) => {
  await drawn(page, api);
  await confirmText(page).click();
  const dialog = freeze(page);
  await expect(dialog).toBeVisible();
  const frame = await box(dialog);
  expect(frame.width).toBe(520);
  expect(Math.abs(frame.x + frame.width / 2 - 720)).toBeLessThanOrEqual(1);
  expect(Math.abs(frame.y + frame.height / 2 - 580)).toBeLessThanOrEqual(1);
  await expect(dialog).toHaveCSS("border-radius", "12px");
  await expect(dialog).toHaveCSS("padding", "24px");
  await expect(dialog).toHaveCSS("row-gap", "14px");
  await expect(dialog).toHaveCSS("box-shadow", "rgba(0, 0, 0, 0.5) 0px 24px 64px 0px");
  await expect(dialog.locator("h2")).toHaveCSS("font-size", "18px");
  await expect(dialog.locator("p")).toHaveCSS("color", "rgb(201, 209, 219)");
  await expect(dialog.locator("ul")).toHaveCSS("padding-left", "18px");
  await expectPrimary(button(dialog, "Confirm and freeze"));
  await rest(page);
  await baseline(page, info, "review-text-asking", { window: true });
});

test("the dialog that asks before the report is rejected", async ({ page, api }, info) => {
  await drawn(page, api);
  await reject(page).click();
  const dialog = rejecting(page);
  await expect(dialog).toBeVisible();
  const frame = await box(dialog);
  expect(frame.width).toBe(560);
  expect(Math.abs(frame.x + frame.width / 2 - 720)).toBeLessThanOrEqual(1);
  await expect(dialog.locator("p")).toHaveCSS("color", "rgb(201, 209, 219)");
  await expect(button(dialog, "Delete report")).toHaveCSS("color", RED);
  expect((await box(button(dialog, "Delete report"))).height).toBe(44);
  await rest(page);
  await baseline(page, info, "review-text-rejecting", { window: true });
});

test("the text confirmed", async ({ page, api }, info) => {
  await drawn(page, api);
  api.answer("post", "/reports/{report_id}/confirm", () => reply(confirmedAs(30), 202));
  await confirmText(page).click();
  api.answer("get", "/reports/{report_id}", afterConfirmation(30));
  await button(freeze(page), "Confirm and freeze").click();
  const done = bar(page);
  await expect(done).toHaveText(
    "Text confirmed. 30 lines are frozen and figure capture has started.Back to queueNext draft · 2 of 4",
  );
  await expect(done).toHaveCSS("background-color", "rgb(18, 48, 31)");
  await expect(done).toHaveCSS("border-top", "1px solid rgb(31, 90, 56)");
  await expect(done.locator("span")).toHaveCSS("color", "rgb(214, 245, 227)");
  const toQueue = done.locator("a").first();
  const next = done.locator("a").last();
  await expect(toQueue).toHaveCSS("border", "1px solid rgb(127, 214, 168)");
  expect((await box(toQueue)).height).toBe(46);
  await expect(next).toHaveCSS("background-color", "rgb(127, 214, 168)");
  await expect(next).toHaveCSS("color", "rgb(11, 31, 20)");
  await expect(next).toHaveCSS("font-weight", "600");
  expect((await box(next)).height).toBe(44);
  await expect(chip(page)).toHaveText("capturing figures");
  await expect(chip(page)).toHaveCSS("background-color", "rgb(22, 38, 63)");
  await expect(chip(page)).toHaveCSS("color", "rgb(143, 192, 255)");
  await rest(page);
  await baseline(page, info, "review-text-confirmed", { window: true });
});

test("Find open on a match, and the preview beside the draft", async ({ page, api }, info) => {
  // A window that holds the whole page: the bar is at its foot.
  await page.setViewportSize({ width: 1440, height: 1720 });
  await open(page, api);
  await find(page).click();
  await findField(page).fill("installer");
  await findField(page).press("Enter");
  await expect(gutter(page, "Draft Markdown").locator("span")).toHaveText("8");
  await expect(gutter(page, "Draft Markdown").locator("span")).toHaveCSS("color", "rgb(242, 163, 58)");
  // The row of Find: under the heading, its field and its three buttons 44 high.
  const row = findField(page).locator("xpath=..");
  await expect(row).toHaveCSS("border-bottom", "1px solid rgb(38, 45, 56)");
  expect((await box(findField(page))).height).toBe(44);
  await expect(findField(page)).toHaveCSS("background-color", "rgb(14, 17, 22)");
  await expect(findField(page)).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
  const shown = pane(page, "Preview");
  const draft = pane(page, "Draft Markdown");
  const beside = await box(shown);
  const first = await box(draft);
  expect(first.x).toBe(48);
  expect(Math.abs(beside.x - (first.x + first.width + 16))).toBeLessThanOrEqual(1);
  expect(Math.abs(beside.width - first.width)).toBeLessThanOrEqual(1);
  expect(beside.y).toBe(first.y);
  await expect(shown).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(shown).toHaveCSS("border", "1px solid rgb(38, 45, 56)");
  await rest(page);
  await baseline(page, info, "review-text-find", { window: true });
});

test("the question before unsaved text is replaced", async ({ page, api }, info) => {
  await drawn(page, api);
  await area(page).fill(DRAFT.replace("\n## Summary\n", "\n## Summary \n"));
  await area(page).locator("xpath=..").evaluate((scroller) => (scroller.scrollTop = 0));
  await restore(page).click();
  const dialog = page.getByRole("dialog", { name: "Replace your text?" });
  await expect(dialog).toBeVisible();
  expect((await box(dialog)).width).toBe(520);
  await expect(button(dialog, "Replace the text")).toHaveCSS("color", "rgb(255, 154, 143)");
  await rest(page);
  await baseline(page, info, "review-text-replace", { window: true });
});

test("a text that can no longer be sent, under the notice of a failing read; and a lesser key", async ({
  page,
  api,
}, info) => {
  await page.setViewportSize(AS_DRAWN);
  await open(page, api, { timed: true });
  await area(page).fill(DRAFT.replace("\n## Summary\n", "\n## Summary \n"));
  await area(page).locator("xpath=..").evaluate((scroller) => (scroller.scrollTop = 0));
  api.answer("put", "/reports/{report_id}/draft", () => conflict("The report is not awaiting review."));
  api.answer("get", "/reports/{report_id}", afterConfirmation(30));
  await save(page).click();
  await expect(cannot(page)).toBeVisible();
  await expect(cannot(page)).toHaveCSS("color", "rgb(246, 189, 107)");
  await expect(alert(page)).toHaveText("Not saved. The report is not awaiting review.");
  api.answer("get", "/reports", down);
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notices(page)).toHaveCount(1);
  await expect(notices(page)).toContainText("The page tries again in 5 seconds.");
  await rest(page);
  await baseline(page, info, "review-text-withdrawn", { window: true });
});

test("a report whose text is not waiting, in place of the editor", async ({ page, api }, info) => {
  await page.clock.setFixedTime(NOW);
  await signIn(page, api);
  answerReviewText(api, {
    report: reviewed({ state: "awaiting_figure_selection", confirmed_at: "2026-11-12T09:00:00Z" }),
  });
  await page.goto("/app/review/216/text");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(
    "This report's text is not waiting to be confirmed",
  );
  await expectPrimary(main.getByRole("link", { name: "Back to queue" }));
  await baseline(page, info, "review-text-not-waiting");
});
