// The review queue, /app/review (the canvas's ReviewQueue artboard): what
// it reads and how it follows it, the filter chips, the two lists of
// reports that wait, the failed reports with "Retry", and the roles. The
// names are in queue.names.spec.ts, the look in intake.look.spec.ts.
import { READER, SUBMITTER } from "./data/keys";
import { job as listedJob, Service as Jobs } from "./data/jobList";
import { job } from "./data/jobs";
import {
  answerQueue,
  COUNTS,
  detail,
  DRAFTS,
  EMPTY_COUNTS,
  FAILED,
  FAILED_REPORT,
  FIGURES,
  NAMES,
  pageOfNames,
} from "./data/queue";
import { answerReport, ID as REPORT_ID } from "./data/report";
import { answerReviewFigures } from "./data/reviewFigures";
import { answerReviewText, DRAFT } from "./data/reviewText";
import { answerReports, report, SAMPLE, type Counts, type ReportRow } from "./data/reports";
import { answerSearch } from "./data/search";
import type { Call } from "./support/api";
import { expect, held, keyDialog, noAnswer, reply, setVisible, signIn, storedKey, test, TEST_KEY } from "./fixtures";
import {
  ADDRESS,
  broken,
  button,
  chip,
  chips,
  conflict,
  countReads,
  down,
  expectBusy,
  failedRows,
  forbidden,
  heading,
  lead,
  limited,
  listReads,
  MARKUP,
  nameReads,
  nameRows,
  notices,
  open,
  retries,
  section,
  unauthenticated,
  until,
  waitingRows,
  writes,
} from "./support/queuePage";

const RETRIED = job(434, "queued", { kind: "technique_mapping", report_id: FAILED_REPORT.id });
const followed = (api: import("./support/api").Api) => api.calls("get", "/reports/{report_id}");
/** The read of the three lists, counted by one of them. */
const rounds = (api: import("./support/api").Api) =>
  listReads(api).filter((call) => call.query["state"]?.[0] === "failed");

test("the address opens the queue: its sections in the order drawn, and what it asks for", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(page.getByRole("navigation", { name: "Main" }).locator('[aria-current="page"]')).toHaveText(
    "Review queue",
  );
  await expect(lead(page)).toHaveText(
    "18 items are waiting on you. Nothing here moves until you act. Oldest first.",
  );
  // No back link: the page is in the navigation.
  await expect(page.getByRole("main").getByRole("link", { name: /^←/ })).toHaveCount(0);
  await expect(page.getByRole("banner").getByRole("link", { name: "Add report" })).toHaveCount(0);
  // The filters of what waits, each with its number; then the names a model decided, with none.
  await expect(chips(page)).toHaveText([
    "All 18",
    "Text to confirm 4",
    "Figures to select 2",
    "Names to resolve 11",
    "Failed 1",
    "Decided by a model",
  ]);
  await expect(chip(page, "All")).toHaveAttribute("aria-pressed", "true");
  await expect(chip(page, "Decided by a model")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("main section:visible h2")).toHaveText([
    "Text to confirm · 4",
    "Figures to select · 2",
    "Names to resolve · 11",
    "Failed · 1",
  ]);
  for (const name of [/^Text to confirm/, /^Figures to select/, /^Names to resolve/, /^Failed/]) {
    await expect(page.getByRole("region", { name })).toBeVisible();
  }

  // What was asked: the numbers, one list for each state, the names.
  expect([...api.log()].sort()).toEqual([
    "GET /counts",
    "GET /keys/current",
    "GET /mentions?status=unresolved&limit=11",
    "GET /reports?state=awaiting_figure_selection&limit=200",
    "GET /reports?state=awaiting_review&limit=200",
    "GET /reports?state=failed&limit=200",
  ]);
  expect(nameReads(api)[0]!.query).toEqual({ status: ["unresolved"], limit: ["11"] });
  expect(listReads(api).map((call) => call.query)).toEqual([
    { state: ["awaiting_review"], limit: ["200"] },
    { state: ["awaiting_figure_selection"], limit: ["200"] },
    { state: ["failed"], limit: ["200"] },
  ]);
  for (const call of [...listReads(api), ...nameReads(api), ...countReads(api)]) {
    expect(call.key).toBe(TEST_KEY);
  }
});

test("the reports that wait: the longest wait first, with the publisher, the kind of source, and the way into the review", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(waitingRows(page, "drafts")).toHaveText([
    "Loader chain abuses signed drivers to disable EDRSample Publisher One · PDFwaiting 4 dReview text",
    "Credential theft from browser stores at scaleSample Publisher Three · web pagewaiting 3 dReview text",
    "Cloud snapshot exfiltration through storage replicationSample Publisher Two · PDFwaiting 1 dReview text",
    "Phishing kit targets identity provider sign-in pagesSample Publisher Five · web pagewaiting 6 hReview text",
  ]);
  await expect(waitingRows(page, "figures")).toHaveText([
    "OAuth application abuse in mail tenantsSample Publisher One · web pagewaiting 2 dSelect figures",
    "Kernel callback removal in recent intrusionsSample Publisher Four · PDFwaiting 9 hSelect figures",
  ]);
  expect(
    await section(page, "drafts")
      .getByRole("link")
      .evaluateAll((links) => links.map((link) => link.getAttribute("href"))),
  ).toEqual(["/app/review/216/text", "/app/review/218/text", "/app/review/221/text", "/app/review/224/text"]);
  expect(
    await section(page, "figures")
      .getByRole("link")
      .evaluateAll((links) => links.map((link) => link.getAttribute("href"))),
  ).toEqual(["/app/review/219/figures", "/app/review/223/figures"]);
  // The titles are text: only the buttons at the right are links.
  await expect(section(page, "drafts").getByRole("link")).toHaveText([
    "Review text",
    "Review text",
    "Review text",
    "Review text",
  ]);
  await expect(failedRows(page)).toHaveText([
    "Living-off-the-land lateral movement surveyTechnique mapping stopped: the model's answer did not match the schema after 3 attempts.Text and figures are intact. A retry reruns only this stage.failed 5 h agoRetryOpen job",
  ]);
  await expect(failedRows(page).getByRole("link", { name: "Open job" })).toHaveAttribute(
    "href",
    "/app/jobs?job=433",
  );
});

test("what a row lacks is left out, and what it holds is shown as text", async ({ page, api }) => {
  await open(page, api, {
    drafts: [
      report(302, {
        state: "awaiting_review",
        title: MARKUP,
        publisher: "<b>Publisher</b>",
        mime_type: "text/markdown",
        updated_at: "2026-11-13T09:30:00Z",
      }),
      report(301, {
        state: "awaiting_review",
        title: null,
        publisher: null,
        mime_type: null,
        updated_at: "2026-11-13T09:59:50Z",
      }),
    ],
    figures: [],
    failed: [
      report(305, {
        state: "failed",
        title: null,
        updated_at: "2026-11-12T09:00:00Z",
        latest_job: { id: 71, kind: "ingest", state: "failed", error: MARKUP },
      }),
      report(304, {
        state: "failed",
        title: "Cancelled while its figures were captured",
        updated_at: "2026-11-13T09:00:00Z",
        latest_job: { id: 72, kind: "figure_capture", state: "cancelled", error: null },
      }),
      report(303, {
        state: "failed",
        title: "A report with no job",
        updated_at: "2026-11-13T09:50:00Z",
        latest_job: null,
      }),
    ],
  });
  await expect(waitingRows(page, "drafts")).toHaveText([
    `${MARKUP}<b>Publisher</b> · Markdownwaiting 30 minReview text`,
    "Report 301waiting under 1 minReview text",
  ]);
  await expect(section(page, "figures")).toContainText("No figures are waiting to be selected.");
  await expect(failedRows(page)).toHaveText([
    `Report 305Ingestion stopped: ${MARKUP}A retry reruns only this stage.failed 1 d agoRetryOpen job`,
    "Cancelled while its figures were capturedFigure capture was cancelled.The text is intact. A retry reruns only this stage.failed 1 h agoRetryOpen job",
    "A report with no jobThe report failed.No job is recorded for it.failed 10 min ago",
  ]);
  await expect(page.locator("main img, main strong, main b")).toHaveCount(0);
});

test("an empty queue says so in each section", async ({ page, api }) => {
  await open(page, api, { counts: EMPTY_COUNTS, drafts: [], figures: [], failed: [], names: [] });
  await expect(lead(page)).toHaveText(
    "Nothing is waiting on you. Nothing here moves until you act. Oldest first.",
  );
  await expect(chips(page)).toHaveText([
    "All 0",
    "Text to confirm 0",
    "Figures to select 0",
    "Names to resolve 0",
    "Failed 0",
    "Decided by a model",
  ]);
  await expect(section(page, "drafts")).toContainText("No text is waiting to be confirmed.");
  await expect(section(page, "figures")).toContainText("No figures are waiting to be selected.");
  await expect(section(page, "names")).toContainText("No name is waiting.");
  await expect(section(page, "failed")).toContainText("Nothing has failed.");
  await expect(page.locator("main section").getByRole("button")).toHaveCount(0);
  await expect(page.locator("main section").getByRole("link")).toHaveCount(0);
});

test("the chips, by mouse and by keyboard: one section at a time, in the address, and nothing is asked for", async ({
  page,
  api,
}) => {
  await open(page, api);
  const asked = api.log().length;
  const shown = () => page.locator("main section:visible h2");

  await chip(page, "Text to confirm").click();
  await expect(page).toHaveURL(/\/app\/review\?show=drafts$/);
  await expect(chip(page, "Text to confirm")).toHaveAttribute("aria-pressed", "true");
  await expect(chip(page, "All")).toHaveAttribute("aria-pressed", "false");
  await expect(shown()).toHaveText(["Text to confirm · 4"]);
  // The other sections are out of sight.
  for (const id of ["figures", "names", "failed"] as const) await expect(section(page, id)).toBeHidden();
  await expect(section(page, "drafts")).toBeVisible();
  await expect(chip(page, "Text to confirm")).toHaveCSS("color", "rgb(242, 163, 58)");
  await expect(chip(page, "All")).toHaveCSS("color", "rgb(169, 178, 191)");

  // Tab goes along the chips in the order drawn; Enter and Space press.
  await page.keyboard.press("Tab");
  await expect(chip(page, "Figures to select")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?show=figures$/);
  await expect(shown()).toHaveText(["Figures to select · 2"]);
  await expect(chip(page, "Figures to select")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(chip(page, "Names to resolve")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page).toHaveURL(/\?show=mentions$/);
  await expect(shown()).toHaveText(["Names to resolve · 11"]);
  await expect(nameRows(page)).toHaveCount(10);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?show=failed$/);
  await expect(shown()).toHaveText(["Failed · 1"]);
  await expect(failedRows(page)).toHaveCount(1);

  // Back is the choice before; "All" takes the filter out of the address.
  await page.goBack();
  await expect(page).toHaveURL(/\?show=mentions$/);
  await expect(chip(page, "Names to resolve")).toHaveAttribute("aria-pressed", "true");
  await expect(shown()).toHaveText(["Names to resolve · 11"]);
  await page.goForward();
  await expect(shown()).toHaveText(["Failed · 1"]);
  await chip(page, "All").click();
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect(shown()).toHaveCount(4);
  // The filter hides and shows; it reads nothing.
  expect(api.log()).toHaveLength(asked);
});

test("an address with a filter opens on it; one the page does not know shows everything", async ({
  page,
  api,
}) => {
  await open(page, api, { address: "/app/review?show=failed" });
  await expect(chip(page, "Failed")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("main section:visible h2")).toHaveText(["Failed · 1"]);
  // Everything is read all the same: a change of the filter asks for nothing.
  expect(listReads(api)).toHaveLength(3);
  expect(nameReads(api)).toHaveLength(1);
  await page.goto("/app/review?show=everything");
  await expect(chip(page, "All")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("main section:visible h2")).toHaveCount(4);
});

test("loading, then the page; a read the service refuses is the whole page", async ({ page, api }) => {
  const gate = held();
  await page.clock.setFixedTime(new Date("2026-11-13T10:00:00Z"));
  await signIn(page, api);
  answerQueue(api);
  api.answer("get", "/mentions", async (call) => {
    await gate.promise;
    return pageOfNames(NAMES, call);
  });
  await page.goto(ADDRESS);
  await expect(page.getByRole("main").getByRole("status")).toHaveText("Loading…");
  await expect(page.locator("main h1")).toHaveCount(0);
  gate.release();
  await expect(page.locator("main h1")).toHaveText("Review queue");

  // A list the service refuses outright.
  api.answer("get", "/reports", () => forbidden());
  await page.reload();
  await expect(page.locator("main h1")).toHaveText("This key cannot open the review queue");
  await expect(page.locator("main section")).toHaveCount(0);
});

test("a read that fails before the page has anything is the whole page with its wait; later, each failing read has its notice", async ({
  page,
  api,
}) => {
  await page.clock.install({ time: new Date("2026-11-13T10:00:00Z") });
  await page.clock.pauseAt(new Date("2026-11-13T10:00:01Z"));
  await signIn(page, api);
  answerQueue(api);
  api.answer("get", "/counts", down);
  await page.goto(ADDRESS);
  await expect(page.locator("main h1")).toHaveText("The page could not be loaded");
  await expect(page.getByRole("main")).toContainText("The page tries again in 5 seconds.");
  api.answer("get", "/counts", COUNTS);
  await page.getByRole("button", { name: "Try again now" }).click();
  await expect(page.locator("main h1")).toHaveText("Review queue");
  await expect(notices(page)).toHaveCount(0);

  // Two reads fail under what is shown: each says so, and what is shown stays.
  api.answer("get", "/counts", () => limited(40));
  api.answer("get", "/mentions", down);
  await page.clock.runFor(28_000);
  await until(page, () => {
    expect(countReads(api).length).toBeGreaterThanOrEqual(3);
    expect(nameReads(api).length).toBeGreaterThanOrEqual(2);
  });
  await expect(notices(page)).toHaveCount(2);
  await expect(notices(page).first()).toContainText("Too many requests.");
  await expect(notices(page).nth(1)).toContainText("The service is not available.");
  await expect(nameRows(page)).toHaveCount(10);
  await expect(waitingRows(page, "drafts")).toHaveCount(4);
  // "Try again now" on the second reads the names, and only them.
  const counted = countReads(api).length;
  answerQueue(api);
  api.answer("get", "/counts", () => limited(40));
  await notices(page).nth(1).getByRole("button", { name: "Try again now" }).click();
  await expect(notices(page)).toHaveCount(1);
  expect(countReads(api)).toHaveLength(counted);
});

test("the queue is read again every 30 seconds, the numbers when its rows change, and at once when the tab is seen again", async ({
  page,
  api,
}) => {
  let drafts = DRAFTS;
  let counts: Counts = COUNTS;
  await open(page, api, { timed: true });
  api.answer("get", "/counts", () => counts);
  api.answer("get", "/reports", (call) => {
    const state = call.query["state"]?.[0];
    return state === "awaiting_review" ? drafts : state === "awaiting_figure_selection" ? FIGURES : FAILED;
  });
  expect(rounds(api)).toHaveLength(1);
  expect(countReads(api)).toHaveLength(1);

  await page.clock.runFor(28_000);
  expect(rounds(api)).toHaveLength(1);
  expect(nameReads(api)).toHaveLength(1);
  // A report arrives from elsewhere: the list has it, and the numbers are read for it.
  drafts = [
    report(230, {
      state: "awaiting_review",
      title: "Added elsewhere",
      publisher: null,
      mime_type: "text/plain",
      updated_at: "2026-11-13T10:00:20Z",
    }),
    ...DRAFTS,
  ];
  counts = { ...COUNTS, reports: { ...COUNTS.reports, awaiting_review: 5 } };
  await until(page, () => {
    expect(rounds(api)).toHaveLength(2);
    expect(nameReads(api)).toHaveLength(2);
  });
  await expect(waitingRows(page, "drafts")).toHaveCount(5);
  await expect(waitingRows(page, "drafts").last()).toHaveText("Added elsewhereplain textwaiting under 1 minReview text");
  await expect(heading(page, "drafts")).toHaveText("Text to confirm · 5");
  await expect(lead(page)).toContainText("19 items are waiting on you.");
  await expect(chips(page).first()).toHaveText("All 19");
  // One read of the lists is three requests, never one for a row.
  expect(listReads(api)).toHaveLength(6);
  expect(api.calls("get", "/reports/{report_id}")).toHaveLength(0);

  // Hidden, nothing is asked; seen again, everything at once.
  const before = { lists: rounds(api).length, names: nameReads(api).length, counts: countReads(api).length };
  await setVisible(page, false);
  await page.clock.runFor(90_000);
  expect(rounds(api)).toHaveLength(before.lists);
  await setVisible(page, true);
  await expect.poll(() => rounds(api).length).toBe(before.lists + 1);
  await expect.poll(() => nameReads(api).length).toBe(before.names + 1);
  await expect.poll(() => countReads(api).length).toBe(before.counts + 1);
});

test("leaving the queue gives up what it was reading", async ({ page, api }) => {
  const gate = held();
  await signIn(page, api);
  answerQueue(api);
  api.answer("get", "/mentions", async (call) => {
    await gate.promise;
    return pageOfNames(NAMES, call);
  });
  await page.goto(ADDRESS);
  await expect.poll(() => nameReads(api).length).toBe(1);
  answerReports(api);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Reports" }).click();
  await expect(page.getByRole("region", { name: "Reports" })).toBeVisible();
  await expect.poll(() => nameReads(api)[0]!.aborted).toBe(true);
  gate.release();
});

test("'Retry' queues the job again, once: the row says which job, and the page follows the report until its work ends", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  const row = failedRows(page).first();
  const gate = held();
  api.answer("post", "/jobs/{job_id}/retry", async () => {
    await gate.promise;
    return reply(RETRIED, 202);
  });
  // The report is worked on again: it is in none of the lists.
  let stands: ReportRow = { ...FAILED_REPORT, state: "enriching", latest_job: { id: 434, kind: "technique_mapping", state: "queued", error: null } };
  const listed: ReportRow[] = [];
  const answer = () => {
    api.answer("get", "/reports", (call) => {
      const state = call.query["state"]?.[0];
      return state === "awaiting_review" ? DRAFTS : state === "awaiting_figure_selection" ? FIGURES : listed;
    });
    api.answer("get", "/reports/{report_id}", () => detail(stands));
  };

  await button(row, "Retry").click();
  await expectBusy(button(row, "Retry"));
  await button(row, "Retry").click({ force: true });
  await button(row, "Retry").dblclick({ force: true });
  await button(row, "Retry").press("Enter");
  expect(retries(api)).toHaveLength(1);
  answer();
  api.answer("get", "/counts", { ...COUNTS, reports: { ...COUNTS.reports, failed: 0, enriching: 6 } });
  gate.release();

  await expect(row.getByRole("status")).toHaveText("Queued again as job #434");
  await expect(button(row, "Retry")).toHaveCount(0);
  await expect(row.getByRole("link", { name: "Open job" })).toHaveAttribute("href", "/app/jobs?job=434");
  // The request: the failed job's ID in the path, and no body.
  const call = retries(api)[0]!;
  expect(call.params).toEqual({ job_id: "433" });
  expect(call.body).toBeNull();
  expect(call.query).toEqual({});
  expect(call.key).toBe(TEST_KEY);
  expect(writes(api)).toEqual(["POST /jobs/433/retry"]);
  // The lists and the numbers were read again; the row stays though the service lists it no more.
  await expect.poll(() => rounds(api).length).toBe(2);
  await expect.poll(() => countReads(api).length).toBe(2);
  await expect(heading(page, "failed")).toHaveText("Failed · 0");
  await expect(lead(page)).toContainText("17 items are waiting on you.");
  await expect(row).toContainText("Living-off-the-land lateral movement survey");

  // The report is followed by its newest job, every 5 seconds, with the lists.
  await until(page, () => {
    expect(followed(api).length).toBeGreaterThanOrEqual(1);
  });
  expect(followed(api)[0]!.params).toEqual({ report_id: "207" });
  const first = followed(api).length;
  await page.clock.runFor(4000);
  await until(page, () => {
    expect(followed(api).length).toBeGreaterThanOrEqual(first + 1);
  });
  await expect(row.getByRole("status")).toHaveText("Queued again as job #434");

  // The work goes on to its next stage, and then ends: the report has left the queue, and so does its row.
  stands = { ...stands, latest_job: { id: 435, kind: "quality_scoring", state: "running", error: null } };
  const second = followed(api).length;
  await until(page, () => {
    expect(followed(api).length).toBeGreaterThanOrEqual(second + 1);
  });
  await expect(row.getByRole("status")).toHaveText("Queued again as job #434");
  stands = { ...stands, state: "ready", latest_job: { id: 436, kind: "indexing", state: "succeeded", error: null } };
  await until(page, async () => {
    await expect(failedRows(page)).toHaveCount(0, { timeout: 100 });
  });
  await expect(section(page, "failed")).toContainText("Nothing has failed.");
  // Nothing is followed any more: the page is back at its slow rate.
  const after = { rounds: rounds(api).length, followed: followed(api).length };
  await page.clock.runFor(20_000);
  expect(followed(api).length).toBeLessThanOrEqual(after.followed + 1);
  expect(rounds(api).length).toBeLessThanOrEqual(after.rounds + 1);
  const settled = followed(api).length;
  await page.clock.runFor(60_000);
  expect(followed(api)).toHaveLength(settled);
  expect(retries(api)).toHaveLength(1);
});

test("a retried report that fails again is listed again, with 'Retry' on its new job", async ({ page, api }) => {
  await open(page, api, { timed: true });
  const row = failedRows(page).first();
  api.answer("post", "/jobs/{job_id}/retry", () => reply(RETRIED, 202));
  const again: ReportRow = {
    ...FAILED_REPORT,
    updated_at: "2026-11-13T10:00:00Z",
    latest_job: { id: 434, kind: "technique_mapping", state: "failed", error: "The model gave no usable answer." },
  };
  let failedNow: ReportRow[] = [];
  api.answer("get", "/reports", (call) => {
    const state = call.query["state"]?.[0];
    return state === "awaiting_review" ? DRAFTS : state === "awaiting_figure_selection" ? FIGURES : failedNow;
  });
  api.answer("get", "/reports/{report_id}", () =>
    detail(failedNow.length === 0 ? { ...FAILED_REPORT, state: "enriching", latest_job: { id: 434, kind: "technique_mapping", state: "running", error: null } } : again),
  );
  await button(row, "Retry").click();
  await expect(row.getByRole("status")).toHaveText("Queued again as job #434");
  failedNow = [again];
  await until(page, async () => {
    await expect(button(row, "Retry")).toBeVisible({ timeout: 100 });
  });
  await expect(failedRows(page)).toHaveText([
    "Living-off-the-land lateral movement surveyTechnique mapping stopped: The model gave no usable answer.Text and figures are intact. A retry reruns only this stage.failed under 1 min agoRetryOpen job",
  ]);
  await expect(row.getByRole("link", { name: "Open job" })).toHaveAttribute("href", "/app/jobs?job=434");
  // The second retry is of the new job.
  api.answer("post", "/jobs/{job_id}/retry", () =>
    reply(job(437, "queued", { kind: "technique_mapping", report_id: 207 }), 202),
  );
  failedNow = [];
  await button(row, "Retry").focus();
  await page.keyboard.press("Enter");
  await expect(row.getByRole("status")).toHaveText("Queued again as job #437");
  expect(retries(api).map((call) => call.params["job_id"])).toEqual(["433", "434"]);
});

test("a retry the service refuses: its conflict beside the button and the queue read again; a failure that may pass as the notice; nothing sent twice", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  const row = failedRows(page).first();

  // A failure that may pass: the notice at the top, and the button can be pressed again.
  api.answer("post", "/jobs/{job_id}/retry", down);
  await button(row, "Retry").click();
  await expect(notices(page)).toHaveText(["The service is not available. Nothing was changed. Try again in a while."]);
  await expectBusy(button(row, "Retry"), false);
  api.answer("post", "/jobs/{job_id}/retry", noAnswer);
  await button(row, "Retry").click();
  await expect(notices(page)).toHaveText([
    "No connection to the service. It is not known whether the change was stored. Read the page again before trying once more.",
  ]);
  api.answer("post", "/jobs/{job_id}/retry", broken);
  await button(row, "Retry").click();
  await expect(notices(page)).toContainText("The service could not answer.");
  await page.clock.runFor(20_000);
  expect(retries(api)).toHaveLength(3);
  expect(rounds(api)).toHaveLength(1);

  // The role is not what the page believed: the page's words, beside the button.
  api.answer("post", "/jobs/{job_id}/retry", forbidden);
  await button(row, "Retry").click();
  await expect(row.getByRole("alert")).toHaveText("This key is not allowed to do that. An operator key is needed.");
  await expect(notices(page)).toHaveCount(0);

  // A conflict: the service's words, as text, and the queue is read again.
  api.answer("post", "/jobs/{job_id}/retry", () => conflict(`Only a report's latest job can be retried. ${MARKUP}`));
  await button(row, "Retry").click();
  await expect(row.getByRole("alert")).toHaveText(`Only a report's latest job can be retried. ${MARKUP}`);
  await expect(row.locator("img, strong")).toHaveCount(0);
  await expect.poll(() => rounds(api).length).toBe(2);
  await expect(button(row, "Retry")).toBeVisible();
  expect(retries(api)).toHaveLength(5);
  expect(api.calls("get", "/reports/{report_id}")).toHaveLength(0);
});

test("a retry refused because the report was retried elsewhere: the row stays with the service's words, without 'Retry'", async ({
  page,
  api,
}) => {
  await open(page, api);
  const row = failedRows(page).first();
  api.answer("post", "/jobs/{job_id}/retry", () => conflict("The job is queued; only a failed or cancelled job can be retried."));
  // The report is no longer failed: the service lists it no more.
  answerQueue(api, { failed: [] });
  await button(row, "Retry").click();
  await expect(row.getByRole("alert")).toHaveText("The job is queued; only a failed or cancelled job can be retried.");
  await expect.poll(() => rounds(api).length).toBe(2);
  await expect(failedRows(page)).toHaveCount(1);
  await expect(button(row, "Retry")).toHaveCount(0);
  await expect(row.getByRole("link", { name: "Open job" })).toHaveAttribute("href", "/app/jobs?job=433");
  // It is not followed: the page queued nothing.
  expect(api.calls("get", "/reports/{report_id}")).toHaveLength(0);
  expect(retries(api)).toHaveLength(1);
});

test("a retry does not cut short a wait the lists' read is in", async ({ page, api }) => {
  await open(page, api, { timed: true });
  const row = failedRows(page).first();
  api.answer("get", "/reports", () => limited(60));
  await page.clock.runFor(28_000);
  await until(page, () => {
    expect(rounds(api)).toHaveLength(2);
  });
  await expect(notices(page)).toContainText("Too many requests.");
  api.answer("post", "/jobs/{job_id}/retry", () => reply(RETRIED, 202));
  await button(row, "Retry").click();
  await expect(row.getByRole("status")).toHaveText("Queued again as job #434");
  // Not before the minute the service asked for is over.
  await page.clock.runFor(50_000);
  expect(rounds(api)).toHaveLength(2);
  expect(api.calls("get", "/reports/{report_id}")).toHaveLength(0);
  answerQueue(api, { failed: [] });
  api.answer("get", "/reports/{report_id}", () =>
    detail({ ...FAILED_REPORT, state: "enriching", latest_job: { id: 434, kind: "technique_mapping", state: "queued", error: null } }),
  );
  await until(page, () => {
    expect(rounds(api)).toHaveLength(3);
  });
  await expect.poll(() => api.calls("get", "/reports/{report_id}").length).toBe(1);
  await expect(row.getByRole("status")).toHaveText("Queued again as job #434");
  await expect(notices(page)).toHaveCount(0);
});

test("a key refused on 'Retry': the key dialog opens, the row stays, and nothing is retried until the operator presses again", async ({
  page,
  api,
}) => {
  await open(page, api);
  const row = failedRows(page).first();
  api.answer("post", "/jobs/{job_id}/retry", unauthenticated);
  await button(row, "Retry").click();
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  expect(await storedKey(page)).toBeNull();
  // With no key nothing that writes is offered, and the page says why.
  await expect(button(row, "Retry")).toHaveCount(0);
  await expect(page.locator("main [role=status]", { hasText: "No key is in use" })).toHaveText(
    "No key is in use, so nothing can be decided here.",
  );
  await expect(row.locator("[role=alert]")).toHaveCount(0);
  api.answer("post", "/jobs/{job_id}/retry", () => reply(RETRIED, 202));
  await dialog.getByRole("textbox", { name: "API key" }).fill("ltdb_operator");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(button(row, "Retry")).toBeVisible();
  // The queue was read again with the new key; the retry was not made again.
  await expect.poll(() => rounds(api).length).toBe(2);
  expect(rounds(api)[1]!.key).toBe("ltdb_operator");
  expect(retries(api)).toHaveLength(1);
  answerQueue(api, { failed: [] });
  api.answer("get", "/reports/{report_id}", () =>
    detail({ ...FAILED_REPORT, state: "enriching", latest_job: { id: 434, kind: "technique_mapping", state: "queued", error: null } }),
  );
  await button(row, "Retry").click();
  await expect(row.getByRole("status")).toHaveText("Queued again as job #434");
  expect(retries(api)).toHaveLength(2);
  expect(retries(api)[1]!.key).toBe("ltdb_operator");
});

test("a retry answered after the queue was left shows nothing on the page that follows", async ({ page, api }) => {
  await open(page, api);
  const gate = held();
  api.answer("post", "/jobs/{job_id}/retry", async () => {
    await gate.promise;
    return conflict("Only a report's latest job can be retried.");
  });
  await button(failedRows(page).first(), "Retry").click();
  await expectBusy(button(failedRows(page).first(), "Retry"));
  answerReports(api);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Reports" }).click();
  await expect(page.getByRole("region", { name: "Reports" })).toBeVisible();
  const asked = api.log().length;
  const answered = page.waitForResponse((response) => response.url().endsWith("/jobs/433/retry"));
  gate.release();
  await answered;
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.locator("main > [role=status]")).toHaveCount(0);
  // The queue is not read again for a page that is gone.
  expect(api.log().slice(asked).filter((line) => line.includes("state=failed"))).toEqual([]);
});

test("a reader and a submitter are shown why the queue is closed, and nothing is asked for", async ({
  page,
  api,
}) => {
  for (const who of [READER, SUBMITTER]) {
    await signIn(page, api, who);
    await page.goto(ADDRESS);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This key cannot open the review queue");
    await expect(page.getByRole("main")).toContainText(
      `The review queue is for operator keys. The key in use is a ${who.role} key.`,
    );
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Review queue" })).toHaveCount(0);
    await expect(page.locator("main section")).toHaveCount(0);
  }
  expect(api.log().filter((line) => line !== "GET /keys/current")).toEqual([]);
});

test("a lesser key in the queue's tab: what is read stays, and nothing that decides or retries is offered", async ({
  page,
  api,
}) => {
  await open(page, api);
  // The key is refused by a read, and a reader's key is entered in its place.
  api.answer("get", "/counts", unauthenticated);
  await setVisible(page, false);
  await setVisible(page, true);
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  answerQueue(api);
  api.answer("get", "/keys/current", READER);
  await dialog.getByRole("textbox", { name: "API key" }).fill("ltdb_reader");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page.locator("main h1")).toHaveText("Review queue");
  await expect(page.locator("main [role=status]", { hasText: "This key cannot" })).toHaveText(
    "This key cannot decide anything here: an operator key is needed.",
  );
  await expect(failedRows(page)).toHaveCount(1);
  await expect(nameRows(page)).toHaveCount(10);
  // The chips and "Show more" only show; they stay. Nothing else is a button.
  await expect(page.locator("main section button")).toHaveText(["Show 1 more name"]);
  await expect(failedRows(page).first()).not.toContainText("Retry");
  await expect(nameRows(page).first()).not.toContainText("Reject");
  expect(writes(api)).toEqual([]);
});

test("the ways into the queue: the navigation, Reports' cards, the numbers after a search, and a report's unresolved names", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api);
  answerQueue(api);
  // Reports reads the list without a state; the queue reads it state by state.
  const lists = (call: Call) => {
    const state = call.query["state"]?.[0];
    return state === undefined
      ? SAMPLE
      : state === "awaiting_review"
        ? DRAFTS
        : state === "awaiting_figure_selection"
          ? FIGURES
          : state === "failed"
            ? FAILED
            : [];
  };
  api.answer("get", "/reports", lists);
  const arrived = async () => {
    await expect(page).toHaveURL(/\/app\/review$/);
    await expect(page.locator("main h1")).toHaveText("Review queue");
    await expect(waitingRows(page, "drafts")).toHaveCount(4);
    await expect(nameRows(page)).toHaveCount(10);
  };

  // The navigation.
  await page.goto("/app/reports");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Review queue" }).click();
  await arrived();
  // A card of Reports.
  await page.goBack();
  await page.getByRole("region", { name: "Waiting on an operator" }).getByRole("link").nth(2).click();
  await arrived();
  // A number of the page after a search.
  answerSearch(api);
  await page.goto("/app/search?q=process+injection");
  await page.getByRole("main").getByRole("link", { name: /unresolved mention/ }).click();
  await arrived();
  // "N mentions unresolved" in a report's details.
  answerReport(api);
  api.answer("get", "/reports", lists);
  await page.goto(`/app/reports/${REPORT_ID}?panel=details`);
  await page.getByRole("dialog", { name: "Report details" }).getByRole("link", { name: "1 mention unresolved" }).click();
  await arrived();
});

test("a row's links lead to the pages of the review and of the job, each at its own address", async ({
  page,
  api,
}) => {
  await open(page, api);
  // Confirm text: the report's own page, with its draft.
  answerReviewText(api);
  await waitingRows(page, "drafts").first().getByRole("link", { name: "Review text" }).click();
  await expect(page).toHaveURL(/\/app\/review\/216\/text$/);
  await expect(page.locator("main > div > h1")).toHaveText("Loader chain abuses signed drivers to disable EDR");
  await page.getByRole("button", { name: "Edit text" }).click();
  await expect(page.getByRole("textbox", { name: "Draft Markdown" })).toHaveValue(DRAFT);
  answerQueue(api);
  await page.goBack();
  // Select figures: the report's own page, with its figures.
  answerReviewFigures(api);
  await waitingRows(page, "figures").first().getByRole("link", { name: "Select figures" }).click();
  await expect(page).toHaveURL(/\/app\/review\/219\/figures$/);
  await expect(page.locator("main > div > h1")).toHaveText("OAuth application abuse in mail tenants");
  await expect(page.locator("main article")).toHaveCount(7);
  answerQueue(api);
  await page.goBack();
  // Jobs: the address opens that job on it.
  // What it reads beside the reports, which the queue's own answer serves.
  const jobs = new Jobs({
    jobs: [
      listedJob(434, "indexing", "succeeded"),
      listedJob(433, "ingest", "failed", { report_id: FAILED_REPORT.id }),
    ],
    reports: { [FAILED_REPORT.id]: { title: FAILED_REPORT.title, state: "failed" } },
  });
  api.answer("get", "/jobs", (call) => jobs.list(call.query));
  api.answer("get", "/jobs/{job_id}", (call) => jobs.jobs.get(Number(call.params["job_id"]))!);
  api.answer("get", "/campaigns", []);
  api.answer("get", "/reports/{report_id}", (call) => jobs.report(Number(call.params["report_id"]))!);
  await failedRows(page).first().getByRole("link", { name: "Open job" }).click();
  await expect(page).toHaveURL(/\/app\/jobs\?job=433$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Jobs");
  await expect(page.locator("main article h2")).toHaveText("Job #433 · Ingest");
  await expect(page.locator('main section[aria-labelledby="jb-list"] a[aria-current="true"]')).toContainText("#433");
});
