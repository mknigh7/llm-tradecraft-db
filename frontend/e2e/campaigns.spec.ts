// Campaigns (the canvas's Campaigns artboard): the list with its status
// filter, and "New campaign" with the name clash under the field. The look
// is in campaigns.look.spec.ts.
import {
  answerCampaign,
  answerCampaigns,
  BY_PERIOD,
  campaign,
  CAMPAIGNS,
  ID,
  NOVEMBER,
  type Campaign,
} from "./data/campaigns";
import { answerEntities } from "./data/entities";
import { OPERATOR, READER, SUBMITTER } from "./data/keys";
import { answerReports } from "./data/reports";
import {
  expect,
  held,
  keyDialog,
  noAnswer,
  noKey,
  reply,
  setVisible,
  signIn,
  storedKey,
  test,
} from "./fixtures";
import type { Api } from "./support/api";
import {
  broken,
  button,
  conflict,
  dialog,
  down,
  expectBusy,
  field,
  filter,
  filters,
  forbidden,
  invalid,
  keyShown,
  limited,
  LIST,
  listReads,
  MARKUP,
  NAME_TAKEN,
  names,
  newButton,
  NOT_ALLOWED,
  notices,
  openList,
  rows,
  said,
  title,
  unauthenticated,
  under,
  until,
  writes,
} from "./support/campaignPage";

const creates = (api: Api) => api.calls("post", "/campaigns");
const box = (page: Parameters<typeof dialog>[0]) => dialog(page, "New campaign");

const MADE: Campaign = campaign(7, "January 2027 · Backup deletion", {
  period_start: "2027-01-11",
  period_end: "2027-01-29",
  objective: "Emulate deletion of backups before encryption.",
  status: "active",
});

/** Fills the form with a campaign that the form itself accepts. */
async function fill(page: Parameters<typeof dialog>[0], more: { objective?: string; status?: string } = {}) {
  const form = under(page, "New campaign");
  await field(form, "Name").fill(MADE.name);
  await field(form, "Period start").fill(MADE.period_start);
  await field(form, "Period end").fill(MADE.period_end);
  if (more.objective !== undefined) await form.locator("textarea").fill(more.objective);
  if (more.status !== undefined) await form.locator("select").selectOption(more.status);
}

test("the address opens the list: its regions in the order drawn, newest period first, and what it asks for", async ({
  page,
  api,
}) => {
  await openList(page, api, { timed: true });
  await expect(title(page)).toHaveText("Campaigns");
  await expect(page.locator("main h1 + p")).toHaveText(
    "Our emulation campaigns. Each one records the reports and behaviors it drew on, and owns the briefs drafted from them.",
  );
  await expect(newButton(page)).toBeVisible();
  await expect(filters(page)).toHaveText(["All6", "Planned1", "Active1", "Completed3", "Cancelled1"]);
  await expect(filter(page, "All")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("main table thead th")).toHaveText([
    "Campaign",
    "Period",
    "Status",
    "Reports",
    "Behaviors",
    "Briefs",
  ]);
  // The service lists by creation; the page by period.
  await expect(names(page)).toHaveText(BY_PERIOD);
  await expect(rows(page).nth(0).locator("td")).toHaveText([
    "December 2026 · Remote management tool abuseTest detection of commercial remote management agents installed after a help-desk pretext call.",
    "2026-12-01to 2026-12-18",
    "planned",
    "2",
    "0",
    "none yet",
  ]);
  await expect(rows(page).nth(1).locator("td").nth(5)).toHaveText("3 versions");
  await expect(rows(page).nth(5).locator("td").nth(5)).toHaveText("1 version");
  await expect(names(page).nth(1)).toHaveAttribute("href", `/app/campaigns/${ID}`);
  await expect(page.locator("main > p").last()).toHaveText(
    "Newest period first. A campaign cannot be deleted; set its status to cancelled instead.",
  );
  // The regions in the order drawn.
  expect(
    await page
      .locator("main > *")
      .evaluateAll((parts) => parts.map((part) => part.getAttribute("aria-label") ?? part.tagName)),
  ).toEqual(["Campaigns", "Filter by status", "DIV", "P"]);

  // One request, for the service's most, and the page does not poll.
  expect(listReads(api).map((call) => call.query)).toEqual([{ limit: ["200"] }]);
  await page.clock.runFor(120_000);
  expect(listReads(api)).toHaveLength(1);
  expect(writes(api)).toEqual([]);
});

test("the status filter shows its campaigns, is in the address, and asks for nothing", async ({
  page,
  api,
}) => {
  await openList(page, api);
  await filter(page, "Completed").click();
  await expect(names(page)).toHaveText([BY_PERIOD[2]!, BY_PERIOD[3]!, BY_PERIOD[5]!]);
  await expect(page).toHaveURL(/\/app\/campaigns\?status=completed$/);
  await expect(filter(page, "Completed")).toHaveAttribute("aria-pressed", "true");
  await expect(filter(page, "All")).toHaveAttribute("aria-pressed", "false");
  // The numbers stay those of the whole list.
  await expect(filters(page)).toHaveText(["All6", "Planned1", "Active1", "Completed3", "Cancelled1"]);

  // By keyboard, in the order drawn: Enter and Space.
  await filter(page, "Completed").focus();
  await page.keyboard.press("Tab");
  await expect(filter(page, "Cancelled")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(names(page)).toHaveText([BY_PERIOD[4]!]);
  await expect(page).toHaveURL(/status=cancelled$/);
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(filter(page, "Active")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(names(page)).toHaveText([NOVEMBER]);
  await filter(page, "Planned").click();
  await expect(names(page)).toHaveText([BY_PERIOD[0]!]);

  // Back is the choice before; All takes the filter out of the address.
  await page.goBack();
  await expect(names(page)).toHaveText([NOVEMBER]);
  await expect(filter(page, "Active")).toHaveAttribute("aria-pressed", "true");
  await filter(page, "All").click();
  await expect(names(page)).toHaveText(BY_PERIOD);
  await expect(page).toHaveURL(/\/app\/campaigns$/);
  expect(listReads(api)).toHaveLength(1);
});

test("a filter of the address is the page's when it opens; one that is no status is dropped; a status without campaigns says so", async ({
  page,
  api,
}) => {
  const three = CAMPAIGNS.filter((one) => one.status !== "cancelled");
  await openList(page, api, { campaigns: three, address: `${LIST}?status=active` });
  await expect(names(page)).toHaveText([NOVEMBER]);
  await expect(filter(page, "Active")).toHaveAttribute("aria-pressed", "true");
  await filter(page, "Cancelled").click();
  await expect(rows(page)).toHaveCount(0);
  await expect(page.locator("main table + p")).toHaveText("No campaigns have this status.");
  await expect(filters(page)).toHaveText(["All5", "Planned1", "Active1", "Completed3", "Cancelled0"]);

  await page.goto(`${LIST}?status=finished`);
  await expect(names(page)).toHaveCount(5);
  await expect(filter(page, "All")).toHaveAttribute("aria-pressed", "true");
});

test("loading, no campaigns at all, and a list that cannot be read yet", async ({ page, api }) => {
  await page.clock.install({ time: new Date("2026-11-14T10:00:00Z") });
  await page.clock.pauseAt(new Date("2026-11-14T10:00:01Z"));
  await signIn(page, api);
  const gate = held<void>();
  let answer: () => unknown = () => [];
  api.answer("get", "/campaigns", async () => {
    await gate.promise;
    return answer() as Campaign[];
  });
  await page.goto(LIST);
  await expect(page.locator("main [role=status]")).toHaveText("Loading…");
  await expect(page.locator("main h1")).toHaveCount(0);
  gate.release();
  await expect(title(page)).toHaveText("Campaigns");
  await expect(rows(page)).toHaveCount(0);
  await expect(page.locator("main table + p")).toHaveText("No campaigns yet.");
  await expect(filters(page)).toHaveText(["All0", "Planned0", "Active0", "Completed0", "Cancelled0"]);

  // Opened while the service is down: the whole page, tried again on the waits.
  answer = down;
  await page.goto(LIST);
  await expect(page.locator("main h1")).toHaveText("The page could not be loaded");
  await expect(page.locator("main h1 + p")).toHaveText(
    "The service is not available. Nothing was changed. The page tries again in 5 seconds.",
  );
  expect(listReads(api)).toHaveLength(2);
  answer = () => CAMPAIGNS;
  await until(page, () => expect(listReads(api)).toHaveLength(3));
  await expect(names(page)).toHaveText(BY_PERIOD);
});

test("the tab seen again reads the list again; a failure under what is shown is the notice, with its retry", async ({
  page,
  api,
}) => {
  await openList(page, api, { timed: true });
  await setVisible(page, false);
  await setVisible(page, true);
  await expect.poll(() => listReads(api).length).toBe(2);

  api.answer("get", "/campaigns", () => limited(120));
  // A tab seen again while the read before it is still under way asks
  // nothing more (the page never has two requests of its own under way),
  // and the second read above was only seen to be asked, not answered.
  // So the tab is hidden and seen again until the page has read: once it
  // has, the wait the service asked for is kept and nothing more is asked.
  await expect(async () => {
    await setVisible(page, false);
    await setVisible(page, true);
    await expect(notices(page)).toHaveText(
      [
        /^Too many requests\. This key has reached its request limit\. The page tries again in 1[12]\d seconds\. What you see may be out of date\.Try again now$/,
      ],
      { timeout: 1000 },
    );
  }).toPass();
  await expect(names(page)).toHaveText(BY_PERIOD);
  // The wait is the service's: nothing is asked before it is over.
  const asked = listReads(api).length;
  await page.clock.runFor(60_000);
  expect(listReads(api)).toHaveLength(asked);
  answerCampaigns(api, [CAMPAIGNS[1]!]);
  await notices(page).getByRole("button", { name: "Try again now" }).click();
  await expect(names(page)).toHaveText([NOVEMBER]);
  await expect(notices(page)).toHaveCount(0);
});

test("leaving the page gives up its read, and an answer that comes afterwards shows nothing", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  const gate = held<void>();
  api.answer("get", "/campaigns", async () => {
    await gate.promise;
    return CAMPAIGNS;
  });
  // Entities reads its lists and the names that wait.
  answerEntities(api);
  await page.goto(LIST);
  await expect.poll(() => listReads(api).length).toBe(1);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Entities" }).click();
  await expect(page.locator("main h1")).toHaveText("Entities");
  await expect.poll(() => listReads(api)[0]!.aborted).toBe(true);
  gate.release();
  await expect(page.locator("main table")).toHaveCount(0);
});

test("'New campaign' opens its dialog; Tab goes through it in the order drawn; Cancel, Escape and a press beside it close it, and the button has the focus again", async ({
  page,
  api,
}) => {
  await openList(page, api);
  await newButton(page).click();
  const form = box(page);
  await expect(form).toBeVisible();
  await expect(form.locator("h2")).toHaveText("New campaign");
  await expect(form.locator("h2 + p")).toHaveText(
    "You link reports and behaviors after the campaign is created.",
  );
  await expect(form.locator("label")).toHaveText([
    "Name",
    "Period start",
    "Period end",
    "Objective",
    /^Status/,
  ]);
  await expect(field(form, "Name")).toHaveAttribute("placeholder", "December 2026 · ");
  await expect(form.locator("select option")).toHaveText([
    "planned",
    "active",
    "completed",
    "cancelled",
  ]);
  await expect(form.locator("select")).toHaveValue("planned");
  await expect(form.locator("[role=alert]")).toHaveCount(0);

  // The focus is in the dialog, on its first field; Tab goes on as drawn.
  await expect(field(form, "Name")).toBeFocused();
  // A date field has several stops of its own, which differ between browsers.
  await form.locator("textarea").focus();
  await page.keyboard.press("Tab");
  await expect(form.locator("select")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(button(form, "Cancel")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(button(form, "Create campaign")).toBeFocused();

  await button(form, "Cancel").click();
  await expect(form).toBeHidden();
  await expect(newButton(page)).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(form).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();
  await expect(newButton(page)).toBeFocused();

  await page.keyboard.press("Space");
  await expect(form).toBeVisible();
  await page.mouse.click(20, 400);
  await expect(form).toBeHidden();
  await expect(newButton(page)).toBeFocused();
  expect(writes(api)).toEqual([]);
});

test("the form refuses what the artboard refuses, under the field it is about, without a request", async ({
  page,
  api,
}) => {
  await openList(page, api);
  await newButton(page).click();
  const form = box(page);
  const name = field(form, "Name");
  const start = field(form, "Period start");
  const end = field(form, "Period end");
  const alert = form.locator("[role=alert]");

  await button(form, "Create campaign").click();
  await expect(alert).toHaveText(["Give the campaign a name."]);
  // Under the name field, which is outlined; the dates are not.
  await expect(form.locator("label:has(input[type=text]) + [role=alert]")).toHaveCount(1);
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(start).not.toHaveAttribute("aria-invalid");

  // Typing takes the refusal away.
  await name.fill("  ");
  await expect(alert).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(alert).toHaveText(["Give the campaign a name."]);

  await name.fill(MADE.name);
  await page.keyboard.press("Enter");
  await expect(alert).toHaveText(["Set both the period start and the period end."]);
  // Under the two dates, both outlined; the name is not.
  await expect(form.locator("div:has(input[type=date]) + [role=alert]")).toHaveCount(1);
  await expect(start).toHaveAttribute("aria-invalid", "true");
  await expect(end).toHaveAttribute("aria-invalid", "true");
  await expect(name).not.toHaveAttribute("aria-invalid");

  await start.fill("2027-01-11");
  await button(form, "Create campaign").click();
  await expect(alert).toHaveText(["Set both the period start and the period end."]);
  await expect(start).not.toHaveAttribute("aria-invalid");
  await expect(end).toHaveAttribute("aria-invalid", "true");

  await end.fill("2027-01-10");
  await button(form, "Create campaign").click();
  await expect(alert).toHaveText(["The period end is before the period start."]);
  await expect(start).not.toHaveAttribute("aria-invalid");
  await expect(end).toHaveAttribute("aria-invalid", "true");
  expect(writes(api)).toEqual([]);
});

test("'Create campaign' sends its request, once: the dialog closes, the filter is All, and the campaign is listed", async ({
  page,
  api,
}) => {
  await openList(page, api, { address: `${LIST}?status=completed` });
  const gate = held<void>();
  api.answer("post", "/campaigns", async () => {
    await gate.promise;
    return reply(MADE, 201);
  });
  await newButton(page).click();
  const form = box(page);
  await fill(page, { objective: `  ${MADE.objective}  `, status: "active" });
  await field(form, "Name").fill(`  ${MADE.name} `);

  // A double click, a press and Enter while it is under way send one request.
  const create = button(form, "Create campaign");
  await create.dblclick();
  await expectBusy(create);
  await create.click({ force: true });
  await field(form, "Name").press("Enter");
  // What is typed meanwhile would not be what was sent: the fields are held.
  await expect(field(form, "Name")).toHaveAttribute("readonly", "");
  await expect(form.locator("textarea")).toHaveAttribute("readonly", "");
  await form.locator("select").selectOption("cancelled");
  await expect(form.locator("select")).toHaveValue("active");
  expect(creates(api)).toHaveLength(1);
  expect(creates(api)[0]!.body).toEqual({
    name: MADE.name,
    period_start: "2027-01-11",
    period_end: "2027-01-29",
    objective: MADE.objective,
    status: "active",
  });

  // The list read after the write has the campaign.
  answerCampaigns(api, [MADE, ...CAMPAIGNS]);
  gate.release();
  await expect(form).toBeHidden();
  await expect(names(page)).toHaveText([MADE.name, ...BY_PERIOD]);
  await expect(filter(page, "All")).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/\/app\/campaigns$/);
  await expect(filters(page)).toHaveText(["All7", "Planned1", "Active2", "Completed3", "Cancelled1"]);
  await expect(newButton(page)).toBeFocused();
  await expect.poll(() => listReads(api).length).toBe(2);
  expect(creates(api)).toHaveLength(1);
  expect(writes(api)).toEqual(["POST /campaigns"]);
});

test("a campaign with no objective sends none, and is listed at once, before the list is read again", async ({
  page,
  api,
}) => {
  await openList(page, api);
  const gate = held<void>();
  api.answer("post", "/campaigns", () => reply({ ...MADE, objective: null, status: "planned" }, 201));
  api.answer("get", "/campaigns", async () => {
    await gate.promise;
    return [{ ...MADE, objective: null, status: "planned" as const }, ...CAMPAIGNS];
  });
  await newButton(page).click();
  await fill(page);
  await button(box(page), "Create campaign").click();
  await expect(box(page)).toBeHidden();
  // The service's answer is on the page while the list is still out.
  await expect(names(page).first()).toHaveText(MADE.name);
  await expect(rows(page).first().locator("td").first()).toContainText("No objective recorded.");
  expect(creates(api)[0]!.body).toEqual({
    name: MADE.name,
    period_start: "2027-01-11",
    period_end: "2027-01-29",
    status: "planned",
  });
  gate.release();
  await expect(names(page)).toHaveCount(7);
});

test("a name in use is the service's conflict, under the name field; changed, it is sent again", async ({
  page,
  api,
}) => {
  await openList(page, api);
  api.answer("post", "/campaigns", () => conflict(`${NAME_TAKEN} ${MARKUP}`, "body.name"));
  await newButton(page).click();
  const form = box(page);
  await fill(page);
  await button(form, "Create campaign").click();
  // The service's words, as text, under the name; nothing beside the button.
  const alert = form.locator("label:has(input[type=text]) + [role=alert]");
  await expect(alert).toHaveText(`${NAME_TAKEN} ${MARKUP}`);
  await expect(alert.locator("img, a, strong")).toHaveCount(0);
  await expect(form.locator("[role=alert]")).toHaveCount(1);
  await expect(field(form, "Name")).toHaveAttribute("aria-invalid", "true");
  await expect(field(form, "Name")).toHaveValue(MADE.name);
  await expect(form).toBeVisible();

  // The form stays, and can be sent again once the name is another.
  const other = { ...MADE, name: "January 2027 · Other" };
  api.answer("post", "/campaigns", () => reply(other, 201));
  answerCampaigns(api, [other, ...CAMPAIGNS]);
  await field(form, "Name").fill("January 2027 · Other");
  await expect(form.locator("[role=alert]")).toHaveCount(0);
  await button(form, "Create campaign").click();
  await expect(form).toBeHidden();
  await expect(names(page).first()).toHaveText("January 2027 · Other");
  expect(creates(api)).toHaveLength(2);
  expect((creates(api)[1]!.body as { name: string }).name).toBe("January 2027 · Other");
});

test("the service's other refusals: a date under the period, one that names no field beside the button, a failure that may pass as the notice in the dialog", async ({
  page,
  api,
}) => {
  await openList(page, api);
  await newButton(page).click();
  const form = box(page);
  await fill(page);
  const create = button(form, "Create campaign");
  const alerts = form.locator("[role=alert]");
  const notice = form.locator("form > [role=status]");

  api.answer("post", "/campaigns", () =>
    invalid("The request is not valid.", [
      { field: "body.period_end", message: "period_end is before period_start" },
    ]),
  );
  await create.click();
  await expect(form.locator("div:has(input[type=date]) + [role=alert]")).toHaveText(
    "period_end is before period_start",
  );
  await expect(alerts).toHaveCount(1);
  await expect(field(form, "Period end")).toHaveAttribute("aria-invalid", "true");
  await expect(field(form, "Period start")).not.toHaveAttribute("aria-invalid");

  api.answer("post", "/campaigns", () =>
    invalid("The request is not valid.", [{ field: "body.objective", message: "Too long." }]),
  );
  await create.click();
  await expect(form.locator("label:has(textarea) + [role=alert]")).toHaveText("Too long.");
  await expect(alerts).toHaveCount(1);

  api.answer("post", "/campaigns", () => invalid(`The body is not an object. ${MARKUP}`));
  await create.click();
  await expect(alerts).toHaveText([`The body is not an object. ${MARKUP}`]);
  // Beside the button, in the dialog's foot.
  await expect(form.locator("form > div:last-child > [role=alert]")).toHaveCount(1);

  api.answer("post", "/campaigns", forbidden);
  await create.click();
  await expect(alerts).toHaveText([NOT_ALLOWED]);

  api.answer("post", "/campaigns", down);
  await create.click();
  await expect(notice).toHaveText(
    "The service is not available. Nothing was changed. Try again in a while.",
  );
  await expect(alerts).toHaveCount(0);

  api.answer("post", "/campaigns", () => limited(30));
  await create.click();
  await expect(notice).toHaveText(
    "Too many requests. This key has reached its request limit. Nothing was changed. Try again in 30 seconds.",
  );
  api.answer("post", "/campaigns", broken);
  await create.click();
  await expect(notice).toContainText("The service could not answer.");
  api.answer("post", "/campaigns", noAnswer);
  await create.click();
  await expect(notice).toHaveText(
    "No connection to the service. It is not known whether the change was stored. Read the page again before trying once more.",
  );
  // Nothing is sent again by the page, and what was typed stays.
  expect(creates(api)).toHaveLength(8);
  await expect(field(form, "Name")).toHaveValue(MADE.name);
  await expect(form).toBeVisible();
});

test("typed text is asked about before the page is left, and marks the page for the browser; Escape drops it", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerCampaigns(api);
  // Entities reads its lists and the names that wait.
  answerEntities(api);
  await page.goto("/app/entities");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Campaigns" }).click();
  await expect(title(page)).toHaveText("Campaigns");
  const warned = () =>
    page.evaluate(() => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    });
  await newButton(page).click();
  await expect.poll(warned).toBe(false);
  await field(box(page), "Name").fill("Typed and not sent");
  await expect.poll(warned).toBe(true);

  // Back: the application asks, over the dialog.
  await page.goBack();
  const leave = page.getByRole("dialog", { name: "Leave this page?" });
  await expect(leave).toBeVisible();
  // Escape closes the innermost thing first: the question, not the form.
  await page.keyboard.press("Escape");
  await expect(leave).toBeHidden();
  await expect(page).toHaveURL(/\/app\/campaigns$/);
  await expect(field(under(page, "New campaign"), "Name")).toHaveValue("Typed and not sent");

  // Escape again closes the form and drops what was typed, as "Cancel" does.
  await page.keyboard.press("Escape");
  await expect(box(page)).toBeHidden();
  await expect.poll(warned).toBe(false);
  await newButton(page).click();
  await expect(field(box(page), "Name")).toHaveValue("");
  await page.keyboard.press("Escape");
  await page.goBack();
  await expect(page.locator("main h1")).toHaveText("Entities");
  expect(writes(api)).toEqual([]);
});

test("a key refused on 'Create campaign': the key dialog over the form, the text kept, nothing sent again; a new key sends it once", async ({
  page,
  api,
}) => {
  await openList(page, api);
  api.answer("post", "/campaigns", unauthenticated);
  await newButton(page).click();
  await fill(page, { objective: "Typed before the key was lost." });
  await button(box(page), "Create campaign").click();
  const asking = keyDialog(page);
  await expect(asking).toBeVisible();
  expect(await storedKey(page)).toBeNull();
  const form = under(page, "New campaign");
  // The form is under the key dialog, with what was typed and nothing said.
  await expect(form).toBeVisible();
  await expect(field(form, "Name")).toHaveValue(MADE.name);
  await expect(form.locator("textarea")).toHaveValue("Typed before the key was lost.");
  await expect(form.locator("[role=alert]")).toHaveCount(0);

  // Closed, the text can be read; nothing can be sent, and the line says why.
  await page.keyboard.press("Escape");
  await expect(asking).toBeHidden();
  await expect(form).toBeVisible();
  await expect(button(form, "Create campaign")).toHaveCount(0);
  await expect(form.locator("form > div:last-child [role=status]")).toHaveText(
    "No key is in use, so nothing can be changed here.",
  );
  // Enter in a field submits the form also without its button: nothing is sent.
  await field(form, "Name").press("Enter");
  expect(creates(api)).toHaveLength(1);

  // "Enter a key" opens the key dialog; a new key is not followed by a request.
  await button(form, "Enter a key").click();
  await expect(asking).toBeVisible();
  api.answer("get", "/keys/current", OPERATOR);
  api.answer("post", "/campaigns", () => reply(MADE, 201));
  await asking.getByRole("textbox", { name: "API key" }).fill("ltdb_new_operator");
  await page.keyboard.press("Enter");
  await expect(asking).toBeHidden();
  await expect(keyShown(page, OPERATOR)).toBeAttached();
  await expect(button(form, "Create campaign")).toBeVisible();
  await expect(field(form, "Name")).toHaveValue(MADE.name);
  await expect.poll(() => listReads(api).at(-1)!.key).toBe("ltdb_new_operator");
  expect(creates(api)).toHaveLength(1);

  // The operator sends it, once.
  answerCampaigns(api, [MADE, ...CAMPAIGNS]);
  await button(form, "Create campaign").click();
  await expect(form).toBeHidden();
  expect(creates(api)).toHaveLength(2);
  expect(creates(api)[1]!.key).toBe("ltdb_new_operator");
  await expect(names(page).first()).toHaveText(MADE.name);
});

for (const who of [READER, SUBMITTER]) {
  test(`a ${who.role} sees the list and no 'New campaign'`, async ({ page, api }) => {
    await openList(page, api, { who });
    await expect(names(page)).toHaveText(BY_PERIOD);
    await expect(filters(page)).toHaveCount(5);
    await expect(newButton(page)).toHaveCount(0);
    await expect(page.locator("main button")).toHaveCount(5);
    await filter(page, "Active").click();
    await expect(names(page)).toHaveText([NOVEMBER]);
    expect(writes(api)).toEqual([]);
  });
}

test("a reader's key accepted while the form is open: the text stays, with the line that says why it cannot be sent", async ({
  page,
  api,
}) => {
  await openList(page, api);
  api.answer("post", "/campaigns", unauthenticated);
  await newButton(page).click();
  await fill(page);
  await button(box(page), "Create campaign").click();
  const asking = keyDialog(page);
  await expect(asking).toBeVisible();
  api.answer("get", "/keys/current", READER);
  await asking.getByRole("textbox", { name: "API key" }).fill("ltdb_a_reader");
  await page.keyboard.press("Enter");
  await expect(asking).toBeHidden();
  const form = under(page, "New campaign");
  await expect(field(form, "Name")).toHaveValue(MADE.name);
  await expect(button(form, "Create campaign")).toHaveCount(0);
  await expect(button(form, "Enter a key")).toHaveCount(0);
  await expect(form.locator("form > div:last-child [role=status]")).toHaveText(
    "This key cannot change anything here: an operator key is needed.",
  );
  await field(form, "Name").press("Enter");
  expect(creates(api)).toHaveLength(1);
  // Closed, the page is the reader's.
  await button(form, "Cancel").click();
  await expect(newButton(page)).toHaveCount(0);
});

test("a campaign answered after the dialog was closed is listed; a refusal is said on the page; the dialog opened again cannot send while the first request is under way", async ({
  page,
  api,
}) => {
  await openList(page, api);
  let gate = held<void>();
  let answer: () => unknown = () => reply(MADE, 201);
  api.answer("post", "/campaigns", async () => {
    await gate.promise;
    return answer() as Campaign;
  });
  await newButton(page).click();
  await fill(page);
  await button(box(page), "Create campaign").click();
  await expect.poll(() => creates(api).length).toBe(1);
  await page.keyboard.press("Escape");
  await expect(box(page)).toBeHidden();

  // Opened again while the first request is out: its button cannot send.
  await newButton(page).click();
  await fill(page);
  const again = button(box(page), "Create campaign");
  await expectBusy(again);
  await again.click({ force: true });
  await field(box(page), "Name").press("Enter");
  expect(creates(api)).toHaveLength(1);
  answerCampaigns(api, [MADE, ...CAMPAIGNS]);
  gate.release();
  // The answer reaches the page; the dialog that is open now stays, and can send.
  await expect(names(page).first()).toHaveText(MADE.name);
  await expect(box(page)).toBeVisible();
  await expectBusy(again, false);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(box(page)).toBeHidden();

  // A refusal that arrives after its dialog is closed is said on the page.
  gate = held<void>();
  answer = () => conflict(NAME_TAKEN, "body.name");
  await newButton(page).click();
  await fill(page);
  await button(box(page), "Create campaign").click();
  await expect.poll(() => creates(api).length).toBe(2);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Leave this page?" })).toHaveCount(0);
  await expect(box(page)).toBeHidden();
  gate.release();
  await expect(said(page)).toHaveText(`The campaign was not created. ${NAME_TAKEN}`);
  // Opening the dialog again takes the line away.
  await newButton(page).click();
  await expect(said(page)).toHaveCount(0);
});

test("a campaign answered after the page was left for Reports leaves that page's address as it is", async ({
  page,
  api,
}) => {
  await openList(page, api);
  await filter(page, "Planned").click();
  await expect(page).toHaveURL(/\/app\/campaigns\?status=planned$/);
  const gate = held<void>();
  api.answer("post", "/campaigns", async () => {
    await gate.promise;
    return reply(MADE, 201) as unknown as Campaign;
  });
  await newButton(page).click();
  await fill(page);
  await button(box(page), "Create campaign").click();
  await expect.poll(() => creates(api).length).toBe(1);
  await page.keyboard.press("Escape");
  await expect(box(page)).toBeHidden();

  // On to Reports, and a filter of its own in the address.
  answerReports(api);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Reports", exact: true }).click();
  await page.locator("main").getByRole("button", { name: /^Ready/ }).first().click();
  await expect(page).toHaveURL(/\/app\/reports\?state=ready$/);
  const answered = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/campaigns"));
  gate.release();
  await answered;
  // The creation's answer is not this page's: its address stays, and Campaigns' list is not asked for.
  const lists = listReads(api).length;
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(page).toHaveURL(/\/app\/reports\?state=ready$/);
  expect(listReads(api)).toHaveLength(lists);
});

test("a name and an objective with markup show as text", async ({ page, api }) => {
  await openList(page, api, {
    campaigns: [campaign(9, `Name ${MARKUP}`, { objective: `Objective ${MARKUP}` })],
  });
  await expect(names(page)).toHaveText([`Name ${MARKUP}`]);
  await expect(rows(page).first().locator("td").first()).toContainText(`Objective ${MARKUP}`);
  await expect(page.locator("main table").locator("img, strong, a[href^='javascript']")).toHaveCount(0);
  await expect(page.locator("main table a")).toHaveCount(1);
});

test("a row's name opens its campaign, whose way back leads here; without a key the page asks for one", async ({
  page,
  api,
}) => {
  await openList(page, api);
  answerCampaign(api);
  await names(page).filter({ hasText: NOVEMBER }).click();
  await expect.poll(() => page.url()).toMatch(new RegExp(`/app/campaigns/${ID}$`));
  await expect(page.locator("main h1")).toHaveText(NOVEMBER);
  await expect(page.locator("main article")).toHaveCount(3);
  await page.locator("main > a", { hasText: "← Campaigns" }).click();
  await expect(title(page)).toHaveText("Campaigns");
  await expect(names(page)).toHaveText(BY_PERIOD);

  // The key is lost: the list's next read opens the key dialog, and the page stays.
  api.answer("get", "/campaigns", unauthenticated);
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(keyDialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(noKey(page)).toBeVisible();
  await expect(names(page)).toHaveText(BY_PERIOD);
  await expect(newButton(page)).toHaveCount(0);
});
