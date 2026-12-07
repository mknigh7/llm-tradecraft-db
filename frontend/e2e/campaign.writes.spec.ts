// What changes a campaign (the canvas's Campaign artboard): edit, draft a
// brief and retry its job, link and unlink a report, link and unlink
// behaviors, replace a superseded behavior. Each write asserts its request,
// whole. What must not happen is in campaign.guard.spec.ts.
import type { Locator, Page } from "@playwright/test";
import {
  answerCampaign,
  B,
  CURRENT,
  detail,
  failedJob,
  FAILED_JOB,
  ID,
  links,
  NOVEMBER,
  NOVEMBER_OBJECTIVE,
  QUEUED_JOB,
  R,
  REPORTS,
  Service,
  type Linked,
  type LinkedBehavior,
} from "./data/campaigns";
import { expect, held, noAnswer, reply, test } from "./fixtures";
import type { Api, Call } from "./support/api";
import {
  behavior,
  behaviors,
  briefsSection,
  broken,
  button,
  campaignReads,
  card,
  cards,
  conflict,
  dialog,
  down,
  expectBusy,
  field,
  forbidden,
  head,
  invalid,
  limited,
  linkedSection,
  main,
  MARKUP,
  NAME_TAKEN,
  names,
  NOT_ALLOWED,
  open,
  openList,
  picks,
  stats,
  supersededNotice,
  title,
  until,
  versions,
  writes,
} from "./support/campaignPage";

const OAUTH = "OAuth application abuse in mail tenants";
const KIT = "Phishing kit targets identity provider sign-in pages";
const HELPDESK = "Help-desk impersonation leads to remote tool installs";
const DEVICE = "Device code phishing against cloud tenants";
const DELEGATION = "Mailbox delegation abuse after tenant compromise";
const TOKEN = "Token theft from developer workstations";
const OLD_MAIL = "Reads mailboxes through the mail API with the granted application token";

const patches = (api: Api) => api.calls("patch", "/campaigns/{campaign_id}");
const reportLinks = (api: Api) => api.calls("put", "/campaigns/{campaign_id}/reports/{report_id}");
const behaviorLinks = (api: Api) =>
  api.calls("put", "/campaigns/{campaign_id}/behaviors/{behavior_id}");
const drafts = (api: Api) => api.calls("post", "/campaigns/{campaign_id}/briefs");
const retries = (api: Api) => api.calls("post", "/jobs/{job_id}/retry");
const evidenceReads = (api: Api) => api.calls("get", "/reports/{report_id}/evidence");
const reportSearches = (api: Api) => api.calls("get", "/reports");
const sent = (call: Call) => ({ path: call.path, query: call.query, body: call.body });

const editButton = (page: Page) => button(head(page), "Edit campaign");
const draftButton = (page: Page) => button(briefsSection(page), "Draft a brief");
const linkButton = (page: Page) => button(linkedSection(page), "Link a report");
const alerts = (box: Locator) => box.locator("[role=alert]");
/** The notice at the top of a dialog. */
const noticeIn = (box: Locator) => box.locator("> [role=status], form > [role=status]").first();
const statuses = (box: Locator) => box.locator("[role=group] button");

async function openEdit(page: Page): Promise<Locator> {
  await editButton(page).click();
  const form = dialog(page, "Edit campaign");
  await expect(form).toBeVisible();
  return form;
}

test("'Edit campaign' opens with the campaign's values; the status buttons and their note; 'Discard changes', Escape and a press beside it close it, and the button has the focus again", async ({
  page,
  api,
}) => {
  await open(page, api);
  const form = await openEdit(page);
  await expect(form.locator("h2")).toHaveText("Edit campaign");
  await expect(form.locator("h2 + p")).toHaveText(
    "Linked reports and behaviors are not changed here, and briefs already drafted stay as they were written.",
  );
  await expect(form.locator("label")).toHaveText([
    "Name",
    "Period start",
    "Period end",
    /^ObjectiveOptional\. One or two sentences on what the campaign tests\./,
  ]);
  await expect(field(form, "Name")).toHaveValue(NOVEMBER);
  await expect(field(form, "Period start")).toHaveValue("2026-11-02");
  await expect(field(form, "Period end")).toHaveValue("2026-11-27");
  await expect(form.locator("textarea")).toHaveValue(NOVEMBER_OBJECTIVE);
  await expect(statuses(form)).toHaveText(["planned", "active", "completed", "cancelled"]);
  await expect(form.locator("[role=group]")).toHaveAccessibleName("Status");
  await expect(statuses(form).nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(form.locator("[role=group] + p")).toHaveText("Active: the campaign is running.");
  await expect(alerts(form)).toHaveCount(0);

  // The four statuses, by mouse and by keyboard, each with its line.
  await statuses(form).nth(0).click();
  await expect(statuses(form).nth(0)).toHaveAttribute("aria-pressed", "true");
  await expect(statuses(form).nth(1)).toHaveAttribute("aria-pressed", "false");
  await expect(form.locator("[role=group] + p")).toHaveText(
    "Planned: the default for a new campaign.",
  );
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(statuses(form).nth(2)).toHaveAttribute("aria-pressed", "true");
  await expect(form.locator("[role=group] + p")).toHaveText(
    "Completed: the campaign has finished. It stays in the list with its reports, behaviors and briefs.",
  );
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await expect(statuses(form).nth(3)).toHaveAttribute("aria-pressed", "true");
  await expect(form.locator("[role=group] + p")).toHaveText(
    "Cancelled: the campaign was called off. It stays in the list with its reports, behaviors and briefs.",
  );
  // Tab goes on to the two buttons, as drawn.
  await page.keyboard.press("Tab");
  await expect(button(form, "Discard changes")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(button(form, "Save campaign")).toBeFocused();

  // Closed without saving, the page is as it was, and so is the form when it opens again.
  await button(form, "Discard changes").click();
  await expect(form).toBeHidden();
  await expect(editButton(page)).toBeFocused();
  await expect(head(page).locator("h1 + span")).toHaveText("active");
  await page.keyboard.press("Enter");
  await expect(statuses(form).nth(1)).toHaveAttribute("aria-pressed", "true");
  await field(form, "Name").fill("Typed and dropped");
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();
  await expect(editButton(page)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(field(form, "Name")).toHaveValue(NOVEMBER);
  await page.mouse.click(20, 400);
  await expect(form).toBeHidden();
  await expect(editButton(page)).toBeFocused();
  await expect(main(page).locator("> [role=status]")).toHaveCount(0);
  expect(writes(api)).toEqual([]);
});

test("the edit form refuses what the artboard refuses, under the field it is about, without a request", async ({
  page,
  api,
}) => {
  await open(page, api);
  const form = await openEdit(page);
  const name = field(form, "Name");
  const start = field(form, "Period start");
  const end = field(form, "Period end");
  const save = button(form, "Save campaign");

  await name.fill("  ");
  await save.click();
  await expect(alerts(form)).toHaveText(["Give the campaign a name."]);
  await expect(form.locator("label:has(input[type=text]) + [role=alert]")).toHaveCount(1);
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(start).not.toHaveAttribute("aria-invalid");

  await name.fill(NOVEMBER);
  await expect(alerts(form)).toHaveCount(0);
  await end.fill("");
  await name.press("Enter");
  await expect(alerts(form)).toHaveText(["Set both the period start and the period end."]);
  await expect(form.locator("div:has(input[type=date]) + [role=alert]")).toHaveCount(1);
  // The artboard outlines both dates for a refusal of the period.
  await expect(start).toHaveAttribute("aria-invalid", "true");
  await expect(end).toHaveAttribute("aria-invalid", "true");
  await expect(name).not.toHaveAttribute("aria-invalid");

  await end.fill("2026-11-01");
  await save.click();
  await expect(alerts(form)).toHaveText(["The period end is before the period start."]);
  await expect(form).toBeVisible();
  expect(writes(api)).toEqual([]);
});

test("'Save campaign' sends what changed, once: the page shows the answer, says 'Campaign saved.', and reads the campaign again", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const gate = held<void>();
  api.answer("patch", "/campaigns/{campaign_id}", async (call) => {
    await gate.promise;
    return service.patch(call.body as never);
  });
  const form = await openEdit(page);
  await field(form, "Name").fill("  November 2026 · Mail tenant takeover, second run ");
  await field(form, "Period end").fill("2026-12-04");
  await statuses(form).nth(2).click();

  // A double click, a press and Enter while it is under way send one request.
  const save = button(form, "Save campaign");
  await save.dblclick();
  await expectBusy(save);
  await save.click({ force: true });
  await field(form, "Name").press("Enter");
  // What is typed or chosen meanwhile would not be what was sent: the form is held.
  await expect(field(form, "Name")).toHaveAttribute("readonly", "");
  await expect(form.locator("textarea")).toHaveAttribute("readonly", "");
  await statuses(form).nth(3).click({ force: true });
  await expect(statuses(form).nth(2)).toHaveAttribute("aria-pressed", "true");
  expect(patches(api).map(sent)).toEqual([
    {
      path: `/campaigns/${ID}`,
      query: {},
      body: {
        name: "November 2026 · Mail tenant takeover, second run",
        period_end: "2026-12-04",
        status: "completed",
      },
    },
  ]);
  gate.release();
  await expect(form).toBeHidden();
  await expect(title(page)).toHaveText("November 2026 · Mail tenant takeover, second run");
  await expect(head(page).locator("h1 + span")).toHaveText("completed");
  await expect(head(page)).toContainText("2026-11-02 to 2026-12-04");
  await expect(main(page).locator("> [role=status]")).toHaveText(["Campaign saved."]);
  await expect(editButton(page)).toBeFocused();
  // The campaign is read again, and what it says is what was saved.
  await expect.poll(() => campaignReads(api).length).toBe(2);
  await expect(title(page)).toHaveText("November 2026 · Mail tenant takeover, second run");
  await expect(cards(page)).toHaveCount(3);
  expect(patches(api)).toHaveLength(1);

  // Opening the form again takes the line away; it has what was saved.
  await editButton(page).click();
  await expect(main(page).locator("> [role=status]")).toHaveCount(0);
  await expect(field(form, "Name")).toHaveValue("November 2026 · Mail tenant takeover, second run");
  await expect(statuses(form).nth(2)).toHaveAttribute("aria-pressed", "true");
});

test("nothing changed closes the form and sends nothing; an emptied objective is sent as null; a status alone is sent alone", async ({
  page,
  api,
}) => {
  await open(page, api);
  const form = await openEdit(page);
  // Spaces around a text are no change.
  await field(form, "Name").fill(` ${NOVEMBER} `);
  await button(form, "Save campaign").click();
  await expect(form).toBeHidden();
  await expect(main(page).locator("> [role=status]")).toHaveCount(0);
  expect(writes(api)).toEqual([]);

  await editButton(page).click();
  await form.locator("textarea").fill("   ");
  await field(form, "Name").press("Enter");
  await expect(form).toBeHidden();
  expect(patches(api).at(-1)!.body).toEqual({ objective: null });
  await expect(head(page).locator("p")).toHaveText("No objective written yet.");
  await expect(main(page).locator("> [role=status]")).toHaveText(["Campaign saved."]);

  await editButton(page).click();
  await expect(form.locator("textarea")).toHaveValue("");
  await statuses(form).nth(3).click();
  await button(form, "Save campaign").click();
  await expect(form).toBeHidden();
  expect(patches(api).at(-1)!.body).toEqual({ status: "cancelled" });
  await expect(head(page).locator("h1 + span")).toHaveText("cancelled");

  await editButton(page).click();
  await form.locator("textarea").fill("Written again.");
  await field(form, "Period start").fill("2026-11-03");
  await button(form, "Save campaign").click();
  await expect(form).toBeHidden();
  expect(patches(api).at(-1)!.body).toEqual({
    objective: "Written again.",
    period_start: "2026-11-03",
  });
  expect(patches(api)).toHaveLength(3);
});

test("a name in use is the service's conflict, under the name field; the other refusals in their places; the form stays and can be sent again", async ({
  page,
  api,
}) => {
  await open(page, api);
  const form = await openEdit(page);
  const save = button(form, "Save campaign");
  await field(form, "Name").fill("October 2026 · Ransomware precursor activity");

  api.answer("patch", "/campaigns/{campaign_id}", () => conflict(`${NAME_TAKEN} ${MARKUP}`, "body.name"));
  await save.click();
  const underName = form.locator("label:has(input[type=text]) + [role=alert]");
  await expect(underName).toHaveText(`${NAME_TAKEN} ${MARKUP}`);
  await expect(underName.locator("img, a, strong")).toHaveCount(0);
  await expect(alerts(form)).toHaveCount(1);
  await expect(field(form, "Name")).toHaveAttribute("aria-invalid", "true");
  // A conflict that names a field is the form's to correct: it can be sent again.
  await expect(save).toBeVisible();

  api.answer("patch", "/campaigns/{campaign_id}", () =>
    invalid("The request is not valid.", [{ field: "body.period_end", message: "period_end is before period_start." }]),
  );
  await save.click();
  await expect(form.locator("div:has(input[type=date]) + [role=alert]")).toHaveText(
    "period_end is before period_start.",
  );
  await expect(alerts(form)).toHaveCount(1);

  api.answer("patch", "/campaigns/{campaign_id}", () => invalid("period_end is before period_start."));
  await save.click();
  await expect(alerts(form)).toHaveText(["period_end is before period_start."]);
  await expect(form.locator("form > div:last-child > [role=alert]")).toHaveCount(1);

  api.answer("patch", "/campaigns/{campaign_id}", forbidden);
  await save.click();
  await expect(alerts(form)).toHaveText([NOT_ALLOWED]);

  api.answer("patch", "/campaigns/{campaign_id}", down);
  await save.click();
  await expect(noticeIn(form)).toHaveText(
    "The service is not available. Nothing was changed. Try again in a while.",
  );
  await expect(alerts(form)).toHaveCount(0);
  api.answer("patch", "/campaigns/{campaign_id}", () => limited(20));
  await save.click();
  await expect(noticeIn(form)).toContainText("Try again in 20 seconds.");
  api.answer("patch", "/campaigns/{campaign_id}", broken);
  await save.click();
  await expect(noticeIn(form)).toContainText("The service could not answer.");
  api.answer("patch", "/campaigns/{campaign_id}", noAnswer);
  await save.click();
  await expect(noticeIn(form)).toContainText("It is not known whether the change was stored.");

  // Nothing was sent again by the page; the page behind is as it was.
  expect(patches(api)).toHaveLength(8);
  await expect(field(form, "Name")).toHaveValue("October 2026 · Ransomware precursor activity");
  await expect(title(page)).toHaveText(NOVEMBER);
});

test("a poll changes what the page shows and never what is typed in the form", async ({
  page,
  api,
}) => {
  const service = await open(page, api, {
    timed: true,
    service: new Service({
      campaign: detail({
        latest_draft_job: { id: QUEUED_JOB, kind: "brief_draft", state: "queued", error: null },
      }),
    }),
  });
  await editButton(page).click();
  await page.clock.runFor(500);
  const form = dialog(page, "Edit campaign");
  await field(form, "Name").fill("Typed while a draft runs");
  await form.locator("textarea").fill("An objective being typed.");
  // Somebody else renames the campaign; the page learns of it with its next poll.
  service.campaign.name = "Renamed elsewhere";
  service.campaign.status = "completed";
  await until(page, () => expect(title(page)).toHaveText("Renamed elsewhere", { timeout: 250 }));
  await expect(head(page).locator("h1 + span")).toHaveText("completed");
  await expect(field(form, "Name")).toHaveValue("Typed while a draft runs");
  await expect(form.locator("textarea")).toHaveValue("An objective being typed.");
  await expect(statuses(form).nth(1)).toHaveAttribute("aria-pressed", "true");
  // Saved, only what the operator changed is sent: the status was not touched.
  await button(form, "Save campaign").click();
  await expect.poll(() => patches(api).length).toBe(1);
  expect(patches(api)[0]!.body).toEqual({
    name: "Typed while a draft runs",
    objective: "An objective being typed.",
  });
});

test("text typed in the edit form is asked about before the page is left, and marks the page for the browser", async ({
  page,
  api,
}) => {
  // Arrived from the list, so that Back is a move inside the application.
  await openList(page, api);
  answerCampaign(api);
  await names(page).filter({ hasText: NOVEMBER }).click();
  await expect(title(page)).toHaveText(NOVEMBER);
  const warned = () =>
    page.evaluate(() => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    });
  const form = await openEdit(page);
  await expect.poll(warned).toBe(false);
  await form.locator("textarea").fill("Typed and not saved.");
  await expect.poll(warned).toBe(true);
  await page.goBack();
  const leave = page.getByRole("dialog", { name: "Leave this page?" });
  await expect(leave).toBeVisible();
  await leave.getByRole("button", { name: "Stay on the page" }).click();
  await expect(leave).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/app/campaigns/${ID}$`));
  await expect(dialog(page, "Edit campaign").locator("textarea")).toHaveValue("Typed and not saved.");
  // Put back as it was, nothing is unsaved.
  await dialog(page, "Edit campaign").locator("textarea").fill(NOVEMBER_OBJECTIVE);
  await expect.poll(warned).toBe(false);
  expect(writes(api)).toEqual([]);
});

// Drafting a brief.

test("'Draft a brief' opens its dialog: the linked reports, all included, and the four notes; a report is left out and included again", async ({
  page,
  api,
}) => {
  await open(page, api);
  await draftButton(page).click();
  const box = dialog(page, "Draft brief version 4");
  await expect(box.locator("h2 + p")).toHaveText(
    "Choose which linked reports to draft from. All are included unless you leave some out.",
  );
  await expect(box.locator("[role=group]")).toHaveAccessibleName("Source reports");
  await expect(picks(box)).toHaveText([
    `${OAUTH}2 linked behaviors · 2 superseded, left outincluded`,
    `${KIT}3 linked behaviorsincluded`,
    `${HELPDESK}2 linked behaviorsincluded`,
  ]);
  for (const index of [0, 1, 2]) await expect(picks(box).nth(index)).toHaveAttribute("aria-pressed", "true");
  await expect(box.locator("ul li")).toHaveText([
    "Only behaviors linked to this campaign are shown to the model, 200 at most. The model writes no citations: each step names its behaviors, and their statements and cited lines are read from the reports.",
    "The brief will not contain domains, IP addresses, URLs or email addresses; the model is asked for placeholders. Command lines, file paths and registry keys are kept.",
    "Superseded behaviors are left out. Choose their replacements first if the brief should cover them.",
    "A draft with a domain, IP address, URL or email address in it is not kept; the job tries up to three times.",
  ]);
  const go = box.locator("> div:last-child button").last();
  await expect(go).toHaveText("Draft from 3 reports");
  await expect(go).toHaveAttribute("aria-disabled", "false");

  // Left out and included again, by mouse and by keyboard.
  await picks(box).nth(2).click();
  await expect(picks(box).nth(2)).toHaveAttribute("aria-pressed", "false");
  await expect(picks(box).nth(2)).toHaveText(`${HELPDESK}2 linked behaviorsleft out`);
  await expect(go).toHaveText("Draft from 2 reports");
  await page.keyboard.press("Shift+Tab");
  await expect(picks(box).nth(1)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(go).toHaveText("Draft from 1 report");
  await page.keyboard.press("Enter");
  await expect(go).toHaveText("Draft from 2 reports");
  await picks(box).nth(0).click();
  await picks(box).nth(1).click();
  await expect(go).toHaveText("Include at least one report");
  await expect(go).toHaveAttribute("aria-disabled", "true");
  // Pressed, the button that cannot draft sends nothing.
  await go.click({ force: true });
  await go.focus();
  await page.keyboard.press("Enter");
  expect(writes(api)).toEqual([]);

  // "Cancel", Escape and a press beside the dialog close it; the button has the focus again.
  await button(box, "Cancel").click();
  await expect(box).toBeHidden();
  await expect(draftButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  // Opened again, every report is included.
  await expect(go).toHaveText("Draft from 3 reports");
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  await expect(draftButton(page)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(box).toBeVisible();
  await page.mouse.click(20, 400);
  await expect(box).toBeHidden();
  expect(writes(api)).toEqual([]);
});

test("the draft is refused without a current behavior and with more than 200; the next version is counted from the versions", async ({
  page,
  api,
}) => {
  const linked: Linked[] = links();
  // The first report has superseded links alone; the second, 201 current ones.
  linked[0]!.behaviors = linked[0]!.behaviors.filter((one) => one.superseded);
  const one: LinkedBehavior = linked[1]!.behaviors[0]!;
  linked[1]!.behaviors = Array.from({ length: 201 }, (_, index) => ({
    ...one,
    id: 7000 + index,
    ordinal: index + 1,
  }));
  await open(page, api, { service: new Service({ campaign: detail({ linked }), briefs: [] }) });
  await draftButton(page).click();
  const box = dialog(page, "Draft brief version 1");
  await expect(picks(box)).toHaveText([
    `${OAUTH}0 linked behaviors · 2 superseded, left outincluded`,
    `${KIT}201 linked behaviorsincluded`,
    `${HELPDESK}2 linked behaviorsincluded`,
  ]);
  const go = box.locator("> div:last-child button").last();
  await expect(go).toHaveText("More than 200 behaviors: leave a report out");
  await expect(go).toHaveAttribute("aria-disabled", "true");
  await picks(box).nth(1).click();
  await expect(go).toHaveText("Draft from 2 reports");
  await picks(box).nth(2).click();
  await expect(go).toHaveText("No current linked behavior in these reports");
  await expect(go).toHaveAttribute("aria-disabled", "true");
  await go.click({ force: true });
  expect(writes(api)).toEqual([]);
});

test("'Draft from 2 reports' sends the included reports, once: the drafting row with what it drafts from, the number, the greyed button and its line", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const gate = held<void>();
  api.answer("post", "/campaigns/{campaign_id}/briefs", async () => {
    await gate.promise;
    return reply(service.queue(), 202);
  });
  await draftButton(page).click();
  const box = dialog(page, "Draft brief version 4");
  await picks(box).nth(2).click();
  const go = button(box, "Draft from 2 reports");
  await go.dblclick();
  await expectBusy(go);
  await go.click({ force: true });
  await go.focus();
  await page.keyboard.press("Enter");
  // What is chosen meanwhile would not be what was sent.
  await picks(box).nth(1).click({ force: true });
  await expect(picks(box).nth(1)).toHaveAttribute("aria-pressed", "true");
  // The included reports are named, lowest ID first, also when all are included.
  expect(drafts(api).map(sent)).toEqual([
    { path: `/campaigns/${ID}/briefs`, query: {}, body: { report_ids: [R.kit, R.oauth] } },
  ]);
  gate.release();
  await expect(box).toBeHidden();
  await expect(versions(page).nth(0).locator("> div")).toHaveText([
    "Version 4drafting",
    "Queued · from 2 reports, 5 behaviors",
    `job #${QUEUED_JOB} queued`,
  ]);
  await expect(versions(page)).toHaveCount(4);
  await expect(stats(page).nth(3)).toHaveText("Brief versions3 + 1 drafting");
  await expect(draftButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(draftButton(page)).toBeFocused();
  await expect(briefsSection(page).locator("> p[role=status]")).toHaveText(
    "A draft is queued or running for this campaign. Another can be started when it has ended.",
  );
  // The campaign is read again; its job is the one the service answered with.
  await expect.poll(() => campaignReads(api).length).toBeGreaterThanOrEqual(2);
  await expect(versions(page).nth(0)).toContainText(`job #${QUEUED_JOB} queued`);
  expect(drafts(api)).toHaveLength(1);
  expect(writes(api)).toEqual([`POST /campaigns/${ID}/briefs`]);
});

test("every report included is named in the request, lowest ID first", async ({ page, api }) => {
  await open(page, api);
  await draftButton(page).click();
  await button(dialog(page, "Draft brief version 4"), "Draft from 3 reports").click();
  await expect(dialog(page, "Draft brief version 4")).toBeHidden();
  expect(drafts(api)[0]!.body).toEqual({ report_ids: [R.helpdesk, R.kit, R.oauth] });
  await expect(versions(page).nth(0)).toContainText("Queued · from 3 reports, 7 behaviors");
});

test("a draft the service refuses: its words beside the button, a failure that may pass as the notice in the dialog", async ({
  page,
  api,
}) => {
  await open(page, api);
  await draftButton(page).click();
  const box = dialog(page, "Draft brief version 4");
  const go = button(box, "Draft from 3 reports");

  api.answer("post", "/campaigns/{campaign_id}/briefs", () =>
    invalid(`report_ids names a report that is not linked to the campaign. ${MARKUP}`),
  );
  await go.click();
  await expect(alerts(box)).toHaveText([
    `report_ids names a report that is not linked to the campaign. ${MARKUP}`,
  ]);
  await expect(box.locator("> div:last-child > [role=alert]")).toHaveCount(1);
  await expect(alerts(box).locator("img, a, strong")).toHaveCount(0);
  // An invalid request can be corrected and sent again.
  await expect(go).toBeVisible();

  api.answer("post", "/campaigns/{campaign_id}/briefs", forbidden);
  await go.click();
  await expect(alerts(box)).toHaveText([NOT_ALLOWED]);
  api.answer("post", "/campaigns/{campaign_id}/briefs", down);
  await go.click();
  await expect(noticeIn(box)).toHaveText(
    "The service is not available. Nothing was changed. Try again in a while.",
  );
  await expect(alerts(box)).toHaveCount(0);
  api.answer("post", "/campaigns/{campaign_id}/briefs", noAnswer);
  await go.click();
  await expect(noticeIn(box)).toContainText("It is not known whether the change was stored.");
  expect(drafts(api)).toHaveLength(4);
  await expect(versions(page)).toHaveCount(3);
});

test("'Retry the job' queues it again, once: the row becomes the new job's, and the focus goes to 'Draft a brief'", async ({
  page,
  api,
}) => {
  const service = await open(page, api, {
    service: new Service({ campaign: detail({ latest_draft_job: failedJob("brief_links_changed") }) }),
  });
  const gate = held<void>();
  api.answer("post", "/jobs/{job_id}/retry", async () => {
    await gate.promise;
    return reply(service.queue(), 202);
  });
  const retry = button(briefsSection(page), "Retry the job");
  await retry.dblclick();
  await expectBusy(retry);
  await retry.click({ force: true });
  await retry.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  expect(retries(api).map(sent)).toEqual([
    { path: `/jobs/${FAILED_JOB}/retry`, query: {}, body: null },
  ]);
  gate.release();
  await expect(versions(page).nth(0).locator("> div")).toHaveText([
    "Version 4drafting",
    "Queued",
    `job #${QUEUED_JOB} queued again`,
  ]);
  await expect(button(briefsSection(page), "Retry the job")).toHaveCount(0);
  await expect(draftButton(page)).toBeFocused();
  await expect(draftButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(stats(page).nth(3)).toHaveText("Brief versions3 + 1 drafting");
  await expect.poll(() => campaignReads(api).length).toBeGreaterThanOrEqual(2);
  expect(retries(api)).toHaveLength(1);
});

test("a retry the service refuses is said in the row, in its words; a failure that may pass as the notice there", async ({
  page,
  api,
}) => {
  await open(page, api, {
    service: new Service({ campaign: detail({ latest_draft_job: failedJob("model_refused") }) }),
  });
  const row = versions(page).nth(0);
  api.answer("post", "/jobs/{job_id}/retry", forbidden);
  await button(row, "Retry the job").click();
  await expect(alerts(row)).toHaveText([NOT_ALLOWED]);
  api.answer("post", "/jobs/{job_id}/retry", down);
  await button(row, "Retry the job").click();
  await expect(row.locator("[role=status]")).toHaveText(
    "The service is not available. Nothing was changed. Try again in a while.",
  );
  await expect(alerts(row)).toHaveCount(0);
  api.answer("post", "/jobs/{job_id}/retry", () => invalid(`Not a job to retry. ${MARKUP}`));
  await button(row, "Retry the job").click();
  await expect(alerts(row)).toHaveText([`Not a job to retry. ${MARKUP}`]);
  expect(retries(api)).toHaveLength(3);
  await expect(row).toContainText("draft failed");
});

// Linking and unlinking a report.

test("'Link a report' lists the reports the campaign does not have; Search and Enter find by title or publisher", async ({
  page,
  api,
}) => {
  await open(page, api);
  await linkButton(page).click();
  const box = dialog(page, "Link a report");
  await expect(box.locator("h2 + p")).toHaveText(
    "Linking a report does not link its behaviors. You choose those next, from the report's card.",
  );
  const search = box.locator("input[type=search]");
  await expect(search).toHaveAttribute("aria-label", "Search reports");
  await expect(search).toHaveAttribute("placeholder", "Search reports by title or publisher");
  await expect(search).toBeFocused();
  await expect(box.locator("form + div")).toHaveText("Not yet linked, newest first");
  await expect(box.locator("[role=group]")).toHaveAccessibleName("Reports");
  await expect(picks(box)).toHaveText([
    `${DEVICE}Sample Publisher Three · published 2026-11-04ready`,
    `${DELEGATION}Sample Publisher One · published 2026-10-12ready`,
    `${TOKEN}Sample Publisher Four · published 2026-11-10enrichingno behaviors yet`,
  ]);
  const go = box.locator("> div:last-child button").last();
  await expect(go).toHaveText("Select a report");
  await expect(go).toHaveAttribute("aria-disabled", "true");
  expect(reportSearches(api).map((call) => call.query)).toEqual([{ limit: ["50"] }]);

  // "Search" sends the text; the list is what the service found, without the linked ones.
  await search.fill("  publisher one ");
  await button(box, "Search").click();
  await expect(box.locator("form + div")).toHaveText('Reports matching "publisher one"');
  await expect(picks(box)).toHaveText([/^Mailbox delegation abuse/]);
  expect(reportSearches(api).at(-1)!.query).toEqual({ q: ["publisher one"], limit: ["50"] });
  // Enter in the field searches too.
  await search.fill("no such report");
  await search.press("Enter");
  await expect(picks(box)).toHaveCount(0);
  await expect(box.locator("[role=group] > p")).toHaveText("No unlinked report matches that search.");
  expect(reportSearches(api).at(-1)!.query).toEqual({ q: ["no such report"], limit: ["50"] });
  // A report that is linked already is not offered, though the service finds it.
  await search.fill("oauth");
  await search.press("Enter");
  await expect(box.locator("[role=group] > p")).toHaveText("No unlinked report matches that search.");
  // Emptied, the newest are listed again.
  await search.fill("");
  await search.press("Enter");
  await expect(picks(box)).toHaveCount(3);
  expect(reportSearches(api).at(-1)!.query).toEqual({ limit: ["50"] });
  expect(writes(api)).toEqual([]);
});

test("'Link 2 reports' sends one request for each, in the order chosen: the cards are there, with no behaviors yet", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const gate = held<void>();
  api.answer("put", "/campaigns/{campaign_id}/reports/{report_id}", async (call) => {
    await gate.promise;
    const reportId = Number(call.params["report_id"]);
    service.linkReport(reportId, true);
    return { campaign_id: ID, report_id: reportId, linked: true };
  });
  await linkButton(page).click();
  const box = dialog(page, "Link a report");
  const go = box.locator("> div:last-child button").last();
  // Chosen by mouse and by keyboard; a choice is taken back by a second press.
  await picks(box).nth(2).click();
  await expect(picks(box).nth(2)).toHaveAttribute("aria-pressed", "true");
  await expect(picks(box).nth(2)).toContainText("selected");
  await expect(go).toHaveText("Link 1 report");
  await picks(box).nth(1).focus();
  await page.keyboard.press("Space");
  await expect(go).toHaveText("Link 2 reports");
  await picks(box).nth(0).focus();
  await page.keyboard.press("Enter");
  await expect(go).toHaveText("Link 3 reports");
  await page.keyboard.press("Enter");
  await expect(picks(box).nth(0)).toHaveAttribute("aria-pressed", "false");
  await expect(go).toHaveText("Link 2 reports");
  // A search for another text does not take a choice away.
  await box.locator("input[type=search]").fill("device");
  await box.locator("input[type=search]").press("Enter");
  await expect(picks(box)).toHaveCount(1);
  await expect(go).toHaveText("Link 2 reports");

  await go.dblclick();
  await expectBusy(go);
  await go.click({ force: true });
  await expect.poll(() => reportLinks(api).length).toBe(1);
  gate.release();
  await expect(box).toBeHidden();
  expect(reportLinks(api).map(sent)).toEqual([
    { path: `/campaigns/${ID}/reports/${R.token}`, query: {}, body: { linked: true } },
    { path: `/campaigns/${ID}/reports/${R.delegation}`, query: {}, body: { linked: true } },
  ]);
  // Newest report first, as the service lists them.
  await expect(cards(page).locator("a")).toHaveText([DELEGATION, TOKEN, OAUTH, KIT, HELPDESK]);
  await expect(card(page, DELEGATION).locator("p")).toHaveText(
    "No behaviors linked from this report yet.",
  );
  await expect(card(page, DELEGATION).locator("a ~ div").last()).toHaveText("0 behaviors linked");
  await expect(card(page, TOKEN).locator("a ~ div").last()).toHaveText(
    "0 behaviors linked · still enriching, no behaviors yet",
  );
  await expect(button(card(page, DELEGATION), "Link behaviors")).toBeVisible();
  await expect(stats(page).nth(0)).toHaveText("Linked reports5");
  await expect(linkButton(page)).toBeFocused();
  await expect.poll(() => campaignReads(api).length).toBe(2);
  await expect(cards(page)).toHaveCount(5);
  expect(reportLinks(api)).toHaveLength(2);
});

test("when the second of two links fails, the first is on the page at once, the dialog stays with what is left, and nothing is sent again", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  api.answer("put", "/campaigns/{campaign_id}/reports/{report_id}", (call) => {
    const reportId = Number(call.params["report_id"]);
    if (reportId === R.delegation) return down();
    service.linkReport(reportId, true);
    return { campaign_id: ID, report_id: reportId, linked: true };
  });
  await linkButton(page).click();
  const box = dialog(page, "Link a report");
  await picks(box).nth(0).click();
  await picks(box).nth(1).click();
  await button(box, "Link 2 reports").click();
  await expect(noticeIn(box)).toHaveText(
    "The service is not available. Nothing was changed. Try again in a while.",
  );
  // The one that was stored is linked, on the page and in the dialog's list.
  await expect(cards(page)).toHaveCount(4);
  await expect(picks(box)).toHaveText([/^Mailbox delegation abuse/, /^Token theft/]);
  await expect(picks(box).nth(0)).toHaveAttribute("aria-pressed", "true");
  await expect(box.locator("> div:last-child button").last()).toHaveText("Link 1 report");
  await expect.poll(() => campaignReads(api).length).toBe(2);
  expect(reportLinks(api)).toHaveLength(2);
  await button(box, "Cancel").click();
  await expect(cards(page).locator("a").first()).toHaveText(DEVICE);
});

test("the list of reports: loading, a failure in its place, every report linked, and a refusal of a link in the service's words", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const gate = held<void>();
  let answer: () => unknown = down;
  api.answer("get", "/reports", async () => {
    await gate.promise;
    return answer() as never;
  });
  await linkButton(page).click();
  const box = dialog(page, "Link a report");
  await expect(box.locator("[role=group]")).toHaveText("Loading the reports…");
  gate.release();
  await expect(box.locator("[role=group] [role=status]")).toContainText(
    "The service is not available.",
  );
  answer = () => service.reports.filter((row) => service.entry(row.id) !== undefined);
  await box.getByRole("button", { name: "Try again now" }).click();
  await expect(box.locator("[role=group] > p")).toHaveText(
    "Every report is already linked to this campaign.",
  );
  answer = () => [];
  await box.locator("input[type=search]").press("Enter");
  await button(box, "Search").click();
  await expect(box.locator("[role=group] > p")).toHaveText(
    "Every report is already linked to this campaign.",
  );

  answer = () => service.reports;
  await box.locator("input[type=search]").fill("device");
  await box.locator("input[type=search]").press("Enter");
  await picks(box).first().click();
  api.answer("put", "/campaigns/{campaign_id}/reports/{report_id}", forbidden);
  await button(box, "Link 1 report").click();
  await expect(alerts(box)).toHaveText([NOT_ALLOWED]);
  await expect(box.locator("> div:last-child > [role=alert]")).toHaveCount(1);
  await expect(button(box, "Link 1 report")).toBeVisible();
  await expect(cards(page)).toHaveCount(3);
});

test("'Unlink report and its behaviors' asks first, says what goes, and on 'Unlink report' sends the request, once", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const gate = held<void>();
  api.answer("put", "/campaigns/{campaign_id}/reports/{report_id}", async (call) => {
    await gate.promise;
    service.linkReport(Number(call.params["report_id"]), false);
    return { campaign_id: ID, report_id: Number(call.params["report_id"]), linked: false };
  });
  const opener = button(card(page, OAUTH), "Unlink report and its behaviors");
  await opener.click();
  const box = dialog(page, "Unlink this report?");
  await expect(box.locator("p")).toHaveText([
    `${OAUTH} and its 4 behavior links will be removed from this campaign.`,
    "Brief versions already drafted keep their content.",
  ]);
  expect(writes(api)).toEqual([]);
  // "Cancel" and Escape keep the report; the button has the focus again.
  await button(box, "Cancel").click();
  await expect(box).toBeHidden();
  await expect(opener).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  await expect(opener).toBeFocused();
  expect(writes(api)).toEqual([]);

  await page.keyboard.press("Space");
  const go = button(box, "Unlink report");
  await go.dblclick();
  await expectBusy(go);
  await go.click({ force: true });
  expect(reportLinks(api).map(sent)).toEqual([
    { path: `/campaigns/${ID}/reports/${R.oauth}`, query: {}, body: { linked: false } },
  ]);
  gate.release();
  await expect(box).toBeHidden();
  await expect(cards(page).locator("a")).toHaveText([KIT, HELPDESK]);
  await expect(stats(page)).toHaveText([
    "Linked reports2",
    "Linked behaviors5",
    "Superseded links0",
    "Brief versions3",
  ]);
  await expect(supersededNotice(page)).toHaveCount(0);
  // The card is gone, and its button with it: the focus is on "Link a report".
  await expect(linkButton(page)).toBeFocused();
  await expect.poll(() => campaignReads(api).length).toBe(2);
  expect(reportLinks(api)).toHaveLength(1);
});

test("a report with no behavior links says so before it is unlinked; a refusal is said in the dialog", async ({
  page,
  api,
}) => {
  const linked = links();
  linked[2]!.behaviors = [];
  linked[1]!.behaviors = [linked[1]!.behaviors[0]!];
  await open(page, api, { service: new Service({ campaign: detail({ linked }) }) });
  await button(card(page, HELPDESK), "Unlink report and its behaviors").click();
  const box = dialog(page, "Unlink this report?");
  await expect(box.locator("p").first()).toHaveText(
    `${HELPDESK} will be removed from this campaign. It has no behavior links.`,
  );
  await button(box, "Cancel").click();
  await button(card(page, KIT), "Unlink report and its behaviors").click();
  await expect(box.locator("p").first()).toHaveText(
    `${KIT} and its 1 behavior link will be removed from this campaign.`,
  );
  api.answer("put", "/campaigns/{campaign_id}/reports/{report_id}", down);
  await button(box, "Unlink report").click();
  await expect(noticeIn(box)).toHaveText(
    "The service is not available. Nothing was changed. Try again in a while.",
  );
  api.answer("put", "/campaigns/{campaign_id}/reports/{report_id}", forbidden);
  await button(box, "Unlink report").click();
  await expect(alerts(box)).toHaveText([NOT_ALLOWED]);
  await expect(cards(page)).toHaveCount(3);
});

// Linking and unlinking behaviors.

test("'Link more behaviors' lists the published behaviors that are not linked, in report order; 'Link 2 behaviors' sends one request for each", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const opener = button(card(page, OAUTH), "Link more behaviors");
  await opener.click();
  const box = dialog(page, "Link behaviors");
  await expect(box.locator("h2 + p")).toHaveText(
    `From the current extraction of ${OAUTH}, in report order. Behaviors already linked to this campaign are not listed.`,
  );
  await expect(box.locator("[role=group]")).toHaveAccessibleName("Behaviors");
  await expect(picks(box)).toHaveText([
    "Enumerates directory roles and group membership with the granted token.T1087.004 · Cloud Accountlines 60–68",
    "Reads mailboxes through the mail API with the application token, searching for invoice and payment keywords.T1114.002 · Remote Email Collectionlines 98–111",
    "Creates an inbox rule that moves replies from the finance team to the RSS Subscriptions folder.T1564.008 · Email Hiding Ruleslines 115–121",
    "Sends internal phishing mail from the compromised mailbox to finance contacts.T1534 · Internal Spearphishinglines 126–134",
  ]);
  expect(evidenceReads(api).map(sent)).toEqual([
    { path: `/reports/${R.oauth}/evidence`, query: {}, body: null },
  ]);
  const go = box.locator("> div:last-child button").last();
  await expect(go).toHaveText("Select a behavior");
  await expect(go).toHaveAttribute("aria-disabled", "true");
  await go.click({ force: true });

  // Chosen out of order, by mouse and keyboard: sent in report order.
  await picks(box).nth(3).click();
  await expect(picks(box).nth(3)).toContainText("selected");
  await expect(go).toHaveText("Link 1 behavior");
  await picks(box).nth(0).focus();
  await page.keyboard.press("Space");
  await expect(go).toHaveText("Link 2 behaviors");
  await picks(box).nth(1).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(go).toHaveText("Link 2 behaviors");

  const gate = held<void>();
  api.answer("put", "/campaigns/{campaign_id}/behaviors/{behavior_id}", async (call) => {
    await gate.promise;
    const behaviorId = Number(call.params["behavior_id"]);
    service.linkBehavior(behaviorId, true);
    return { campaign_id: ID, report_id: R.oauth, behavior_id: behaviorId, linked: true };
  });
  await go.dblclick();
  await expectBusy(go);
  await go.click({ force: true });
  // A choice made meanwhile would not be what was sent.
  await picks(box).nth(2).click({ force: true });
  await expect(picks(box).nth(2)).toHaveAttribute("aria-pressed", "false");
  gate.release();
  await expect(box).toBeHidden();
  expect(behaviorLinks(api).map(sent)).toEqual([
    { path: `/campaigns/${ID}/behaviors/${B.n3}`, query: {}, body: { linked: true } },
    { path: `/campaigns/${ID}/behaviors/${B.n4}`, query: {}, body: { linked: true } },
  ]);
  // Current ones first, in report order; the superseded ones after them.
  await expect(behaviors(card(page, OAUTH))).toHaveText([
    /^Registers a multi-tenant OAuth application/,
    /^Enumerates directory roles/,
    /^Adds a credential to an existing service principal/,
    /^Sends internal phishing mail/,
    /^Reads mailboxes through the mail API with the granted/,
    /^Creates an inbox rule that moves replies from the finance team to a rarely viewed folder/,
  ]);
  await expect(card(page, OAUTH).locator("a ~ div").last()).toHaveText("6 behaviors linked");
  await expect(stats(page).nth(1)).toHaveText("Linked behaviors11");
  await expect(opener).toBeFocused();
  await expect.poll(() => campaignReads(api).length).toBe(2);
  await expect(behaviors(card(page, OAUTH))).toHaveCount(6);

  // Opened again, the two are no longer offered; the evidence is read anew.
  await opener.click();
  await expect(picks(box)).toHaveText([/^Reads mailboxes through the mail API with the application token/, /^Creates an inbox rule/]);
  expect(evidenceReads(api)).toHaveLength(2);
});

test("a report with every behavior linked, a report that is not ready, and evidence that cannot be read", async ({
  page,
  api,
}) => {
  const linked = links();
  linked[2]!.behaviors = CURRENT[R.helpdesk]!.map((one) => ({
    ...one,
    superseded: false,
    linked_at: "2026-11-03T09:00:00Z",
  }));
  linked.unshift({ report: REPORTS.token, linked_at: "2026-11-12T09:00:00Z", behaviors: [] });
  await open(page, api, { service: new Service({ campaign: detail({ linked }) }) });
  const box = dialog(page, "Link behaviors");

  await button(card(page, HELPDESK), "Link more behaviors").click();
  await expect(box.locator("[role=group] > p")).toHaveText(
    "Every behavior in the current extraction is already linked.",
  );
  await expect(picks(box)).toHaveCount(0);
  await expect(box.locator("> div:last-child button").last()).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");

  // A report that is not ready has no published evidence: it is not asked for.
  const before = evidenceReads(api).length;
  await button(card(page, TOKEN), "Link behaviors").click();
  await expect(box.locator("h2 + p")).toContainText(`From the current extraction of ${TOKEN}`);
  await expect(box.locator("[role=group] > p")).toHaveText(
    "This report is still enriching. Its behaviors can be linked once extraction finishes.",
  );
  expect(evidenceReads(api)).toHaveLength(before);
  await page.keyboard.press("Escape");

  api.answer("get", "/reports/{report_id}/evidence", () =>
    conflict(`The report has no published evidence. ${MARKUP}`),
  );
  await button(card(page, KIT), "Link more behaviors").click();
  await expect(box.locator("[role=group] [role=alert]")).toHaveText(
    `The report has no published evidence. ${MARKUP}`,
  );
  await page.keyboard.press("Escape");
  api.answer("get", "/reports/{report_id}/evidence", down);
  await button(card(page, KIT), "Link more behaviors").click();
  await expect(box.locator("[role=group] [role=status]")).toContainText("The service is not available.");
  await expect(box.getByRole("button", { name: "Try again now" })).toBeVisible();
  expect(writes(api)).toEqual([]);
});

test("'Unlink' on a behavior sends its request at once, once: the row goes, and the focus goes to the card's 'Link more behaviors'", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const gate = held<void>();
  api.answer("put", "/campaigns/{campaign_id}/behaviors/{behavior_id}", async (call) => {
    await gate.promise;
    service.linkBehavior(Number(call.params["behavior_id"]), false);
    return {
      campaign_id: ID,
      report_id: R.kit,
      behavior_id: Number(call.params["behavior_id"]),
      linked: false,
    };
  });
  const row = behavior(page, "Replays the captured session cookie");
  const unlink = button(row, "Unlink");
  await unlink.dblclick();
  await expectBusy(unlink);
  await unlink.click({ force: true });
  await unlink.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  expect(behaviorLinks(api).map(sent)).toEqual([
    { path: `/campaigns/${ID}/behaviors/${B.b6}`, query: {}, body: { linked: false } },
  ]);
  // Another row can be unlinked meanwhile: each row has its own request.
  await expectBusy(button(behavior(page, "Registers a new authenticator device"), "Unlink"), false);
  gate.release();
  await expect(row).toHaveCount(0);
  await expect(behaviors(card(page, KIT))).toHaveCount(2);
  await expect(card(page, KIT).locator("a ~ div").last()).toHaveText("2 behaviors linked");
  await expect(stats(page).nth(1)).toHaveText("Linked behaviors8");
  await expect(button(card(page, KIT), "Link more behaviors")).toBeFocused();
  await expect.poll(() => campaignReads(api).length).toBe(2);
  await expect(behaviors(card(page, KIT))).toHaveCount(2);
  expect(behaviorLinks(api)).toHaveLength(1);
});

test("an unlink the service refuses is said under its row's buttons, and the other rows stay as they were", async ({
  page,
  api,
}) => {
  await open(page, api);
  const row = behavior(page, "Replays the captured session cookie");
  api.answer("put", "/campaigns/{campaign_id}/behaviors/{behavior_id}", forbidden);
  await button(row, "Unlink").click();
  await expect(alerts(row)).toHaveText([NOT_ALLOWED]);
  await expect(main(page).locator("[role=alert]")).toHaveCount(1);
  api.answer("put", "/campaigns/{campaign_id}/behaviors/{behavior_id}", down);
  await button(row, "Unlink").click();
  await expect(row.locator("[role=status]")).toHaveText(
    "The service is not available. Nothing was changed. Try again in a while.",
  );
  await expect(alerts(row)).toHaveCount(0);
  await expect(behaviors(card(page, KIT))).toHaveCount(3);
  await expect(stats(page).nth(1)).toHaveText("Linked behaviors9");
  expect(behaviorLinks(api)).toHaveLength(2);
});

test("'Choose replacement' shows the superseded link and the current behaviors, one to choose; 'Replace link' links the new one, then unlinks the old", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const opener = button(behavior(page, OLD_MAIL), "Choose replacement");
  await opener.click();
  const box = dialog(page, "Choose a replacement");
  await expect(box.locator("> div").nth(1)).toHaveText(
    "Superseded link, from the earlier extractionReads mailboxes through the mail API with the granted application token, filtering on finance keywords.T1114.002 · Remote Email Collection · lines 96–108",
  );
  await expect(box.locator("> p")).toHaveText([
    `Pick the behavior from the current extraction of ${OAUTH} that takes its place. They are listed in report order.`,
    "The superseded link is removed from the campaign. Brief versions already drafted keep it; draft a new version to use the replacement.",
  ]);
  await expect(box.locator("[role=group]")).toHaveAccessibleName("Current behaviors");
  await expect(picks(box)).toHaveCount(4);
  const go = box.locator("> div:last-child button").last();
  await expect(go).toHaveText("Select a behavior");
  await expect(go).toHaveAttribute("aria-disabled", "true");

  // One at a time: a second choice takes the first one's place.
  await picks(box).nth(0).click();
  await expect(go).toHaveText("Replace link");
  await picks(box).nth(1).focus();
  await page.keyboard.press("Enter");
  await expect(picks(box).nth(0)).toHaveAttribute("aria-pressed", "false");
  await expect(picks(box).nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(picks(box).nth(1)).toContainText("selected");
  await expect(go).toHaveText("Replace link");

  const gate = held<void>();
  api.answer("put", "/campaigns/{campaign_id}/behaviors/{behavior_id}", async (call) => {
    await gate.promise;
    const behaviorId = Number(call.params["behavior_id"]);
    const on = (call.body as { linked: boolean }).linked;
    service.linkBehavior(behaviorId, on);
    return { campaign_id: ID, report_id: R.oauth, behavior_id: behaviorId, linked: on };
  });
  await go.dblclick();
  await expectBusy(go);
  await go.click({ force: true });
  await expect.poll(() => behaviorLinks(api).length).toBe(1);
  gate.release();
  await expect(box).toBeHidden();
  expect(behaviorLinks(api).map(sent)).toEqual([
    { path: `/campaigns/${ID}/behaviors/${B.n1}`, query: {}, body: { linked: true } },
    { path: `/campaigns/${ID}/behaviors/${B.b3}`, query: {}, body: { linked: false } },
  ]);
  await expect(behaviors(card(page, OAUTH))).toHaveText([
    /^Registers a multi-tenant OAuth application/,
    /^Adds a credential to an existing service principal/,
    /^Reads mailboxes through the mail API with the application token, searching for invoice/,
    /^Creates an inbox rule that moves replies from the finance team to a rarely viewed folder.*superseded/,
  ]);
  await expect(stats(page)).toHaveText([
    "Linked reports3",
    "Linked behaviors9",
    "Superseded links1",
    "Brief versions3",
  ]);
  await expect(supersededNotice(page)).toContainText("1 linked behavior is superseded.");
  // The superseded row is gone, and its button with it.
  await expect(button(card(page, OAUTH), "Link more behaviors")).toBeFocused();
  await expect.poll(() => campaignReads(api).length).toBe(2);
  expect(behaviorLinks(api)).toHaveLength(2);
});

test("when the old link cannot be removed after the new one was made, the campaign has both and the dialog says what the service said", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  api.answer("put", "/campaigns/{campaign_id}/behaviors/{behavior_id}", (call) => {
    const behaviorId = Number(call.params["behavior_id"]);
    const on = (call.body as { linked: boolean }).linked;
    if (!on) return down();
    service.linkBehavior(behaviorId, true);
    return { campaign_id: ID, report_id: R.oauth, behavior_id: behaviorId, linked: true };
  });
  await button(behavior(page, OLD_MAIL), "Choose replacement").click();
  const box = dialog(page, "Choose a replacement");
  await picks(box).nth(1).click();
  await button(box, "Replace link").click();
  await expect(noticeIn(box)).toHaveText(
    "The service is not available. Nothing was changed. Try again in a while.",
  );
  // The new link is on the page, and no longer offered; the old one is still there.
  await expect(behaviors(card(page, OAUTH))).toHaveCount(5);
  await expect(picks(box)).toHaveCount(3);
  await expect(box.locator("> div:last-child button").last()).toHaveText("Select a behavior");
  await expect(stats(page).nth(2)).toHaveText("Superseded links2");
  expect(behaviorLinks(api)).toHaveLength(2);
  await button(box, "Cancel").click();
  await expect(button(behavior(page, OLD_MAIL), "Choose replacement")).toBeFocused();
});

test("a replacement when every current behavior is linked says to unlink the superseded one; a link the service refuses is said beside the button", async ({
  page,
  api,
}) => {
  const linked = links();
  linked[0]!.behaviors = [
    ...CURRENT[R.oauth]!.map((one) => ({ ...one, superseded: false, linked_at: "2026-11-03T09:00:00Z" })),
    ...linked[0]!.behaviors.filter((one) => one.superseded),
  ];
  await open(page, api, { service: new Service({ campaign: detail({ linked }) }) });
  await button(behavior(page, OLD_MAIL), "Choose replacement").click();
  const box = dialog(page, "Choose a replacement");
  await expect(box.locator("[role=group] > p")).toHaveText(
    "Every behavior in the current extraction is already linked. Unlink the superseded one instead.",
  );
  await expect(box.locator("> div:last-child button").last()).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  await expect(button(behavior(page, OLD_MAIL), "Choose replacement")).toBeFocused();
  expect(writes(api)).toEqual([]);
});

for (const [name, opens, heading] of [
  ["Link a report", (page: Page) => linkButton(page), "Link a report"],
  ["Link more behaviors", (page: Page) => button(card(page, KIT), "Link more behaviors"), "Link behaviors"],
  [
    "Choose replacement",
    (page: Page) => button(behavior(page, OLD_MAIL), "Choose replacement"),
    "Choose a replacement",
  ],
] as const) {
  test(`'${name}': 'Cancel', Escape and a press beside the dialog close it, drop what was chosen, and its button has the focus again`, async ({
    page,
    api,
  }) => {
    await open(page, api);
    const opener = opens(page);
    await opener.click();
    const box = dialog(page, heading);
    await picks(box).first().click();
    await expect(picks(box).first()).toHaveAttribute("aria-pressed", "true");
    await button(box, "Cancel").click();
    await expect(box).toBeHidden();
    await expect(opener).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(picks(box).first()).toHaveAttribute("aria-pressed", "false");
    await picks(box).first().click();
    await page.keyboard.press("Escape");
    await expect(box).toBeHidden();
    await expect(opener).toBeFocused();
    await page.keyboard.press("Space");
    await expect(box).toBeVisible();
    await page.mouse.click(20, 400);
    await expect(box).toBeHidden();
    await expect(opener).toBeFocused();
    expect(writes(api)).toEqual([]);
  });
}
