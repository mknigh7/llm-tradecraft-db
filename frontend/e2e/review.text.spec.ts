// Confirm text: the page's reads, its regions and each of its controls.
// What must not happen is in review.text.guard.spec.ts.
import { readFile } from "node:fs/promises";
import type { Download } from "@playwright/test";
import { answerAdd, AS_DRAWN } from "./data/intake";
import { answerQueue } from "./data/queue";
import { answerReport, report as fullReport, TITLE as REPORT_TITLE, unready } from "./data/report";
import {
  afterConfirmation,
  answerReviewText,
  confirmedAs,
  CONVERTED,
  DRAFT,
  draft,
  DRAFTS,
  ID,
  LAST_ID,
  NEXT_ID,
  REPORT,
  reviewed,
  REVISION,
  saved,
  TITLE,
} from "./data/reviewText";
import { empty, expect, held, noAnswer, raw, refuse, reply, signIn, test, TEST_KEY } from "./fixtures";
import {
  address,
  alert,
  area,
  back,
  bar,
  barState,
  broken,
  button,
  chip,
  confirms,
  confirmText,
  conflict,
  converted,
  convertedReads,
  deletes,
  down,
  closeEditor,
  download,
  editText,
  openEditor,
  showConverted,
  side,
  draftReads,
  expectBusy,
  find,
  findButton,
  findCount,
  findField,
  findRow,
  forbidden,
  freeze,
  gutter,
  invalid,
  limited,
  listReads,
  loadSaved,
  MARKUP,
  meta,
  notices,
  open,
  originals,
  pane,
  place,
  preview,
  reject,
  rejecting,
  replace,
  reportReads,
  restore,
  save,
  saves,
  selected,
  skip,
  title,
  type,
  until,
  writes,
} from "./support/reviewTextPage";

const STALE = "The draft has changed since that revision. Fetch it again before saving.";
const numbers = (count: number) =>
  Array.from({ length: count }, (_, index) => String(index + 1)).join("\n");

test("the address opens the page: its regions in the order drawn, and what it asks for", async ({
  page,
  api,
}) => {
  // As it opens: the Preview alone, with the way to the editor.
  await open(page, api, { reading: true });
  await expect(page).toHaveURL(new RegExp(`${address()}$`));
  await expect(title(page)).toHaveText(TITLE);
  await expect(page.locator("main section:visible")).toHaveCount(1);
  await expect(page.locator("main section:visible > div:first-child > h2")).toHaveText("Preview · the saved draft as it will be shown");
  await expect(download(page)).toHaveText("Download original PDF");
  await expect(editText(page)).toHaveText("Edit text");
  await expect(area(page)).toBeHidden();
  await expect(preview(page).locator("h1")).toHaveText(TITLE);
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  await expect(bar(page).locator("button")).toHaveText(["Reject report…", "Confirm text…"]);

  // "Edit text": the editor, with the Preview beside it; the focus is in the text.
  await editText(page).click();
  await expect(area(page)).toBeFocused();
  await expect(back(page)).toHaveAttribute("href", "/app/review");
  await expect(place(page)).toHaveText("Text to confirm · 1 of 4");
  await expect(skip(page)).toHaveAttribute("href", "/app/review/218/text");
  await expect(chip(page)).toHaveText("awaiting review");
  await expect(meta(page)).toHaveText(
    "Sample Publisher One · published 2026-11-06 · PDF · converted to 18 lines of Markdown",
  );
  await expect(page.locator("main section")).toHaveCount(2);
  await expect(page.locator("main section > div:first-child > h2")).toHaveText([
    "Draft Markdown · editable · 30 lines",
  ]);
  await expect(page.locator("main section").last()).toHaveAttribute("aria-label", "Preview");
  const beside = page.getByRole("group", { name: "Beside the draft" });
  await expect(beside.locator("button")).toHaveText(["Preview", "Converter output"]);
  await expect(side(page, "Preview")).toHaveAttribute("aria-pressed", "true");
  await expect(side(page, "Converter output")).toHaveAttribute("aria-pressed", "false");
  await expect(beside.locator("span")).toHaveText("follows the draft as you type");
  await expect(preview(page).locator("h1")).toHaveText(TITLE);
  await expect(download(page)).toHaveText("Download original PDF");

  // The converter's output takes the Preview's place, and gives it back.
  await showConverted(page);
  await expect(side(page, "Converter output")).toHaveAttribute("aria-pressed", "true");
  await expect(beside.locator("span")).toHaveText("read only · not changed by your edits");
  await expect(preview(page)).toHaveCount(0);
  await expect(pane(page, "Converter output").locator("p")).toHaveText(
    "The original is a download and is never shown in the browser. Open it in your own viewer to compare.",
  );
  await expect(converted(page)).toHaveText(CONVERTED);
  expect(await gutter(page, "Converter output").innerText()).toBe(
    Array.from({ length: 18 }, (_, index) => String(index + 1)).join("\n"),
  );
  await expect(area(page)).toHaveValue(DRAFT);
  await expect(area(page)).toHaveAttribute("wrap", "off");
  await expect(area(page)).toHaveAttribute("spellcheck", "false");
  await expect(page.getByRole("textbox", { name: "Draft Markdown" })).toHaveValue(DRAFT);
  expect(await gutter(page, "Draft Markdown").innerText()).toBe(
    Array.from({ length: 30 }, (_, index) => String(index + 1)).join("\n"),
  );
  await expect(find(page)).toBeVisible();
  await expect(restore(page)).toBeVisible();
  await side(page, "Preview").click();
  await expect(preview(page).locator("h1")).toHaveText(TITLE);
  await expect(pane(page, "Converter output")).toHaveCount(0);
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  await expect(bar(page).locator("button")).toHaveText(["Reject report…", "Save draft", "Confirm text…"]);
  await expect(save(page)).toBeVisible();
  await expect(confirmText(page)).toBeVisible();

  // One request each, and nothing written.
  expect(api.log().filter((line) => line !== "GET /keys/current").sort()).toEqual(
    [
      `GET /reports/${ID}`,
      "GET /reports?state=awaiting_review&limit=200",
      `GET /reports/${ID}/draft`,
      `GET /reports/${ID}/converted`,
    ].sort(),
  );
  expect(reportReads(api)[0]!.params).toEqual({ report_id: String(ID) });
  expect(listReads(api)[0]!.query).toEqual({ state: ["awaiting_review"], limit: ["200"] });
  expect(draftReads(api)[0]!.params).toEqual({ report_id: String(ID) });
  expect(convertedReads(api)[0]!.query).toEqual({});
  expect(writes(api)).toEqual([]);
  expect(REVISION).toBe(3);
});

test("a report that does not exist is the whole page, in the service's words, and its texts are not asked for", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  api.answer("get", "/reports/{report_id}", () => refuse(404, "not_found", "Report not found."));
  api.answer("get", "/reports", DRAFTS);
  await page.goto(address(999));
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Report 999 was not found");
  await expect(main).toContainText("Report not found.");
  await expect(main.getByRole("link", { name: "Back to queue" })).toHaveAttribute("href", "/app/review");
  expect(draftReads(api)).toHaveLength(0);
  expect(convertedReads(api)).toHaveLength(0);
  await expect(area(page)).toHaveCount(0);

  // A number no number holds exactly is not asked for at all.
  const before = api.log().length;
  await page.goto("/app/review/900719925474099300/text");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("This report was not found");
  expect(api.log().slice(before).filter((line) => line !== "GET /keys/current")).toEqual([]);
});

for (const [name, report, text, to] of [
  [
    "still being converted",
    reviewed({ state: "ingesting", latest_job: { id: 7, kind: "ingest", state: "running", error: null } }),
    "The report is still being fetched and converted. Its text can be reviewed when that is done.",
    `/app/reports/${ID}`,
  ],
  [
    "confirmed already",
    reviewed({ state: "awaiting_figure_selection", confirmed_at: "2026-11-12T09:00:00Z", line_count: 30 }),
    "Its text was confirmed on 2026-11-12 and is frozen.",
    `/app/reports/${ID}/text`,
  ],
  [
    "failed before its review",
    reviewed({ state: "failed", latest_job: { id: 7, kind: "ingest", state: "failed", error: "fetch_failed" } }),
    "The report failed before its text could be reviewed.",
    `/app/reports/${ID}`,
  ],
] as const) {
  test(`a report that is ${name} says so in place of the editor, and its draft is not asked for`, async ({
    page,
    api,
  }) => {
    await page.clock.install({ time: new Date("2026-11-13T10:00:00Z") });
    await signIn(page, api);
    answerReviewText(api, { report });
    await page.goto(address());
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(
      "This report's text is not waiting to be confirmed",
    );
    await expect(main.locator("h1 + p")).toHaveText(text);
    await expect(main.getByRole("link", { name: "Back to queue" })).toHaveAttribute("href", "/app/review");
    await expect(main.getByRole("link", { name: "Open the report" })).toHaveAttribute("href", to);
    await expect(area(page)).toHaveCount(0);
    expect(draftReads(api)).toHaveLength(0);
    expect(convertedReads(api)).toHaveLength(0);
    expect(writes(api)).toEqual([]);
  });
}

test("'Open the report' and 'Back to queue' on a report whose text is not waiting lead where they say", async ({
  page,
  api,
}) => {
  await page.clock.setFixedTime(new Date("2026-11-13T10:00:00Z"));
  await signIn(page, api);
  const confirmed = reviewed({ state: "ready", confirmed_at: "2026-11-12T09:00:00Z", line_count: 30 });
  answerReviewText(api, { report: confirmed });
  await page.goto(address());
  const main = page.getByRole("main");
  // The report's own page, on its Full text tab: the text is confirmed.
  answerReport(api, { report: fullReport({ id: ID }) });
  await main.getByRole("link", { name: "Open the report" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}/text$`));
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(REPORT_TITLE);
  await expect(main.getByRole("link", { name: "Full text" })).toHaveAttribute("aria-current", "page");

  answerReviewText(api, { report: confirmed });
  await page.goBack();
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(
    "This report's text is not waiting to be confirmed",
  );
  answerQueue(api);
  await main.getByRole("link", { name: "Back to queue" }).click();
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect(page.getByRole("heading", { level: 1, name: "Review queue" })).toBeVisible();
});

test("loading, a report that cannot be read yet, and a draft the service refuses", async ({ page, api }) => {
  await page.clock.install({ time: new Date("2026-11-13T10:00:00Z") });
  await signIn(page, api);
  answerReviewText(api);
  const gate = held();
  let tries = 0;
  api.answer("get", "/reports/{report_id}", async () => {
    tries += 1;
    if (tries === 1) {
      await gate.promise;
      return down();
    }
    return REPORT;
  });
  api.answer("get", "/reports/{report_id}/draft", () =>
    conflict("The report has not been converted yet."),
  );
  await page.goto(address());
  const main = page.getByRole("main");
  await expect(main.getByRole("status")).toHaveText("Loading…");
  gate.release();
  // A failure that may pass, with nothing to show yet: the whole page, tried again by itself.
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("The page could not be loaded");
  await expect(main).toContainText("The page tries again in 5 seconds.");
  await until(page, () => expect(tries).toBe(2));
  // The report is there; its draft is refused: the service's words.
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("The page could not be loaded");
  await expect(main).toContainText("The report has not been converted yet.");
  await expect(main.getByRole("link", { name: "Back to queue" })).toBeVisible();
  await expect(area(page)).toHaveCount(0);
});

test("the conversion fails in its own place and is tried again; the draft can be edited meanwhile", async ({
  page,
  api,
}) => {
  let tries = 0;
  api.answer("get", "/reports/{report_id}/converted", () => {
    tries += 1;
    return down();
  });
  await page.clock.install({ time: new Date("2026-11-13T10:00:00Z") });
  await page.clock.pauseAt(new Date("2026-11-13T10:00:01Z"));
  await signIn(page, api);
  api.answer("get", "/reports/{report_id}", REPORT);
  api.answer("get", "/reports", DRAFTS);
  api.answer("get", "/reports/{report_id}/draft", draft());
  await page.goto(address());
  await openEditor(page);
  await showConverted(page);
  await expect(area(page)).toHaveValue(DRAFT);
  const left = pane(page, "Converter output");
  await expect(left.getByRole("status")).toContainText("The service is not available.");
  await expect(left.getByRole("button", { name: "Try again now" })).toBeVisible();
  await expect(converted(page)).toHaveCount(0);
  // Nothing to restore from yet, and the line under the title waits for the count.
  await expect(restore(page)).toHaveCount(0);
  await expect(meta(page)).toHaveText("Sample Publisher One · published 2026-11-06 · PDF");
  await type(page, "\nstill editable");
  await expect(area(page)).toHaveValue(`${DRAFT}\nstill editable`);

  api.answer("get", "/reports/{report_id}/converted", { markdown: CONVERTED });
  await left.getByRole("button", { name: "Try again now" }).click();
  await expect(converted(page)).toHaveText(CONVERTED);
  await expect(restore(page)).toBeVisible();
  await expect(meta(page)).toContainText("converted to 18 lines of Markdown");
  expect(tries).toBeGreaterThanOrEqual(1);
  // What was typed is still there.
  await expect(area(page)).toHaveValue(`${DRAFT}\nstill editable`);

  // A conversion the service refuses: its words, in the pane.
  api.answer("get", "/reports/{report_id}/converted", () =>
    conflict("The report has not been converted yet."),
  );
  await page.goto(address());
  await openEditor(page);
  await showConverted(page);
  await expect(area(page)).toHaveValue(DRAFT);
  await expect(left.getByRole("alert")).toHaveText("The report has not been converted yet.");
});

test("the list of drafts: a report it does not have, the last draft, and a list that cannot be read", async ({
  page,
  api,
}) => {
  // Not in the list (more than 200 wait, or it was read a moment before): no place, no next.
  await open(page, api, { drafts: DRAFTS.filter((row) => row.id !== ID) });
  await expect(place(page)).toHaveText("Text to confirm");
  await expect(skip(page)).toHaveCount(0);

  // The last of the four: its place, and nothing to skip to.
  answerReviewText(api, { report: reviewed({}, DRAFTS.find((row) => row.id === LAST_ID)!) });
  await page.goto(address(LAST_ID));
  await expect(title(page)).toHaveText("Phishing kit targets identity provider sign-in pages");
  await expect(place(page)).toHaveText("Text to confirm · 4 of 4");
  await expect(skip(page)).toHaveCount(0);
  // A page from the web has no "PDF" in its download's name.
  await expect(download(page)).toHaveText("Download original");
  await expect(meta(page)).toHaveText(
    "Sample Publisher Five · published 2026-11-02 · web page · converted to 18 lines of Markdown",
  );

  // The list fails: the notice at the top, and the page works without it.
  api.answer("get", "/reports", down);
  await page.goto(address());
  await openEditor(page);
  await expect(area(page)).toHaveValue(DRAFT);
  await expect(notices(page)).toContainText(["The service is not available."]);
  await expect(place(page)).toHaveText("Text to confirm");
  await expect(save(page)).toBeVisible();
});

test("a report without a title, a publisher or a date; a title and a publisher with markup show as text", async ({
  page,
  api,
}) => {
  await open(page, api, {
    report: reviewed({ title: null, publisher: null, published_on: null, mime_type: null }),
    title: `Report ${ID}`,
  });
  await expect(meta(page)).toHaveText("converted to 18 lines of Markdown");

  answerReviewText(api, { report: reviewed({ title: MARKUP, publisher: MARKUP }) });
  await page.goto(address());
  await expect(title(page)).toHaveText(MARKUP);
  await expect(meta(page)).toContainText(MARKUP);
  await expect(page.locator("main > div img, main > div a[href^='javascript']")).toHaveCount(0);
});

test("typing: the text is marked as not saved, its lines are counted and numbered, and nothing is sent", async ({
  page,
  api,
}) => {
  await open(page, api);
  await type(page, "\n\nA line the operator added.");
  await expect(area(page)).toHaveValue(`${DRAFT}\n\nA line the operator added.`);
  await expect(barState(page)).toHaveText("Not saved yet. Models see nothing until you confirm.");
  await expect(pane(page, "Draft Markdown").locator("h2")).toHaveText("Draft Markdown · editable · 32 lines");
  expect(await gutter(page, "Draft Markdown").innerText()).toBe(numbers(32));
  // The converter's output is not changed by edits.
  await showConverted(page);
  await expect(converted(page)).toHaveText(CONVERTED);
  await expect(meta(page)).toContainText("converted to 18 lines of Markdown");
  // No autosave: nothing was sent, however long the page waits.
  await page.waitForTimeout(600);
  expect(writes(api)).toEqual([]);
  // Typed back to what was saved, the text is saved again.
  await area(page).fill(DRAFT);
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
});

test("the preview is the renderer's: a table with aligned columns, and HTML, a script link and an image as text", async ({
  page,
  api,
}) => {
  const text = [
    "# Notes",
    "",
    "| Technique | Count |",
    "| :-- | --: |",
    "| T1053.005 | 12 |",
    "",
    '<script>document.title = "injected"</script>',
    '<img src="https://example.com/x.png" onerror="document.title = \'injected\'">',
    "",
    "[click me](javascript:document.title='injected')",
    "",
    "![a figure](https://example.com/figure.png)",
    "",
    "A [link](https://example.com/report) to follow.",
  ].join("\n");
  await open(page, api, { draft: draft(text) });
  const shown = preview(page);
  await expect(shown.locator("table")).toHaveCount(1);
  await expect(shown.locator("td").nth(1)).toHaveCSS("text-align", "right");
  await expect(shown).toContainText('<script>document.title = "injected"</script>');
  await expect(shown.locator("script, img, iframe")).toHaveCount(0);
  await expect(shown.locator('a[href^="javascript"]')).toHaveCount(0);
  await expect(shown).toContainText("click me");
  await expect(shown).toContainText("https://example.com/figure.png");
  const link = shown.locator("a");
  await expect(link).toHaveCount(1);
  await expect(link).toHaveAttribute("href", "https://example.com/report");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  expect(await page.title()).not.toBe("injected");
  // What is typed is what is previewed.
  await type(page, "\n\n## Typed heading");
  await expect(shown.locator("h2")).toHaveText("Typed heading");
});

test("'Save draft' sends the text and the revision, once, and the page holds the next revision", async ({
  page,
  api,
}) => {
  await open(page, api);
  // Nothing changed: nothing to save.
  await save(page).click();
  expect(saves(api)).toHaveLength(0);

  const gate = held();
  api.answer("put", "/reports/{report_id}/draft", async (call) => {
    await gate.promise;
    return saved(call);
  });
  await type(page, "\nA second line.");
  await save(page).dblclick();
  await expectBusy(save(page));
  await expectBusy(confirmText(page));
  await save(page).click({ force: true });
  await save(page).focus();
  await page.keyboard.press("Enter");
  await confirmText(page).click({ force: true });
  await expect(freeze(page)).toHaveCount(0);
  gate.release();
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  await expectBusy(save(page), false);
  expect(saves(api)).toHaveLength(1);
  expect(saves(api)[0]).toMatchObject({ params: { report_id: String(ID) }, query: {}, key: TEST_KEY });
  expect(saves(api)[0]!.body).toEqual({ markdown: `${DRAFT}\nA second line.`, revision: REVISION });
  // The text is as typed; the draft is not read again after the write.
  await expect(area(page)).toHaveValue(`${DRAFT}\nA second line.`);
  expect(draftReads(api)).toHaveLength(1);

  // By keyboard, and with the revision the service answered.
  await type(page, "\nA third.");
  await save(page).focus();
  await page.keyboard.press("Space");
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  expect(saves(api)).toHaveLength(2);
  expect(saves(api)[1]!.body).toEqual({
    markdown: `${DRAFT}\nA second line.\nA third.`,
    revision: REVISION + 1,
  });
  expect(writes(api)).toEqual([`PUT /reports/${ID}/draft`, `PUT /reports/${ID}/draft`]);
});

test("a save the revision check refuses: the service's words after 'Not saved.', the text kept, and 'Load the saved draft'", async ({
  page,
  api,
}) => {
  await open(page, api);
  api.answer("put", "/reports/{report_id}/draft", () => conflict(STALE));
  await type(page, "\nMine.");
  await save(page).click();
  await expect(alert(page)).toHaveText(`Not saved. ${STALE}Load the saved draft`);
  await expect(alert(page).locator("strong")).toHaveText("Not saved.");
  await expect(loadSaved(page)).toBeVisible();
  await expect(area(page)).toHaveValue(`${DRAFT}\nMine.`);
  await expect(barState(page)).toHaveCount(0);
  // The buttons stay: the operator may copy the text, load the draft, and save again.
  await expect(save(page)).toBeVisible();
  await expect(confirmText(page)).toBeVisible();
  expect(saves(api)).toHaveLength(1);
  // The page read the report again, to learn whether it still awaits review; not the draft.
  await expect.poll(() => reportReads(api).length).toBe(2);
  expect(draftReads(api)).toHaveLength(1);
});

test("a save a text rule refuses: the service's words after 'Not saved.', as text, and the text kept", async ({
  page,
  api,
}) => {
  await open(page, api);
  api.answer("put", "/reports/{report_id}/draft", () => invalid(`The text is empty. ${MARKUP}`));
  await area(page).fill("  ");
  await save(page).click();
  await expect(alert(page)).toHaveText(`Not saved. The text is empty. ${MARKUP}`);
  await expect(alert(page).locator("img, a, strong + strong")).toHaveCount(0);
  await expect(loadSaved(page)).toHaveCount(0);
  await expect(area(page)).toHaveValue("  ");
  expect(saves(api)[0]!.body).toEqual({ markdown: "  ", revision: REVISION });
  // The text is the operator's to correct and send again, with the same revision.
  api.answer("put", "/reports/{report_id}/draft", saved);
  await area(page).fill("# Corrected");
  await save(page).click();
  await expect(alert(page)).toHaveCount(0);
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  expect(saves(api)[1]!.body).toEqual({ markdown: "# Corrected", revision: REVISION });
  expect(saves(api)).toHaveLength(2);
});

test("a save that fails otherwise: the page's own words in the notice at the top, or beside the buttons, and the text kept", async ({
  page,
  api,
}) => {
  await open(page, api);
  await type(page, "\nMine.");
  const text = `${DRAFT}\nMine.`;
  for (const [answer, head, words] of [
    [down, "The service is not available.", "Nothing was changed. Try again in a while."],
    [
      broken,
      "The service could not answer.",
      "This is a fault in the service, not in what you did. If it happens again, tell whoever runs it and give the time.",
    ],
    [
      () => limited(30),
      "Too many requests.",
      "This key has reached its request limit. Nothing was changed. Try again in 30 seconds.",
    ],
    [
      noAnswer,
      "No connection to the service.",
      "It is not known whether the change was stored. Read the page again before trying once more.",
    ],
  ] as const) {
    api.answer("put", "/reports/{report_id}/draft", answer);
    await save(page).click();
    await expect(notices(page)).toHaveText([`${head} ${words}`]);
    await expect(alert(page)).toHaveCount(0);
    await expect(area(page)).toHaveValue(text);
    await expect(barState(page)).toHaveText("Not saved yet. Models see nothing until you confirm.");
  }
  // Each press sent one request, and none was sent again by the page.
  expect(saves(api)).toHaveLength(4);

  // A 403 and a 413: beside the buttons, the first in the page's words, the second in the service's.
  api.answer("put", "/reports/{report_id}/draft", forbidden);
  await save(page).click();
  await expect(alert(page)).toHaveText(
    "Not saved. This key is not allowed to do that. An operator key is needed.",
  );
  await expect(notices(page)).toHaveCount(0);
  api.answer("put", "/reports/{report_id}/draft", () =>
    refuse(413, "too_large", "The request body is larger than the limit."),
  );
  await save(page).click();
  await expect(alert(page)).toHaveText("Not saved. The request body is larger than the limit.");
  await expect(loadSaved(page)).toHaveCount(0);
  await expect(area(page)).toHaveValue(text);
  expect(saves(api)).toHaveLength(6);
});

test("'Load the saved draft' asks before it replaces unsaved text, then puts the service's draft and its revision on the page", async ({
  page,
  api,
}) => {
  await open(page, api);
  api.answer("put", "/reports/{report_id}/draft", () => conflict(STALE));
  await type(page, "\nMine.");
  await save(page).click();
  await expect(loadSaved(page)).toBeVisible();
  const theirs = `${DRAFT}\nSaved somewhere else.`;
  api.answer("get", "/reports/{report_id}/draft", draft(theirs, 7));

  // By keyboard: the question; Escape keeps the text and gives the focus back.
  await loadSaved(page).focus();
  await page.keyboard.press("Enter");
  const asks = replace(page);
  await expect(asks).toBeVisible();
  await expect(asks).toContainText(
    "The text you changed is not saved. Loading the saved draft replaces it with the draft as the service holds it.",
  );
  await page.keyboard.press("Escape");
  await expect(asks).toBeHidden();
  await expect(loadSaved(page)).toBeFocused();
  await expect(area(page)).toHaveValue(`${DRAFT}\nMine.`);
  // "Keep my text" too.
  await loadSaved(page).click();
  await button(asks, "Keep my text").click();
  await expect(asks).toBeHidden();
  await expect(area(page)).toHaveValue(`${DRAFT}\nMine.`);
  expect(draftReads(api)).toHaveLength(1);

  await loadSaved(page).click();
  await button(asks, "Replace the text").click();
  await expect(area(page)).toHaveValue(theirs);
  await expect(alert(page)).toHaveCount(0);
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  await expect(preview(page)).toContainText("Saved somewhere else.");
  expect(draftReads(api)).toHaveLength(2);
  expect(draftReads(api)[1]).toMatchObject({ params: { report_id: String(ID) }, query: {} });

  // The next save is made from the revision that was loaded.
  api.answer("put", "/reports/{report_id}/draft", saved);
  await type(page, "\nAnd mine again.");
  await save(page).click();
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  expect(saves(api).at(-1)!.body).toEqual({ markdown: `${theirs}\nAnd mine again.`, revision: 7 });
});

test("a saved draft that cannot be loaded says so after 'Not loaded.', and the text stays", async ({
  page,
  api,
}) => {
  await open(page, api);
  api.answer("post", "/reports/{report_id}/confirm", () => conflict(STALE));
  // Nothing unsaved: a confirmation the revision check refuses, then the load at once.
  await confirmText(page).click();
  await button(freeze(page), "Confirm and freeze").click();
  await expect(alert(page)).toHaveText(`Not confirmed. ${STALE}Load the saved draft`);
  api.answer("get", "/reports/{report_id}/draft", () => refuse(404, "not_found", "Report not found."));
  api.answer("get", "/reports/{report_id}", REPORT);
  await loadSaved(page).click();
  await expect(replace(page)).toHaveCount(0);
  await expect(alert(page)).toContainText("Not loaded. Report not found.");
  await expect(area(page)).toHaveValue(DRAFT);
  api.answer("get", "/reports/{report_id}/draft", down);
  await loadSaved(page).click();
  await expect(notices(page)).toContainText(["The service is not available."]);
  await expect(area(page)).toHaveValue(DRAFT);
});

test("'Restore conversion' puts the converter's output in the text area: at once over saved text, after a question over unsaved text", async ({
  page,
  api,
}) => {
  await open(page, api);
  const requests = api.log().length;
  // Saved text: replaced at once, and marked as not saved.
  await restore(page).click();
  await expect(replace(page)).toHaveCount(0);
  await expect(area(page)).toHaveValue(CONVERTED);
  await expect(barState(page)).toHaveText("Not saved yet. Models see nothing until you confirm.");
  await expect(pane(page, "Draft Markdown").locator("h2")).toHaveText("Draft Markdown · editable · 18 lines");
  await expect(preview(page)).toContainText("Page 1 of 14");
  // The text is the conversion already: nothing to ask.
  await restore(page).click();
  await expect(replace(page)).toHaveCount(0);

  // Unsaved text of the operator's own: the question, by keyboard.
  await type(page, "\nMine.");
  await restore(page).focus();
  await page.keyboard.press("Enter");
  const asks = replace(page);
  await expect(asks).toContainText(
    "The text you changed is not saved. Restoring the conversion replaces it with the converter's output.",
  );
  await page.keyboard.press("Escape");
  await expect(asks).toBeHidden();
  await expect(restore(page)).toBeFocused();
  await expect(area(page)).toHaveValue(`${CONVERTED}\nMine.`);
  await restore(page).click();
  await button(asks, "Keep my text").click();
  await expect(area(page)).toHaveValue(`${CONVERTED}\nMine.`);
  await restore(page).click();
  await button(asks, "Replace the text").click();
  await expect(area(page)).toHaveValue(CONVERTED);
  // The conversion was on the page: nothing was asked of the service, and nothing written.
  expect(api.log().slice(requests)).toEqual([]);

  // Saving it sends it as any text, from the revision the page holds.
  api.answer("put", "/reports/{report_id}/draft", saved);
  await save(page).click();
  await expect(barState(page)).toHaveText(
    "This is the conversion, not edited. Models see nothing until you confirm.",
  );
  expect(saves(api)[0]!.body).toEqual({ markdown: CONVERTED, revision: REVISION });
});

test("'Find' by keyboard: matches counted, Enter and Shift+Enter go through them, Escape closes and the focus returns", async ({
  page,
  api,
}) => {
  await open(page, api);
  await find(page).focus();
  await expect(find(page)).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Enter");
  await expect(findRow(page)).toBeVisible();
  await expect(find(page)).toHaveAttribute("aria-expanded", "true");
  await expect(findField(page)).toBeFocused();
  await expect(findCount(page)).toHaveText("");

  await page.keyboard.type("INSTALLER");
  await expect(findCount(page)).toHaveText("4");
  await page.keyboard.press("Enter");
  await expect(findCount(page)).toHaveText("1 of 4 · line 8");
  expect(await selected(page)).toBe("installer");
  await expect(gutter(page, "Draft Markdown").locator("span")).toHaveText("8");
  await expect(findField(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(findCount(page)).toHaveText("2 of 4 · line 14");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(findCount(page)).toHaveText("4 of 4 · line 20");
  // Round to the first, and back to the last.
  await page.keyboard.press("Enter");
  await expect(findCount(page)).toHaveText("1 of 4 · line 8");
  await page.keyboard.press("Shift+Enter");
  await expect(findCount(page)).toHaveText("4 of 4 · line 20");
  expect(await area(page).evaluate((field: HTMLTextAreaElement) => field.selectionStart)).toBe(
    DRAFT.lastIndexOf("installer"),
  );
  // The numbers of the gutter are whole, with the match's line marked.
  expect(await gutter(page, "Draft Markdown").innerText()).toBe(numbers(30));

  // Tab from the field reaches the text area, where the match is selected.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(area(page)).toBeFocused();
  expect(await selected(page)).toBe("installer");

  await findField(page).focus();
  await page.keyboard.press("Escape");
  await expect(findRow(page)).toHaveCount(0);
  await expect(find(page)).toBeFocused();
  await expect(gutter(page, "Draft Markdown").locator("span")).toHaveCount(0);
  // The text was only read.
  await expect(area(page)).toHaveValue(DRAFT);
  expect(writes(api)).toEqual([]);
});

test("'Find' by mouse: 'Next' from the caret, 'Previous', nothing found, a text that changes, 'Close'", async ({
  page,
  api,
}) => {
  await open(page, api);
  // The caret after the second "installer": "Next" starts from there.
  await area(page).evaluate((field: HTMLTextAreaElement, at: number) => {
    field.focus();
    field.setSelectionRange(at, at);
  }, DRAFT.indexOf("## Stage one"));
  await find(page).click();
  await findField(page).fill("installer");
  await findButton(page, "Next").click();
  await expect(findCount(page)).toHaveText("3 of 4 · line 18");
  await findButton(page, "Previous").click();
  await expect(findCount(page)).toHaveText("2 of 4 · line 14");
  expect(await selected(page)).toBe("installer");

  await findField(page).fill("no such words");
  await expect(findCount(page)).toHaveText("No matches");
  await findButton(page, "Next").click();
  await expect(findCount(page)).toHaveText("No matches");
  await expect(gutter(page, "Draft Markdown").locator("span")).toHaveCount(0);

  // The matches are of the text as it is typed.
  await findField(page).fill("rundll32");
  await expect(findCount(page)).toHaveText("2");
  await type(page, "\nrundll32 again");
  await expect(findCount(page)).toHaveText("3");
  // "Find" while the row is open gives its field the focus.
  await find(page).click();
  await expect(findField(page)).toBeFocused();

  await findButton(page, "Close").click();
  await expect(findRow(page)).toHaveCount(0);
  await expect(find(page)).toBeFocused();
});

async function bytes(download: Download): Promise<Buffer> {
  return readFile(await download.path());
}

test("'Download original PDF' fetches the file with the key and saves it under the service's name", async ({
  page,
  api,
}) => {
  const original = Buffer.from("%PDF-1.7\nthe original bytes\n");
  await open(page, api);
  api.answer("get", "/reports/{report_id}/original", () =>
    raw(original, "application/octet-stream", {
      "Content-Disposition": `attachment; filename="report-${ID}-loader-chain.pdf"`,
      "X-Content-Type-Options": "nosniff",
    }),
  );
  const saving = page.waitForEvent("download");
  await download(page).focus();
  await page.keyboard.press("Enter");
  const file = await saving;
  expect(file.suggestedFilename()).toBe(`report-${ID}-loader-chain.pdf`);
  expect((await bytes(file)).equals(original)).toBe(true);
  expect(file.url()).toMatch(/^blob:/);
  expect(originals(api)).toHaveLength(1);
  expect(originals(api)[0]).toMatchObject({ params: { report_id: String(ID) }, query: {}, key: TEST_KEY });
  // What the download came to is said under the heading of the pane beside the editor.
  const left = page.locator("main section").last();
  await expect(left.getByRole("status")).toHaveText(
    `The original file was saved as report-${ID}-loader-chain.pdf.`,
  );
  // The text was not touched.
  await expect(area(page)).toHaveValue(DRAFT);

  // Refused: the service's words under the note. Failing: the notice at the top.
  api.answer("get", "/reports/{report_id}/original", () =>
    conflict("The report has not been fetched yet."),
  );
  await download(page).click();
  await expect(left.getByRole("alert")).toHaveText("The report has not been fetched yet.");
  api.answer("get", "/reports/{report_id}/original", down);
  await download(page).click();
  await expect(notices(page)).toHaveText([
    "The service is not available. Nothing was changed. Try again in a while.",
  ]);
  expect(originals(api)).toHaveLength(3);
});

test("'Confirm text…' asks first: the dialog by mouse and by keyboard, 'Keep editing' and Escape leave it, and nothing is sent", async ({
  page,
  api,
}) => {
  await open(page, api);
  await confirmText(page).click();
  const dialog = freeze(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading")).toHaveText("Confirm and freeze this text?");
  await expect(dialog.locator("p")).toHaveText(
    "All 30 lines are frozen as they are now. Every behavior and citation will point at these line numbers, so the text cannot be edited afterwards.",
  );
  await expect(dialog.locator("li")).toHaveText([
    "Figure capture starts straight away.",
    "The report comes back to this queue once, for figure selection.",
  ]);
  await expect(dialog.getByRole("button")).toHaveText(["Keep editing", "Confirm and freeze"]);
  await button(dialog, "Keep editing").click();
  await expect(dialog).toBeHidden();
  await expect(confirmText(page)).toBeFocused();

  // By keyboard; the count is of the text as it is typed.
  await type(page, "\nOne more.");
  await confirmText(page).focus();
  await page.keyboard.press("Enter");
  await expect(dialog.locator("p")).toContainText("All 31 lines are frozen as they are now.");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(confirmText(page)).toBeFocused();
  // A press beside the dialog keeps editing too.
  await page.keyboard.press("Space");
  await expect(dialog).toBeVisible();
  await page.mouse.click(20, 20);
  await expect(dialog).toBeHidden();
  await expect(area(page)).toHaveValue(`${DRAFT}\nOne more.`);
  expect(writes(api)).toEqual([]);

  // One line is not "all 1 lines".
  await area(page).fill("# One");
  await confirmText(page).click();
  await expect(dialog.locator("p")).toContainText("The one line is frozen as it is now.");
});

test("'Confirm and freeze' confirms the saved revision, once: the green bar, the chip, and the text read-only", async ({
  page,
  api,
}) => {
  await open(page, api);
  const gate = held();
  api.answer("post", "/reports/{report_id}/confirm", async () => {
    await gate.promise;
    return reply(confirmedAs(30), 202);
  });
  await confirmText(page).click();
  const dialog = freeze(page);
  const confirm = button(dialog, "Confirm and freeze");
  await confirm.dblclick();
  await expectBusy(confirm);
  await confirm.click({ force: true });
  await confirm.focus();
  await page.keyboard.press("Enter");
  api.answer("get", "/reports/{report_id}", afterConfirmation(30));
  gate.release();
  await expect(dialog).toBeHidden();
  expect(confirms(api)).toHaveLength(1);
  expect(confirms(api)[0]).toMatchObject({ params: { report_id: String(ID) }, query: {}, key: TEST_KEY });
  expect(confirms(api)[0]!.body).toEqual({ revision: REVISION });
  // Nothing unsaved: no save was sent before it.
  expect(writes(api)).toEqual([`POST /reports/${ID}/confirm`]);

  const done = bar(page);
  await expect(done).toHaveAttribute("role", "status");
  await expect(done).toHaveText(
    "Text confirmed. 30 lines are frozen and figure capture has started.Back to queueNext draft · 2 of 4",
  );
  await expect(chip(page)).toHaveText("capturing figures");
  await expect(area(page)).toHaveValue(DRAFT);
  await expect(area(page)).toHaveAttribute("readonly", "");
  await expect(pane(page, "Draft Markdown").locator("h2")).toHaveText("Draft Markdown · confirmed · 30 lines");
  await expect(restore(page)).toHaveCount(0);
  await expect(save(page)).toHaveCount(0);
  await expect(confirmText(page)).toHaveCount(0);
  // Find still reads the text.
  await expect(find(page)).toBeVisible();
  // The report is read again after the write; the draft is not.
  await expect.poll(() => reportReads(api).length).toBeGreaterThanOrEqual(2);
  expect(draftReads(api)).toHaveLength(1);
});

test("while a confirmation is under way the text cannot be changed, also with its dialog closed; what is frozen is what is shown", async ({
  page,
  api,
}) => {
  await open(page, api);
  const gate = held();
  api.answer("post", "/reports/{report_id}/confirm", async () => {
    await gate.promise;
    return reply(confirmedAs(30), 202);
  });
  await confirmText(page).click();
  const dialog = freeze(page);
  await button(dialog, "Confirm and freeze").click();
  await expectBusy(button(dialog, "Confirm and freeze"));
  // The dialog is left while the request is under way.
  await button(dialog, "Keep editing").click();
  await expect(dialog).toBeHidden();
  await expect(area(page)).toHaveAttribute("readonly", "");
  await area(page).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("A correction too late.");
  await expect(area(page)).toHaveValue(DRAFT);

  api.answer("get", "/reports/{report_id}", afterConfirmation(30));
  gate.release();
  await expect(bar(page)).toContainText("Text confirmed.");
  await expect(area(page)).toHaveValue(DRAFT);
  expect(writes(api)).toEqual([`POST /reports/${ID}/confirm`]);
});

test("a confirmation that fails gives the text back to be changed", async ({ page, api }) => {
  await open(page, api);
  api.answer("post", "/reports/{report_id}/confirm", () =>
    refuse(503, "unavailable", "The service is temporarily unavailable."),
  );
  await confirmText(page).click();
  await button(freeze(page), "Confirm and freeze").click();
  await expect(freeze(page)).toBeHidden();
  await expect(area(page)).not.toHaveAttribute("readonly", "");
  await area(page).focus();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("x");
  await expect(area(page)).toHaveValue(`${DRAFT}x`);
});

test("with unsaved text the draft is saved first and the new revision confirmed", async ({ page, api }) => {
  await open(page, api);
  api.answer("put", "/reports/{report_id}/draft", saved);
  api.answer("post", "/reports/{report_id}/confirm", () => reply(confirmedAs(31), 202));
  await type(page, "\nThe last line.");
  await confirmText(page).click();
  await button(freeze(page), "Confirm and freeze").click();
  await expect(bar(page)).toContainText("Text confirmed. 31 lines are frozen and figure capture has started.");
  expect(writes(api)).toEqual([`PUT /reports/${ID}/draft`, `POST /reports/${ID}/confirm`]);
  expect(saves(api)[0]!.body).toEqual({ markdown: `${DRAFT}\nThe last line.`, revision: REVISION });
  expect(confirms(api)[0]!.body).toEqual({ revision: REVISION + 1 });
  await expect(area(page)).toHaveValue(`${DRAFT}\nThe last line.`);
  // Nothing is unsaved any more: the page is left without a question.
  answerQueue(api);
  await back(page).click();
  await expect(page).toHaveURL(/\/app\/review$/);
});

test("a confirmation that is refused closes its dialog and says why in the bar; a save refused before it stops there", async ({
  page,
  api,
}) => {
  await open(page, api);
  api.answer("post", "/reports/{report_id}/confirm", () =>
    conflict(`The report already has a job in progress. ${MARKUP}`),
  );
  await confirmText(page).click();
  await button(freeze(page), "Confirm and freeze").click();
  await expect(freeze(page)).toBeHidden();
  await expect(alert(page)).toHaveText(
    `Not confirmed. The report already has a job in progress. ${MARKUP}Load the saved draft`,
  );
  await expect(alert(page).locator("img, a")).toHaveCount(0);
  await expect(chip(page)).toHaveText("awaiting review");
  await expect(area(page)).not.toHaveAttribute("readonly", "");
  expect(confirms(api)).toHaveLength(1);

  // The dialog can be opened again after a refusal.
  await confirmText(page).click();
  await expect(freeze(page)).toBeVisible();
  await button(freeze(page), "Keep editing").click();

  // Unsaved text that a text rule refuses: "Not saved.", and no confirmation is sent.
  api.answer("put", "/reports/{report_id}/draft", () => invalid("The text is empty."));
  await area(page).fill("");
  await confirmText(page).click();
  await button(freeze(page), "Confirm and freeze").click();
  await expect(freeze(page)).toBeHidden();
  await expect(alert(page)).toHaveText("Not saved. The text is empty.");
  expect(confirms(api)).toHaveLength(1);
  expect(saves(api)).toHaveLength(1);

  // A failure that may pass: the notice at the top, and the dialog closed.
  api.answer("put", "/reports/{report_id}/draft", saved);
  api.answer("post", "/reports/{report_id}/confirm", down);
  await area(page).fill("# Text");
  await confirmText(page).click();
  await button(freeze(page), "Confirm and freeze").click();
  await expect(freeze(page)).toBeHidden();
  await expect(notices(page)).toHaveText([
    "The service is not available. Nothing was changed. Try again in a while.",
  ]);
  // The save before it was stored: the page holds its revision, and says the draft is saved.
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  api.answer("post", "/reports/{report_id}/confirm", () => reply(confirmedAs(1), 202));
  await confirmText(page).click();
  await button(freeze(page), "Confirm and freeze").click();
  await expect(bar(page)).toContainText("Text confirmed. 1 line is frozen and figure capture has started.");
  expect(confirms(api).at(-1)!.body).toEqual({ revision: REVISION + 1 });
  expect(saves(api)).toHaveLength(2);
});

test("'Reject report…' asks first: what goes with the report, 'Keep the report' and Escape leave it, and nothing is sent", async ({
  page,
  api,
}) => {
  await open(page, api, { title: MARKUP, report: reviewed({ title: MARKUP }) });
  await reject(page).click();
  const dialog = rejecting(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading")).toHaveText("Reject this report?");
  // The title as text, whatever it holds.
  await expect(dialog.locator("p")).toHaveText(`"${MARKUP}" is removed for good. This cannot be undone.`);
  await expect(dialog.locator("img, a")).toHaveCount(0);
  await expect(dialog.locator("li")).toHaveText([
    "The original file, the text, the figures and everything extracted from them are deleted.",
    "Its links to campaigns, if it had any, are removed.",
    "Briefs that cite it keep their content. Their references to this report are marked as lost.",
    "A job running for this report is stopped.",
  ]);
  await expect(dialog.getByRole("button")).toHaveText(["Keep the report", "Delete report"]);
  await button(dialog, "Keep the report").click();
  await expect(dialog).toBeHidden();
  await expect(reject(page)).toBeFocused();

  // With text that is not saved, the dialog says that it goes too.
  await type(page, "\nOne more.");
  await reject(page).focus();
  await page.keyboard.press("Enter");
  await expect(dialog.locator("li").first()).toHaveText(
    "The text you changed is not saved, and is lost with the report.",
  );
  await expect(dialog.locator("li")).toHaveCount(5);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(reject(page)).toBeFocused();
  await expect(area(page)).toHaveValue(`${DRAFT}\nOne more.`);
  expect(writes(api)).toEqual([]);
});

test("'Delete report' deletes the report, once, and the page goes to the queue; unsaved text is not asked about", async ({
  page,
  api,
}) => {
  await open(page, api);
  await type(page, "\nText that goes with the report.");
  const answer = held();
  api.answer("delete", "/reports/{report_id}", async () => {
    await answer.promise;
    return empty();
  });
  answerQueue(api);
  await reject(page).click();
  await button(rejecting(page), "Delete report").click();
  // Under way: nothing else of the page is sent, and a second press sends nothing.
  await expectBusy(button(rejecting(page), "Delete report"));
  await button(rejecting(page), "Delete report").click({ force: true });
  // It cannot be taken back: the dialog stays over the text until the service has answered.
  await expectBusy(button(rejecting(page), "Keep the report"));
  await button(rejecting(page), "Keep the report").click({ force: true });
  await page.keyboard.press("Escape");
  await page.mouse.click(20, 20);
  await expect(rejecting(page)).toBeVisible();
  answer.release();
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect(page.locator("main h1")).toHaveText("Review queue");
  // The text went with the report: no question before the page is left.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(deletes(api)).toHaveLength(1);
  expect(deletes(api)[0]!.params).toEqual({ report_id: String(ID) });
  expect(writes(api)).toEqual([`DELETE /reports/${ID}`]);
  // Nothing was saved first.
  expect(saves(api)).toHaveLength(0);
});

test("a deletion that is refused closes its dialog and says why in the bar, or in the notice; the text stays", async ({
  page,
  api,
}) => {
  await open(page, api);
  await type(page, "\nMine.");
  api.answer("delete", "/reports/{report_id}", forbidden);
  await reject(page).click();
  await button(rejecting(page), "Delete report").click();
  await expect(rejecting(page)).toBeHidden();
  await expect(alert(page)).toContainText("Not deleted.");
  await expect(page).toHaveURL(new RegExp(`${address()}$`));
  await expect(area(page)).toHaveValue(`${DRAFT}\nMine.`);
  expect(deletes(api)).toHaveLength(1);

  // A failure that may pass: the notice at the top.
  api.answer("delete", "/reports/{report_id}", down);
  await reject(page).click();
  await button(rejecting(page), "Delete report").click();
  await expect(rejecting(page)).toBeHidden();
  await expect(notices(page)).toHaveText([
    "The service is not available. Nothing was changed. Try again in a while.",
  ]);
  await expect(alert(page)).toHaveCount(0);
  expect(deletes(api)).toHaveLength(2);

  // A save takes the last refusal off, and the report can then be rejected.
  api.answer("put", "/reports/{report_id}/draft", saved);
  await save(page).click();
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  await expect(notices(page)).toHaveCount(0);
  api.answer("delete", "/reports/{report_id}", () => empty());
  answerQueue(api);
  await reject(page).click();
  await button(rejecting(page), "Delete report").click();
  await expect(page).toHaveURL(/\/app\/review$/);
  expect(deletes(api)).toHaveLength(3);
});

test("after the confirmation: 'Back to queue' and 'Next draft' lead on, and the last draft offers the queue alone", async ({
  page,
  api,
}) => {
  await open(page, api);
  api.answer("post", "/reports/{report_id}/confirm", () => reply(confirmedAs(30), 202));
  await confirmText(page).click();
  await button(freeze(page), "Confirm and freeze").click();
  const done = bar(page);
  const next = done.getByRole("link", { name: "Next draft · 2 of 4" });
  await expect(next).toHaveAttribute("href", `/app/review/${NEXT_ID}/text`);
  await expect(done.getByRole("link", { name: "Back to queue" })).toHaveAttribute("href", "/app/review");
  // The place in the queue stays as it was when the text was confirmed.
  await expect(place(page)).toHaveText("Text to confirm · 1 of 4");

  // "Next draft": the next report's page, with its own text.
  const second = DRAFTS.find((row) => row.id === NEXT_ID)!;
  api.answer("get", "/reports/{report_id}", (call) =>
    call.params["report_id"] === String(NEXT_ID) ? reviewed({}, second) : afterConfirmation(30),
  );
  api.answer("get", "/reports", DRAFTS.filter((row) => row.id !== ID));
  api.answer("get", "/reports/{report_id}/draft", draft("# The second draft", 1));
  await next.click();
  await expect(page).toHaveURL(new RegExp(`${address(NEXT_ID)}$`));
  await expect(title(page)).toHaveText("Credential theft from browser stores at scale");
  await openEditor(page);
  await expect(area(page)).toHaveValue("# The second draft");
  await expect(place(page)).toHaveText("Text to confirm · 1 of 3");
  await expect(chip(page)).toHaveText("awaiting review");
  await expect(save(page)).toBeVisible();

  // The last draft confirmed: "Back to queue" alone, which opens the queue.
  answerReviewText(api, { drafts: [DRAFTS.find((row) => row.id === ID)!] });
  await page.goto(address());
  await expect(place(page)).toHaveText("Text to confirm · 1 of 1");
  await confirmText(page).click();
  await button(freeze(page), "Confirm and freeze").click();
  await expect(bar(page).getByRole("link")).toHaveText(["Back to queue"]);
  answerQueue(api);
  await bar(page).getByRole("link", { name: "Back to queue" }).click();
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect(page.getByRole("heading", { level: 1, name: "Review queue" })).toBeVisible();
});

test("'Skip to next draft' and '← Review queue' lead where they say, by keyboard", async ({ page, api }) => {
  await open(page, api);
  const second = DRAFTS.find((row) => row.id === NEXT_ID)!;
  api.answer("get", "/reports/{report_id}", (call) =>
    call.params["report_id"] === String(NEXT_ID) ? reviewed({}, second) : REPORT,
  );
  api.answer("get", "/reports/{report_id}/draft", (call) =>
    call.params["report_id"] === String(NEXT_ID) ? draft("# The second draft", 1) : draft(),
  );
  await skip(page).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`${address(NEXT_ID)}$`));
  await expect(title(page)).toHaveText("Credential theft from browser stores at scale");
  await expect(place(page)).toHaveText("Text to confirm · 2 of 4");
  await expect(skip(page)).toHaveAttribute("href", "/app/review/221/text");
  await openEditor(page);
  await expect(area(page)).toHaveValue("# The second draft");
  // Back shows the first report again, with its own text.
  await page.goBack();
  await expect(title(page)).toHaveText(TITLE);
  await openEditor(page);
  await expect(area(page)).toHaveValue(DRAFT);

  answerQueue(api);
  await back(page).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect(page.getByRole("heading", { level: 1, name: "Review queue" })).toBeVisible();
});

test("the ways to the page: the queue's 'Review text', Add a report's, and a waiting report's 'Confirm the text'", async ({
  page,
  api,
}) => {
  await page.clock.setFixedTime(new Date("2026-11-13T10:00:00Z"));
  await signIn(page, api);
  // The queue's row for the report that has waited longest.
  answerQueue(api);
  api.answer("get", "/reports/{report_id}", REPORT);
  api.answer("get", "/reports/{report_id}/draft", draft());
  api.answer("get", "/reports/{report_id}/converted", { markdown: CONVERTED });
  await page.goto("/app/review");
  await page.locator("main").getByRole("link", { name: "Review text" }).first().click();
  await expect(page).toHaveURL(new RegExp(`${address()}$`));
  await expect(title(page)).toHaveText(TITLE);
  await openEditor(page);
  await expect(area(page)).toHaveValue(DRAFT);
  await expect(page.getByRole("navigation").locator('[aria-current="page"]')).toHaveText("Review queue");

  // Add a report: "Review text" on the recent report that awaits review.
  answerAdd(api);
  const recent = AS_DRAWN[0]!;
  api.answer("get", "/reports/{report_id}", reviewed({}, recent));
  await page.goto("/app/reports/new");
  await page.getByRole("region", { name: "Added recently" }).getByRole("link", { name: "Review text" }).click();
  await expect(page).toHaveURL(new RegExp(`${address(recent.id)}$`));
  await expect(title(page)).toHaveText(recent.title!);
  await openEditor(page);
  await expect(area(page)).toHaveValue(DRAFT);

  // A report's page, on its evidence tab and on its Full text tab.
  const waiting = unready("awaiting_review");
  for (const tab of ["", "/text"]) {
    answerReport(api, { report: waiting });
    await page.goto(`/app/reports/${waiting.id}${tab}`);
    api.answer("get", "/reports", DRAFTS);
    api.answer("get", "/reports/{report_id}/draft", draft());
    api.answer("get", "/reports/{report_id}/converted", { markdown: CONVERTED });
    await page.getByRole("main").getByRole("link", { name: "Confirm the text" }).click();
    await expect(page).toHaveURL(new RegExp(`${address(waiting.id)}$`));
    await openEditor(page);
    await expect(area(page)).toHaveValue(DRAFT);
    await expect(save(page)).toBeVisible();
  }
});

test("the page by keyboard: Tab goes through its controls in the order drawn", async ({ page, api }) => {
  await open(page, api, { reading: true });
  const tabs = async (count: number) => {
    await back(page).focus();
    const order: string[] = [];
    for (let step = 0; step < count; step += 1) {
      await page.keyboard.press("Tab");
      order.push(
        await page.evaluate(() => {
          const element = document.activeElement as HTMLElement;
          return element.id === "rt-draft"
            ? "the text area"
            : element.tagName === "DIV"
              ? `the box of ${element.closest("section")?.getAttribute("aria-label") ?? ""}`
              : (element.textContent ?? "").trim();
        }),
      );
    }
    return order;
  };
  // As the page opens: the Preview alone, which the page scrolls.
  expect(await tabs(5)).toEqual([
    "Skip to next draft →",
    "Download original PDF",
    "Edit text",
    "Reject report…",
    "Confirm text…",
  ]);
  // With the editor open, and each of the two beside it.
  await openEditor(page);
  expect(await tabs(12)).toEqual([
    "Skip to next draft →",
    "Find",
    "Restore conversion",
    "Close editor",
    "the text area",
    "Preview",
    "Converter output",
    "Download original PDF",
    "the box of Preview",
    "Reject report…",
    "Save draft",
    "Confirm text…",
  ]);
  await showConverted(page);
  expect((await tabs(9))[8]).toBe("the box of Converter output");
});

test("'Close editor' keeps the text and what Undo goes back through; 'Edit text' shows it again", async ({
  page,
  api,
}) => {
  await open(page, api);
  await type(page, "\nMine.");
  await closeEditor(page).click();
  await expect(area(page)).toBeHidden();
  await expect(editText(page)).toBeFocused();
  // The Preview alone shows the text as typed, and says that it is not saved.
  await expect(preview(page)).toContainText("Mine.");
  await expect(page.locator("main section:visible > div:first-child > h2")).toHaveText(
    "Preview · your text as it will be shown · changes not saved",
  );
  await expect(barState(page)).toHaveText("Not saved yet. Models see nothing until you confirm.");
  await expect(bar(page).locator("button")).toHaveText(["Reject report…", "Save draft", "Confirm text…"]);
  await editText(page).click();
  await expect(area(page)).toBeFocused();
  await expect(area(page)).toHaveValue(`${DRAFT}\nMine.`);
  // Undo goes back through what was typed before the editor was closed.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(area(page)).not.toHaveValue(`${DRAFT}\nMine.`);
  expect(writes(api)).toEqual([]);
});
