// The look of a report's page against the canvas's ReportDetail artboard:
// a baseline for each of its states, and the computed values and measures
// that must hold, with the controls that write and the pictures of its
// dialogs and forms.
import type { Page } from "@playwright/test";
import { OPERATOR, READER, type CurrentKey } from "./data/keys";
import {
  answerReport,
  B,
  evidence,
  ID,
  latestJob,
  LINKS,
  report,
  unready,
  type Given,
} from "./data/report";
import { cluster } from "./data/reports";
import { expect, refuse, signIn, test } from "./fixtures";
import type { Api } from "./support/api";
import { baseline, expectCanvasBasics, expectPrimary } from "./support/look";

const ADDRESS = `/app/reports/${ID}`;
const START = new Date("2026-11-13T10:00:00Z");

async function open(
  page: Page,
  api: Api,
  given: Given & { who?: CurrentKey; address?: string } = {},
) {
  // A job under way would be followed: the clock is stopped for every picture.
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await signIn(page, api, given.who ?? OPERATOR);
  answerReport(api, given);
  await page.goto(given.address ?? ADDRESS);
  await expect(page.locator("main h1")).toBeVisible();
}

/** Lets what opened finish opening, and takes the focus ring out of the picture. */
async function rest(page: Page) {
  await page.clock.runFor(1000);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

const cards = (page: Page) => page.locator('section[aria-label="Behaviors"] > button');
const panel = (page: Page) => page.getByRole("dialog", { name: /^Behavior B\d+ · / });
const details = (page: Page) => page.getByRole("dialog", { name: "Report details" });
const MONO = /^"?JetBrains Mono"?,/;
const MUTED = "rgb(169, 178, 191)";
const ACCENT = "rgb(242, 163, 58)";
const LINE = "rgb(38, 45, 56)";

test("the evidence as drawn: its measures, its type and its colours", async ({ page, api }, info) => {
  await open(page, api);
  await expect(cards(page)).toHaveCount(5);
  await expectCanvasBasics(page);
  const main = page.getByRole("main");

  // The page: 880 wide between its gutters, 16 under the header, 20 between its regions.
  await expect(main).toHaveCSS("padding", "16px 24px 64px");
  await expect(main).toHaveCSS("row-gap", "20px");
  expect((await main.boundingBox())!.width).toBe(928);
  const back = main.getByRole("link", { name: "← Reports" });
  await expect(back).toHaveCSS("font-size", "13px");
  expect((await back.boundingBox())!).toMatchObject({ x: 280, height: 44 });

  // The title, the line under it, the chip and the score.
  const title = main.getByRole("heading", { level: 1 });
  await expect(title).toHaveCSS("font-size", "30px");
  await expect(title).toHaveCSS("font-weight", "600");
  await expect(title).toHaveCSS("letter-spacing", "-0.45px");
  await expect(title).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(main.locator("h1 + p")).toHaveCSS("color", MUTED);
  const quality = main.getByText("quality 0.91", { exact: true });
  await expect(quality).toHaveCSS("font-family", MONO);
  await expect(quality).toHaveCSS("font-size", "12px");
  await expect(quality).toHaveCSS("color", "rgb(201, 209, 219)");
  // "Report details", "Link to campaign" and "⋯": 44 high, at the right edge, 10 apart.
  const report = (await main.getByRole("button", { name: "Report details" }).boundingBox())!;
  const link = main.getByRole("button", { name: "Link to campaign" });
  const linkBox = (await link.boundingBox())!;
  const more = (await main.getByRole("button", { name: "More actions" }).boundingBox())!;
  expect(report.height).toBe(44);
  expect(more).toMatchObject({ width: 44, height: 44 });
  expect(more.x + more.width).toBe(1160);
  expect(Math.round(more.x - (linkBox.x + linkBox.width))).toBe(10);
  expect(Math.round(linkBox.x - (report.x + report.width))).toBe(10);
  // The primary button: on the accent, semibold, 16 from its edges.
  await expectPrimary(link);
  await expect(link).toHaveCSS("padding", "0px 16px");
  await expect(link).toHaveCSS("font-weight", "600");
  await expect(link).toHaveCSS("color", "rgb(20, 16, 10)");

  // The tabs: the current one white, semibold, over the accent.
  const tabs = page.getByRole("navigation", { name: "Report sections" });
  await expect(tabs).toHaveCSS("border-bottom", `1px solid ${LINE}`);
  const current = tabs.getByRole("link", { name: "Behaviors 31" });
  await expect(current).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(current).toHaveCSS("font-weight", "600");
  await expect(current).toHaveCSS("border-bottom", `2px solid ${ACCENT}`);
  await expect(current).toHaveCSS("padding", "12px 14px");
  await expect(current.locator("span")).toHaveCSS("font-family", MONO);
  await expect(current.locator("span")).toHaveCSS("font-weight", "400");
  await expect(current.locator("span")).toHaveCSS("color", MUTED);
  await expect(tabs.getByRole("link", { name: "Full text" })).toHaveCSS("color", MUTED);
  await expect(tabs.getByRole("link", { name: "Full text" })).toHaveCSS("font-weight", "400");

  // The filter: pills 44 high, the chosen one in the accent.
  const all = page.getByRole("button", { name: "All", exact: true });
  await expect(all).toHaveCSS("border", `1px solid ${ACCENT}`);
  await expect(all).toHaveCSS("border-radius", "22px");
  await expect(all).toHaveCSS("color", ACCENT);
  await expect(all).toHaveCSS("font-size", "13px");
  expect((await all.boundingBox())!.height).toBe(44);
  await expect(page.getByRole("button", { name: "Inferred", exact: true })).toHaveCSS(
    "border",
    "1px solid rgb(58, 67, 82)",
  );

  // The line on what is checked.
  const caveat = main.locator("p").filter({ hasText: "untrusted report" });
  await expect(caveat).toHaveCSS("padding", "10px 14px");
  await expect(caveat).toHaveCSS("border", `1px solid ${LINE}`);
  await expect(caveat).toHaveCSS("font-size", "13px");
  await expect(caveat).toHaveCSS("color", MUTED);

  // A card.
  const card = cards(page).first();
  await expect(card).toHaveCSS("padding", "16px 18px");
  await expect(card).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(card).toHaveCSS("border", `1px solid ${LINE}`);
  await expect(card).toHaveCSS("border-radius", "8px");
  await expect(card).toHaveCSS("row-gap", "10px");
  await expect(card.locator("> span").first()).toHaveCSS("font-size", "15px");
  await expect(card.locator("> span").first()).toHaveCSS("color", "rgb(242, 244, 247)");
  const chip = card.getByText("T1078", { exact: true });
  await expect(chip).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(chip).toHaveCSS("color", "rgb(246, 189, 107)");
  await expect(chip).toHaveCSS("padding", "3px 8px");
  await expect(chip).toHaveCSS("font-family", MONO);
  await expect(card.getByText("evidence →")).toHaveCSS("color", ACCENT);
  const second = (await cards(page).nth(1).boundingBox())!;
  const first = (await card.boundingBox())!;
  expect(second.y - (first.y + first.height)).toBe(8);
  expect(first).toMatchObject({ x: 280, width: 880 });
  const count = main.locator("section > p");
  await expect(count).toHaveCSS("font-family", MONO);
  await expect(count).toHaveCSS("font-size", "12.5px");

  await rest(page);
  await baseline(page, info, "report-panel-closed");
});

test("a behavior's panel as drawn", async ({ page, api }, info) => {
  await open(page, api, { address: `${ADDRESS}?behavior=${B.thread}` });
  const drawer = panel(page);
  await expect(drawer.getByRole("link", { name: "Open in full text" })).toBeVisible();
  await expect(drawer.locator("figcaption")).toBeVisible();

  // The panel: 600 wide at the right edge, the header's colour, a line at its left.
  expect((await drawer.boundingBox())!).toMatchObject({ x: 840, y: 0, width: 600, height: 900 });
  await expect(drawer).toHaveCSS("background-color", "rgb(18, 22, 28)");
  await expect(drawer).toHaveCSS("border-left", "1px solid rgb(58, 67, 82)");
  const title = drawer.getByText("Behavior B17 · report-supported", { exact: true });
  await expect(title).toHaveCSS("font-family", MONO);
  await expect(title).toHaveCSS("font-size", "12px");
  await expect(title).toHaveCSS("text-transform", "uppercase");
  await expect(title).toHaveCSS("letter-spacing", "0.72px");
  await expect(title).toHaveCSS("color", MUTED);
  const close = (await drawer.getByRole("button", { name: "Close" }).boundingBox())!;
  expect(close).toMatchObject({ width: 44, height: 44 });
  // The statement and the headings.
  await expect(drawer.locator("p").first()).toHaveCSS("font-size", "17px");
  await expect(drawer.locator("p").first()).toHaveCSS("color", "rgb(255, 255, 255)");
  const heading = drawer.getByRole("heading", { level: 2 }).first();
  await expect(heading).toHaveCSS("font-size", "13px");
  await expect(heading).toHaveCSS("font-weight", "600");
  await expect(heading).toHaveCSS("color", "rgb(201, 209, 219)");
  await expect(drawer.locator("code")).toHaveCSS("font-size", "12.5px");
  await expect(drawer.locator("code")).toHaveCSS("background-color", "rgb(14, 17, 22)");
  // A technique: its chip, and its name underlined.
  const name = drawer.getByText("Thread Execution Hijacking", { exact: true });
  await expect(name).toHaveCSS("text-decoration-line", "underline");
  await expect(name).toHaveCSS("text-decoration-color", "rgb(86, 97, 122)");
  expect((await drawer.getByRole("button", { name: /^About T1055/ }).boundingBox())!.height).toBe(44);
  // The source text: numbers in the faint colour, 40 wide, the text in the monospace face.
  const number = drawer.getByText("96", { exact: true });
  await expect(number).toHaveCSS("color", "rgb(139, 149, 163)");
  await expect(number).toHaveCSS("text-align", "right");
  expect((await number.boundingBox())!.width).toBe(40);
  const line = drawer.getByText("agent and suspends its main thread.", { exact: true });
  await expect(line).toHaveCSS("font-family", MONO);
  await expect(line).toHaveCSS("font-size", "12.5px");
  await expect(line).toHaveCSS("line-height", "21.25px");
  // The figure's box.
  const box = drawer.getByRole("link", { name: "Open figure F3" });
  expect((await box.boundingBox())!).toMatchObject({ width: 150, height: 104 });
  await expect(box).toHaveCSS("border", "1px dashed rgb(90, 100, 116)");
  // The foot: its buttons 44 high, the arrows square.
  const next = (await drawer.getByRole("button", { name: "Next behavior" }).boundingBox())!;
  expect(next).toMatchObject({ width: 44, height: 44 });
  expect(next.x + next.width).toBe(1416);
  // The open behavior's card is edged in the accent.
  await expect(page.locator('section[aria-label="Behaviors"] > button[aria-expanded="true"]')).toHaveCSS(
    "border",
    `1px solid ${ACCENT}`,
  );

  await rest(page);
  await baseline(page, info, "report-default");
});

for (const [option, name, behavior] of [
  ["remapped", "report-mappings-remapped", B.package],
  ["no reasons", "report-mappings-no-reasons", B.account],
  ["20.1", "report-mappings-current", B.signing],
] as const) {
  test(`mappings ${option}: a behavior's panel over the page`, async ({ page, api }, info) => {
    await open(page, api, { evidence: evidence(option), address: `${ADDRESS}?behavior=${behavior}` });
    await expect(panel(page).getByRole("link", { name: "Open in full text" })).toBeVisible();
    await rest(page);
    await baseline(page, info, name);
  });
}

test("mappings remapped: the notice, the fourth filter and the cards to check", async ({
  page,
  api,
}, info) => {
  await open(page, api, { evidence: evidence("remapped"), address: `${ADDRESS}?show=check` });
  await expect(cards(page)).toHaveCount(4);
  const check = page.locator("main > [role=status]");
  await expect(check).toHaveCSS("border", "1px solid rgb(90, 69, 32)");
  await expect(check).toHaveCSS("padding", "8px 16px");
  await expect(check.getByRole("link")).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(check.getByRole("link")).toHaveCSS("text-decoration-line", "underline");
  expect((await check.getByRole("link").boundingBox())!.height).toBe(44);
  await rest(page);
  await baseline(page, info, "report-mappings-to-check");
});

for (const [option, name] of [
  ["18.1", "report-details"],
  ["remapped", "report-details-remapped"],
  ["20.1", "report-details-current"],
] as const) {
  test(`the details panel, mappings ${option}`, async ({ page, api }, info) => {
    await open(page, api, {
      evidence: evidence(option),
      address: `${ADDRESS}?panel=details`,
      report:
        option === "remapped"
          ? report({
              campaigns: [
                { id: 3, name: "December 2026 · Remote management tool abuse", status: "planned", behaviors: 0, superseded_behaviors: 0 },
                { id: 1, name: "October 2026 · Ransomware precursor activity", status: "completed", behaviors: 2, superseded_behaviors: 0 },
              ],
            })
          : option === "20.1"
            ? report({ cluster: null, cluster_id: null, tags: [], duplicates: [], quality: 0.6, quality_override: 0.6 })
            : report(),
    });
    const drawer = details(page);
    await expect(drawer.getByRole("heading", { level: 2 })).toHaveCount(5);
    if (option === "18.1") {
      await expect(drawer.getByText(/^Cluster:/)).toContainText("(2 reports)");
      const score = drawer.getByText("0.91", { exact: true });
      await expect(score).toHaveCSS("font-family", MONO);
      await expect(score).toHaveCSS("font-size", "32px");
      await expect(score).toHaveCSS("font-weight", "500");
      await expect(score).toHaveCSS("color", ACCENT);
      const entity = drawer.getByText("actor · Lazarus Group", { exact: true });
      await expect(entity).toHaveCSS("background-color", "rgb(30, 37, 48)");
      await expect(entity).toHaveCSS("padding", "4px 9px");
      await expect(entity).toHaveCSS("font-size", "12px");
      const technique = drawer.getByText("T1027", { exact: true });
      await expect(technique).toHaveCSS("background-color", "rgb(42, 34, 19)");
      const tag = drawer.getByText("sector:software", { exact: true });
      await expect(tag).toHaveCSS("font-family", MONO);
      await expect(tag).toHaveCSS("color", "rgb(201, 209, 219)");
      const record = drawer.getByText(/^report 206 · /);
      await expect(record).toHaveCSS("font-family", MONO);
      await expect(record).toHaveCSS("font-size", "12.5px");
      await expect(record).toHaveCSS("color", MUTED);
    }
    await rest(page);
    await baseline(page, info, name);
  });
}

test("the technique panel as drawn", async ({ page, api }, info) => {
  await open(page, api, { address: `${ADDRESS}?behavior=${B.thread}` });
  await panel(page).getByRole("button", { name: /^About T1055/ }).click();
  const dialog = page.getByRole("dialog", { name: "Thread Execution Hijacking", exact: true });
  await expect(dialog.getByRole("link")).toHaveCount(3);
  expect((await dialog.boundingBox())!).toMatchObject({ x: 420, width: 600 });
  await expect(dialog).toHaveCSS("padding", "24px");
  await expect(dialog).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(dialog.getByRole("heading", { level: 2 })).toHaveCSS("font-size", "18px");
  const chip = dialog.locator("div > span").first();
  await expect(chip).toHaveCSS("font-size", "13px");
  await expect(chip).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(dialog.locator("dt").first()).toHaveCSS("color", MUTED);
  await expect(dialog.locator("dd").first()).toHaveCSS("font-size", "13px");
  const row = dialog.getByRole("link").first();
  await expect(row).toHaveCSS("border-top", `1px solid ${LINE}`);
  await expect(row).toHaveCSS("color", "rgb(242, 244, 247)");
  expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // The page and the panel behind it are dimmed, as drawn.
  await expect(page.locator('[role="presentation"]').last()).toHaveCSS(
    "background-color",
    "rgba(5, 7, 10, 0.72)",
  );
  await rest(page);
  await baseline(page, info, "report-technique", { window: true });
});

test("the procedures of a behavior as drawn", async ({ page, api }, info) => {
  await open(page, api, { address: `${ADDRESS}?behavior=${B.thread}` });
  await panel(page).getByRole("button", { name: "Link procedure" }).click();
  const dialog = page.getByRole("dialog", { name: "Procedures for behavior B17" });
  await expect(dialog.getByRole("listitem")).toHaveCount(2);
  expect((await dialog.boundingBox())!.width).toBe(600);
  // "Link" on each row, 44 high; the form under the list in its own box.
  const linkButton = dialog.getByRole("listitem").first().getByRole("button", { name: "Link" });
  expect((await linkButton.boundingBox())!.height).toBe(44);
  await expect(linkButton).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
  const form = dialog.locator("form");
  await expect(form).toHaveCSS("padding", "14px");
  await expect(form).toHaveCSS("border", `1px solid ${LINE}`);
  await expect(form.getByRole("heading", { level: 3 })).toHaveCSS("font-size", "13px");
  expect((await form.getByRole("textbox", { name: "Platform, optional" }).boundingBox())!.width).toBe(220);
  expect((await form.getByRole("textbox", { name: "Name" }).boundingBox())!.height).toBe(44);
  const name = dialog.getByText("Sample procedure one for T1055.003", { exact: true });
  await expect(name).toHaveCSS("font-weight", "500");
  await expect(name).toHaveCSS("color", "rgb(242, 244, 247)");
  await expect(dialog.getByRole("listitem").first()).toHaveCSS("border-top", `1px solid ${LINE}`);
  await expectPrimary(dialog.getByRole("button", { name: "Done" }));
  await rest(page);
  await baseline(page, info, "report-procedures", { window: true });
});

test("the menu, open", async ({ page, api }, info) => {
  await open(page, api);
  await expect(cards(page)).toHaveCount(5);
  await page.getByRole("button", { name: "More actions" }).click();
  await page.clock.runFor(500);
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveCount(7);
  // The item that deletes: red, under a rule.
  const last = menu.getByRole("menuitem", { name: "Delete report" });
  await expect(last).toHaveCSS("color", "rgb(255, 163, 163)");
  await expect(last).toHaveCSS("border-top", "1px solid rgb(58, 67, 82)");
  const box = (await menu.boundingBox())!;
  // 240 for the items, inside the padding and the border.
  expect(box.width).toBe(254);
  expect((await menu.getByRole("menuitem").first().boundingBox())!.width).toBe(240);
  // Under the button, 8 below it, their right edges together.
  const button = (await page.locator('button[aria-label="More actions"]').boundingBox())!;
  expect(Math.round(box.x + box.width)).toBe(button.x + button.width);
  expect(Math.round(box.y - (button.y + button.height))).toBe(8);
  await expect(menu).toHaveCSS("background-color", "rgb(27, 33, 43)");
  expect((await menu.getByRole("menuitem").first().boundingBox())!.height).toBe(44);
  await page.mouse.move(0, 0);
  await baseline(page, info, "report-menu", { window: true });
});

for (const [name, job] of [
  ["report-job-mapping-queued", latestJob(433, "technique_mapping", "queued")],
  ["report-job-extraction-running", latestJob(435, "extraction", "running")],
  ["report-job-failed", latestJob(880, "technique_mapping", "failed", "The model gave no usable answer.")],
  ["report-job-cancelled", latestJob(881, "extraction", "cancelled")],
] as const) {
  test(`the notice of a job: ${name}`, async ({ page, api }, info) => {
    await open(page, api, { report: report({ latest_job: job }) });
    await expect(cards(page)).toHaveCount(5);
    const notice = page.locator("main > [role=status]");
    await expect(notice).toHaveCSS("border-radius", "8px");
    expect((await notice.getByRole("link", { name: "Open the job" }).boundingBox())!.height).toBe(44);
    await rest(page);
    await baseline(page, info, name);
  });
}

test("a report with no evidence yet, for an operator", async ({ page, api }, info) => {
  await open(page, api, {
    report: unready("awaiting_review", { latest_job: latestJob(860, "ingest", "succeeded") }),
  });
  await expect(page.getByRole("main").getByText("No evidence yet")).toBeVisible();
  await rest(page);
  await baseline(page, info, "report-no-evidence");
});

test("a reader's report: a job under way, and nothing an operator's key is needed for", async ({
  page,
  api,
}, info) => {
  await open(page, api, {
    who: READER,
    evidence: evidence("remapped"),
    report: report({ latest_job: latestJob(435, "extraction", "running") }),
  });
  await expect(cards(page)).toHaveCount(5);
  await rest(page);
  await baseline(page, info, "report-reader");
});

test("a report that was not found, and evidence that cannot be read", async ({ page, api }, info) => {
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}", () => refuse(404, "not_found", "Report not found."));
  await page.goto(ADDRESS);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Report ${ID} was not found`);
  await rest(page);
  await baseline(page, info, "report-not-found");

  api.answer("get", "/reports/{report_id}", report());
  api.answer("get", "/reports/{report_id}/evidence", () =>
    refuse(503, "unavailable", "The service is temporarily unavailable."),
  );
  await page.reload();
  await expect(page.getByRole("main").getByRole("button", { name: "Try again now" })).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await baseline(page, info, "report-evidence-failing");
});

test("the Full text tab's shell: wider, around the tab", async ({ page, api }, info) => {
  await open(page, api, { address: `${ADDRESS}/text` });
  const main = page.getByRole("main");
  await expect(main.getByRole("region", { name: "Confirmed text" })).toBeVisible();
  await expect(main.locator("[data-picture=shown]")).toHaveCount(1);
  // 1080 wide between its gutters, as ReportText and ReportFigures draw it.
  expect((await main.boundingBox())!.width).toBe(1128);
  await expect(page.getByRole("navigation", { name: "Report sections" }).getByRole("link", { name: "Full text" })).toHaveCSS(
    "border-bottom",
    `2px solid ${ACCENT}`,
  );
  await rest(page);
  // What the window shows: the tab's own pictures are report.tabs.look.spec.ts's.
  await baseline(page, info, "report-text-shell", { window: true });
});

// What changes the report: its dialogs and forms, as drawn.

const SECONDARY = "rgb(201, 209, 219)";
const AMBER = "rgb(246, 189, 107)";
const CONTROL_LINE = "1px solid rgb(58, 67, 82)";

async function fromMenu(page: Page, name: string) {
  await page.getByRole("button", { name: "More actions" }).click();
  await page.clock.runFor(500);
  await page.getByRole("menuitem", { name, exact: true }).click();
  await page.clock.runFor(500);
}

for (const [name, links] of [
  ["report-campaigns-open", []],
  ["report-campaigns-links", LINKS],
] as const) {
  test(`the campaigns dialog as drawn: ${name}`, async ({ page, api }, info) => {
    await open(page, api, { report: report({ campaigns: [...links] }) });
    await expect(cards(page)).toHaveCount(5);
    await page
      .getByRole("button", { name: links.length > 0 ? "Campaigns · 2" : "Link to campaign" })
      .click();
    await page.clock.runFor(500);
    const dialog = page.getByRole("dialog", { name: "Campaigns for this report" });
    await expect(dialog.getByRole("button", { name: /^Link to / }).first()).toBeVisible();
    // 640 wide, 24 inside, 16 between its parts.
    expect((await dialog.boundingBox())!.width).toBe(640);
    await expect(dialog).toHaveCSS("padding", "24px");
    await expect(dialog).toHaveCSS("row-gap", "16px");
    await expect(dialog.getByRole("heading", { level: 2 })).toHaveCSS("font-size", "18px");
    // The heading over a group: small, monospace, upper case.
    const over = dialog.getByText("Planned and active campaigns", { exact: true });
    await expect(over).toHaveCSS("font-family", MONO);
    await expect(over).toHaveCSS("font-size", "12px");
    await expect(over).toHaveCSS("text-transform", "uppercase");
    await expect(over).toHaveCSS("letter-spacing", "0.48px");
    await expect(over).toHaveCSS("color", MUTED);
    // A campaign to link: its row, its chip, and "Link" edged in the accent.
    const row = dialog.locator("div").filter({ has: page.locator("> button[aria-label^='Link to ']") }).first();
    await expect(row).toHaveCSS("padding", "10px 14px");
    await expect(row).toHaveCSS("border", `1px solid ${LINE}`);
    await expect(row).toHaveCSS("background-color", "rgb(14, 17, 22)");
    const chip = row.getByText(/^(planned|active)$/);
    await expect(chip).toHaveCSS("padding", "2px 8px");
    await expect(chip).toHaveCSS("font-weight", "400");
    const link = row.getByRole("button");
    await expect(link).toHaveCSS("border", `1px solid ${ACCENT}`);
    await expect(link).toHaveCSS("color", ACCENT);
    await expect(link).toHaveCSS("padding", "0px 20px");
    expect((await link.boundingBox())!.height).toBe(44);
    const past = dialog.getByRole("button", { name: /^Show completed and cancelled campaigns/ });
    await expect(past).toHaveCSS("color", ACCENT);
    await expect(past).toHaveCSS("font-size", "13px");
    // The foot under its rule: the way to Campaigns, and "Done" on the accent, 22 from its edges.
    const done = dialog.getByRole("button", { name: "Done" });
    await expectPrimary(done);
    await expect(done).toHaveCSS("padding", "0px 22px");
    await expect(dialog.locator("> div").last()).toHaveCSS("border-top", `1px solid ${LINE}`);
    if (links.length > 0) {
      const linked = dialog.locator("div").filter({ has: page.locator("> div > span > a") });
      await expect(linked).toHaveCount(2);
      await expect(linked.first().getByRole("link")).toHaveCSS("font-weight", "600");
      const unlink = linked.first().getByRole("button", { name: "Unlink" });
      await expect(unlink).toHaveCSS("border", CONTROL_LINE);
      expect((await unlink.boundingBox())!.height).toBe(44);
    }
    await rest(page);
    await baseline(page, info, name, { window: true });
  });
}

test("the campaigns dialog: an unlink asked about, and the line after a link", async ({ page, api }, info) => {
  await open(page, api, { report: report({ campaigns: [...LINKS] }) });
  api.answer("put", "/campaigns/{campaign_id}/reports/{report_id}", { campaign_id: 5, report_id: ID, linked: true });
  await page.getByRole("button", { name: "Campaigns · 2" }).click();
  await page.clock.runFor(500);
  const dialog = page.getByRole("dialog", { name: "Campaigns for this report" });
  api.answer("get", "/reports/{report_id}", report({ campaigns: [LINKS[0]!, { ...LINKS[1]!, id: 5, name: "November 2026 · Mail tenant takeover", status: "active", behaviors: 0 }, LINKS[1]!] }));
  await dialog.getByRole("button", { name: /^Link to November/ }).click();
  const note = dialog.getByRole("status");
  await expect(note).toHaveCSS("background-color", "rgb(18, 48, 31)");
  await expect(note).toHaveCSS("border", "1px solid rgb(31, 82, 55)");
  await expect(note).toHaveCSS("color", "rgb(127, 214, 168)");
  await expect(note).toHaveCSS("padding", "10px 14px");
  await expect(note.getByRole("link")).toHaveCSS("color", "rgb(255, 255, 255)");
  const october = dialog.locator("div").filter({ has: page.locator("> div > span > a") }).last();
  await october.getByRole("button", { name: "Unlink" }).click();
  const asking = october.getByRole("alert");
  await expect(october).toHaveCSS("border", `1px solid ${AMBER}`);
  await expect(asking).toHaveCSS("border-top", `1px solid ${LINE}`);
  await expect(asking.locator("span")).toHaveCSS("color", AMBER);
  const sure = asking.getByRole("button", { name: "Unlink report" });
  await expect(sure).toHaveCSS("border", "1px solid rgb(255, 154, 143)");
  await expect(sure).toHaveCSS("color", "rgb(255, 154, 143)");
  await expect(sure).toHaveCSS("font-weight", "600");
  await expect(asking.getByRole("button", { name: "Keep linked" })).toHaveCSS("border-top-width", "0px");
  await rest(page);
  await baseline(page, info, "report-campaigns-unlinking", { window: true });
});

for (const [name, job] of [
  ["report-mapping-dialog", null],
  ["report-mapping-busy", latestJob(433, "technique_mapping", "queued")],
] as const) {
  test(`the mapping dialog as drawn: ${name}`, async ({ page, api }, info) => {
    await open(page, api, job === null ? {} : { report: report({ latest_job: job }) });
    await expect(cards(page)).toHaveCount(5);
    await fromMenu(page, "Re-run technique mapping");
    const dialog = page.getByRole("dialog", { name: "Re-run technique mapping" });
    expect((await dialog.boundingBox())!.width).toBe(600);
    const facts = dialog.locator("dl");
    await expect(facts).toHaveCSS("padding", "12px 14px");
    await expect(facts).toHaveCSS("border", `1px solid ${LINE}`);
    await expect(facts).toHaveCSS("background-color", "rgb(14, 17, 22)");
    await expect(facts.locator("dt").first()).toHaveCSS("color", MUTED);
    expect((await facts.locator("dt").first().boundingBox())!.width).toBe(130);
    await expect(facts.locator("dd").first()).toHaveCSS("font-family", MONO);
    await expect(facts.locator("dd").first()).toHaveCSS("font-size", "13px");
    await expect(facts.locator("dd").first()).toHaveCSS("color", "rgb(255, 255, 255)");
    await expect(facts.locator("dd").last()).toHaveCSS("color", "rgb(230, 233, 238)");
    await expect(dialog.getByText("What the run does", { exact: true })).toHaveCSS("text-transform", "uppercase");
    await expect(dialog.locator("ul")).toHaveCSS("padding-left", "20px");
    await expect(dialog.locator("ul")).toHaveCSS("color", SECONDARY);
    await expect(dialog.locator("> div").last()).toHaveCSS("border-top", `1px solid ${LINE}`);
    if (job === null) {
      await expectPrimary(dialog.getByRole("button", { name: "Queue mapping run" }));
      await expect(dialog.getByRole("button", { name: "Queue mapping run" })).toHaveCSS("padding", "0px 20px");
    } else {
      const busy = dialog.getByRole("alert");
      await expect(busy).toHaveCSS("padding", "8px 14px");
      await expect(busy).toHaveCSS("border", "1px solid rgb(90, 69, 32)");
      await expect(busy).toHaveCSS("background-color", "rgb(42, 34, 19)");
      await expect(busy.getByRole("link")).toHaveCSS("color", "rgb(255, 255, 255)");
      expect((await busy.getByRole("link").boundingBox())!.height).toBe(44);
    }
    await rest(page);
    await baseline(page, info, name, { window: true });
  });
}

test("'Edit report details' as drawn", async ({ page, api }, info) => {
  await open(page, api);
  await expect(cards(page)).toHaveCount(5);
  await fromMenu(page, "Edit metadata");
  const dialog = page.getByRole("dialog", { name: "Edit report details" });
  expect((await dialog.boundingBox())!.width).toBe(560);
  await expect(dialog.locator("p")).toHaveCSS("color", SECONDARY);
  const field = dialog.getByRole("textbox", { name: "Title" });
  expect((await field.boundingBox())!).toMatchObject({ width: 510, height: 44 });
  await expect(field).toHaveCSS("border", CONTROL_LINE);
  await expect(field).toHaveCSS("background-color", "rgb(14, 17, 22)");
  await expect(field).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(dialog.getByText("Title", { exact: true })).toHaveCSS("font-size", "13px");
  await expect(dialog.getByText("Title", { exact: true })).toHaveCSS("color", SECONDARY);
  expect((await dialog.getByLabel("Published on").boundingBox())!.width).toBe(220);
  const save = dialog.getByRole("button", { name: "Save" });
  await expectPrimary(save);
  await expect(save).toHaveCSS("padding", "0px 20px");
  const cancel = (await dialog.getByRole("button", { name: "Cancel" }).boundingBox())!;
  const saveBox = (await save.boundingBox())!;
  expect(saveBox.x - (cancel.x + cancel.width)).toBe(8);
  await rest(page);
  await baseline(page, info, "report-edit", { window: true });
});

test("'Delete this report?' as drawn", async ({ page, api }, info) => {
  await open(page, api);
  await expect(cards(page)).toHaveCount(5);
  await fromMenu(page, "Delete report");
  const dialog = page.getByRole("dialog", { name: "Delete this report?" });
  expect((await dialog.boundingBox())!.width).toBe(560);
  await expect(dialog.locator("ul")).toHaveCSS("padding-left", "18px");
  await expect(dialog.locator("ul")).toHaveCSS("row-gap", "6px");
  await expect(dialog.locator("ul")).toHaveCSS("color", SECONDARY);
  const button = dialog.getByRole("button", { name: "Delete report" });
  await expect(button).toHaveCSS("border", "1px solid rgb(255, 154, 143)");
  await expect(button).toHaveCSS("color", "rgb(255, 154, 143)");
  await expect(button).toHaveCSS("font-weight", "600");
  await expect(button).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  expect((await button.boundingBox())!.height).toBe(44);
  await rest(page);
  await baseline(page, info, "report-delete", { window: true });
});

test("'Re-run extraction' as drawn", async ({ page, api }, info) => {
  await open(page, api);
  await expect(cards(page)).toHaveCount(5);
  await fromMenu(page, "Re-run extraction");
  const dialog = page.getByRole("dialog", { name: "Re-run extraction" });
  expect((await dialog.boundingBox())!.width).toBe(600);
  await expect(dialog.getByRole("listitem")).toHaveCount(5);
  await expectPrimary(dialog.getByRole("button", { name: "Queue extraction" }));
  await rest(page);
  await baseline(page, info, "report-extraction", { window: true });
});

test("the forms of the details panel as drawn: the override, the cluster picker and a tag refused", async ({
  page,
  api,
}, info) => {
  await open(page, api, {
    address: `${ADDRESS}?panel=details`,
    clusters: [
      cluster(3, "Hypervisor ransomware, autumn 2026", 0),
      cluster(2, "Mail tenant consent phishing", 2),
      cluster(1, "Build pipeline intrusions", 3),
    ],
  });
  const drawer = details(page);
  // "Override score": accent text, no border; its form on one line.
  const override = drawer.getByRole("button", { name: "Override score" });
  await expect(override).toHaveCSS("color", ACCENT);
  await expect(override).toHaveCSS("border-top-width", "0px");
  await expect(override).toHaveCSS("padding", "0px");
  expect(Math.round((await override.boundingBox())!.height)).toBe(44);
  await override.click();
  const score = drawer.getByRole("spinbutton", { name: "Score, 0 to 1" });
  expect((await score.boundingBox())!).toMatchObject({ width: 140, height: 44 });
  await expect(score).toHaveCSS("border", CONTROL_LINE);
  const save = (await drawer.getByRole("button", { name: "Save" }).boundingBox())!;
  const scoreBox = (await score.boundingBox())!;
  expect(save.x - (scoreBox.x + scoreBox.width)).toBe(8);
  expect(save.y + save.height).toBe(scoreBox.y + scoreBox.height);
  await rest(page);
  await baseline(page, info, "report-details-override");

  // The cluster picker.
  await drawer.getByRole("button", { name: "Change cluster" }).click();
  const group = drawer.getByRole("group", { name: "Cluster for this report" });
  await expect(group.getByRole("button")).toHaveCount(4);
  await expect(group).toHaveCSS("padding", "12px 14px");
  await expect(group).toHaveCSS("border", `1px solid ${LINE}`);
  await expect(group).toHaveCSS("background-color", "rgb(14, 17, 22)");
  await expect(group).toHaveCSS("row-gap", "6px");
  const option = group.getByRole("button").first();
  await expect(option).toHaveCSS("padding", "6px 12px");
  await expect(option).toHaveCSS("border", CONTROL_LINE);
  expect((await option.boundingBox())!.height).toBe(44);
  await expect(option.locator("span").first()).toHaveCSS("font-weight", "500");
  await expect(option.locator("span").last()).toHaveCSS("font-family", MONO);
  await expect(group.getByRole("button", { pressed: true })).toHaveCSS("border", `1px solid ${ACCENT}`);

  // A tag with its "Remove", and the form with a refusal.
  const remove = drawer.getByRole("button", { name: "Remove tag priority:high" });
  await expect(remove).toHaveCSS("border-left", CONTROL_LINE);
  await expect(remove).toHaveCSS("color", MUTED);
  await expect(remove).toHaveCSS("font-size", "13px");
  await expect(remove).toHaveCSS("font-family", /^"?Inter"?,/);
  await expect(remove).toHaveCSS("padding", "0px 10px");
  expect((await remove.boundingBox())!.height).toBe(44);
  await drawer.getByRole("button", { name: "Add tag" }).click();
  const form = drawer.locator("form").last();
  await expect(form).toHaveCSS("padding", "12px 14px");
  await expect(form).toHaveCSS("row-gap", "10px");
  const key = form.getByRole("textbox", { name: "Key" });
  await expect(key).toHaveCSS("font-family", MONO);
  await expect(key).toHaveCSS("font-size", "13px");
  expect((await key.boundingBox())!.height).toBe(44);
  await key.fill("Campaign");
  await form.getByRole("button", { name: "Add tag" }).click();
  await expect(form.getByRole("alert")).toHaveCSS("font-size", "13px");
  await expectPrimary(form.getByRole("button", { name: "Add tag" }));
  await expect(form.getByRole("button", { name: "Add tag" })).toHaveCSS("padding", "0px 16px");
  await rest(page);
  await baseline(page, info, "report-details-forms");
});

test("a flagged mapping's box and the foot of a behavior's panel, for an operator", async ({ page, api }) => {
  await open(page, api, { evidence: evidence("remapped"), address: `${ADDRESS}?behavior=${B.account}` });
  const drawer = panel(page);
  const box = drawer.getByRole("note");
  await expect(box).toHaveCSS("padding", "10px 14px");
  await expect(box).toHaveCSS("column-gap", "12px");
  const checked = box.getByRole("button", { name: "Mark as checked" });
  await expectPrimary(checked);
  await expect(checked).toHaveCSS("padding", "0px 16px");
  await expect(box.getByRole("button", { name: "Re-run technique mapping" })).toHaveCSS("border", CONTROL_LINE);
  const mark = drawer.getByRole("button", { name: "Remove verified mark" });
  await expectPrimary(mark);
  await expect(mark).toHaveCSS("padding", "0px 16px");
  const procedures = (await drawer.getByRole("button", { name: "Link procedure" }).boundingBox())!;
  const markBox = (await mark.boundingBox())!;
  expect(procedures.x - (markBox.x + markBox.width)).toBe(8);
  expect(markBox.x).toBe(865);
  // The notice's button, in amber.
  await page.keyboard.press("Escape");
  await page.clock.runFor(500);
  const rerun = page.locator("main > [role=status]").getByRole("button", { name: "Re-run technique mapping" });
  await expect(rerun).toHaveCSS("border", `1px solid ${AMBER}`);
  await expect(rerun).toHaveCSS("color", AMBER);
  await expect(rerun).toHaveCSS("font-weight", "600");
  await expect(rerun).toHaveCSS("padding", "0px 16px");
  expect((await rerun.boundingBox())!.height).toBe(44);
});
