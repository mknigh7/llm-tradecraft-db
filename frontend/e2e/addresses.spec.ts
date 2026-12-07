// Every address of the route table loads when it is opened directly
// (design 8.6, "Addresses"), inside the shell, with its navigation item
// marked. A page that is not built yet says so.
import { answerAttack } from "./data/attack";
import { answerBrief, brief, Service as Briefs } from "./data/briefs";
import { answerCampaign, answerCampaigns, detail, NOVEMBER, Service } from "./data/campaigns";
import { answerClusters, Service as Clusters } from "./data/clusters";
import { answerEntities, ENTITIES, entity, Service as Entities } from "./data/entities";
import { answerFeeds, VENDOR_ONE } from "./data/feeds";
import { answerJobs } from "./data/jobList";
import { answerReport, report, TITLE } from "./data/report";
import { answerReports } from "./data/reports";
import { answerReviewFigures, selecting, TITLE as SELECTED } from "./data/reviewFigures";
import { answerReviewText, draft, reviewed, TITLE as REVIEWED } from "./data/reviewText";
import { FILTERS_ONLY } from "./data/search";
import { expect, keyInUse, signIn, test } from "./fixtures";

// Reports is where several of these tests arrive, and it is built: what
// it reads when it opens is answered for all of them. So is the page
// after a search, which reads the same numbers and releases and makes its
// search (here one without a query). A report's three tabs are built as
// its shell and read the report, its evidence and the releases.
// Add a report and the review queue: the first reads the newest reports,
// the second the reports that wait (answered here by the list above, state
// by state) and the names.
// Confirm text reads the report, the drafts that wait, the draft and the
// conversion: its own test answers them.
// Select figures reads the report, the reports that wait, the figures and
// their pictures: likewise.
// Campaigns and a campaign's page: the first reads the campaigns, the
// second a campaign and its briefs.
// A brief's page reads the brief and its campaign's versions.
// Entities and Clusters are each one page at its list's address and at an
// entity's or a cluster's, under the list's heading; their own tests below
// answer what they read.
test.beforeEach(({ api }) => {
  answerBrief(api, new Briefs([brief({ id: 2, campaign: { id: 3, name: NOVEMBER } })]));
  answerCampaigns(api);
  answerCampaign(api, new Service({ campaign: detail({ id: 3 }) }));
  answerReports(api);
  api.answer("post", "/search", FILTERS_ONLY);
  answerReport(api, { report: report({ id: 17 }) });
  api.answer("get", "/mentions", []);
});

// The address, the heading it shows, and the navigation item marked.
const ADDRESSES: [string, string, string | null][] = [
  ["reports", "Report inventory · newest first", "Reports"],
  ["reports/new", "Add a report", "Reports"],
  // A report's tabs show the report's title as their heading.
  ["reports/17", TITLE, "Reports"],
  ["reports/17/text", TITLE, "Reports"],
  ["reports/17/figures", TITLE, "Reports"],
  ["search", "4 reports · newest first · quality 0.30 and above", "Reports"],
  ["review", "Review queue", "Review queue"],
  // Confirm text shows the report's title as its heading.
  ["review/9/text", REVIEWED, "Review queue"],
  // Select figures shows the report's title as its heading.
  ["review/9/figures", SELECTED, "Review queue"],
  ["campaigns", "Campaigns", "Campaigns"],
  // A campaign's page shows the campaign's name as its heading.
  ["campaigns/3", NOVEMBER, "Campaigns"],
  // A brief's page shows the brief's version as its heading.
  ["briefs/2", "Emulation brief · version 3", "Campaigns"],
  ["entities", "Entities", "Entities"],
  // An entity is shown beside its kind's list, under the page's heading.
  ["entities/tool/5", "Entities", "Entities"],
  ["clusters", "Clusters", "Clusters"],
  // A cluster is shown beside the list, under the page's heading.
  ["clusters/4", "Clusters", "Clusters"],
  ["feeds", "Feeds", "Feeds"],
  ["feeds/new", "Add a feed", "Feeds"],
  // A feed's page shows the feed's name as its heading.
  ["feeds/1", VENDOR_ONE, "Feeds"],
  ["jobs", "Jobs", "Jobs"],
  ["attack", "ATT&CK releases", "ATT&CK releases"],
  ["_trial/pickers", "Pickers", null],
  ["_trial/editor", "Editor", null],
  // The address that has no page shows the placeholder, with its name.
  ["_trial/unbuilt", "Trial: a page not built", "Reports"],
];

const NAV = [
  "Reports",
  "Review queue",
  "Entities",
  "Campaigns",
  "Clusters",
  "Feeds",
  "Jobs",
  "ATT&CK releases",
];

for (const [address, heading, marked] of ADDRESSES) {
  test(`/app/${address} loads when opened directly`, async ({ page, api }) => {
    await signIn(page, api);
    if (address === "review/9/text") {
      // A draft with no heading of its own: the preview draws a draft's "# …" as a heading too.
      answerReviewText(api, { report: reviewed({ id: 9 }), draft: draft("Text to review.") });
    }
    if (address === "review/9/figures") answerReviewFigures(api, { report: selecting({ id: 9 }) });
    if (address.startsWith("entities")) {
      answerEntities(
        api,
        new Entities([...ENTITIES.filter((one) => one.id !== 5), entity(5, "tool", "Tool five")]),
      );
    }
    if (address.startsWith("clusters")) {
      answerClusters(
        api,
        new Clusters({ clusters: [{ id: 4, name: "Cluster four", notes: null, members: [] }] }),
      );
    }
    // Jobs and ATT&CK releases read their own.
    if (address === "jobs") answerJobs(api);
    // The feed pages read their own.
    if (address.startsWith("feeds")) answerFeeds(api);
    if (address === "attack") answerAttack(api);
    const response = await page.goto(`/app/${address}`);
    expect(response!.status()).toBe(200);
    // Entities and Clusters lead on from their list's address to the
    // first entity's and the first cluster's: what is shown is always what
    // the address names.
    // Jobs leads on to its first job in the same way.
    const leads: Record<string, string> = {
      entities: "entities/actor/1",
      clusters: "clusters/4",
      jobs: "jobs\\?job=431",
    };
    await expect(page).toHaveURL(new RegExp(`/app/${leads[address] ?? address}$`));
    await expect(page.getByRole("heading", { level: 1, name: heading, exact: true })).toBeVisible();
    // The entity and the cluster of the address are the ones shown.
    if (address === "entities/tool/5") {
      await expect(page.getByRole("heading", { level: 2, name: "Tool five", exact: true })).toBeVisible();
    }
    if (address === "clusters/4") {
      await expect(page.getByRole("heading", { level: 2, name: "Cluster four", exact: true })).toBeVisible();
    }

    // The shell: the name, the navigation in the artboards' order, the key.
    await expect(page.getByRole("link", { name: "tradecraft_db" })).toHaveAttribute(
      "href",
      "/app/reports",
    );
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link")).toHaveText(NAV);
    await expect(keyInUse(page)).toHaveAttribute("href", "/app/key");

    // The current item, and only it, is marked as the artboards draw it.
    const current = nav.locator('[aria-current="page"]');
    if (marked === null) {
      await expect(current).toHaveCount(0);
    } else {
      await expect(current).toHaveText([marked]);
      await expect(current).toHaveCSS("color", "rgb(255, 255, 255)");
      await expect(current).toHaveCSS("font-weight", "600");
      await expect(current).toHaveCSS("border-bottom", "2px solid rgb(242, 163, 58)");
    }
    for (const label of NAV.filter((item) => item !== marked)) {
      const item = nav.getByRole("link", { name: label, exact: true });
      await expect(item).toHaveCSS("color", "rgb(169, 178, 191)");
      await expect(item).toHaveCSS("font-weight", "400");
      await expect(item).toHaveCSS("border-bottom-width", "0px");
    }
    // Only the key was asked about: a page that is not built reads nothing.
    // Reports, the page after a search, a report's tabs, Add a report and
    // the review queue are built and read their own (reports.spec.ts,
    // search.spec.ts, report.spec.ts, add.spec.ts, queue.spec.ts,
    // review.text.spec.ts and review.figures.spec.ts assert what).
    // Campaigns and a campaign's page are built too (campaigns.spec.ts and
    // campaign.spec.ts assert what they read), and so is a brief's page
    // (brief.spec.ts), and Entities and Clusters (entities.spec.ts,
    // clusters.spec.ts).
    const BUILT = [
      "reports",
      "search",
      "reports/new",
      "review",
      "review/9/text",
      "review/9/figures",
      "campaigns",
      "campaigns/3",
      "briefs/2",
      "entities",
      "entities/tool/5",
      "clusters",
      "clusters/4",
      "jobs",
      "attack",
      // The feed pages (feeds.spec.ts, feed.spec.ts and feeds.add.spec.ts
      // assert what they read).
      "feeds",
      "feeds/new",
      "feeds/1",
    ];
    if (!BUILT.includes(address) && !address.startsWith("reports/17")) {
      expect(api.log().filter((line) => line !== "GET /keys/current")).toEqual([]);
    }
  });
}

test("a page that is not built yet says so", async ({ page, api }) => {
  await signIn(page, api);
  // Every page is built. The placeholder stays for an address
  // that has no page: `_trial/unbuilt` is that address.
  await page.goto("/app/_trial/unbuilt");
  await expect(page.getByRole("main")).toHaveText("Trial: a page not builtThis page is not built yet.");
});

test("/app/ itself is Reports", async ({ page, api }) => {
  await signIn(page, api);
  await page.goto("/app/");
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Report inventory · newest first" }),
  ).toBeVisible();
});

for (const address of [
  "no/such/page",
  "reports/abc",
  "reports/0",
  "reports/17/other",
  "entities/group/5",
  "review/9",
  "key/more",
]) {
  test(`/app/${address} is not found, inside the shell`, async ({ page, api }) => {
    await signIn(page, api);
    await page.goto(`/app/${address}`);
    await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
    await expect(page.getByRole("main")).toContainText("Nothing is at this address.");
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link")).toHaveText(NAV);
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(0);
    // Its one link goes to Reports.
    await page.getByRole("main").getByRole("link", { name: "All reports" }).click();
    await expect(page).toHaveURL(/\/app\/reports$/);
  });
}

test("the navigation goes from page to page, by mouse and by keyboard", async ({ page, api }) => {
  await signIn(page, api);
  await page.goto("/app/reports");
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Campaigns" }).click();
  await expect(page).toHaveURL(/\/app\/campaigns$/);
  await expect(nav.locator('[aria-current="page"]')).toHaveText(["Campaigns"]);

  // By keyboard: the name first, then the items in order, then the key.
  await page.getByRole("link", { name: "tradecraft_db" }).focus();
  for (const label of NAV) {
    await page.keyboard.press("Tab");
    await expect(nav.getByRole("link", { name: label, exact: true })).toBeFocused();
  }
  await page.keyboard.press("Tab");
  await expect(keyInUse(page)).toBeFocused();
  // Jobs reads its list and leads on to its first job.
  answerJobs(api);
  await nav.getByRole("link", { name: "Jobs" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/jobs\?job=431$/);
  await expect(page.getByRole("heading", { level: 1, name: "Jobs" })).toBeVisible();
  // No page was loaded again on the way: the key was asked about once.
  expect(api.calls("get", "/keys/current")).toHaveLength(1);
});

test("a page puts its control at the right end of the header", async ({ page, api }) => {
  await signIn(page, api);
  api.answer("get", "/jobs", []);
  await page.goto("/app/_trial/errors");
  const slot = page.getByRole("banner").getByRole("link", { name: "A page's control" });
  await expect(slot).toBeVisible();
  // After the key in use, as "Add report" is drawn on Reports.
  const key = (await keyInUse(page).boundingBox())!;
  const box = (await slot.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(key.x + key.width);
  // It goes with its page.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Reports" }).click();
  await expect(slot).toHaveCount(0);
});
