// The look of a report's Full text and Figures tabs against the canvas's
// ReportText and ReportFigures artboards: a baseline
// for each state, and the computed values and measures that must hold.
import type { Page } from "@playwright/test";
import { OPERATOR, READER, type CurrentKey } from "./data/keys";
import { answerReport, ID, LINKS, report, unready, type Given } from "./data/report";
import { PNG } from "./data/png";
import { expect, raw, refuse, signIn, test } from "./fixtures";
import type { Api } from "./support/api";
import { baseline, expectCanvasBasics, expectPrimary } from "./support/look";

const TEXT = `/app/reports/${ID}/text`;
const FIGURES = `/app/reports/${ID}/figures`;
const START = new Date("2026-11-13T10:00:00Z");

async function open(
  page: Page,
  api: Api,
  address: string,
  given: Given & { who?: CurrentKey } = {},
) {
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await signIn(page, api, given.who ?? OPERATOR);
  answerReport(api, given);
  await page.goto(address);
  await expect(page.locator("main h1")).toBeVisible();
}

/** Lets what opened finish opening, and takes the focus ring out of the picture. */
async function rest(page: Page) {
  await page.clock.runFor(1000);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

const MONO = /^"?JetBrains Mono"?,/;
const MUTED = "rgb(169, 178, 191)";
const ACCENT = "rgb(242, 163, 58)";
const LINE = "rgb(38, 45, 56)";
const CONTROL = "rgb(58, 67, 82)";
const AMBER = "rgb(246, 189, 107)";
const text = (page: Page) => page.getByRole("region", { name: "Confirmed text" });
const card = (page: Page) => page.getByRole("complementary", { name: "Behavior citing these lines" });
const viewer = (page: Page) => page.getByRole("dialog", { name: /^Figure F\d+ · / });
const shown = (page: Page) => page.locator("[data-picture=shown]");

test("the full text as drawn, with a citation's card: its measures, its type and its colours", async ({
  page,
  api,
}, info) => {
  await open(page, api, `${TEXT}?lines=52-60`);
  await expect(card(page)).toBeVisible();
  await expectCanvasBasics(page);
  const main = page.getByRole("main");
  // 1080 wide between its gutters, with room under the text for the card.
  await expect(main).toHaveCSS("padding", "16px 24px 96px");
  expect((await main.boundingBox())!.width).toBe(1128);

  // The toolbar.
  const toggle = main.getByRole("button", { name: "Citations shown" });
  await expect(toggle).toHaveCSS("border", `1px solid ${ACCENT}`);
  await expect(toggle).toHaveCSS("color", ACCENT);
  await expect(toggle).toHaveCSS("border-radius", "22px");
  await expect(toggle).toHaveCSS("font-size", "13px");
  expect((await toggle.boundingBox())!.height).toBe(44);
  const meta = main.getByText("confirmed text · 412 lines · frozen 2026-10-23", { exact: true });
  await expect(meta).toHaveCSS("font-family", MONO);
  await expect(meta).toHaveCSS("font-size", "12.5px");
  await expect(meta).toHaveCSS("color", MUTED);

  // The outline: its heading, and an entry 44 high over a rule.
  const outline = main.getByRole("navigation", { name: "Outline" });
  const head = outline.getByRole("heading", { level: 2, name: "Outline" });
  await expect(head).toHaveCSS("font-family", MONO);
  await expect(head).toHaveCSS("font-size", "12px");
  await expect(head).toHaveCSS("text-transform", "uppercase");
  await expect(head).toHaveCSS("letter-spacing", "0.72px");
  const entry = outline.getByRole("link", { name: "Summary L5" });
  expect((await entry.boundingBox())!.height).toBe(44);
  await expect(entry).toHaveCSS("border-bottom", "1px solid rgb(30, 37, 48)");
  await expect(entry).toHaveCSS("color", "rgb(230, 233, 238)");
  await expect(outline.getByRole("link", { name: "Initial access L51" })).toHaveCSS("padding-left", "14px");
  await expect(outline.getByRole("link", { name: "Intrusion L44" })).toHaveCSS("padding-left", "0px");
  // The outline is the narrow column at the left, the text the wide one.
  const outlineBox = (await outline.boundingBox())!;
  const textBox = (await text(page).boundingBox())!;
  expect(outlineBox.x).toBe(180);
  expect(textBox.x - (outlineBox.x + outlineBox.width)).toBe(32);
  expect(textBox.x + textBox.width).toBe(1260);

  // The text: monospace, 22 to a line, numbers in a gutter of 44.
  const panel = text(page).locator("> div").first();
  await expect(panel).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(panel).toHaveCSS("border", `1px solid ${LINE}`);
  await expect(panel).toHaveCSS("border-radius", "8px");
  const lines = panel.locator("> div");
  await expect(lines).toHaveCSS("font-family", MONO);
  await expect(lines).toHaveCSS("font-size", "12.5px");
  await expect(lines).toHaveCSS("line-height", "22px");
  await expect(lines).toHaveCSS("padding", "12px 0px");
  const plain = page.locator("#L6");
  expect((await plain.boundingBox())!.height).toBe(22);
  await expect(plain).toHaveCSS("border-left", "3px solid rgba(0, 0, 0, 0)");
  await expect(plain.locator("span").first()).toHaveCSS("color", "rgb(139, 149, 163)");
  await expect(plain.locator("span").first()).toHaveCSS("text-align", "right");
  expect((await plain.locator("span").first().boundingBox())!.width).toBe(44);
  await expect(plain.locator("span").nth(1)).toHaveCSS("color", "rgb(201, 209, 219)");
  await expect(plain.locator("span").nth(1)).toHaveCSS("white-space", "pre-wrap");
  // A heading: white and bold.
  const heading = page.locator("#L5 span").nth(1);
  await expect(heading).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(heading).toHaveCSS("font-weight", "700");
  // A cited line that is not chosen, and the chosen ones.
  const cited = page.locator("#L71");
  await expect(cited).toHaveCSS("border-left", "3px solid rgb(107, 82, 32)");
  await expect(cited).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(cited.locator("span").nth(2)).toHaveText("B16");
  await expect(cited.locator("span").nth(2)).toHaveCSS("color", AMBER);
  const chosen = page.locator("#L52");
  await expect(chosen).toHaveCSS("border-left", `3px solid ${ACCENT}`);
  await expect(chosen).toHaveCSS("background-color", "rgb(34, 28, 16)");
  await expect(chosen.locator("span").nth(1)).toHaveCSS("color", "rgb(242, 244, 247)");
  expect((await chosen.boundingBox())!.height).toBe(22);

  // A figure in the text: its box of 110 by 72 inside its border, with the picture in it. (The
  // first figure is far above the window, and is not fetched.)
  const figure = page.locator("#L42 + div");
  await expect(figure).toHaveCSS("margin", "8px 14px 10px 61px");
  await expect(figure).toHaveCSS("padding", "12px 14px");
  await expect(figure).toHaveCSS("border", `1px solid ${CONTROL}`);
  await expect(figure).toHaveCSS("background-color", "rgb(18, 22, 28)");
  await expect(figure).toHaveCSS("font-family", /^"?Inter"?,/);
  const box = figure.getByRole("link", { name: "Open figure F2" });
  expect(await box.boundingBox()).toMatchObject({ width: 112, height: 74 });
  await expect(figure.locator("[data-picture]")).toHaveCSS("border", "1px dashed rgb(90, 100, 116)");
  await expect(figure.getByText("F2 · figure description, inlined")).toHaveCSS("font-family", MONO);
  await page.clock.runFor(100);
  const description = figure.getByText("Directory listing from the staging host", { exact: false });
  await expect(description).toHaveCSS("font-size", "13.5px");
  await expect(description).toHaveCSS("color", "rgb(242, 244, 247)");

  // "Show the remaining …": as wide as the text, 44 high.
  const more = main.getByRole("button", { name: "Show the remaining 112 lines" });
  expect(await more.boundingBox()).toMatchObject({ width: textBox.width, height: 44 });
  await expect(more).toHaveCSS("border", `1px solid ${CONTROL}`);
  await expect(more).toHaveCSS("font-weight", "500");

  // The card: 400 wide, 24 from the right and the bottom of the window, edged in the accent.
  const cardBox = (await card(page).boundingBox())!;
  expect(cardBox.width).toBe(400);
  expect(cardBox.x + cardBox.width).toBe(1440 - 24);
  expect(cardBox.y + cardBox.height).toBe(900 - 24);
  await expect(card(page)).toHaveCSS("border", `1px solid ${ACCENT}`);
  await expect(card(page)).toHaveCSS("border-radius", "10px");
  await expect(card(page)).toHaveCSS("background-color", "rgb(27, 33, 43)");
  await expect(card(page)).toHaveCSS("padding", "14px 16px 16px");
  await expect(card(page).locator("p")).toHaveCSS("font-size", "14.5px");
  await expect(card(page).getByText("verified", { exact: true })).toHaveCSS("color", "rgb(127, 214, 168)");
  const close = card(page).getByRole("button", { name: "Close" });
  expect(await close.boundingBox()).toMatchObject({ width: 44, height: 44 });
  await expectPrimary(main.getByRole("button", { name: "Link to campaign" }));

  await expect(page.locator("#L42 + div [data-picture=shown]")).toHaveCount(1);
  await rest(page);
  await baseline(page, info, "report-text-default", { window: true });
});

test("the full text with no line chosen, and with the citations hidden", async ({ page, api }, info) => {
  await open(page, api, TEXT);
  await expect(text(page)).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  // A picture is fetched as it comes near the window: the second is further down.
  await expect(shown(page)).toHaveCount(1);
  await page.locator("#L42").scrollIntoViewIfNeeded();
  await expect(shown(page)).toHaveCount(2);
  await page.evaluate(() => window.scrollTo(0, 0));
  await rest(page);
  await baseline(page, info, "report-text-closed", { window: true });
  const toggle = page.getByRole("button", { name: "Citations shown" });
  await toggle.click();
  const hidden = page.getByRole("button", { name: "Citations hidden" });
  await expect(hidden).toHaveCSS("border", `1px solid ${CONTROL}`);
  await expect(hidden).toHaveCSS("color", MUTED);
  await rest(page);
  await baseline(page, info, "report-text-no-citations", { window: true });
});

test("the figures as drawn: the two groups, their cards and their rows", async ({ page, api }, info) => {
  await open(page, api, FIGURES);
  const main = page.getByRole("main");
  await expect(shown(page)).toHaveCount(7);
  await expectCanvasBasics(page);
  await expect(main).toHaveCSS("padding", "16px 24px 64px");
  expect((await main.boundingBox())!.width).toBe(1128);

  const relevant = main.getByRole("region", { name: "Relevant figures" });
  const head = relevant.getByRole("heading", { level: 2 });
  await expect(head).toHaveText("Relevant · described and searchable");
  await expect(head).toHaveCSS("font-size", "14px");
  await expect(head).toHaveCSS("font-weight", "500");
  await expect(head).toHaveCSS("color", MUTED);
  const cards = relevant.getByRole("button");
  await expect(cards).toHaveCount(4);
  // Four across, 16 apart.
  const boxes = await Promise.all([0, 1, 2, 3].map(async (index) => (await cards.nth(index).boundingBox())!));
  expect(boxes.map((box) => box.x)).toEqual([180, 454, 728, 1002]);
  expect(boxes.map((box) => box.width)).toEqual([258, 258, 258, 258]);
  const first = cards.first();
  await expect(first).toHaveCSS("padding", "12px");
  await expect(first).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(first).toHaveCSS("border", `1px solid ${LINE}`);
  await expect(first).toHaveCSS("border-radius", "8px");
  await expect(first).toHaveCSS("row-gap", "10px");
  const picture = first.locator("[data-picture]");
  // 140 high inside its border, as the canvas sizes it.
  expect((await picture.boundingBox())!.height).toBe(142);
  await expect(picture).toHaveCSS("border", "1px dashed rgb(90, 100, 116)");
  await expect(picture).toHaveCSS("border-radius", "6px");
  await expect(first.locator("> span").nth(1)).toHaveCSS("font-weight", "500");
  await expect(first.locator("> span").nth(2)).toHaveCSS("font-family", MONO);
  await expect(first.locator("> span").nth(2)).toHaveCSS("font-size", "12px");

  const skipped = main.getByRole("region", { name: "Figures marked not relevant" });
  await expect(skipped.getByRole("heading", { level: 2 })).toHaveText("Not relevant · kept, not described");
  expect((await skipped.boundingBox())!.y - ((await relevant.boundingBox())!.y + (await relevant.boundingBox())!.height)).toBe(32);
  const row = skipped.getByRole("button").first();
  await expect(row).toHaveCSS("padding", "10px 12px");
  await expect(row).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(row).toHaveCSS("color", "rgb(201, 209, 219)");
  expect(await row.locator("[data-picture]").boundingBox()).toMatchObject({ width: 58, height: 46 });

  await rest(page);
  await baseline(page, info, "report-figures-default");
});

test("the viewer as drawn, on a described figure and on one that is not", async ({ page, api }, info) => {
  await open(page, api, `${FIGURES}?figure=3`);
  await page.clock.runFor(1000);
  const dialog = viewer(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Cited by")).toBeVisible();
  await expect(dialog.locator("[data-picture=shown]")).toHaveCount(1);
  // 980 wide, in the middle, on the darker backdrop.
  const box = (await dialog.boundingBox())!;
  expect(box.width).toBe(980);
  expect(box.x).toBe(230);
  await expect(dialog).toHaveCSS("background-color", "rgb(18, 22, 28)");
  await expect(dialog).toHaveCSS("border", `1px solid ${CONTROL}`);
  await expect(dialog).toHaveCSS("border-radius", "12px");
  const title = dialog.getByText("Figure F3 · anchored at L109", { exact: true });
  await expect(title).toHaveCSS("font-family", MONO);
  await expect(title).toHaveCSS("text-transform", "uppercase");
  await expect(title).toHaveCSS("color", MUTED);
  for (const name of ["Previous figure", "Next figure", "Close"])
    expect(await dialog.getByRole("button", { name }).boundingBox()).toMatchObject({ width: 44, height: 44 });
  const picture = dialog.locator("[data-picture]");
  // (Firefox measures it a hair under.)
  expect((await picture.boundingBox())!.height).toBeCloseTo(382, 1);
  // The words beside it start where the artboard's do.
  expect((await dialog.locator("p").first().boundingBox())!.x).toBe(755);
  await expect(picture).toHaveCSS("background-color", "rgb(14, 17, 22)");
  await expect(picture).toHaveCSS("border-radius", "8px");
  await expect(dialog.locator("p").first()).toHaveCSS("font-size", "17px");
  await expect(dialog.getByRole("heading", { level: 2, name: "Description" })).toHaveCSS("font-size", "13px");
  await expect(dialog.getByRole("heading", { level: 2, name: "Description" })).toHaveCSS("font-weight", "600");
  const code = dialog.locator("code");
  await expect(code).toHaveCSS("font-family", MONO);
  await expect(code).toHaveCSS("white-space", "pre-wrap");
  await expect(code).toHaveCSS("background-color", "rgb(14, 17, 22)");
  await expect(dialog.getByRole("link", { name: /^B17 / }).locator("span").first()).toHaveCSS("color", AMBER);
  const link = dialog.getByRole("link", { name: "Show in full text" });
  await expect(link).toHaveCSS("border", `1px solid ${CONTROL}`);
  await expect(link).toHaveCSS("font-weight", "500");
  // The card of the figure shown is edged in the accent.
  await expect(page.locator('main button[data-figure="3"]')).toHaveCSS("border", `1px solid ${ACCENT}`);
  await rest(page);
  await baseline(page, info, "report-figures-viewer", { window: true });

  await dialog.getByRole("button", { name: "Next figure" }).click();
  await dialog.getByRole("button", { name: "Next figure" }).click();
  await expect(viewer(page)).toContainText("Marked not relevant, so it has no description");
  await expect(viewer(page).locator("[data-picture=shown]")).toHaveCount(1);
  await rest(page);
  await baseline(page, info, "report-figures-viewer-skipped", { window: true });
});

// The shell's `open` setting, on each tab: the details panel, the
// campaigns dialog and the menu open over the tab as over the evidence.

for (const [name, address, ready] of [
  ["text", TEXT, (page: Page) => text(page)],
  ["figures", FIGURES, (page: Page) => page.getByRole("region", { name: "Relevant figures" })],
] as const) {
  test(`the ${name} tab under the details panel, the campaigns dialog and the menu`, async ({ page, api }, info) => {
    await open(page, api, `${address}?panel=details`, { report: report({ campaigns: LINKS }) });
    await expect(page.getByRole("dialog", { name: "Report details" })).toBeVisible();
    await rest(page);
    await baseline(page, info, `report-${name}-details`, { window: true });
    await page.keyboard.press("Escape");
    await page.clock.runFor(1000);
    await expect(ready(page)).toBeVisible();

    await page.getByRole("main").getByRole("button", { name: "Campaigns · 2" }).click();
    await page.clock.runFor(500);
    const dialog = page.getByRole("dialog", { name: "Campaigns for this report" });
    await expect(dialog.getByRole("button", { name: "Done" })).toBeVisible();
    await expect(dialog.getByText("Loading")).toHaveCount(0);
    await rest(page);
    await baseline(page, info, `report-${name}-campaigns`, { window: true });
    await page.keyboard.press("Escape");
    await page.clock.runFor(1000);
    await expect(dialog).toBeHidden();

    await page.locator('main button[aria-label="More actions"]').click();
    await page.clock.runFor(500);
    await expect(page.getByRole("menuitem")).toHaveCount(7);
    await baseline(page, info, `report-${name}-menu`, { window: true });
  });
}

// States the artboards do not draw.

test("a report whose text is not confirmed, a report with no figure, and a reader's tabs", async ({
  page,
  api,
}, info) => {
  await open(page, api, TEXT, { report: unready("awaiting_review") });
  await expect(page.getByRole("main").getByText("No confirmed text yet")).toBeVisible();
  await rest(page);
  await baseline(page, info, "report-text-unconfirmed");

  api.answer("get", "/reports/{report_id}/figures", { figures: [], capture: null });
  await page.getByRole("navigation", { name: "Report sections" }).getByRole("link", { name: "Figures" }).click();
  await expect(page.getByRole("main").getByText("No figures", { exact: true })).toBeVisible();
  await rest(page);
  await baseline(page, info, "report-figures-none");
});

test("a reader's figures, and a picture that cannot be loaded", async ({ page, api }, info) => {
  await signIn(page, api, READER);
  answerReport(api);
  api.answer("get", "/reports/{report_id}/figures/{ordinal}/image", (call) =>
    call.params["ordinal"] === "2"
      ? refuse(404, "not_found", "Figure not found.")
      : call.params["ordinal"] === "4"
        ? raw("<html>", "text/html")
        : raw(PNG, "image/png"),
  );
  await page.goto(FIGURES);
  await expect(page.getByRole("main").getByRole("button", { name: "Link to campaign" })).toHaveCount(0);
  await expect(page.locator("[data-picture=failed]")).toHaveCount(2);
  await expect(page.locator('button[data-figure="2"] [data-picture]')).toContainText("Figure not found.");
  await expect(page.locator('button[data-figure="2"] [data-picture] span').last()).toHaveCSS(
    "color",
    "rgb(255, 154, 143)",
  );
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await baseline(page, info, "report-figures-reader-failed", { window: true });
});
