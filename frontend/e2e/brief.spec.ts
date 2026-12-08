// A brief's page (the canvas's Brief artboard): what it reads and shows,
// the lines its behaviors cite, its links, the three roles and untrusted
// text. Its tags are in brief.tags.spec.ts, the copy and the download in
// brief.export.spec.ts, the look in brief.look.spec.ts.
import {
  B,
  brief,
  BRIEFS,
  CAMPAIGN,
  deletedBrief,
  EARLIER,
  earlierBrief,
  ID,
  NOTICE,
  NOVEMBER,
  OBJECTIVE,
  QUOTE,
  R,
  reference,
  Service,
  step,
  type Brief,
} from "./data/briefs";
import { answerCampaign, answerCampaigns, BY_PERIOD } from "./data/campaigns";
import { READER, SUBMITTER } from "./data/keys";
import { answerReport, report as reportDetail } from "./data/report";
import { expect, held, keyDialog, setVisible, signIn, test } from "./fixtures";
import {
  action,
  actions,
  addTag,
  address,
  back,
  briefReads,
  citeButton,
  deleted,
  down,
  head,
  limited,
  main,
  MARKUP,
  meta,
  note,
  notFound,
  notices,
  open,
  outline,
  section,
  sourceReads,
  sources,
  stepCard,
  steps,
  superseded,
  tagButtons,
  title,
  unauthenticated,
  until,
  versionReads,
  writes,
} from "./support/briefPage";
import { answerBrief } from "./data/briefs";

const KIT = "Phishing kit targets identity provider sign-in pages";
const OAUTH = "OAuth application abuse in mail tenants";
const HELPDESK = "Help-desk impersonation leads to remote tool installs";

test("the address opens the page: its regions in the order drawn, and what it asks for", async ({
  page,
  api,
}) => {
  await open(page, api);

  await expect(back(page)).toHaveText(`← ${NOVEMBER}`);
  await expect(back(page)).toHaveAttribute("href", `/app/campaigns/${CAMPAIGN}`);
  await expect(title(page)).toHaveText("Emulation brief · version 3");
  await expect(head(page).locator("h1 + span")).toHaveText("latest");
  await expect(head(page).locator("h1").locator("xpath=../following-sibling::div[1]")).toHaveText(
    "Drafted 2026-11-09 from 3 reports and 9 behaviors. Read only: to change it, re-link on the campaign and draft a new version.",
  );
  await expect(tagButtons(page)).toHaveText(["priority:high", "status:reviewed"]);
  await expect(tagButtons(page).nth(0)).toHaveAttribute("aria-label", "Briefs tagged priority:high");
  await expect(tagButtons(page).nth(0)).toHaveAttribute("aria-expanded", "false");
  await expect(addTag(page)).toBeVisible();
  await expect(actions(page).locator("a, button")).toHaveText([
    "← Version 2",
    "All versions",
    "Copy as Markdown",
    "Download .md",
  ]);
  await expect(action(page, "← Version 2")).toHaveAttribute("href", `/app/briefs/${EARLIER}`);
  await expect(action(page, "All versions")).toHaveAttribute("href", `/app/campaigns/${CAMPAIGN}`);

  await expect(note(page)).toHaveText(NOTICE);
  await expect(superseded(page)).toHaveText(
    "2 references are superseded. Their report was extracted again after this brief was drafted. The brief keeps its original content; the affected steps are marked below.Re-link on the campaign",
  );
  await expect(superseded(page).locator("a")).toHaveAttribute("href", `/app/campaigns/${CAMPAIGN}`);
  await expect(deleted(page)).toHaveCount(0);

  // The regions of the page, in the order drawn.
  await expect(main(page).locator("> *")).toHaveCount(5);
  await expect(main(page).locator("h2")).toHaveText([
    "Objective",
    "Actors and tools in scope",
    "Behaviors, in order",
    "Platforms",
    "Uncertainties",
    "Could not be reproduced",
    "Drafted from",
    "How it was drafted",
  ]);
  await expect(section(page, "obj").locator("p")).toHaveText(OBJECTIVE);
  await expect(section(page, "scope").locator("> div")).toHaveText([
    "ActorsCluster Amber",
    "ToolsEvilginxScreenConnect",
  ]);

  await expect(steps(page)).toHaveCount(9);
  await expect(stepCard(page, 1)).toHaveText(
    "01Send a link to a reverse-proxy sign-in page and capture the session cookie after MFA." +
      "Stand up the proxy in front of the lab identity provider. The victim completes the real sign-in, including MFA, and the proxy keeps the session cookie." +
      "B2 · Sends a link to a reverse-proxy sign-in page that relays the session and captures the session cookie after MFA." +
      "T1557 · Adversary-in-the-Middle" +
      `Show cited lines · ${KIT} · lines 30–44`,
  );
  await expect(stepCard(page, 1).locator("> span")).toHaveAttribute("aria-hidden", "true");
  // A suggested action; a superseded behavior, whose number is no link.
  await expect(stepCard(page, 4)).toContainText("suggested action · A-1890 OAuth consent grant");
  await expect(stepCard(page, 6)).toHaveText(
    "06Read mailboxes through the mail API with the application token, filtering on finance keywords." +
      "Use the refresh token to call the mail API and search for invoice, payment and remittance. Record the query strings used." +
      "B3 · Reads mailboxes through the mail API with the granted application token, filtering on finance keywords." +
      "T1114.002 · Remote Email Collection" +
      "superseded" +
      `Show cited lines · ${OAUTH} · lines 96–108`,
  );
  await expect(stepCard(page, 6).locator("a")).toHaveCount(0);
  await expect(stepCard(page, 1).locator("a")).toHaveAttribute(
    "href",
    `/app/reports/${R.kit}?behavior=${B.b5}`,
  );
  await expect(steps(page).filter({ hasText: "superseded" })).toHaveCount(2);

  await expect(section(page, "plat").locator("span")).toHaveText([
    "Identity Provider",
    "Office Suite",
    "Windows",
  ]);
  await expect(section(page, "unc").locator("li")).toHaveCount(3);
  await expect(section(page, "not").locator("> div > div")).toHaveText([
    "The exact phishing kit configurationWhy · The report describes its behavior but does not include the configuration, and hosting details are network indicators that a brief does not carry.",
    "The help-desk call scriptWhy · Only summarized in the report; no wording is quoted, so the pretext has to be written for the exercise.",
  ]);

  await expect(outline(page)).toHaveText([
    "Objective",
    "Actors and tools in scope",
    "Behaviors, in order · 9",
    "Platforms · 3",
    "Uncertainties · 3",
    "Could not be reproduced · 2",
  ]);
  await expect(sources(page)).toHaveText([
    `${HELPDESK}2 behaviors`,
    `${KIT}3 behaviors`,
    `${OAUTH}4 behaviors · 2 superseded since drafting`,
  ]);
  await expect(sources(page).nth(2).locator("a")).toHaveAttribute("href", `/app/reports/${R.oauth}`);
  await expect(meta(page).locator("dl > div")).toHaveText([
    "Brief ID193",
    "Promptv2",
    "Model aliasbrief",
    "Model IDsample-model-2026-10",
    "Drafting job#593",
    "FetchGET /briefs/193",
  ]);
  await expect(meta(page).locator("a")).toHaveText("Open the drafting job");
  await expect(meta(page).locator("a")).toHaveAttribute("href", "/app/jobs?job=593");

  // What was asked for, and nothing else: the page does not poll.
  await expect.poll(() => api.log()).toEqual([
    "GET /keys/current",
    `GET /briefs/${ID}`,
    `GET /campaigns/${CAMPAIGN}/briefs`,
  ]);
  expect(briefReads(api)[0]!.query).toEqual({});
  expect(versionReads(api)[0]!.query).toEqual({});
});

test("the page does not poll; it reads again when the tab is seen again", async ({ page, api }) => {
  await open(page, api, { timed: true });
  await expect.poll(() => versionReads(api).length).toBe(1);
  await page.clock.runFor(120_000);
  expect(briefReads(api)).toHaveLength(1);
  expect(versionReads(api)).toHaveLength(1);
  await setVisible(page, false);
  await setVisible(page, true);
  await expect.poll(() => briefReads(api).length).toBe(2);
  await expect.poll(() => versionReads(api).length).toBe(2);
  expect(writes(api)).toEqual([]);
});

test("a deleted source report: the notice, the source marked, and the behaviors that went with it", async ({
  page,
  api,
}) => {
  await open(page, api, { service: new Service([deletedBrief()]) });
  await expect(deleted(page)).toHaveText(
    '1 source report was deleted. The brief keeps its original content. Its 2 behaviors from that report can no longer be opened. The report is marked under "Drafted from".',
  );
  await expect(main(page).locator("> *")).toHaveCount(6);
  await expect(superseded(page)).toBeVisible();
  await expect(sources(page).nth(0)).toHaveText(
    `${HELPDESK}2 behaviors · report deleted, references lost`,
  );
  await expect(sources(page).nth(0).locator("a")).toHaveCount(0);
  await expect(sources(page).nth(0).locator("div").nth(1)).toHaveCSS("color", "rgb(255, 154, 143)");
  await expect(sources(page).nth(2).locator("div")).toHaveCSS("color", "rgb(246, 189, 107)");
  // The two steps keep what the model wrote; the behavior is said to be gone.
  await expect(stepCard(page, 8)).toHaveText(
    "08Install a commercial remote management agent through a signed installer that the user launches." +
      "Phone the user as the help desk and have them run the signed installer. Confirm the agent service is created and survives a reboot." +
      `Behavior ${B.b8} of report ${R.helpdesk} was deleted with its report.`,
  );
  await expect(stepCard(page, 8).locator("button, a")).toHaveCount(0);
  await expect(stepCard(page, 9)).toContainText(
    `Behavior ${B.b9} of report ${R.helpdesk} was deleted with its report.`,
  );
});

test("an earlier version, a first version, and a brief with nothing in its lists", async ({ page, api }) => {
  const first: Brief = brief({
    ...BRIEFS[2]!,
    latest: false,
    job_id: null,
    tags: [],
    content: {
      objective: "  ",
      actors: [],
      tools: [],
      steps: [],
      platforms: [],
      uncertainties: [],
      not_reproduced: [],
    },
    source_reports: [],
    referenced_behaviors: [],
    sources: 0,
    behaviors: 1,
  });
  await open(page, api, {
    service: new Service([brief(), earlierBrief(), first]),
    address: address(EARLIER),
  });
  await expect(title(page)).toHaveText("Emulation brief · version 2");
  await expect(head(page).locator("h1 + span")).toHaveText("earlier");
  await expect(action(page, "← Version 1")).toHaveAttribute("href", `/app/briefs/${first.id}`);
  await expect(superseded(page)).toHaveCount(0);
  await expect(deleted(page)).toHaveCount(0);
  await expect(tagButtons(page)).toHaveText(["priority:high"]);
  await expect(steps(page)).toHaveCount(5);

  // The version before it, by its link: the first has none before it.
  await action(page, "← Version 1").click();
  await expect(title(page)).toHaveText("Emulation brief · version 1");
  await expect.poll(() => versionReads(api).length).toBe(2);
  await expect(actions(page).locator("a, button")).toHaveText([
    "All versions",
    "Copy as Markdown",
    "Download .md",
  ]);
  await expect(head(page).locator("h1").locator("xpath=../following-sibling::div[1]")).toHaveText(
    /^Drafted 2026-11-03 from 0 reports and 1 behavior\. /,
  );
  await expect(tagButtons(page)).toHaveCount(0);
  for (const id of ["obj", "beh", "plat", "unc", "not"] as const) {
    await expect(section(page, id).locator("p")).toHaveText("None.");
  }
  await expect(section(page, "scope").locator("> div")).toHaveText(["ActorsNone.", "ToolsNone."]);
  await expect(page.locator('main section[aria-labelledby="bf-src"] p')).toHaveText("None.");
  await expect(outline(page)).toHaveText([
    "Objective",
    "Actors and tools in scope",
    "Behaviors, in order · 0",
    "Platforms · 0",
    "Uncertainties · 0",
    "Could not be reproduced · 0",
  ]);
  await expect(meta(page).locator("dl > div").nth(4)).toHaveText("Drafting jobnot recorded");
  await expect(meta(page).locator("a")).toHaveCount(0);
});

test("a step of several behaviors, a behavior with no technique, a verified one, several ranges and a figure, and one the brief has no reference for", async ({
  page,
  api,
}) => {
  const one = brief();
  const plain = reference(B.b5, R.kit);
  plain.behavior!.mappings = [];
  plain.behavior!.verified = true;
  plain.behavior!.sources = [
    { start_line: 30, end_line: 44, figure_id: null, figure_ordinal: null },
    { start_line: 50, end_line: 50, figure_id: null, figure_ordinal: null },
    { start_line: null, end_line: null, figure_id: 77, figure_ordinal: 3 },
  ];
  const figureOnly = reference(B.b6, R.kit);
  figureOnly.behavior!.sources = [{ start_line: null, end_line: null, figure_id: 78, figure_ordinal: 4 }];
  const uncited = reference(B.b7, R.kit);
  uncited.behavior!.sources = [];
  one.referenced_behaviors = [plain, figureOnly, uncited, reference(B.b3, R.oauth)];
  one.source_reports = [
    { report_id: R.kit, title: null, deleted: false },
    { report_id: R.oauth, title: OAUTH, deleted: false },
  ];
  one.content.steps = [
    step("One step, five behaviors", [B.b5, B.b6, B.b7, B.b3, 9999], "Do all of it.\n  Then stop.", {
      actions: [
        { external_id: "A-1", name: "First" },
        { external_id: "A-2", name: "Second" },
      ],
    }),
  ];
  await open(page, api, { service: new Service([one]) });
  const card = stepCard(page, 1);
  await expect(card).toHaveText(
    "01One step, five behaviors" +
      "Do all of it.\n  Then stop." +
      "suggested action · A-1 Firstsuggested action · A-2 Second" +
      "B2 · Sends a link to a reverse-proxy sign-in page that relays the session and captures the session cookie after MFA." +
      "verified" +
      `Show cited lines · Report ${R.kit} · lines 30–44, line 50, F3` +
      "B3 · Replays the captured session cookie from its own host to open the mail web client." +
      "T1550.004 · Web Session Cookie" +
      `Show cited lines · Report ${R.kit} · F4` +
      "B4 · Registers a new authenticator device on the compromised account." +
      "T1098.005 · Device Registration" +
      "B3 · Reads mailboxes through the mail API with the granted application token, filtering on finance keywords." +
      "T1114.002 · Remote Email Collection" +
      "superseded" +
      `Show cited lines · ${OAUTH} · lines 96–108` +
      "Behavior 9999 is not among this brief's references.",
    { useInnerText: false },
  );
  // The procedure keeps its line break.
  await expect(card.locator("> div > div").nth(1)).toHaveCSS("white-space", "pre-wrap");
  // A source with no title is named by its number, and is still a link.
  await expect(sources(page).nth(0)).toHaveText(`Report ${R.kit}3 behaviors`);
  await expect(sources(page).nth(0).locator("a")).toHaveAttribute("href", `/app/reports/${R.kit}`);

  // Two ranges and a figure: a request for each range, a link for each.
  await citeButton(card).nth(0).click();
  await expect.poll(() => sourceReads(api).map((call) => [call.path, call.query])).toEqual([
    [`/reports/${R.kit}/source`, { lines: ["30-44"] }],
    [`/reports/${R.kit}/source`, { lines: ["50"] }],
  ]);
  await expect(card.locator("a", { hasText: "Open" })).toHaveText([
    "Open lines 30–44 in the report text",
    "Open line 50 in the report text",
    "Open figure F3",
  ]);
  await expect(card.locator("a", { hasText: "Open line 50" })).toHaveAttribute(
    "href",
    `/app/reports/${R.kit}/text?lines=50`,
  );
  await expect(card.locator("a", { hasText: "Open figure F3" })).toHaveAttribute(
    "href",
    `/app/reports/${R.kit}/figures?figure=3`,
  );
  // A figure alone: its link, and no request.
  await citeButton(card).nth(1).click();
  await expect(card.locator("a", { hasText: "Open figure F4" })).toBeVisible();
  await page.waitForTimeout(200);
  expect(sourceReads(api)).toHaveLength(2);
});

test("'Show cited lines' reads the lines once and shows them, by mouse and by keyboard; hidden and shown again they are not asked for again", async ({
  page,
  api,
}) => {
  await open(page, api);
  const card = stepCard(page, 1);
  const toggle = citeButton(card);
  expect(sourceReads(api)).toHaveLength(0);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(toggle).toHaveText(`Hide cited lines · ${KIT} · lines 30–44`);
  // The lines as text, without their numbers, with their line breaks.
  await expect(card.locator("button + div > div > div").first()).toHaveText(QUOTE(B.b5), {
    useInnerText: true,
  });
  await expect(card.locator("a", { hasText: "Open in the report text" })).toHaveAttribute(
    "href",
    `/app/reports/${R.kit}/text?lines=30-44`,
  );
  expect(sourceReads(api).map((call) => [call.method, call.path, call.query])).toEqual([
    ["get", `/reports/${R.kit}/source`, { lines: ["30-44"] }],
  ]);

  // Space hides, Enter shows; the focus stays on the button.
  await toggle.focus();
  await page.keyboard.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toHaveText(`Show cited lines · ${KIT} · lines 30–44`);
  await expect(card.locator("a", { hasText: "Open in the report text" })).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(card.getByText("The kit relays every request")).toBeVisible();
  await expect(toggle).toBeFocused();
  // Another step's lines are its own.
  await citeButton(stepCard(page, 9)).click();
  await expect(stepCard(page, 9).locator("button + div > div > div").first()).toHaveText(QUOTE(B.b9), {
    useInnerText: true,
  });
  // The tab seen again reads the brief, not the lines: the text is frozen.
  await setVisible(page, false);
  await setVisible(page, true);
  await expect.poll(() => briefReads(api).length).toBe(2);
  expect(sourceReads(api).map((call) => call.query)).toEqual([{ lines: ["30-44"] }, { lines: ["49-57"] }]);
});

test("cited lines: loading, a failure in their place that is tried again on the waits, and a refusal in the service's words", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true });
  void service;
  const gate = held<void>();
  let answer: "down" | "ok" | "conflict" = "down";
  api.answer("get", "/reports/{report_id}/source", async (call) => {
    await gate.promise;
    if (answer === "down") return down();
    if (answer === "conflict") return notFound("Report");
    return { report_id: R.kit, line_count: 140, start_line: 30, end_line: 44, text: `L000030: ${MARKUP}` } as never;
    void call;
  });
  const card = stepCard(page, 1);
  await citeButton(card).click();
  await expect(card.locator("[role=status]")).toHaveText("Loading the cited lines…");
  gate.release();
  await expect(card.locator("[role=status]")).toHaveText(
    /^The service is not available\. Nothing was changed\. The page tries again in 5 seconds\.Try again now$/,
  );
  // The rest of the page is as it was.
  await expect(steps(page)).toHaveCount(9);
  await expect(notices(page)).toHaveCount(0);
  answer = "ok";
  await until(page, () => expect(sourceReads(api)).toHaveLength(2));
  // Markup in a report's line is text.
  await expect(card.locator("button + div > div > div").first()).toHaveText(MARKUP);
  await expect(card.locator("img, script, strong")).toHaveCount(0);

  // Another behavior's lines, refused: the service's words, and no retry.
  answer = "conflict";
  await citeButton(stepCard(page, 2)).click();
  await expect(stepCard(page, 2).locator("[role=alert]")).toHaveText("Report not found.");
  const asked = sourceReads(api).length;
  await page.clock.runFor(120_000);
  expect(sourceReads(api)).toHaveLength(asked);
});

test("a brief that does not exist is the whole page; a number no row can have asks for nothing", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerBrief(api);
  answerCampaigns(api);
  await page.goto(address(99));
  await expect(page.locator("main h1")).toHaveText("Brief 99 was not found");
  await expect(page.locator("main h1 + p")).toHaveText("Brief not found.");
  await expect(page.locator("main a")).toHaveText(["All campaigns"]);
  await page.waitForTimeout(300);
  expect(briefReads(api)).toHaveLength(1);
  expect(versionReads(api)).toHaveLength(0);
  await page.locator("main a").click();
  await expect(page.locator("main h1")).toHaveText("Campaigns");
  await expect(page.locator("main table tbody tr td:first-child a")).toHaveText(BY_PERIOD);

  for (const bad of ["9007199254740993", "90071992547409930"]) {
    const before = api.log().length;
    await page.goto(`/app/briefs/${bad}`);
    await expect(page.locator("main h1")).toHaveText("This brief was not found");
    await expect(page.locator("main h1 + p")).toHaveText("No brief has that number.");
    await expect(page.locator("main a")).toHaveAttribute("href", "/app/campaigns");
    await page.waitForTimeout(200);
    expect(api.log().slice(before).filter((line) => line !== "GET /keys/current")).toEqual([]);
  }
});

test("loading; a brief that cannot be read yet is tried again on the waits; a later failure is the notice, and the wait the service asks for is kept", async ({
  page,
  api,
}) => {
  await page.clock.install({ time: new Date("2026-11-14T10:00:00Z") });
  await page.clock.pauseAt(new Date("2026-11-14T10:00:01Z"));
  await signIn(page, api);
  const service = answerBrief(api);
  const gate = held<void>();
  let answer: "down" | "ok" | "limited" = "down";
  api.answer("get", "/briefs/{brief_id}", async () => {
    await gate.promise;
    return answer === "down" ? down() : answer === "limited" ? limited(120) : service.brief;
  });
  await page.goto(address());
  await expect(page.locator("main [role=status]")).toHaveText("Loading…");
  await expect(page.locator("main h1")).toHaveCount(0);
  await expect.poll(() => briefReads(api).length).toBe(1);
  // The versions wait for the brief: it says which campaign.
  expect(versionReads(api)).toHaveLength(0);
  gate.release();
  await expect(page.locator("main h1")).toHaveText("The page could not be loaded");
  await expect(page.locator("main h1 + p")).toHaveText(
    "The service is not available. Nothing was changed. The page tries again in 5 seconds.",
  );
  answer = "ok";
  await until(page, () => expect(briefReads(api)).toHaveLength(2));
  await expect(title(page)).toHaveText("Emulation brief · version 3");
  await expect.poll(() => versionReads(api).length).toBe(1);

  // The tab seen again: too many requests. The notice, over what is shown.
  answer = "limited";
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notices(page)).toHaveText([
    /^Too many requests\. .*The page tries again in 1\d\d seconds\. What you see may be out of date\.Try again now$/,
  ]);
  await expect(steps(page)).toHaveCount(9);
  const asked = briefReads(api).length;
  // Nothing cuts the wait short: not time short of it, not the tab seen again.
  await page.clock.runFor(60_000);
  await setVisible(page, false);
  await setVisible(page, true);
  await page.clock.runFor(30_000);
  expect(briefReads(api)).toHaveLength(asked);
  answer = "ok";
  await notices(page).getByRole("button", { name: "Try again now" }).click();
  await expect(notices(page)).toHaveCount(0);
  expect(writes(api)).toEqual([]);
});

test("the versions that cannot be read are the notice, and '← Version 2' is there once they are", async ({
  page,
  api,
}) => {
  await page.clock.install({ time: new Date("2026-11-14T10:00:00Z") });
  await page.clock.pauseAt(new Date("2026-11-14T10:00:01Z"));
  await signIn(page, api);
  answerBrief(api);
  let fails = true;
  api.answer("get", "/campaigns/{campaign_id}/briefs", () => (fails ? down() : structuredClone(BRIEFS)));
  await page.goto(address());
  await expect(title(page)).toHaveText("Emulation brief · version 3");
  await expect(notices(page)).toHaveText([
    /^The service is not available\. .*The page tries again in \d seconds?\.Try again now$/,
  ]);
  await expect(actions(page).locator("a, button")).toHaveText([
    "All versions",
    "Copy as Markdown",
    "Download .md",
  ]);
  await expect(steps(page)).toHaveCount(9);
  fails = false;
  await until(page, () => expect(action(page, "← Version 2")).toBeVisible());
  await expect(notices(page)).toHaveCount(0);
  expect(briefReads(api)).toHaveLength(1);
});

test("from one brief straight to another: a late answer for the first is not shown under the second", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { address: address(EARLIER) });
  const gate = held<void>();
  api.answer("get", "/briefs/{brief_id}", async (call) => {
    const id = Number(call.params["brief_id"]);
    if (id === ID) await gate.promise;
    return structuredClone(service.briefs.get(id)!);
  });
  // To version 3, whose answer is held, and back before it arrives.
  await page.goto(address(ID));
  await expect(page.locator("main [role=status]")).toHaveText("Loading…");
  await expect.poll(() => briefReads(api).filter((call) => call.path === `/briefs/${ID}`).length).toBe(1);
  await page.goBack();
  await expect(title(page)).toHaveText("Emulation brief · version 2");
  await expect.poll(() => briefReads(api).find((call) => call.path === `/briefs/${ID}`)!.aborted).toBe(true);
  gate.release();
  await page.waitForTimeout(300);
  await expect(title(page)).toHaveText("Emulation brief · version 2");
  await expect(steps(page)).toHaveCount(5);
  await expect(superseded(page)).toHaveCount(0);
});

test("'On this page' brings a section into view and gives its heading the focus; the address stays", async ({
  page,
  api,
}) => {
  await open(page, api, { address: address(ID, "?tag=31") });
  await expect(outline(page).nth(5)).toHaveAttribute("href", "#bf-not");
  await outline(page).nth(5).click();
  await expect(page.locator("#bf-not")).toBeFocused();
  await expect(page.locator("#bf-not")).toBeInViewport();
  expect(new URL(page.url()).hash).toBe("");
  expect(new URL(page.url()).search).toBe("?tag=31");
  // By keyboard.
  await outline(page).nth(0).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#bf-obj")).toBeFocused();
  await expect(page.locator("#bf-obj")).toBeInViewport();
  expect(briefReads(api)).toHaveLength(1);
});

test("the links out: the campaign three ways, a source report, a behavior on its report's evidence, and the cited lines in the report's text", async ({
  page,
  api,
}) => {
  await open(page, api);
  answerCampaign(api);
  answerCampaigns(api);
  answerReport(api, { report: reportDetail({ id: R.kit, title: KIT }) });
  answerBrief(api);

  for (const follow of [
    () => back(page).click(),
    () => action(page, "All versions").click(),
    () => superseded(page).locator("a").click(),
  ]) {
    await follow();
    await expect.poll(() => page.url()).toMatch(new RegExp(`/app/campaigns/${CAMPAIGN}$`));
    await expect(page.locator("main h1")).toHaveText(NOVEMBER);
    // And the campaign's way back in: "Open brief" on its newest version.
    await page
      .locator('main aside[aria-labelledby="campaign-briefs"] a', { hasText: "Open brief" })
      .first()
      .click();
    await expect.poll(() => page.url()).toMatch(new RegExp(`/app/briefs/${ID}$`));
    await expect(title(page)).toHaveText("Emulation brief · version 3");
    await expect(steps(page)).toHaveCount(9);
  }

  // A source report, by keyboard.
  await sources(page).nth(1).locator("a").focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.url()).toMatch(new RegExp(`/app/reports/${R.kit}$`));
  await expect(page.locator("main h1")).toHaveText(KIT);
  await page.goBack();
  await expect(title(page)).toHaveText("Emulation brief · version 3");

  // A behavior's number: the report's evidence, on that behavior.
  await stepCard(page, 1).locator("a").click();
  await expect
    .poll(() => page.url())
    .toMatch(new RegExp(`/app/reports/${R.kit}\\?behavior=${B.b5}$`));
  await expect(page.locator("main h1")).toHaveText(KIT);
  await page.goBack();

  // The cited lines: the Full text tab at those lines.
  await citeButton(stepCard(page, 1)).click();
  await stepCard(page, 1).locator("a", { hasText: "Open in the report text" }).click();
  await expect
    .poll(() => page.url())
    .toMatch(new RegExp(`/app/reports/${R.kit}/text\\?lines=30-44$`));
  await expect(page.locator("main h1")).toHaveText(KIT);
  await page.goBack();
  await expect(title(page)).toHaveText("Emulation brief · version 3");

  // The drafting job: Jobs, with the job named.
  await expect(meta(page).locator("a")).toHaveAttribute("href", "/app/jobs?job=593");
});

for (const who of [READER, SUBMITTER]) {
  test(`a ${who.role} reads everything, copies and downloads, and is offered nothing that writes`, async ({
    page,
    api,
  }) => {
    await open(page, api, { who, service: new Service([deletedBrief()]) });
    await expect(title(page)).toHaveText("Emulation brief · version 3");
    await expect(steps(page)).toHaveCount(9);
    await expect(superseded(page)).toBeVisible();
    await expect(deleted(page)).toBeVisible();
    await expect(sources(page)).toHaveCount(3);
    await expect(tagButtons(page)).toHaveText(["priority:high", "status:reviewed"]);
    // No "Add tag"; the drafting job is named and not linked (Jobs is the operator's).
    await expect(head(page).locator("button")).toHaveText([
      "priority:high",
      "status:reviewed",
      "Copy as Markdown",
      "Download .md",
    ]);
    await expect(meta(page).locator("dl > div").nth(4)).toHaveText("Drafting job#593");
    await expect(meta(page).locator("a")).toHaveCount(0);
    // The cited lines are a reader's to read.
    await citeButton(stepCard(page, 1)).click();
    await expect(stepCard(page, 1).getByText("The kit relays every request")).toBeVisible();
    await expect.poll(() => versionReads(api).length).toBe(1);
    expect(writes(api)).toEqual([]);
  });
}

test("the key lost while the page is shown: the key dialog, the page stays, and what writes is gone", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect.poll(() => versionReads(api).length).toBe(1);
  api.answer("get", "/briefs/{brief_id}", unauthenticated);
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(keyDialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(title(page)).toHaveText("Emulation brief · version 3");
  await expect(steps(page)).toHaveCount(9);
  await expect(head(page).locator("button")).toHaveText([
    "priority:high",
    "status:reviewed",
    "Copy as Markdown",
    "Download .md",
  ]);
  await expect(meta(page).locator("a")).toHaveCount(0);
  // Nothing is asked without a key.
  const before = api.log().length;
  await setVisible(page, false);
  await setVisible(page, true);
  await citeButton(stepCard(page, 2)).click();
  await page.waitForTimeout(300);
  expect(api.log().slice(before)).toEqual([]);
});

test("every string of a brief with markup in it shows as text", async ({ page, api }) => {
  const one = deletedBrief();
  const marked = (name: string) => `${name} ${MARKUP}`;
  one.campaign.name = marked("campaign");
  one.notice = marked("notice");
  one.prompt_version = marked("prompt");
  one.model_alias = marked("alias");
  one.model_id = marked("model");
  one.content.objective = marked("objective");
  one.content.actors = [marked("actor")];
  one.content.tools = [marked("tool")];
  one.content.platforms = [marked("platform")];
  one.content.uncertainties = [marked("uncertainty")];
  one.content.not_reproduced = [{ what: marked("what"), why: marked("why") }];
  one.content.steps[0]!.title = marked("title");
  one.content.steps[0]!.procedure = marked("procedure");
  one.content.steps[0]!.actions = [{ external_id: marked("action"), name: marked("name") }];
  one.source_reports = one.source_reports.map((source) => ({ ...source, title: marked(`source ${source.report_id}`) }));
  const first = one.referenced_behaviors.find((each) => each.behavior_id === B.b5)!;
  first.behavior!.statement = marked("statement");
  first.behavior!.mappings[0]!.name = marked("technique");
  first.behavior!.mappings[0]!.attack_id = marked("attack");
  one.tags = [{ id: 31, key: "priority", value: marked("value") }];
  await open(page, api, { service: new Service([one]) });

  for (const name of [
    "campaign", "notice", "prompt", "alias", "model", "objective", "actor", "tool", "platform",
    "uncertainty", "what", "why", "title", "procedure", "action", "name", "statement", "technique",
    "attack", "value", `source ${R.kit}`, `source ${R.helpdesk}`,
  ]) {
    await expect(main(page).getByText(marked(name)).first(), name).toBeVisible();
  }
  await expect(back(page)).toHaveText(`← ${marked("campaign")}`);
  await expect(citeButton(stepCard(page, 1))).toHaveText(
    `Show cited lines · ${marked(`source ${R.kit}`)} · lines 30–44`,
  );
  // Nothing of it became an element, and no link leads anywhere else.
  await expect(main(page).locator("img, script, strong, em, iframe")).toHaveCount(2); // the two notices' own <strong>
  await expect(superseded(page).locator("strong")).toHaveCount(1);
  await expect(deleted(page).locator("strong")).toHaveCount(1);
  const hrefs = await main(page).locator("a").evaluateAll((links) =>
    links.map((link) => link.getAttribute("href") ?? ""),
  );
  for (const href of hrefs) expect(href).toMatch(/^(\/app\/|#bf-)/);
});

test("the page by keyboard: Tab goes through its controls in the order drawn", async ({ page, api }) => {
  const one = brief();
  one.content.steps = one.content.steps.slice(0, 2);
  await open(page, api, { service: new Service([one]) });
  await back(page).focus();
  const seen: string[] = [];
  for (let press = 0; press < 22; press += 1) {
    await page.keyboard.press("Tab");
    seen.push(
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.textContent ?? ""),
    );
  }
  expect(seen).toEqual([
    "priority:high",
    "status:reviewed",
    "Add tag",
    "← Version 2",
    "All versions",
    "Copy as Markdown",
    "Download .md",
    "Re-link on the campaign",
    "B2",
    `Show cited lines · ${KIT} · lines 30–44`,
    "B3",
    `Show cited lines · ${KIT} · lines 58–63`,
    "Objective",
    "Actors and tools in scope",
    "Behaviors, in order · 2",
    "Platforms · 3",
    "Uncertainties · 3",
    "Could not be reproduced · 2",
    HELPDESK,
    KIT,
    OAUTH,
    "Open the drafting job",
  ]);
});

test("a step says what it quotes of each behavior, and what of its procedure no behavior holds", async ({
  page,
  api,
}) => {
  const one = brief();
  one.referenced_behaviors = [reference(B.b5, R.kit), reference(B.b6, R.kit)];
  one.source_reports = [{ report_id: R.kit, title: null, deleted: false }];
  one.content.steps = [
    step("Quoted", [B.b5, B.b6], "Run `evil.exe /x`.", {
      cites: [
        { behavior_id: B.b5, found_in: "lines", start_line: 31, end_line: 32 },
        { behavior_id: B.b5, found_in: "detail", start_line: null, end_line: null },
      ],
      unsourced: ["evil.exe /x"],
    }),
    step("Again", [B.b6], "Use `evil.dll`.", {
      cites: [],
      unsourced: [],
      elsewhere: [{ code: "evil.dll", behavior_ids: [B.b5] }],
    }),
  ];
  await open(page, api, { service: new Service([one]) });
  const card = stepCard(page, 1);
  await expect(card).toContainText(
    "Run `evil.exe /x`.Not found in these behaviors: `evil.exe /x`. The model changed it or made it up.",
    { useInnerText: false },
  );
  await expect(card).toContainText("This step quotes lines 31–32, a technical detail", { useInnerText: false });
  await expect(card.getByRole("link", { name: "lines 31–32", exact: true })).toHaveAttribute(
    "href",
    `/app/reports/${R.kit}/text?lines=31-32`,
  );
  // The second behavior is quoted nowhere.
  await expect(card).toContainText(
    "This step quotes nothing of this behavior: check that it is the one the step describes.",
  );
  // Code of the first step's behavior is said to be carried over, without the warning.
  const again = stepCard(page, 2);
  await expect(again).toContainText(
    "Use `evil.dll`.Carried over from another step, not in this step's behaviors: `evil.dll` (step 1).",
    { useInnerText: false },
  );
  await expect(again).not.toContainText("Not found in these behaviors");
});
