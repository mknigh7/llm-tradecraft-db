// What must not happen on a campaign's page: a write or a read of one
// campaign shown under another; a stored write taken away by an older
// answer; a wait the service asked for cut short; a request sent twice;
// something sent after the service said the page is out of date; typed text
// lost with the key.
import type { Page } from "@playwright/test";
import {
  answerCampaign,
  answerCampaigns,
  B,
  BRIEFS,
  CAMPAIGNS,
  CURRENT,
  detail,
  draftJob,
  ID,
  links,
  NOVEMBER,
  QUEUED_JOB,
  R,
  Service,
  type CampaignDetail,
} from "./data/campaigns";
import { OPERATOR, READER } from "./data/keys";
import { expect, held, keyDialog, reply, setVisible, signIn, storedKey, test } from "./fixtures";
import type { Api } from "./support/api";
import {
  address,
  behavior,
  behaviors,
  briefReads,
  briefsSection,
  button,
  campaignReads,
  card,
  cards,
  conflict,
  dialog,
  expectBusy,
  field,
  head,
  keyShown,
  limited,
  linkedSection,
  main,
  names,
  notFound,
  notices,
  open,
  picks,
  said,
  stats,
  title,
  unauthenticated,
  under,
  until,
  versions,
  writes,
} from "./support/campaignPage";

const OAUTH = "OAuth application abuse in mail tenants";
const KIT = "Phishing kit targets identity provider sign-in pages";
const DECEMBER = "December 2026 · Remote management tool abuse";
const OLD_MAIL = "Reads mailboxes through the mail API with the granted application token";
const COOKIE = "Replays the captured session cookie";

const patches = (api: Api) => api.calls("patch", "/campaigns/{campaign_id}");
const behaviorLinks = (api: Api) =>
  api.calls("put", "/campaigns/{campaign_id}/behaviors/{behavior_id}");
const drafts = (api: Api) => api.calls("post", "/campaigns/{campaign_id}/briefs");
const evidenceReads = (api: Api) => api.calls("get", "/reports/{report_id}/evidence");
const draftButton = (page: Page) => button(briefsSection(page), "Draft a brief");

/** The December campaign, with one of the November campaign's reports
    and the same behaviors linked. */
function december(): Service {
  const row = CAMPAIGNS.find((one) => one.name === DECEMBER)!;
  return new Service({
    campaign: { ...detail({ linked: [links()[1]!] }), ...row } as CampaignDetail,
    briefs: [],
  });
}

/** Answers the reads of two campaigns, each from its own service. */
function two(api: Api, first: Service, second: Service): void {
  const of = (id: string | undefined) =>
    Number(id) === first.campaign.id ? first : Number(id) === second.campaign.id ? second : null;
  api.answer("get", "/campaigns/{campaign_id}", (call) => of(call.params["campaign_id"])?.detail() ?? notFound());
  api.answer("get", "/campaigns/{campaign_id}/briefs", (call) => of(call.params["campaign_id"])?.briefs ?? notFound());
}

/** From the first campaign to the list to the second, so that the
    history holds all three and a move of two goes from one campaign
    straight to the other. */
async function throughBoth(page: Page, api: Api): Promise<{ first: Service; second: Service }> {
  await signIn(page, api);
  const first = answerCampaign(api);
  const second = december();
  two(api, first, second);
  answerCampaigns(api);
  await page.goto(address(ID));
  await expect(title(page)).toHaveText(NOVEMBER);
  await page.locator("main > a").click();
  await names(page).filter({ hasText: DECEMBER }).click();
  await expect(title(page)).toHaveText(DECEMBER);
  return { first, second };
}

const move = (page: Page, by: number) => page.evaluate((steps) => window.history.go(steps), by);

test("from one campaign straight to another: the first one's dialog is gone, and its write, answered afterwards, shows nothing on the second and is not sent to it", async ({
  page,
  api,
}) => {
  const { first } = await throughBoth(page, api);
  await move(page, -2);
  await expect(title(page)).toHaveText(NOVEMBER);
  await expect(cards(page)).toHaveCount(3);

  // An unlink of the first campaign is under way, and a dialog of it is open.
  const gate = held<void>();
  api.answer("put", "/campaigns/{campaign_id}/behaviors/{behavior_id}", async (call) => {
    await gate.promise;
    first.linkBehavior(Number(call.params["behavior_id"]), false);
    return {
      campaign_id: Number(call.params["campaign_id"]),
      report_id: R.kit,
      behavior_id: Number(call.params["behavior_id"]),
      linked: false,
    };
  });
  await button(behavior(page, COOKIE), "Unlink").click();
  await expect.poll(() => behaviorLinks(api).length).toBe(1);
  await button(card(page, KIT), "Link more behaviors").click();
  await expect(dialog(page, "Link behaviors")).toBeVisible();
  await picks(dialog(page, "Link behaviors")).first().click();

  await move(page, 2);
  await expect(title(page)).toHaveText(DECEMBER);
  await expect(page.locator("[role=dialog]")).toHaveCount(0);
  // The second campaign links the same behavior; its row stays.
  await expect(behaviors(card(page, KIT))).toHaveCount(3);
  const asked = campaignReads(api).length;
  gate.release();
  await page.waitForTimeout(300);
  await expect(behaviors(card(page, KIT))).toHaveCount(3);
  await expect(behavior(page, COOKIE)).toHaveCount(1);
  await expect(stats(page).nth(1)).toHaveText("Linked behaviors3");
  await expect(main(page).locator("[role=alert]")).toHaveCount(0);
  // Nothing was written to the second campaign, and it was not read again for the first one's write.
  expect(behaviorLinks(api).map((call) => call.path)).toEqual([
    `/campaigns/${ID}/behaviors/${B.b6}`,
  ]);
  expect(campaignReads(api)).toHaveLength(asked);

  // Back on the first, it is read anew: the service's word, with no dialog.
  await move(page, -2);
  await expect(title(page)).toHaveText(NOVEMBER);
  await expect(behaviors(card(page, KIT))).toHaveCount(2);
  await expect(page.locator("[role=dialog]")).toHaveCount(0);
});

test("a campaign's answer that arrives after the page moved on to another shows nothing there, and its request was given up", async ({
  page,
  api,
}) => {
  const { first, second } = await throughBoth(page, api);
  const gate = held<void>();
  api.answer("get", "/campaigns/{campaign_id}", async (call) => {
    if (Number(call.params["campaign_id"]) === second.campaign.id) return second.detail();
    await gate.promise;
    return first.detail();
  });
  await move(page, -2);
  await expect(page.locator("main [role=status]")).toHaveText("Loading…");
  // The request is on its way a moment after the page says it is loading.
  await expect.poll(() => campaignReads(api).at(-1)!.path).toBe(`/campaigns/${ID}`);
  const slow = campaignReads(api).at(-1)!;
  await move(page, 2);
  await expect(title(page)).toHaveText(DECEMBER);
  await expect.poll(() => slow.aborted).toBe(true);
  gate.release();
  await page.waitForTimeout(300);
  await expect(title(page)).toHaveText(DECEMBER);
  await expect(cards(page)).toHaveCount(1);
  await expect(versions(page)).toHaveCount(0);
});

test("a stored unlink shows at once and is not taken away by an answer that was asked for before it", async ({
  page,
  api,
}) => {
  const service = await open(page, api, {
    timed: true,
    service: new Service({ campaign: detail({ latest_draft_job: draftJob("queued") }) }),
  });
  // The next poll is held, with the campaign as it is before the write.
  const gate = held<void>();
  let holding = true;
  api.answer("get", "/campaigns/{campaign_id}", async () => {
    if (!holding) return service.detail();
    holding = false;
    const before = service.detail();
    await gate.promise;
    return before;
  });
  await until(page, () => expect(campaignReads(api)).toHaveLength(2));
  const old = campaignReads(api)[1]!;

  await button(behavior(page, COOKIE), "Unlink").click();
  await expect(behavior(page, COOKIE)).toHaveCount(0);
  await expect(stats(page).nth(1)).toHaveText("Linked behaviors8");
  // The page asked again after the write; the older request was given up.
  await expect.poll(() => campaignReads(api).length).toBe(3);
  await expect.poll(() => old.aborted).toBe(true);
  gate.release();
  await page.clock.runFor(1000);
  await expect(behavior(page, COOKIE)).toHaveCount(0);
  await expect(behaviors(card(page, KIT))).toHaveCount(2);
  await expect(stats(page).nth(1)).toHaveText("Linked behaviors8");
});

test("a re-read never cuts short a wait the service asked for: not after a write, and the write's answer stays on the page meanwhile", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true });
  api.answer("get", "/campaigns/{campaign_id}", () => limited(120));
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notices(page)).toHaveText([/^Too many requests\./]);
  const asked = campaignReads(api).length;

  await button(behavior(page, COOKIE), "Unlink").click();
  await expect(behavior(page, COOKIE)).toHaveCount(0);
  await expect(stats(page).nth(1)).toHaveText("Linked behaviors8");
  await page.clock.runFor(60_000);
  expect(campaignReads(api)).toHaveLength(asked);
  // The answer the write put on the page is still there.
  await expect(behavior(page, COOKIE)).toHaveCount(0);
  await expect(notices(page)).toHaveText([/^Too many requests\./]);

  // A refusal that says the page is out of date does not cut it short either.
  api.answer("put", "/campaigns/{campaign_id}/behaviors/{behavior_id}", () =>
    notFound("Behavior"),
  );
  await button(behavior(page, "Registers a new authenticator device"), "Unlink").click();
  await expect(behavior(page, "Registers a new authenticator device").locator("[role=alert]")).toHaveText(
    "Behavior not found.",
  );
  await page.clock.runFor(30_000);
  expect(campaignReads(api)).toHaveLength(asked);
  // The page is out of date and has not been read since: no row sends anything more.
  const third = button(behavior(page, "Sends a link to a reverse-proxy sign-in page"), "Unlink");
  await expectBusy(third);
  await third.click({ force: true });
  await button(behavior(page, "Registers a new authenticator device"), "Unlink").click({ force: true });
  expect(behaviorLinks(api)).toHaveLength(2);

  // When the wait is over the campaign is asked for, and is the service's word.
  api.answer("get", "/campaigns/{campaign_id}", () => service.detail());
  await until(page, () => expect(campaignReads(api)).toHaveLength(asked + 1));
  await expect(notices(page)).toHaveCount(0);
  await expect(behaviors(card(page, KIT))).toHaveCount(2);
  // Read again, the rows can send.
  await expectBusy(third, false);
});

test("the followed job's end does not cut short a wait the versions' read is in", async ({
  page,
  api,
}) => {
  const service = await open(page, api, {
    timed: true,
    service: new Service({ campaign: detail({ latest_draft_job: draftJob("running") }) }),
  });
  api.answer("get", "/campaigns/{campaign_id}/briefs", () => limited(120));
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notices(page)).toHaveText([/^Too many requests\./]);
  const asked = briefReads(api).length;

  service.job("succeeded");
  await until(page, () =>
    expect(stats(page).nth(3)).toHaveText("Brief versions3", { timeout: 250 }),
  );
  await page.clock.runFor(60_000);
  expect(briefReads(api)).toHaveLength(asked);
  await expect(versions(page)).toHaveCount(3);

  // The wait's own next try reads what the job made.
  api.answer("get", "/campaigns/{campaign_id}/briefs", () => service.briefs);
  await until(page, () => expect(briefReads(api)).toHaveLength(asked + 1));
  await expect(versions(page)).toHaveCount(4);
  await expect(versions(page).nth(0)).toContainText("Version 4latest");
});

test("a draft the service says is already under way: the button is withdrawn at once, with the service's words; the campaign read again shows the job", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const gate = held<void>();
  let holding = false;
  api.answer("get", "/campaigns/{campaign_id}", async () => {
    if (holding) await gate.promise;
    return service.detail();
  });
  api.answer("post", "/campaigns/{campaign_id}/briefs", () => {
    // Started in another tab a moment ago.
    service.campaign.latest_draft_job = draftJob("queued", { id: 441 });
    holding = true;
    return conflict("A brief is already being drafted for the campaign.");
  });
  await draftButton(page).click();
  const box = dialog(page, "Draft brief version 4");
  await button(box, "Draft from 3 reports").click();
  await expect(box.locator("[role=alert]")).toHaveText(
    "A brief is already being drafted for the campaign.",
  );
  // Recorded at once, before the campaign has answered: nothing can be sent again.
  await expect(box.locator("> div:last-child button")).toHaveText(["Cancel"]);
  await expect.poll(() => campaignReads(api).length).toBe(2);
  await expect(versions(page)).toHaveCount(3);
  gate.release();
  // The campaign says why: the dialog and the page behind it show the job.
  await expect(box.locator("> p[role=status]")).toHaveText(
    "A draft is queued or running for this campaign. Another can be started when it has ended.",
  );
  await expect(box.locator("> div:last-child button")).toHaveText(["Cancel"]);
  await expect(versions(page).nth(0)).toContainText("job #441 queued");
  await button(box, "Cancel").click();
  await expect(draftButton(page)).toHaveAttribute("aria-disabled", "true");
  expect(drafts(api)).toHaveLength(1);
});

test("a draft refused for want of a current behavior: withdrawn until the campaign is read again, then what the campaign allows", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const gate = held<void>();
  let holding = false;
  api.answer("get", "/campaigns/{campaign_id}", async () => {
    if (holding) await gate.promise;
    return service.detail();
  });
  api.answer("post", "/campaigns/{campaign_id}/briefs", () => {
    // Unlinked elsewhere: two reports are left, one with superseded links alone.
    service.linkReport(R.kit, false);
    service.linkReport(R.helpdesk, false);
    service.linkBehavior(B.b1, false);
    service.linkBehavior(B.b2, false);
    holding = true;
    return conflict("No behavior of published evidence is linked to the campaign in these reports.");
  });
  await draftButton(page).click();
  const box = dialog(page, "Draft brief version 4");
  await button(box, "Draft from 3 reports").click();
  await expect(box.locator("[role=alert]")).toHaveText(
    "No behavior of published evidence is linked to the campaign in these reports.",
  );
  await expect(box.locator("> div:last-child button")).toHaveText(["Cancel"]);
  gate.release();
  // Read again, the dialog shows the campaign as it is, and its button says why it cannot draft.
  await expect(picks(box)).toHaveText([`${OAUTH}0 linked behaviors · 2 superseded, left outincluded`]);
  const go = box.locator("> div:last-child button").last();
  await expect(go).toHaveText("No current linked behavior in these reports");
  await expect(go).toHaveAttribute("aria-disabled", "true");
  await go.click({ force: true });
  expect(drafts(api)).toHaveLength(1);
});

test("a behavior the service no longer publishes: the picker is withdrawn at once, the evidence and the campaign are read again, and what is there now is offered", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  await button(card(page, KIT), "Link more behaviors").click();
  const box = dialog(page, "Link behaviors");
  await picks(box).nth(0).click();
  const gate = held<void>();
  let holding = false;
  api.answer("get", "/campaigns/{campaign_id}", async () => {
    if (holding) await gate.promise;
    return service.detail();
  });
  api.answer("put", "/campaigns/{campaign_id}/behaviors/{behavior_id}", () => {
    // The report was extracted again: its behaviors are new rows.
    service.current[R.kit] = CURRENT[R.kit]!.map((one) => ({ ...one, id: one.id + 1000 }));
    for (const entry of service.campaign.linked) {
      if (entry.report.id === R.kit) {
        entry.behaviors = entry.behaviors.map((one) => ({ ...one, superseded: true }));
      }
    }
    holding = true;
    return conflict("The behavior belongs to evidence that is not published.");
  });
  await button(box, "Link 1 behavior").click();
  await expect(box.locator("[role=alert]")).toHaveText(
    "The behavior belongs to evidence that is not published.",
  );
  await expect(box.locator("> div:last-child button")).toHaveText(["Cancel"]);
  await expect.poll(() => evidenceReads(api).length).toBe(2);
  await expect.poll(() => campaignReads(api).length).toBe(2);
  gate.release();
  // All five behaviors of the new evidence are offered, none chosen; the page shows three superseded links.
  await expect(picks(box)).toHaveCount(5);
  await expect(box.locator("[aria-pressed=true]")).toHaveCount(0);
  await expect(box.locator("> div:last-child button").last()).toHaveText("Select a behavior");
  await expect(stats(page).nth(2)).toHaveText("Superseded links5");
  // The new rows can be linked.
  api.answer("put", "/campaigns/{campaign_id}/behaviors/{behavior_id}", (call) => {
    service.linkBehavior(Number(call.params["behavior_id"]), true);
    return {
      campaign_id: ID,
      report_id: R.kit,
      behavior_id: Number(call.params["behavior_id"]),
      linked: true,
    };
  });
  await picks(box).nth(0).click();
  await button(box, "Link 1 behavior").click();
  await expect(box).toBeHidden();
  expect(behaviorLinks(api).at(-1)!.path).toBe(`/campaigns/${ID}/behaviors/${B.n5 + 1000}`);
  await expect(behaviors(card(page, KIT))).toHaveCount(4);
});

test("a campaign that is gone: a save says so in the form and sends nothing more; the page then says the campaign was not found", async ({
  page,
  api,
}) => {
  await open(page, api);
  const gate = held<void>();
  api.answer("get", "/campaigns/{campaign_id}", async () => {
    await gate.promise;
    return notFound();
  });
  api.answer("patch", "/campaigns/{campaign_id}", () => notFound());
  await button(head(page), "Edit campaign").click();
  const form = dialog(page, "Edit campaign");
  await field(form, "Name").fill("A name for a campaign that is gone");
  await button(form, "Save campaign").click();
  await expect(form.locator("[role=alert]")).toHaveText("Campaign not found.");
  // Recorded at once: the form stays with its text, and cannot send again.
  await expect(form.locator("form > div:last-child button")).toHaveText(["Discard changes"]);
  await expect(field(form, "Name")).toHaveValue("A name for a campaign that is gone");
  await field(form, "Name").press("Enter");
  expect(patches(api)).toHaveLength(1);
  gate.release();
  await expect(page.locator("main h1")).toHaveText(`Campaign ${ID} was not found`);
  await expect(page.locator("main h1 + p")).toHaveText("Campaign not found.");
  await expect(page.locator("[role=dialog]")).toHaveCount(0);
  await expect(page.locator("main a")).toHaveText(["All campaigns"]);
});

test("a superseded link that is gone when the campaign is read again closes its dialog", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  await button(behavior(page, OLD_MAIL), "Choose replacement").click();
  const box = dialog(page, "Choose a replacement");
  await expect(picks(box)).toHaveCount(4);
  // Replaced in another tab.
  service.linkBehavior(B.b3, false);
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(box).toBeHidden();
  await expect(behavior(page, OLD_MAIL)).toHaveCount(0);
  await expect(stats(page).nth(2)).toHaveText("Superseded links1");
  expect(writes(api)).toEqual([]);
});

test("the edit form opened again while its save is under way cannot send a second one; the answer still reaches the page", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const gate = held<void>();
  api.answer("patch", "/campaigns/{campaign_id}", async (call) => {
    await gate.promise;
    return service.patch(call.body as never);
  });
  await button(head(page), "Edit campaign").click();
  const form = dialog(page, "Edit campaign");
  await field(form, "Name").fill("Saved while the form was closed");
  await button(form, "Save campaign").click();
  await expect.poll(() => patches(api).length).toBe(1);
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();

  await button(head(page), "Edit campaign").click();
  // The form is a new one and can be typed in; its button cannot send yet.
  await field(form, "Name").fill("A second name");
  const save = button(form, "Save campaign");
  await expectBusy(save);
  await save.click({ force: true });
  await field(form, "Name").press("Enter");
  expect(patches(api)).toHaveLength(1);
  gate.release();
  await expect(title(page)).toHaveText("Saved while the form was closed");
  await expect(main(page).locator("> [role=status]")).toHaveText(["Campaign saved."]);
  // The form that is open stays, with what was typed in it, and can send now.
  await expect(form).toBeVisible();
  await expect(field(form, "Name")).toHaveValue("A second name");
  await expectBusy(save, false);
  await save.click();
  await expect(form).toBeHidden();
  expect(patches(api).map((call) => call.body)).toEqual([
    { name: "Saved while the form was closed" },
    { name: "A second name" },
  ]);
});

test("a row hidden and shown again while its unlink is under way cannot send a second one", async ({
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
  await button(behavior(page, COOKIE), "Unlink").click();
  await expect.poll(() => behaviorLinks(api).length).toBe(1);
  await button(card(page, KIT), "Hide behaviors").click();
  await button(card(page, KIT), "Show behaviors").click();
  const again = button(behavior(page, COOKIE), "Unlink");
  await expectBusy(again);
  await again.click({ force: true });
  await again.focus();
  await page.keyboard.press("Enter");
  expect(behaviorLinks(api)).toHaveLength(1);
  gate.release();
  await expect(behavior(page, COOKIE)).toHaveCount(0);
  expect(behaviorLinks(api)).toHaveLength(1);
});

test("a draft answered after its dialog was closed: the job is on the page; a refusal is said under the header", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  let gate = held<void>();
  let answer: () => unknown = () => conflict("A brief is already being drafted for the campaign.");
  api.answer("post", "/campaigns/{campaign_id}/briefs", async () => {
    await gate.promise;
    return answer() as never;
  });
  await draftButton(page).click();
  const box = dialog(page, "Draft brief version 4");
  await button(box, "Draft from 3 reports").click();
  await expect.poll(() => drafts(api).length).toBe(1);
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  // The dialog opened again while the request is out cannot send.
  await draftButton(page).click();
  await expectBusy(button(box, "Draft from 3 reports"));
  await button(box, "Draft from 3 reports").click({ force: true });
  expect(drafts(api)).toHaveLength(1);
  await page.keyboard.press("Escape");
  gate.release();
  await expect(said(page)).toHaveText(
    "The brief was not drafted. A brief is already being drafted for the campaign.",
  );
  await expect(versions(page)).toHaveCount(3);

  // A success reaches the page without a word; opening a dialog takes the line away.
  gate = held<void>();
  answer = () => reply(service.queue(), 202);
  await draftButton(page).click();
  await expect(said(page)).toHaveCount(0);
  await button(box, "Draft from 3 reports").click();
  await expect.poll(() => drafts(api).length).toBe(2);
  await page.keyboard.press("Escape");
  gate.release();
  await expect(versions(page).nth(0)).toContainText(`job #${QUEUED_JOB} queued`);
  await expect(versions(page).nth(0)).toContainText("Queued · from 3 reports, 7 behaviors");
  await expect(said(page)).toHaveCount(0);
  await expect(draftButton(page)).toHaveAttribute("aria-disabled", "true");
});

test("a key refused on 'Save campaign': the key dialog over the form, the text kept, nothing sent again; a new key saves it once", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  api.answer("patch", "/campaigns/{campaign_id}", unauthenticated);
  await button(head(page), "Edit campaign").click();
  await field(dialog(page, "Edit campaign"), "Name").fill("Typed before the key was lost");
  await dialog(page, "Edit campaign").locator("textarea").fill("An objective typed before the key was lost.");
  await button(dialog(page, "Edit campaign"), "Save campaign").click();
  const asking = keyDialog(page);
  await expect(asking).toBeVisible();
  expect(await storedKey(page)).toBeNull();
  const form = under(page, "Edit campaign");
  await expect(form).toBeVisible();
  await expect(field(form, "Name")).toHaveValue("Typed before the key was lost");
  await expect(form.locator("[role=alert]")).toHaveCount(0);

  // Closed, the text can be read and nothing can be sent.
  await page.keyboard.press("Escape");
  await expect(asking).toBeHidden();
  await expect(button(form, "Save campaign")).toHaveCount(0);
  await expect(form.locator("form > div:last-child [role=status]")).toHaveText(
    "No key is in use, so nothing can be changed here.",
  );
  await field(form, "Name").press("Enter");
  expect(patches(api)).toHaveLength(1);

  await button(form, "Enter a key").click();
  api.answer("get", "/keys/current", OPERATOR);
  api.answer("patch", "/campaigns/{campaign_id}", (call) => service.patch(call.body as never));
  await asking.getByRole("textbox", { name: "API key" }).fill("ltdb_new_operator");
  await page.keyboard.press("Enter");
  await expect(asking).toBeHidden();
  await expect(keyShown(page, OPERATOR)).toBeAttached();
  // The page reads again with the new key; the form keeps its text, and nothing was sent by itself.
  await expect.poll(() => campaignReads(api).at(-1)!.key).toBe("ltdb_new_operator");
  await expect(field(form, "Name")).toHaveValue("Typed before the key was lost");
  await expect(form.locator("textarea")).toHaveValue("An objective typed before the key was lost.");
  expect(patches(api)).toHaveLength(1);
  await button(form, "Save campaign").click();
  await expect(form).toBeHidden();
  expect(patches(api)).toHaveLength(2);
  expect(patches(api)[1]!.key).toBe("ltdb_new_operator");
  expect(patches(api)[1]!.body).toEqual({
    name: "Typed before the key was lost",
    objective: "An objective typed before the key was lost.",
  });
  await expect(title(page)).toHaveText("Typed before the key was lost");
});

test("a key refused on 'Link 2 behaviors': the choice is kept under the key dialog; a reader's key leaves it to be read, with the line that says why", async ({
  page,
  api,
}) => {
  await open(page, api);
  api.answer("put", "/campaigns/{campaign_id}/behaviors/{behavior_id}", unauthenticated);
  await button(card(page, OAUTH), "Link more behaviors").click();
  await picks(dialog(page, "Link behaviors")).nth(0).click();
  await picks(dialog(page, "Link behaviors")).nth(2).click();
  await button(dialog(page, "Link behaviors"), "Link 2 behaviors").click();
  const asking = keyDialog(page);
  await expect(asking).toBeVisible();
  const box = under(page, "Link behaviors");
  await expect(box.locator("[aria-pressed=true]")).toHaveCount(2);
  await expect(box.locator("[role=alert]")).toHaveCount(0);
  // One request went out and was refused; the second was not sent.
  expect(behaviorLinks(api)).toHaveLength(1);

  api.answer("get", "/keys/current", READER);
  await asking.getByRole("textbox", { name: "API key" }).fill("ltdb_a_reader");
  await page.keyboard.press("Enter");
  await expect(asking).toBeHidden();
  await expect(keyShown(page, READER)).toBeAttached();
  await expect(box.locator("[aria-pressed=true]")).toHaveCount(2);
  await expect(box.locator("> div:last-child button")).toHaveText(["Cancel"]);
  await expect(box.locator("> div:last-child [role=status]")).toHaveText(
    "This key cannot change anything here: an operator key is needed.",
  );
  expect(behaviorLinks(api)).toHaveLength(1);
  await button(box, "Cancel").click();
  // The page behind is the reader's.
  await expect(linkedSection(page).locator("button")).toHaveText([
    "Show only superseded",
    "Hide behaviors",
    "Hide behaviors",
    "Hide behaviors",
  ]);
  await expect(briefsSection(page).locator("button")).toHaveCount(0);
  await expect(versions(page)).toHaveCount(BRIEFS.length);
});
