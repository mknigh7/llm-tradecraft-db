// The look of Clusters against the canvas's Clusters artboard: a baseline
// for each state, and the computed values and measures that must hold. The
// states the artboard draws are pictured as their reference pictures are,
// 1440 wide.
import { K, Service } from "./data/clusters";
import { READER } from "./data/keys";
import { expect, test } from "./fixtures";
import {
  address,
  button,
  cluster,
  clusterName,
  dialog,
  evidence,
  findButton,
  findField,
  found,
  list,
  listNote,
  members,
  membersBlock,
  moreButton,
  newAlert,
  newButton,
  newField,
  newForm,
  notes,
  open,
  panel,
  renameButton,
  rows,
  saveButton,
  shownRow,
  title,
} from "./support/clustersPage";
import { baseline, CANVAS, expectCanvasBasics, expectPrimary } from "./support/look";

const near = (value: number, wanted: number) => Math.abs(value - wanted) <= 1;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1240 });
});

test("Clusters as drawn: its measures, its type and its colours", async ({ page, api }, info) => {
  await open(page, api);
  await expectCanvasBasics(page);
  // The content is 1280 wide, from 80; "New cluster" ends at its right edge.
  await expect(title(page)).toHaveCSS("font-size", "24px");
  await expect(title(page)).toHaveCSS("font-weight", "600");
  expect(near((await title(page).boundingBox())!.x, 80)).toBe(true);
  const fresh = (await newButton(page).boundingBox())!;
  expect(near(fresh.x + fresh.width, 1360)).toBe(true);
  expect(near(fresh.height, CANVAS.control)).toBe(true);
  await expect(newButton(page)).toHaveCSS("border-top-color", "rgb(58, 67, 82)");
  // The two columns share the width as drawn: 1 to 3 over 300 (inside
  // the list's border) and 560, 24 apart.
  const left = (await list(page).boundingBox())!;
  const right = (await cluster(page).boundingBox())!;
  expect(near(left.x, 80)).toBe(true);
  expect(near(left.width, 400.5)).toBe(true);
  expect(near(right.x, left.x + left.width + 24)).toBe(true);
  expect(near(right.x + right.width, 1360)).toBe(true);
  // The list: a panel, a row 62 high with its two lines, the row shown edged in the accent.
  await expect(list(page)).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(list(page)).toHaveCSS("border-radius", "8px");
  expect(near((await rows(page).nth(1).boundingBox())!.height, 62)).toBe(true);
  await expect(shownRow(page)).toHaveCSS("border-left-color", CANVAS.accent);
  await expect(shownRow(page)).toHaveCSS("background-color", "rgb(27, 33, 43)");
  await expect(rows(page).first().locator("span").first()).toHaveCSS("font-weight", "500");
  await expect(rows(page).first().locator("span").nth(1)).toHaveCSS("font-family", /JetBrains Mono/);
  await expect(listNote(page)).toHaveCSS("font-size", "12px");
  // The cluster: its panel, its name, the notes' field and the two buttons.
  await expect(panel(page)).toHaveCSS("padding-left", "20px");
  await expect(panel(page)).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(clusterName(page)).toHaveCSS("font-size", "20px");
  expect(near((await renameButton(page).boundingBox())!.height, CANVAS.control)).toBe(true);
  await expect(panel(page).locator("label")).toHaveCSS("font-size", "13px");
  await expect(notes(page)).toHaveCSS("background-color", CANVAS.page);
  // The notes are inside their label, in its 13px, and four lines high.
  await expect(notes(page)).toHaveCSS("font-size", "13px");
  expect(near((await notes(page).boundingBox())!.height, 100)).toBe(true);
  await expect(notes(page)).toHaveCSS("padding-left", "12px");
  expect(near((await saveButton(page).boundingBox())!.height, CANVAS.control)).toBe(true);
  // The reports: the heading in the small upper-case monospace, a row's title and "Remove".
  const heading = membersBlock(page).locator("h3");
  await expect(heading).toHaveCSS("font-size", "12px");
  await expect(heading).toHaveCSS("text-transform", "uppercase");
  await expect(heading).toHaveCSS("letter-spacing", "0.72px");
  await expect(members(page).first()).toHaveCSS("padding-left", "16px");
  await expect(members(page).first().locator("a")).toHaveCSS("font-weight", "500");
  await expect(members(page).first().locator("a")).toHaveCSS("color", "rgb(242, 244, 247)");
  await expect(members(page).first().locator("span > span")).toHaveCSS("font-size", "13px");
  expect(near((await findField(page).boundingBox())!.height, CANVAS.control)).toBe(true);
  expect(near((await findButton(page).boundingBox())!.height, CANVAS.control)).toBe(true);
  // The evidence: a row's source in the small monospace, "Show all" in the accent.
  await expect(evidence(page).first()).toHaveCSS("padding-top", "12px");
  await expect(evidence(page).first().locator("span").nth(1)).toHaveCSS("font-family", /JetBrains Mono/);
  await expect(evidence(page).first().locator("span").nth(1)).toHaveCSS("font-size", "12px");
  await expect(moreButton(page)).toHaveCSS("color", CANVAS.accent);
  await expect(moreButton(page)).toHaveCSS("font-weight", "600");
  await baseline(page, info, "clusters-default");
  await moreButton(page).click();
  await expect(evidence(page)).toHaveCount(7);
  await baseline(page, info, "clusters-all-evidence");
});

test("'New cluster': the form as drawn, its primary button on the accent, and the name clash under the field in red", async ({
  page,
  api,
}, info) => {
  await open(page, api);
  await newButton(page).click();
  await expect(newForm(page)).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(newForm(page)).toHaveCSS("border-top-color", "rgb(58, 67, 82)");
  await expect(newForm(page)).toHaveCSS("padding-left", "20px");
  await expect(newForm(page).locator("label")).toHaveCSS("font-size", "13px");
  expect(near((await newField(page).boundingBox())!.height, CANVAS.control)).toBe(true);
  await expect(newField(page)).toHaveCSS("font-size", "13px");
  await expectPrimary(button(newForm(page), "Create cluster"));
  await expect(button(newForm(page), "Create cluster")).toHaveCSS("padding-left", "20px");
  // The field and the two buttons are on one row, the buttons at the field's foot.
  const field = (await newField(page).boundingBox())!;
  const create = (await button(newForm(page), "Create cluster").boundingBox())!;
  expect(near(create.y, field.y)).toBe(true);
  await baseline(page, info, "clusters-new");
  await newField(page).fill("Mail tenant consent phishing");
  await button(newForm(page), "Create cluster").click();
  await expect(newAlert(page)).toHaveText("Another cluster has that name.");
  await expect(newAlert(page)).toHaveCSS("color", "rgb(255, 154, 143)");
  await expect(newField(page)).toHaveCSS("border-top-color", "rgb(255, 154, 143)");
  // The alert stands under the row, as wide as the form.
  const alert = (await newAlert(page).boundingBox())!;
  expect(alert.y).toBeGreaterThan(field.y + field.height);
  await baseline(page, info, "clusters-name-clash");
});

test("another cluster, and a cluster with no report", async ({ page, api }, info) => {
  await open(page, api, { address: address(K.mail) });
  await expect(clusterName(page)).toHaveText("Mail tenant consent phishing");
  await baseline(page, info, "clusters-second");
  await page.goto(address(K.hypervisor));
  await expect(clusterName(page)).toHaveText("Hypervisor ransomware, autumn 2026");
  await expect(membersBlock(page).locator("p")).toHaveCSS("padding-left", "16px");
  await baseline(page, info, "clusters-empty");
});

test("'Find': a report to add and one to move, the line of the second in amber", async ({ page, api }, info) => {
  await open(page, api);
  await findField(page).fill("");
  await findButton(page).click();
  await expect(found(page)).toHaveCount(4);
  await expect(found(page).first()).toHaveCSS("border-top-color", "rgb(30, 37, 48)");
  expect(near((await button(found(page).first(), "Move here").boundingBox())!.height, CANVAS.control)).toBe(true);
  await baseline(page, info, "clusters-finding");
});

test("the rename dialog, and its primary button on the accent", async ({ page, api }, info) => {
  await open(page, api);
  await renameButton(page).click();
  const box = dialog(page, "Rename cluster");
  await expect(box).toBeVisible();
  await expectPrimary(button(box, "Rename"));
  await baseline(page, info, "clusters-rename");
});

test("a reader's page", async ({ page, api }, info) => {
  await open(page, api, { who: READER });
  await expect(clusterName(page)).toHaveText("Build pipeline intrusions");
  await baseline(page, info, "clusters-reader");
});

test("a page with no cluster", async ({ page, api }, info) => {
  await open(page, api, { service: new Service({ clusters: [] }) });
  await expect(cluster(page)).toHaveText("No cluster has been made yet.");
  await baseline(page, info, "clusters-none");
});
