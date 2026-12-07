// Confirm text: what must not happen. Text being edited is never replaced
// by anything the operator did not ask for; a write is sent once; one
// report's text is never shown or saved under another; and "Unsaved text
// when the key stops working" (design 8.6) on the real editor, as
// e2e/unsaved.spec.ts has it on the trial's.
import { OPERATOR, READER, SUBMITTER } from "./data/keys";
import { answerQueue } from "./data/queue";
import {
  afterConfirmation,
  answerReviewText,
  CONVERTED,
  DRAFT,
  draft,
  DRAFTS,
  ID,
  longText,
  NEXT_ID,
  REPORT,
  reviewed,
  REVISION,
  saved,
  TITLE,
} from "./data/reviewText";
import {
  expect,
  held,
  keyDialog,
  keyInUse,
  noKey,
  refuse,
  setVisible,
  signIn,
  storedKey,
  test,
} from "./fixtures";
import {
  address,
  alert,
  area,
  back,
  bar,
  barState,
  button,
  cannot,
  chip,
  confirms,
  confirmText,
  conflict,
  converted,
  convertedReads,
  draftReads,
  enterKey,
  expectBusy,
  find,
  findCount,
  findField,
  freeze,
  gutter,
  leave,
  limited,
  listReads,
  loadSaved,
  notices,
  open,
  pane,
  preview,
  reject,
  replace,
  reportReads,
  restore,
  save,
  saves,
  skip,
  title,
  type,
  unauthenticated,
  until,
  writes,
  download,
  openEditor,
  showConverted,
} from "./support/reviewTextPage";

const STALE = "The draft has changed since that revision. Fetch it again before saving.";
const MINE = `${DRAFT}\nText the operator typed and has not saved.`;

async function edit(page: import("@playwright/test").Page) {
  await type(page, "\nText the operator typed and has not saved.");
  await expect(area(page)).toHaveValue(MINE);
}

test("a poll never replaces text being edited: the report is read again, the draft is not", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  await edit(page);
  // What a second read of the draft would bring, and a report whose details were edited elsewhere.
  api.answer("get", "/reports/{report_id}/draft", draft("# Somebody else's text", 9));
  api.answer("get", "/reports/{report_id}", reviewed({ title: "A title edited elsewhere" }));
  // The report awaits review: it is read again every 30 seconds.
  await page.clock.runFor(29_000);
  expect(reportReads(api)).toHaveLength(1);
  await until(page, () => expect(reportReads(api).length).toBe(2));
  await expect(title(page)).toHaveText("A title edited elsewhere");
  await until(page, () => expect(reportReads(api).length).toBe(3));
  // The text is the operator's, still marked as not saved; the draft was read once.
  await expect(area(page)).toHaveValue(MINE);
  await expect(barState(page)).toHaveText("Not saved yet. Models see nothing until you confirm.");
  expect(draftReads(api)).toHaveLength(1);
  expect(convertedReads(api)).toHaveLength(1);

  // The tab hidden and seen again: the report and the list are read again, the draft is not.
  const lists = listReads(api).length;
  await setVisible(page, false);
  await setVisible(page, true);
  await expect.poll(() => reportReads(api).length).toBe(4);
  await expect.poll(() => listReads(api).length).toBe(lists + 1);
  await page.clock.runFor(1000);
  expect(draftReads(api)).toHaveLength(1);
  await expect(area(page)).toHaveValue(MINE);

  // The save that follows is made from the revision the page was given.
  api.answer("put", "/reports/{report_id}/draft", saved);
  await save(page).click();
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  expect(saves(api)[0]!.body).toEqual({ markdown: MINE, revision: REVISION });
});

test("text typed while a save is under way stays, and is marked as not saved when the save is answered", async ({
  page,
  api,
}) => {
  await open(page, api);
  const gate = held();
  api.answer("put", "/reports/{report_id}/draft", async (call) => {
    await gate.promise;
    return saved(call);
  });
  await edit(page);
  await save(page).click();
  await expectBusy(save(page));
  await type(page, "\nAnd more, typed meanwhile.");
  gate.release();
  await expectBusy(save(page), false);
  await expect(area(page)).toHaveValue(`${MINE}\nAnd more, typed meanwhile.`);
  await expect(barState(page)).toHaveText("Not saved yet. Models see nothing until you confirm.");
  expect(saves(api)[0]!.body).toEqual({ markdown: MINE, revision: REVISION });
  // The next save sends the whole text, from the revision the first one came to.
  await save(page).click();
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  expect(saves(api)[1]!.body).toEqual({
    markdown: `${MINE}\nAnd more, typed meanwhile.`,
    revision: REVISION + 1,
  });
  expect(saves(api)).toHaveLength(2);
  expect(draftReads(api)).toHaveLength(1);
});

test("a saved draft that arrives after more was typed is not put in the text area", async ({ page, api }) => {
  await open(page, api);
  api.answer("post", "/reports/{report_id}/confirm", () => conflict(STALE));
  await confirmText(page).click();
  await button(freeze(page), "Confirm and freeze").click();
  await expect(loadSaved(page)).toBeVisible();

  const gate = held();
  api.answer("get", "/reports/{report_id}/draft", async () => {
    await gate.promise;
    return draft("# Somebody else's text", 9);
  });
  // Nothing unsaved: the load starts at once, and is under way while the operator types.
  await loadSaved(page).click();
  await expectBusy(loadSaved(page));
  await loadSaved(page).click({ force: true });
  await expect.poll(() => draftReads(api).length).toBe(2);
  await edit(page);
  gate.release();
  // The answer really arrived, to a request that was not given up.
  await expect(alert(page)).toContainText(
    "Not loaded. The text was changed while the saved draft was read, so it was left as it is. Load the saved draft again to replace it.",
  );
  expect(draftReads(api)[1]!.aborted).toBe(false);
  await expect(area(page)).toHaveValue(MINE);
  expect(draftReads(api)).toHaveLength(2);
  // The revision is the one the text was typed over.
  api.answer("put", "/reports/{report_id}/draft", () => conflict(STALE));
  await save(page).click();
  await expect(alert(page)).toContainText(`Not saved. ${STALE}`);
  expect(saves(api)[0]!.body).toEqual({ markdown: MINE, revision: REVISION });

  // Asked again and left alone, the draft replaces the text.
  api.answer("get", "/reports/{report_id}/draft", draft("# Somebody else's text", 9));
  await loadSaved(page).click();
  await button(replace(page), "Replace the text").click();
  await expect(area(page)).toHaveValue("# Somebody else's text");
});

test("a key refused on 'Save draft': one key dialog, the text kept, nothing sent again, and a new key saves it once", async ({
  page,
  api,
}) => {
  await open(page, api);
  await edit(page);
  api.answer("put", "/reports/{report_id}/draft", unauthenticated);
  await save(page).click();
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  expect(await storedKey(page)).toBeNull();
  await expect(page).toHaveURL(new RegExp(`${address()}$`));
  await expect(area(page)).toHaveValue(MINE);
  await expect(preview(page)).toContainText("Text the operator typed and has not saved.");
  // Nothing of the refusal is said on the page: the dialog says it.
  await expect(alert(page)).toHaveCount(0);

  // Closed, the text can be read, selected and changed; nothing can be sent.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(save(page)).toHaveCount(0);
  await expect(confirmText(page)).toHaveCount(0);
  await expect(cannot(page)).toHaveText(
    "No key is in use, so the text cannot be saved or confirmed. It stays here to read and copy.",
  );
  await area(page).focus();
  await page.keyboard.press("ControlOrMeta+a");
  expect(
    await area(page).evaluate((field: HTMLTextAreaElement) =>
      field.value.slice(field.selectionStart, field.selectionEnd),
    ),
  ).toBe(MINE);
  await expect(noKey(page)).toHaveText("No keyenter a key");
  // Nothing is read while there is no key, and the text is asked about before the page is left.
  const before = api.log().length;
  await setVisible(page, false);
  await setVisible(page, true);
  await back(page).click();
  await expect(leave(page)).toBeVisible();
  await button(leave(page), "Stay on the page").click();
  expect(api.log().slice(before)).toEqual([]);

  // "Enter a key" opens the dialog; an operator's key is accepted.
  await enterKey(page).click();
  await expect(dialog).toBeVisible();
  api.answer("get", "/keys/current", OPERATOR);
  api.answer("get", "/reports/{report_id}/draft", draft("# Somebody else's text", 9));
  await dialog.getByRole("textbox", { name: "API key" }).fill("ltdb_new_operator");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(keyInUse(page, OPERATOR)).toBeVisible();
  // The page reads its state again with the new key: the report, not the draft.
  await expect.poll(() => reportReads(api).at(-1)!.key).toBe("ltdb_new_operator");
  expect(draftReads(api)).toHaveLength(1);
  await expect(area(page)).toHaveValue(MINE);
  await expect(barState(page)).toHaveText("Not saved yet. Models see nothing until you confirm.");
  // The write is never sent again by the page.
  await page.waitForTimeout(500);
  expect(saves(api)).toHaveLength(1);

  // The operator saves: one new write, with the new key and the revision the page holds.
  api.answer("put", "/reports/{report_id}/draft", saved);
  await save(page).click();
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  expect(saves(api)).toHaveLength(2);
  expect(saves(api)[1]!.key).toBe("ltdb_new_operator");
  expect(saves(api)[1]!.body).toEqual({ markdown: MINE, revision: REVISION });
});

for (const who of [READER, SUBMITTER]) {
  test(`after a key is refused and a ${who.role}'s accepted, the text stays with a line saying why it cannot be sent`, async ({
    page,
    api,
  }) => {
    await open(page, api);
    await edit(page);
    api.answer("post", "/reports/{report_id}/confirm", unauthenticated);
    api.answer("put", "/reports/{report_id}/draft", unauthenticated);
    // The key is refused on "Confirm and freeze": its dialog closes under the key dialog.
    await confirmText(page).click();
    await button(freeze(page), "Confirm and freeze").click();
    const dialog = keyDialog(page);
    await expect(dialog).toBeVisible();
    await expect(freeze(page)).toHaveCount(0);
    api.answer("get", "/keys/current", who);
    // What the service gives a key that is no operator's.
    api.answer("get", "/reports/{report_id}/converted", () =>
      refuse(403, "forbidden", "This API key's role does not allow the request."),
    );
    await dialog.getByRole("textbox", { name: "API key" }).fill("ltdb_lesser");
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(keyInUse(page, who)).toBeVisible();
    // The page stays, with the text; the controls that send, and the download, are gone.
    await expect(title(page)).toHaveText(TITLE);
    await expect(area(page)).toHaveValue(MINE);
    await expect(area(page)).toBeEditable();
    await expect(save(page)).toHaveCount(0);
    await expect(confirmText(page)).toHaveCount(0);
    await expect(enterKey(page)).toHaveCount(0);
    await expect(download(page)).toHaveCount(0);
    await expect(cannot(page)).toHaveText(
      "This key cannot save or confirm the text: an operator key is needed. It stays here to read and copy.",
    );
    // The conversion that was on the page stays; Find still reads the text.
    await showConverted(page);
    await expect(converted(page)).toHaveText(CONVERTED);
    await find(page).click();
    await findField(page).fill("operator typed");
    await expect(findCount(page)).toHaveText("1");
    // One save was sent (before the confirmation it stood for), and nothing since.
    await page.waitForTimeout(300);
    expect(writes(api)).toEqual([`PUT /reports/${ID}/draft`]);
    expect(confirms(api)).toHaveLength(0);
    expect(draftReads(api)).toHaveLength(1);
  });
}

for (const who of [READER, SUBMITTER]) {
  test(`a ${who.role} who opens the address is shown why the review is closed, and nothing is asked for`, async ({
    page,
    api,
  }) => {
    await signIn(page, api, who);
    await page.goto(address());
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toHaveText("This key cannot open the review queue");
    await expect(main).toContainText(
      `The review queue is for operator keys. The key in use is a ${who.role} key.`,
    );
    await expect(area(page)).toHaveCount(0);
    expect(api.log()).toEqual(["GET /keys/current"]);
  });
}

test("from one report to the next: a save answered after the page moved on shows nothing there, and each report has its own text", async ({
  page,
  api,
}) => {
  await open(page, api);
  const second = DRAFTS.find((row) => row.id === NEXT_ID)!;
  api.answer("get", "/reports/{report_id}", (call) =>
    call.params["report_id"] === String(NEXT_ID) ? reviewed({}, second) : REPORT,
  );
  api.answer("get", "/reports/{report_id}/draft", (call) =>
    call.params["report_id"] === String(NEXT_ID) ? draft("# The second draft", 1) : draft(),
  );
  api.answer("get", "/reports/{report_id}/converted", (call) => ({
    markdown: call.params["report_id"] === String(NEXT_ID) ? "# The second conversion" : CONVERTED,
  }));
  const gate = held();
  api.answer("put", "/reports/{report_id}/draft", async (call) => {
    if (call.params["report_id"] === String(NEXT_ID)) return saved(call);
    await gate.promise;
    return conflict(STALE);
  });
  await edit(page);
  await save(page).click();
  await expectBusy(save(page));
  // The text was sent, so it is still unsaved: the page asks before it is left.
  await skip(page).click();
  await button(leave(page), "Leave without saving").click();
  await expect(title(page)).toHaveText("Credential theft from browser stores at scale");
  await openEditor(page);
  await expect(area(page)).toHaveValue("# The second draft");
  await showConverted(page);
  await expect(converted(page)).toHaveText("# The second conversion");
  await expectBusy(save(page), false);
  gate.release();
  await expect.poll(() => saves(api)[0]!.aborted).toBe(false);
  await page.waitForTimeout(300);
  // Nothing of the first report's refusal, text or revision is on the second's page.
  await expect(alert(page)).toHaveCount(0);
  await expect(loadSaved(page)).toHaveCount(0);
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  await expect(area(page)).toHaveValue("# The second draft");
  await type(page, "\nMore.");
  await save(page).click();
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  expect(saves(api)[1]).toMatchObject({ params: { report_id: String(NEXT_ID) } });
  expect(saves(api)[1]!.body).toEqual({ markdown: "# The second draft\nMore.", revision: 1 });

  // Back and Forward: each report with the text the service holds for it.
  await page.goBack();
  await expect(title(page)).toHaveText(TITLE);
  await openEditor(page);
  await expect(area(page)).toHaveValue(DRAFT);
  await expect(alert(page)).toHaveCount(0);
  await page.goForward();
  await expect(title(page)).toHaveText("Credential theft from browser stores at scale");
  await openEditor(page);
  await expect(area(page)).toHaveValue("# The second draft");
});

test("a report confirmed elsewhere while its text is edited: the text stays, and the controls that send go", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  await edit(page);
  // The question before the text is frozen is open when the page learns of it.
  await confirmText(page).click();
  await page.clock.runFor(500);
  await expect(freeze(page)).toBeVisible();
  api.answer("get", "/reports/{report_id}", afterConfirmation(30));
  await until(page, () => expect(reportReads(api).length).toBe(2));
  await expect(chip(page)).toHaveText("capturing figures");
  // The question is closed: there is nothing to confirm any more.
  await until(page, () => expect(freeze(page)).toHaveCount(0));
  await expect(reject(page)).toHaveCount(0);
  await expect(save(page)).toHaveCount(0);
  await expect(confirmText(page)).toHaveCount(0);
  await expect(restore(page)).toHaveCount(0);
  await expect(cannot(page)).toHaveText(
    "This report is no longer awaiting review, so the text cannot be saved or confirmed. It stays here to read and copy.",
  );
  await expect(area(page)).toHaveValue(MINE);
  await expect(area(page)).toHaveAttribute("readonly", "");
  await expect(pane(page, "Draft Markdown").locator("h2")).toHaveText("Draft Markdown · read only · 31 lines");
  // It is not the page's own confirmation: no green bar.
  await expect(bar(page)).not.toContainText("Text confirmed.");
  // The text is still the operator's only copy: the page asks before it is left.
  await back(page).click();
  await page.clock.runFor(500);
  await expect(leave(page)).toBeVisible();
  expect(writes(api)).toEqual([]);
});

test("a state conflict is recorded at once: the service's words stay when the report is then read as confirmed elsewhere", async ({
  page,
  api,
}) => {
  await open(page, api);
  await edit(page);
  const gate = held();
  api.answer("get", "/reports/{report_id}", async () => {
    await gate.promise;
    return afterConfirmation(30);
  });
  api.answer("put", "/reports/{report_id}/draft", () => conflict("The report is not awaiting review."));
  await save(page).click();
  // Before the report is read again: the service's words, and the way to the saved draft.
  await expect(alert(page)).toHaveText("Not saved. The report is not awaiting review.Load the saved draft");
  await expect(area(page)).toHaveValue(MINE);
  await expect.poll(() => reportReads(api).length).toBe(2);
  gate.release();
  // The report is not awaiting review: the words stay, the controls that send go.
  await expect(cannot(page)).toHaveText(
    "This report is no longer awaiting review, so the text cannot be saved or confirmed. It stays here to read and copy.",
  );
  await expect(alert(page)).toHaveText("Not saved. The report is not awaiting review.");
  await expect(save(page)).toHaveCount(0);
  await expect(loadSaved(page)).toHaveCount(0);
  await expect(area(page)).toHaveValue(MINE);
  expect(saves(api)).toHaveLength(1);
});

test("a report deleted elsewhere: the service's words, the text kept, and nothing more to send", async ({
  page,
  api,
}) => {
  await open(page, api);
  await edit(page);
  api.answer("put", "/reports/{report_id}/draft", () => refuse(404, "not_found", "Report not found."));
  api.answer("get", "/reports/{report_id}", () => refuse(404, "not_found", "Report not found."));
  await save(page).click();
  await expect(alert(page)).toHaveText("Not saved. Report not found.");
  await expect(cannot(page)).toHaveText(
    "This report no longer exists, so the text cannot be saved or confirmed. It stays here to read and copy.",
  );
  // The page is not replaced by "not found": the text is the only copy there is.
  await expect(title(page)).toHaveText(TITLE);
  await expect(area(page)).toHaveValue(MINE);
  await expect(reject(page)).toHaveCount(0);
  await expect(save(page)).toHaveCount(0);
  await expect(confirmText(page)).toHaveCount(0);
  await expect(enterKey(page)).toHaveCount(0);
  expect(saves(api)).toHaveLength(1);
});

test("a refused save does not cut short a wait the report's read is in", async ({ page, api }) => {
  await open(page, api, { timed: true });
  await edit(page);
  // The report's next read is told to wait two minutes.
  api.answer("get", "/reports/{report_id}", () => limited(120));
  await until(page, () => expect(reportReads(api).length).toBe(2));
  await expect(notices(page)).toContainText(["Too many requests."]);
  api.answer("put", "/reports/{report_id}/draft", () => conflict(STALE));
  await save(page).click();
  await expect(alert(page)).toContainText(`Not saved. ${STALE}`);
  // The conflict asks for the report to be read again; the wait is kept.
  await page.clock.runFor(60_000);
  expect(reportReads(api)).toHaveLength(2);
  await expect(area(page)).toHaveValue(MINE);
  api.answer("get", "/reports/{report_id}", REPORT);
  await until(page, () => expect(reportReads(api).length).toBe(3));
  await expect(notices(page)).toHaveCount(0);
  await expect(area(page)).toHaveValue(MINE);
});

test("unsaved text is asked about before the page is left, and before a reload; saved text is not", async ({
  page,
  api,
}) => {
  await open(page, api);
  const asks = () =>
    page.evaluate(() => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    });
  expect(await asks()).toBe(false);
  await edit(page);
  expect(await asks()).toBe(true);

  await page.getByRole("navigation").getByRole("link", { name: "Campaigns" }).click();
  await expect(leave(page)).toBeVisible();
  await expect(leave(page)).toContainText("The text you changed is not saved. It is lost if you leave.");
  await button(leave(page), "Stay on the page").click();
  await expect(leave(page)).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`${address()}$`));
  await expect(area(page)).toHaveValue(MINE);

  // Saved: nothing is asked.
  api.answer("put", "/reports/{report_id}/draft", saved);
  await save(page).click();
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  expect(await asks()).toBe(false);
  answerQueue(api);
  await back(page).click();
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Back to the page: the text is the service's, read anew; what was typed is kept nowhere.
  api.answer("get", "/reports/{report_id}/draft", draft(MINE, REVISION + 1));
  await page.goBack();
  await openEditor(page);
  await expect(area(page)).toHaveValue(MINE);
  expect(draftReads(api)).toHaveLength(2);
  const kept = await page.evaluate(() => ({
    session: Object.keys(sessionStorage).filter((name) => name !== "seen"),
    local: Object.keys(localStorage),
    cookies: document.cookie,
  }));
  expect(kept).toEqual({ session: ["ltdb.key"], local: [], cookies: "" });
});

test("leaving the page gives up its reads", async ({ page, api }) => {
  await signIn(page, api);
  answerReviewText(api);
  const gate = held();
  api.answer("get", "/reports/{report_id}/converted", async () => {
    await gate.promise;
    return { markdown: CONVERTED };
  });
  await page.goto(address());
  await openEditor(page);
  await expect(area(page)).toHaveValue(DRAFT);
  await expect.poll(() => convertedReads(api).length).toBe(1);
  answerQueue(api);
  await back(page).click();
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect.poll(() => convertedReads(api)[0]!.aborted).toBe(true);
  gate.release();
});

test("a text of five thousand lines: numbered, typed in, found in, and previewed a moment after the last key", async ({
  page,
  api,
}) => {
  const long = longText(5000);
  await open(page, api, { timed: true, draft: draft(long), converted: long });
  await expect(pane(page, "Draft Markdown").locator("h2")).toHaveText("Draft Markdown · editable · 5,000 lines");
  await expect(area(page)).toHaveValue(long);
  const numbers = await gutter(page, "Draft Markdown").innerText();
  expect(numbers.startsWith("1\n2\n3\n")).toBe(true);
  expect(numbers.endsWith("\n4999\n5000")).toBe(true);
  // The text area is as high as its lines, and its box scrolls it with its numbers.
  const sizes = await area(page).evaluate((field: HTMLTextAreaElement) => ({
    area: field.getBoundingClientRect().height,
    gutter: field.previousElementSibling!.getBoundingClientRect().height,
    box: field.parentElement!.clientHeight,
    scrolls: field.parentElement!.scrollHeight,
  }));
  expect(Math.abs(sizes.area - 5000 * 22)).toBeLessThanOrEqual(1);
  expect(Math.abs(sizes.gutter - 5000 * 22)).toBeLessThanOrEqual(1);
  expect(sizes.box).toBe(660);
  expect(sizes.scrolls).toBeGreaterThan(5000 * 22);
  await expect(preview(page)).toContainText("Line 5000 of the long report.");

  // Typing at the end: the text follows each key; the preview is drawn
  // once, a quarter of a second after the last one.
  await type(page, "\nTyped at the end");
  await expect(area(page)).toHaveValue(`${long}\nTyped at the end`);
  await expect(pane(page, "Draft Markdown").locator("h2")).toHaveText("Draft Markdown · editable · 5,001 lines");
  await expect(preview(page)).toHaveAttribute("aria-busy", "true");
  await expect(preview(page)).not.toContainText("Typed at the end");
  await page.clock.runFor(200);
  await expect(preview(page)).not.toContainText("Typed at the end");
  await until(page, () => expect(preview(page)).toHaveAttribute("aria-busy", "false"));
  await expect(preview(page)).toContainText("Typed at the end");

  // Find goes to a line far down and brings it into view.
  await find(page).click();
  await findField(page).fill("Line 4322 of");
  await findField(page).press("Enter");
  await expect(findCount(page)).toHaveText("1 of 1 · line 4322");
  await expect(gutter(page, "Draft Markdown").locator("span")).toHaveText("4322");
  const top = await area(page).evaluate((field: HTMLTextAreaElement) => field.parentElement!.scrollTop);
  expect(top).toBeGreaterThan(4300 * 22 - 660);
  expect(top).toBeLessThan(4321 * 22);

  // The whole text is what is saved.
  api.answer("put", "/reports/{report_id}/draft", saved);
  await save(page).click();
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  expect(saves(api)[0]!.body).toEqual({ markdown: `${long}\nTyped at the end`, revision: REVISION });
});

test("without a key in the tab the address leads to the key page, and nothing of the report is asked for", async ({
  page,
  api,
}) => {
  await page.goto(address());
  await expect(page).toHaveURL(/\/app\/key$/);
  expect(api.log()).toEqual([]);
});
