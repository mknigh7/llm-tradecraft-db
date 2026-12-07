// The look of Jobs against the canvas's Jobs artboard:
// a baseline for each state, and the computed values and measures that
// must hold. The states the artboard draws are pictured as their
// reference pictures are, 1440 wide.
import { expect, test } from "./fixtures";
import {
  actionNote,
  actions,
  address,
  button,
  cancelButton,
  dialog,
  facts,
  filter,
  head,
  job,
  jobName,
  kind,
  list,
  listLabel,
  open,
  part,
  retryButton,
  row,
  rows,
  shownRow,
  title,
} from "./support/jobsPage";
import { baseline, CANVAS, expectCanvasBasics, expectPrimary } from "./support/look";

const near = (value: number, wanted: number) => Math.abs(value - wanted) <= 1;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1160 });
});

test("Jobs as drawn: its measures, its type and its colours", async ({ page, api }, info) => {
  await open(page, api);
  await expect(rows(page)).toHaveCount(15);
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  await expectCanvasBasics(page);
  // The content is 1280 wide, from 80; "ATT&CK releases" ends at its right edge.
  await expect(title(page)).toHaveCSS("font-size", "24px");
  await expect(title(page)).toHaveCSS("font-weight", "600");
  expect(near((await title(page).boundingBox())!.x, 80)).toBe(true);
  const link = page.locator('main section[aria-label="Jobs"] > a');
  const linkBox = (await link.boundingBox())!;
  expect(near(linkBox.x + linkBox.width, 1360)).toBe(true);
  expect(near(linkBox.height, 46)).toBe(true);
  await expect(link).toHaveCSS("border-top-color", "rgb(58, 67, 82)");
  await expect(link).toHaveCSS("color", CANVAS.text);
  // The filter: 44 high; the pressed one on the accent's edge.
  const all = filter(page, "All");
  expect(near((await all.boundingBox())!.height, CANVAS.control)).toBe(true);
  await expect(all).toHaveCSS("border-top-color", CANVAS.accent);
  await expect(all).toHaveCSS("background-color", "rgb(30, 37, 48)");
  await expect(all).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(filter(page, "Queued")).toHaveCSS("border-top-color", "rgb(58, 67, 82)");
  await expect(filter(page, "Queued")).toHaveCSS("color", "rgb(201, 209, 219)");
  await expect(all.locator("span")).toHaveCSS("font-family", /^"?JetBrains Mono"?,/);
  // The Kind filter, which the artboard does not draw: in the filter's
  // row, 44 high, ending at the content's right edge, with a field's
  // edge and ground and its name in the overline's type.
  const kindBox = (await kind(page).boundingBox())!;
  expect(near(kindBox.height, CANVAS.control)).toBe(true);
  expect(near(kindBox.x + kindBox.width, 1360)).toBe(true);
  expect(near(kindBox.y, (await all.boundingBox())!.y)).toBe(true);
  await expect(kind(page)).toHaveCSS("border-top-color", "rgb(58, 67, 82)");
  await expect(kind(page)).toHaveCSS("background-color", CANVAS.page);
  await expect(kind(page)).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(kind(page)).toHaveCSS("font-size", "14px");
  const kindName = page.locator("main label > span", { hasText: /^Kind$/ });
  await expect(kindName).toHaveCSS("font-size", "12px");
  await expect(kindName).toHaveCSS("text-transform", "uppercase");
  await expect(kindName).toHaveCSS("color", "rgb(169, 178, 191)");
  // The two columns share the width as drawn: 1 to 1.3 over 440 and 520
  // (inside the job's border), 24 apart.
  const left = (await list(page).boundingBox())!;
  const right = (await job(page).boundingBox())!;
  expect(near(left.x, 80)).toBe(true);
  expect(near(left.width, 568)).toBe(true);
  expect(near(right.x, 672)).toBe(true);
  expect(near(right.width, 688)).toBe(true);
  await expect(listLabel(page)).toHaveCSS("font-size", "12px");
  await expect(listLabel(page)).toHaveCSS("text-transform", "uppercase");
  await expect(listLabel(page)).toHaveCSS("font-family", /^"?JetBrains Mono"?,/);
  // A row: at least 64 high; the one shown on the accent's edge and the raised ground.
  expect((await row(page, 430).boundingBox())!.height).toBeGreaterThanOrEqual(64);
  await expect(shownRow(page)).toHaveCSS("border-left-color", CANVAS.accent);
  await expect(shownRow(page)).toHaveCSS("background-color", "rgb(27, 33, 43)");
  await expect(shownRow(page)).toHaveCSS("border-left-width", "3px");
  await expect(row(page, 430)).toHaveCSS("border-left-color", "rgba(0, 0, 0, 0)");
  // The chips of the six looks.
  const chip = (id: number) => row(page, id).locator("span > span").nth(3);
  await expect(chip(431)).toHaveCSS("background-color", "rgb(22, 38, 63)");
  await expect(chip(431)).toHaveCSS("color", "rgb(143, 192, 255)");
  await expect(chip(430)).toHaveCSS("background-color", "rgb(30, 37, 48)");
  await expect(chip(429)).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(chip(427)).toHaveCSS("background-color", "rgb(45, 22, 20)");
  await expect(chip(427)).toHaveCSS("color", "rgb(255, 154, 143)");
  await expect(chip(425)).toHaveCSS("background-color", "rgb(18, 48, 31)");
  await expect(chip(421)).toHaveCSS("color", "rgb(169, 178, 191)");
  await expect(chip(431)).toHaveCSS("padding", "2px 8px");
  await expect(chip(431)).toHaveCSS("font-weight", "400");
  // The job: the panel, its heading, the facts and the button.
  await expect(job(page)).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(job(page)).toHaveCSS("border-radius", "8px");
  await expect(jobName(page)).toHaveCSS("font-size", "20px");
  await expect(head(page).locator("h2 + span")).toHaveCSS("padding", "3px 10px");
  await expect(facts(page, "jb-time").first().locator("dt")).toHaveCSS("color", "rgb(169, 178, 191)");
  await expect(facts(page, "jb-time").first().locator("dd > span").first()).toHaveCSS("font-size", "13px");
  expect(near((await cancelButton(page).boundingBox())!.height, CANVAS.control)).toBe(true);
  await expect(cancelButton(page)).toHaveCSS("border-top-color", "rgb(58, 67, 82)");
  await expect(actionNote(page)).toHaveCSS("font-size", "13px");
  await expect(actions(page)).toBeVisible();
  await baseline(page, info, "jobs-default");
});

test("the cancel dialog ('openOnLoad: cancel')", async ({ page, api }, info) => {
  await open(page, api);
  await cancelButton(page).click();
  const asking = dialog(page);
  await expect(asking).toBeVisible();
  // 480 wide, in the middle, with the artboard's corners and spacing.
  const box = (await asking.boundingBox())!;
  expect(near(box.width, 480)).toBe(true);
  expect(near(box.x, 480)).toBe(true);
  await expect(asking).toHaveCSS("border-radius", "12px");
  await expect(asking).toHaveCSS("padding", "24px");
  await expect(asking).toHaveCSS("row-gap", "12px");
  await expect(asking).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(asking.getByRole("heading")).toHaveCSS("font-size", "18px");
  await expect(asking.locator("p").first()).toHaveCSS("color", "rgb(201, 209, 219)");
  await expect(asking.locator("p").nth(1)).toHaveCSS("font-size", "13px");
  const confirm = button(asking, "Cancel job");
  await expect(confirm).toHaveCSS("color", "rgb(255, 154, 143)");
  await expect(confirm).toHaveCSS("border-top-color", "rgb(255, 154, 143)");
  await expect(confirm).toHaveCSS("font-weight", "600");
  expect(near((await confirm.boundingBox())!.height, CANVAS.control)).toBe(true);
  const keepBox = (await button(asking, "Keep the job").boundingBox())!;
  const confirmBox = (await confirm.boundingBox())!;
  expect(near(confirmBox.x - (keepBox.x + keepBox.width), 8)).toBe(true);
  expect(near(confirmBox.x + confirmBox.width, box.x + box.width - 25)).toBe(true);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await baseline(page, info, "jobs-cancel-dialog", { window: true });
});

test("a failed job: why it failed, and the retry on the accent", async ({ page, api }, info) => {
  await open(page, api, { address: address(427) });
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
  const failure = part(page, "jb-err");
  await expect(failure.locator("h3")).toHaveCSS("text-transform", "uppercase");
  await expect(failure.locator("div > span")).toHaveCSS("background-color", "rgb(45, 22, 20)");
  await expect(failure.locator("div > span")).toHaveCSS("padding", "2px 8px");
  await expect(failure.locator("p").first()).toHaveCSS("color", "rgb(242, 244, 247)");
  await expectPrimary(retryButton(page));
  await expect(retryButton(page)).toHaveCSS("padding", "0px 16px");
  await expect(retryButton(page)).toHaveCSS("color", "rgb(20, 16, 10)");
  await baseline(page, info, "jobs-failed");
});

test("a job waiting to be tried again, a stale one, a blocked retry and a filter", async ({ page, api }, info) => {
  await open(page, api, { address: address(429) });
  await expect(jobName(page)).toHaveText("Job #429 · Ingest");
  await baseline(page, info, "jobs-waiting-to-retry");

  await row(page, 428).click();
  await expect(jobName(page)).toHaveText("Job #428 · Figure capture");
  const stale = job(page).locator("> [role=status]");
  await expect(stale).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(stale).toHaveCSS("border-top-color", "rgb(90, 69, 32)");
  await expect(stale).toHaveCSS("color", "rgb(246, 189, 107)");
  await expect(stale).toHaveCSS("margin", "16px 24px 0px");
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await baseline(page, info, "jobs-stale");

  await row(page, 423).click();
  await expect(jobName(page)).toHaveText("Job #423 · Ingest");
  await expect(retryButton(page)).toBeDisabled();
  await expect(retryButton(page)).toHaveCSS("background-color", "rgb(43, 50, 61)");
  await expect(retryButton(page)).toHaveCSS("color", "rgb(169, 178, 191)");
  await expect(retryButton(page)).toHaveCSS("cursor", "not-allowed");
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await baseline(page, info, "jobs-retry-blocked");

  await filter(page, "Failed").click();
  await expect(rows(page)).toHaveCount(5);
  await expect(filter(page, "Failed")).toHaveCSS("border-top-color", CANVAS.accent);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await baseline(page, info, "jobs-filter-failed");

  // A state and a kind together, which the artboard does not draw.
  await kind(page).selectOption({ label: "Ingest" });
  await expect(rows(page)).toHaveCount(2);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await baseline(page, info, "jobs-filter-kind");
});

test("an import that succeeded with warnings: what it stored", async ({ page, api }, info) => {
  await open(page, api, { address: address(402) });
  await expect(jobName(page)).toHaveText("Job #402 · ATT&CK import");
  const sum = part(page, "jb-sum");
  await expect(sum.locator("[role=status]")).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(sum.locator("[role=status]")).toHaveCSS("padding", "10px 14px");
  const line = sum.locator("li").first();
  await expect(line).toHaveCSS("background-color", CANVAS.page);
  await expect(line).toHaveCSS("border-left", "2px solid rgb(246, 189, 107)");
  await expect(line).toHaveCSS("font-size", "12.5px");
  await expect(line).toHaveCSS("font-family", /^"?JetBrains Mono"?,/);
  await expect(line).toHaveCSS("border-radius", "4px");
  await baseline(page, info, "jobs-import-warnings");
});

test("states the artboard does not draw: a job that is not found, and a filter with nothing", async ({
  page,
  api,
}, info) => {
  await open(page, api, { address: address(999) });
  await expect(job(page).getByRole("heading", { level: 2 })).toHaveText("This job was not found");
  await baseline(page, info, "jobs-not-found");
  await page.goto("/app/jobs?report=999&state=failed");
  await expect(list(page).locator("> div > p")).toHaveText("No job of report 999 is failed right now.");
  await expect(list(page).locator("> div > p")).toHaveCSS("padding", "24px 20px");
  await baseline(page, info, "jobs-none");
});
