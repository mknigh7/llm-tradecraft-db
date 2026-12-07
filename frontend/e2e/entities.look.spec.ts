// The look of Entities against the canvas's Entities artboard: a baseline
// for each state, and the computed values and measures that must hold. The
// states the artboard draws are pictured as their reference pictures are,
// 1440 wide, so that the two can be laid beside each other.
import { E } from "./data/entities";
import { READER } from "./data/keys";
import { expect, test } from "./fixtures";
import {
  addButton,
  address,
  aliases,
  aliasField,
  aliasSection,
  button,
  dialog,
  editButton,
  entity,
  entityName,
  findButton,
  head,
  kind,
  kinds,
  LIST,
  list,
  listLabel,
  open,
  reports,
  row,
  rows,
  searchField,
  shownRow,
  title,
  waitingNotice,
} from "./support/entitiesPage";
import { baseline, CANVAS, expectCanvasBasics, expectPrimary } from "./support/look";

const near = (value: number, wanted: number) => Math.abs(value - wanted) <= 1;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1160 });
});

test("Entities as drawn: its measures, its type and its colours", async ({ page, api }, info) => {
  await open(page, api);
  await expectCanvasBasics(page);
  // The content is 1280 wide, from 80; the heading is the artboards' 24px.
  const top = (await page.locator('main section[aria-label="Entities"]').boundingBox())!;
  expect(near(top.x, 80)).toBe(true);
  expect(near(top.width, 1280)).toBe(true);
  await expect(title(page)).toHaveCSS("font-size", "24px");
  await expect(title(page)).toHaveCSS("font-weight", "600");
  await expect(page.locator("main h1 + p")).toHaveCSS("color", "rgb(169, 178, 191)");
  // The notice: amber on its ground, and its link a button 46 high.
  await expect(waitingNotice(page)).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(waitingNotice(page)).toHaveCSS("border-top-color", "rgb(90, 69, 32)");
  await expect(waitingNotice(page)).toHaveCSS("border-radius", "8px");
  await expect(waitingNotice(page).locator("strong")).toHaveCSS("font-weight", "600");
  const link = waitingNotice(page).locator("a");
  expect(near((await link.boundingBox())!.height, 46)).toBe(true);
  await expect(link).toHaveCSS("color", "rgb(246, 189, 107)");
  await expect(link).toHaveCSS("border-top-color", "rgb(138, 106, 44)");
  // The kinds: the chosen one edged in the accent; the number in the small monospace.
  expect(near((await kind(page, "Actors").boundingBox())!.height, CANVAS.control)).toBe(true);
  await expect(kind(page, "Actors")).toHaveCSS("border-top-color", CANVAS.accent);
  await expect(kind(page, "Actors")).toHaveCSS("background-color", "rgb(30, 37, 48)");
  await expect(kind(page, "Tools")).toHaveCSS("border-top-color", "rgb(58, 67, 82)");
  await expect(kind(page, "Tools")).toHaveCSS("color", "rgb(201, 209, 219)");
  await expect(kinds(page).first().locator("span")).toHaveCSS("font-size", "12px");
  await expect(kinds(page).first().locator("span")).toHaveCSS("font-family", /JetBrains Mono/);
  expect(near((await searchField(page).boundingBox())!.height, CANVAS.control)).toBe(true);
  await expect(searchField(page)).toHaveCSS("background-color", CANVAS.page);
  expect(near((await findButton(page).boundingBox())!.height, CANVAS.control)).toBe(true);
  // The two columns share the width as drawn: 1 to 1.3 over 440 and 520
  // (inside the entity's border), 24 apart.
  const left = (await list(page).boundingBox())!;
  const right = (await entity(page).boundingBox())!;
  expect(near(left.x, 80)).toBe(true);
  expect(Math.abs(left.width - 567.8)).toBeLessThanOrEqual(1);
  expect(Math.abs(right.x - (left.x + left.width + 24))).toBeLessThanOrEqual(1);
  expect(near(right.x + right.width, 1360)).toBe(true);
  // The list: its label, a row 64 high, the row shown edged in the accent.
  await expect(listLabel(page)).toHaveCSS("font-size", "12px");
  await expect(listLabel(page)).toHaveCSS("text-transform", "uppercase");
  await expect(listLabel(page)).toHaveCSS("letter-spacing", "0.48px");
  await expect(listLabel(page)).toHaveCSS("font-family", /JetBrains Mono/);
  expect(near((await rows(page).nth(1).boundingBox())!.height, 64)).toBe(true);
  await expect(shownRow(page)).toHaveCSS("border-left-color", CANVAS.accent);
  await expect(shownRow(page)).toHaveCSS("background-color", "rgb(27, 33, 43)");
  await expect(rows(page).nth(1)).toHaveCSS("padding-left", "17px");
  await expect(rows(page).first().locator("span > span").first()).toHaveCSS("font-weight", "600");
  await expect(rows(page).first().locator("span > span").first()).toHaveCSS("color", "rgb(242, 244, 247)");
  // The entity: the panel, its heading, its chips and the names' boxes.
  await expect(entity(page)).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(entity(page)).toHaveCSS("border-radius", "8px");
  await expect(head(page)).toHaveCSS("padding-left", "24px");
  await expect(entityName(page)).toHaveCSS("font-size", "20px");
  await expect(head(page).locator("span").nth(1)).toHaveCSS("background-color", "rgb(22, 38, 63)");
  await expect(head(page).locator("span").nth(1)).toHaveCSS("color", "rgb(143, 192, 255)");
  await expect(aliases(page).first()).toHaveCSS("border-radius", "6px");
  await expect(aliases(page).first()).toHaveCSS("border-top-color", "rgb(58, 67, 82)");
  await expect(aliases(page).nth(1)).toHaveCSS("border-top-color", "rgb(38, 45, 56)");
  await expect(aliases(page).nth(1).locator("span")).toHaveCSS("color", "rgb(246, 189, 107)");
  expect(near((await aliasField(page).boundingBox())!.height, CANVAS.control)).toBe(true);
  expect(near((await addButton(page).boundingBox())!.height, CANVAS.control)).toBe(true);
  await expect(editButton(page)).toHaveCSS("color", CANVAS.accent);
  await expect(editButton(page)).toHaveCSS("font-weight", "600");
  expect(near((await reports(page).first().locator("a").boundingBox())!.height, CANVAS.control)).toBe(true);
  await expect(reports(page).first().locator("div").last()).toHaveCSS("font-family", /JetBrains Mono/);
  await baseline(page, info, "entities-default");
});

test("the kinds of 'startOn': tools and malware as drawn", async ({ page, api }, info) => {
  await open(page, api, { address: address("tool", E.evilginx) });
  await expect(entityName(page)).toHaveText("Evilginx");
  await expect(head(page).locator("span").nth(1)).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(page.locator('main article section[aria-labelledby="en-tool"] div > span').nth(1)).toHaveCSS(
    "background-color",
    "rgb(30, 37, 48)",
  );
  await baseline(page, info, "entities-tool");
  await page.goto(`/app/entities?kind=malware`);
  await expect(entityName(page)).toHaveText("AmberLoader");
  await baseline(page, info, "entities-malware");
});

test("a search, and a search that finds nothing", async ({ page, api }, info) => {
  await open(page, api, { address: `${LIST}?q=bear` });
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first().locator("span > span").nth(1)).toHaveCSS("font-size", "13px");
  await baseline(page, info, "entities-search");
  await searchField(page).fill("zzz");
  await findButton(page).click();
  await expect(rows(page)).toHaveCount(0);
  await expect(list(page).locator("div > p")).toHaveCSS("padding-left", "20px");
  await baseline(page, info, "entities-search-nothing");
});

test("the alias refused: an empty name, and the clash under the field in red", async ({ page, api }, info) => {
  await open(page, api, { address: address("actor", E.amber) });
  await addButton(page).click();
  await expect(page.locator("#en-alias-error")).toHaveCSS("color", "rgb(255, 154, 143)");
  await expect(aliasField(page)).toHaveCSS("border-top-color", "rgb(255, 154, 143)");
  await baseline(page, info, "entities-alias-empty");
  await aliasField(page).fill("Octo Tempest");
  await addButton(page).click();
  await expect(page.locator("#en-alias-error")).toHaveText("Another entity of that kind has that name.");
  await expect(aliasSection(page).locator("> *").nth(3)).toHaveAttribute("role", "alert");
  await baseline(page, info, "entities-alias-clash");
});

test("the notes' dialog of a tool, and a primary button on the accent", async ({ page, api }, info) => {
  await open(page, api, { address: address("tool", E.cobalt) });
  await editButton(page).click();
  const box = dialog(page, "Edit tool kind and notes");
  await expect(box).toBeVisible();
  await expectPrimary(button(box, "Save"));
  expect(near((await box.locator("select").boundingBox())!.height, CANVAS.control)).toBe(true);
  await baseline(page, info, "entities-notes-dialog");
});

test("a reader's page, an entity with no report, and one that is not found", async ({ page, api }, info) => {
  await open(page, api, { who: READER, address: address("actor", E.fin7) });
  await expect(entityName(page)).toHaveText("FIN7");
  await expect(row(page, "FIN7")).toHaveAttribute("aria-current", "true");
  await baseline(page, info, "entities-reader");
  await page.goto(address("actor", 999));
  await expect(entity(page).locator("h2")).toHaveText("This actor was not found");
  await baseline(page, info, "entities-not-found");
});
