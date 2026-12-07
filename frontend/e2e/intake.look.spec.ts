// The look of Add a report and of the review queue against the canvas's
// AddReport and ReviewQueue artboards: a baseline for
// each state, and the computed values and measures that must hold.
import type { Locator, Page } from "@playwright/test";
import { AS_DRAWN, NOW, submission } from "./data/intake";
import { job } from "./data/jobs";
import { SUBMITTER } from "./data/keys";
import {
  answerQueue,
  COUNTS,
  decided,
  detail,
  DRAWN,
  EMPTY_COUNTS,
  FAILED_REPORT,
  FOUND,
  type Mention,
} from "./data/queue";
import { expect, refuse, reply, signIn, test } from "./fixtures";
import type { Api } from "./support/api";
import { baseline, expectCanvasBasics, expectPrimary } from "./support/look";
import {
  acts,
  button,
  chip,
  chips,
  choice,
  decidedChip,
  failedRows,
  nameRow,
  nameRows,
  open as openQueue,
  others,
  section,
  toggle,
  until,
  waitingRows,
} from "./support/queuePage";

const LINK = "https://example.invalid/reports/edr-killers";

async function openAdd(page: Page, api: Api, who = undefined as typeof SUBMITTER | undefined) {
  await page.clock.setFixedTime(NOW);
  await signIn(page, api, who);
  api.answer("get", "/reports", AS_DRAWN);
  await page.goto("/app/reports/new");
  await expect(page.getByRole("region", { name: "Added recently" }).locator("div[aria-busy] > div")).toHaveCount(3);
}

/** The focus ring is not part of a state's picture. */
async function rest(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

const box = async (locator: Locator) => (await locator.first().boundingBox())!;
const form = (page: Page) => page.locator('form[aria-label="New report"]');

// The queue as the artboard draws it: its four names and no more.
const DRAWN_QUEUE = { names: DRAWN, counts: { ...COUNTS, unresolved_mentions: 4 } };

test("Add a report as drawn: its measures, its type and its colours", async ({ page, api }, info) => {
  await openAdd(page, api);
  await expectCanvasBasics(page);
  const main = page.getByRole("main");

  // The page: 920 wide between its gutters, 20 under the header, 18 between its parts.
  await expect(main).toHaveCSS("padding", "20px 24px 56px");
  await expect(main).toHaveCSS("row-gap", "18px");
  const mainBox = await box(main);
  expect(mainBox.width).toBe(968);
  expect(mainBox.x).toBe(236);
  const back = main.getByRole("link", { name: "← Reports" });
  expect(await box(back)).toMatchObject({ x: 260, y: 68 + 20, height: 44 });
  await expect(back).toHaveCSS("color", "rgb(242, 163, 58)");
  const title = main.locator("h1");
  await expect(title).toHaveCSS("font-size", "24px");
  await expect(title).toHaveCSS("font-weight", "600");
  await expect(title).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(main.locator("h1 + p")).toHaveCSS("color", "rgb(169, 178, 191)");
  await expect(main.locator("h1 + p")).toHaveCSS("margin-top", "4px");

  // The form's panel.
  const panel = form(page);
  await expect(panel).toHaveCSS("padding", "24px");
  await expect(panel).toHaveCSS("row-gap", "20px");
  await expect(panel).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(panel).toHaveCSS("border", "1px solid rgb(38, 45, 56)");
  await expect(panel).toHaveCSS("border-radius", "8px");
  expect((await box(panel)).width).toBe(920);
  // "Source": two halves in a well, the one chosen raised.
  const group = panel.getByRole("group", { name: "Source" });
  await expect(group).toHaveCSS("padding", "4px");
  await expect(group).toHaveCSS("border-radius", "10px");
  await expect(group).toHaveCSS("background-color", "rgb(14, 17, 22)");
  const on = group.getByRole("button", { name: "From a link" });
  const off = group.getByRole("button", { name: "Upload a file" });
  await expect(on).toHaveCSS("background-color", "rgb(43, 50, 61)");
  await expect(on).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(on).toHaveCSS("border-radius", "7px");
  await expect(on).toHaveCSS("font-weight", "600");
  await expect(off).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(off).toHaveCSS("color", "rgb(169, 178, 191)");
  expect((await box(on)).height).toBe(44);
  expect((await box(on)).width).toBe((await box(off)).width);
  // The link's field.
  const link = page.getByRole("textbox", { name: "Report link" });
  expect((await box(link)).height).toBe(52);
  await expect(link).toHaveCSS("font-size", "16px");
  await expect(link).toHaveCSS("padding", "0px 16px");
  await expect(link).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
  await expect(link).toHaveCSS("background-color", "rgb(14, 17, 22)");
  const label = panel.locator("label").first();
  await expect(label).toHaveCSS("font-weight", "500");
  await expect(label).toHaveCSS("color", "rgb(255, 255, 255)");
  // The placeholder's colour is the artboard's own.
  expect(await link.evaluate((input) => getComputedStyle(input, "::placeholder").color)).toBe(
    "rgb(136, 146, 160)",
  );
  // The details.
  const legend = panel.locator("legend");
  await expect(legend).toHaveCSS("font-weight", "500");
  await expect(legend.locator("span")).toHaveCSS("color", "rgb(169, 178, 191)");
  const titleField = page.getByRole("textbox", { name: "Title" });
  expect((await box(titleField)).height).toBe(44);
  await expect(titleField).toHaveCSS("padding", "0px 14px");
  await expect(panel.locator("fieldset label").first()).toHaveCSS("font-size", "13px");
  await expect(panel.locator("fieldset label").first()).toHaveCSS("color", "rgb(201, 209, 219)");
  const publisher = await box(page.getByRole("textbox", { name: "Publisher" }));
  const published = await box(page.getByLabel("Published on"));
  expect(publisher.y).toBe(published.y);
  expect(published.x - (publisher.x + publisher.width)).toBe(14);
  expect(Math.round(publisher.width)).toBeGreaterThan(Math.round(published.width));
  expect(published.x + published.width).toBe(260 + 920 - 25);
  // The foot: "Cancel" and the primary button at the right.
  const addButton = page.getByRole("button", { name: "Add report" });
  await expectPrimary(addButton);
  await expect(addButton).toHaveCSS("padding", "0px 22px");
  await expect(addButton).toHaveCSS("font-weight", "600");
  await expect(addButton).toHaveCSS("color", "rgb(20, 16, 10)");
  const addBox = await box(addButton);
  expect(addBox.height).toBe(44);
  expect(addBox.x + addBox.width).toBe(260 + 920 - 25);
  const cancel = panel.getByRole("link", { name: "Cancel" });
  await expect(cancel).toHaveCSS("color", "rgb(230, 233, 238)");
  expect(addBox.x - ((await box(cancel)).x + (await box(cancel)).width)).toBe(8);

  // "What happens next": five steps side by side, "you" in the accent.
  const next = page.getByRole("region", { name: "What happens next" });
  await expect(next).toHaveCSS("padding", "16px 20px 18px");
  await expect(next).toHaveCSS("background-color", "rgb(18, 22, 28)");
  const steps = next.getByRole("listitem");
  await expect(steps).toHaveCount(5);
  // One at a time: asking Firefox for all five at once (evaluateAll) ended its page.
  const tops: number[] = [];
  for (let index = 0; index < 5; index++) tops.push(Math.round((await box(steps.nth(index))).y));
  expect(new Set(tops).size).toBe(1);
  await expect(steps.nth(0)).toHaveCSS("border-top", "2px solid rgb(136, 146, 160)");
  await expect(steps.nth(1)).toHaveCSS("border-top", "2px solid rgb(242, 163, 58)");
  await expect(steps.nth(1).locator("div span").last()).toHaveCSS("color", "rgb(242, 163, 58)");
  await expect(steps.nth(0).locator("div span").last()).toHaveCSS("color", "rgb(136, 146, 160)");
  await expect(steps.nth(0).locator("div span").last()).toHaveCSS("font-weight", "600");

  // "Added recently".
  const recent = page.getByRole("region", { name: "Added recently" });
  const heading = recent.getByRole("heading", { level: 2 });
  await expect(heading).toHaveCSS("font-family", /^"?JetBrains Mono"?,/);
  await expect(heading).toHaveCSS("font-size", "12px");
  await expect(heading).toHaveCSS("text-transform", "uppercase");
  await expect(heading).toHaveCSS("letter-spacing", "0.72px");
  const row = recent.locator("div[aria-busy] > div").first();
  await expect(row).toHaveCSS("padding", "12px 20px");
  await expect(row).toHaveCSS("border-bottom", "1px solid rgb(30, 37, 48)");
  await expect(row.locator("div div").first()).toHaveCSS("font-weight", "500");
  await expect(row.locator("div div").first()).toHaveCSS("color", "rgb(242, 244, 247)");
  await expect(row.locator("div div").nth(1)).toHaveCSS("font-size", "13px");
  await expect(row.getByText("awaiting review")).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(row.getByText("awaiting review")).toHaveCSS("color", "rgb(246, 189, 107)");
  await expect(row.getByRole("link", { name: "Review text" })).toHaveCSS("font-weight", "600");

  await rest(page);
  await baseline(page, info, "add-default");
});

test("Add a report with 'Upload a file' chosen", async ({ page, api }, info) => {
  await openAdd(page, api);
  await page.getByRole("button", { name: "Upload a file" }).click();
  const well = form(page).locator("div:has(> input[type=file])");
  await expect(well).toHaveCSS("border", "1px dashed rgb(86, 97, 122)");
  await expect(well).toHaveCSS("padding", "28px 20px");
  await expect(well).toHaveCSS("background-color", "rgb(14, 17, 22)");
  await expect(well).toHaveCSS("row-gap", "10px");
  await expect(well.locator("span").first()).toHaveCSS("color", "rgb(201, 209, 219)");
  await expect(well.locator("span").nth(1)).toHaveCSS("font-size", "13px");
  expect((await box(form(page).locator("input[type=file]"))).height).toBe(44);
  await rest(page);
  await baseline(page, info, "add-file");
});

test("'Report added', for an operator and for a submitter", async ({ page, api }, info) => {
  await openAdd(page, api);
  api.answer("post", "/reports/url", () => reply(submission(301, 911, { source_url: LINK }), 202));
  await page.getByRole("textbox", { name: "Report link" }).fill(LINK);
  await page.getByRole("button", { name: "Add report" }).click();
  const card = page.locator('section[aria-label="Report added"]');
  await expect(card).toBeVisible();
  await expect(card).toHaveCSS("padding", "24px");
  await expect(card).toHaveCSS("border-left", "3px solid rgb(143, 192, 255)");
  await expect(card).toHaveCSS("row-gap", "14px");
  await expect(card.locator("h2")).toHaveCSS("font-size", "18px");
  await expect(card.locator("p")).toHaveCSS("color", "rgb(201, 209, 219)");
  const chipBox = card.getByText("ingesting");
  await expect(chipBox).toHaveCSS("background-color", "rgb(30, 37, 48)");
  await expect(chipBox).toHaveCSS("color", "rgb(201, 209, 219)");
  const queue = card.getByRole("link", { name: "Go to review queue" });
  await expectPrimary(queue);
  await expect(queue).toHaveCSS("padding", "0px 18px");
  await expect(card.getByRole("button", { name: "Add another" })).toHaveCSS(
    "border",
    "1px solid rgb(58, 67, 82)",
  );
  expect((await box(card.getByRole("link", { name: "Open the job" }))).height).toBe(44);
  await rest(page);
  await baseline(page, info, "add-submitted");
});

test("a submitter's 'Report added' offers 'Add another' alone", async ({ page, api }, info) => {
  await openAdd(page, api, SUBMITTER);
  api.answer("post", "/reports/url", () => reply(submission(301, 911, { source_url: LINK }), 202));
  await page.getByRole("textbox", { name: "Report link" }).fill(LINK);
  await page.getByRole("button", { name: "Add report" }).click();
  await expect(page.locator('section[aria-label="Report added"]')).toBeVisible();
  await rest(page);
  await baseline(page, info, "add-submitted-submitter");
});

test("Add a report with its refusals: under a field, beside the button, and the notice", async ({
  page,
  api,
}, info) => {
  await openAdd(page, api);
  api.answer("post", "/reports/url", () =>
    refuse(422, "invalid_request", "The request is not valid.", [
      { field: "body.url", message: "Value error, the URL must start with http:// or https://" },
      { field: "body.title", message: "String should have at most 500 characters" },
    ]),
  );
  await page.getByRole("textbox", { name: "Report link" }).fill("ftp://example.invalid/report");
  await page.getByRole("textbox", { name: "Title" }).fill("A title");
  await page.getByRole("button", { name: "Add report" }).click();
  const under = form(page).getByRole("alert");
  await expect(under).toHaveCount(2);
  await expect(under.first()).toHaveCSS("color", "rgb(255, 154, 143)");
  await expect(page.getByRole("textbox", { name: "Report link" })).toHaveCSS("border-color", "rgb(255, 154, 143)");
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveCSS("border-color", "rgb(255, 154, 143)");
  await expect(page.getByRole("textbox", { name: "Publisher" })).toHaveCSS("border-color", "rgb(58, 67, 82)");
  await rest(page);
  await baseline(page, info, "add-refused");

  // A failure that may pass: the notice at the top of the page.
  api.answer("post", "/reports/url", () => refuse(503, "unavailable", "The service is temporarily unavailable."));
  await page.getByRole("textbox", { name: "Report link" }).fill(LINK);
  await page.getByRole("button", { name: "Add report" }).click();
  const notice = page.locator("main > [role=status]");
  await expect(notice).toHaveCount(1);
  await expect(under).toHaveCount(0);
  // The notice is the first thing under the header, as wide as the page's content.
  expect(await box(notice)).toMatchObject({ x: 260, y: 68 + 20, width: 920 });
  await rest(page);
  await baseline(page, info, "add-notice");

  // A file the service refuses for its size: its words under the file's field.
  await page.getByRole("button", { name: "Upload a file" }).click();
  await form(page)
    .locator("input[type=file]")
    .setInputFiles({ name: "report.md", mimeType: "text/markdown", buffer: Buffer.from("# A report\n") });
  api.answer("post", "/reports/upload", () =>
    refuse(413, "too_large", "The request body is larger than the limit."),
  );
  await page.getByRole("button", { name: "Add report" }).click();
  await expect(under).toHaveText(["The request body is larger than the limit."]);
  await expect(form(page).locator("div:has(> input[type=file])")).toHaveCSS(
    "border-color",
    "rgb(255, 154, 143)",
  );
  await rest(page);
  await baseline(page, info, "add-file-refused");
});

test("the review queue as drawn: its measures, its type and its colours", async ({ page, api }, info) => {
  await openQueue(page, api, DRAWN_QUEUE);
  await expectCanvasBasics(page);
  const main = page.getByRole("main");
  await expect(main).toHaveCSS("padding", "36px 24px 56px");
  await expect(main).toHaveCSS("row-gap", "28px");
  expect((await box(main)).width).toBe(1328);
  const title = main.locator("h1");
  expect(await box(title)).toMatchObject({ x: 80, y: 68 + 36 });
  await expect(title).toHaveCSS("font-size", "24px");
  await expect(main.locator("h1 + p")).toHaveCSS("color", "rgb(169, 178, 191)");

  // The chips: pills, the one chosen in the accent.
  const all = chip(page, "All");
  expect((await box(all)).height).toBe(44);
  await expect(all).toHaveCSS("border-radius", "22px");
  await expect(all).toHaveCSS("padding", "0px 14px");
  await expect(all).toHaveCSS("font-size", "13px");
  await expect(all).toHaveCSS("border", "1px solid rgb(242, 163, 58)");
  await expect(all).toHaveCSS("color", "rgb(242, 163, 58)");
  await expect(chips(page).nth(1)).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
  await expect(chips(page).nth(1)).toHaveCSS("color", "rgb(169, 178, 191)");
  await expect(all.locator("span")).toHaveCSS("font-family", /^"?JetBrains Mono"?,/);
  const second = await box(chips(page).nth(1));
  const first = await box(all);
  expect(second.x - (first.x + first.width)).toBe(8);

  // A section: its heading, its panel, a row.
  const heading = page.locator("#queue-drafts");
  await expect(heading).toHaveCSS("font-family", /^"?JetBrains Mono"?,/);
  await expect(heading).toHaveCSS("font-size", "12px");
  await expect(heading).toHaveCSS("text-transform", "uppercase");
  await expect(heading).toHaveCSS("color", "rgb(169, 178, 191)");
  const panel = section(page, "drafts").locator("> div");
  await expect(panel).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(panel).toHaveCSS("border", "1px solid rgb(38, 45, 56)");
  await expect(panel).toHaveCSS("border-radius", "8px");
  expect((await box(panel)).width).toBe(1280);
  const row = waitingRows(page, "drafts").first();
  await expect(row).toHaveCSS("padding", "14px 20px");
  await expect(row).toHaveCSS("border-bottom", "1px solid rgb(30, 37, 48)");
  await expect(row.locator("div div").first()).toHaveCSS("font-weight", "500");
  await expect(row.locator("div div").first()).toHaveCSS("color", "rgb(242, 244, 247)");
  await expect(row.locator("div div").nth(1)).toHaveCSS("font-size", "13px");
  await expect(row.locator("> span")).toHaveCSS("font-family", /^"?JetBrains Mono"?,/);
  await expect(row.locator("> span")).toHaveCSS("font-size", "13px");
  await expect(row.locator("> span")).toHaveCSS("color", "rgb(201, 209, 219)");
  const review = row.getByRole("link", { name: "Review text" });
  await expect(review).toHaveCSS("border", "1px solid rgb(242, 163, 58)");
  await expect(review).toHaveCSS("color", "rgb(242, 163, 58)");
  await expect(review).toHaveCSS("font-weight", "600");
  await expect(review).toHaveCSS("padding", "0px 16px");
  // A link drawn as a button: the canvas's 44 are inside its border.
  const reviewBox = await box(review);
  expect(reviewBox.height).toBe(46);
  expect(reviewBox.x + reviewBox.width).toBe(80 + 1280 - 21);

  // A name: its written form, its kind, its choices.
  const name = nameRow(page, "Volt-Typhoon");
  await expect(name).toHaveCSS("padding", "14px 20px");
  const written = name.locator("div[tabindex] span").first();
  await expect(written).toHaveCSS("font-family", /^"?JetBrains Mono"?,/);
  await expect(written).toHaveCSS("font-weight", "500");
  await expect(written).toHaveCSS("color", "rgb(255, 255, 255)");
  const kind = name.locator("div[tabindex] span").nth(1);
  await expect(kind).toHaveCSS("padding", "2px 8px");
  await expect(kind).toHaveCSS("background-color", "rgb(30, 37, 48)");
  await expect(kind).toHaveCSS("font-size", "12px");
  const primary = button(name, "Is Volt Typhoon");
  await expectPrimary(primary);
  await expect(primary).toHaveCSS("padding", "0px 14px");
  await expect(primary).toHaveCSS("font-weight", "500");
  expect((await box(primary)).height).toBe(44);
  // The button that opens the other choices, beside it: a secondary one.
  const other = toggle(name);
  await expect(other).toHaveText("Other…");
  await expect(other).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
  await expect(other).toHaveCSS("color", "rgb(230, 233, 238)");
  expect((await box(other)).height).toBe(44);
  expect((await box(other)).x - ((await box(primary)).x + (await box(primary)).width)).toBe(8);
  // The buttons' part is 290 wide and ends at the row's right edge, so the
  // first button of every row starts in one column.
  const buttonsBox = await box(acts(name));
  expect(buttonsBox.width).toBe(290);
  expect(buttonsBox.x + buttonsBox.width).toBe(80 + 1280 - 21);
  expect((await box(primary)).x).toBe(buttonsBox.x);
  expect((await box(button(nameRow(page, "CobaltStrike"), "Is Cobalt Strike"))).x).toBe(buttonsBox.x);
  expect((await box(toggle(nameRow(page, "Cluster Amber")))).x).toBe(buttonsBox.x);

  // The failed report: its own panel with the red edge.
  const failed = failedRows(page).first();
  await expect(failed).toHaveCSS("border-left", "3px solid rgb(255, 138, 138)");
  await expect(failed).toHaveCSS("padding", "14px 20px");
  await expect(failed).toHaveCSS("border-radius", "8px");
  await expect(failed.locator("div div").nth(1)).toHaveCSS("color", "rgb(255, 163, 163)");
  const retry = button(failed, "Retry");
  await expect(retry).toHaveCSS("border", "1px solid rgb(242, 163, 58)");
  await expect(retry).toHaveCSS("color", "rgb(242, 163, 58)");
  await expect(retry).toHaveCSS("font-weight", "600");
  // The two stand in one row: the button is as high as the link beside it.
  expect((await box(retry)).height).toBe(46);
  const job = failed.getByRole("link", { name: "Open job" });
  await expect(job).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
  await expect(job).toHaveCSS("color", "rgb(230, 233, 238)");

  await rest(page);
  await baseline(page, info, "queue-default");
});

test("the queue with one section shown, and with more names than it shows at first", async ({
  page,
  api,
}, info) => {
  await openQueue(page, api, { ...DRAWN_QUEUE, address: "/app/review?show=drafts" });
  await expect(page.locator("main section:visible")).toHaveCount(1);
  await rest(page);
  await baseline(page, info, "queue-show-drafts");

  answerQueue(api);
  await page.goto("/app/review?show=mentions");
  await expect(nameRows(page)).toHaveCount(10);
  const more = section(page, "names").locator("button", { hasText: "Show 1 more name" });
  await expect(more).toHaveCSS("color", "rgb(242, 163, 58)");
  await expect(more).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  expect((await box(more)).height).toBe(44);
  await rest(page);
  await baseline(page, info, "queue-show-names");
});

test("a name being created, one being picked, and one decided", async ({ page, api }, info) => {
  await openQueue(page, api, DRAWN_QUEUE);
  const [volt, cobalt, , affiliate] = DRAWN as [Mention, Mention, Mention, Mention];
  api.answer("get", "/entities", (call) => FOUND.filter((one) => one.kind === call.query["kind"]?.[0]));
  api.answer("post", "/mentions/{mention_id}/resolve", () => decided(affiliate, "rejected"));
  await (await choice(nameRow(page, affiliate.surface_text), "Reject")).click();
  await expect(decidedChip(nameRow(page, affiliate.surface_text))).toHaveText("rejected");

  // Creating: the group is in the box of the other choices, which spans the row under the name.
  const creating = nameRow(page, volt.surface_text);
  await (await choice(creating, "New actor")).click();
  const group = creating.locator('form[aria-label="Confirm"]');
  const field = group.locator("input");
  await expect(field).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(field).toHaveCSS("padding", "0px 12px");
  expect((await box(field)).height).toBe(44);
  await expect(group.locator("span").first()).toHaveCSS("font-size", "13px");
  await expect(group.locator("span").first()).toHaveCSS("color", "rgb(242, 244, 247)");
  const create = button(creating, "Create actor");
  await expectPrimary(create);
  await expect(create).toHaveCSS("font-weight", "600");
  await expect(create).toHaveCSS("padding", "0px 14px");
  expect((await box(group)).y).toBeGreaterThan((await box(creating.locator("div[tabindex]"))).y + 40);
  // The box starts at the row's left edge; the form is inside its border and its padding.
  expect((await box(others(creating))).x).toBe(101);
  expect((await box(group)).x).toBe(101 + 1 + 16);

  // Picking: the find field in the same box, the whole width of the row.
  const picking = nameRow(page, cobalt.surface_text);
  await (await choice(picking, "Pick existing…")).click();
  const pick = others(picking);
  await expect(pick.locator("input[role=combobox]")).toHaveCount(1);
  await expect(pick).toHaveCSS("padding", "14px 16px");
  await expect(pick).toHaveCSS("background-color", "rgb(18, 22, 28)");
  await expect(pick).toHaveCSS("border", "1px solid rgb(38, 45, 56)");
  expect((await box(pick)).width).toBe(1280 - 2 - 40);
  const find = picking.locator("input[role=combobox]");
  await expect(find).toHaveCSS("background-color", "rgb(22, 27, 34)");
  expect((await box(find)).height).toBe(44);
  await rest(page);
  await baseline(page, info, "queue-names-forms");

  // The list under the find field. The window shows the same part of the page each time.
  await picking.evaluate((row) => row.scrollIntoView({ block: "start" }));
  const scrolled = await page.evaluate(() => window.scrollY);
  await find.fill("c");
  // The two tools, and the malware a tool's name can also be.
  await expect(page.getByRole("option")).toHaveCount(3);
  await expect(page.getByRole("option").first()).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  await baseline(page, info, "queue-pick-list", { window: true });
});

test("a retried report, a refusal beside a control, and the notice of a failing read", async ({
  page,
  api,
}, info) => {
  await openQueue(page, api, { ...DRAWN_QUEUE, timed: true });
  api.answer("post", "/jobs/{job_id}/retry", () =>
    reply(job(434, "queued", { kind: "technique_mapping", report_id: FAILED_REPORT.id }), 202),
  );
  answerQueue(api, { ...DRAWN_QUEUE, failed: [] });
  api.answer("get", "/reports/{report_id}", () =>
    detail({
      ...FAILED_REPORT,
      state: "enriching",
      latest_job: { id: 434, kind: "technique_mapping", state: "queued", error: null },
    }),
  );
  const failed = failedRows(page).first();
  await button(failed, "Retry").click();
  const queued = failed.getByRole("status");
  await expect(queued).toHaveText("Queued again as job #434");
  await expect(queued).toHaveCSS("color", "rgb(143, 192, 255)");
  await expect(queued).toHaveCSS("font-size", "13px");
  expect((await box(queued)).height).toBe(46);
  // A name the service refuses, and the names' read failing under what is shown.
  api.answer("post", "/mentions/{mention_id}/resolve", () =>
    refuse(409, "conflict", "The mention is already resolved."),
  );
  await (await choice(nameRow(page, "Cluster Amber"), "Reject")).click();
  await expect(nameRow(page, "Cluster Amber").locator("[role=alert]")).toHaveCSS("color", "rgb(255, 154, 143)");
  api.answer("get", "/mentions", () => refuse(503, "unavailable", "The service is temporarily unavailable."));
  // The notice counts its wait down: the picture is taken at one count, which every
  // run comes to (the waits grow to 40 seconds and more).
  await page.clock.runFor(4000);
  await until(page, async () => {
    await expect(page.locator("main > [role=status]")).toHaveText(
      "The service is not available. Nothing was changed. What you see was loaded earlier. The page tries again in 30 seconds.Try again now",
      { timeout: 100 },
    );
  });
  await rest(page);
  await baseline(page, info, "queue-retried");
});

test("an empty queue", async ({ page, api }, info) => {
  await openQueue(page, api, { counts: EMPTY_COUNTS, drafts: [], figures: [], failed: [], names: [] });
  await expect(section(page, "failed")).toContainText("Nothing has failed.");
  await rest(page);
  await baseline(page, info, "queue-empty");
});
