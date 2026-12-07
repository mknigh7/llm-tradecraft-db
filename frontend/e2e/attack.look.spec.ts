// The look of ATT&CK releases against the canvas's AttackReleases
// artboard: a baseline for each state, and the
// computed values and measures that must hold. The states the artboard
// draws are pictured as their reference pictures are, 1440 wide.
import { Service } from "./data/attack";
import { expect, test } from "./fixtures";
import {
  againButton,
  behind,
  button,
  checkRows,
  currentBox,
  currentPart,
  dialog,
  importButton,
  importDialog,
  listLabel,
  listPart,
  makeButton,
  mappings,
  open,
  remapButton,
  remapNotice,
  row,
  rows,
  title,
  toCheck,
  told,
  top,
  versionAlert,
  versionField,
} from "./support/attackPage";
import { baseline, CANVAS, expectCanvasBasics, expectPrimary } from "./support/look";

const near = (value: number, wanted: number) => Math.abs(value - wanted) <= 1;
const blur = (page: Parameters<typeof title>[0]) =>
  page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
});

test("ATT&CK releases as drawn ('all on 18.1'): its measures, its type and its colours", async ({
  page,
  api,
}, info) => {
  await open(page, api);
  await expect(rows(page)).toHaveCount(4);
  await expect(row(page, "20.1").locator("a")).toHaveCount(2);
  await expectCanvasBasics(page);
  // The content is 1280 wide, from 80; the heading sits 12 higher than on other pages.
  await expect(title(page)).toHaveCSS("font-size", "24px");
  expect(near((await title(page).boundingBox())!.x, 80)).toBe(true);
  expect(near((await top(page).boundingBox())!.y, 84)).toBe(true);
  await expectPrimary(importButton(page));
  await expect(importButton(page)).toHaveCSS("padding", "0px 16px");
  const end = (await importButton(page).boundingBox())!;
  expect(near(end.x + end.width, 1360)).toBe(true);
  // The current release: a panel on the accent's edge.
  await expect(currentPart(page)).toHaveCSS("border-left", "3px solid rgb(242, 163, 58)");
  await expect(currentPart(page)).toHaveCSS("padding", "20px 24px");
  await expect(currentPart(page).locator("p").first()).toHaveCSS("font-size", "20px");
  await expect(currentPart(page).locator("p span")).toHaveCSS("font-family", /^"?JetBrains Mono"?,/);
  await expect(behind(page).first()).toHaveCSS("font-weight", "500");
  await expect(behind(page).last()).toHaveCSS("font-size", "13px");
  // A row: the version, the current one marked, the cells at their widths.
  const current = row(page, "18.1");
  await expect(current).toHaveCSS("border-left-color", CANVAS.accent);
  await expect(current).toHaveCSS("background-color", "rgb(27, 33, 43)");
  await expect(row(page, "20.1")).toHaveCSS("border-left-color", "rgba(0, 0, 0, 0)");
  await expect(current.locator("h3")).toHaveCSS("font-size", "18px");
  await expect(current.locator("h3")).toHaveCSS("font-family", /^"?JetBrains Mono"?,/);
  await expect(current.locator("h3 + span")).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(current.locator("h3 + span")).toHaveCSS("color", "rgb(246, 189, 107)");
  const widths = await row(page, "20.1")
    .locator("dl > div")
    .evaluateAll((all) => all.map((one) => Math.round(one.getBoundingClientRect().width)));
  expect(widths.slice(0, 6)).toEqual([104, 88, 112, 140, 110, 150]);
  await expect(row(page, "20.1").locator("dt").first()).toHaveCSS("font-size", "12px");
  await expect(row(page, "20.1").locator("dd").first()).toHaveCSS("font-size", "13px");
  await expect(row(page, "20.1").locator("a").last()).toHaveCSS("color", "rgb(246, 189, 107)");
  await expect(row(page, "20.1").locator("dd").last()).toHaveCSS("color", "rgb(246, 189, 107)");
  await expect(row(page, "16.1").locator("dd").last()).toHaveCSS("color", CANVAS.text);
  expect(near((await makeButton(page, "20.1").boundingBox())!.height, CANVAS.control)).toBe(true);
  const make = (await makeButton(page, "20.1").boundingBox())!;
  expect(near(make.x + make.width, 1335)).toBe(true);
  await expect(listLabel(page)).toHaveCSS("text-transform", "uppercase");
  await expect(listPart(page).locator("> p")).toHaveCSS("font-size", "13px");
  await baseline(page, info, "attack-default");
});

test("the mappings behind the current release ('18.1 is behind 20.1'), and the remap dialog ('openOnLoad: remap')", async ({
  page,
  api,
}, info) => {
  await open(page, api, { service: new Service({ mode: "18.1 is behind 20.1" }) });
  await expect(rows(page)).toHaveCount(4);
  await expect(row(page, "20.1").locator("a")).toHaveCount(2);
  await expectPrimary(remapButton(page));
  const end = (await remapButton(page).boundingBox())!;
  expect(near(end.x + end.width, 1335)).toBe(true);
  await baseline(page, info, "attack-behind");

  await remapButton(page).click();
  const asking = dialog(page, "Remap reports to ATT&CK 20.1?");
  await expect(asking).toBeVisible();
  const box = (await asking.boundingBox())!;
  expect(near(box.width, 580)).toBe(true);
  expect(near(box.x, 430)).toBe(true);
  await expect(asking).toHaveCSS("border-radius", "12px");
  await expect(asking).toHaveCSS("row-gap", "12px");
  await expect(asking.locator("ul")).toHaveCSS("padding-left", "20px");
  await expect(asking.locator("li").first()).toHaveCSS("color", "rgb(201, 209, 219)");
  await expectPrimary(button(asking, "Queue remap"));
  await blur(page);
  await baseline(page, info, "attack-remap-dialog", { window: true });
});

test("the mappings remapped, with reports to check ('remapped to 20.1')", async ({ page, api }, info) => {
  await open(page, api, { service: new Service({ mode: "remapped to 20.1" }) });
  await expect(rows(page)).toHaveCount(4);
  await expect(row(page, "20.1").locator("a")).toHaveCount(2);
  await expect(toCheck(page)).toHaveCSS("font-size", "14px");
  await expect(toCheck(page)).toHaveCSS("font-weight", "600");
  await expect(checkRows(page).first()).toHaveCSS("background-color", CANVAS.page);
  await expect(checkRows(page).first()).toHaveCSS("padding", "8px 16px");
  await expect(checkRows(page).first().locator("a")).toHaveCSS("color", CANVAS.accent);
  await expect(checkRows(page).first().locator("a")).toHaveCSS("font-weight", "500");
  await expect(mappings(page).locator("h3 ~ p").last()).toHaveCSS("font-size", "12.5px");
  await baseline(page, info, "attack-remapped");
});

test("no release ('noReleases'), and the import dialog over it ('openOnLoad: import') with a version refused", async ({
  page,
  api,
}, info) => {
  await open(page, api, { service: new Service({ releases: [], jobs: [] }) });
  await expect(listPart(page).locator("> div p")).toHaveText("No ATT&CK release is imported.");
  const second = listPart(page).locator("> div button");
  await expect(second).toHaveCSS("border-top-color", "rgb(58, 67, 82)");
  await expect(second).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(listPart(page).locator("> div > div")).toHaveCSS("padding", "32px 24px");
  await baseline(page, info, "attack-no-releases");

  await importButton(page).click();
  const asking = importDialog(page);
  await expect(asking).toBeVisible();
  const box = (await asking.boundingBox())!;
  expect(near(box.width, 520)).toBe(true);
  expect(near(box.x, 460)).toBe(true);
  await expect(asking).toHaveCSS("border-radius", "12px");
  await expect(versionField(page)).toHaveCSS("font-family", /^"?JetBrains Mono"?,/);
  await expect(versionField(page)).toHaveCSS("background-color", CANVAS.page);
  await expect(versionField(page)).toHaveCSS("border-top-color", "rgb(58, 67, 82)");
  expect(near((await versionField(page).boundingBox())!.height, CANVAS.control)).toBe(true);
  const tick = (await currentBox(page).boundingBox())!;
  expect(near(tick.width, 18)).toBe(true);
  expect(near(tick.height, 18)).toBe(true);
  await expectPrimary(button(asking, "Queue import"));
  await blur(page);
  await baseline(page, info, "attack-import-dialog", { window: true });

  await button(asking, "Queue import").click();
  await expect(versionAlert(page)).toHaveText("Enter a version number.");
  await expect(versionAlert(page)).toHaveCSS("color", "rgb(255, 154, 143)");
  await expect(versionField(page)).toHaveCSS("border-top-color", "rgb(255, 154, 143)");
  await blur(page);
  await baseline(page, info, "attack-import-refused", { window: true });
});

test("the make-current dialog ('openOnLoad: make current'), and the page after it", async ({
  page,
  api,
}, info) => {
  await open(page, api);
  await expect(row(page, "20.1").locator("a")).toHaveCount(2);
  await makeButton(page, "20.1").click();
  const asking = dialog(page, "Make ATT&CK 20.1 the current release?");
  await expect(asking).toBeVisible();
  expect(near((await asking.boundingBox())!.width, 520)).toBe(true);
  await expectPrimary(button(asking, "Make 20.1 current"));
  await blur(page);
  await baseline(page, info, "attack-current-dialog", { window: true });

  await button(asking, "Make 20.1 current").click();
  await expect(asking).toBeHidden();
  await expect(told(page)).toHaveCSS("background-color", "rgb(18, 48, 31)");
  await expect(told(page)).toHaveCSS("border-top-color", "rgb(31, 82, 55)");
  await expect(told(page)).toHaveCSS("color", "rgb(127, 214, 168)");
  await expect(told(page)).toHaveCSS("padding", "12px 16px");
  await expect(remapButton(page)).toHaveText("Remap to 20.1");
  await blur(page);
  await baseline(page, info, "attack-made-current");
});

test("an import queued and a remap queued: the two blue notices", async ({ page, api }, info) => {
  const service = new Service({ mode: "18.1 is behind 20.1" });
  service.eligible = Array.from({ length: 211 }, (_, index) => index + 1);
  service.busy = [300, 301, 302];
  await open(page, api, { service });
  await expect(row(page, "20.1").locator("a")).toHaveCount(2);
  await importButton(page).click();
  await versionField(page).fill("19.0");
  await button(importDialog(page), "Queue import").click();
  await expect(told(page)).toHaveCount(1);
  await expect(told(page)).toHaveCSS("background-color", "rgb(22, 38, 63)");
  await expect(told(page)).toHaveCSS("border-top-color", "rgb(38, 45, 56)");
  await expect(told(page)).toHaveCSS("padding", "8px 16px");
  await expect(told(page).locator("span > span")).toHaveText("19.0");
  await expect(told(page).locator("span > span")).toHaveCSS("font-family", /^"?JetBrains Mono"?,/);
  await expect(told(page).locator("span > span")).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(told(page).locator("a")).toHaveCSS("color", "rgb(143, 192, 255)");
  expect(near((await told(page).locator("a").boundingBox())!.height, CANVAS.control)).toBe(true);

  await remapButton(page).click();
  await button(dialog(page, "Remap reports to ATT&CK 20.1?"), "Queue remap").click();
  await expect(remapNotice(page)).toHaveCount(1);
  await expect(remapNotice(page)).toHaveCSS("background-color", "rgb(22, 38, 63)");
  await expect(againButton(page)).toHaveCSS("border-top-color", "rgb(143, 192, 255)");
  await expect(againButton(page)).toHaveCSS("color", "rgb(143, 192, 255)");
  await expect(againButton(page)).toHaveCSS("font-weight", "600");
  await blur(page);
  await baseline(page, info, "attack-queued");

  await againButton(page).click();
  await expect(remapNotice(page)).toContainText("Asked again: no new jobs.");
  await blur(page);
  await baseline(page, info, "attack-asked-again");
});
