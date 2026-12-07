// The look of Reports against the canvas's SearchLedger artboard: a
// baseline for each of its states, and the computed values and measures
// that must hold.
import type { Page } from "@playwright/test";
import { OPERATOR, READER, type CurrentKey } from "./data/keys";
import {
  ACTORS,
  answerReports,
  CLUSTERS,
  MALWARE,
  NO_REPORTS,
  rows,
  SAMPLE,
  TAGS,
  TOOLS,
  VALUES,
} from "./data/reports";
import { technique } from "./data/techniques";
import { expect, refuse, signIn, test } from "./fixtures";
import type { Api } from "./support/api";
import { baseline, expectCanvasBasics, expectPrimary } from "./support/look";

const START = new Date("2026-11-13T10:00:00Z");

function answerPickers(api: Api) {
  api.answer("get", "/search/values", VALUES);
  api.answer("get", "/clusters", CLUSTERS);
  api.answer("get", "/tags", (call) => {
    const key = call.query["key"]?.[0];
    return key === undefined ? TAGS : TAGS.filter((one) => one.key === key);
  });
  api.answer("get", "/entities", (call) => {
    const kind = call.query["kind"]?.[0];
    const all = kind === "actor" ? ACTORS : kind === "tool" ? TOOLS : MALWARE;
    const q = call.query["q"]?.[0]?.toLowerCase();
    return q === undefined ? all : all.filter((one) => one.name.toLowerCase().includes(q));
  });
  api.answer("get", "/techniques", [
    technique("T1055", "Process Injection"),
    technique("T1055.001", "Dynamic-link Library Injection", {
      parent: { attack_id: "T1055", name: "Process Injection" },
    }),
    technique("T1055.012", "Process Hollowing", {
      parent: { attack_id: "T1055", name: "Process Injection" },
    }),
  ]);
}

// The artboard's fifth sample row names an actor "Unresolved (2)". The
// service lists linked actors only, so no page would show it; here it
// stands as an actor's name, so that the table's columns fall where the
// artboard's do and the pictures can be laid over each other.
const AS_DRAWN = SAMPLE.map((row) => (row.id === 208 ? { ...row, actors: ["Unresolved (2)"] } : row));

async function open(page: Page, api: Api, address = "/app/reports", who: CurrentKey = OPERATOR) {
  await signIn(page, api, who);
  answerReports(api, { rows: AS_DRAWN });
  answerPickers(api);
  await page.goto(address);
  await expect(page.getByRole("region", { name: "Reports" })).toBeVisible();
}

/** The focus ring is not part of a state's picture. */
async function rest(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

const chip = (page: Page, name: string) =>
  page.getByRole("group", { name: "Search filters" }).getByRole("button", { name, exact: true });
const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!;

test("the page as drawn: its measures, its type and its colours", async ({ page, api }, info) => {
  await open(page, api);
  await expectCanvasBasics(page);
  const main = page.getByRole("main");

  // The page: 1280 wide between its gutters, 36 under the header, 28
  // between its regions.
  await expect(main).toHaveCSS("padding", "36px 24px 48px");
  await expect(main).toHaveCSS("row-gap", "28px");
  // The header: 10 above and below the navigation, and its line.
  const header = (await page.getByRole("banner").boundingBox())!;
  expect(header.height).toBe(68);
  const add = (await page.getByRole("banner").getByRole("link", { name: "Add report" }).boundingBox())!;
  // A link drawn as a button: the canvas's 44 are inside its border.
  expect(add.height).toBe(46);
  expect(add.x + add.width).toBe(1360);

  // The search box.
  const label = main.locator("label").first();
  await expect(label).toHaveCSS("font-family", /^"?JetBrains Mono"?,/);
  await expect(label).toHaveCSS("font-size", "12px");
  await expect(label).toHaveCSS("text-transform", "uppercase");
  await expect(label).toHaveCSS("letter-spacing", "0.72px");
  await expect(label).toHaveCSS("color", "rgb(169, 178, 191)");
  expect(await box(page, "main label")).toMatchObject({ x: 80, y: 68 + 36 });
  const field = page.getByRole("searchbox", { name: /^Search the text/ });
  await expect(field).toHaveCSS("font-size", "17px");
  await expect(field).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(field).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
  await expect(field).toHaveCSS("border-radius", "8px");
  await expect(field).toHaveCSS("color", "rgb(255, 255, 255)");
  const fieldBox = (await field.boundingBox())!;
  expect(fieldBox.height).toBe(56);
  expect(fieldBox.x).toBe(80);
  const search = page.getByRole("button", { name: "Search", exact: true });
  await expectPrimary(search);
  await expect(search).toHaveCSS("color", "rgb(20, 16, 10)");
  await expect(search).toHaveCSS("font-weight", "600");
  const searchBox = (await search.boundingBox())!;
  expect(searchBox.height).toBe(56);
  // The button ends where the page's content does, 10 after the field.
  expect(searchBox.x + searchBox.width).toBe(1360);
  expect(searchBox.x - (fieldBox.x + fieldBox.width)).toBe(10);

  // The chips: 44 high, pills, 8 apart, 14 under the field.
  const first = chip(page, "Platform");
  await expect(first).toHaveCSS("font-size", "13px");
  await expect(first).toHaveCSS("color", "rgb(169, 178, 191)");
  const pill = first.locator("xpath=..");
  await expect(pill).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
  await expect(pill).toHaveCSS("border-radius", "22px");
  const pillBox = (await pill.boundingBox())!;
  expect(pillBox.height).toBe(46);
  expect(pillBox.y - (fieldBox.y + fieldBox.height)).toBe(14);
  const second = (await chip(page, "Technique").locator("xpath=..").boundingBox())!;
  expect(second.x - (pillBox.x + pillBox.width)).toBe(8);

  // The four numbers: equal cards, 16 apart.
  const cards = page.getByRole("region", { name: "Waiting on an operator" }).getByRole("link");
  await expect(cards.first()).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(cards.first()).toHaveCSS("border", "1px solid rgb(38, 45, 56)");
  await expect(cards.first()).toHaveCSS("padding", "18px 20px");
  const number = cards.first().locator("span").first();
  await expect(number).toHaveCSS("font-family", /^"?JetBrains Mono"?,/);
  await expect(number).toHaveCSS("font-size", "32px");
  await expect(number).toHaveCSS("font-weight", "500");
  await expect(number).toHaveCSS("color", "rgb(242, 163, 58)");
  await expect(cards.nth(3).locator("span").first()).toHaveCSS("color", "rgb(255, 138, 138)");
  await expect(cards.first().locator("span").nth(1)).toHaveCSS("font-weight", "600");
  await expect(cards.first().locator("span").nth(2)).toHaveCSS("font-size", "13px");
  const cardBoxes = await Promise.all([0, 1, 2, 3].map(async (index) => (await cards.nth(index).boundingBox())!));
  expect(cardBoxes.map((one) => one.width)).toEqual([308, 308, 308, 308]);
  expect(cardBoxes.map((one) => one.x)).toEqual([80, 404, 728, 1052]);
  expect(cardBoxes[0]!.y - (pillBox.y + pillBox.height)).toBe(28);

  // The inventory's heading row and the State chips.
  const heading = main.getByRole("heading", { level: 1 });
  await expect(heading).toHaveCSS("font-size", "14px");
  await expect(heading).toHaveCSS("font-weight", "500");
  await expect(heading).toHaveCSS("color", "rgb(169, 178, 191)");
  const states = page.getByRole("group", { name: "State" }).getByRole("button");
  await expect(states.first()).toHaveCSS("border", "1px solid rgb(242, 163, 58)");
  await expect(states.first()).toHaveCSS("border-radius", "22px");
  await expect(states.nth(1)).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
  expect((await states.first().boundingBox())!.height).toBe(44);
  const failed = (await states.nth(4).boundingBox())!;
  expect(failed.x + failed.width).toBe(1360);

  // The table in its panel.
  const table = main.getByRole("table");
  const panel = table.locator("xpath=..");
  await expect(panel).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(panel).toHaveCSS("border", "1px solid rgb(38, 45, 56)");
  await expect(panel).toHaveCSS("border-radius", "8px");
  expect((await panel.boundingBox())!.width).toBe(1280);
  const head = table.getByRole("columnheader");
  await expect(head.first()).toHaveCSS("font-family", /^"?JetBrains Mono"?,/);
  await expect(head.first()).toHaveCSS("font-size", "12px");
  await expect(head.first()).toHaveCSS("text-transform", "uppercase");
  await expect(head.first()).toHaveCSS("padding", "12px 20px");
  await expect(head.nth(1)).toHaveCSS("padding", "12px");
  await expect(head.nth(3)).toHaveCSS("text-align", "right");
  await expect(head.nth(4)).toHaveCSS("padding", "12px 20px");
  const row = table.locator("tbody tr").nth(1);
  const title = row.getByRole("link");
  await expect(title).toHaveCSS("color", "rgb(242, 244, 247)");
  await expect(title).toHaveCSS("font-weight", "500");
  await expect(title).toHaveCSS("text-decoration-line", "none");
  await expect(row.locator("td").first().locator("div")).toHaveCSS("font-size", "13px");
  await expect(row.locator("td").first()).toHaveCSS("padding", "14px 20px");
  await expect(row.locator("td").nth(1)).toHaveCSS("padding", "14px 12px");
  await expect(row.locator("td").first()).toHaveCSS("border-bottom", "1px solid rgb(30, 37, 48)");
  await expect(row.locator("td").nth(1)).toHaveCSS("font-family", /^"?JetBrains Mono"?,/);
  await expect(row.locator("td").nth(1)).toHaveCSS("color", "rgb(201, 209, 219)");
  await expect(row.locator("td").nth(3)).toHaveCSS("text-align", "right");
  const state = row.locator("td").nth(4).locator("span");
  await expect(state).toHaveCSS("font-size", "12px");
  await expect(state).toHaveCSS("border-radius", "4px");
  await expect(state).toHaveCSS("padding", "3px 10px");
  await expect(state).toHaveCSS("display", "inline-block");

  const showing = main.getByText(/^Showing /);
  await expect(showing).toHaveCSS("font-family", /^"?JetBrains Mono"?,/);
  await expect(showing).toHaveCSS("font-size", "12.5px");
  await expect(showing).toHaveCSS("color", "rgb(169, 178, 191)");

  await rest(page);
  await baseline(page, info, "reports-default");
});

// A picture of each picker, open.
const PICKERS: [string, string, string][] = [
  ["Platform", "Platform", "platform"],
  ["Technique", "Technique", "technique"],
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
  test(`the ${title} picker, open`, async ({ page, api }, info) => {
    await open(page, api);
    await chip(page, name).click();
    const panel = page.getByRole("region", { name: title, exact: true });
    await expect(panel).toBeVisible();
    // The panel: as wide as the page, 14 under the chips.
    await expect(panel).toHaveCSS("background-color", "rgb(22, 27, 34)");
    await expect(panel).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
    await expect(panel).toHaveCSS("border-radius", "8px");
    await expect(panel).toHaveCSS("padding", "16px 20px");
    await expect(panel).toHaveCSS("row-gap", "10px");
    const panelBox = (await panel.boundingBox())!;
    expect(panelBox.width).toBe(1280);
    const chips = (await page.getByRole("group", { name: "Search filters" }).boundingBox())!;
    expect(panelBox.y - (chips.y + chips.height)).toBe(14);
    const heading = panel.getByRole("heading", { level: 2 });
    await expect(heading).toHaveCSS("font-size", "14px");
    await expect(heading).toHaveCSS("font-weight", "600");
    await expect(heading).toHaveCSS("color", "rgb(255, 255, 255)");
    const clear = panel.getByRole("button", { name: "Clear this filter" });
    await expect(clear).toHaveCSS("color", "rgb(242, 163, 58)");
    await expect(clear).toHaveCSS("font-weight", "600");
    const close = panel.getByRole("button", { name: "Close", exact: true });
    await expect(close).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
    expect((await close.boundingBox())!.height).toBe(44);
    const note = panel.getByRole("paragraph").first();
    await expect(note).toHaveCSS("font-size", "13px");
    await expect(note).toHaveCSS("color", "rgb(169, 178, 191)");
    if (slug !== "published" && slug !== "technique") {
      const value = panel.getByRole("group", { name: title, exact: true }).getByRole("button").first();
      await expect(value).toHaveCSS("font-size", "13px");
      await expect(value).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
      await expect(value).toHaveCSS("border-radius", "8px");
      await expect(value).toHaveCSS("color", "rgb(201, 209, 219)");
      expect((await value.boundingBox())!.height).toBe(44);
    }
    if (["technique", "actor", "tool", "tag"].includes(slug)) {
      const find = panel.getByRole("combobox");
      const findBox = (await find.boundingBox())!;
      expect(findBox.height).toBe(44);
      expect(findBox.width).toBe(320);
      await expect(find).toHaveCSS("background-color", "rgb(14, 17, 22)");
      await expect(find).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
    }
    if (slug === "published") {
      const from = panel.getByLabel("From");
      expect((await from.boundingBox())!.height).toBe(44);
      await expect(from).toHaveCSS("background-color", "rgb(14, 17, 22)");
      await expect(from).toHaveCSS("color-scheme", "dark");
      await expectPrimary(panel.getByRole("button", { name: "Apply" }));
    }
    await rest(page);
    await baseline(page, info, `reports-picker-${slug}`);
  });
}

test("filters that are set, and a picker with values chosen", async ({ page, api }, info) => {
  await open(
    page,
    api,
    "/app/reports?platform=Windows&platform=Linux&technique=T1055&from=2026-01-01&cluster=2&quality=0.5",
  );
  await chip(page, "Platform: Windows and Linux").click();
  const pill = chip(page, "Platform: Windows and Linux").locator("xpath=..");
  await expect(pill).toHaveCSS("border", "1px solid rgb(242, 163, 58)");
  await expect(pill).toHaveCSS("background-color", "rgb(30, 37, 48)");
  const cross = page.getByRole("button", { name: "Remove the filter Platform: Windows and Linux" });
  await expect(cross).toHaveCSS("border-left", "1px solid rgb(242, 163, 58)");
  const crossBox = (await cross.boundingBox())!;
  expect(crossBox.width).toBe(44);
  expect(crossBox.height).toBe(44);
  await rest(page);
  await baseline(page, info, "reports-filters-set");
});

test("a filter at its limit of 20 values, and one more refused", async ({ page, api }, info) => {
  const twenty = Array.from({ length: 20 }, (_, index) => `platform=Platform+${index + 1}`).join("&");
  await open(page, api, `/app/reports?${twenty}`);
  await page.getByRole("group", { name: "Search filters" }).getByRole("button", { name: /^Platform: / }).first().click();
  await page.getByRole("button", { name: "Windows", exact: true }).click();
  await expect(page.getByRole("region", { name: "Platform" }).getByRole("alert")).toBeVisible();
  await rest(page);
  await baseline(page, info, "reports-at-limit");
});

test("the end date before the start date, refused", async ({ page, api }, info) => {
  await open(page, api);
  await chip(page, "Published").click();
  const panel = page.getByRole("region", { name: "Published" });
  await panel.getByLabel("From").fill("2026-03-01");
  await panel.getByLabel("To").fill("2026-02-01");
  await panel.getByRole("button", { name: "Apply" }).click();
  await expect(panel.getByRole("alert")).toBeVisible();
  await rest(page);
  await baseline(page, info, "reports-published-refused");
});

test("a find field with its list open", async ({ page, api }, info) => {
  await open(page, api, "/app/reports?actor=FIN7");
  await chip(page, "Actor: FIN7").click();
  await page.getByRole("combobox", { name: "Find an actor by name or alias" }).fill("a");
  await expect(page.getByRole("option")).toHaveCount(5);
  const popup = page.getByRole("listbox").locator("xpath=..");
  await expect(popup).toHaveCSS("background-color", "rgb(27, 33, 43)");
  await expect(popup).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
  // Under its field, where there is room for it.
  await expect(page.getByRole("listbox").locator("xpath=ancestor::*[@data-side][1]")).toHaveAttribute(
    "data-side",
    "bottom",
  );
  await baseline(page, info, "reports-find-list", { window: true });
});

test("a choice of the State filter", async ({ page, api }, info) => {
  await open(page, api, "/app/reports?state=waiting");
  await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(2);
  const chosen = page.getByRole("group", { name: "State" }).getByRole("button", { name: "Waiting on you" });
  await expect(chosen).toHaveCSS("color", "rgb(242, 163, 58)");
  await expect(chosen).toHaveCSS("border", "1px solid rgb(242, 163, 58)");
  await baseline(page, info, "reports-state-waiting");
});

test("no reports", async ({ page, api }, info) => {
  await signIn(page, api);
  answerReports(api, { rows: [], counts: NO_REPORTS });
  await page.goto("/app/reports");
  const none = page.getByRole("cell", { name: "No reports yet." });
  await expect(none).toHaveCSS("color", "rgb(169, 178, 191)");
  await baseline(page, info, "reports-empty");
});

test("an older page, with the way to the newest and to older ones", async ({ page, api }, info) => {
  await signIn(page, api);
  answerReports(api);
  const all = rows(300, 120);
  api.answer("get", "/reports", (call) => {
    const before = Number(call.query["before"]?.[0] ?? Infinity);
    return all.filter((row) => row.id < before).slice(0, Number(call.query["limit"]![0]));
  });
  await page.goto("/app/reports?before=251");
  const pages = page.getByRole("navigation", { name: "Pages of the inventory" });
  await expect(pages.getByRole("link")).toHaveText(["Newest reports", "Older reports"]);
  await expect(pages.getByRole("link").first()).toHaveCSS("color", "rgb(242, 163, 58)");
  await expect(pages.getByRole("link").first()).toHaveCSS("font-weight", "600");
  expect((await pages.getByRole("link").first().boundingBox())!.height).toBe(44);
  const older = (await pages.getByRole("link").last().boundingBox())!;
  expect(older.x + older.width).toBe(1360);
  await baseline(page, info, "reports-older-page");
});

test("a reader: no 'Add report', the numbers without their links", async ({ page, api }, info) => {
  await open(page, api, "/app/reports", READER);
  await expect(page.getByRole("banner").getByRole("link", { name: "Add report" })).toHaveCount(0);
  const cards = page.getByRole("region", { name: "Waiting on an operator" }).locator("> *");
  await expect(cards).toHaveCount(4);
  // Drawn as the operator's, and not links.
  await expect(cards.first()).toHaveCSS("background-color", "rgb(22, 27, 34)");
  expect((await cards.first().boundingBox())!.width).toBe(308);
  await baseline(page, info, "reports-reader");
});

for (const [name, slug, answer] of [
  [
    "too many requests",
    "rate",
    () => refuse(429, "rate_limited", "Too many requests.", undefined, { "Retry-After": "20" }),
  ],
  ["service unavailable", "unavailable", () => refuse(503, "unavailable", "The service is unavailable.")],
] as const) {
  test(`the notice: ${name}`, async ({ page, api }, info) => {
    await page.clock.install({ time: START });
    await page.clock.pauseAt(new Date(START.getTime() + 1000));
    await signIn(page, api);
    answerReports(api);
    let refused = false;
    api.answer("get", "/reports", () => (refused ? answer() : AS_DRAWN));
    await page.goto("/app/reports");
    await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(7);
    await expect(page.getByRole("region", { name: "Reports" })).toHaveAttribute("aria-busy", "false");
    refused = true;
    await page.clock.runFor(30_000);
    const notice = page.getByRole("main").getByRole("status").first();
    await expect(notice).toContainText("The page tries again in");
    // As the artboard draws it: over everything, amber, 12 above and below.
    await expect(notice).toHaveCSS("padding", "12px 16px");
    await expect(notice).toHaveCSS("background-color", "rgb(42, 34, 19)");
    await expect(notice).toHaveCSS("border", "1px solid rgb(90, 69, 32)");
    await expect(notice).toHaveCSS("border-radius", "8px");
    await expect(notice.locator("strong")).toHaveCSS("color", "rgb(255, 255, 255)");
    await expect(notice.locator("span").first()).toHaveCSS("color", "rgb(246, 189, 107)");
    const again = notice.getByRole("button", { name: "Try again now" });
    await expect(again).toHaveCSS("border", "1px solid rgb(246, 189, 107)");
    expect((await again.boundingBox())!.height).toBe(44);
    const box = (await notice.boundingBox())!;
    expect(box).toMatchObject({ x: 80, y: 68 + 36, width: 1280, height: 70 });
    // 28 between the notice and the search label.
    const label = (await page.getByRole("main").locator("label").first().boundingBox())!;
    expect(label.y - (box.y + box.height)).toBe(28);
    await baseline(page, info, `reports-notice-${slug}`);
  });
}
