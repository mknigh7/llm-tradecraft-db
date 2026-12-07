// The look of the page after a search against the canvas's SearchResults
// artboard: a baseline for each of its states, and the
// computed values and measures that must hold.
import type { Page } from "@playwright/test";
import { OPERATOR, READER, type CurrentKey } from "./data/keys";
import { COUNTS, RELEASES } from "./data/reports";
import {
  answerPickers,
  AT_LIMIT,
  FILTERS_ADDRESS,
  FILTERS_ONLY,
  NO_RESULTS,
  RESULTS,
  SAMPLE_ADDRESS,
  WORDS_ONLY,
  type SearchResult,
} from "./data/search";
import { expect, refuse, signIn, test } from "./fixtures";
import type { Api } from "./support/api";
import { baseline, expectCanvasBasics, expectPrimary } from "./support/look";

const START = new Date("2026-11-13T10:00:00Z");

async function open(
  page: Page,
  api: Api,
  given: { result?: SearchResult; address?: string; who?: CurrentKey } = {},
) {
  await signIn(page, api, given.who ?? OPERATOR);
  api.answer("post", "/search", given.result ?? RESULTS);
  api.answer("get", "/counts", COUNTS);
  api.answer("get", "/attack/versions", RELEASES);
  answerPickers(api);
  await page.goto(given.address ?? SAMPLE_ADDRESS);
  await expect(results(page)).toHaveAttribute("aria-busy", "false");
  await expect(results(page).getByRole("heading", { level: 1 })).not.toHaveText("Searching…");
}

/** The focus ring is not part of a state's picture. */
async function rest(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

const results = (page: Page) => page.getByRole("region", { name: "Matching reports" });
const cards = (page: Page) => results(page).getByRole("article");
const chip = (page: Page, name: string) =>
  page.getByRole("group", { name: "Search filters" }).getByRole("button", { name, exact: true });
const MONO = /^"?JetBrains Mono"?,/;
const MUTED = "rgb(169, 178, 191)";
const ACCENT = "rgb(242, 163, 58)";

test("the page as drawn: its measures, its type and its colours", async ({ page, api }, info) => {
  await open(page, api);
  await expectCanvasBasics(page);
  const main = page.getByRole("main");

  // The page: 1280 wide between its gutters, 36 under the header, 24
  // between its regions.
  await expect(main).toHaveCSS("padding", "36px 24px 48px");
  await expect(main).toHaveCSS("row-gap", "24px");
  const add = (await page.getByRole("banner").getByRole("link", { name: "Add report" }).boundingBox())!;
  expect(add.height).toBe(46);
  expect(add.x + add.width).toBe(1360);

  // The search box: the query in it, its edge in the accent; "Search" and
  // "Clear" beside it, 10 apart. "Clear" is a link, 56 inside its border,
  // and the row is as tall as it.
  const label = main.locator("label").first();
  await expect(label).toHaveCSS("font-family", MONO);
  await expect(label).toHaveCSS("font-size", "12px");
  await expect(label).toHaveCSS("text-transform", "uppercase");
  await expect(label).toHaveCSS("letter-spacing", "0.72px");
  await expect(label).toHaveCSS("color", MUTED);
  expect((await label.boundingBox())!).toMatchObject({ x: 80, y: 68 + 36 });
  const field = page.getByRole("searchbox", { name: /^Search the text/ });
  await expect(field).toHaveCSS("font-size", "17px");
  await expect(field).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(field).toHaveCSS("border", `1px solid ${ACCENT}`);
  await expect(field).toHaveCSS("border-radius", "8px");
  await expect(field).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(field).toHaveCSS("padding", "0px 18px");
  const fieldBox = (await field.boundingBox())!;
  expect(fieldBox).toMatchObject({ x: 80, height: 58 });
  const search = page.getByRole("button", { name: "Search", exact: true });
  await expectPrimary(search);
  await expect(search).toHaveCSS("color", "rgb(20, 16, 10)");
  await expect(search).toHaveCSS("font-weight", "600");
  const searchBox = (await search.boundingBox())!;
  expect(searchBox.height).toBe(58);
  expect(searchBox.x - (fieldBox.x + fieldBox.width)).toBe(10);
  const clear = main.getByRole("link", { name: "Clear", exact: true });
  await expect(clear).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
  await expect(clear).toHaveCSS("color", "rgb(230, 233, 238)");
  await expect(clear).toHaveCSS("font-weight", "500");
  await expect(clear).toHaveCSS("text-decoration-line", "none");
  const clearBox = (await clear.boundingBox())!;
  expect(clearBox.height).toBe(58);
  expect(clearBox.x - (searchBox.x + searchBox.width)).toBe(10);
  expect(clearBox.x + clearBox.width).toBe(1360);

  // The chips, 14 under the row; the two that are set in the accent.
  const set = chip(page, "Platform: Windows");
  await expect(set).toHaveCSS("color", ACCENT);
  const pill = set.locator("xpath=..");
  await expect(pill).toHaveCSS("border", `1px solid ${ACCENT}`);
  const pillBox = (await pill.boundingBox())!;
  expect(pillBox.height).toBe(46);
  expect(pillBox.y - (fieldBox.y + fieldBox.height)).toBe(14);

  // "Waiting on you": one line in a border, 24 under the chips.
  const strip = page.getByRole("navigation", { name: "Waiting on an operator" });
  await expect(strip).toHaveCSS("border", "1px solid rgb(38, 45, 56)");
  await expect(strip).toHaveCSS("border-radius", "8px");
  await expect(strip).toHaveCSS("padding", "4px 16px");
  await expect(strip).toHaveCSS("column-gap", "24px");
  await expect(strip).toHaveCSS("font-size", "13px");
  const stripBox = (await strip.boundingBox())!;
  expect(stripBox).toMatchObject({ x: 80, width: 1280, height: 54 });
  expect(stripBox.y - (pillBox.y + pillBox.height)).toBe(24);
  const stripLabel = strip.locator("span").first();
  await expect(stripLabel).toHaveCSS("font-family", MONO);
  await expect(stripLabel).toHaveCSS("font-size", "12px");
  await expect(stripLabel).toHaveCSS("text-transform", "uppercase");
  await expect(stripLabel).toHaveCSS("color", MUTED);
  const items = strip.getByRole("link");
  await expect(items.first()).toHaveCSS("color", "rgb(230, 233, 238)");
  await expect(items.first()).toHaveCSS("column-gap", "6px");
  expect((await items.first().boundingBox())!.height).toBe(44);
  await expect(items.first().locator("span")).toHaveCSS("color", ACCENT);
  await expect(items.first().locator("span")).toHaveCSS("font-family", MONO);
  await expect(items.nth(3).locator("span")).toHaveCSS("color", "rgb(255, 138, 138)");

  // The results: the headline and the line beside it, 24 under the strip.
  await expect(results(page)).toHaveCSS("row-gap", "12px");
  const heading = results(page).getByRole("heading", { level: 1 });
  await expect(heading).toHaveCSS("font-size", "14px");
  await expect(heading).toHaveCSS("font-weight", "500");
  await expect(heading).toHaveCSS("color", MUTED);
  const head = heading.locator("xpath=..");
  await expect(head).toHaveCSS("margin-bottom", "4px");
  await expect(head).toHaveCSS("column-gap", "16px");
  expect((await head.boundingBox())!.y - (stripBox.y + stripBox.height)).toBe(24);
  await expect(head.locator("span")).toHaveCSS("font-size", "13px");
  await expect(head.locator("span")).toHaveCSS("color", MUTED);

  // A hit.
  const card = cards(page).first();
  await expect(card).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(card).toHaveCSS("border", "1px solid rgb(38, 45, 56)");
  await expect(card).toHaveCSS("border-radius", "8px");
  await expect(card).toHaveCSS("padding", "18px 20px");
  await expect(card).toHaveCSS("row-gap", "12px");
  expect((await card.boundingBox())!).toMatchObject({ x: 80, width: 1280 });
  const title = card.getByRole("link").first();
  await expect(title).toHaveCSS("font-size", "17px");
  await expect(title).toHaveCSS("font-weight", "600");
  await expect(title).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(title).toHaveCSS("text-decoration-line", "none");
  const meta = card.locator("> div").first().locator("> span");
  await expect(meta).toHaveCSS("font-family", MONO);
  await expect(meta).toHaveCSS("font-size", "12.5px");
  await expect(meta).toHaveCSS("color", MUTED);
  const metaBox = (await meta.boundingBox())!;
  expect(Math.round(metaBox.x + metaBox.width)).toBe(1339);
  const line = card.locator("> div").nth(1);
  await expect(line).toHaveCSS("font-family", MONO);
  await expect(line).toHaveCSS("font-size", "12px");
  await expect(line).toHaveCSS("column-gap", "8px");
  const actor = line.locator("> span").first();
  await expect(actor).toHaveCSS("background-color", "rgb(30, 37, 48)");
  await expect(actor).toHaveCSS("color", "rgb(201, 209, 219)");
  await expect(actor).toHaveCSS("padding", "3px 8px");
  await expect(actor).toHaveCSS("border-radius", "4px");
  const cluster = line.getByRole("link");
  expect((await cluster.boundingBox())!.height).toBe(44);
  await expect(cluster.locator("span")).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
  await expect(cluster.locator("span")).toHaveCSS("color", "rgb(201, 209, 219)");
  await expect(line.locator("> span").last()).toHaveCSS("color", MUTED);

  // A passage: what it is, its text, its citation.
  const list = card.getByRole("list");
  await expect(list).toHaveCSS("row-gap", "8px");
  const passage = card.getByRole("listitem").first();
  await expect(passage).toHaveCSS("background-color", "rgb(14, 17, 22)");
  await expect(passage).toHaveCSS("border-radius", "6px");
  await expect(passage).toHaveCSS("padding", "10px 12px");
  await expect(passage).toHaveCSS("column-gap", "14px");
  const kind = passage.locator("> span").first();
  await expect(kind).toHaveCSS("font-family", MONO);
  await expect(kind).toHaveCSS("font-size", "12px");
  await expect(kind).toHaveCSS("color", MUTED);
  expect((await kind.boundingBox())!.width).toBe(150);
  await expect(card.getByRole("listitem").nth(1).locator("> span").first().locator("span").last()).toHaveCSS(
    "color",
    "rgb(201, 209, 219)",
  );
  const text = passage.locator("> span").nth(1);
  await expect(text).toHaveCSS("font-size", "14.5px");
  await expect(text).toHaveCSS("color", "rgb(242, 244, 247)");
  await expect(text).toHaveCSS("font-family", /^"?Inter"?,/);
  const detail = card.getByRole("listitem").nth(1).locator("> span").nth(1);
  await expect(detail).toHaveCSS("font-family", MONO);
  await expect(detail).toHaveCSS("font-size", "12.5px");
  const cite = passage.getByRole("link").first();
  await expect(cite).toHaveCSS("color", ACCENT);
  await expect(cite).toHaveCSS("font-family", MONO);
  await expect(cite).toHaveCSS("font-size", "12px");
  await expect(cite).toHaveCSS("text-decoration-line", "none");
  expect((await cite.boundingBox())!.height).toBe(44);
  await expect(passage.locator("> span").last()).toHaveCSS("color", ACCENT);
  const lastCite = (await passage.getByRole("link").last().boundingBox())!;
  expect(Math.round(lastCite.x + lastCite.width)).toBe(1327);

  // The footer.
  const footer = results(page).locator("> p");
  await expect(footer).toHaveCSS("font-family", MONO);
  await expect(footer).toHaveCSS("font-size", "12.5px");
  await expect(footer).toHaveCSS("color", MUTED);

  await rest(page);
  await baseline(page, info, "search-default");
});

test("words only: the notice over the headline", async ({ page, api }, info) => {
  await open(page, api, { result: WORDS_ONLY });
  const notice = results(page).getByRole("status").first();
  await expect(notice).toHaveCSS("padding", "12px 16px");
  await expect(notice).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(notice).toHaveCSS("border", "1px solid rgb(90, 69, 32)");
  await expect(notice).toHaveCSS("border-radius", "8px");
  await expect(notice.locator("strong")).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(notice.locator("> span").first()).toHaveCSS("color", "rgb(246, 189, 107)");
  const again = notice.getByRole("button", { name: "Search again" });
  await expect(again).toHaveCSS("border", "1px solid rgb(246, 189, 107)");
  await expect(again).toHaveCSS("color", "rgb(246, 189, 107)");
  await expect(again).toHaveCSS("font-weight", "500");
  expect((await again.boundingBox())!.height).toBe(44);
  expect((await notice.boundingBox())!).toMatchObject({ x: 80, width: 1280, height: 70 });
  await rest(page);
  await baseline(page, info, "search-words-only");

  await again.click();
  const said = notice.getByRole("status");
  await expect(said).toHaveText("Searched again. Still matched by words only.");
  await expect(said).toHaveCSS("font-size", "13px");
  await expect(said).toHaveCSS("color", "rgb(246, 189, 107)");
  await rest(page);
  await baseline(page, info, "search-words-only-again");
});

test("at the limit: ten hits and 'Show up to 50'", async ({ page, api }, info) => {
  await open(page, api, { result: AT_LIMIT });
  await expect(cards(page)).toHaveCount(10);
  const more = page.getByRole("button", { name: "Show up to 50" });
  await expect(more).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
  await expect(more).toHaveCSS("border-radius", "8px");
  await expect(more).toHaveCSS("color", "rgb(230, 233, 238)");
  await expect(more).toHaveCSS("font-weight", "500");
  await expect(more).toHaveCSS("padding", "0px 14px");
  const box = (await more.boundingBox())!;
  expect(box).toMatchObject({ x: 80, height: 44 });
  const footer = (await results(page).locator("> p").boundingBox())!;
  expect(box.y - (footer.y + footer.height)).toBe(12);
  await rest(page);
  await baseline(page, info, "search-at-limit");
});

test("filters only: the hits without passages", async ({ page, api }, info) => {
  await open(page, api, { address: FILTERS_ADDRESS, result: FILTERS_ONLY });
  await expect(cards(page)).toHaveCount(4);
  await rest(page);
  await baseline(page, info, "search-filters-only");
});

test("no results: the empty state", async ({ page, api }, info) => {
  await open(page, api, { address: FILTERS_ADDRESS, result: NO_RESULTS });
  const empty = results(page).locator("> div").last();
  await expect(empty).toHaveCSS("padding", "28px 20px");
  await expect(empty).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(empty).toHaveCSS("border", "1px solid rgb(38, 45, 56)");
  await expect(empty).toHaveCSS("border-radius", "8px");
  await expect(empty).toHaveCSS("row-gap", "8px");
  await expect(empty.locator("strong")).toHaveCSS("font-size", "17px");
  await expect(empty.locator("strong")).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(empty.locator("> span")).toHaveCSS("color", "rgb(201, 209, 219)");
  const link = empty.getByRole("link");
  await expect(link).toHaveCSS("color", ACCENT);
  await expect(link).toHaveCSS("text-decoration-line", "none");
  expect((await link.boundingBox())!.height).toBe(44);
  await rest(page);
  await baseline(page, info, "search-no-results");
});

// A picture of each picker, open over the results.
const PICKERS: [string, string, string][] = [
  ["Platform: Windows", "Platform", "platform"],
  ["Technique: T1055 and sub-techniques", "Technique", "technique"],
  ["Published", "Published", "published"],
  ["Actor", "Actor", "actor"],
  ["Tool", "Tool", "tool"],
  ["Publisher", "Publisher", "publisher"],
  ["Tag", "Tag", "tag"],
  ["Cluster", "Cluster", "cluster"],
  ["Quality ≥", "Quality", "quality"],
  ["Verified", "Verified", "verified"],
];

for (const [name, title, slug] of PICKERS) {
  test(`the ${title} picker, open over the results`, async ({ page, api }, info) => {
    await open(page, api);
    await chip(page, name).click();
    const panel = page.getByRole("region", { name: title, exact: true });
    await expect(panel).toBeVisible();
    // As wide as the page, 14 under the chips, 24 over the numbers.
    const panelBox = (await panel.boundingBox())!;
    expect(panelBox.width).toBe(1280);
    const chips = (await page.getByRole("group", { name: "Search filters" }).boundingBox())!;
    expect(panelBox.y - (chips.y + chips.height)).toBe(14);
    const strip = (await page.getByRole("navigation", { name: "Waiting on an operator" }).boundingBox())!;
    expect(strip.y - (panelBox.y + panelBox.height)).toBe(24);
    if (slug === "platform") {
      // What the picker lists has been read: the chosen one is marked.
      await expect(panel.getByRole("button", { name: "Windows", exact: true })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(panel.getByRole("button", { name: "Linux", exact: true })).toBeVisible();
    }
    if (slug === "publisher" || slug === "cluster" || slug === "actor" || slug === "tool" || slug === "tag") {
      await expect(panel.getByRole("group", { name: title, exact: true }).getByRole("button").first()).toBeVisible();
    }
    await rest(page);
    await baseline(page, info, `search-picker-${slug}`);
  });
}

test("a filter at its limit of 20 values, and one more refused", async ({ page, api }, info) => {
  const twenty = Array.from({ length: 20 }, (_, index) => `platform=${encodeURIComponent(`value ${index + 1}`)}`);
  await open(page, api, { address: `/app/search?q=lsass&${twenty.join("&")}` });
  await page
    .getByRole("group", { name: "Search filters" })
    .getByRole("button", { name: /^Platform: / })
    .click();
  const panel = page.getByRole("region", { name: "Platform", exact: true });
  await panel.getByRole("button", { name: "Linux", exact: true }).click();
  await expect(panel.getByRole("alert")).toHaveText("A filter takes at most 20 values. Remove one to add another.");
  await rest(page);
  await baseline(page, info, "search-value-limit");
});

test("a reader: no 'Add report', the numbers without their links", async ({ page, api }, info) => {
  await open(page, api, { who: READER });
  await expect(page.getByRole("navigation", { name: "Waiting on an operator" }).getByRole("link")).toHaveCount(0);
  await rest(page);
  await baseline(page, info, "search-reader");
});

test("the search failed: its state in the results' place, under the search box", async ({ page, api }, info) => {
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await signIn(page, api);
  api.answer("post", "/search", () => refuse(503, "unavailable", "The service is unavailable."));
  api.answer("get", "/counts", COUNTS);
  api.answer("get", "/attack/versions", RELEASES);
  await page.goto(SAMPLE_ADDRESS);
  await expect(results(page)).toContainText("The page tries again in 5 seconds.");
  const state = results(page).locator("> div");
  await expect(state).toHaveCSS("background-color", "rgb(22, 27, 34)");
  expect((await state.boundingBox())!).toMatchObject({ x: 80, width: 1280 });
  await rest(page);
  await baseline(page, info, "search-failed");
});

test("a search under way: the heading says so, over nothing", async ({ page, api }) => {
  await signIn(page, api);
  api.answer("post", "/search", () => new Promise(() => {}));
  api.answer("get", "/counts", COUNTS);
  api.answer("get", "/attack/versions", RELEASES);
  await page.goto(SAMPLE_ADDRESS);
  const heading = results(page).getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("Searching…");
  await expect(heading).toHaveCSS("color", MUTED);
  await expect(cards(page)).toHaveCount(0);
});
