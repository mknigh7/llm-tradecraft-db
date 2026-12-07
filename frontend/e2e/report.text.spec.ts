// A report's full text: the numbered text, the outline, the lines the
// behaviors cite, a citation's range from the address, the citation card
// and the figures in the text, with answered requests.
import { OPERATOR, READER, SUBMITTER } from "./data/keys";
import {
  answerReport,
  B,
  behavior,
  evidence,
  ID,
  latestJob,
  report,
  reportOut,
  TITLE,
  unready,
} from "./data/report";
import { answerReports } from "./data/reports";
import { figure, figureDetail, figures, fullText, numbered, OUTLINE, textLine } from "./data/tabs";
import { expect, held, keyDialog, setVisible, signIn, storedKey, test } from "./fixtures";
import {
  ADDRESS,
  broken,
  choose,
  closes,
  conflict,
  details,
  dialog,
  down,
  enterKey,
  evidenceReads,
  keyAsked,
  limited,
  main,
  MARKUP,
  notFound,
  open,
  reads,
  stopClock,
  title,
  unauthenticated,
  writes,
} from "./support/reportPage";
import {
  card,
  detailReads,
  imageReads,
  inText,
  inWindow,
  line,
  lines,
  listReads,
  marked,
  notices,
  ordinals,
  outline,
  outside,
  pictures,
  sourceReads,
  TEXT,
  text,
  toggle,
} from "./support/tabsPage";

const tabs = (page: import("@playwright/test").Page) =>
  page.getByRole("navigation", { name: "Report sections" });

test("opened from its address: the text as the service numbers it, the line under the tabs, and what was asked for", async ({
  page,
  api,
}) => {
  await open(page, api, { address: TEXT });
  await expect(title(page)).toHaveText(TITLE);
  await expect(tabs(page).locator('[aria-current="page"]')).toHaveText("Full text");
  await expect(main(page).getByText("confirmed text · 412 lines · frozen 2026-10-23", { exact: true })).toBeVisible();
  // The first 300 lines, each with its number and its text.
  await expect(lines(page)).toHaveCount(300);
  await expect(line(page, 1).locator("span")).toHaveText(["1", "# Supply chain implant in build pipelines"]);
  await expect(line(page, 6).locator("span")).toHaveText([
    "6",
    "A software vendor's build pipeline was used to distribute a",
  ]);
  await expect(line(page, 300).locator("span")).toHaveText(["300", "Line 300 of the report."]);
  const all = await lines(page).evaluateAll((rows) => rows.map((row) => row.querySelectorAll("span")[1]!.textContent));
  expect(all).toEqual(Array.from({ length: 300 }, (_, index) => textLine(index + 1) || " "));
  await expect(text(page).getByRole("button", { name: "Show the remaining 112 lines" })).toBeVisible();
  // Nothing is chosen: no card, no line marked.
  await expect(card(page)).toHaveCount(0);
  await expect(marked(page)).toHaveCount(0);

  // The whole text is asked for once, without `lines`; and the figures' list.
  expect(sourceReads(api).map((call) => [call.params, call.query])).toEqual([[{ report_id: String(ID) }, {}]]);
  expect(listReads(api).map((call) => [call.params, call.query])).toEqual([[{ report_id: String(ID) }, {}]]);
  expect(reads(api)).toHaveLength(1);
  expect(evidenceReads(api)).toHaveLength(1);
  expect(writes(api)).toEqual([]);
});

test("a citation's address opens at its lines: marked, in view, with the card of the behavior that cites them", async ({
  page,
  api,
}) => {
  await open(page, api, { address: `${TEXT}?lines=96-117` });
  await expect(marked(page)).toHaveCount(22);
  await expect(line(page, 96)).toHaveAttribute("data-marked", "");
  await expect(line(page, 117)).toHaveAttribute("data-marked", "");
  await expect(line(page, 95)).not.toHaveAttribute("data-marked");
  await expect(line(page, 118)).not.toHaveAttribute("data-marked");
  // Brought into view: the page was scrolled to it.
  expect(await inWindow(line(page, 96))).toBe(true);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);
  // The card: the behavior that cites exactly these lines.
  await expect(card(page).locator("span").first()).toHaveText("B17 · report-supported · cited L96–117, F3");
  await expect(card(page).locator("p")).toHaveText(
    "The implant maps a section into the target and redirects an existing thread to it by rewriting the thread context, without creating a remote thread.",
  );
  await expect(card(page)).toContainText("T1055.003");
  await expect(card(page).getByText("not verified", { exact: true })).toBeVisible();
  await expect(card(page).getByRole("link", { name: "Open evidence →" })).toHaveAttribute(
    "href",
    `/app/reports/${ID}?behavior=${B.thread}`,
  );
  // The address is as it was opened.
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}/text\\?lines=96-117$`));
  expect(sourceReads(api)).toHaveLength(1);

  // "Open evidence →" is that behavior on the evidence tab.
  await card(page).getByRole("link", { name: "Open evidence →" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}\\?behavior=${B.thread}$`));
  await expect(page.getByRole("dialog", { name: "Behavior B17 · report-supported" })).toBeVisible();
});

test("one line of an address is marked and in view; no behavior cites exactly it, so there is no card", async ({
  page,
  api,
}) => {
  await open(page, api, { address: `${TEXT}?lines=104` });
  await expect(marked(page)).toHaveCount(1);
  await expect(line(page, 104)).toHaveAttribute("data-marked", "");
  expect(await inWindow(line(page, 104))).toBe(true);
  await expect(card(page)).toHaveCount(0);
  // A line no behavior cites is marked too, and is no button.
  await page.goto(`${TEXT}?lines=20-21`);
  await expect(marked(page)).toHaveCount(2);
  await expect(line(page, 20)).toHaveJSProperty("tagName", "DIV");
  await expect(line(page, 20)).toHaveCSS("background-color", "rgb(34, 28, 16)");
});

test("a range beyond the lines first shown shows all of the text, at that range", async ({ page, api }) => {
  await open(page, api, { address: `${TEXT}?lines=350-352` });
  await expect(lines(page)).toHaveCount(412);
  await expect(marked(page)).toHaveCount(3);
  expect(await inWindow(line(page, 350))).toBe(true);
  await expect(text(page).getByRole("button", { name: /^Show the remaining/ })).toHaveCount(0);
});

test("a range the address cannot mean is dropped; one outside the text says so; one past the end stops at the last line", async ({
  page,
  api,
}) => {
  await open(page, api, { address: `${TEXT}?lines=abc` });
  for (const value of ["abc", "117-96", "0", "0-5", "96-", "9-9-9", `<img src=x onerror=alert(1)>`]) {
    await page.goto(`${TEXT}?lines=${encodeURIComponent(value)}`);
    await expect(lines(page)).toHaveCount(300);
    await expect(marked(page)).toHaveCount(0);
    await expect(outside(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  }
  await page.goto(`${TEXT}?lines=500-510`);
  await expect(outside(page)).toHaveText(
    "Lines 500–510 are not in this text, which has 412 lines.",
  );
  await expect(marked(page)).toHaveCount(0);
  await expect(lines(page)).toHaveCount(300);
  await page.goto(`${TEXT}?lines=413`);
  await expect(outside(page)).toHaveText("Line 413 is not in this text, which has 412 lines.");
  // The service ends a range at the last line; so does the page.
  await page.goto(`${TEXT}?lines=410-999`);
  await expect(marked(page)).toHaveCount(3);
  await expect(line(page, 412)).toHaveAttribute("data-marked", "");
  await expect(outside(page)).toHaveCount(0);
  // A behavior the evidence does not have is as none; one it has opens its card.
  await page.goto(`${TEXT}?lines=20-21&cited=999999`);
  await expect(marked(page)).toHaveCount(2);
  await expect(card(page)).toHaveCount(0);
  await page.goto(`${TEXT}?lines=20-21&cited=abc`);
  await expect(card(page)).toHaveCount(0);
  await page.goto(`${TEXT}?cited=${B.package}`);
  await expect(card(page)).toContainText("B16 · report-supported · cited L71–88");
  await expect(marked(page)).toHaveCount(18);
  // The page asked the service for the whole text each time, never for the range.
  expect(sourceReads(api).every((call) => Object.keys(call.query).length === 0)).toBe(true);
});

test("a cited line is a button that names its behavior; a press chooses it: the address, the marks and the card", async ({
  page,
  api,
}) => {
  await open(page, api, { address: TEXT });
  // The lines the five behaviors cite, and nothing else, are buttons.
  const buttons = text(page).locator('button[id^="L"]');
  await expect(buttons).toHaveCount(9 + 18 + 22 + 10 + 7);
  // A line's name holds what it shows (its number, its text, its badge),
  // then who cites it (the name used to leave the text out).
  await expect(line(page, 52)).toHaveAccessibleName(`Line 52 ${textLine(52)} B15, cited by behavior B15`);
  await expect(line(page, 60)).toHaveAccessibleName(`Line 60 ${textLine(60)}, cited by behavior B15`);
  await expect(line(page, 52)).toHaveAttribute("aria-pressed", "false");
  // The behavior's number stands on the first line of its range only.
  await expect(line(page, 52).locator("span").nth(2)).toHaveText("B15");
  await expect(line(page, 53).locator("span").nth(2)).toHaveText("");
  await expect(line(page, 71).locator("span").nth(2)).toHaveText("B16");

  await line(page, 54).scrollIntoViewIfNeeded();
  const at = await page.evaluate(() => window.scrollY);
  await line(page, 54).click();
  await expect(page).toHaveURL(new RegExp(`/text\\?lines=52-60&cited=${B.account}$`));
  await expect(marked(page)).toHaveCount(9);
  await expect(line(page, 54)).toHaveAttribute("aria-pressed", "true");
  await expect(card(page).locator("span").first()).toHaveText("B15 · report-supported · cited L52–60");
  await expect(card(page).getByText("verified", { exact: true })).toBeVisible();
  await expect(card(page)).toContainText("T1078");
  // A press does not move the page: the line was in view.
  expect(await page.evaluate(() => window.scrollY)).toBe(at);

  // Another behavior's line: the choice moves.
  await line(page, 71).scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  await line(page, 71).click();
  await expect(page).toHaveURL(new RegExp(`/text\\?lines=71-88&cited=${B.package}$`));
  await expect(marked(page)).toHaveCount(18);
  await expect(line(page, 54)).toHaveAttribute("aria-pressed", "false");
  await expect(card(page).locator("span").first()).toHaveText("B16 · report-supported · cited L71–88");
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
  // Each choice replaced the history entry: Back leaves the report.
  expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(2);
  // Nothing was asked of the service for any of it.
  expect(sourceReads(api)).toHaveLength(1);
  expect(reads(api)).toHaveLength(1);
});

test("by keyboard: Enter and Space choose a line; Escape, and 'Close', close the card and the line has the focus again", async ({
  page,
  api,
}) => {
  await open(page, api, { address: TEXT });
  await line(page, 52).focus();
  await page.keyboard.press("Enter");
  await expect(card(page)).toBeVisible();
  await expect(line(page, 52)).toBeFocused();
  // The card comes after the text in the Tab order: its close button, then its link.
  await page.keyboard.press("Escape");
  await expect(card(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}/text$`));
  await expect(marked(page)).toHaveCount(0);
  await expect(line(page, 52)).toBeFocused();

  await line(page, 53).focus();
  await page.keyboard.press("Space");
  await expect(card(page)).toBeVisible();
  const close = card(page).getByRole("button", { name: "Close" });
  await close.focus();
  await page.keyboard.press("Tab");
  await expect(card(page).getByRole("link", { name: "Open evidence →" })).toBeFocused();
  await close.focus();
  await page.keyboard.press("Enter");
  await expect(card(page)).toHaveCount(0);
  await expect(line(page, 53)).toBeFocused();

  // By mouse.
  await line(page, 60).click();
  await card(page).getByRole("button", { name: "Close" }).click();
  await expect(card(page)).toHaveCount(0);
  await expect(line(page, 60)).toBeFocused();

  // A card opened from the address: closing it gives the focus to the first line of the range.
  await page.goto(`${TEXT}?lines=96-117`);
  await expect(card(page)).toBeVisible();
  await card(page).getByRole("button", { name: "Close" }).click();
  await expect(card(page)).toHaveCount(0);
  await expect(line(page, 96)).toBeFocused();
});

test("Escape closes the innermost thing first: the menu, a dialog, the details panel, and the card last", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await open(page, api, { address: `${TEXT}?lines=52-60` });
  await expect(card(page)).toBeVisible();
  // The menu.
  await page.locator('main button[aria-label="More actions"]').click();
  await page.clock.runFor(500);
  await expect(page.getByRole("menuitem")).toHaveCount(7);
  await page.keyboard.press("Escape");
  await page.clock.runFor(500);
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  await expect(card(page)).toBeVisible();
  // The details panel, with a dialog over it.
  await main(page).getByRole("button", { name: "Report details" }).click();
  await page.clock.runFor(500);
  await expect(details(page)).toBeVisible();
  await details(page).getByRole("button", { name: "Link to campaign" }).click();
  await page.clock.runFor(500);
  const campaigns = dialog(page, "Campaigns for this report");
  await expect(campaigns.getByRole("button", { name: "Done" })).toBeVisible();
  await page.keyboard.press("Escape");
  await closes(page, campaigns);
  await expect(details(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await closes(page, details(page));
  // The card was under all of it, and is still there.
  await expect(card(page)).toBeVisible();
  await expect(page).toHaveURL(/\/text\?lines=52-60$/);
  await page.keyboard.press("Escape");
  await expect(card(page)).toHaveCount(0);
});

test("Back and Forward: the lines marked are those of the address now shown", async ({ page, api }) => {
  // From a behavior's panel on the evidence to the full text at its lines.
  await open(page, api, { address: `${ADDRESS}?behavior=${B.thread}` });
  const drawer = page.getByRole("dialog", { name: "Behavior B17 · report-supported" });
  await drawer.getByRole("link", { name: "Open in full text" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}/text\\?lines=96-117$`));
  await expect(marked(page)).toHaveCount(22);
  await expect(card(page)).toContainText("B17");
  expect(await inWindow(line(page, 96))).toBe(true);
  // On to the figure of that card's citation, and from its viewer to the figure's line.
  await tabs(page).getByRole("link", { name: "Figures 4" }).click();
  await page.locator('main button[data-figure="2"]').click();
  await page.getByRole("dialog", { name: "Figure F2 · anchored at L42" }).getByRole("link", { name: "Show in full text" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}/text\\?lines=42$`));
  await expect(marked(page)).toHaveCount(1);
  await expect(line(page, 42)).toHaveAttribute("data-marked", "");
  await expect(card(page)).toHaveCount(0);

  // Back to the figure (the viewer replaced its entry), back to the first range; Forward twice to the line.
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}/figures\\?figure=2$`));
  await expect(page.getByRole("dialog", { name: "Figure F2 · anchored at L42" })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}/text\\?lines=96-117$`));
  await expect(marked(page)).toHaveCount(22);
  await expect(line(page, 96)).toHaveAttribute("data-marked", "");
  await expect(card(page)).toContainText("B17");
  await expect.poll(() => inWindow(line(page, 96))).toBe(true);
  await page.goForward();
  await page.goForward();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}/text\\?lines=42$`));
  await expect(marked(page)).toHaveCount(1);
  await expect(line(page, 42)).toHaveAttribute("data-marked", "");
  await expect(card(page)).toHaveCount(0);
  await expect.poll(() => inWindow(line(page, 42))).toBe(true);
  // The report was read once for all of it.
  expect(reads(api)).toHaveLength(1);
});

test("a line cited by several behaviors names them all, and a press on it goes from one to the next", async ({
  page,
  api,
}) => {
  const given = evidence();
  given.behaviors = [
    behavior(4105, "First statement.", {
      sources: [{ start_line: 52, end_line: 60, figure_id: null, figure_ordinal: null }],
    }),
    behavior(4106, "Second statement.", {
      classification: "inferred",
      sources: [
        { start_line: 52, end_line: 54, figure_id: null, figure_ordinal: null },
        { start_line: 70, end_line: null, figure_id: null, figure_ordinal: null },
      ],
    }),
  ];
  await open(page, api, { address: TEXT, evidence: given });
  await expect(line(page, 52)).toHaveAccessibleName(
    `Line 52 ${textLine(52)} B5+, cited by behaviors B5 and B6`,
  );
  await expect(line(page, 55)).toHaveAccessibleName("Line 55, cited by behavior B5");
  await expect(line(page, 52).locator("span").nth(2)).toHaveText("B5+");
  await expect(line(page, 70).locator("span").nth(2)).toHaveText("B6");
  await line(page, 53).click();
  await expect(card(page)).toContainText("B5 · report-supported · cited L52–60");
  await expect(marked(page)).toHaveCount(9);
  await line(page, 53).click();
  await expect(card(page)).toContainText("B6 · inferred · cited L52–54, L70");
  await expect(card(page).locator("p")).toHaveText("Second statement.");
  await expect(page).toHaveURL(/\/text\?lines=52-54&cited=4106$/);
  await expect(marked(page)).toHaveCount(3);
  await expect(line(page, 52).locator("span").nth(2)).toHaveText("B6+");
  await line(page, 53).click();
  await expect(card(page)).toContainText("B5 ·");
  // A line that only the first cites chooses the first.
  await line(page, 53).click();
  await line(page, 56).click();
  await expect(card(page)).toContainText("B5 ·");
  // A citation of one line.
  await line(page, 70).click();
  await expect(page).toHaveURL(/\/text\?lines=70&cited=4106$/);
  await expect(marked(page)).toHaveCount(1);
});

test("'Citations shown' hides and shows them: with them hidden no line is a button or marked, and the card is gone", async ({
  page,
  api,
}) => {
  await open(page, api, { address: `${TEXT}?lines=52-60` });
  await expect(toggle(page)).toHaveText("Citations shown");
  await expect(toggle(page)).toHaveAttribute("aria-pressed", "true");
  await expect(card(page)).toBeVisible();
  await toggle(page).click();
  await expect(toggle(page)).toHaveText("Citations hidden");
  await expect(toggle(page)).toHaveAttribute("aria-pressed", "false");
  await expect(card(page)).toHaveCount(0);
  await expect(marked(page)).toHaveCount(0);
  await expect(text(page).locator('button[id^="L"]')).toHaveCount(0);
  await expect(line(page, 52).locator("span")).toHaveCount(2);
  await expect(lines(page)).toHaveCount(300);
  // The address keeps the range; shown again, by keyboard, it is as before.
  await expect(page).toHaveURL(/\/text\?lines=52-60$/);
  await toggle(page).focus();
  await page.keyboard.press("Space");
  await expect(toggle(page)).toHaveText("Citations shown");
  await expect(card(page)).toContainText("B15");
  await expect(marked(page)).toHaveCount(9);
  await page.keyboard.press("Enter");
  await expect(toggle(page)).toHaveText("Citations hidden");
  expect(sourceReads(api)).toHaveLength(1);
});

test("the outline lists the headings with their lines, and brings one into view by mouse and by keyboard", async ({
  page,
  api,
}) => {
  await open(page, api, { address: TEXT });
  const entries = outline(page).getByRole("link");
  await expect(outline(page).getByRole("heading", { level: 2 })).toHaveText("Outline");
  await expect(entries).toHaveText(OUTLINE.map(([label, n]) => `${label}L${n}`));
  // The title (the one first-level heading) and what stands in the code block are left out.
  await expect(outline(page)).not.toContainText("Supply chain implant");
  await expect(entries.nth(0)).toHaveAttribute("href", "#L5");

  await entries.filter({ hasText: "Intrusion" }).click();
  await expect.poll(() => inWindow(line(page, 44))).toBe(true);
  await expect(line(page, 44)).toBeFocused();
  // The address is not changed by it.
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}/text$`));

  // By keyboard; a heading beyond the lines first shown shows all of the text.
  await entries.filter({ hasText: "Indicators" }).focus();
  await page.keyboard.press("Enter");
  await expect(lines(page)).toHaveCount(412);
  await expect.poll(() => inWindow(line(page, 320))).toBe(true);
  await expect(line(page, 320)).toBeFocused();
  await expect(line(page, 320).locator("span").nth(1)).toHaveText("## Indicators");
  // A cited line that is a heading's target is the button itself.
  await entries.filter({ hasText: "Summary" }).click();
  await expect(line(page, 5)).toBeFocused();
});

test("a text without headings says so, and 'Show the remaining lines' shows the rest and gives the focus to its first line", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}/source", numbered(Array.from({ length: 301 }, (_, n) => `plain ${n + 1}`)));
  await page.goto(TEXT);
  await expect(lines(page)).toHaveCount(300);
  await expect(outline(page)).toContainText("The text has no headings.");
  await expect(outline(page).getByRole("link")).toHaveCount(0);
  await expect(main(page).getByText("confirmed text · 301 lines · frozen 2026-10-23")).toBeVisible();
  const more = text(page).getByRole("button", { name: "Show the remaining line", exact: true });
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(lines(page)).toHaveCount(301);
  await expect(more).toHaveCount(0);
  await expect(line(page, 301)).toBeFocused();
  // A text of 300 lines or fewer is shown whole.
  api.answer("get", "/reports/{report_id}/source", numbered(["one", "", "three"]));
  await page.reload();
  await expect(lines(page)).toHaveCount(3);
  await expect(line(page, 2).locator("span")).toHaveText(["2", " "]);
  await expect(text(page).getByRole("button")).toHaveCount(0);
  await expect(main(page).getByText("confirmed text · 3 lines · frozen 2026-10-23")).toBeVisible();
});

test("the relevant figures stand after their lines: the picture, which opens the figure, and the description, read as each comes near", async ({
  page,
  api,
}) => {
  await open(page, api, { address: TEXT });
  // Four relevant figures, after lines 18, 42, 109 and 133; the three others are not in the text.
  await expect(text(page).getByRole("link", { name: /^Open figure F\d+$/ })).toHaveCount(4);
  const first = inText(page, 18);
  await expect(first.getByText("F1 · figure description, inlined", { exact: true })).toBeVisible();
  await expect(first).toContainText(
    "Horizontal timeline of the intrusion in six steps, from the first sign-in to the signed release, with UTC times.",
  );
  await expect(first.getByRole("link", { name: "Open figure F1" })).toHaveAttribute(
    "href",
    `/app/reports/${ID}/figures?figure=1`,
  );
  await expect(first.getByRole("img", { name: "Figure F1: Intrusion timeline" })).toBeVisible();
  // Only the figure near the window was asked for: its picture and its description.
  await expect(pictures(page, "shown")).toHaveCount(1);
  expect(ordinals(imageReads(api))).toEqual([1]);
  expect(ordinals(detailReads(api))).toEqual([1]);
  expect(imageReads(api)[0]!.query).toEqual({});
  expect(detailReads(api)[0]!.query).toEqual({});
  await expect(pictures(page, "waiting")).toHaveCount(3);

  // Further down, the next ones.
  await line(page, 109).scrollIntoViewIfNeeded();
  await expect(inText(page, 109).first()).toContainText(
    "Decompiled routine showing the section mapping call followed by the thread context write.",
  );
  await expect(inText(page, 109).first().getByRole("img", { name: "Figure F3: Section mapping and thread context write" })).toBeVisible();
  // The second figure was passed over, far above the window: it is not asked for.
  await expect.poll(() => ordinals(imageReads(api)).sort()).toEqual([1, 3, 4]);
  await expect.poll(() => ordinals(detailReads(api)).sort()).toEqual([1, 3, 4]);

  // The picture opens the figure on the Figures tab, by keyboard.
  await inText(page, 109).first().getByRole("link", { name: "Open figure F3" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}/figures\\?figure=3$`));
  await expect(page.getByRole("dialog", { name: "Figure F3 · anchored at L109" })).toBeVisible();
  // The pictures were kept: no figure was fetched a second time.
  await expect(pictures(page, "shown")).toHaveCount(8);
  expect(ordinals(imageReads(api)).sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
});

test("a figure with no line of its own comes after the last line; one not described says so; a description that cannot be read says so in its place", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await signIn(page, api);
  const list = [
    figure(1, { anchor_line: 2, caption: "With a caption only" }),
    figure(2, { anchor_line: null, caption: null }),
    figure(3, { anchor_line: 99, caption: "Past the end" }),
    figure(4, { anchor_line: 1, relevance: "undecided", relevance_source: null }),
  ];
  answerReport(api, { figures: list });
  api.answer("get", "/reports/{report_id}/source", numbered(["# Title", "one", "two"]));
  let failing = true;
  api.answer("get", "/reports/{report_id}/figures/{ordinal}", (call) => {
    const ordinal = Number(call.params["ordinal"]);
    if (ordinal === 1) return { ...figureDetail(1, list), description: null, ocr_text: null };
    if (ordinal === 2) return { ...figureDetail(2, list), description: null, caption: null };
    return failing ? down() : notFound("Figure");
  });
  await page.goto(TEXT);
  await expect(lines(page)).toHaveCount(3);
  // After line 2 the first; after the last line the two others, in order; the undecided one nowhere.
  await expect(inText(page, 2)).toHaveCount(1);
  await expect(inText(page, 3)).toHaveCount(2);
  await expect(inText(page, 1)).toHaveCount(0);
  await expect(inText(page, 2)).toContainText("With a caption only");
  await expect(inText(page, 3).nth(0)).toContainText("F2 · figure description, inlined");
  await expect(inText(page, 3).nth(0)).toContainText("The figure has no description.");
  // The third: a failure that may pass, with its wait and its retry; then a refusal, in the service's words.
  const third = inText(page, 3).nth(1);
  await expect(third.getByRole("status")).toContainText("tries again in 5 seconds");
  failing = false;
  await third.getByRole("button", { name: "Try again now" }).click();
  await expect(third.getByRole("alert")).toHaveText("Figure not found.");
  // The text around it is as it was.
  await expect(lines(page)).toHaveCount(3);
  await expect(notices(page)).toHaveCount(0);
});

test("the text is being read, cannot be read, and is refused: said in the tab's place, under the shell", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await signIn(page, api);
  answerReport(api);
  const gate = held();
  let answer: "hold" | "down" | "conflict" | "text" = "hold";
  api.answer("get", "/reports/{report_id}/source", async () => {
    if (answer === "hold") await gate.promise;
    if (answer === "down") return down();
    if (answer === "conflict") return conflict("The report's text has not been confirmed yet.");
    return fullText();
  });
  await page.goto(TEXT);
  // The shell is there; the tab says that it is loading.
  await expect(title(page)).toHaveText(TITLE);
  await expect(main(page).getByRole("status").filter({ hasText: "Loading the text…" })).toBeVisible();
  await expect(text(page)).toHaveCount(0);
  answer = "down";
  gate.release();
  const failing = main(page).getByRole("status").filter({ hasText: "tries again" });
  await expect(failing).toContainText("The page tries again in 5 seconds.");
  await expect(notices(page)).toHaveCount(0);
  // It is tried again by itself after the wait, and no sooner.
  await page.clock.runFor(4000);
  expect(sourceReads(api)).toHaveLength(1);
  await page.clock.runFor(1000);
  await expect.poll(() => sourceReads(api).length).toBe(2);
  await expect(failing).toContainText("The page tries again in 10 seconds.");
  // "Try again now": a refusal is the service's message, and is not tried again.
  answer = "conflict";
  await main(page).getByRole("button", { name: "Try again now" }).click();
  await expect(main(page).getByRole("alert")).toHaveText("The report's text has not been confirmed yet.");
  await page.clock.runFor(120_000);
  expect(sourceReads(api)).toHaveLength(3);
  // The rest of the page works meanwhile.
  await expect(tabs(page).getByRole("link", { name: "Behaviors 31" })).toBeVisible();
});

test("a later read that fails leaves the text under the notice at the top, waits as the service asked, and reads again", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await open(page, api, { address: `${TEXT}?lines=52-60` });
  await expect(marked(page)).toHaveCount(9);
  api.answer("get", "/reports/{report_id}/source", () => limited(60));
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notices(page)).toHaveCount(1);
  await expect(notices(page)).toContainText("Too many requests");
  await expect(notices(page)).toContainText("The page tries again in 60 seconds.");
  // The text stays, with what was chosen.
  await expect(lines(page)).toHaveCount(300);
  await expect(marked(page)).toHaveCount(9);
  await expect(card(page)).toBeVisible();
  const before = sourceReads(api).length;
  await page.clock.runFor(59_000);
  expect(sourceReads(api)).toHaveLength(before);
  api.answer("get", "/reports/{report_id}/source", numbered(["# Changed", "second line"]));
  await page.clock.runFor(1000);
  await expect(lines(page)).toHaveCount(2);
  await expect(notices(page)).toHaveCount(0);
  await expect(main(page).getByText("confirmed text · 2 lines · frozen 2026-10-23")).toBeVisible();
  // The range of the address is no longer in the text, and the page says so.
  await expect(outside(page)).toHaveText("Lines 52–60 are not in this text, which has 2 lines.");
});

test("the figures' list fails beside the text: the notice at the top with its retry, and the text without its figures", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}/figures", () => broken());
  await page.goto(TEXT);
  await expect(lines(page)).toHaveCount(300);
  await expect(notices(page)).toContainText("The page tries again in 5 seconds.");
  await expect(text(page).getByRole("link", { name: /^Open figure/ })).toHaveCount(0);
  answerReport(api);
  await notices(page).getByRole("button", { name: "Try again now" }).click();
  await expect(text(page).getByRole("link", { name: /^Open figure/ })).toHaveCount(4);
  await expect(notices(page)).toHaveCount(0);
  expect(listReads(api)).toHaveLength(2);
  expect(sourceReads(api)).toHaveLength(1);
});

for (const [state, words, link] of [
  ["ingesting", "The report is being fetched and converted.", null],
  ["awaiting_review", "The converted text waits to be confirmed.", "Confirm the text"],
  ["failed", "A stage failed before the text was confirmed.", null],
] as const) {
  test(`a report that is ${state} and has no confirmed text: the tab says so and asks the service nothing`, async ({
    page,
    api,
  }) => {
    await open(page, api, { address: TEXT, report: unready(state, { confirmed_at: null }) });
    await expect(main(page).getByText("No confirmed text yet", { exact: true })).toBeVisible();
    await expect(main(page).getByText(words, { exact: true })).toBeVisible();
    await expect(text(page)).toHaveCount(0);
    const review = main(page).getByRole("link", { name: "Confirm the text" });
    if (link === null) await expect(review).toHaveCount(0);
    else await expect(review).toHaveAttribute("href", `/app/review/${ID}/text`);
    expect(sourceReads(api)).toHaveLength(0);
    expect(listReads(api)).toHaveLength(0);
  });
}

test("a report whose text is confirmed and whose evidence is not there yet shows the text without citations", async ({
  page,
  api,
}) => {
  await open(page, api, { address: `${TEXT}?lines=52-60`, report: unready("enriching") });
  await expect(lines(page)).toHaveCount(300);
  await expect(marked(page)).toHaveCount(9);
  await expect(text(page).locator('button[id^="L"]')).toHaveCount(0);
  await expect(card(page)).toHaveCount(0);
  expect(evidenceReads(api)).toHaveLength(0);
  // A reader waiting on an operator is offered no way to the review page here.
  await expect(main(page).getByRole("link", { name: "Confirm the text" })).toHaveCount(0);
});

test("when a followed job ends, the text and the figures are read again; what is chosen stays", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let done = false;
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}", () =>
    report({ latest_job: latestJob(435, "figure_enrichment", done ? "succeeded" : "running") }),
  );
  await page.goto(`${TEXT}?lines=52-60`);
  await expect(marked(page)).toHaveCount(9);
  expect(sourceReads(api)).toHaveLength(1);
  await page.clock.runFor(5000);
  await expect.poll(() => reads(api).length).toBe(2);
  expect(sourceReads(api)).toHaveLength(1);
  done = true;
  api.answer("get", "/reports/{report_id}/figures", { figures: figures().slice(0, 1), capture: null });
  // The clock is moved until the report's next read has said that the job ended:
  // the read before it may be answered a moment after the clock was last moved.
  await expect(async () => {
    await page.clock.runFor(1000);
    expect(sourceReads(api).length).toBe(2);
  }).toPass();
  await expect.poll(() => listReads(api).length).toBe(2);
  // The new list is on the page, and the text never left it.
  await expect(text(page).getByRole("link", { name: /^Open figure/ })).toHaveCount(1);
  await expect(marked(page)).toHaveCount(9);
  await expect(card(page)).toBeVisible();
  await expect(main(page).getByRole("status").filter({ hasText: "Loading" })).toHaveCount(0);
});

test("a job that ends while the text waits to be read again does not cut the wait short", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let done = false;
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}", () =>
    report({ latest_job: latestJob(435, "figure_enrichment", done ? "succeeded" : "running") }),
  );
  await page.goto(TEXT);
  await expect(lines(page)).toHaveCount(300);
  // A later read of the text is refused, with a wait of a minute.
  api.answer("get", "/reports/{report_id}/source", () => limited(60));
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notices(page)).toContainText("Too many requests");
  const before = sourceReads(api).length;
  const evidenceBefore = evidenceReads(api).length;

  // The job ends: the evidence is read again, and the text keeps its wait.
  done = true;
  await expect(async () => {
    await page.clock.runFor(1000);
    expect(evidenceReads(api).length).toBe(evidenceBefore + 1);
  }).toPass();
  await page.clock.runFor(40_000);
  expect(sourceReads(api)).toHaveLength(before);
  await expect(notices(page)).toContainText("Too many requests");

  // The minute over, the text is asked for again.
  api.answer("get", "/reports/{report_id}/source", numbered(["# Changed", "second line"]));
  await page.clock.runFor(20_000);
  await expect.poll(() => sourceReads(api).length).toBe(before + 1);
  await expect(lines(page)).toHaveCount(2);
  await expect(notices(page)).toHaveCount(0);
});

test("from a report to another: a text answered late for the first is never shown under the second", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReport(api);
  const gate = held();
  api.answer("get", "/reports/{report_id}", (call) =>
    call.params["report_id"] === "171"
      ? report({ id: 171, title: "The other report", duplicates: [], line_count: 2 })
      : report(),
  );
  api.answer("get", "/reports/{report_id}/source", async (call) => {
    if (call.params["report_id"] === "171") return numbered(["# Other", "the other report's line"], 171);
    await gate.promise;
    return fullText();
  });
  await page.goto(`${TEXT}?panel=details`);
  await expect(details(page)).toBeVisible();
  // To the duplicate (its evidence tab), then to its full text.
  await details(page).getByRole("link", { name: "report 171" }).click();
  await expect(title(page)).toHaveText("The other report");
  await tabs(page).getByRole("link", { name: "Full text" }).click();
  await expect(lines(page)).toHaveCount(2);
  // The first report's request was given up; its answer, sent all the same, changes nothing.
  expect(sourceReads(api)[0]!.aborted).toBe(true);
  gate.release();
  await page.waitForTimeout(300);
  await expect(lines(page)).toHaveCount(2);
  await expect(line(page, 2).locator("span").nth(1)).toHaveText("the other report's line");
  await expect(main(page).getByText("confirmed text · 2 lines", { exact: false })).toBeVisible();
});

test("leaving the tab gives up what it was reading", async ({ page, api }) => {
  await signIn(page, api);
  answerReport(api);
  answerReports(api);
  const gate = held();
  api.answer("get", "/reports/{report_id}/source", async () => {
    await gate.promise;
    return fullText();
  });
  api.answer("get", "/reports/{report_id}/figures", async () => {
    await gate.promise;
    return { figures: [], capture: null };
  });
  await page.goto(TEXT);
  await expect(main(page).getByRole("status").filter({ hasText: "Loading the text…" })).toBeVisible();
  await main(page).getByRole("link", { name: "← Reports" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect.poll(() => sourceReads(api)[0]!.aborted).toBe(true);
  await expect.poll(() => listReads(api)[0]!.aborted).toBe(true);
  gate.release();
});

test("a key refused while the text is shown: the key dialog opens, the text stays, and a new key reads it again", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await open(page, api, { address: `${TEXT}?lines=52-60` });
  await expect(marked(page)).toHaveCount(9);
  api.answer("get", "/reports/{report_id}/source", () => unauthenticated());
  await setVisible(page, false);
  await setVisible(page, true);
  await keyAsked(page);
  expect(await storedKey(page)).toBeNull();
  // The page keeps what it showed, and asks nothing more.
  await expect(lines(page)).toHaveCount(300);
  await expect(marked(page)).toHaveCount(9);
  const before = api.log().length;
  await page.clock.runFor(60_000);
  expect(api.log().length).toBe(before);
  // A reader's key: the text is read again with it.
  answerReport(api);
  api.answer("get", "/keys/current", READER);
  await enterKey(page, "ltdb_another", READER);
  await expect.poll(() => sourceReads(api).at(-1)!.key).toBe("ltdb_another");
  await expect.poll(() => listReads(api).at(-1)!.key).toBe("ltdb_another");
  await expect(lines(page)).toHaveCount(300);
  await expect(card(page)).toBeVisible();
  await expect(keyDialog(page)).toBeHidden();
  await expect(main(page).getByRole("button", { name: "Link to campaign" })).toHaveCount(0);
});

for (const who of [READER, SUBMITTER]) {
  test(`a ${who.role} reads the text, its citations and its figures, and is offered nothing that changes the report`, async ({
    page,
    api,
  }) => {
    await open(page, api, { address: `${TEXT}?lines=96-117`, who });
    await expect(lines(page)).toHaveCount(300);
    await expect(card(page)).toContainText("B17");
    await expect(marked(page)).toHaveCount(22);
    await expect(text(page).getByRole("link", { name: /^Open figure/ })).toHaveCount(4);
    await expect(main(page).getByRole("button", { name: "Link to campaign" })).toHaveCount(0);
    await page.locator('main button[aria-label="More actions"]').click();
    await expect(page.getByRole("menuitem")).toHaveText(["Copy enriched Markdown"]);
    await page.keyboard.press("Escape");
    await line(page, 100).click();
    await expect(card(page)).toContainText("B17");
    expect(writes(api)).toEqual([]);
  });
}

test("the menu's writes work from this tab: 'Edit metadata' saves, and the tab stays as it was", async ({
  page,
  api,
}) => {
  await open(page, api, { address: `${TEXT}?lines=52-60` });
  await expect(card(page)).toBeVisible();
  const changed = report({ title: "A new title" });
  api.answer("patch", "/reports/{report_id}", () => {
    api.answer("get", "/reports/{report_id}", changed);
    return reportOut(changed);
  });
  await choose(page, "Edit metadata");
  const edit = dialog(page, "Edit report details");
  await edit.getByRole("textbox", { name: "Title" }).fill("A new title");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toBeHidden();
  await expect(title(page)).toHaveText("A new title");
  const sent = api.calls("patch", "/reports/{report_id}");
  expect(sent.map((call) => [call.params, call.query, call.body])).toEqual([
    [{ report_id: String(ID) }, {}, { title: "A new title" }],
  ]);
  // The report was read again; the text was not, and what was chosen is still chosen.
  await expect.poll(() => reads(api).length).toBe(2);
  expect(sourceReads(api)).toHaveLength(1);
  await expect(marked(page)).toHaveCount(9);
  await expect(card(page)).toBeVisible();
  await expect(page).toHaveURL(/\/text\?lines=52-60$/);
  // The other controls of the shell are here too.
  await main(page).getByRole("button", { name: "Link to campaign" }).click();
  await expect(dialog(page, "Campaigns for this report")).toBeVisible();
});

test("a line, a heading, a caption, a description and a statement with markup show as text", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  const given = evidence();
  given.behaviors[0]!.statement = `Statement ${MARKUP}`;
  given.behaviors[0]!.sources = [{ start_line: 2, end_line: 3, figure_id: null, figure_ordinal: null }];
  const list = [figure(1, { anchor_line: 3, caption: `Caption ${MARKUP}` })];
  answerReport(api, { evidence: given, figures: list });
  api.answer(
    "get",
    "/reports/{report_id}/source",
    numbered(["# Title", `## Heading ${MARKUP}`, `line ${MARKUP}`, "<script>window.__ran = 1</script>", "![remote](https://example.invalid/x.png)"]),
  );
  api.answer("get", "/reports/{report_id}/figures/{ordinal}", {
    ...figureDetail(1, list),
    description: `Description ${MARKUP}`,
  });
  await page.goto(`${TEXT}?lines=2-3`);
  await expect(line(page, 2).locator("span").nth(1)).toHaveText(`## Heading ${MARKUP}`);
  await expect(line(page, 3).locator("span").nth(1)).toHaveText(`line ${MARKUP}`);
  await expect(line(page, 4).locator("span").nth(1)).toHaveText("<script>window.__ran = 1</script>");
  await expect(line(page, 5).locator("span").nth(1)).toHaveText("![remote](https://example.invalid/x.png)");
  await expect(outline(page).getByRole("link")).toHaveText([`Heading ${MARKUP}L2`]);
  await expect(card(page).locator("p")).toHaveText(`Statement ${MARKUP}`);
  await expect(inText(page, 3)).toContainText(`Description ${MARKUP}`);
  await expect(page.getByRole("img", { name: `Figure F1: Caption ${MARKUP}` })).toBeVisible();
  // The only picture is the figure's own, from a blob address.
  await expect(page.locator('img:not([src^="blob:"])')).toHaveCount(0);
  await expect(page.locator("strong", { hasText: "bold" })).toHaveCount(0);
  await expect(page.locator('a[href^="javascript"]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __ran?: number }).__ran)).toBeUndefined();
});

test("the tab by keyboard: after the tabs come the toggle, the outline, the cited lines and the figures, in the order drawn", async ({
  page,
  api,
}) => {
  await signIn(page, api, OPERATOR);
  answerReport(api);
  api.answer("get", "/reports/{report_id}/source", numbered(["# Title", "## One", "cited", "## Two", "plain"]));
  const given = evidence();
  given.behaviors = [given.behaviors[0]!];
  given.behaviors[0]!.sources = [{ start_line: 3, end_line: 3, figure_id: null, figure_ordinal: null }];
  answerReport(api, { evidence: given, figures: [figure(1, { anchor_line: 5, caption: "Last" })] });
  api.answer("get", "/reports/{report_id}/source", numbered(["# Title", "## One", "cited", "## Two", "plain"]));
  await page.goto(TEXT);
  await expect(lines(page)).toHaveCount(5);
  await tabs(page).getByRole("link", { name: "Figures 4" }).focus();
  const order = [
    toggle(page),
    outline(page).getByRole("link", { name: "One L2" }),
    outline(page).getByRole("link", { name: "Two L4" }),
    line(page, 3),
    text(page).getByRole("link", { name: "Open figure F1" }),
  ];
  for (const next of order) {
    await page.keyboard.press("Tab");
    await expect(next).toBeFocused();
  }
});
