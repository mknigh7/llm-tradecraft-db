// "Campaigns for this report" (the canvas's ReportDetail artboard,
// `linkDialog`): the campaigns a report is linked to and the ones it can be
// linked to, each change one `PUT /campaigns/{id}/reports/{rid}`, saved as
// it is made.
import type { Page } from "@playwright/test";
import { READER } from "./data/keys";
import { CAMPAIGNS, ID, linkedTo, LINKS, report, type CampaignRef } from "./data/report";
import { expect, held, keyDialog, test } from "./fixtures";
import type { Api } from "./support/api";
import {
  ADDRESS,
  details,
  dialog,
  closes,
  down,
  enterKey,
  expectBusy,
  forbidden,
  keyAsked,
  main,
  MARKUP,
  NOT_ALLOWED,
  notFound,
  open,
  reads,
  said,
  stopClock,
  unauthenticated,
  writes,
} from "./support/reportPage";

const DECEMBER = CAMPAIGNS[0]!.name;
const NOVEMBER = CAMPAIGNS[1]!.name;
const OCTOBER = CAMPAIGNS[2]!.name;

const campaigns = (page: Page) => dialog(page, "Campaigns for this report");
// The button of the header, by its markup: an open dialog hides the page from roles.
const headerButton = (page: Page) => page.locator("main h1 ~ div > button").nth(1);
const links = (api: Api) => api.calls("put", "/campaigns/{campaign_id}/reports/{report_id}");
/** The rows of the dialog: under "Linked", and under the campaigns to link. */
const linkedRows = (page: Page) =>
  campaigns(page).locator("div").filter({ has: page.locator("> div > span > a") });
const offeredRows = (page: Page) =>
  campaigns(page).locator("div").filter({ has: page.locator("> button[aria-label^='Link to ']") });
const note = (page: Page) => campaigns(page).getByRole("status");

/** Answers the link's write as the service does, and the report with what was linked. */
function serve(api: Api, start: CampaignRef[] = []) {
  let linked = start;
  api.answer("get", "/reports/{report_id}", () => report({ campaigns: linked }));
  api.answer("put", "/campaigns/{campaign_id}/reports/{report_id}", (call) => {
    const id = Number(call.params["campaign_id"]);
    const on = (call.body as { linked: boolean }).linked;
    linked = on
      ? [...linked.filter((one) => one.id !== id), linkedTo(id)].sort((a, b) => b.id - a.id)
      : linked.filter((one) => one.id !== id);
    return { campaign_id: id, report_id: Number(call.params["report_id"]), linked: on };
  });
}

test("'Link to campaign' opens the dialog: the planned and active campaigns, and a link made at once", async ({
  page,
  api,
}) => {
  await open(page, api);
  serve(api);
  const button = main(page).getByRole("button", { name: "Link to campaign" });
  await button.click();
  const box = campaigns(page);
  await expect(box).toHaveAccessibleDescription(
    "Linking the report does not link its behaviors. You choose those on the campaign page. Each change is saved as you make it.",
  );
  // The campaigns are asked for once, the most the service gives.
  expect(api.calls("get", "/campaigns").map((call) => call.query)).toEqual([{ limit: ["200"] }]);
  // Nothing is linked: no "Linked" heading; the campaigns that are open, newest first.
  await expect(box.getByText(/^Linked · /)).toHaveCount(0);
  await expect(box.getByText("Planned and active campaigns", { exact: true })).toBeVisible();
  await expect(offeredRows(page)).toHaveText([
    `${DECEMBER}planned2026-12-01 to 2026-12-18Link`,
    `${NOVEMBER}active2026-11-02 to 2026-11-27Link`,
  ]);
  await expect(box.getByRole("button", { name: `Link to ${DECEMBER}` })).toHaveText("Link");
  const past = box.getByRole("button", { name: "Show completed and cancelled campaigns (4)" });
  await expect(past).toHaveAttribute("aria-pressed", "false");
  await expect(box.getByRole("link", { name: "Create a campaign on the Campaigns page" })).toHaveAttribute(
    "href",
    "/app/campaigns",
  );

  // "Link": one request, and the dialog says what it did.
  await box.getByRole("button", { name: `Link to ${NOVEMBER}` }).click();
  await expect(note(page)).toHaveText([`Linked to ${NOVEMBER}.Open the campaign to choose behaviors`]);
  await expect(note(page).getByRole("link", { name: "Open the campaign to choose behaviors" })).toHaveAttribute(
    "href",
    "/app/campaigns/5",
  );
  expect(links(api)).toHaveLength(1);
  expect(links(api)[0]).toMatchObject({ params: { campaign_id: "5", report_id: String(ID) }, query: {} });
  expect(links(api)[0]!.body).toEqual({ linked: true });
  // It is under "Linked" now, with its name as the way to it, and no longer offered.
  await expect(box.getByText("Linked · 1", { exact: true })).toBeVisible();
  await expect(linkedRows(page)).toHaveText([
    `${NOVEMBER}active2026-11-02 to 2026-11-27no behaviors linked yetUnlink`,
  ]);
  await expect(linkedRows(page).getByRole("link", { name: NOVEMBER })).toHaveAttribute(
    "href",
    "/app/campaigns/5",
  );
  await expect(offeredRows(page)).toHaveText([`${DECEMBER}planned2026-12-01 to 2026-12-18Link`]);
  // The button that was pressed is gone: the focus is on the row's "Unlink".
  await expect(linkedRows(page).getByRole("button", { name: "Unlink" })).toBeFocused();
  // The report was read again.
  await expect.poll(() => reads(api).length).toBe(2);

  // The campaigns that are over, shown and hidden.
  await past.click();
  const hide = box.getByRole("button", { name: "Hide completed and cancelled campaigns" });
  await expect(hide).toHaveAttribute("aria-pressed", "true");
  await expect(box.getByText("Other campaigns", { exact: true })).toBeVisible();
  await expect(offeredRows(page)).toHaveCount(5);
  await expect(offeredRows(page).nth(1)).toHaveText(`${OCTOBER}completed2026-10-05 to 2026-10-30Link`);
  await expect(offeredRows(page).nth(3)).toContainText("cancelled");
  await hide.click();
  await expect(offeredRows(page)).toHaveCount(1);

  // The last open one: nothing is left to link, and the others are still behind their button.
  await box.getByRole("button", { name: `Link to ${DECEMBER}` }).click();
  await expect(box.getByText("Linked · 2", { exact: true })).toBeVisible();
  await expect(box.getByText("No planned or active campaign is left to link.")).toBeVisible();
  await expect(past).toBeVisible();
  expect(links(api)[1]).toMatchObject({ params: { campaign_id: "6" }, body: { linked: true } });

  // "Done" closes; the header's button counts the links and has the focus.
  await box.getByRole("button", { name: "Done" }).click();
  await expect(box).toBeHidden();
  await expect(main(page).getByRole("button", { name: "Campaigns · 2" })).toBeFocused();
  expect(links(api)).toHaveLength(2);
});

test("with links: 'Unlink' at once when no behavior is linked, and asked about when some are", async ({
  page,
  api,
}) => {
  await open(page, api, { report: report({ campaigns: LINKS }) });
  serve(api, LINKS);
  await main(page).getByRole("button", { name: "Campaigns · 2" }).click();
  const box = campaigns(page);
  await expect(box.getByText("Linked · 2", { exact: true })).toBeVisible();
  await expect(linkedRows(page)).toHaveText([
    `${DECEMBER}planned2026-12-01 to 2026-12-18no behaviors linked yetUnlink`,
    `${OCTOBER}completed2026-10-05 to 2026-10-302 behaviors from this report linkedUnlink`,
  ]);
  await expect(offeredRows(page)).toHaveText([`${NOVEMBER}active2026-11-02 to 2026-11-27Link`]);
  await expect(box.getByRole("button", { name: "Show completed and cancelled campaigns (3)" })).toBeVisible();

  // October has two behaviors linked: the row asks, and nothing is sent yet.
  const october = linkedRows(page).nth(1);
  await october.getByRole("button", { name: "Unlink" }).click();
  const asking = october.getByRole("alert");
  await expect(asking).toHaveText(
    "Unlinking also removes the 2 behavior links this report has in the campaign. Briefs already drafted keep their content.Keep linkedUnlink report",
  );
  await expect(october).toHaveCSS("border-color", "rgb(246, 189, 107)");
  await expect(october.getByRole("button", { name: "Unlink", exact: true })).toHaveCount(0);
  await expect(asking.getByRole("button", { name: "Keep linked" })).toBeFocused();
  expect(writes(api)).toEqual([]);
  // "Keep linked" keeps it.
  await page.keyboard.press("Enter");
  await expect(asking).toHaveCount(0);
  await expect(october.getByRole("button", { name: "Unlink", exact: true })).toBeFocused();
  await expect(october).toHaveCSS("border-color", "rgb(38, 45, 56)");
  expect(writes(api)).toEqual([]);

  // December has none: unlinked at once. It is open, so it is offered again.
  await linkedRows(page).nth(0).getByRole("button", { name: "Unlink" }).click();
  await expect(note(page)).toHaveText([`Unlinked from ${DECEMBER}.`]);
  await expect(note(page).getByRole("link")).toHaveCount(0);
  expect(links(api)).toHaveLength(1);
  expect(links(api)[0]).toMatchObject({ params: { campaign_id: "6", report_id: String(ID) }, query: {} });
  expect(links(api)[0]!.body).toEqual({ linked: false });
  await expect(box.getByText("Linked · 1", { exact: true })).toBeVisible();
  await expect(offeredRows(page)).toHaveCount(2);
  await expect(box.getByRole("button", { name: `Link to ${DECEMBER}` })).toBeFocused();

  // October, asked and done: "Unlink report".
  await linkedRows(page).getByRole("button", { name: "Unlink" }).click();
  // Asking takes the line about the last change off.
  await expect(note(page)).toHaveCount(0);
  await linkedRows(page).getByRole("button", { name: "Unlink report" }).click();
  await expect(note(page)).toHaveText([`Unlinked from ${OCTOBER}.`]);
  expect(links(api)[1]).toMatchObject({ params: { campaign_id: "4" }, body: { linked: false } });
  // Nothing is linked: no heading; October is over, so it is behind the button, and "Done" has the focus.
  await expect(box.getByText(/^Linked · /)).toHaveCount(0);
  await expect(box.getByRole("button", { name: "Show completed and cancelled campaigns (4)" })).toBeVisible();
  await expect(box.getByRole("button", { name: "Done" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(box).toBeHidden();
  await expect(main(page).getByRole("button", { name: "Link to campaign" })).toBeFocused();
  await expect.poll(() => reads(api).length).toBe(3);
});

test("superseded behavior links are counted and go with the report; every campaign linked says so", async ({
  page,
  api,
}) => {
  const all = CAMPAIGNS.map((one, index) => linkedTo(one.id, index === 0 ? 1 : 0, index === 0 ? 2 : 0));
  await open(page, api, { report: report({ campaigns: all }) });
  await main(page).getByRole("button", { name: "Campaigns · 6" }).click();
  const first = linkedRows(page).first();
  await expect(first).toContainText("3 behaviors from this report linked, 2 superseded");
  await first.getByRole("button", { name: "Unlink" }).click();
  await expect(first.getByRole("alert")).toContainText(
    "Unlinking also removes the 3 behavior links this report has in the campaign.",
  );
  // Nothing is left to link, open or over, and there is nothing to show more of.
  await expect(campaigns(page).getByText("No planned or active campaign is left to link.")).toBeVisible();
  await expect(campaigns(page).getByRole("button", { name: /completed and cancelled/ })).toHaveCount(0);
});

test("from the details panel: the dialog opens over the panel, and the panel lists what was linked", async ({
  page,
  api,
}) => {
  await open(page, api, { address: `${ADDRESS}?panel=details` });
  serve(api);
  const panel = details(page);
  await expect(panel).toContainText("Not linked to a campaign");
  const manage = panel.getByRole("button", { name: "Link to campaign" });
  await manage.focus();
  await page.keyboard.press("Enter");
  const box = campaigns(page);
  await expect(box).toBeVisible();
  // By keyboard: Tab reaches the first "Link"; Enter links.
  await box.getByRole("button", { name: `Link to ${DECEMBER}` }).focus();
  await page.keyboard.press("Enter");
  await expect(note(page)).toContainText(`Linked to ${DECEMBER}.`);
  // Escape closes the dialog and not the panel; the button, renamed, has the focus.
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("button", { name: "Change campaign links" })).toBeFocused();
  await expect(panel).toContainText("Linked to 1 campaign");
  await expect(panel.getByRole("link", { name: DECEMBER })).toHaveAttribute("href", "/app/campaigns/6");
  // The second Escape closes the panel.
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(main(page).getByRole("button", { name: "Campaigns · 1" })).toBeVisible();
});

test("a link is one request while it is under way; a refusal is the service's words, a failure the notice", async ({
  page,
  api,
}) => {
  await open(page, api, { report: report({ campaigns: [linkedTo(4)] }) });
  let answer = held();
  api.answer("put", "/campaigns/{campaign_id}/reports/{report_id}", async () => {
    await answer.promise;
    return notFound(`Campaign ${MARKUP}`);
  });
  await main(page).getByRole("button", { name: "Campaigns · 1" }).click();
  const box = campaigns(page);
  const december = box.getByRole("button", { name: `Link to ${DECEMBER}` });
  await expectBusy(december, false);
  await december.dblclick({ force: true });
  // Under way: no button of the dialog sends another.
  await expectBusy(december);
  await expectBusy(box.getByRole("button", { name: `Link to ${NOVEMBER}` }));
  await expectBusy(box.getByRole("button", { name: "Unlink" }));
  await box.getByRole("button", { name: `Link to ${NOVEMBER}` }).click({ force: true });
  await box.getByRole("button", { name: "Unlink" }).click({ force: true });
  await december.press("Enter");
  expect(links(api)).toHaveLength(1);
  answer.release();
  // The service's refusal, as text; nothing moved; the report is read again.
  await expect(box.getByRole("alert")).toHaveText([`Campaign ${MARKUP} not found.`]);
  await expect(box.locator("img")).toHaveCount(0);
  await expect(note(page)).toHaveCount(0);
  await expect(offeredRows(page)).toHaveCount(2);
  await expect.poll(() => reads(api).length).toBe(2);
  await expectBusy(december, false);

  // The role, then the service down: the notice at the top of the dialog.
  api.answer("put", "/campaigns/{campaign_id}/reports/{report_id}", forbidden);
  await december.click();
  await expect(box.getByRole("alert")).toHaveText([NOT_ALLOWED]);
  api.answer("put", "/campaigns/{campaign_id}/reports/{report_id}", down);
  await december.click();
  await expect(box.getByRole("status")).toHaveText([
    "The service is not available. Nothing was changed. Try again in a while.",
  ]);
  await expect(box.getByRole("alert")).toHaveCount(0);
  expect(links(api)).toHaveLength(3);
  await expect(box.getByText("Linked · 1", { exact: true })).toBeVisible();

  // A link answered after "Done": the header counts it; a refusal is said under the header's buttons.
  answer = held();
  api.answer("put", "/campaigns/{campaign_id}/reports/{report_id}", async (call) => {
    await answer.promise;
    return { campaign_id: Number(call.params["campaign_id"]), report_id: ID, linked: true };
  });
  await december.click();
  await box.getByRole("button", { name: "Done" }).click();
  await expect(box).toBeHidden();
  api.answer("get", "/reports/{report_id}", report({ campaigns: [linkedTo(6), linkedTo(4)] }));
  answer.release();
  await expect(main(page).getByRole("button", { name: "Campaigns · 2" })).toBeVisible();
  await expect(box).toBeHidden();
  answer = held();
  api.answer("put", "/campaigns/{campaign_id}/reports/{report_id}", async () => {
    await answer.promise;
    return notFound("Campaign");
  });
  await main(page).getByRole("button", { name: "Campaigns · 2" }).click();
  await box.getByRole("button", { name: `Link to ${NOVEMBER}` }).click();
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  answer.release();
  await expect(said(page)).toHaveText(["The campaign link was not changed. Campaign not found."]);
  await expect(box).toBeHidden();
});

test("the campaigns loading, failing, none at all, and a name with markup", async ({ page, api }) => {
  await stopClock(page);
  let list: "down" | "none" | "markup" = "down";
  await open(page, api, { report: report({ campaigns: [linkedTo(6)] }) });
  api.answer("get", "/campaigns", () =>
    list === "down" ? down() : list === "none" ? [] : [{ ...CAMPAIGNS[1]!, name: `Name ${MARKUP}` }],
  );
  await main(page).getByRole("button", { name: "Campaigns · 1" }).click();
  await page.clock.runFor(500);
  const box = campaigns(page);
  // The list cannot be read: it says so in its place; what is linked is shown, without its period.
  await expect(box.getByRole("status")).toContainText("The service is not available.");
  await expect(box.getByRole("status")).toContainText("The page tries again in 5 seconds.");
  await expect(linkedRows(page)).toHaveText([`${DECEMBER}plannedno behaviors linked yetUnlink`]);
  // No campaign but the linked one... the service lists none: nothing to link, nothing to show more of.
  list = "none";
  await page.clock.runFor(5000);
  await expect(box.getByText("No planned or active campaign is left to link.")).toBeVisible();
  await expect(box.getByRole("button", { name: /completed and cancelled/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await closes(page, box);
  // A name with markup is text, in the row, on its button and in the line after linking.
  list = "markup";
  api.answer("put", "/campaigns/{campaign_id}/reports/{report_id}", () => ({
    campaign_id: 5,
    report_id: ID,
    linked: true,
  }));
  await headerButton(page).click();
  await page.clock.runFor(500);
  await expect(offeredRows(page)).toHaveText([`Name ${MARKUP}active2026-11-02 to 2026-11-27Link`]);
  await box.getByRole("button", { name: `Link to Name ${MARKUP}` }).click();
  await expect(note(page)).toContainText(`Linked to Name ${MARKUP}.`);
  await expect(box.locator("img")).toHaveCount(0);
  await expect(box.locator("strong")).toHaveCount(0);
  await expect(box.locator('a[href^="javascript"]')).toHaveCount(0);
});

test("a key lost in the dialog: its buttons that write are gone and a line says why; a reader's key keeps them hidden", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await open(page, api, { report: report({ campaigns: LINKS }) });
  api.answer("put", "/campaigns/{campaign_id}/reports/{report_id}", unauthenticated);
  await main(page).getByRole("button", { name: "Campaigns · 2" }).click();
  await page.clock.runFor(500);
  const box = campaigns(page);
  await box.getByRole("button", { name: `Link to ${NOVEMBER}` }).click();
  await keyAsked(page);
  expect(links(api)).toHaveLength(1);
  await page.keyboard.press("Escape");
  await closes(page, keyDialog(page));
  // The dialog stays, showing what it showed, with "Done" and the toggle alone.
  await expect(box).toBeVisible();
  await expect(box.getByRole("status")).toHaveText(["No key is in use, so nothing can be changed here."]);
  await expect(linkedRows(page)).toHaveCount(2);
  await expect(box.getByRole("button")).toHaveText([
    "Enter a key",
    "Show completed and cancelled campaigns (3)",
    "Done",
  ]);
  await expect(box.getByRole("alert")).toHaveCount(0);

  // The line offers the key dialog, since the header is behind this one.
  api.answer("get", "/keys/current", READER);
  await box.getByRole("button", { name: "Enter a key" }).click();
  await keyAsked(page);
  await enterKey(page, "ltdb_reader", READER);
  await expect(box.getByRole("status")).toHaveText([
    "This key cannot change anything here: an operator key is needed.",
  ]);
  await expect(box.getByRole("button")).toHaveText(["Show completed and cancelled campaigns (3)", "Done"]);
  await page.clock.runFor(60_000);
  expect(links(api)).toHaveLength(1);
  // Closed, a reader has no way to open it again.
  await box.getByRole("button", { name: "Done" }).click();
  await closes(page, box);
  await expect(main(page).getByRole("button", { name: /campaign/i })).toHaveCount(0);
});
