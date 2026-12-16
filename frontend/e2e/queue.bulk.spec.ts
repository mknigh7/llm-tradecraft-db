// The review queue's "Text to confirm" with several reports selected:
// the tick boxes and the bar, "Confirm text…" and "Reject…" with their
// questions, one request for each report, and what a run came to. The
// rest of the queue is in queue.spec.ts.
import type { Locator, Page } from "@playwright/test";
import { answerQueue, COUNTS, DRAFTS } from "./data/queue";
import { answerReports, type ReportRow } from "./data/reports";
import { confirmedAs } from "./data/reviewText";
import type { Api } from "./support/api";
import { empty, expect, held, keyDialog, refuse, reply, test } from "./fixtures";
import {
  conflict,
  down,
  expectBusy,
  forbidden,
  limited,
  listReads,
  MARKUP,
  notices,
  open,
  section,
  unauthenticated,
  until,
  waitingRows,
  writes,
} from "./support/queuePage";

// The drafts as the page shows them: the longest wait first.
const [R216, R218, R221, R224] = [...DRAFTS].reverse() as [ReportRow, ReportRow, ReportRow, ReportRow];

const bar = (page: Page) => section(page, "drafts").getByRole("group", { name: "Selected reports" });
const all = (page: Page) => bar(page).getByRole("checkbox", { name: "Select all" });
const box = (page: Page, row: ReportRow) =>
  section(page, "drafts").getByRole("checkbox", { name: `Select "${row.title}"` });
const selectedSaid = (page: Page) => bar(page).locator("> span").first();
const confirmButton = (page: Page) => bar(page).getByRole("button", { name: "Confirm text…" });
const rejectButton = (page: Page) => bar(page).getByRole("button", { name: "Reject…" });
const outcome = (page: Page) => section(page, "drafts").locator("header [role=status]");
const dialog = (page: Page) => page.getByRole("dialog");
const confirms = (api: Api) => api.calls("post", "/reports/{report_id}/confirm");
const deletes = (api: Api) => api.calls("delete", "/reports/{report_id}");
const sent = (control: Locator, name: string) => control.getByRole("button", { name, exact: true });

/** The lists as the service has them once `gone` are no longer drafts. */
function without(api: Api, gone: number[]): void {
  const drafts = DRAFTS.filter((row) => !gone.includes(row.id));
  answerQueue(api, {
    drafts,
    counts: { ...COUNTS, reports: { ...COUNTS.reports, awaiting_review: drafts.length } },
  });
}

test("each draft has a tick box and the bar selects them all; the figures' rows have none", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(section(page, "drafts").getByRole("checkbox")).toHaveCount(5);
  await expect(section(page, "figures").getByRole("checkbox")).toHaveCount(0);
  await expect(selectedSaid(page)).toHaveText("None selected");
  await expectBusy(confirmButton(page));
  await expectBusy(rejectButton(page));
  // With none selected the buttons ask nothing.
  await confirmButton(page).click({ force: true });
  await rejectButton(page).click({ force: true });
  await rejectButton(page).press("Enter");
  await expect(dialog(page)).toHaveCount(0);

  await box(page, R218).check();
  await expect(selectedSaid(page)).toHaveText("1 selected");
  await expect(all(page)).not.toBeChecked();
  expect(await all(page).evaluate((input: HTMLInputElement) => input.indeterminate)).toBe(true);
  await expectBusy(confirmButton(page), false);
  await expectBusy(rejectButton(page), false);

  await all(page).check();
  await expect(selectedSaid(page)).toHaveText("4 selected");
  for (const row of [R216, R218, R221, R224]) await expect(box(page, row)).toBeChecked();
  expect(await all(page).evaluate((input: HTMLInputElement) => input.indeterminate)).toBe(false);

  await box(page, R221).uncheck();
  await expect(selectedSaid(page)).toHaveText("3 selected");
  await expect(all(page)).not.toBeChecked();
  await all(page).check();
  await all(page).uncheck();
  await expect(selectedSaid(page)).toHaveText("None selected");
  for (const row of [R216, R218, R221, R224]) await expect(box(page, row)).not.toBeChecked();

  // The tick boxes are reached with Tab and ticked with Space.
  await all(page).focus();
  await page.keyboard.press("Space");
  await expect(selectedSaid(page)).toHaveText("4 selected");
  // Selecting sends nothing.
  expect(writes(api)).toEqual([]);
});

test("'Confirm text…' asks first, then confirms each selected draft once, in order, at the revision listed", async ({
  page,
  api,
}) => {
  const drafts = DRAFTS.map((row) => (row.id === R221.id ? { ...row, draft_revision: 7 } : row));
  await open(page, api, { drafts });
  await box(page, R216).check();
  await box(page, R221).check();
  await box(page, R224).check();
  await confirmButton(page).click();

  const asked = page.getByRole("dialog", { name: "Confirm and freeze the text of 3 reports?" });
  await expect(asked).toBeVisible();
  await expect(asked.locator("p").first()).toHaveText(
    "Each draft is confirmed as it is saved now, without being read here. Every behavior and citation will point at its line numbers, so the texts cannot be edited afterwards.",
  );
  await expect(asked.locator("li")).toHaveText([
    "Figure capture starts straight away.",
    "Each report comes back to this queue once, for figure selection.",
    "A draft that was saved again since this list was read is not confirmed.",
  ]);
  expect(writes(api)).toEqual([]);

  // Leaving the question sends nothing and keeps the selection.
  await sent(asked, "Keep them waiting").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(selectedSaid(page)).toHaveText("3 selected");
  expect(writes(api)).toEqual([]);

  const gates = [held(), held(), held()];
  api.answer("post", "/reports/{report_id}/confirm", async (call) => {
    await gates[confirms(api).length - 1]!.promise;
    return reply(confirmedAs(120, 950 + Number(call.params["report_id"])), 202);
  });
  await confirmButton(page).click();
  const send = sent(asked, "Confirm and freeze 3");
  await send.click();
  // One request at a time; a second press, Escape and "Keep them waiting" do nothing.
  await expect(asked.getByRole("status")).toHaveText("Confirming 1 of 3…");
  await expectBusy(send);
  await send.click({ force: true });
  await send.press("Enter");
  await sent(asked, "Keep them waiting").click({ force: true });
  await page.keyboard.press("Escape");
  await expect(asked).toBeVisible();
  expect(confirms(api)).toHaveLength(1);

  gates[0]!.release();
  await expect(asked.getByRole("status")).toHaveText("Confirming 2 of 3…");
  expect(confirms(api)).toHaveLength(2);
  without(api, [R216.id, R221.id, R224.id]);
  gates[1]!.release();
  await expect(asked.getByRole("status")).toHaveText("Confirming 3 of 3…");
  const before = listReads(api).length;
  gates[2]!.release();

  await expect(dialog(page)).toHaveCount(0);
  expect(confirms(api).map((call) => [call.params["report_id"], call.body])).toEqual([
    ["216", { revision: 1 }],
    ["221", { revision: 7 }],
    ["224", { revision: 1 }],
  ]);
  await expect(outcome(page)).toHaveText("3 texts were confirmed and frozen.");
  // The lists are read again, and the numbers with them.
  await expect.poll(() => listReads(api).length).toBe(before + 3);
  await expect(waitingRows(page, "drafts")).toHaveCount(1);
  await expect(page.locator("#queue-drafts")).toHaveText("Text to confirm · 1");
  await expect(selectedSaid(page)).toHaveText("None selected");
  await expect(box(page, R218)).not.toBeChecked();
  expect(writes(api)).toHaveLength(3);
});

test("'Reject…' asks first, then deletes each selected report once", async ({ page, api }) => {
  await open(page, api);
  await box(page, R218).check();
  await rejectButton(page).click();
  const one = page.getByRole("dialog", { name: "Reject 1 report?" });
  await expect(one.locator("p").first()).toHaveText("The report is removed for good. This cannot be undone.");
  await expect(one.locator("li")).toHaveText([
    "The original file, the text and everything made from them are deleted.",
    "A job running for the report is stopped.",
  ]);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  // The focus is back on the button that asked.
  await expect(rejectButton(page)).toBeFocused();
  expect(writes(api)).toEqual([]);

  await box(page, R224).check();
  await rejectButton(page).click();
  const asked = page.getByRole("dialog", { name: "Reject 2 reports?" });
  await expect(asked.locator("li")).toHaveText([
    "The original files, the texts and everything made from them are deleted.",
    "A job running for one of them is stopped.",
  ]);
  const gate = held();
  api.answer("delete", "/reports/{report_id}", async () => {
    await gate.promise;
    return empty();
  });
  without(api, [R218.id, R224.id]);
  await sent(asked, "Delete 2 reports").click();
  await expect(asked.getByRole("status")).toHaveText("Deleting 1 of 2…");
  await sent(asked, "Delete 2 reports").click({ force: true });
  expect(deletes(api)).toHaveLength(1);
  gate.release();

  await expect(dialog(page)).toHaveCount(0);
  expect(deletes(api).map((call) => call.params["report_id"])).toEqual(["218", "224"]);
  await expect(outcome(page)).toHaveText("2 reports were deleted.");
  await expect(waitingRows(page, "drafts")).toHaveCount(2);
  await expect(page.locator("#queue-drafts")).toHaveText("Text to confirm · 2");
  expect(confirms(api)).toHaveLength(0);
});

test("a report the service refuses is listed with the service's words, as text, and the run goes on", async ({
  page,
  api,
}) => {
  await open(page, api);
  await all(page).check();
  api.answer("post", "/reports/{report_id}/confirm", (call) => {
    const id = Number(call.params["report_id"]);
    if (id === R218.id) return conflict(MARKUP);
    if (id === R221.id) return refuse(404, "not_found", "Report not found.");
    return reply(confirmedAs(120, 950 + id), 202);
  });
  without(api, [R216.id, R221.id, R224.id]);
  await confirmButton(page).click();
  await sent(dialog(page), "Confirm and freeze 4").click();

  await expect(dialog(page)).toHaveCount(0);
  expect(confirms(api)).toHaveLength(4);
  await expect(outcome(page).locator("p")).toHaveText([
    "2 texts were confirmed and frozen.",
    "2 reports were not confirmed:",
  ]);
  await expect(outcome(page).locator("li")).toHaveText([
    `${R218.title}: ${MARKUP}`,
    `${R221.title}: Report not found.`,
  ]);
  await expect(outcome(page).locator("img, a, strong strong")).toHaveCount(0);
  // No notice at the top: nothing failed that may pass.
  await expect(notices(page)).toHaveCount(0);
  // A refused report is not selected any more: its row stays to be opened.
  await expect(waitingRows(page, "drafts")).toHaveCount(1);
  await expect(box(page, R218)).not.toBeChecked();
  await expect(selectedSaid(page)).toHaveText("None selected");

  // The next question takes what the last run came to off the page.
  await box(page, R218).check();
  await rejectButton(page).click();
  await expect(outcome(page)).toHaveCount(0);
});

test("a failure that is not about one report stops the run: the rest is not sent and stays selected", async ({
  page,
  api,
}) => {
  await open(page, api);
  await all(page).check();
  api.answer("post", "/reports/{report_id}/confirm", (call) => {
    const id = Number(call.params["report_id"]);
    return id === R218.id ? limited(20) : reply(confirmedAs(120, 950 + id), 202);
  });
  without(api, [R216.id]);
  await confirmButton(page).click();
  await sent(dialog(page), "Confirm and freeze 4").click();

  await expect(dialog(page)).toHaveCount(0);
  expect(confirms(api).map((call) => call.params["report_id"])).toEqual(["216", "218"]);
  await expect(outcome(page)).toHaveText(
    "1 text was confirmed and frozen. The run stopped with 3 reports left; those still listed stay selected.",
  );
  await expect(notices(page)).toHaveText([
    "Too many requests. This key has reached its request limit. Nothing was changed. Try again in 20 seconds.",
  ]);
  await expect(waitingRows(page, "drafts")).toHaveCount(3);
  await expect(selectedSaid(page)).toHaveText("3 selected");
  for (const row of [R218, R221, R224]) await expect(box(page, row)).toBeChecked();

  // Asked again, the rest is sent, each once; the notice is gone.
  api.answer("post", "/reports/{report_id}/confirm", (call) =>
    reply(confirmedAs(120, 950 + Number(call.params["report_id"])), 202),
  );
  without(api, [R216.id, R218.id, R221.id, R224.id]);
  await confirmButton(page).click();
  await expect(notices(page)).toHaveCount(0);
  await sent(dialog(page), "Confirm and freeze 3").click();
  await expect(outcome(page)).toHaveText("3 texts were confirmed and frozen.");
  expect(confirms(api).map((call) => call.params["report_id"])).toEqual([
    "216",
    "218",
    "218",
    "221",
    "224",
  ]);
  // Nothing waits: the bar is gone with the rows.
  await expect(section(page, "drafts").getByRole("checkbox")).toHaveCount(0);
  await expect(section(page, "drafts").locator("> div > p")).toHaveText("No text is waiting to be confirmed.");
});

test("a key that stops working stops the run and opens the key dialog; a key that may not is told so beside the buttons", async ({
  page,
  api,
}) => {
  await open(page, api);
  await box(page, R216).check();
  await box(page, R218).check();
  api.answer("delete", "/reports/{report_id}", forbidden);
  await rejectButton(page).click();
  await sent(dialog(page), "Delete 2 reports").click();
  await expect(dialog(page)).toHaveCount(0);
  expect(deletes(api)).toHaveLength(1);
  await expect(outcome(page)).toHaveText(
    "No report is known to be deleted. The run stopped with 2 reports left; those still listed stay selected.",
  );
  await expect(bar(page).getByRole("alert")).toHaveText(
    "This key is not allowed to do that. An operator key is needed.",
  );

  api.answer("delete", "/reports/{report_id}", unauthenticated);
  await rejectButton(page).click();
  await expect(bar(page).getByRole("alert")).toHaveCount(0);
  await sent(dialog(page), "Delete 2 reports").click();
  await expect(keyDialog(page)).toBeVisible();
  expect(deletes(api)).toHaveLength(2);
});

test("a selected report that leaves the list leaves the selection", async ({ page, api }) => {
  await open(page, api, { timed: true });
  await box(page, R216).check();
  await box(page, R218).check();
  await expect(selectedSaid(page)).toHaveText("2 selected");
  // Confirmed elsewhere: the next read of the lists has it no more.
  const before = listReads(api).length;
  without(api, [R216.id]);
  await page.clock.runFor(28_000);
  await until(page, () => {
    expect(listReads(api).length).toBeGreaterThanOrEqual(before + 3);
  });
  await expect(waitingRows(page, "drafts")).toHaveCount(3);
  await expect(selectedSaid(page)).toHaveText("1 selected");
  await confirmButton(page).click();
  await expect(page.getByRole("dialog", { name: "Confirm and freeze the text of 1 report?" })).toBeVisible();
  await expect(sent(dialog(page), "Confirm and freeze")).toBeVisible();
  await sent(dialog(page), "Keep it waiting").click();
  // The clock is stopped: the dialog's leaving needs it moved.
  await page.clock.runFor(500);
  await expect(dialog(page)).toHaveCount(0);
  expect(writes(api)).toEqual([]);
});

test("a report that leaves the list while the question is open is not sent", async ({ page, api }) => {
  await open(page, api, { timed: true });
  await box(page, R216).check();
  await box(page, R218).check();
  await rejectButton(page).click();
  await expect(page.getByRole("dialog", { name: "Reject 2 reports?" })).toBeVisible();
  // Confirmed elsewhere while the dialog is open: the next read of the lists has it no more.
  const before = listReads(api).length;
  without(api, [R216.id]);
  await page.clock.runFor(28_000);
  await until(page, () => {
    expect(listReads(api).length).toBeGreaterThanOrEqual(before + 3);
  });
  const asked = page.getByRole("dialog", { name: "Reject 1 report?" });
  await expect(asked).toBeVisible();
  api.answer("delete", "/reports/{report_id}", () => empty());
  without(api, [R216.id, R218.id]);
  await sent(asked, "Delete 1 report").click();
  await expect(outcome(page)).toHaveText("1 report was deleted.");
  // The clock is stopped: the dialog's leaving needs it moved.
  await until(page, async () => {
    expect(await dialog(page).count()).toBe(0);
  });
  expect(deletes(api).map((call) => call.params["report_id"])).toEqual(["218"]);

  // The last one selected leaves too: the question closes, and nothing is sent.
  await box(page, R221).check();
  await rejectButton(page).click();
  await expect(page.getByRole("dialog", { name: "Reject 1 report?" })).toBeVisible();
  const again = listReads(api).length;
  without(api, [R216.id, R218.id, R221.id]);
  await page.clock.runFor(28_000);
  await until(page, () => {
    expect(listReads(api).length).toBeGreaterThanOrEqual(again + 3);
  });
  await until(page, async () => {
    expect(await dialog(page).count()).toBe(0);
  });
  expect(deletes(api)).toHaveLength(1);
});

test("a report decided here leaves the list at once, also when the list cannot be read again", async ({
  page,
  api,
}) => {
  await open(page, api);
  await all(page).check();
  api.answer("post", "/reports/{report_id}/confirm", (call) => {
    const id = Number(call.params["report_id"]);
    return id === R218.id ? limited(20) : reply(confirmedAs(120, 950 + id), 202);
  });
  // The lists cannot be read again: the page keeps those it has.
  api.answer("get", "/reports", down);
  await confirmButton(page).click();
  await sent(dialog(page), "Confirm and freeze 4").click();
  await expect(outcome(page)).toContainText("1 text was confirmed and frozen.");
  // The confirmed report is no row any more, and "Select all" does not take it.
  await expect(waitingRows(page, "drafts")).toHaveCount(3);
  await expect(box(page, R216)).toHaveCount(0);
  await expect(selectedSaid(page)).toHaveText("3 selected");
  api.answer("delete", "/reports/{report_id}", () => empty());
  await rejectButton(page).click();
  await sent(page.getByRole("dialog", { name: "Reject 3 reports?" }), "Delete 3 reports").click();
  await expect(outcome(page)).toHaveText("3 reports were deleted.");
  expect(deletes(api).map((call) => call.params["report_id"])).toEqual(["218", "221", "224"]);
  await expect(section(page, "drafts").getByRole("checkbox")).toHaveCount(0);
});

test("a run sends nothing more once the queue is left", async ({ page, api }) => {
  await open(page, api);
  await all(page).check();
  const gate = held();
  api.answer("delete", "/reports/{report_id}", async () => {
    await gate.promise;
    return empty();
  });
  await rejectButton(page).click();
  await sent(dialog(page), "Delete 4 reports").click();
  await expect(dialog(page).getByRole("status")).toHaveText("Deleting 1 of 4…");
  answerReports(api);
  await page.evaluate(() => window.history.pushState({}, "", "/app/reports"));
  await page.evaluate(() => window.dispatchEvent(new PopStateEvent("popstate")));
  await expect(page.getByRole("region", { name: "Reports" })).toBeVisible();
  gate.release();
  await page.waitForTimeout(300);
  expect(deletes(api).map((call) => call.params["report_id"])).toEqual(["216"]);
});
