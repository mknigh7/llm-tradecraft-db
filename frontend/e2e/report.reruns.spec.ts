// The two re-runs of a published report (the canvas's ReportDetail
// artboard, `mappingDialog` and `dialog: re-run extraction`): "Re-run
// technique mapping" (`POST /reports/{id}/mappings`) and "Re-run
// extraction" (`POST /reports/{id}/analyses`). Each queues one job, which
// the page then follows as it follows any job.
import type { Page } from "@playwright/test";
import {
  answerReport,
  evidence,
  ID,
  latestJob,
  queued,
  report,
  type Mappings,
} from "./data/report";
import { expect, held, reply, signIn, test } from "./fixtures";
import type { Api } from "./support/api";
import {
  ADDRESS,
  cards,
  choose,
  closes,
  conflict,
  details,
  dialog,
  down,
  escapeIn,
  evidenceReads,
  expectBusy,
  forbidden,
  jobNotice,
  keyAsked,
  main,
  MARKUP,
  menuButton,
  NOT_ALLOWED,
  open,
  panel,
  reads,
  said,
  stopClock,
  unauthenticated,
  writes,
} from "./support/reportPage";

const mapping = (page: Page) => dialog(page, "Re-run technique mapping");
const extraction = (page: Page) => dialog(page, "Re-run extraction");
const maps = (api: Api) => api.calls("post", "/reports/{report_id}/mappings");
const analyses = (api: Api) => api.calls("post", "/reports/{report_id}/analyses");
const BUSY = "The report already has a queued or running job.";

test("'Re-run technique mapping' says what the run does and queues one job, which the page follows to its end", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let job = latestJob(871, "indexing", "succeeded");
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}", () => report({ latest_job: job }));
  api.answer("post", "/reports/{report_id}/mappings", () => {
    job = latestJob(433, "technique_mapping", "queued");
    return reply(queued(433, "technique_mapping"), 202);
  });
  await page.goto(ADDRESS);
  await expect(cards(page)).toHaveCount(5);
  await choose(page, "Re-run technique mapping", true);
  await page.clock.runFor(500);
  const box = mapping(page);
  // As drawn: the line under the title, the two facts, the reason, what the run does.
  await expect(box).toHaveAccessibleDescription(
    "The mapping model maps the 31 behaviors of the active extraction again, against the current ATT&CK release.",
  );
  await expect(box.locator("dt")).toHaveText(["Maps against", "Mappings now"]);
  await expect(box.locator("dd")).toHaveText([
    "ATT&CK 20.1 · current release",
    "ATT&CK 18.1 · model run, 2026-10-23",
  ]);
  await expect(box).toContainText(
    "These mappings were made against 18.1. A new run maps the behaviors directly against 20.1.",
  );
  await expect(box.getByText("What the run does", { exact: true })).toBeVisible();
  await expect(box.getByRole("listitem")).toHaveText([
    "It runs as a job. The report stays ready and keeps its current mappings until the job succeeds.",
    "The new mappings then replace the current ones in one step. The replaced ones are kept for the record, but are no longer shown or searched.",
    "If the job fails, nothing changes.",
    "Behaviors, cited lines, verified marks and campaign links are not touched.",
  ]);
  await expect(box.getByRole("alert")).toHaveCount(0);
  await expect(box.getByRole("button")).toHaveText(["Cancel", "Queue mapping run"]);

  // "Cancel" queues nothing and gives the focus back to the menu's button.
  await box.getByRole("button", { name: "Cancel" }).click();
  await closes(page, box);
  await expect(menuButton(page)).toBeFocused();
  expect(writes(api)).toEqual([]);

  // "Queue mapping run": one request with no body; the notice of the job, and the way to it.
  const before = { report: reads(api).length, evidence: evidenceReads(api).length };
  await choose(page, "Re-run technique mapping", true);
  await page.clock.runFor(500);
  await box.getByRole("button", { name: "Queue mapping run" }).click();
  await closes(page, box);
  expect(maps(api)).toHaveLength(1);
  expect(maps(api)[0]).toMatchObject({ params: { report_id: String(ID) }, query: {}, body: null });
  await expect(jobNotice(page)).toHaveText(
    "Technique mapping is queued as job #433. The mappings shown here stay in place until it succeeds.Open the job",
  );
  await expect(main(page).getByRole("link", { name: "Open the job" })).toHaveAttribute(
    "href",
    "/app/jobs?job=433",
  );
  await expect(menuButton(page)).toBeFocused();
  // The report was read again, and is followed every 5 seconds from then on.
  await expect.poll(() => reads(api).length).toBe(before.report + 1);
  await page.clock.runFor(5000);
  await expect.poll(() => reads(api).length).toBe(before.report + 2);
  expect(evidenceReads(api)).toHaveLength(before.evidence);
  // While it is queued the dialog says so and offers nothing to queue.
  await choose(page, "Re-run technique mapping", true);
  await page.clock.runFor(500);
  await expect(box.getByRole("alert")).toHaveText(
    "Job #433 is already queued for this report. A report can have one queued or running job at a time.Open the job",
  );
  await expect(box.getByRole("button")).toHaveText(["Close"]);
  await box.getByRole("button", { name: "Close" }).click();
  await closes(page, box);

  // The job ends: the notice goes and the evidence is read again.
  job = latestJob(433, "technique_mapping", "succeeded");
  api.answer("get", "/reports/{report_id}/evidence", evidence("20.1"));
  await page.clock.runFor(5000);
  await expect(jobNotice(page)).toHaveCount(0);
  await expect.poll(() => evidenceReads(api).length).toBe(before.evidence + 1);
  await choose(page, "Re-run technique mapping", true);
  await page.clock.runFor(500);
  await expect(box.locator("dd").nth(1)).toHaveText("ATT&CK 20.1 · model run, 2026-11-11");
  await expect(box.getByRole("button")).toHaveText(["Cancel", "Queue mapping run"]);
  expect(maps(api)).toHaveLength(1);
});

const NOW: Record<Mappings, [string, string]> = {
  "18.1": [
    "ATT&CK 18.1 · model run, 2026-10-23",
    "These mappings were made against 18.1. A new run maps the behaviors directly against 20.1.",
  ],
  remapped: [
    "ATT&CK 18.1 and 20.1 · remap from 18.1, 2026-11-11 · 4 to check",
    "The remap carried the 18.1 mappings over without a model. A new run replaces them all, including any marked for a check.",
  ],
  "no reasons": [
    "ATT&CK 18.1 and 20.1 · remap from 18.1, 2026-11-11 · 4 to check",
    "The remap carried the 18.1 mappings over without a model. A new run replaces them all, including any marked for a check.",
  ],
  "20.1": [
    "ATT&CK 20.1 · model run, 2026-11-11",
    "The mappings are already on the current release. A new run is only useful after the mapping model or its prompt has changed.",
  ],
};

for (const option of ["18.1", "remapped", "no reasons", "20.1"] as const) {
  test(`the mapping dialog with mappings ${option}: what they are now, and why to run again`, async ({
    page,
    api,
  }) => {
    await open(page, api, { evidence: evidence(option) });
    await choose(page, "Re-run technique mapping");
    await expect(mapping(page).locator("dd")).toHaveText(["ATT&CK 20.1 · current release", NOW[option][0]]);
    await expect(mapping(page).locator("p").last()).toHaveText(NOW[option][1]);
  });
}

test("'job already queued': the dialog says which job, with the way to it and 'Close' alone; a running job too", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await open(page, api, { report: report({ latest_job: latestJob(433, "technique_mapping", "queued") }) });
  await choose(page, "Re-run technique mapping", true);
  await page.clock.runFor(500);
  const box = mapping(page);
  const busy = box.getByRole("alert");
  await expect(busy).toHaveText(
    "Job #433 is already queued for this report. A report can have one queued or running job at a time.Open the job",
  );
  await expect(busy).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(busy).toHaveCSS("color", "rgb(246, 189, 107)");
  await expect(busy.getByRole("link", { name: "Open the job" })).toHaveAttribute("href", "/app/jobs?job=433");
  await expect(box.getByRole("button")).toHaveText(["Close"]);
  // Enter on "Close" closes; nothing can be queued.
  await box.getByRole("button", { name: "Close" }).focus();
  await page.keyboard.press("Enter");
  await closes(page, box);
  await expect(menuButton(page)).toBeFocused();

  // The same job blocks an extraction: its dialog says so, without a link, as drawn.
  await choose(page, "Re-run extraction", true);
  await page.clock.runFor(500);
  const other = extraction(page);
  await expect(other.getByRole("alert")).toHaveText(
    "Job #433 is already queued for this report. A report can have one queued or running job at a time.",
  );
  await expect(other.getByRole("link")).toHaveCount(0);
  await expect(other.getByRole("button")).toHaveText(["Close"]);
  await page.keyboard.press("Escape");
  await closes(page, other);

  // A job that is running.
  api.answer("get", "/reports/{report_id}", report({ latest_job: latestJob(435, "extraction", "running") }));
  await page.clock.runFor(5000);
  await expect(jobNotice(page)).toContainText("Extraction is running as job #435.");
  await choose(page, "Re-run technique mapping", true);
  await page.clock.runFor(500);
  await expect(box.getByRole("alert")).toContainText("Job #435 is already running for this report.");
  expect(writes(api)).toEqual([]);
});

test("a job the page did not know of: the service's conflict beside the button, and the report read again", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let job = latestJob(871, "indexing", "succeeded");
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}", () => report({ latest_job: job }));
  const answer = held();
  api.answer("post", "/reports/{report_id}/mappings", async () => {
    await answer.promise;
    // Queued by someone else a moment before.
    job = latestJob(440, "technique_mapping", "queued");
    return conflict(BUSY);
  });
  await page.goto(ADDRESS);
  await expect(cards(page)).toHaveCount(5);
  await choose(page, "Re-run technique mapping", true);
  await page.clock.runFor(500);
  const box = mapping(page);
  const queue = box.getByRole("button", { name: "Queue mapping run" });
  await expectBusy(queue, false);
  // One request for two presses and Enter.
  await queue.dblclick({ force: true });
  await expectBusy(queue);
  await queue.press("Enter");
  expect(maps(api)).toHaveLength(1);
  answer.release();
  // The service's message, in its words; the dialog stays open.
  await expect(box.getByRole("alert").filter({ hasText: BUSY })).toHaveText(BUSY);
  // The report was read again: the page now knows the job, says so, and offers "Close" alone.
  await expect(box.getByRole("alert")).toHaveText([
    "Job #440 is already queued for this report. A report can have one queued or running job at a time.Open the job",
    BUSY,
  ]);
  await expect(box.getByRole("button")).toHaveText(["Close"]);
  expect(maps(api)).toHaveLength(1);
  await box.getByRole("button", { name: "Close" }).click();
  await closes(page, box);
  await expect(jobNotice(page)).toContainText("Technique mapping is queued as job #440.");
  // The job is followed, though this page did not queue it.
  const asked = reads(api).length;
  await page.clock.runFor(5000);
  await expect.poll(() => reads(api).length).toBe(asked + 1);
});

test("a mapping run the service refuses or cannot take: its words beside the button, or the notice in the dialog", async ({
  page,
  api,
}) => {
  await open(page, api);
  await choose(page, "Re-run technique mapping");
  const box = mapping(page);
  const queue = box.getByRole("button", { name: "Queue mapping run" });
  api.answer("post", "/reports/{report_id}/mappings", () => conflict(`No ATT&CK release is current. ${MARKUP}`));
  await queue.click();
  await expect(box.getByRole("alert")).toHaveText([`No ATT&CK release is current. ${MARKUP}`]);
  await expect(box.locator("img")).toHaveCount(0);
  await expect(box.getByRole("button")).toHaveText(["Cancel", "Queue mapping run"]);
  api.answer("post", "/reports/{report_id}/mappings", forbidden);
  await queue.click();
  await expect(box.getByRole("alert")).toHaveText([NOT_ALLOWED]);
  api.answer("post", "/reports/{report_id}/mappings", down);
  await queue.click();
  await expect(box.getByRole("status")).toHaveText([
    "The service is not available. Nothing was changed. Try again in a while.",
  ]);
  await expect(box.getByRole("alert")).toHaveCount(0);
  // Three presses, three requests; no notice of a job.
  expect(maps(api)).toHaveLength(3);
  await expect(jobNotice(page)).toHaveCount(0);
});

test("the mapping dialog opens from the notice, from the details panel and from a flagged mapping, and gives the focus back", async ({
  page,
  api,
}) => {
  await open(page, api, { evidence: evidence("remapped") });
  const box = mapping(page);
  // The notice of mappings to check: its button, as drawn.
  const inNotice = main(page).getByRole("button", { name: "Re-run technique mapping" });
  await expect(inNotice).toHaveCSS("border-color", "rgb(246, 189, 107)");
  await expect(inNotice).toHaveCSS("color", "rgb(246, 189, 107)");
  await inNotice.click();
  await expect(box.locator("dd").nth(1)).toHaveText("ATT&CK 18.1 and 20.1 · remap from 18.1, 2026-11-11 · 4 to check");
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  await expect(inNotice).toBeFocused();

  // The details panel, by keyboard: the dialog is over the panel, and Escape closes it alone.
  await page.getByRole("button", { name: "Report details" }).click();
  const inPanel = details(page).getByRole("button", { name: "Re-run technique mapping" });
  await inPanel.focus();
  await page.keyboard.press("Enter");
  await expect(box).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  await expect(details(page)).toBeVisible();
  await expect(inPanel).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(details(page)).toBeHidden();

  // The box of a flagged mapping in a behavior's panel.
  await cards(page).nth(0).click();
  const inBox = panel(page).getByRole("note").getByRole("button", { name: "Re-run technique mapping" });
  await inBox.click();
  await expect(box).toBeVisible();
  await box.getByRole("button", { name: "Cancel" }).click();
  await expect(box).toBeHidden();
  await expect(panel(page)).toBeVisible();
  await expect(inBox).toBeFocused();

  // Escape that arrives in the panel while the dialog is open over it (the
  // moment before the focus is in the dialog) closes the dialog, not the panel.
  await inBox.click();
  await expect(box).toBeVisible();
  await escapeIn(page.locator("[role=dialog]").filter({ hasText: "Mapped techniques" }));
  await expect(box).toBeHidden();
  await expect(panel(page)).toBeVisible();
  expect(writes(api)).toEqual([]);
});

test("'Re-run extraction' says what is replaced and queues one job; its notice, and the conflict of a second", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let job = latestJob(871, "indexing", "succeeded");
  let refuse = false;
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}", () => report({ latest_job: job }));
  api.answer("post", "/reports/{report_id}/analyses", () => {
    if (refuse) return conflict(BUSY);
    job = latestJob(435, "extraction", "queued");
    return reply(queued(435, "extraction"), 202);
  });
  await page.goto(ADDRESS);
  await expect(cards(page)).toHaveCount(5);
  await choose(page, "Re-run extraction", true);
  await page.clock.runFor(500);
  const box = extraction(page);
  await expect(box.locator("p")).toHaveText([
    "The extraction model reads the confirmed text and the 4 described figures again and writes a new set of behaviors. Use it after the extraction model or its prompt has changed.",
  ]);
  await expect(box.getByRole("listitem")).toHaveText([
    "It runs as a chain of jobs: extraction, technique mapping, name resolution, scoring and indexing. The report stays ready and keeps what it shows now until the whole chain has finished.",
    "The new behaviors then replace the current 31. The old ones are kept for the record.",
    "Verified marks and procedure links belong to the old behaviors and are not carried over.",
    "Campaign links to the old behaviors stay and are shown as superseded, so you can choose replacements on the campaign page.",
    "If a job fails, nothing changes.",
  ]);
  await expect(box.getByRole("button")).toHaveText(["Cancel", "Queue extraction"]);
  await page.keyboard.press("Escape");
  await closes(page, box);
  await expect(menuButton(page)).toBeFocused();
  expect(writes(api)).toEqual([]);

  // Queued, by keyboard.
  await choose(page, "Re-run extraction", true);
  await page.clock.runFor(500);
  await box.getByRole("button", { name: "Queue extraction" }).focus();
  await page.keyboard.press("Enter");
  await closes(page, box);
  expect(analyses(api)).toHaveLength(1);
  expect(analyses(api)[0]).toMatchObject({ params: { report_id: String(ID) }, query: {}, body: null });
  await expect(jobNotice(page)).toHaveText(
    "Extraction is queued as job #435. The behaviors shown here stay in place until the whole run has finished.Open the job",
  );
  await expect.poll(() => reads(api).length).toBe(2);
  // Followed: the chain goes on to its next stage.
  job = latestJob(436, "technique_mapping", "running");
  await page.clock.runFor(5000);
  await expect(jobNotice(page)).toContainText("Technique mapping is running as job #436.");
  // The chain ends: the evidence is read again; a second extraction can be queued.
  job = latestJob(439, "indexing", "succeeded");
  await page.clock.runFor(5000);
  await expect(jobNotice(page)).toHaveCount(0);
  await expect.poll(() => evidenceReads(api).length).toBe(2);

  // The service's conflict for one the page did not know of.
  refuse = true;
  await choose(page, "Re-run extraction", true);
  await page.clock.runFor(500);
  await box.getByRole("button", { name: "Queue extraction" }).click();
  await expect(box.getByRole("alert")).toHaveText([BUSY]);
  expect(analyses(api)).toHaveLength(2);
  await expect(jobNotice(page)).toHaveCount(0);
});

test("a re-run answered after its dialog was closed: the job is shown and followed; a refusal is said under the header's buttons", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let job = latestJob(871, "indexing", "succeeded");
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}", () => report({ latest_job: job }));
  let answer = held<boolean>();
  api.answer("post", "/reports/{report_id}/analyses", async () => {
    if (!(await answer.promise)) return conflict("The report is not ready. A report that failed is continued by retrying its job.");
    job = latestJob(435, "extraction", "queued");
    return reply(queued(435, "extraction"), 202);
  });
  await page.goto(ADDRESS);
  await expect(cards(page)).toHaveCount(5);
  const box = extraction(page);
  async function queueAndClose() {
    await choose(page, "Re-run extraction", true);
    await page.clock.runFor(500);
    await box.getByRole("button", { name: "Queue extraction" }).click();
    await box.getByRole("button", { name: "Cancel" }).click();
    await closes(page, box);
  }
  await queueAndClose();
  answer.release(false);
  await expect(said(page)).toHaveText([
    "The extraction was not queued. The report is not ready. A report that failed is continued by retrying its job.",
  ]);
  await expect(box).toBeHidden();
  await expect(jobNotice(page)).toHaveCount(0);

  answer = held();
  await queueAndClose();
  answer.release(true);
  await expect(jobNotice(page)).toContainText("Extraction is queued as job #435.");
  await expect(box).toBeHidden();
  const asked = reads(api).length;
  await page.clock.runFor(5000);
  await expect.poll(() => reads(api).length).toBeGreaterThan(asked);
});

test("a key refused on 'Queue mapping run': the key dialog, nothing queued again, and no button until a key is in use", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await open(page, api);
  api.answer("post", "/reports/{report_id}/mappings", unauthenticated);
  await choose(page, "Re-run technique mapping", true);
  await page.clock.runFor(500);
  const box = mapping(page);
  await box.getByRole("button", { name: "Queue mapping run" }).click();
  await keyAsked(page);
  await page.keyboard.press("Escape");
  await closes(page, page.getByRole("dialog", { name: "Enter your API key again" }));
  await expect(box).toBeVisible();
  await expect(box.getByRole("status")).toHaveText(["No key is in use, so nothing can be changed here."]);
  await expect(box.getByRole("button")).toHaveText(["Cancel", "Enter a key"]);
  await expect(box.getByRole("alert")).toHaveCount(0);
  await page.clock.runFor(60_000);
  expect(maps(api)).toHaveLength(1);
});

test("the evidence not read: the dialog says what it maps against and what the run does", async ({ page, api }) => {
  await open(page, api);
  api.answer("get", "/reports/{report_id}/evidence", down);
  await page.reload();
  await expect(main(page).getByRole("status").filter({ hasText: "The service is not available." })).toBeVisible();
  await choose(page, "Re-run technique mapping");
  const box = mapping(page);
  await expect(box.locator("dt")).toHaveText(["Maps against"]);
  await expect(box.getByRole("listitem")).toHaveCount(4);
  await expect(box.getByRole("button")).toHaveText(["Cancel", "Queue mapping run"]);
});
