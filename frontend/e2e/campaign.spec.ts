// A campaign's page (the canvas's Campaign artboard): what it reads and
// shows, the versions of its brief, and the drafting job it follows. Its
// writes are in campaign.writes.spec.ts, what must not happen in
// campaign.guard.spec.ts, the look in campaigns.look.spec.ts.
import {
  answerCampaign,
  answerCampaigns,
  B,
  brief,
  BRIEFS,
  BY_PERIOD,
  detail,
  draftJob,
  ERRORS,
  FAILED_JOB,
  failedJob,
  ID,
  links,
  NOVEMBER,
  NOVEMBER_OBJECTIVE,
  QUEUED_JOB,
  R,
  REPORTS,
  Service,
  type BriefListed,
  type Linked,
} from "./data/campaigns";
import { answerBrief, brief as fullBrief, Service as Briefs } from "./data/briefs";
import { READER, SUBMITTER } from "./data/keys";
import { answerReport, linkedTo, report as reportDetail } from "./data/report";
import { expect, held, keyDialog, setVisible, signIn, test } from "./fixtures";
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
  down,
  head,
  limited,
  linkedSection,
  main,
  MARKUP,
  names,
  notices,
  open,
  stats,
  supersededNotice,
  title,
  unauthenticated,
  until,
  versions,
  writes,
} from "./support/campaignPage";

const OAUTH = "OAuth application abuse in mail tenants";
const KIT = "Phishing kit targets identity provider sign-in pages";
const HELPDESK = "Help-desk impersonation leads to remote tool installs";

test("the address opens the page: its regions in the order drawn, and what it asks for", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  await expect(page.locator("main > a")).toHaveText("← Campaigns");
  await expect(page.locator("main > a")).toHaveAttribute("href", "/app/campaigns");
  await expect(title(page)).toHaveText(NOVEMBER);
  await expect(head(page).locator("h1 + span")).toHaveText("active");
  await expect(head(page)).toContainText("2026-11-02 to 2026-11-27");
  await expect(head(page).locator("p")).toHaveText(`Objective · ${NOVEMBER_OBJECTIVE}`);
  await expect(button(head(page), "Edit campaign")).toBeVisible();
  await expect(stats(page)).toHaveText([
    "Linked reports3",
    "Linked behaviors9",
    "Superseded links2",
    "Brief versions3",
  ]);

  // The linked reports, newest first, each with its behaviors: current ones first.
  const linked = linkedSection(page);
  await expect(linked.locator("h2")).toHaveText("Linked reports and behaviors");
  await expect(button(linked, "Link a report")).toBeVisible();
  await expect(supersededNotice(page)).toHaveText(
    "2 linked behaviors are superseded. The report was extracted again, so these links point at the earlier extraction. Re-link them, then draft a new brief.Show only superseded",
  );
  await expect(cards(page).locator("a")).toHaveText([OAUTH, KIT, HELPDESK]);
  await expect(card(page, OAUTH).locator("a")).toHaveAttribute("href", `/app/reports/${R.oauth}`);
  await expect(card(page, OAUTH).locator("a ~ div")).toHaveText([
    "Sample Publisher One · published 2026-10-21",
    "4 behaviors linked",
  ]);
  await expect(card(page, KIT).locator("a ~ div")).toHaveText([
    "Sample Publisher Five · published 2026-10-30",
    "3 behaviors linked",
  ]);
  await expect(behaviors(card(page, OAUTH))).toHaveText([
    "Registers a multi-tenant OAuth application and sends consent links so the victim grants mail read access.T1528 · Steal Application Access Tokenlines 41–52Unlink",
    "Adds a credential to an existing service principal to keep access after the user password is reset.T1098.001 · Additional Cloud Credentialslines 77–85Unlink",
    "Reads mailboxes through the mail API with the granted application token, filtering on finance keywords.T1114.002 · Remote Email Collectionlines 96–108supersededChoose replacementUnlink",
    "Creates an inbox rule that moves replies from the finance team to a rarely viewed folder.T1564.008 · Email Hiding Ruleslines 112–119supersededChoose replacementUnlink",
  ]);
  await expect(behaviors(card(page, KIT))).toHaveCount(3);
  await expect(behaviors(card(page, HELPDESK))).toHaveCount(2);
  await expect(card(page, OAUTH).locator("> div:last-child button")).toHaveText([
    "Link more behaviors",
    "Unlink report and its behaviors",
  ]);
  for (const one of [OAUTH, KIT, HELPDESK]) {
    await expect(button(card(page, one), "Hide behaviors")).toHaveAttribute("aria-expanded", "true");
  }

  // The versions, newest first.
  const briefs = briefsSection(page);
  await expect(briefs.locator("h2")).toHaveText("Emulation briefs");
  await expect(button(briefs, "Draft a brief")).toHaveAttribute("aria-disabled", "false");
  await expect(versions(page)).toHaveText([
    "Version 3latest2026-11-09 · from 3 reports, 9 behaviorsprompt v2 · alias brief · sample-model-2026-10Open brief",
    "Version 2earlier2026-11-05 · from 2 reports, 7 behaviorsprompt v2 · alias brief · sample-model-2026-10Open brief",
    "Version 1earlier2026-11-03 · from 2 reports, 5 behaviorsprompt v1 · alias brief · sample-model-2026-09Open brief",
  ]);
  await expect(versions(page).locator("a")).toHaveText(["Open brief", "Open brief", "Open brief"]);
  await expect(versions(page).nth(0).locator("a")).toHaveAttribute("href", "/app/briefs/193");
  await expect(versions(page).nth(2).locator("a")).toHaveAttribute("href", "/app/briefs/181");
  await expect(briefs.locator("> p")).toHaveText(
    "Briefs are never overwritten. Each draft is a new version, and older versions keep the content they were drafted with.",
  );
  await expect(page.locator("main [role=alert]")).toHaveCount(0);
  // The regions in the order drawn.
  expect(
    await page
      .locator("main > *")
      .evaluateAll((parts) =>
        parts.map((part) => part.getAttribute("aria-label") ?? part.tagName),
      ),
  ).toEqual(["A", "Campaign", "DL", "DIV"]);
  expect(
    await page
      .locator("main > div > *")
      .evaluateAll((parts) => parts.map((part) => part.getAttribute("aria-labelledby"))),
  ).toEqual(["campaign-linked", "campaign-briefs"]);

  // Two requests, with nothing in their query; no job is under way, so nothing is asked again.
  expect(api.log().filter((line) => line !== "GET /keys/current")).toEqual([
    `GET /campaigns/${ID}`,
    `GET /campaigns/${ID}/briefs`,
  ]);
  expect(campaignReads(api)[0]!.query).toEqual({});
  expect(briefReads(api)[0]!.query).toEqual({});
  await page.clock.runFor(120_000);
  expect(campaignReads(api)).toHaveLength(1);
  expect(briefReads(api)).toHaveLength(1);
});

test("a campaign without an objective, without links and without briefs says so", async ({
  page,
  api,
}) => {
  await open(page, api, {
    service: new Service({
      campaign: detail({ objective: null, linked: [], status: "planned" }),
      briefs: [],
    }),
  });
  await expect(head(page).locator("p")).toHaveText("No objective written yet.");
  await expect(head(page).locator("h1 + span")).toHaveText("planned");
  await expect(stats(page)).toHaveText([
    "Linked reports0",
    "Linked behaviors0",
    "Superseded links0",
    "Brief versions0",
  ]);
  await expect(supersededNotice(page)).toHaveCount(0);
  await expect(cards(page)).toHaveCount(0);
  await expect(linkedSection(page).locator("> p")).toHaveText("No report is linked yet.");
  await expect(briefsSection(page).locator("> div:nth-of-type(2)")).toHaveText(
    "No brief has been drafted yet.",
  );
});

test("a card's behaviors are hidden and shown, by mouse and by keyboard", async ({ page, api }) => {
  await open(page, api);
  const one = card(page, KIT);
  await button(one, "Hide behaviors").click();
  await expect(behaviors(one)).toHaveCount(0);
  await expect(one.locator("button")).toHaveText(["Show behaviors"]);
  await expect(button(one, "Show behaviors")).toHaveAttribute("aria-expanded", "false");
  await expect(button(one, "Show behaviors")).toBeFocused();
  // The others stay as they were.
  await expect(behaviors(card(page, OAUTH))).toHaveCount(4);
  await page.keyboard.press("Enter");
  await expect(behaviors(one)).toHaveCount(3);
  await expect(button(one, "Hide behaviors")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(behaviors(one)).toHaveCount(0);
  expect(writes(api)).toEqual([]);
  expect(campaignReads(api)).toHaveLength(1);
});

test("'Show only superseded' shows the superseded links alone, and the reports that have one", async ({
  page,
  api,
}) => {
  await open(page, api);
  await button(card(page, OAUTH), "Hide behaviors").click();
  const toggle = supersededNotice(page).locator("button");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(toggle).toHaveText("Show all behaviors");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  // The card that has them is open, whatever it was; the others are gone.
  await expect(cards(page).locator("a")).toHaveText([OAUTH]);
  await expect(behaviors(card(page, OAUTH))).toHaveCount(2);
  await expect(behaviors(card(page, OAUTH)).locator("span", { hasText: /^superseded$/ })).toHaveCount(2);
  // The numbers are the campaign's, not the filter's.
  await expect(stats(page).nth(1)).toHaveText("Linked behaviors9");
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveText("Show only superseded");
  await expect(cards(page)).toHaveCount(3);
  // The first card is closed again, as it was left.
  await expect(behaviors(card(page, OAUTH))).toHaveCount(0);
  expect(writes(api)).toEqual([]);
});

test("a report that is not ready, a behavior with several techniques, with none, and one cited from a figure", async ({
  page,
  api,
}) => {
  const linked: Linked[] = links();
  const first = linked[0]!.behaviors[0]!;
  linked[0]!.behaviors[0] = {
    ...first,
    mappings: [first.mappings[0]!, { ...first.mappings[0]!, id: 9, attack_id: "T1566.002", name: "Spearphishing Link" }],
    sources: [
      { start_line: 41, end_line: 52, figure_id: null, figure_ordinal: null },
      { start_line: 60, end_line: 60, figure_id: null, figure_ordinal: null },
      { start_line: null, end_line: null, figure_id: 31, figure_ordinal: 2 },
    ],
  };
  linked[0]!.behaviors[1] = { ...linked[0]!.behaviors[1]!, mappings: [], sources: [] };
  linked.unshift({
    report: { ...REPORTS.token, title: null, publisher: null },
    linked_at: "2026-11-12T09:00:00Z",
    behaviors: [],
  });
  linked.push({
    report: { ...REPORTS.delegation, state: "failed", published_on: null },
    linked_at: "2026-11-12T09:00:00Z",
    behaviors: [],
  });
  await open(page, api, { service: new Service({ campaign: detail({ linked }) }) });
  const pending = card(page, `Report ${R.token}`);
  await expect(pending.locator("a ~ div")).toHaveText([
    "published 2026-11-10",
    "0 behaviors linked · still enriching, no behaviors yet",
  ]);
  await expect(pending.locator("p")).toHaveText("No behaviors linked from this report yet.");
  await expect(pending.locator("> div:last-child button")).toHaveText([
    "Link behaviors",
    "Unlink report and its behaviors",
  ]);
  await expect(card(page, "Mailbox delegation abuse").locator("a ~ div")).toHaveText([
    "Sample Publisher One",
    "0 behaviors linked · failed, no behaviors yet",
  ]);
  await expect(behaviors(card(page, OAUTH)).nth(0)).toHaveText(
    "Registers a multi-tenant OAuth application and sends consent links so the victim grants mail read access.T1528 · Steal Application Access TokenT1566.002 · Spearphishing Linklines 41–52, line 60, F2Unlink",
  );
  await expect(behaviors(card(page, OAUTH)).nth(1)).toHaveText(
    "Adds a credential to an existing service principal to keep access after the user password is reset.Unlink",
  );
  await expect(stats(page)).toHaveText([
    "Linked reports5",
    "Linked behaviors9",
    "Superseded links2",
    "Brief versions3",
  ]);
});

test("a campaign that does not exist is the whole page; a number no row can have asks for nothing", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerCampaign(api);
  answerCampaigns(api);
  await page.goto(address(99));
  await expect(page.locator("main h1")).toHaveText("Campaign 99 was not found");
  await expect(page.locator("main h1 + p")).toHaveText("Campaign not found.");
  await expect(page.locator("main a")).toHaveText(["All campaigns"]);
  // Not asked for again.
  await page.waitForTimeout(300);
  expect(campaignReads(api)).toHaveLength(1);
  await page.locator("main a").click();
  await expect(page.locator("main h1")).toHaveText("Campaigns");
  await expect(names(page)).toHaveText(BY_PERIOD);

  const before = api.log().length;
  await page.goto("/app/campaigns/9007199254740993");
  await expect(page.locator("main h1")).toHaveText("This campaign was not found");
  await expect(page.locator("main h1 + p")).toHaveText("No campaign has that number.");
  await expect(page.locator("main a")).toHaveAttribute("href", "/app/campaigns");
  await page.waitForTimeout(200);
  expect(api.log().slice(before).filter((line) => line !== "GET /keys/current")).toEqual([]);
});

test("loading; a campaign that cannot be read yet is tried again on the waits; a later failure is the notice", async ({
  page,
  api,
}) => {
  await page.clock.install({ time: new Date("2026-11-14T10:00:00Z") });
  await page.clock.pauseAt(new Date("2026-11-14T10:00:01Z"));
  await signIn(page, api);
  const service = answerCampaign(api);
  const gate = held<void>();
  let fails = true;
  api.answer("get", "/campaigns/{campaign_id}", async () => {
    await gate.promise;
    return fails ? down() : service.detail();
  });
  await page.goto(address());
  await expect(page.locator("main [role=status]")).toHaveText("Loading…");
  await expect(page.locator("main h1")).toHaveCount(0);
  gate.release();
  await expect(page.locator("main h1")).toHaveText("The page could not be loaded");
  await expect(page.locator("main h1 + p")).toHaveText(
    "The service is not available. Nothing was changed. The page tries again in 5 seconds.",
  );
  fails = false;
  await until(page, () => expect(campaignReads(api)).toHaveLength(2));
  await expect(title(page)).toHaveText(NOVEMBER);

  // The tab seen again reads both again; a failure then is the notice over what is shown.
  fails = true;
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notices(page)).toHaveText([
    /^The service is not available\. Nothing was changed\. What you see was loaded earlier\. The page tries again in \d seconds?\.Try again now$/,
  ]);
  await expect(cards(page)).toHaveCount(3);
  await expect.poll(() => briefReads(api).length).toBe(2);
  fails = false;
  await notices(page).getByRole("button", { name: "Try again now" }).click();
  await expect(notices(page)).toHaveCount(0);
});

test("the versions: loading, a failure in their place with its retry, and under the notice once they are shown", async ({
  page,
  api,
}) => {
  await page.clock.install({ time: new Date("2026-11-14T10:00:00Z") });
  await page.clock.pauseAt(new Date("2026-11-14T10:00:01Z"));
  await signIn(page, api);
  answerCampaign(api);
  const gate = held<void>();
  let answer: () => unknown = down;
  api.answer("get", "/campaigns/{campaign_id}/briefs", async () => {
    await gate.promise;
    return answer() as BriefListed[];
  });
  await page.goto(address());
  await expect(title(page)).toHaveText(NOVEMBER);
  const panel = briefsSection(page).locator("> div:nth-of-type(2)");
  await expect(panel).toHaveText("Loading the briefs…");
  // The rest of the page is there, with the campaign's own count of versions.
  await expect(cards(page)).toHaveCount(3);
  await expect(stats(page).nth(3)).toHaveText("Brief versions3");
  gate.release();
  await expect(panel).toHaveText(
    /^The page could not be loaded The service is not available\. Nothing was changed\. The page tries again in \d seconds?\.Try again now$|^The service is not available\. Nothing was changed\. The page tries again in \d seconds?\.Try again now$/,
  );
  await expect(notices(page)).toHaveCount(0);
  answer = () => BRIEFS;
  await panel.getByRole("button", { name: "Try again now" }).click();
  await expect(versions(page)).toHaveCount(3);

  // A refusal for good is said in the service's words.
  answer = () => limited(90);
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notices(page)).toHaveText([/^Too many requests\./]);
  await expect(versions(page)).toHaveCount(3);
});

for (const [setting, code, advice] of [
  [
    "model declined",
    "model_refused",
    "A provider safeguard can block a drafting request. The job is not tried again by itself.",
  ],
  ["indicator rule", "brief_indicator", "Three attempts were made. Nothing of the drafts was kept."],
  ["links changed", "brief_links_changed", "A report or behavior was unlinked while the job ran."],
] as const) {
  test(`a failed draft: ${setting}`, async ({ page, api }) => {
    await open(page, api, {
      timed: true,
      service: new Service({ campaign: detail({ latest_draft_job: failedJob(code) }) }),
    });
    const sentence = ERRORS[code].slice(code.length + 2);
    await expect(versions(page)).toHaveCount(4);
    const row = versions(page).nth(0);
    await expect(row).toHaveText(
      `Version 4draft failedJob #${FAILED_JOB} failed${code}${sentence}${advice}Retry the jobOpen the job`,
    );
    // Each on its own line, in the order drawn.
    await expect(row.locator("> div")).toHaveText([
      "Version 4draft failed",
      `Job #${FAILED_JOB} failed`,
      code,
      `${sentence}${advice}Retry the jobOpen the job`,
    ]);
    await expect(row.locator("a")).toHaveAttribute("href", `/app/jobs?job=${FAILED_JOB}`);
    await expect(stats(page).nth(3)).toHaveText("Brief versions3 + 1 draft failed");
    // The version before it is still the latest, and another draft can be started.
    await expect(versions(page).nth(1)).toContainText("Version 3latest");
    await expect(button(briefsSection(page), "Draft a brief")).toHaveAttribute(
      "aria-disabled",
      "false",
    );
    await expect(briefsSection(page).locator("> p[role=status]")).toHaveCount(0);
    // A job that has ended is not followed.
    await page.clock.runFor(60_000);
    expect(campaignReads(api)).toHaveLength(1);
  });
}

test("a failed draft of another code, a cancelled one, and one with no error have no advice", async ({
  page,
  api,
}) => {
  const service = await open(page, api, {
    service: new Service({
      campaign: detail({
        latest_draft_job: draftJob("failed", {
          error: `timeout: The job ran past its time limit and was stopped. ${MARKUP}`,
        }),
      }),
    }),
  });
  await expect(versions(page).nth(0).locator("> div")).toHaveText([
    "Version 4draft failed",
    `Job #${FAILED_JOB} failed`,
    "timeout",
    `The job ran past its time limit and was stopped. ${MARKUP}Retry the jobOpen the job`,
  ]);
  await expect(versions(page).nth(0).locator("img, strong, a[href^='javascript']")).toHaveCount(0);

  service.campaign.latest_draft_job = draftJob("cancelled", { id: 440 });
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(versions(page).nth(0).locator("> div")).toHaveText([
    "Version 4draft cancelled",
    "Job #440 was cancelled",
    "Retry the jobOpen the job",
  ]);
  await expect(stats(page).nth(3)).toHaveText("Brief versions3 + 1 draft cancelled");

  service.campaign.latest_draft_job = draftJob("failed", { error: null });
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(versions(page).nth(0).locator("> div")).toHaveText([
    "Version 4draft failed",
    `Job #${FAILED_JOB} failed`,
    "Retry the jobOpen the job",
  ]);

  // A job that succeeded is its version, and no row of its own.
  service.campaign.latest_draft_job = draftJob("succeeded", { id: 403 });
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(versions(page)).toHaveCount(3);
  await expect(stats(page).nth(3)).toHaveText("Brief versions3");
});

test("a queued draft: its row, the number, the greyed button with its line, and the campaign asked for every 5 seconds", async ({
  page,
  api,
}) => {
  const service = await open(page, api, {
    timed: true,
    service: new Service({ campaign: detail({ latest_draft_job: draftJob("queued") }) }),
  });
  await expect(versions(page).nth(0).locator("> div")).toHaveText([
    "Version 4drafting",
    "Queued",
    `job #${QUEUED_JOB} queued`,
  ]);
  await expect(versions(page).nth(0).locator("a, button")).toHaveCount(0);
  await expect(stats(page).nth(3)).toHaveText("Brief versions3 + 1 drafting");
  const draft = button(briefsSection(page), "Draft a brief");
  await expect(draft).toHaveAttribute("aria-disabled", "true");
  await expect(briefsSection(page).locator("> p[role=status]")).toHaveText(
    "A draft is queued or running for this campaign. Another can be started when it has ended.",
  );
  // Pressed, it opens nothing.
  await draft.click({ force: true });
  await draft.focus();
  await page.keyboard.press("Enter");
  await page.clock.runFor(500);
  await expect(page.locator("[role=dialog]")).toHaveCount(0);

  // Every 5 seconds, and not sooner; the versions are not asked for meanwhile.
  expect(campaignReads(api)).toHaveLength(1);
  await page.clock.runFor(4000);
  expect(campaignReads(api)).toHaveLength(1);
  await until(page, () => expect(campaignReads(api)).toHaveLength(2));
  await until(page, () => expect(campaignReads(api)).toHaveLength(3));
  expect(briefReads(api)).toHaveLength(1);

  // Running, and then waiting to be tried again: the row says so.
  service.job("running");
  await until(page, () =>
    expect(versions(page).nth(0).locator("> div")).toHaveText([
      "Version 4drafting",
      "Running",
      `job #${QUEUED_JOB} running`,
    ], { timeout: 250 }),
  );
  service.job("queued", "rate_limited: A provider asked for requests to slow down.");
  await until(page, () =>
    expect(versions(page).nth(0).locator("> div")).toHaveText([
      "Version 4drafting",
      "Waiting to be tried again",
      `job #${QUEUED_JOB} queued`,
    ], { timeout: 250 }),
  );
  expect(writes(api)).toEqual([]);
});

test("a finished draft is followed to the new brief: the versions are read again, the new one is the latest, and its link opens the brief's address", async ({
  page,
  api,
}) => {
  const service = await open(page, api, {
    timed: true,
    service: new Service({ campaign: detail({ latest_draft_job: draftJob("running") }) }),
  });
  await expect(versions(page).nth(0)).toContainText("Version 4drafting");
  await until(page, () => expect(campaignReads(api)).toHaveLength(2));
  expect(briefReads(api)).toHaveLength(1);

  // The job succeeds: the service has version 4.
  service.job("succeeded");
  await until(page, () => expect(briefReads(api)).toHaveLength(2));
  await expect(versions(page)).toHaveText([
    "Version 4latest2026-11-14 · from 3 reports, 9 behaviorsprompt v2 · alias brief · sample-model-2026-10Open brief",
    /^Version 3earlier/,
    /^Version 2earlier/,
    /^Version 1earlier/,
  ]);
  await expect(stats(page).nth(3)).toHaveText("Brief versions4");
  await expect(button(briefsSection(page), "Draft a brief")).toHaveAttribute("aria-disabled", "false");
  await expect(briefsSection(page).locator("> p[role=status]")).toHaveCount(0);
  // The work has ended: nothing is asked again, and the versions were asked for once more, not twice.
  const asked = campaignReads(api).length;
  await page.clock.runFor(60_000);
  expect(campaignReads(api)).toHaveLength(asked);
  expect(briefReads(api)).toHaveLength(2);
  expect(writes(api)).toEqual([]);

  // The new version's link leads to the brief.
  const link = versions(page).nth(0).locator("a");
  await expect(link).toHaveAttribute("href", "/app/briefs/204");
  // The brief's page reads the new version.
  answerBrief(api, new Briefs([fullBrief({ ...service.briefs[0]!, latest: true })]));
  await link.click();
  await expect.poll(() => page.url()).toMatch(/\/app\/briefs\/204$/);
  await expect(page.locator("main h1")).toHaveText("Emulation brief · version 4");
  await expect(page.locator("main h1 + span")).toHaveText("latest");
  await expect(page.locator("main > a").first()).toHaveText(`← ${NOVEMBER}`);
  await expect(page.locator('main section[aria-labelledby="bf-beh"] ol > li')).toHaveCount(9);
  expect(api.calls("get", "/briefs/{brief_id}").map((call) => call.path)).toEqual(["/briefs/204"]);
});

test("a draft that fails while it is followed: the failed row, and the versions are read again", async ({
  page,
  api,
}) => {
  const service = await open(page, api, {
    timed: true,
    service: new Service({ campaign: detail({ latest_draft_job: draftJob("queued") }) }),
  });
  await until(page, () => expect(campaignReads(api)).toHaveLength(2));
  service.job("failed", ERRORS.brief_indicator);
  await until(page, () => expect(briefReads(api)).toHaveLength(2));
  await expect(versions(page).nth(0).locator("> div").first()).toHaveText("Version 4draft failed");
  await expect(versions(page).nth(0)).toContainText(
    "Three attempts were made. Nothing of the drafts was kept.",
  );
  await expect(versions(page)).toHaveCount(4);
  await expect(button(briefsSection(page), "Draft a brief")).toHaveAttribute("aria-disabled", "false");
  const asked = campaignReads(api).length;
  await page.clock.runFor(60_000);
  expect(campaignReads(api)).toHaveLength(asked);
});

test("a report's title opens the report, and '← Campaigns' the list, by keyboard", async ({
  page,
  api,
}) => {
  await open(page, api);
  answerReport(api, { report: reportDetail({ id: R.kit, title: KIT }) });
  answerCampaigns(api);
  await card(page, KIT).locator("a").click();
  await expect.poll(() => page.url()).toMatch(new RegExp(`/app/reports/${R.kit}$`));
  await expect(page.locator("main h1")).toHaveText(KIT);
  await page.goBack();
  await expect(title(page)).toHaveText(NOVEMBER);
  await page.locator("main > a").focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.url()).toMatch(/\/app\/campaigns$/);
  await expect(page.locator("main h1")).toHaveText("Campaigns");
  await expect(names(page)).toHaveText(BY_PERIOD);
});

test("the ways to the page: a report's details panel, its campaigns dialog, and the dialog's way to Campaigns", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerCampaign(api);
  answerCampaigns(api);
  answerReport(api, {
    report: reportDetail({ campaigns: [{ ...linkedTo(6), id: ID, name: NOVEMBER, status: "active" }] }),
  });
  const reportAddress = `/app/reports/${reportDetail().id}`;
  await page.goto(`${reportAddress}?panel=details`);
  const panel = page.getByRole("dialog", { name: "Report details" });
  await panel.getByRole("link", { name: NOVEMBER }).click();
  await expect.poll(() => page.url()).toMatch(new RegExp(`/app/campaigns/${ID}$`));
  await expect(title(page)).toHaveText(NOVEMBER);
  await expect(cards(page)).toHaveCount(3);

  // The campaigns dialog: the linked campaign's name.
  await page.goto(reportAddress);
  await main(page).getByRole("button", { name: "Campaigns · 1" }).click();
  const box = page.getByRole("dialog", { name: "Campaigns for this report" });
  await box.getByRole("link", { name: NOVEMBER }).click();
  await expect.poll(() => page.url()).toMatch(new RegExp(`/app/campaigns/${ID}$`));
  await expect(title(page)).toHaveText(NOVEMBER);
  await expect(versions(page)).toHaveCount(3);

  // And its way to the list, where a campaign is made.
  await page.goto(reportAddress);
  await main(page).getByRole("button", { name: "Campaigns · 1" }).click();
  await box.getByRole("link", { name: "Create a campaign on the Campaigns page" }).click();
  await expect.poll(() => page.url()).toMatch(/\/app\/campaigns$/);
  await expect(page.locator("main h1")).toHaveText("Campaigns");
  await expect(names(page)).toHaveText(BY_PERIOD);
  await expect(page.locator("main button", { hasText: "New campaign" })).toBeVisible();
});

for (const who of [READER, SUBMITTER]) {
  test(`a ${who.role} reads everything and is offered nothing that writes`, async ({ page, api }) => {
    await open(page, api, {
      who,
      service: new Service({ campaign: detail({ latest_draft_job: failedJob("model_refused") }) }),
    });
    await expect(title(page)).toHaveText(NOVEMBER);
    await expect(stats(page)).toHaveCount(4);
    await expect(cards(page)).toHaveCount(3);
    await expect(behaviors(card(page, OAUTH))).toHaveCount(4);
    await expect(versions(page)).toHaveCount(4);
    // What is left: the superseded filter and each card's toggle.
    await expect(main(page).locator("button")).toHaveText([
      "Show only superseded",
      "Hide behaviors",
      "Hide behaviors",
      "Hide behaviors",
    ]);
    // The failed draft is said; its two controls are the operator's (Jobs is theirs).
    await expect(versions(page).nth(0)).toHaveText(
      `Version 4draft failedJob #${FAILED_JOB} failedmodel_refusedThe model declined to answer.A provider safeguard can block a drafting request. The job is not tried again by itself.`,
    );
    await expect(versions(page).locator("a")).toHaveText(["Open brief", "Open brief", "Open brief"]);
    await expect(behavior(page, "Reads mailboxes through the mail API with the granted").locator("button")).toHaveCount(0);
    await supersededNotice(page).locator("button").click();
    await expect(cards(page)).toHaveCount(1);
    expect(writes(api)).toEqual([]);
  });
}

test("a reader sees a draft under way, and its line, without the button", async ({ page, api }) => {
  await open(page, api, {
    who: READER,
    service: new Service({ campaign: detail({ latest_draft_job: draftJob("running") }) }),
  });
  await expect(versions(page).nth(0)).toHaveText(`Version 4draftingRunningjob #${QUEUED_JOB} running`);
  await expect(briefsSection(page).locator("> p[role=status]")).toHaveText(
    "A draft is queued or running for this campaign. Another can be started when it has ended.",
  );
  await expect(briefsSection(page).locator("button")).toHaveCount(0);
});

test("the key lost while the page is shown: the key dialog, the page stays, and what writes is gone", async ({
  page,
  api,
}) => {
  await open(page, api);
  api.answer("get", "/campaigns/{campaign_id}", unauthenticated);
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(keyDialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(title(page)).toHaveText(NOVEMBER);
  await expect(cards(page)).toHaveCount(3);
  await expect(versions(page)).toHaveCount(3);
  await expect(main(page).locator("button")).toHaveText([
    "Show only superseded",
    "Hide behaviors",
    "Hide behaviors",
    "Hide behaviors",
  ]);
  // Nothing is asked without a key.
  const before = api.log().length;
  await setVisible(page, false);
  await setVisible(page, true);
  await page.waitForTimeout(300);
  expect(api.log().slice(before)).toEqual([]);
});

test("a name, an objective, a title, a statement, a technique and a model's name with markup show as text", async ({
  page,
  api,
}) => {
  const linked = links();
  linked[0]!.report = { ...linked[0]!.report, title: `Title ${MARKUP}`, publisher: `Publisher ${MARKUP}` };
  const first = linked[0]!.behaviors[0]!;
  linked[0]!.behaviors[0] = {
    ...first,
    statement: `Statement ${MARKUP}`,
    mappings: [{ ...first.mappings[0]!, name: `Technique ${MARKUP}` }],
  };
  await open(page, api, {
    service: new Service({
      campaign: detail({ name: `Name ${MARKUP}`, objective: `Objective ${MARKUP}`, linked }),
      briefs: [brief(193, 3, { model_id: `model ${MARKUP}`, prompt_version: `v ${MARKUP}` })],
    }),
  });
  await expect(title(page)).toHaveText(`Name ${MARKUP}`);
  await expect(head(page).locator("p")).toHaveText(`Objective · Objective ${MARKUP}`);
  await expect(cards(page).nth(0).locator("a")).toHaveText(`Title ${MARKUP}`);
  await expect(cards(page).nth(0)).toContainText(`Publisher ${MARKUP} · published`);
  await expect(behaviors(cards(page).nth(0)).nth(0)).toContainText(
    `Statement ${MARKUP}T1528 · Technique ${MARKUP}`,
  );
  await expect(versions(page).nth(0)).toContainText(`prompt v ${MARKUP} · alias brief · model ${MARKUP}`);
  await expect(main(page).locator("img, strong:not(section strong), a[href^='javascript']")).toHaveCount(0);
  // The links are the page's own: the way back, the report titles, the brief.
  await expect(main(page).locator("a")).toHaveCount(5);
  expect(B.b1).toBe(first.id);
});

test("the page by keyboard: Tab goes through its controls in the order drawn", async ({ page, api }) => {
  await open(page, api, {
    service: new Service({
      campaign: detail({ linked: [links()[0]!], latest_draft_job: failedJob("model_refused") }),
      briefs: [BRIEFS[0]!],
    }),
  });
  await page.locator("main > a").focus();
  const seen: string[] = [];
  for (let step = 0; step < 14; step += 1) {
    await page.keyboard.press("Tab");
    seen.push(
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.textContent ?? ""),
    );
  }
  expect(seen).toEqual([
    "Edit campaign",
    "Link a report",
    "Show only superseded",
    "OAuth application abuse in mail tenants",
    "Hide behaviors",
    "Unlink",
    "Unlink",
    "Choose replacement",
    "Unlink",
    "Choose replacement",
    "Unlink",
    "Link more behaviors",
    "Unlink report and its behaviors",
    "Draft a brief",
  ]);
  await page.keyboard.press("Tab");
  await expect(button(briefsSection(page), "Retry the job")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(versions(page).nth(0).locator("a")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(versions(page).nth(1).locator("a")).toBeFocused();
});
