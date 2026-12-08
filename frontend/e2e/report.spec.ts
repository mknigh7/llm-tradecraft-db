// A report's page, /app/reports/{id} and its two other tabs (the canvas's
// ReportDetail artboard): the shell the three tabs share. The read of the
// report with its loading, not-found and failing states; the header in
// every state; the notice of the newest job and the polling that follows it
// to its end; the tabs; the details panel; the "⋯" menu with the copy and
// the download; the roles; the key. The evidence tab and its panels are in
// report.evidence.spec.ts.
import type { Page } from "@playwright/test";
import { OPERATOR, READER, SUBMITTER, type CurrentKey } from "./data/keys";
import {
  answerReport,
  B,
  ENRICHED,
  ENRICHED_COPIED,
  evidence,
  ID,
  JOB_KINDS,
  latestJob,
  report,
  REPORT_STATES,
  TITLE,
  unready,
  type Evidence,
  type Given,
} from "./data/report";
import { answerReports, CLUSTERS, RELEASES } from "./data/reports";
import { answerPickers, RESULTS, SAMPLE_ADDRESS } from "./data/search";
import {
  expect,
  held,
  keyDialog,
  keyInUse,
  noAnswer,
  noKey,
  raw,
  refuse,
  setVisible,
  signIn,
  storedKey,
  TEST_KEY,
  test,
} from "./fixtures";
import { endsWith } from "./support/address";
import type { Api } from "./support/api";

const START = new Date("2026-11-13T10:00:00Z");
const down = () => refuse(503, "unavailable", "The service is temporarily unavailable.");
const limited = (seconds: number) =>
  refuse(429, "rate_limited", "Too many requests.", undefined, { "Retry-After": String(seconds) });
const unauthenticated = () => refuse(401, "unauthenticated", "A valid API key is required.");
const notFound = (what = "Report") => refuse(404, "not_found", `${what} not found.`);

const ADDRESS = `/app/reports/${ID}`;

async function open(
  page: Page,
  api: Api,
  given: Given & { who?: CurrentKey; address?: string } = {},
) {
  await signIn(page, api, given.who ?? OPERATOR);
  answerReport(api, given);
  await page.goto(given.address ?? ADDRESS);
}

/** The page's clock stopped before it opens; the test moves it. */
async function stopClock(page: Page) {
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
}

const main = (page: Page) => page.locator("main");
const title = (page: Page) => page.getByRole("heading", { level: 1 });
const tabs = (page: Page) => page.getByRole("navigation", { name: "Report sections" });
const cards = (page: Page) => page.locator('section[aria-label="Behaviors"] > button');
const jobNotice = (page: Page) => main(page).getByRole("status").filter({ hasText: "as job #" });
const topNotice = (page: Page) => page.locator("main > [role=status]").first();
const details = (page: Page) => page.getByRole("dialog", { name: "Report details" });
const detailsButton = (page: Page) => page.getByRole("button", { name: "Report details" });
const menuButton = (page: Page) => page.getByRole("button", { name: "More actions" });
const item = (page: Page, name: string) => page.getByRole("menuitem", { name, exact: true });
const reads = (api: Api) => api.calls("get", "/reports/{report_id}");
const evidenceReads = (api: Api) => api.calls("get", "/reports/{report_id}/evidence");

// Opening.

test("the report as the service gives it: the header, the tabs, and what was asked", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(title(page)).toHaveText(TITLE);
  await expect(page.getByRole("navigation", { name: "Main" }).locator('[aria-current="page"]')).toHaveText(
    ["Reports"],
  );
  await expect(cards(page)).toHaveCount(5);

  // What it asked: the report, its evidence, the releases; nothing else.
  expect(api.log().sort()).toEqual(
    [
      "GET /attack/versions",
      "GET /keys/current",
      `GET /reports/${ID}`,
      `GET /reports/${ID}/evidence`,
    ].sort(),
  );
  expect(reads(api)[0]).toMatchObject({ params: { report_id: String(ID) }, query: {}, key: TEST_KEY });
  expect(evidenceReads(api)[0]).toMatchObject({ params: { report_id: String(ID) }, query: {} });

  // The header, as drawn.
  const head = main(page);
  await expect(head.locator("h1 + p")).toHaveText(
    "Sample Publisher Five · published 2026-10-22 · Lazarus Group",
  );
  await expect(head.getByText("ready", { exact: true })).toBeVisible();
  await expect(head.getByText("quality 0.91", { exact: true })).toBeVisible();
  await expect(detailsButton(page)).toBeVisible();
  await expect(menuButton(page)).toBeVisible();
  // No job under way and none failed: no notice.
  await expect(jobNotice(page)).toHaveCount(0);
  // Opened by its address: the way back is Reports.
  await expect(head.getByRole("link", { name: "← Reports" })).toHaveAttribute("href", "/app/reports");

  // The tabs, with the numbers of the report's summary; the current one marked.
  await expect(tabs(page).getByRole("link")).toHaveText(["Behaviors 31", "Full text", "Figures 4"]);
  await expect(tabs(page).locator('[aria-current="page"]')).toHaveText(["Behaviors 31"]);
  await expect(tabs(page).getByRole("link", { name: "Full text" })).toHaveAttribute(
    "href",
    `/app/reports/${ID}/text`,
  );
  await expect(tabs(page).getByRole("link", { name: "Figures 4" })).toHaveAttribute(
    "href",
    `/app/reports/${ID}/figures`,
  );
});

test("a report with almost nothing: its number as the title, and no line under it", async ({
  page,
  api,
}) => {
  await open(page, api, {
    report: report({
      title: null,
      publisher: null,
      published_on: null,
      actors: [],
      quality: null,
      summary: null,
      active_extraction_id: null,
      latest_job: null,
    }),
  });
  await expect(title(page)).toHaveText(`Report ${ID}`);
  await expect(main(page).locator("h1 + p")).toHaveCount(0);
  await expect(main(page).getByText(/^quality/)).toHaveCount(0);
  await expect(tabs(page).getByRole("link")).toHaveText(["Behaviors", "Full text", "Figures"]);
});

const CHIP: Record<(typeof REPORT_STATES)[number], string> = {
  ingesting: "ingesting",
  awaiting_review: "awaiting review",
  capturing_figures: "capturing figures",
  awaiting_figure_selection: "figure selection",
  enriching: "enriching",
  ready: "ready",
  failed: "failed",
};
const WAITS: Record<(typeof REPORT_STATES)[number], string> = {
  ingesting: "The report is being fetched and converted.",
  awaiting_review: "The converted text waits to be confirmed. The evidence is extracted after that.",
  capturing_figures: "The figures of the report are being captured.",
  awaiting_figure_selection: "The figures wait to be selected. The evidence is extracted after that.",
  enriching: "The evidence is being extracted.",
  ready: "The report has no published evidence.",
  failed: "A stage failed before any evidence was published.",
};

for (const state of REPORT_STATES) {
  test(`a report that is ${state} and has no evidence says what it waits for, and asks for none`, async ({
    page,
    api,
  }) => {
    await open(page, api, { report: unready(state) });
    await expect(title(page)).toHaveText(TITLE);
    await expect(main(page).locator("h1 ~ div").first().locator("span").first()).toHaveText(CHIP[state]);
    await expect(main(page).getByText("No evidence yet", { exact: true })).toBeVisible();
    await expect(main(page).getByText(WAITS[state], { exact: true })).toBeVisible();
    await expect(cards(page)).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Filter behaviors" })).toHaveCount(0);
    // The service would answer a conflict: the evidence is not asked for.
    await expect.poll(() => evidenceReads(api).length).toBe(0);
    // An operator is shown the way to the review page a waiting report needs.
    const review = main(page).getByRole("link", { name: /^(Confirm the text|Select the figures)$/ });
    if (state === "awaiting_review") {
      await expect(review).toHaveText("Confirm the text");
      await expect(review).toHaveAttribute("href", `/app/review/${ID}/text`);
    } else if (state === "awaiting_figure_selection") {
      await expect(review).toHaveText("Select the figures");
      await expect(review).toHaveAttribute("href", `/app/review/${ID}/figures`);
    } else {
      await expect(review).toHaveCount(0);
    }
  });
}

test("a ready report shows its chip as drawn, beside its evidence", async ({ page, api }) => {
  await open(page, api);
  const chip = main(page).getByText("ready", { exact: true });
  await expect(chip).toHaveCSS("background-color", "rgb(18, 48, 31)");
  await expect(chip).toHaveCSS("color", "rgb(127, 214, 168)");
  await expect(chip).toHaveCSS("padding", "4px 10px");
});

test("the page by keyboard: the way back, the header's buttons, the tabs, the filter, the behaviors", async ({
  page,
  api,
}) => {
  await open(page, api, { evidence: evidence("remapped"), report: report({ latest_job: null }) });
  await expect(cards(page)).toHaveCount(5);
  const order = [
    main(page).getByRole("link", { name: "← Reports" }),
    detailsButton(page),
    // The operator's controls that change the report.
    main(page).getByRole("button", { name: "Link to campaign" }),
    menuButton(page),
    main(page).getByRole("link", { name: "Show them" }),
    main(page).getByRole("button", { name: "Re-run technique mapping" }),
    tabs(page).getByRole("link", { name: "Behaviors 31" }),
    tabs(page).getByRole("link", { name: "Full text" }),
    tabs(page).getByRole("link", { name: "Figures 4" }),
    page.getByRole("button", { name: "All", exact: true }),
    page.getByRole("button", { name: "Not verified", exact: true }),
    page.getByRole("button", { name: "Inferred", exact: true }),
    page.getByRole("button", { name: "Mapping to check", exact: true }),
    cards(page).nth(0),
    cards(page).nth(1),
  ];
  await order[0]!.focus();
  for (const next of order.slice(1)) {
    await page.keyboard.press("Tab");
    await expect(next).toBeFocused();
  }
  // Enter on a tab goes to it.
  await tabs(page).getByRole("link", { name: "Full text" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}/text$`));
  await expect(tabs(page).locator('[aria-current="page"]')).toHaveText(["Full text"]);
});

// The newest job.

test("a mapping run that is queued: the artboard's notice, and the way to the job", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await open(page, api, { report: report({ latest_job: latestJob(433, "technique_mapping", "queued") }) });
  await expect(jobNotice(page)).toHaveText(
    "Technique mapping is queued as job #433. The mappings shown here stay in place until it succeeds.Open the job",
  );
  await expect(jobNotice(page).getByRole("link", { name: "Open the job" })).toHaveAttribute(
    "href",
    "/app/jobs?job=433",
  );
  await expect(jobNotice(page)).toHaveCSS("background-color", "rgb(22, 38, 63)");
  await expect(jobNotice(page)).toHaveCSS("border-top-color", "rgb(38, 45, 56)");
  await expect(jobNotice(page).getByRole("link")).toHaveCSS("color", "rgb(143, 192, 255)");
  // The mappings to check are not announced while a job is replacing them.
  await expect(cards(page)).toHaveCount(5);
});

test("an extraction that is running, and one waiting to be tried again", async ({ page, api }) => {
  await stopClock(page);
  await open(page, api, { report: report({ latest_job: latestJob(435, "extraction", "running") }) });
  await expect(jobNotice(page)).toHaveText(
    "Extraction is running as job #435. The behaviors shown here stay in place until the whole run has finished.Open the job",
  );
  await expect(jobNotice(page)).toHaveCSS("border-top-color", "rgb(42, 74, 120)");
  await expect(jobNotice(page).locator("span").first()).toHaveCSS("color", "rgb(143, 192, 255)");

  api.answer(
    "get",
    "/reports/{report_id}",
    report({ latest_job: latestJob(435, "extraction", "queued", "The model <b>timed out</b>.") }),
  );
  await page.clock.runFor(5000);
  await expect(jobNotice(page)).toHaveText(
    "Extraction is waiting to be tried again as job #435. The behaviors shown here stay in place until the whole run has finished. The model <b>timed out</b>.Open the job",
  );
});

for (const kind of JOB_KINDS) {
  test(`a job of the kind ${kind} that is queued is named in the notice`, async ({ page, api }) => {
    await stopClock(page);
    await open(page, api, { report: unready("enriching", { latest_job: latestJob(77, kind, "queued") }) });
    await expect(jobNotice(page)).toContainText(/^[A-Z].* is queued as job #77\./);
    await expect(jobNotice(page)).not.toContainText(kind.includes("_") ? kind : "___");
  });
}

test("a job that failed says so in red with the job's error as text; a cancelled one is muted", async ({
  page,
  api,
}) => {
  await open(page, api, {
    report: report({
      latest_job: latestJob(880, "technique_mapping", "failed", "The model gave <img src=x onerror=alert(1)> no usable answer."),
    }),
  });
  await expect(jobNotice(page)).toHaveText(
    "Technique mapping failed as job #880. What is shown here is unchanged. The model gave <img src=x onerror=alert(1)> no usable answer.Open the job",
  );
  await expect(jobNotice(page).locator("span").first()).toHaveCSS("color", "rgb(255, 154, 143)");
  await expect(main(page).locator("img")).toHaveCount(0);
  // The evidence is what it was.
  await expect(cards(page)).toHaveCount(5);
  // A job in a final state is not followed.
  await expect.poll(() => reads(api).length).toBe(1);

  api.answer("get", "/reports/{report_id}", report({ latest_job: latestJob(881, "extraction", "cancelled") }));
  await page.reload();
  await expect(jobNotice(page)).toHaveText(
    "Extraction was cancelled as job #881. What is shown here is unchanged.Open the job",
  );
  await expect(jobNotice(page).locator("span").first()).toHaveCSS("color", "rgb(201, 209, 219)");
});

test("the page follows a job to its end, every 5 seconds, and reads the evidence again", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let job = latestJob(433, "technique_mapping", "queued");
  let shown: Evidence = evidence("18.1");
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}", () => report({ latest_job: job }));
  api.answer("get", "/reports/{report_id}/evidence", () => shown);
  await page.goto(ADDRESS);
  await expect(jobNotice(page)).toContainText("is queued as job #433");
  await expect(cards(page).nth(2)).toContainText("T1055.003");
  await expect.poll(() => reads(api).length).toBe(1);
  await expect.poll(() => evidenceReads(api).length).toBe(1);

  // Not before five seconds have passed.
  await page.clock.runFor(4999);
  await expect.poll(() => reads(api).length).toBe(1);
  job = latestJob(433, "technique_mapping", "running");
  await page.clock.runFor(1);
  await expect(jobNotice(page)).toContainText("is running as job #433");
  await expect.poll(() => reads(api).length).toBe(2);
  // The evidence is not read again while the job runs.
  await expect.poll(() => evidenceReads(api).length).toBe(1);

  // The job ends, and the new mappings are in place: the tab is read again.
  job = latestJob(433, "technique_mapping", "succeeded");
  shown = evidence("20.1");
  shown.behaviors[2]!.mappings[0]!.attack_id = "T1055.012";
  await page.clock.runFor(5000);
  await expect(jobNotice(page)).toHaveCount(0);
  await expect(cards(page).nth(2)).toContainText("T1055.012");
  await expect.poll(() => reads(api).length).toBe(3);
  await expect.poll(() => evidenceReads(api).length).toBe(2);

  // A job in a final state means the chain has stopped: nothing more is asked.
  await page.clock.runFor(120_000);
  await expect.poll(() => reads(api).length).toBe(3);
  await expect.poll(() => evidenceReads(api).length).toBe(2);
});

test("a chain of jobs is followed from one stage to the next; a hidden tab asks nothing", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let job = latestJob(435, "extraction", "running");
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}", () => report({ latest_job: job }));
  await page.goto(ADDRESS);
  await expect(jobNotice(page)).toContainText("Extraction is running as job #435");
  // The stage ends and queues the next: the page goes on following.
  job = latestJob(436, "technique_mapping", "queued");
  await page.clock.runFor(5000);
  await expect(jobNotice(page)).toContainText("Technique mapping is queued as job #436");
  await expect.poll(() => evidenceReads(api).length).toBe(1);

  await setVisible(page, false);
  await page.clock.runFor(60_000);
  await expect.poll(() => reads(api).length).toBe(2);
  // Seen again, it asks at once.
  job = latestJob(437, "indexing", "succeeded");
  await setVisible(page, true);
  await expect(jobNotice(page)).toHaveCount(0);
  await expect.poll(() => reads(api).length).toBe(3);
  // The evidence is read again: once because the tab was away, and once
  // more, in place of that, because the job it followed has ended.
  await expect.poll(() => evidenceReads(api).filter((call) => !call.aborted).length).toBeGreaterThanOrEqual(2);
  expect(evidenceReads(api).length).toBeLessThanOrEqual(3);
});

test("a ready report with no job under way is read again when the tab is seen again, and not otherwise", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await open(page, api);
  await expect(cards(page)).toHaveCount(5);
  await page.clock.runFor(300_000);
  await expect.poll(() => reads(api).length).toBe(1);
  await setVisible(page, false);
  await setVisible(page, true);
  await expect.poll(() => reads(api).length).toBe(2);
  await expect.poll(() => evidenceReads(api).length).toBe(2);
  await expect.poll(() => api.calls("get", "/attack/versions").length).toBe(2);
});

test("a job goes on being followed from one tab to the next, without the report being read anew", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await open(page, api, { report: report({ latest_job: latestJob(435, "extraction", "running") }) });
  await expect(jobNotice(page)).toContainText("Extraction is running as job #435");
  await page.clock.runFor(3000);
  await tabs(page).getByRole("link", { name: "Full text" }).click();
  await expect(main(page).getByRole("region", { name: "Confirmed text" })).toBeVisible();
  // The notice is on the tab, and the wait is the one that was running.
  await expect(jobNotice(page)).toContainText("Extraction is running as job #435");
  await expect.poll(() => reads(api).length).toBe(1);
  await page.clock.runFor(1999);
  expect(reads(api)).toHaveLength(1);
  await page.clock.runFor(1);
  await expect.poll(() => reads(api).length).toBe(2);
});

// Failures of the report's own read.

test("a number in the address that no report can have is not found, and nothing is asked for", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api);
  // Beyond what a number holds exactly: asking for it would ask for another report.
  await page.goto("/app/reports/9007199254740993");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Report 9007199254740993 was not found");
  await expect(main(page)).toContainText("No report has that number.");
  expect(api.log()).toEqual(["GET /keys/current"]);
  await page.goto("/app/reports/9007199254740993/text");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Report 9007199254740993 was not found");
  await main(page).getByRole("link", { name: "All reports" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
});

test("a report that does not exist is the whole page, with the service's message", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReport(api);
  answerReports(api);
  api.answer("get", "/reports/{report_id}", () => notFound());
  await page.goto(ADDRESS);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Report ${ID} was not found`);
  await expect(main(page)).toContainText("Report not found.");
  await expect(tabs(page)).toHaveCount(0);
  // Nothing of the report is asked for, and it is not asked for again.
  await expect.poll(() => evidenceReads(api).length).toBe(0);
  await expect.poll(() => reads(api).length).toBe(1);
  await main(page).getByRole("link", { name: "All reports" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
});

test("a report deleted while its job is followed: the page says it is gone and stops asking", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let gone = false;
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}", () =>
    gone ? notFound() : report({ latest_job: latestJob(435, "extraction", "running") }),
  );
  await page.goto(ADDRESS);
  await expect(cards(page)).toHaveCount(5);
  gone = true;
  await page.clock.runFor(5000);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Report ${ID} was not found`);
  await expect(cards(page)).toHaveCount(0);
  await page.clock.runFor(120_000);
  await expect.poll(() => reads(api).length).toBe(2);
});

test("the report cannot be read when the page opens: the whole page, which tries again", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let answer: "down" | "up" = "down";
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}", () => (answer === "down" ? down() : report()));
  await page.goto(ADDRESS);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("The page could not be loaded");
  await expect(main(page)).toContainText("The page tries again in 5 seconds.");
  await expect.poll(() => evidenceReads(api).length).toBe(0);
  answer = "up";
  await main(page).getByRole("button", { name: "Try again now" }).click();
  await expect(title(page)).toHaveText(TITLE);
  await expect(cards(page)).toHaveCount(5);
});

test("a poll that fails leaves the page as it is under the notice, and waits as the service asked", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let answer: "up" | "limited" | "down" = "up";
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}", () =>
    answer === "limited"
      ? limited(60)
      : answer === "down"
        ? down()
        : report({ latest_job: latestJob(435, "extraction", "running") }),
  );
  await page.goto(ADDRESS);
  await expect(cards(page)).toHaveCount(5);
  answer = "limited";
  await page.clock.runFor(5000);
  await expect(topNotice(page)).toContainText("Too many requests.");
  await expect(topNotice(page)).toContainText("The page tries again in 60 seconds.");
  await expect(title(page)).toHaveText(TITLE);
  await expect(cards(page)).toHaveCount(5);
  await expect.poll(() => reads(api).length).toBe(2);
  // Not before the minute is over, also when the tab is hidden and seen again.
  await setVisible(page, false);
  await setVisible(page, true);
  await page.clock.runFor(59_000);
  await expect.poll(() => reads(api).length).toBe(2);
  answer = "up";
  await page.clock.runFor(1000);
  await expect(topNotice(page)).not.toContainText("Too many requests.");
  await expect.poll(() => reads(api).length).toBe(3);

  // The service is down: 5 seconds, then 10; "Try again now" asks at once.
  answer = "down";
  await page.clock.runFor(5000);
  await expect(topNotice(page)).toContainText("The service is not available.");
  await page.clock.runFor(5000);
  await expect.poll(() => reads(api).length).toBe(5);
  await expect(topNotice(page)).toContainText("The page tries again in 10 seconds.");
  answer = "up";
  await topNotice(page).getByRole("button", { name: "Try again now" }).click();
  await expect(page.locator("main > [role=status]").filter({ hasText: "not available" })).toHaveCount(0);
  await expect.poll(() => reads(api).length).toBe(6);
});

// The reads beside the report's own.

test("the evidence cannot be read when the page opens: it says so in its place, and the page stays", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let answer: "down" | "up" = "down";
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}/evidence", () => (answer === "down" ? down() : evidence()));
  await page.goto(ADDRESS);
  await expect(title(page)).toHaveText(TITLE);
  await expect(tabs(page).getByRole("link")).toHaveCount(3);
  const failing = main(page).getByRole("status").filter({ hasText: "The service is not available." });
  await expect(failing).toHaveCount(1);
  await expect(failing).toContainText("The page tries again in 5 seconds.");
  await expect(cards(page)).toHaveCount(0);
  // The details panel still opens, without what the evidence would add.
  await detailsButton(page).click();
  await expect(details(page)).toContainText("Computed score. No override.");
  await page.keyboard.press("Escape");
  answer = "up";
  await page.clock.runFor(5000);
  await expect(cards(page)).toHaveCount(5);
  await expect(failing).toHaveCount(0);
  await expect.poll(() => evidenceReads(api).length).toBe(2);
});

test("the evidence refused: the service's message in its place, and it is not asked again", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}/evidence", () =>
    refuse(409, "conflict", "The report has no published <b>evidence</b> yet."),
  );
  await page.goto(ADDRESS);
  await expect(title(page)).toHaveText(TITLE);
  await expect(main(page).getByRole("alert")).toHaveText("The report has no published <b>evidence</b> yet.");
  await expect(tabs(page).getByRole("link")).toHaveCount(3);
  await page.clock.runFor(120_000);
  await expect.poll(() => evidenceReads(api).length).toBe(1);
});

test("the evidence fails when the tab is seen again: the notice at the top, and what was read stays", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let answer: "up" | "down" = "up";
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}/evidence", () => (answer === "down" ? down() : evidence()));
  await page.goto(ADDRESS);
  await expect(cards(page)).toHaveCount(5);
  answer = "down";
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(topNotice(page)).toContainText("The service is not available.");
  await expect(topNotice(page)).toContainText("What you see was loaded earlier.");
  await expect(cards(page)).toHaveCount(5);
  answer = "up";
  await page.clock.runFor(5000);
  await expect(page.locator("main > [role=status]").filter({ hasText: "not available" })).toHaveCount(0);
});

test("a job that ends while the evidence waits after 'too many requests' does not cut the wait short", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let job = latestJob(433, "technique_mapping", "running");
  let answer: "up" | "limited" = "up";
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}", () => report({ latest_job: job }));
  api.answer("get", "/reports/{report_id}/evidence", () => (answer === "limited" ? limited(60) : evidence()));
  await page.goto(ADDRESS);
  await expect(cards(page)).toHaveCount(5);
  // The evidence is refused for a minute when the tab is seen again.
  answer = "limited";
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(topNotice(page)).toContainText("Too many requests.");
  const asked = evidenceReads(api).length;
  // The job ends meanwhile: the evidence keeps the wait the service asked for.
  job = latestJob(433, "technique_mapping", "succeeded");
  await page.clock.runFor(5000);
  await expect(jobNotice(page)).toHaveCount(0);
  await page.clock.runFor(50_000);
  await expect.poll(() => evidenceReads(api).length).toBe(asked);
  answer = "up";
  await page.clock.runFor(5000);
  await expect.poll(() => evidenceReads(api).length).toBe(asked + 1);
  await expect(page.locator("main > [role=status]").filter({ hasText: "Too many" })).toHaveCount(0);
});

test("the releases cannot be read: the notice says so, and the page is shown without them", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let answer: "down" | "up" = "down";
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/attack/versions", () => (answer === "down" ? down() : RELEASES));
  await page.goto(`${ADDRESS}?panel=details`);
  await expect(details(page)).toBeVisible();
  await expect(page.locator("main > [role=status]").first()).toContainText("The service is not available.");
  await expect(page.locator("main h1")).toHaveText(TITLE);
  await expect(page.locator('section[aria-label="Behaviors"] > button')).toHaveCount(5);
  // Without the current release the mappings are named by their own.
  await expect(details(page)).toContainText("Made against ATT&CK 18.1.");
  answer = "up";
  await page.clock.runFor(5000);
  await expect(details(page)).toContainText(
    "ATT&CK 20.1 is the current release. These mappings were made against 18.1.",
  );
  await expect(page.locator("main > [role=status]")).toHaveCount(0);
});

// The details panel.

test("'Report details' opens the panel by mouse and by keyboard; Escape closes it and the button has the focus again", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(cards(page)).toHaveCount(5);
  await expect(detailsButton(page)).toHaveAttribute("aria-expanded", "false");
  await detailsButton(page).click();
  await expect(details(page)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}\\?panel=details$`));
  // The clusters are asked for when it opens, for the number of reports.
  expect(api.calls("get", "/clusters").map((call) => call.query)).toEqual([{ limit: ["200"] }]);
  await page.keyboard.press("Escape");
  await expect(details(page)).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}$`));
  await expect(detailsButton(page)).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(details(page)).toBeVisible();
  await details(page).getByRole("button", { name: "Close" }).click();
  await expect(details(page)).toBeHidden();
  await expect(detailsButton(page)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(details(page)).toBeVisible();
  // A press beside the panel closes it.
  await page.mouse.click(200, 500);
  await expect(details(page)).toBeHidden();
  // Opening it changed the address in place: Back leaves the report.
  expect(api.calls("get", "/clusters")).toHaveLength(3);
});

test("the details panel: quality, entities, techniques, curation and the record, as the service gives them", async ({
  page,
  api,
}) => {
  await open(page, api, {
    address: `${ADDRESS}?panel=details`,
    report: report({
      campaigns: [
        { id: 3, name: "December 2026 · Remote management tool abuse", status: "planned", behaviors: 0, superseded_behaviors: 0 },
        { id: 1, name: "October 2026 · Ransomware precursor activity", status: "completed", behaviors: 2, superseded_behaviors: 0 },
      ],
    }),
  });
  const panel = details(page);
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("heading", { level: 2 })).toHaveText([
    "Quality",
    "Entities",
    "Techniques · ATT&CK 18.1",
    "Curation",
    "Record",
  ]);
  await expect(panel.getByText("0.91", { exact: true })).toHaveCSS("font-size", "32px");
  await expect(panel).toContainText(
    "3 report-supported and 2 inferred behaviors, 14 commands and scripts, 4 relevant figures.",
  );
  await expect(panel).toContainText("Computed score. No override.");
  // Each entity once; the name that waits is counted, the rejected one is not.
  await expect(panel.getByText(/^(actor|tool|malware) · /)).toHaveText([
    "actor · Lazarus Group",
    "tool · PyInstaller",
    "tool · Mimikatz",
  ]);
  await expect(panel.getByRole("link", { name: "1 mention unresolved" })).toHaveAttribute(
    "href",
    "/app/review",
  );
  // Six techniques and how many more.
  await expect(panel.getByText(/^T\d{4}/)).toHaveText([
    "T1027",
    "T1055.003",
    "T1059.004",
    "T1059.006",
    "T1072",
    "T1078",
  ]);
  await expect(panel.getByText("+ 7 more", { exact: true })).toBeVisible();
  const state = panel.getByText("ATT&CK 20.1 is the current release. These mappings were made against 18.1.");
  await expect(state).toHaveCSS("color", "rgb(246, 189, 107)");
  // Campaigns, each a link to its page.
  await expect(panel).toContainText("Linked to 2 campaigns");
  await expect(panel.getByRole("link", { name: "December 2026 · Remote management tool abuse" })).toHaveAttribute(
    "href",
    "/app/campaigns/3",
  );
  await expect(panel.getByRole("link", { name: "October 2026 · Ransomware precursor activity" })).toHaveAttribute(
    "href",
    "/app/campaigns/1",
  );
  // The cluster with the number of its reports, from the clusters' list.
  await expect(panel.getByText(/^Cluster:/)).toHaveText("Cluster: Build pipeline intrusions (2 reports)");
  await expect(panel.getByRole("link", { name: "Build pipeline intrusions" })).toHaveAttribute(
    "href",
    "/app/clusters/1",
  );
  await expect(panel.getByText("Tags", { exact: true })).toBeVisible();
  await expect(panel.getByText(/^(priority|sector):/)).toHaveText(["priority:high", "sector:software"]);
  // The record.
  await expect(panel).toContainText(`report ${ID} · confirmed 2026-10-23 · 412 lines`);
  await expect(panel).toContainText("extraction 88 (active) · mapped against ATT&CK 18.1 on 2026-10-23");
  await expect(panel).toContainText('same content as report 171, "Build pipeline compromise (mirror copy)"');
  await expect(panel.getByRole("link", { name: "report 171" })).toHaveAttribute("href", "/app/reports/171");
  // Its buttons, for an operator, in the order drawn (what each does is
  // in report.changes.spec.ts; a reader's panel has the first alone).
  await expect(panel.getByRole("button")).toHaveText([
    "",
    "Override score",
    "Re-run technique mapping",
    "Change campaign links",
    "Change cluster",
    "Remove",
    "Remove",
    "Add tag",
  ]);
  await expect(panel.getByRole("button", { name: "Close" })).toBeVisible();
});

test("the details panel of a report with nothing linked, tagged or clustered, and an override", async ({
  page,
  api,
}) => {
  await open(page, api, {
    address: `${ADDRESS}?panel=details`,
    report: report({
      cluster: null,
      cluster_id: null,
      tags: [],
      duplicates: [],
      actors: [],
      quality: 0.6,
      quality_override: 0.6,
      techniques: ["T1078"],
    }),
    evidence: evidence("18.1", { mentions: [] }),
  });
  const panel = details(page);
  await expect(panel.getByText("0.60", { exact: true })).toBeVisible();
  await expect(panel).toContainText("Overridden to 0.60. The computed score is 0.91.");
  await expect(panel).toContainText("No entity is linked");
  await expect(panel.getByRole("link", { name: /unresolved/ })).toHaveCount(0);
  await expect(panel.getByText("+", { exact: false }).filter({ hasText: "more" })).toHaveCount(0);
  await expect(panel).toContainText("Not linked to a campaign");
  await expect(panel).toContainText("Not in a cluster");
  await expect(panel).toContainText("No tags");
  await expect(panel).not.toContainText("same content as");
  // No cluster: the clusters are not asked for.
  expect(api.calls("get", "/clusters")).toHaveLength(0);
});

test("the clusters cannot be read: the notice says so, and the cluster is shown without its number", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let answer: "down" | "up" = "down";
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/clusters", () => (answer === "down" ? down() : CLUSTERS));
  await page.goto(`${ADDRESS}?panel=details`);
  const panel = details(page);
  await expect(panel.getByText(/^Cluster:/)).toHaveText("Cluster: Build pipeline intrusions");
  await expect(page.locator("main > [role=status]").first()).toContainText("The service is not available.");
  answer = "up";
  await page.clock.runFor(5000);
  await expect(panel.getByText(/^Cluster:/)).toHaveText("Cluster: Build pipeline intrusions (2 reports)");
  await expect(page.locator("main > [role=status]")).toHaveCount(0);
});

test("a cluster that is not among the newest 200 is shown without a number", async ({ page, api }) => {
  await open(page, api, { address: `${ADDRESS}?panel=details`, clusters: [] });
  await expect(details(page).getByText(/^Cluster:/)).toHaveText("Cluster: Build pipeline intrusions");
});

// The menu, the copy and the download.

test("the menu by keyboard: Enter opens it, the arrows move, Escape closes it and the button has the focus", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(cards(page)).toHaveCount(5);
  await menuButton(page).focus();
  await page.keyboard.press("Enter");
  // The seven items of the artboard, in its order, for an operator.
  await expect(page.getByRole("menuitem")).toHaveText([
    "Copy enriched Markdown",
    "Edit metadata",
    "Download original PDF",
    "Jobs for this report",
    "Re-run technique mapping",
    "Re-run extraction",
    "Delete report",
  ]);
  await expect(item(page, "Jobs for this report")).toHaveAttribute("href", `/app/jobs?report=${ID}`);
  // Opened by the keyboard, the first item has the focus.
  await expect(item(page, "Copy enriched Markdown")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(item(page, "Edit metadata")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(item(page, "Download original PDF")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(item(page, "Jobs for this report")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(menuButton(page)).toBeFocused();
  // Nothing was asked for by opening it.
  expect(api.calls("get", "/reports/{report_id}/enriched")).toHaveLength(0);
  expect(api.calls("get", "/reports/{report_id}/original")).toHaveLength(0);
});

test("a file that is not a PDF is 'Download original'", async ({ page, api }) => {
  await open(page, api, { report: report({ mime_type: "text/html", filename: "page.html" }) });
  await menuButton(page).click();
  await expect(page.getByRole("menuitem")).toHaveText([
    "Copy enriched Markdown",
    "Edit metadata",
    "Download original",
    "Jobs for this report",
    "Re-run technique mapping",
    "Re-run extraction",
    "Delete report",
  ]);
});

/** Records what the page gives the clipboard, and passes it on. Chromium
    and Edge ask for a permission before a page may write to the clipboard,
    which a person's browser gives a page in the tab in front and the
    test's browser does not; the test grants it. Firefox has no such
    permission to grant, and lets a page write after a press. */
async function watchClipboard(page: Page, refuse = false) {
  if (page.context().browser()?.browserType().name() === "chromium") {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  }
  await page.addInitScript((refused) => {
    const copied: string[] = [];
    (window as unknown as { __copied: string[] }).__copied = copied;
    const real = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = async (text: string) => {
      if (refused) throw new DOMException("Write permission denied.", "NotAllowedError");
      copied.push(text);
      return real(text);
    };
  }, refuse);
}
const copied = (page: Page) =>
  page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);

test("'Copy enriched Markdown' puts the enriched text on the clipboard without its line numbers", async ({
  page,
  api,
  browserName,
}) => {
  await watchClipboard(page);
  await open(page, api);
  api.answer("get", "/reports/{report_id}/enriched", ENRICHED);
  await expect(cards(page)).toHaveCount(5);
  await menuButton(page).click();
  await item(page, "Copy enriched Markdown").click();
  await expect(main(page).getByRole("status").filter({ hasText: "copied" })).toHaveText(
    "Enriched Markdown copied.",
  );
  // What was asked: the whole enriched text of this report, once.
  const calls = api.calls("get", "/reports/{report_id}/enriched");
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ params: { report_id: String(ID) }, query: {}, key: TEST_KEY });
  // What the page gave the clipboard, in every browser.
  expect(await copied(page)).toEqual([ENRICHED_COPIED]);
  // And what the clipboard then holds, where a test can read it back:
  // Chromium and Edge. Firefox asks the person before a page may read it.
  if (browserName === "chromium") {
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(ENRICHED_COPIED);
  }
  // The menu closed and the button has the focus again.
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(menuButton(page)).toBeFocused();
});

test("a copy by keyboard; a text not confirmed yet is refused beside the menu in the service's words", async ({
  page,
  api,
}) => {
  await watchClipboard(page);
  await open(page, api);
  api.answer("get", "/reports/{report_id}/enriched", () =>
    refuse(409, "conflict", "The report's text has <i>not</i> been confirmed yet."),
  );
  await expect(cards(page)).toHaveCount(5);
  await menuButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(item(page, "Copy enriched Markdown")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(main(page).getByRole("alert")).toHaveText("The report's text has <i>not</i> been confirmed yet.");
  expect(await copied(page)).toEqual([]);
  // The page is as it was.
  await expect(title(page)).toHaveText(TITLE);
  await expect(cards(page)).toHaveCount(5);
  // The next copy that works takes the message away.
  api.answer("get", "/reports/{report_id}/enriched", ENRICHED);
  await menuButton(page).click();
  await item(page, "Copy enriched Markdown").click();
  await expect(main(page).getByRole("status").filter({ hasText: "copied" })).toBeVisible();
  await expect(main(page).getByRole("alert")).toHaveCount(0);
  expect(await copied(page)).toEqual([ENRICHED_COPIED]);
});

test("a copy while the service is down, or gone: the notice, and nothing on the clipboard", async ({
  page,
  api,
}) => {
  await watchClipboard(page);
  await open(page, api);
  api.answer("get", "/reports/{report_id}/enriched", () => down());
  await expect(cards(page)).toHaveCount(5);
  await menuButton(page).click();
  await item(page, "Copy enriched Markdown").click();
  await expect(topNotice(page)).toHaveText(
    "The service is not available. Nothing was changed. Try again in a while.",
  );
  await expect(cards(page)).toHaveCount(5);
  api.answer("get", "/reports/{report_id}/enriched", () => noAnswer());
  await menuButton(page).click();
  await item(page, "Copy enriched Markdown").click();
  await expect(topNotice(page)).toContainText("No connection to the service.");
  // It is not tried again by the page.
  expect(api.calls("get", "/reports/{report_id}/enriched")).toHaveLength(2);
  expect(await copied(page)).toEqual([]);
});

test("a browser that refuses the clipboard: the page says so beside the menu", async ({ page, api }) => {
  await watchClipboard(page, true);
  await open(page, api);
  api.answer("get", "/reports/{report_id}/enriched", ENRICHED);
  await expect(cards(page)).toHaveCount(5);
  await menuButton(page).click();
  await item(page, "Copy enriched Markdown").click();
  await expect(main(page).getByRole("alert")).toHaveText(
    "The browser did not allow the copy. Choose “Copy enriched Markdown” again.",
  );
});

/** Records the object URLs the page makes and revokes. */
async function watchUrls(page: Page) {
  await page.addInitScript(() => {
    const log = { made: [] as string[], revoked: [] as string[] };
    (window as unknown as { __urls: typeof log }).__urls = log;
    const make = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (blob: Blob) => {
      const url = make(blob);
      log.made.push(url);
      return url;
    };
    URL.revokeObjectURL = (url: string) => {
      log.revoked.push(url);
      revoke(url);
    };
  });
}
const urls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __urls: { made: string[]; revoked: string[] } }).__urls);

const ORIGINAL = Buffer.from("%PDF-1.7\n<b>not a page</b>\n\u0000\u0001\u0002 the original bytes\n", "latin1");

async function read(download: import("@playwright/test").Download): Promise<Buffer> {
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

test("'Download original PDF' fetches the file with the key and saves it from an object URL, which is revoked", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await watchUrls(page);
  await open(page, api, { report: report({ latest_job: null }) });
  api.answer("get", "/reports/{report_id}/original", () =>
    raw(ORIGINAL, "application/octet-stream", {
      "Content-Disposition": `attachment; filename="report-${ID}-supply-chain.pdf"`,
      "X-Content-Type-Options": "nosniff",
    }),
  );
  await expect(cards(page)).toHaveCount(5);
  await menuButton(page).click();
  await page.clock.runFor(500);
  const saving = page.waitForEvent("download");
  await item(page, "Download original PDF").click();
  const download = await saving;
  // The file: the service's name for it, and its bytes as they were sent.
  expect(download.suggestedFilename()).toBe(`report-${ID}-supply-chain.pdf`);
  expect((await read(download)).equals(ORIGINAL)).toBe(true);
  // It came from an object URL of the page's own, never from a data: address.
  expect(download.url()).toMatch(/^blob:/);
  // The request carried the key in its header, and nothing in its address.
  const calls = api.calls("get", "/reports/{report_id}/original");
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ params: { report_id: String(ID) }, query: {}, key: TEST_KEY });
  await expect(main(page).getByRole("status").filter({ hasText: "saved" })).toHaveText(
    `The original file was saved as report-${ID}-supply-chain.pdf.`,
  );
  // One object URL was made; it is revoked half a minute later, not before.
  let seen = await urls(page);
  expect(seen.made).toHaveLength(1);
  expect(seen.made[0]).toBe(download.url());
  expect(seen.revoked).toEqual([]);
  await page.clock.runFor(30_000);
  seen = await urls(page);
  expect(seen.revoked).toEqual(seen.made);
  // The link it was saved through is not left in the page.
  await expect(page.locator("a[download]")).toHaveCount(0);
});

test("a download by keyboard, with a name the service did not make safe", async ({ page, api }) => {
  await open(page, api);
  api.answer("get", "/reports/{report_id}/original", () =>
    raw(ORIGINAL, "application/octet-stream", {
      "Content-Disposition": 'attachment; filename="../../etc/pass wd<script>.pdf"',
    }),
  );
  await expect(cards(page)).toHaveCount(5);
  await menuButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(item(page, "Copy enriched Markdown")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(item(page, "Edit metadata")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(item(page, "Download original PDF")).toBeFocused();
  const saving = page.waitForEvent("download");
  await page.keyboard.press("Enter");
  const download = await saving;
  expect(download.suggestedFilename()).toBe("etc_pass_wd_script_.pdf");
  expect((await read(download)).equals(ORIGINAL)).toBe(true);
});

test("a download with no name from the service is saved under the report's number", async ({
  page,
  api,
}) => {
  await open(page, api);
  api.answer("get", "/reports/{report_id}/original", () => raw(ORIGINAL, "application/octet-stream"));
  await expect(cards(page)).toHaveCount(5);
  await menuButton(page).click();
  const saving = page.waitForEvent("download");
  await item(page, "Download original PDF").click();
  expect((await saving).suggestedFilename()).toBe(`report-${ID}-original`);
});

test("a download the service refuses is said beside the menu, and nothing is saved", async ({
  page,
  api,
}) => {
  await watchUrls(page);
  await open(page, api);
  api.answer("get", "/reports/{report_id}/original", () =>
    refuse(409, "conflict", "The report has not been fetched yet."),
  );
  await expect(cards(page)).toHaveCount(5);
  await menuButton(page).click();
  await item(page, "Download original PDF").click();
  await expect(main(page).getByRole("alert")).toHaveText("The report has not been fetched yet.");
  await expect(title(page)).toHaveText(TITLE);

  api.answer("get", "/reports/{report_id}/original", () => notFound());
  await menuButton(page).click();
  await item(page, "Download original PDF").click();
  await expect(main(page).getByRole("alert")).toHaveText("Report not found.");
  // The page is not blanked by it.
  await expect(cards(page)).toHaveCount(5);

  api.answer("get", "/reports/{report_id}/original", () =>
    refuse(403, "forbidden", "This key may not do that."),
  );
  await menuButton(page).click();
  await item(page, "Download original PDF").click();
  await expect(main(page).getByRole("alert")).toHaveText(
    "This key is not allowed to do that. An operator key is needed.",
  );
  expect((await urls(page)).made).toEqual([]);
});

test("leaving the page gives up a download under way, and nothing is saved afterwards", async ({
  page,
  api,
}) => {
  await watchUrls(page);
  await open(page, api);
  answerReports(api);
  const gate = held();
  api.answer("get", "/reports/{report_id}/original", async () => {
    await gate.promise;
    return raw(ORIGINAL, "application/octet-stream");
  });
  await expect(cards(page)).toHaveCount(5);
  await menuButton(page).click();
  await item(page, "Download original PDF").click();
  await expect(main(page).getByRole("status").filter({ hasText: "Reading" })).toHaveText(
    "Reading the original file…",
  );
  await main(page).getByRole("link", { name: "← Reports" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect.poll(() => api.calls("get", "/reports/{report_id}/original")[0]!.aborted).toBe(true);
  gate.release();
  expect((await urls(page)).made).toEqual([]);
});

// From one report to another.

test("from a report to its duplicate: nothing of the first is shown or followed under the second", async ({
  page,
  api,
}) => {
  await stopClock(page);
  const gate = held();
  await signIn(page, api);
  answerReport(api);
  const other = report({
    id: 171,
    title: "Build pipeline compromise (mirror copy)",
    state: "awaiting_review",
    active_extraction_id: null,
    summary: null,
    quality: null,
    tags: [],
    cluster: null,
    cluster_id: null,
    latest_job: null,
    duplicates: [
      {
        id: ID,
        state: "ready",
        title: TITLE,
        ingested_at: "2026-10-22T16:40:00Z",
        same_content: true,
        same_url: false,
      },
    ],
  });
  api.answer("get", "/reports/{report_id}", async (call) => {
    if (call.params["report_id"] === "171") {
      await gate.promise;
      return other;
    }
    // The first report has a job under way and is followed.
    return report({ latest_job: latestJob(435, "extraction", "running") });
  });
  await page.goto(`${ADDRESS}?panel=details`);
  await expect(details(page)).toBeVisible();
  await details(page).getByRole("link", { name: "report 171" }).click();
  await expect(page).toHaveURL(/\/app\/reports\/171$/);

  // While the duplicate is read, nothing of the first report is on the page.
  await expect(main(page).getByRole("status")).toHaveText("Loading…");
  await expect(details(page)).toHaveCount(0);
  await expect(title(page)).toHaveCount(0);
  await expect(cards(page)).toHaveCount(0);
  await expect(jobNotice(page)).toHaveCount(0);
  // The first report is no longer followed.
  const first = () => reads(api).filter((call) => call.params["report_id"] === String(ID)).length;
  const asked = first();
  await page.clock.runFor(30_000);
  expect(first()).toBe(asked);

  gate.release();
  await expect(title(page)).toHaveText("Build pipeline compromise (mirror copy)");
  await expect(main(page).getByText("awaiting review", { exact: true })).toBeVisible();
  await expect(main(page).getByText("No evidence yet")).toBeVisible();
  await expect(jobNotice(page)).toHaveCount(0);
  await expect(cards(page)).toHaveCount(0);
  await expect(tabs(page).getByRole("link")).toHaveText(["Behaviors", "Full text", "Figures"]);
  // Its own details: no tag or cluster of the first.
  await detailsButton(page).click();
  await expect(details(page)).toContainText("No tags");
  await expect(details(page)).toContainText("Not in a cluster");
  await expect(details(page)).toContainText(`same content as report ${ID}`);
  // No evidence of the duplicate was asked for, and nothing more of the first.
  expect(evidenceReads(api).every((call) => call.params["report_id"] === String(ID))).toBe(true);
  await page.clock.runFor(30_000);
  expect(first()).toBe(asked);
});

test("an answer for the report left behind never lands on the next one", async ({ page, api }) => {
  const gate = held();
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}/evidence", async (call) => {
    if (call.params["report_id"] === String(ID)) {
      await gate.promise;
      return evidence();
    }
    return evidence("20.1", { report_id: 171, behaviors: [] });
  });
  api.answer("get", "/reports/{report_id}", (call) =>
    call.params["report_id"] === "171" ? report({ id: 171, title: "The other report", duplicates: [] }) : report(),
  );
  await page.goto(`${ADDRESS}?panel=details`);
  await expect(details(page)).toBeVisible();
  await details(page).getByRole("link", { name: "report 171" }).click();
  await expect(title(page)).toHaveText("The other report");
  await expect(main(page).getByText("Showing 0 of 0 behaviors, in report order")).toBeVisible();
  // The first report's evidence was given up, and its late answer changes nothing.
  expect(evidenceReads(api)[0]!.aborted).toBe(true);
  gate.release();
  await expect(cards(page)).toHaveCount(0);
  await expect(main(page).getByText("Showing 0 of 0 behaviors, in report order")).toBeVisible();
});

// The roles.

for (const who of [READER, SUBMITTER]) {
  test(`a ${who.role} reads the report, and is offered nothing an operator's key is needed for`, async ({
    page,
    api,
  }) => {
    await stopClock(page);
    await open(page, api, {
      who,
      report: report({ latest_job: latestJob(433, "technique_mapping", "queued") }),
    });
    await expect(title(page)).toHaveText(TITLE);
    await expect(cards(page)).toHaveCount(5);
    // The notice of the job, without the way to the Jobs page.
    await expect(jobNotice(page)).toHaveText(
      "Technique mapping is queued as job #433. The mappings shown here stay in place until it succeeds.",
    );
    await expect(main(page).getByRole("link", { name: "Open the job" })).toHaveCount(0);
    // The menu has the copy and nothing else.
    await menuButton(page).click();
    await page.clock.runFor(500);
    await expect(page.getByRole("menuitem")).toHaveText(["Copy enriched Markdown"]);
    await page.keyboard.press("Escape");
    await page.clock.runFor(500);
    // The names that wait are counted, without a link to the queue.
    await detailsButton(page).click();
    await expect(details(page)).toContainText("1 mention unresolved");
    await expect(details(page).getByRole("link", { name: /unresolved/ })).toHaveCount(0);
    expect(api.log().filter((line) => !line.startsWith("GET "))).toEqual([]);
  });

  test(`a ${who.role} is not sent to a review page from a report that waits`, async ({ page, api }) => {
    await open(page, api, { who, report: unready("awaiting_review") });
    await expect(main(page).getByText("No evidence yet")).toBeVisible();
    await expect(main(page).getByRole("link", { name: "Confirm the text" })).toHaveCount(0);
  });
}

// The key.

test("a key refused while a job is followed: the key dialog opens, the page stays, and nothing is asked without a key", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let refused = false;
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}", () =>
    refused ? unauthenticated() : report({ latest_job: latestJob(435, "extraction", "running") }),
  );
  await page.goto(ADDRESS);
  await expect(cards(page)).toHaveCount(5);
  refused = true;
  await page.clock.runFor(5000);
  await expect(keyDialog(page)).toBeVisible();
  expect(await storedKey(page)).toBeNull();
  // The page keeps what it showed.
  await expect(page.locator("main h1")).toHaveText(TITLE);
  await expect(page.locator('section[aria-label="Behaviors"] > button')).toHaveCount(5);
  // Polling has stopped.
  const before = api.log().length;
  await page.clock.runFor(60_000);
  expect(api.log().length).toBe(before);

  // With the dialog closed, the copy asks the service nothing and opens it again.
  await page.keyboard.press("Escape");
  await page.clock.runFor(1000);
  await expect(keyDialog(page)).toBeHidden();
  await expect(noKey(page)).toBeVisible();
  await menuButton(page).click();
  await page.clock.runFor(500);
  await item(page, "Copy enriched Markdown").click();
  await page.clock.runFor(1000);
  await expect(keyDialog(page)).toBeVisible();
  expect(api.log().length).toBe(before);

  // A new key: the page reads the report, its evidence and the releases again.
  refused = false;
  api.answer("get", "/keys/current", READER);
  await keyDialog(page).getByRole("textbox", { name: "API key" }).fill("ltdb_another");
  await page.keyboard.press("Enter");
  await expect(keyInUse(page, READER)).toBeVisible();
  await page.clock.runFor(1000);
  await expect(keyDialog(page)).toBeHidden();
  await expect.poll(() => reads(api).filter((call) => call.key === "ltdb_another").length).toBe(1);
  await expect.poll(() => evidenceReads(api).filter((call) => call.key === "ltdb_another").length).toBe(1);
  await expect
    .poll(() => api.calls("get", "/attack/versions").filter((call) => call.key === "ltdb_another").length)
    .toBe(1);
  await expect(cards(page)).toHaveCount(5);
  // The page follows the new role: the reader has no way to the job.
  await expect(main(page).getByRole("link", { name: "Open the job" })).toHaveCount(0);
  // And it follows the job again.
  await page.clock.runFor(5000);
  await expect.poll(() => reads(api).filter((call) => call.key === "ltdb_another").length).toBe(2);
});

test("a key refused as the page opens: the dialog, and after a new key the report", async ({
  page,
  api,
}) => {
  let refused = true;
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}", () => (refused ? unauthenticated() : report()));
  await page.goto(ADDRESS);
  await expect(keyDialog(page)).toBeVisible();
  await expect(page.locator("main h1")).toHaveCount(0);
  refused = false;
  await keyDialog(page).getByRole("textbox", { name: "API key" }).fill("ltdb_another");
  await page.keyboard.press("Enter");
  await expect(title(page)).toHaveText(TITLE);
  await expect(cards(page)).toHaveCount(5);
});

// Untrusted text.

test("a title, a publisher, an actor, a tag, a cluster and a campaign with markup show as text", async ({
  page,
  api,
}) => {
  const markup = '<img src=x onerror=alert(1)> **bold** [link](javascript:alert(1))';
  await open(page, api, {
    address: `${ADDRESS}?panel=details`,
    report: report({
      title: `Title ${markup}`,
      publisher: `Publisher ${markup}`,
      actors: [`Actor ${markup}`],
      tags: [{ id: 1, key: "note", value: markup }],
      cluster: { id: 1, name: `Cluster ${markup}` },
      campaigns: [{ id: 3, name: `Campaign ${markup}`, status: "active", behaviors: 0, superseded_behaviors: 0 }],
      duplicates: [
        {
          id: 171,
          state: "ready",
          title: `Copy ${markup}`,
          ingested_at: "2026-10-20T08:00:00Z",
          same_content: true,
          same_url: false,
        },
      ],
    }),
  });
  const panel = details(page);
  await expect(panel).toBeVisible();
  await expect(page.locator("main h1")).toHaveText(`Title ${markup}`);
  await expect(page.locator("main h1 + p")).toHaveText(
    `Publisher ${markup} · published 2026-10-22 · Actor ${markup}`,
  );
  await expect(panel).toContainText(`actor · Actor ${markup}`);
  await expect(panel).toContainText(`note:${markup}`);
  await expect(panel.getByRole("link", { name: `Cluster ${markup}` })).toBeVisible();
  await expect(panel.getByRole("link", { name: `Campaign ${markup}` })).toBeVisible();
  await expect(panel).toContainText(`"Copy ${markup}"`);
  await expect(page.locator("img")).toHaveCount(0);
  await expect(page.locator("strong", { hasText: "bold" })).toHaveCount(0);
  await expect(page.locator('a[href^="javascript"]')).toHaveCount(0);
});

// The two other tabs, in the shell.

// The tabs' own content is in report.text.spec.ts and
// report.figures.spec.ts; here, the shell around them.
const SHELL_READS = ["GET /attack/versions", "GET /keys/current", `GET /reports/${ID}`, `GET /reports/${ID}/evidence`];

for (const [tab, name, label] of [
  ["text", "Confirmed text", "Full text"],
  ["figures", "Relevant figures", "Figures 4"],
] as const) {
  test(`/app/reports/{id}/${tab} is the report's shell around the tab`, async ({
    page,
    api,
  }) => {
    await stopClock(page);
    await open(page, api, {
      address: `${ADDRESS}/${tab}`,
      evidence: evidence("remapped"),
      report: report({ latest_job: null }),
    });
    await expect(title(page)).toHaveText(TITLE);
    await expect(tabs(page).locator('[aria-current="page"]')).toHaveText([label]);
    await expect(main(page).getByRole("region", { name })).toBeVisible();
    await expect(cards(page)).toHaveCount(0);
    // The shell reads the same three things on every tab; the rest is the tab's own.
    const own = [`GET /reports/${ID}/source`, `GET /reports/${ID}/figures`];
    expect(
      api
        .log()
        .filter((line) => !/\/figures\/\d+/.test(line) && !own.includes(line))
        .sort(),
    ).toEqual([...SHELL_READS].sort());
    expect(api.log().filter((line) => own.includes(line)).sort()).toEqual(
      (tab === "text" ? own : [own[1]!]).sort(),
    );
    // These two tabs are drawn 1080 wide.
    await expect(main(page)).toHaveCSS("max-width", "1128px");
    // The notice of mappings to check is on every tab; its link shows them on the evidence.
    const check = main(page).getByRole("status").filter({ hasText: "need a check" });
    await expect(check).toContainText("4 mappings need a check.");
    await check.getByRole("link", { name: "Show them" }).click();
    await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}\\?show=check$`));
    await expect(cards(page)).toHaveCount(4);
    // The details panel opens on the tab, in its address.
    await page.goBack();
    await detailsButton(page).click();
    await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}/${tab}\\?panel=details$`));
    await expect(details(page)).toContainText("Carried over from 18.1 by a remap, without a model.");
    await page.keyboard.press("Escape");
    await page.clock.runFor(1000);
    await expect(details(page)).toBeHidden();
    // The tabs lead to each other.
    await tabs(page).getByRole("link", { name: "Behaviors 31" }).click();
    await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}$`));
    await expect(cards(page)).toHaveCount(5);
    // From tab to tab the shell stays: the report, its evidence and the
    // releases were read once for all of it.
    await tabs(page).getByRole("link", { name: "Figures 4" }).click();
    await expect(main(page).getByRole("region", { name: "Relevant figures" })).toBeVisible();
    await tabs(page).getByRole("link", { name: "Full text" }).click();
    await expect(main(page).getByRole("region", { name: "Confirmed text" })).toBeVisible();
    await expect(main(page).getByRole("status").filter({ hasText: "Loading" })).toHaveCount(0);
    expect(api.calls("get", "/keys/current")).toHaveLength(1);
    expect(reads(api)).toHaveLength(1);
    expect(evidenceReads(api)).toHaveLength(1);
    expect(api.calls("get", "/attack/versions")).toHaveLength(1);
  });
}

// The links that lead here.

test("from a search: a hit's title opens the report, which leads back to the results", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  api.answer("post", "/search", RESULTS);
  answerReports(api);
  answerPickers(api);
  answerReport(api);
  await page.goto(SAMPLE_ADDRESS);
  const hit = page.getByRole("region", { name: "Matching reports" }).getByRole("article").first();
  await hit.getByRole("link", { name: TITLE }).click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}$`));
  await expect(title(page)).toHaveText(TITLE);
  await expect(cards(page)).toHaveCount(5);
  const back = main(page).getByRole("link", { name: "← Back to results" });
  await expect(back).toHaveAttribute("href", SAMPLE_ADDRESS);
  // The way back stays while the report's own address changes, and on its tabs.
  await detailsButton(page).click();
  await page.keyboard.press("Escape");
  await expect(back).toHaveAttribute("href", SAMPLE_ADDRESS);
  await tabs(page).getByRole("link", { name: "Full text" }).click();
  await expect(back).toHaveAttribute("href", SAMPLE_ADDRESS);
  await back.click();
  await expect(page).toHaveURL(endsWith(SAMPLE_ADDRESS));
  await expect(page.getByRole("region", { name: "Matching reports" }).getByRole("article")).toHaveCount(4);
});

test("from a search: a behavior's number opens that behavior on the report's evidence", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  api.answer("post", "/search", RESULTS);
  answerReports(api);
  answerPickers(api);
  answerReport(api);
  await page.goto(SAMPLE_ADDRESS);
  const hit = page.getByRole("region", { name: "Matching reports" }).getByRole("article").first();
  await hit.getByRole("link", { name: "B17", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}\\?behavior=${B.thread}$`));
  const panel = page.getByRole("dialog", { name: "Behavior B17 · report-supported" });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("The implant maps a section into the target");
  // Its card is the one marked.
  await expect(page.locator('section[aria-label="Behaviors"] > button[aria-expanded="true"]')).toContainText(
    "The implant maps a section into the target",
  );
  // Back is the search, not the report with its panel closed.
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}$`));
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/search\?/);
});

test("from Reports: a row's title opens the report, which leads back to Reports", async ({ page, api }) => {
  await signIn(page, api);
  answerReports(api);
  answerReport(api);
  await page.goto("/app/reports");
  await page.getByRole("link", { name: TITLE }).click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}$`));
  await expect(title(page)).toHaveText(TITLE);
  await expect(cards(page)).toHaveCount(5);
  await main(page).getByRole("link", { name: "← Reports" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect(page.getByRole("heading", { level: 1, name: "Report inventory · newest first" })).toBeVisible();
});

test("leaving the page gives up the reads under way", async ({ page, api }) => {
  const gate = held();
  await signIn(page, api);
  answerReport(api);
  answerReports(api);
  api.answer("get", "/reports/{report_id}", async () => {
    await gate.promise;
    return report();
  });
  await page.goto(ADDRESS);
  await expect(main(page).getByRole("status")).toHaveText("Loading…");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Reports" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect.poll(() => reads(api)[0]!.aborted).toBe(true);
  gate.release();
  await expect(page.getByRole("heading", { level: 1, name: "Report inventory · newest first" })).toBeVisible();
});

test("an extraction published while the evidence waits does not cut the wait short", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let done = false;
  let refused = true;
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}", () =>
    done
      ? report({ active_extraction_id: 78, latest_job: latestJob(435, "extraction", "succeeded") })
      : report({ active_extraction_id: 77, latest_job: latestJob(435, "extraction", "running") }),
  );
  api.answer("get", "/reports/{report_id}/evidence", () => (refused ? limited(60) : evidence()));
  await page.goto(ADDRESS);
  await expect(title(page)).toHaveText(TITLE);
  await expect(main(page)).toContainText("Too many requests.");
  await expect.poll(() => evidenceReads(api).length).toBe(1);

  // The job ends and another extraction is the report's: the evidence is
  // not asked for before the minute the service asked for is over.
  done = true;
  refused = false;
  await page.clock.runFor(5000);
  await expect.poll(() => reads(api).length).toBe(2);
  await expect(jobNotice(page)).toHaveCount(0);
  await page.clock.runFor(50_000);
  expect(evidenceReads(api)).toHaveLength(1);
  await page.clock.runFor(5000);
  await expect.poll(() => evidenceReads(api).length).toBe(2);
  await expect(cards(page)).toHaveCount(5);
});
