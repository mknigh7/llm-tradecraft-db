// "Unsaved text when the key stops working" (design 8.6), on the trial
// editor: a text area whose "Save" writes a draft. A 401 opens one key
// dialog over the page; the text stays; the write is never sent again by
// the page; a 403 is a matter of permission and opens nothing.
import type { Page } from "@playwright/test";
import { OPERATOR, READER } from "./data/keys";
import {
  expect,
  keyDialog,
  keyInUse,
  noAnswer,
  noKey,
  refuse,
  signIn,
  storedKey,
  test,
  TEST_KEY,
} from "./fixtures";

const unauthenticated = () => refuse(401, "unauthenticated", "A valid API key is required.");
const TEXT = "# Notes\n\nText an operator typed and has **not saved**.";

// Found by their elements where a dialog is open: it hides the page from roles.
const area = (page: Page) => page.locator("textarea");
const state = (page: Page) => page.getByTestId("saved");
const save = (page: Page) => page.locator("button", { hasText: /^Save$/ });

async function edit(page: Page, api: import("./support/api").Api) {
  await signIn(page, api, OPERATOR);
  await page.goto("/app/_trial/editor");
  await expect(state(page)).toHaveText("Saved.");
  await page.getByRole("textbox", { name: "Report text" }).fill(TEXT);
  await expect(state(page)).toHaveText("Not saved.");
}

test("a 401 on save opens one key dialog over the page, and the text stays", async ({
  page,
  api,
}) => {
  await edit(page, api);
  api.answer("put", "/reports/{report_id}/draft", unauthenticated);
  await save(page).click();

  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(dialog.getByRole("heading")).toHaveText("Enter your API key again");
  await expect(dialog).toContainText(
    "The service no longer accepts the key this session was using. Nothing you had saved is lost. A draft you were editing and had not saved is still in its tab.",
  );
  await expect(dialog.getByRole("textbox", { name: "API key" })).toBeFocused();
  // The rejected key is dropped; the page was not unloaded: its text is
  // as it was and is still marked unsaved.
  expect(await storedKey(page)).toBeNull();
  await expect(page).toHaveURL(/\/app\/_trial\/editor$/);
  await expect(area(page)).toHaveValue(TEXT);
  await expect(state(page)).toHaveText("Not saved.");
  await expect(page.getByTestId("preview")).toContainText("Text an operator typed");
  // Further writes are stopped: there is nothing to press until a key is in use.
  await expect(save(page)).toHaveCount(0);
  await expect(page.getByText("No key is in use, so the text cannot be saved.")).toBeVisible();
  const sent = api.calls("put", "/reports/{report_id}/draft");
  expect(sent).toHaveLength(1);
  expect(sent[0]!.params).toEqual({ report_id: "0" });
  expect(sent[0]!.body).toEqual({ markdown: TEXT, revision: 0 });
  expect(sent[0]!.key).toBe(TEST_KEY);
});

test("the dialog can be closed to read and copy the text, and opened again", async ({
  page,
  api,
}) => {
  await edit(page, api);
  api.answer("put", "/reports/{report_id}/draft", unauthenticated);
  await save(page).click();
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();

  // Escape, and "Close", both close it.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  const text = page.getByRole("textbox", { name: "Report text" });
  await expect(text).toHaveValue(TEXT);
  // The text can be selected, to copy it, and still changed.
  await text.focus();
  await page.keyboard.press("ControlOrMeta+a");
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe(TEXT);
  await text.press("End");
  // The header says there is no key, and that opens the dialog again.
  await expect(noKey(page)).toHaveText("No keyenter a key");
  await expect(page.getByRole("banner").locator('a[href="/app/key"]')).toHaveCount(0);
  await noKey(page).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  // By keyboard as well.
  await noKey(page).focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await expect(area(page)).toHaveValue(TEXT);
  // Nothing was asked of the service meanwhile.
  expect(api.log()).toEqual(["GET /keys/current", "PUT /reports/0/draft"]);
});

test("a new key is checked, the page reads again, and the write is never sent again", async ({
  page,
  api,
}) => {
  await edit(page, api);
  api.answer("put", "/reports/{report_id}/draft", unauthenticated);
  await save(page).click();
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();

  // A key the service refuses, then too many attempts: both inside the dialog.
  api.answer("get", "/keys/current", unauthenticated);
  await dialog.getByRole("textbox", { name: "API key" }).fill("ltdb_wrong");
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("alert")).toHaveText(
    "That key was not accepted. The service gives no further reason, whether a key is mistyped, expired or revoked.",
  );
  api.answer("get", "/keys/current", () =>
    refuse(429, "rate_limited", "Too many requests. Try again later.", undefined, {
      "Retry-After": "120",
    }),
  );
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("alert")).toHaveText(
    "Too many failed attempts from this address. Wait two minutes, then try again.",
  );
  await expect(dialog).toBeVisible();
  expect(await storedKey(page)).toBeNull();

  // A key it accepts: checked with GET /keys/current sent with that key.
  api.answer("get", "/keys/current", OPERATOR);
  api.answer("put", "/reports/{report_id}/draft", { markdown: TEXT, revision: 1 });
  await dialog.getByRole("textbox", { name: "API key" }).fill("ltdb_new_operator");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  const checks = api.calls("get", "/keys/current");
  expect(checks[checks.length - 1]!.key).toBe("ltdb_new_operator");
  expect(await storedKey(page)).toBe("ltdb_new_operator");
  // There is no "Key accepted" panel in the dialog: the page is back.
  await expect(page.getByRole("heading", { name: "Key accepted" })).toHaveCount(0);
  await expect(keyInUse(page, OPERATOR)).toBeVisible();

  // The text is as it was and still unsaved; the page waits for the operator.
  await expect(page.getByRole("textbox", { name: "Report text" })).toHaveValue(TEXT);
  await expect(state(page)).toHaveText("Not saved.");
  await page.waitForTimeout(500);
  expect(api.calls("put", "/reports/{report_id}/draft")).toHaveLength(1);

  // The operator saves: one new write, with the new key.
  await page.getByRole("button", { name: "Save" }).click();
  await expect(state(page)).toHaveText("Saved.");
  const sent = api.calls("put", "/reports/{report_id}/draft");
  expect(sent).toHaveLength(2);
  expect(sent[1]!.key).toBe("ltdb_new_operator");
  expect(sent[1]!.body).toEqual({ markdown: TEXT, revision: 0 });
});

test("when the new key's role cannot save, the text stays readable with a line saying why", async ({
  page,
  api,
}) => {
  await edit(page, api);
  api.answer("put", "/reports/{report_id}/draft", unauthenticated);
  await save(page).click();
  const dialog = keyDialog(page);
  api.answer("get", "/keys/current", READER);
  await dialog.getByRole("textbox", { name: "API key" }).fill("ltdb_reader");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();

  // Its permissions were read again: the reader's navigation and no Save.
  await expect(keyInUse(page, READER)).toBeVisible();
  await expect(page.getByRole("navigation").getByRole("link")).toHaveText([
    "Reports",
    "Entities",
    "Campaigns",
    "Clusters",
    "Feeds",
  ]);
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
  await expect(
    page.getByText(
      "This key cannot save the text: an operator key is needed. It stays here to read and copy.",
    ),
  ).toBeVisible();
  const text = page.getByRole("textbox", { name: "Report text" });
  await expect(text).toHaveValue(TEXT);
  await expect(text).toBeEditable();
  await expect(state(page)).toHaveText("Not saved.");
  expect(api.calls("put", "/reports/{report_id}/draft")).toHaveLength(1);
});

test("a 403 does not open the key dialog: it is said beside the control", async ({ page, api }) => {
  await edit(page, api);
  api.answer("put", "/reports/{report_id}/draft", () =>
    refuse(403, "forbidden", "This API key's role does not allow the request."),
  );
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "This key is not allowed to do that. An operator key is needed.",
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await storedKey(page)).toBe(TEST_KEY);
  await expect(keyInUse(page, OPERATOR)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Report text" })).toHaveValue(TEXT);
  await expect(state(page)).toHaveText("Not saved.");
});

test("a save the service refuses with a conflict shows its message and keeps the text", async ({
  page,
  api,
}) => {
  await edit(page, api);
  const said = "The report has moved on: <b>its text</b> was confirmed.";
  api.answer("put", "/reports/{report_id}/draft", () => refuse(409, "conflict", said));
  await page.getByRole("button", { name: "Save" }).click();
  // The service's own words, as text.
  await expect(page.getByRole("alert")).toHaveText(said);
  await expect(page.getByRole("alert").locator("b")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Report text" })).toHaveValue(TEXT);
  await expect(state(page)).toHaveText("Not saved.");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a write with no answer is not treated as a 401, since it may have been stored", async ({
  page,
  api,
}) => {
  await edit(page, api);
  api.answer("put", "/reports/{report_id}/draft", () => noAnswer());
  await page.getByRole("button", { name: "Save" }).click();
  const notice = page.getByRole("main").getByRole("status").first();
  await expect(notice).toHaveText(
    "No connection to the service. It is not known whether the change was stored. Read the page again before trying once more.",
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await storedKey(page)).toBe(TEST_KEY);
  await expect(page.getByRole("textbox", { name: "Report text" })).toHaveValue(TEXT);
  // It is not sent again by the page.
  await page.waitForTimeout(500);
  expect(api.calls("put", "/reports/{report_id}/draft")).toHaveLength(1);
});

test("the page warns before unsaved text is left by a link, and before a reload", async ({
  page,
  api,
}) => {
  await signIn(page, api, OPERATOR);
  await page.goto("/app/_trial/editor");
  const asks = () =>
    page.evaluate(() => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    });
  // Nothing unsaved: nothing is asked.
  expect(await asks()).toBe(false);
  await page.getByRole("textbox", { name: "Report text" }).fill(TEXT);
  // The browser is asked to warn on a reload or a closed tab.
  expect(await asks()).toBe(true);

  // A link inside the application: a dialog asks first.
  await page.getByRole("navigation").getByRole("link", { name: "Campaigns" }).click();
  const leave = page.getByRole("dialog", { name: "Leave this page?" });
  await expect(leave).toBeVisible();
  await expect(leave).toContainText("The text you changed is not saved. It is lost if you leave.");
  await expect(page).toHaveURL(/\/app\/_trial\/editor$/);
  await leave.getByRole("button", { name: "Stay on the page" }).click();
  await expect(leave).toBeHidden();
  await expect(page.getByRole("textbox", { name: "Report text" })).toHaveValue(TEXT);

  // Escape stays as well.
  await page.getByRole("navigation").getByRole("link", { name: "Campaigns" }).click();
  await expect(leave).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(leave).toBeHidden();
  await expect(page).toHaveURL(/\/app\/_trial\/editor$/);

  // Campaigns reads its list.
  api.answer("get", "/campaigns", []);
  await page.getByRole("navigation").getByRole("link", { name: "Campaigns" }).click();
  await leave.getByRole("button", { name: "Leave without saving" }).click();
  await expect(page).toHaveURL(/\/app\/campaigns$/);
  // The address changes a moment before the page left is taken down,
  // and its warning with it.
  await expect.poll(asks).toBe(false);
});

test("saved text is left without a question", async ({ page, api }) => {
  await edit(page, api);
  api.answer("put", "/reports/{report_id}/draft", { markdown: TEXT, revision: 1 });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(state(page)).toHaveText("Saved.");
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
  // Campaigns reads its list.
  api.answer("get", "/campaigns", []);
  await page.getByRole("navigation").getByRole("link", { name: "Campaigns" }).click();
  await expect(page).toHaveURL(/\/app\/campaigns$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("nothing but the key is stored in the browser", async ({ page, api }) => {
  await edit(page, api);
  api.answer("put", "/reports/{report_id}/draft", unauthenticated);
  await save(page).click();
  await expect(keyDialog(page)).toBeVisible();
  const kept = await page.evaluate(() => ({
    session: Object.keys(sessionStorage),
    local: Object.keys(localStorage),
    cookies: document.cookie,
  }));
  // The key was dropped, so nothing at all is left.
  expect(kept).toEqual({ session: [], local: [], cookies: "" });
});
