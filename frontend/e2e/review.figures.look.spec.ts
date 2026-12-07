// The look of Select figures against the canvas's ReviewFigures artboard:
// a baseline for each state, and the computed values
// and measures that must hold. The states the artboard draws are
// pictured as its reference pictures are, in a window of 1440 by 1160,
// so that the two can be laid over each other; in those the pictures are
// held back, so that each box shows its label as the artboard's does.
import type { Locator, Page } from "@playwright/test";
import {
  afterConfirmation,
  allDecided,
  answerReviewFigures,
  Board,
  confirmedAs,
  decided,
  figures,
  ID,
  NOW,
  selecting,
} from "./data/reviewFigures";
import { expect, held, raw, refuse, reply, signIn, test } from "./fixtures";
import { PNG } from "./data/png";
import type { Api } from "./support/api";
import { baseline, expectCanvasBasics, expectPrimary } from "./support/look";
import {
  address,
  alert,
  back,
  bar,
  blocked,
  box as view,
  cannot,
  card,
  cards,
  chip,
  confirm,
  conflict,
  counts,
  decision,
  down,
  drop,
  invalid,
  keep,
  meta,
  note,
  notices,
  open,
  pictures,
  place,
  refusedOn,
  settled,
  skip,
  title,
  viewer,
  viewerButton,
  viewerDecision,
  words,
  type Given,
} from "./support/reviewFiguresPage";

const AS_DRAWN = { width: 1440, height: 1160 };

// The pictures held back by a test, let go when it ends.
const heldBack: (() => void)[] = [];
test.afterEach(() => {
  for (const release of heldBack.splice(0)) release();
});

/** Opens the page in the artboard's window. With `labels` no picture is
    answered while the test runs, so that every box shows its label, as
    the artboard's do. */
async function drawn(page: Page, api: Api, given: Given = {}, labels = true) {
  await page.setViewportSize(AS_DRAWN);
  await page.clock.setFixedTime(NOW);
  await signIn(page, api);
  answerReviewFigures(api, given);
  if (labels) {
    const gate = held();
    heldBack.push(gate.release);
    api.answer("get", "/reports/{report_id}/figures/{ordinal}/image", async () => {
      await gate.promise;
      return raw(PNG, "image/png");
    });
  }
  await page.goto(address(given.id));
  await expect(bar(page)).toBeVisible();
  const count = await cards(page).count();
  if (labels) await expect(pictures(page, "loading")).toHaveCount(count);
  else await expect(pictures(page, "shown")).toHaveCount(count);
}

/** The focus ring is not part of a state's picture. */
async function rest(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

const box = async (locator: Locator) => (await locator.first().boundingBox())!;
const near = (actual: number, expected: number) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1);

test("Select figures as drawn: its measures, its type and its colours", async ({ page, api }, info) => {
  await drawn(page, api);
  await expectCanvasBasics(page);
  const main = page.getByRole("main");

  // The page: 1280 wide with its gutters inside, 20 under the header, 18 between its parts.
  await expect(main).toHaveCSS("padding", "20px 24px 32px");
  await expect(main).toHaveCSS("row-gap", "18px");
  const mainBox = await box(main);
  near(mainBox.width, 1280);
  near(mainBox.x, 80);
  // The header's content is 1280 wide, so it starts 24 further out than the page's.
  near((await box(page.locator("header a").first())).x, 80);

  const backBox = await box(back(page));
  near(backBox.x, 104);
  near(backBox.y, 68 + 20);
  near(backBox.height, 44);
  await expect(back(page)).toHaveCSS("color", "rgb(242, 163, 58)");
  await expect(place(page)).toHaveCSS("font-family", /JetBrains Mono/);
  await expect(place(page)).toHaveCSS("font-size", "12px");
  await expect(place(page)).toHaveCSS("text-transform", "uppercase");
  await expect(place(page)).toHaveCSS("letter-spacing", "0.72px");
  await expect(place(page)).toHaveCSS("color", "rgb(169, 178, 191)");
  const skipBox = await box(skip(page));
  near(skipBox.x + skipBox.width, 1336);
  near(skipBox.height, 44);
  await expect(skip(page)).toHaveCSS("padding", "0px 12px");

  await expect(title(page)).toHaveCSS("font-size", "22px");
  await expect(title(page)).toHaveCSS("font-weight", "600");
  await expect(title(page)).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(chip(page)).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(chip(page)).toHaveCSS("color", "rgb(246, 189, 107)");
  await expect(chip(page)).toHaveCSS("font-family", /JetBrains Mono/);
  await expect(meta(page)).toHaveCSS("font-size", "13px");
  await expect(meta(page)).toHaveCSS("color", "rgb(169, 178, 191)");

  // The grid: four cards of 296 to a row, 16 apart.
  const grid = page.locator("main article").first().locator("xpath=..");
  await expect(grid).toHaveCSS("display", "grid");
  await expect(grid).toHaveCSS("column-gap", "16px");
  await expect(grid).toHaveCSS("row-gap", "16px");
  const first = await box(card(page, 1));
  const second = await box(card(page, 2));
  const fifth = await box(card(page, 5));
  near(first.x, 104);
  near(first.width, 296);
  near(second.x - first.x, 312);
  near(fifth.x, 104);
  near(fifth.y - (first.y + first.height), 16);
  near((await box(card(page, 4))).x + 296, 1336);

  // A card: the panel's ground, 12 inside, edged by what was decided.
  await expect(card(page, 1)).toHaveCSS("padding", "12px");
  await expect(card(page, 1)).toHaveCSS("row-gap", "10px");
  await expect(card(page, 1)).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(card(page, 1)).toHaveCSS("border-radius", "8px");
  await expect(card(page, 1)).toHaveCSS("border-color", "rgb(138, 106, 47)");
  await expect(card(page, 5)).toHaveCSS("border-color", "rgb(38, 45, 56)");
  // Its box: 168 high, dashed and hatched, with the figure's number on the panel's ground.
  const viewBox = await box(view(page, 1));
  near(viewBox.height, 168);
  near(viewBox.width, 270);
  await expect(view(page, 1)).toHaveCSS("border", "1px dashed rgb(58, 67, 82)");
  await expect(view(page, 1)).toHaveCSS("border-radius", "4px");
  await expect(view(page, 1)).toHaveCSS("padding", "12px");
  await expect(view(page, 1)).toHaveCSS("cursor", "zoom-in");
  // The hatching, as each browser writes it: the two stripes at 135 degrees, 28px to a pair.
  await expect(view(page, 1)).toHaveCSS(
    "background-image",
    /^repeating-linear-gradient\(135deg, rgb\(26, 32, 41\) 0(px)?.* 14px, rgb\(23, 28, 36\) 14px.* 28px\)$/,
  );
  const shot = view(page, 1).locator("span span");
  await expect(shot).toHaveText("F1");
  await expect(shot).toHaveCSS("font-family", /JetBrains Mono/);
  await expect(shot).toHaveCSS("font-size", "12px");
  await expect(shot).toHaveCSS("color", "rgb(201, 209, 219)");
  await expect(shot).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(shot).toHaveCSS("padding", "6px 10px");
  await expect(shot).toHaveCSS("border-radius", "4px");
  // Its three lines.
  await expect(words(page, 1).nth(0)).toHaveCSS("font-weight", "500");
  await expect(words(page, 1).nth(0)).toHaveCSS("color", "rgb(242, 244, 247)");
  await expect(words(page, 1).nth(1)).toHaveCSS("font-family", /JetBrains Mono/);
  await expect(words(page, 1).nth(1)).toHaveCSS("font-size", "12px");
  await expect(words(page, 1).nth(1)).toHaveCSS("color", "rgb(169, 178, 191)");
  await expect(note(page, 1)).toHaveCSS("font-size", "13px");
  await expect(note(page, 1)).toHaveCSS("color", "rgb(246, 189, 107)");
  await expect(note(page, 5)).toHaveCSS("color", "rgb(201, 209, 219)");
  // Its decision: two buttons side by side, 8 apart, 44 high.
  await expect(decision(page, 1)).toHaveCSS("display", "grid");
  await expect(decision(page, 1)).toHaveCSS("column-gap", "8px");
  const keepBox = await box(keep(decision(page, 1)));
  const dropBox = await box(drop(decision(page, 1)));
  near(keepBox.height, 44);
  near(keepBox.width, 131);
  near(dropBox.x - (keepBox.x + keepBox.width), 8);
  for (const button of [keep(decision(page, 1)), drop(decision(page, 1)), keep(decision(page, 5))]) {
    await expect(button).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(button).toHaveCSS("color", "rgb(230, 233, 238)");
    await expect(button).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
    await expect(button).toHaveCSS("border-radius", "8px");
    await expect(button).toHaveCSS("font-weight", "600");
  }
  // "Drop" pressed, as the capture job's suggestion has it.
  await expect(drop(decision(page, 5))).toHaveCSS("background-color", "rgb(43, 50, 61)");
  await expect(drop(decision(page, 5))).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(drop(decision(page, 5))).toHaveCSS("border-color", "rgb(86, 97, 122)");

  // The bar: at the foot of the window, as wide as the header's content.
  await expect(bar(page)).toHaveCSS("position", "sticky");
  await expect(bar(page)).toHaveCSS("background-color", "rgb(18, 22, 28)");
  await expect(bar(page)).toHaveCSS("border-top", "1px solid rgb(38, 45, 56)");
  const barBox = await box(bar(page));
  near(barBox.y + barBox.height, 1160);
  near(barBox.height, 65);
  near((await box(counts(page))).x, 80);
  await expect(counts(page)).toHaveCSS("font-family", /JetBrains Mono/);
  await expect(counts(page)).toHaveCSS("font-size", "13px");
  await expect(counts(page)).toHaveCSS("color", "rgb(201, 209, 219)");
  await expect(counts(page).locator("span")).toHaveCSS("color", "rgb(246, 189, 107)");
  await expect(blocked(page)).toHaveCSS("color", "rgb(246, 189, 107)");
  const blockedBox = await box(blocked(page));
  near(blockedBox.height, 44);
  near(blockedBox.x + blockedBox.width, 1360);

  await rest(page);
  await baseline(page, info, "review-figures", { window: true });
});

test("the figures with their pictures, and after decisions: kept, dropped, kept against the suggestion", async ({
  page,
  api,
}, info) => {
  await drawn(page, api, {}, false);
  // The picture is fitted whole into its box, inside the box's 12px.
  const picture = card(page, 1).locator("img");
  const pictureBox = await box(picture);
  const viewBox = await box(view(page, 1));
  near(pictureBox.x - viewBox.x, 13);
  near(pictureBox.height, 142);
  await expect(picture).toHaveCSS("object-fit", "contain");
  await rest(page);
  await baseline(page, info, "review-figures-pictures", { window: true });

  new Board().answer(api);
  await keep(decision(page, 1)).click();
  await drop(decision(page, 2)).click();
  await keep(decision(page, 5)).click();
  await expect(note(page, 5)).toHaveText("Your decision · suggestion was drop");
  // Kept: the accent on its button, and the card's edge the control's grey.
  await expect(keep(decision(page, 1))).toHaveCSS("background-color", "rgb(242, 163, 58)");
  await expect(keep(decision(page, 1))).toHaveCSS("color", "rgb(20, 16, 10)");
  await expect(keep(decision(page, 1))).toHaveCSS("border-color", "rgb(242, 163, 58)");
  await expect(card(page, 1)).toHaveCSS("border-color", "rgb(58, 67, 82)");
  await expect(note(page, 1)).toHaveCSS("color", "rgb(201, 209, 219)");
  // Dropped: the grey button, and the card's edge the panel's.
  await expect(drop(decision(page, 2))).toHaveCSS("background-color", "rgb(43, 50, 61)");
  await expect(card(page, 2)).toHaveCSS("border-color", "rgb(38, 45, 56)");
  await expect(counts(page)).toHaveText("2 kept · 1 dropped · 4 undecided");
  await rest(page);
  await baseline(page, info, "review-figures-decided", { window: true });
});

test("the viewer as drawn, before and after its figure is kept", async ({ page, api }, info) => {
  await drawn(page, api);
  new Board().answer(api);
  await view(page, 3).click();
  const dialog = viewer(page);
  await expect(dialog).toBeVisible();
  // 980 wide in the middle of the window, on the header's ground.
  const dialogBox = await box(dialog);
  near(dialogBox.width, 980);
  near(dialogBox.x, 230);
  near(dialogBox.y + dialogBox.height / 2, 580);
  await expect(dialog).toHaveCSS("background-color", "rgb(18, 22, 28)");
  await expect(dialog).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
  await expect(dialog).toHaveCSS("border-radius", "12px");
  await expect(dialog).toHaveCSS("box-shadow", "rgba(0, 0, 0, 0.6) 0px 24px 64px 0px");
  const head = dialog.locator("> div").first();
  await expect(head).toHaveCSS("padding", "10px 12px 10px 24px");
  await expect(head).toHaveCSS("border-bottom", "1px solid rgb(38, 45, 56)");
  await expect(head.locator("span").first()).toHaveText("Figure 3 of 7");
  await expect(head.locator("span").first()).toHaveCSS("text-transform", "uppercase");
  await expect(head.locator("span").first()).toHaveCSS("font-size", "12px");
  await expect(head.locator("span").first()).toHaveCSS("font-family", /JetBrains Mono/);
  const stepBox = await box(viewerButton(page, "Next figure"));
  near(stepBox.width, 44);
  near(stepBox.height, 44);
  await expect(viewerButton(page, "Next figure")).toHaveCSS("font-size", "16px");
  await expect(viewerButton(page, "Close")).toHaveCSS("padding", "0px 12px");
  near((await box(viewerButton(page, "Close"))).height, 44);
  // The body: 24 inside, the box 460 high inside its border, the three lines under it.
  const body = dialog.locator("> div").nth(1);
  await expect(body).toHaveCSS("padding", "24px");
  await expect(body).toHaveCSS("row-gap", "16px");
  const pictureBox = await box(body.locator("[data-picture]"));
  near(pictureBox.height, 462);
  near(pictureBox.width, 930);
  await expect(body.locator("[data-picture]")).toHaveCSS("border", "1px dashed rgb(58, 67, 82)");
  const shot = body.locator("[data-picture] span").first();
  await expect(shot).toHaveText("F3 · 1100×420");
  await expect(shot).toHaveCSS("font-size", "13px");
  await expect(shot).toHaveCSS("padding", "8px 12px");
  await expect(shot).toHaveCSS("background-color", "rgb(22, 27, 34)");
  // The foot: the decision at the right, its buttons at least 120 wide.
  const foot = dialog.locator("> div").nth(2);
  await expect(foot).toHaveCSS("padding", "12px 24px");
  await expect(foot).toHaveCSS("border-top", "1px solid rgb(38, 45, 56)");
  const keepBox = await box(keep(viewerDecision(page)));
  const dropBox = await box(drop(viewerDecision(page)));
  near(keepBox.width, 120);
  near(keepBox.height, 44);
  near(dropBox.x - (keepBox.x + keepBox.width), 8);
  near(dropBox.x + dropBox.width, 230 + 980 - 1 - 24);
  await expect(page.locator('[class*="backdrop"]')).toHaveCSS("background-color", "rgba(5, 7, 10, 0.72)");
  await rest(page);
  await baseline(page, info, "review-figures-viewer", { window: true });

  // Kept: the viewer goes on to the next figure. Back on the one that was kept, as it is drawn.
  await keep(viewerDecision(page)).click();
  await expect(dialog).toHaveAccessibleName("Figure 4 of 7");
  await viewerButton(page, "Previous figure").click();
  await expect(dialog).toHaveAccessibleName("Figure 3 of 7");
  await keep(viewerDecision(page)).hover();
  await keep(viewerDecision(page)).focus();
  await expect(keep(viewerDecision(page))).toHaveCSS("background-color", "rgb(242, 163, 58)");
  await expect(keep(viewerDecision(page))).toHaveCSS("color", "rgb(20, 16, 10)");
  await expect(dialog).toContainText("Your decision · there was no suggestion");
  await rest(page);
  await baseline(page, info, "review-figures-viewer-kept", { window: true });
});

test("every figure decided: the confirmation is offered; confirmed: the green bar", async ({ page, api }, info) => {
  // Decided on the page, as the artboard's are: each note says whose decision it is.
  await drawn(page, api);
  const board = new Board().answer(api);
  for (const n of [1, 2, 3, 4, 6, 7]) {
    await keep(decision(page, n)).click();
    await expect(keep(decision(page, n))).toHaveAttribute("aria-pressed", "true");
  }
  expect(board.figures).toEqual(allDecided());
  await expect(confirm(page)).toHaveText("Confirm selection · describe 6 figures");
  await expectPrimary(confirm(page));
  await expect(confirm(page)).toHaveCSS("padding", "0px 20px");
  await expect(confirm(page)).toHaveCSS("color", "rgb(20, 16, 10)");
  await expect(confirm(page)).toHaveCSS("font-weight", "600");
  await expect(confirm(page)).toHaveCSS("border-radius", "8px");
  const confirmBox = await box(confirm(page));
  near(confirmBox.height, 44);
  near(confirmBox.x + confirmBox.width, 1360);
  await expect(counts(page).locator("span")).toHaveCSS("color", "rgb(201, 209, 219)");
  await rest(page);
  await baseline(page, info, "review-figures-confirmable", { window: true });

  api.answer("post", "/reports/{report_id}/figures/confirm", () => reply(confirmedAs(), 202));
  api.answer("get", "/reports/{report_id}", afterConfirmation());
  await confirm(page).click();
  await expect(bar(page)).toContainText("Selection confirmed.");
  await expect(bar(page)).toHaveCSS("background-color", "rgb(18, 48, 31)");
  await expect(bar(page)).toHaveCSS("border-top", "1px solid rgb(31, 90, 56)");
  await expect(bar(page).locator("span").first()).toHaveCSS("color", "rgb(214, 245, 227)");
  await expect(bar(page).locator("strong")).toHaveCSS("color", "rgb(255, 255, 255)");
  const toQueue = bar(page).getByRole("link", { name: "Back to queue" });
  await expect(toQueue).toHaveCSS("border", "1px solid rgb(127, 214, 168)");
  await expect(toQueue).toHaveCSS("color", "rgb(214, 245, 227)");
  await expect(toQueue).toHaveCSS("padding", "0px 16px");
  const next = bar(page).getByRole("link", { name: "Next report · 2 of 2" });
  await expect(next).toHaveCSS("background-color", "rgb(127, 214, 168)");
  await expect(next).toHaveCSS("color", "rgb(11, 31, 20)");
  await expect(next).toHaveCSS("font-weight", "600");
  await expect(next).toHaveCSS("padding", "0px 20px");
  near((await box(next)).x + (await box(next)).width, 1360);
  await expect(chip(page)).toHaveText("enriching");
  await expect(chip(page)).toHaveCSS("background-color", "rgb(22, 38, 63)");
  await expect(chip(page)).toHaveCSS("color", "rgb(143, 192, 255)");
  // What stands for the buttons: as high as they were, so that the cards keep their measure.
  near((await box(settled(page, 1))).height, 44);
  await rest(page);
  await baseline(page, info, "review-figures-confirmed", { window: true });
});

test("a decision refused under its buttons, one failing in the notice at the top, and a decision under way", async ({
  page,
  api,
}, info) => {
  await drawn(page, api);
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", (call) =>
    call.params["ordinal"] === "1" ? invalid("The figure cannot be marked.") : down(),
  );
  await keep(decision(page, 1)).click();
  await expect(refusedOn(page, 1)).toHaveText("The figure cannot be marked.");
  await expect(refusedOn(page, 1)).toHaveCSS("color", "rgb(255, 154, 143)");
  await drop(decision(page, 2)).click();
  await expect(notices(page)).toHaveCount(1);
  const gate = held();
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", async () => {
    await gate.promise;
    return down();
  });
  await keep(decision(page, 3)).click();
  await expect(keep(decision(page, 3))).toHaveAttribute("aria-disabled", "true");
  await expect(keep(decision(page, 3))).toHaveCSS("opacity", "0.6");
  await rest(page);
  await baseline(page, info, "review-figures-refused", { window: true });
  gate.release();
});

test("the controls withdrawn: a state conflict in the bar, and a lesser reading of the report", async ({
  page,
  api,
}, info) => {
  await drawn(page, api, { figures: decided(figures(), { 1: "relevant", 2: "irrelevant" }) });
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", () =>
    conflict("The report is not awaiting figure selection."),
  );
  api.answer("get", "/reports/{report_id}", afterConfirmation());
  await keep(decision(page, 3)).click();
  await expect(cannot(page)).toContainText("This report is no longer awaiting figure selection");
  await expect(alert(page)).toHaveText("Not stored. The report is not awaiting figure selection.");
  await expect(alert(page)).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(alert(page)).toHaveCSS("border", "1px solid rgb(90, 69, 32)");
  await expect(alert(page)).toHaveCSS("color", "rgb(246, 189, 107)");
  await expect(settled(page, 1)).toHaveText("Kept");
  await expect(settled(page, 1)).toHaveCSS("border", "1px solid rgb(38, 45, 56)");
  await expect(settled(page, 1)).toHaveCSS("color", "rgb(201, 209, 219)");
  await rest(page);
  await baseline(page, info, "review-figures-withdrawn", { window: true });
});

test("a report with no figure, and a report whose figures are not waiting", async ({ page, api }, info) => {
  await page.setViewportSize(AS_DRAWN);
  await open(page, api, { figures: [], capture: { references: 2, captured: 0, duplicates: 0, skipped: { unreachable: 2 } } });
  await expect(confirm(page)).toHaveText("Confirm selection · describe no figures");
  const none = page.locator("main > div").last();
  await expect(none).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(none).toHaveCSS("border", "1px solid rgb(38, 45, 56)");
  await rest(page);
  await baseline(page, info, "review-figures-none", { window: true });

  await page.clock.setFixedTime(NOW);
  answerReviewFigures(api, { report: selecting({ state: "ready" }) });
  await page.goto(address());
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText(
    "This report's figures are not waiting to be selected",
  );
  await baseline(page, info, "review-figures-not-waiting", { window: true });
});

test("a picture that cannot be loaded says so in its box and in the viewer", async ({ page, api }, info) => {
  await page.setViewportSize(AS_DRAWN);
  await page.clock.setFixedTime(NOW);
  await signIn(page, api);
  answerReviewFigures(api);
  api.answer("get", "/reports/{report_id}/figures/{ordinal}/image", () => refuse(404, "not_found", "Figure not found."));
  await page.goto(address());
  await expect(pictures(page, "failed")).toHaveCount(7);
  await expect(card(page, 1)).toContainText("Figure not found.");
  await view(page, 2).click();
  await expect(viewer(page)).toContainText("Figure not found.");
  await expect(viewer(page).getByRole("button", { name: "Try again now" })).toBeVisible();
  await rest(page);
  await baseline(page, info, "review-figures-picture-failed", { window: true });
  expect(ID).toBe(219);
});
