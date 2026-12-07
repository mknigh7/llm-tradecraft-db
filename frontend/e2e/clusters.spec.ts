// Clusters (the canvas's Clusters artboard): the list, the cluster shown
// beside it with its reports and their evidence side by side, the links,
// the roles and untrusted text. The writes are in clusters.writes.spec.ts,
// the look in clusters.look.spec.ts.
import { answerCampaigns } from "./data/campaigns";
import {
  answerClusters,
  behavior,
  BUILD_NOTES,
  K,
  R,
  REPORTS,
  Service,
} from "./data/clusters";
import { READER, SUBMITTER } from "./data/keys";
import { answerReport } from "./data/report";
import { answerReports, report } from "./data/reports";
import { expect, held, keyDialog, setVisible, signIn, test } from "./fixtures";
import { ADDRESS as REPORT, details } from "./support/reportPage";
import {
  address,
  blocks,
  broken,
  cluster,
  clusterName,
  clusterReads,
  down,
  enterKey,
  evidence,
  evidenceBlock,
  findButton,
  findField,
  finds,
  keyAsked,
  limited,
  LIST,
  listNote,
  listReads,
  MARKUP,
  members,
  membersBlock,
  moreButton,
  newButton,
  notes,
  notices,
  open,
  panel,
  removeButton,
  renameButton,
  row,
  rows,
  saveButton,
  shownRow,
  title,
  unauthenticated,
  until,
  writes,
} from "./support/clustersPage";

const NOTE_3 =
  "The active behaviors and technical details of the 3 reports, each with the report it is from. Nothing is merged or stored.";

test("the address opens the list: its regions in the order drawn, the first cluster shown, and what it asks for", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  await expect(title(page)).toHaveText("Clusters");
  // The list's address leads on to its first cluster's, in the list's place in the history.
  await expect(page).toHaveURL(new RegExp(`/app/clusters/${K.build}$`));
  await expect(page.locator("main h1 + p")).toHaveText(
    "Groups of reports that describe the same activity, kept by hand. A report belongs to one cluster at most. Nothing is grouped automatically, and nothing is merged.",
  );
  await expect(newButton(page)).toHaveAttribute("aria-expanded", "false");
  await expect(rows(page)).toHaveText([
    "Build pipeline intrusions3 reports",
    "Mail tenant consent phishing2 reports",
    "Hypervisor ransomware, autumn 20260 reports",
  ]);
  await expect(rows(page).nth(1)).toHaveAttribute("href", `/app/clusters/${K.mail}`);
  await expect(listNote(page)).toHaveText("3 clusters");
  await expect(shownRow(page)).toHaveText(["Build pipeline intrusions3 reports"]);

  // The first of the list is shown.
  await expect(cluster(page)).toHaveAttribute("aria-label", "Build pipeline intrusions");
  await expect(clusterName(page)).toHaveText("Build pipeline intrusions");
  await expect(renameButton(page)).toBeVisible();
  await expect(panel(page).locator("label")).toHaveText(/^Notes, including where the reports disagree/);
  await expect(notes(page)).toHaveValue(BUILD_NOTES);
  await expect(notes(page)).toHaveAttribute("rows", "4");
  await expect(saveButton(page)).toBeVisible();

  await expect(membersBlock(page).locator("h3")).toHaveText("Reports in this cluster · 3");
  await expect(members(page)).toHaveText([
    "Supply chain implant in build pipelinesSample Publisher Five · 2026-10-22Remove",
    "Build pipeline compromise (mirror copy)Sample Publisher Six · 2026-10-24Remove",
    "Signed update abused after maintainer account takeoverSample Publisher Two · 2026-10-18Remove",
  ]);
  await expect(members(page).first().locator("a")).toHaveAttribute("href", `/app/reports/${R.supply}`);
  await expect(removeButton(page, "Supply chain implant in build pipelines")).toHaveText("Remove");
  await expect(membersBlock(page).locator("label")).toHaveText("Add a report, found by title");
  await expect(findButton(page)).toHaveText("Find");
  await expect(findField(page)).toHaveValue("");

  await expect(evidenceBlock(page).locator("h3")).toHaveText("Evidence side by side");
  await expect(evidenceBlock(page).locator("h3 + span")).toHaveText(NOTE_3);
  // The first three rows, each with the report it is from and its lines.
  await expect(evidence(page)).toHaveText([
    "A maintainer account for a build dependency is taken over and a new package version is published from it.Supply chain implant in build pipelines · behavior · lines 30–44",
    "The build agent installs the modified dependency and runs its setup script with the pipeline credentials.Supply chain implant in build pipelines · behavior · line 52, F2",
    "The build agent installs the modified dependency and runs its setup script with the pipeline credentials.Build pipeline compromise (mirror copy) · behavior · lines 30–44",
  ]);
  await expect(evidence(page).first()).toHaveAttribute("href", `/app/reports/${R.supply}?behavior=4101`);
  await expect(moreButton(page)).toHaveText("Show all 4 behaviors and 3 technical details");
  await expect(moreButton(page)).toHaveAttribute("aria-expanded", "false");

  // The regions in the order drawn (the first holds the cluster's notices).
  expect(
    await page.locator("main > *").evaluateAll((parts) => parts.map((part) => part.firstElementChild?.tagName ?? "")),
  ).toEqual(["", "DIV", "NAV"]);
  expect(
    await page.locator("main section > *").evaluateAll((parts) => parts.map((part) => part.tagName)),
  ).toEqual(["FORM", "DIV", "DIV"]);

  // One request for the list, one for the cluster shown; nothing is
  // searched for until "Find"; and the page does not poll.
  expect(listReads(api).map((call) => call.query)).toEqual([{ limit: ["200"] }]);
  expect(clusterReads(api).map((call) => call.path)).toEqual([`/clusters/${K.build}`]);
  expect(finds(api)).toHaveLength(0);
  await page.clock.runFor(120_000);
  expect(listReads(api)).toHaveLength(1);
  expect(clusterReads(api)).toHaveLength(1);
  // The tab seen again: both are read again.
  await setVisible(page, false);
  await setVisible(page, true);
  await expect.poll(() => listReads(api).length).toBe(2);
  await expect.poll(() => clusterReads(api).length).toBe(2);
  expect(writes(api)).toEqual([]);
});

test("'Show all …' shows every behavior and technical detail, each leading to its place in its report, and 'Show fewer' the first three again; by mouse and by keyboard", async ({
  page,
  api,
}) => {
  await open(page, api);
  await moreButton(page).click();
  await expect(moreButton(page)).toHaveText("Show fewer");
  await expect(moreButton(page)).toHaveAttribute("aria-expanded", "true");
  await expect(evidence(page)).toHaveCount(7);
  await expect(evidence(page).nth(3)).toHaveText(
    "Signing credentials on the build host are used to sign the modified release.Signed update abused after maintainer account takeover · behavior",
  );
  await expect(evidence(page).nth(4)).toHaveText(
    "npm publish --tag latestSupply chain implant in build pipelines · technical detail · command line · line 61",
  );
  await expect(evidence(page).nth(5)).toHaveText(
    "HKLM\\Software\\Vendor\\SigningSigned update abused after maintainer account takeover · technical detail · registry key · lines 70–72",
  );
  await expect(evidence(page).nth(6)).toHaveText(
    "signer.exeSigned update abused after maintainer account takeover · technical detail · LOLBin · F4",
  );
  // A behavior opens on its report's evidence; a detail at its behavior,
  // its lines or its figure.
  expect(await evidence(page).evaluateAll((links) => links.map((link) => link.getAttribute("href")))).toEqual([
    `/app/reports/${R.supply}?behavior=4101`,
    `/app/reports/${R.supply}?behavior=4102`,
    `/app/reports/${R.mirror}?behavior=4051`,
    `/app/reports/${R.signed}?behavior=4001`,
    `/app/reports/${R.supply}?behavior=4101`,
    `/app/reports/${R.signed}/text?lines=70-72`,
    `/app/reports/${R.signed}/figures?figure=4`,
  ]);
  await moreButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(evidence(page)).toHaveCount(3);
  await expect(moreButton(page)).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Space");
  await expect(evidence(page)).toHaveCount(7);
  // Nothing was asked for: the answer is unpaged.
  expect(clusterReads(api)).toHaveLength(1);
});

test("a row opens its cluster at its own address, by mouse and by keyboard; the list stays and is not read again; a cluster answered late is not shown under another", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  await row(page, "Mail tenant consent phishing").click();
  await expect(page).toHaveURL(new RegExp(`/app/clusters/${K.mail}$`));
  await expect(clusterName(page)).toHaveText("Mail tenant consent phishing");
  await expect(notes(page)).toHaveValue("Same lure pages and application name in both reports.");
  await expect(membersBlock(page).locator("h3")).toHaveText("Reports in this cluster · 2");
  await expect(members(page)).toHaveText([
    "OAuth application abuse in mail tenantsSample Publisher One · 2026-10-30Remove",
    "Phishing kit targets identity provider sign-in pagesSample Publisher Five · 2026-10-12Remove",
  ]);
  await expect(evidenceBlock(page).locator("h3 + span")).toHaveText(
    "The active behaviors and technical details of the 2 reports, each with the report it is from. Nothing is merged or stored.",
  );
  // Fewer rows than three: all are shown, and there is nothing to show more of.
  await expect(evidence(page)).toHaveCount(1);
  await expect(moreButton(page)).toHaveCount(0);
  await expect(shownRow(page)).toHaveText(["Mail tenant consent phishing2 reports"]);

  // By keyboard: Tab to the next row, Enter opens it. A cluster with no report.
  await row(page, "Mail tenant consent phishing").focus();
  await page.keyboard.press("Tab");
  await expect(row(page, "Hypervisor ransomware, autumn 2026")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/app/clusters/${K.hypervisor}$`));
  await expect(clusterName(page)).toHaveText("Hypervisor ransomware, autumn 2026");
  await expect(notes(page)).toHaveValue("");
  await expect(membersBlock(page).locator("h3")).toHaveText("Reports in this cluster · 0");
  await expect(members(page)).toHaveCount(0);
  await expect(membersBlock(page).locator("p")).toHaveText("No reports yet. Find one below to add it.");
  await expect(evidenceBlock(page).locator("h3 + span")).toHaveText("Empty until the cluster has a report.");
  await expect(evidence(page)).toHaveCount(0);
  expect(listReads(api)).toHaveLength(1);

  // One cluster's answer held, the next opened: the late answer shows nowhere.
  const slow = held<void>();
  api.answer("get", "/clusters/{cluster_id}", async (call) => {
    const id = Number(call.params["cluster_id"]);
    if (id === K.build) await slow.promise;
    return service.detail(id)!;
  });
  await row(page, "Build pipeline intrusions").click();
  await expect(cluster(page).locator("[role=status]")).toHaveText("Loading the cluster…");
  await row(page, "Mail tenant consent phishing").click();
  await expect(clusterName(page)).toHaveText("Mail tenant consent phishing");
  const asked = clusterReads(api).filter((call) => call.path.endsWith(`/${K.build}`)).pop()!;
  await expect.poll(() => asked.aborted).toBe(true);
  slow.release();
  await expect(clusterName(page)).toHaveText("Mail tenant consent phishing");
  await expect(members(page)).toHaveCount(2);

  // Back and Forward: the cluster is the address's.
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/app/clusters/${K.build}$`));
  await page.goBack();
  await expect(clusterName(page)).toHaveText("Hypervisor ransomware, autumn 2026");
  await page.goForward();
  await page.goForward();
  await expect(clusterName(page)).toHaveText("Mail tenant consent phishing");
  expect(listReads(api)).toHaveLength(1);
  expect(writes(api)).toEqual([]);
});

test("a cluster's address opens directly, with its row marked; one that does not exist and an address that is no number are said where the cluster would be", async ({
  page,
  api,
}) => {
  await open(page, api, { address: address(K.mail) });
  await expect(clusterName(page)).toHaveText("Mail tenant consent phishing");
  await expect(shownRow(page)).toHaveText(["Mail tenant consent phishing2 reports"]);
  expect(clusterReads(api).map((call) => call.path)).toEqual([`/clusters/${K.mail}`]);

  await page.goto(address(999));
  await expect(cluster(page).locator("h2")).toHaveText("This cluster was not found");
  await expect(cluster(page).locator("h2 + p")).toHaveText("Cluster not found.");
  await expect(rows(page)).toHaveCount(3);
  await expect(shownRow(page)).toHaveCount(0);
  await cluster(page).getByRole("link", { name: "All clusters" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/clusters/${K.build}$`));
  await expect(clusterName(page)).toHaveText("Build pipeline intrusions");

  // A number no row can have: nothing is asked for it.
  await page.goto("/app/clusters/9007199254740993");
  await expect(cluster(page).locator("h2")).toHaveText("This cluster was not found");
  await expect(cluster(page).locator("h2 + p")).toHaveText("No cluster has that number.");
  await expect(rows(page)).toHaveCount(3);
  expect(clusterReads(api).filter((call) => call.path.includes("9007199254740993"))).toHaveLength(0);
});

test("no cluster at all, and a list as long as one request can be", async ({ page, api }) => {
  await open(page, api, { service: new Service({ clusters: [] }) });
  await expect(rows(page)).toHaveCount(0);
  await expect(listNote(page)).toHaveText("0 clusters");
  await expect(cluster(page)).toHaveText("No cluster has been made yet.");
  await expect(newButton(page)).toBeVisible();
  expect(clusterReads(api)).toHaveLength(0);

  const many = Array.from({ length: 205 }, (_, index) => ({
    id: 100 + index,
    name: `Cluster ${index}`,
    notes: null,
    members: [],
  }));
  answerClusters(api, new Service({ clusters: many }));
  await page.reload();
  await expect(rows(page)).toHaveCount(200);
  await expect(rows(page).first()).toHaveText("Cluster 2040 reports");
  await expect(listNote(page)).toHaveText("The newest 200 clusters");
  await expect(clusterName(page)).toHaveText("Cluster 204");
});

test("a cluster's parts as the service gives them: one report, reports with no evidence, a report with no title or publisher", async ({
  page,
  api,
}) => {
  const bare = report(301, { title: null, publisher: null, published_on: null });
  const dated = report(300, { title: "Dated only", publisher: "", published_on: "2026-08-01" });
  const service = new Service({
    reports: [...REPORTS, bare, dated],
    clusters: [
      { id: 7, name: "One report", notes: null, members: [R.runner] },
      { id: 6, name: "Not yet read", notes: null, members: [301, 300] },
    ],
    behaviors: [behavior(5001, R.runner, 1, "Tokens are read from the logs of a build.")],
    details: [],
  });
  await open(page, api, { service });
  await expect(clusterName(page)).toHaveText("One report");
  await expect(rows(page)).toHaveText(["One report1 report", "Not yet read2 reports"]);
  await expect(listNote(page)).toHaveText("2 clusters");
  await expect(evidenceBlock(page).locator("h3 + span")).toHaveText(
    "The active behaviors and technical details of the one report, each with the report it is from. Nothing is merged or stored.",
  );
  await expect(evidence(page)).toHaveText([
    "Tokens are read from the logs of a build.CI runner tokens harvested from pipeline logs · behavior · lines 30–44",
  ]);
  await row(page, "Not yet read").click();
  await expect(members(page)).toHaveText(["Report 301Remove", "Dated only2026-08-01Remove"]);
  await expect(removeButton(page, "Report 301")).toBeVisible();
  await expect(evidence(page)).toHaveCount(0);
  await expect(evidenceBlock(page).locator("p")).toHaveText(
    "The reports of this cluster have no published evidence yet.",
  );
});

test("loading; a list that cannot be read is the whole page and is tried again on the waits; a later failure is the notice, and the wait the service asks for is kept", async ({
  page,
  api,
}) => {
  await page.clock.install({ time: new Date("2026-11-14T10:00:00Z") });
  await page.clock.pauseAt(new Date("2026-11-14T10:00:01Z"));
  await signIn(page, api);
  const service = answerClusters(api);
  const gate = held<void>();
  let answer: "down" | "ok" | "limited" = "down";
  api.answer("get", "/clusters", async () => {
    await gate.promise;
    return answer === "down" ? down() : answer === "limited" ? limited(120) : service.list(200);
  });
  await page.goto(LIST);
  await expect(page.locator("main [role=status]")).toHaveText("Loading…");
  await expect(page.locator("main h1")).toHaveCount(0);
  await expect.poll(() => listReads(api).length).toBe(1);
  // The cluster waits for the list: it says which is first.
  expect(clusterReads(api)).toHaveLength(0);
  gate.release();
  await expect(page.locator("main h1")).toHaveText("The page could not be loaded");
  await expect(page.locator("main h1 + p")).toHaveText(
    "The service is not available. Nothing was changed. The page tries again in 5 seconds.",
  );
  answer = "ok";
  await until(page, () => expect(listReads(api)).toHaveLength(2));
  await expect(title(page)).toHaveText("Clusters");
  await expect(clusterName(page)).toHaveText("Build pipeline intrusions");

  answer = "limited";
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notices(page)).toHaveText([
    /^Too many requests\. .*The page tries again in 1\d\d seconds\. What you see may be out of date\.Try again now$/,
  ]);
  await expect(rows(page)).toHaveCount(3);
  const asked = listReads(api).length;
  await page.clock.runFor(60_000);
  await setVisible(page, false);
  await setVisible(page, true);
  await page.clock.runFor(30_000);
  expect(listReads(api)).toHaveLength(asked);
  answer = "ok";
  await notices(page).getByRole("button", { name: "Try again now" }).click();
  await expect(notices(page)).toHaveCount(0);
  expect(writes(api)).toEqual([]);
});

test("the cluster's read: a failure in its place that is tried again; a later one is the notice at the top, over the cluster", async ({
  page,
  api,
}) => {
  await page.clock.install({ time: new Date("2026-11-14T10:00:00Z") });
  await page.clock.pauseAt(new Date("2026-11-14T10:00:01Z"));
  await signIn(page, api);
  const service = answerClusters(api);
  let answer: "broken" | "ok" = "broken";
  api.answer("get", "/clusters/{cluster_id}", () => (answer === "broken" ? broken() : service.detail(K.build)!));
  await page.goto(LIST);
  await expect(title(page)).toHaveText("Clusters");
  await expect(cluster(page).locator("[role=status]")).toContainText("The page tries again in 5 seconds.");
  await expect(rows(page)).toHaveCount(3);
  await expect(notices(page)).toHaveCount(0);
  answer = "ok";
  await cluster(page).getByRole("button", { name: "Try again now" }).click();
  await expect(clusterName(page)).toHaveText("Build pipeline intrusions");

  answer = "broken";
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notices(page)).toHaveText([/^The service could not answer\./]);
  await expect(clusterName(page)).toHaveText("Build pipeline intrusions");
  await expect(members(page)).toHaveCount(3);
});

for (const who of [READER, SUBMITTER]) {
  test(`a ${who.role} reads everything and is offered nothing that writes`, async ({ page, api }) => {
    await open(page, api, { who });
    await expect(clusterName(page)).toHaveText("Build pipeline intrusions");
    await expect(newButton(page)).toHaveCount(0);
    await expect(renameButton(page)).toHaveCount(0);
    await expect(saveButton(page)).toHaveCount(0);
    // The notes are there to be read, and cannot be changed.
    await expect(notes(page)).toHaveValue(BUILD_NOTES);
    await expect(notes(page)).toHaveAttribute("readonly", "");
    await expect(members(page)).toHaveText([
      "Supply chain implant in build pipelinesSample Publisher Five · 2026-10-22",
      "Build pipeline compromise (mirror copy)Sample Publisher Six · 2026-10-24",
      "Signed update abused after maintainer account takeoverSample Publisher Two · 2026-10-18",
    ]);
    await expect(findField(page)).toHaveCount(0);
    await expect(cluster(page).locator("button")).toHaveText(["Show all 4 behaviors and 3 technical details"]);
    await expect(evidence(page)).toHaveCount(3);
    // A cluster with no report says so without the way to add one.
    await row(page, "Hypervisor ransomware, autumn 2026").click();
    await expect(membersBlock(page).locator("p")).toHaveText("No reports yet.");
    await expect(cluster(page).locator("button")).toHaveCount(0);
    expect(finds(api)).toHaveLength(0);
    expect(writes(api)).toEqual([]);
  });
}

test("untrusted text shows as text: a cluster's name and notes, a report's title and publisher, a statement and a detail's value", async ({
  page,
  api,
}) => {
  const hostile = report(302, { title: `Title ${MARKUP}`, publisher: `Publisher ${MARKUP}`, published_on: "2026-08-02" });
  const service = new Service({
    reports: [...REPORTS, hostile],
    clusters: [{ id: 8, name: `Name ${MARKUP}`, notes: `Notes ${MARKUP}`, members: [302] }],
    behaviors: [behavior(5002, 302, 1, `Statement ${MARKUP}`)],
    details: [
      { id: 901, report_id: 302, behavior_id: null, kind: "script", value: `Value ${MARKUP}`, platform: null, privilege_required: null, start_line: 3, end_line: 3, figure_id: null, figure_ordinal: null },
    ],
  });
  await open(page, api, { service });
  await expect(clusterName(page)).toHaveText(`Name ${MARKUP}`);
  await expect(cluster(page)).toHaveAttribute("aria-label", `Name ${MARKUP}`);
  await expect(rows(page)).toHaveText([`Name ${MARKUP}1 report`]);
  await expect(notes(page)).toHaveValue(`Notes ${MARKUP}`);
  await expect(members(page)).toHaveText([`Title ${MARKUP}Publisher ${MARKUP} · 2026-08-02Remove`]);
  await expect(removeButton(page, `Title ${MARKUP}`)).toHaveCount(1);
  await expect(evidence(page)).toHaveText([
    `Statement ${MARKUP}Title ${MARKUP} · behavior · lines 30–44`,
    `Value ${MARKUP}Title ${MARKUP} · technical detail · script · line 3`,
  ]);
  await expect(page.locator("main img, main section strong, main em")).toHaveCount(0);
  await expect(page.locator('main a[href^="javascript"]')).toHaveCount(0);
});

test("the links out: a member's title opens the report, a behavior its place on the report's evidence; the navigation leads here and on", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api);
  answerClusters(api);
  await page.goto("/app/reports");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Clusters" }).click();
  await expect(title(page)).toHaveText("Clusters");
  await expect(page.getByRole("navigation", { name: "Main" }).locator('[aria-current="page"]')).toHaveText([
    "Clusters",
  ]);
  answerReport(api);
  const link = members(page).first().getByRole("link");
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/app/reports/${R.supply}$`));
  await expect(page.locator("main h1")).toBeVisible();
  await page.goBack();
  await expect(clusterName(page)).toHaveText("Build pipeline intrusions");
  await evidence(page).first().click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${R.supply}\\?behavior=4101$`));
  await expect(page.locator("main h1")).toBeVisible();
  await page.goBack();
  answerCampaigns(api);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Campaigns" }).click();
  await expect(page.locator("main h1")).toHaveText("Campaigns");
});

test("the ways to the page: a report's cluster in its details panel, and the cluster picker's 'Create a cluster on the Clusters page'", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReport(api);
  await page.goto(`${REPORT}?panel=details`);
  const panel = details(page);
  // The report's cluster, as the report's fixture has it: number 1.
  const service = new Service({
    clusters: [
      { id: 2, name: "Mail tenant consent phishing", notes: null, members: [R.oauth] },
      { id: 1, name: "Build pipeline intrusions", notes: BUILD_NOTES, members: [R.supply, R.mirror] },
    ],
  });
  const link = panel.getByRole("link", { name: "Build pipeline intrusions" });
  await expect(link).toHaveAttribute("href", "/app/clusters/1");
  await panel.getByRole("button", { name: "Change cluster" }).click();
  const create = panel.getByRole("link", { name: "Create a cluster on the Clusters page" });
  await expect(create).toHaveAttribute("href", "/app/clusters");
  answerClusters(api, service);
  await link.click();
  await expect(page).toHaveURL(/\/app\/clusters\/1$/);
  await expect(title(page)).toHaveText("Clusters");
  await expect(clusterName(page)).toHaveText("Build pipeline intrusions");
  await expect(shownRow(page)).toHaveText(["Build pipeline intrusions2 reports"]);
  await expect(notes(page)).toHaveValue(BUILD_NOTES);
  await expect(members(page)).toHaveCount(2);
  await expect(page.getByRole("navigation", { name: "Main" }).locator('[aria-current="page"]')).toHaveText([
    "Clusters",
  ]);

  // Back on the report, by keyboard: the picker's way to Clusters, where one is made.
  answerReport(api);
  await page.goBack();
  await details(page).getByRole("button", { name: "Change cluster" }).click();
  answerClusters(api, service);
  await details(page).getByRole("link", { name: "Create a cluster on the Clusters page" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/clusters\/2$/);
  await expect(title(page)).toHaveText("Clusters");
  await expect(rows(page)).toHaveCount(2);
  await expect(newButton(page)).toBeVisible();
  await expect(clusterName(page)).toHaveText("Mail tenant consent phishing");
});

test("leaving the page gives up what it was reading", async ({ page, api }) => {
  await signIn(page, api);
  const service = answerClusters(api);
  answerCampaigns(api);
  const never = held<void>();
  api.answer("get", "/clusters/{cluster_id}", async () => {
    await never.promise;
    return service.detail(K.build)!;
  });
  await page.goto(LIST);
  await expect.poll(() => clusterReads(api).length).toBe(1);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Campaigns" }).click();
  await expect(page.locator("main h1")).toHaveText("Campaigns");
  await expect.poll(() => clusterReads(api)[0]!.aborted).toBe(true);
  never.release();
  await expect(page.locator("main h1")).toHaveText("Campaigns");
});

test("the key lost while the page is shown: the key dialog over the page, and a new key reads everything again", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true });
  await expect(clusterName(page)).toHaveText("Build pipeline intrusions");
  api.answer("get", "/clusters", unauthenticated);
  await setVisible(page, false);
  await setVisible(page, true);
  await keyAsked(page);
  await expect(keyDialog(page)).toBeVisible();
  // What was read stays under it; nothing that writes is offered.
  await expect(page.locator("main section h2")).toHaveText("Build pipeline intrusions");
  await expect(page.locator("main section button")).toHaveText(["Show all 4 behaviors and 3 technical details"]);
  await expect(page.locator("main > div > button")).toHaveCount(0);
  answerClusters(api, service);
  api.answer("get", "/keys/current", READER);
  const lists = listReads(api).length;
  await enterKey(page, "a-reader-key", READER);
  await expect.poll(() => listReads(api).length).toBe(lists + 1);
  await expect(clusterName(page)).toHaveText("Build pipeline intrusions");
  await expect(blocks(page)).toHaveCount(2);
  await expect(newButton(page)).toHaveCount(0);
  expect(writes(api)).toEqual([]);
});
