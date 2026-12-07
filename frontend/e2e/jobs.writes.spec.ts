// What Jobs writes (the canvas's Jobs artboard): "Cancel job" through its
// dialog and "Retry as a new job". Each request is asserted whole, is sent
// once, and its answer, its refusals and its late arrival are shown where
// the artboard and design 8.6 say.
import { answerJobs, ERRORS, job as jobOf, NOW, R, Service, TITLES } from "./data/jobList";
import { OPERATOR } from "./data/keys";
import { answerReports } from "./data/reports";
import { expect, held, keyDialog, refuse, reply, test } from "./fixtures";
import {
  actionNote,
  actions,
  address,
  broken,
  button,
  cancelButton,
  cancels,
  closes,
  conflict,
  dialog,
  dialogs,
  down,
  drawn,
  enterKey,
  expectBusy,
  factsOf,
  filter,
  forbidden,
  head,
  job,
  jobName,
  jobReads,
  keyAsked,
  kind,
  listReads,
  MARKUP,
  NOT_ALLOWED,
  notices,
  open,
  part,
  reportReads,
  retries,
  retryButton,
  row,
  rows,
  shownRow,
  unauthenticated,
  until,
  writes,
} from "./support/jobsPage";

/** For a check made again and again while a stopped clock is moved on. */
const SOON = { timeout: 250 };

const chip = (page: Parameters<typeof head>[0]) => head(page).locator("h2 + span");
const confirm = (page: Parameters<typeof head>[0]) => button(dialog(page), "Cancel job");
const keep = (page: Parameters<typeof head>[0]) => button(dialog(page), "Keep the job");

test("'Cancel job' opens the dialog, by mouse and by keyboard; 'Keep the job' and Escape close it with the focus back; nothing is sent", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  await cancelButton(page).click();
  const asking = dialog(page);
  await expect(asking).toBeVisible();
  await expect(asking.getByRole("heading", { level: 2 })).toHaveText("Cancel job #431?");
  await expect(asking.locator("p")).toHaveText([
    `The report "${TITLES[R.kit]}" becomes failed and waits for a retry.`,
    "A job that is already running may work for a few seconds more, but nothing it produces is stored. You can retry a cancelled job later.",
  ]);
  await expect(asking.locator("button")).toHaveText(["Keep the job", "Cancel job"]);
  // The focus is held in the dialog: its two buttons, round and round.
  await keep(page).focus();
  await page.keyboard.press("Tab");
  await expect(confirm(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(keep(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(asking).toBeHidden();
  await expect(cancelButton(page)).toBeFocused();

  // By keyboard: Enter opens it, Escape closes it; Space opens it too.
  await page.keyboard.press("Enter");
  await expect(asking).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(asking).toBeHidden();
  await expect(cancelButton(page)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(asking).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(asking).toBeHidden();
  expect(writes(api)).toEqual([]);
  // The job is as it was.
  await expect(chip(page)).toHaveText("running");
});

test("what the dialog says of the report: one that waits on the job, one that is ready, none, and one that could not be read", async ({
  page,
  api,
}) => {
  const service = new Service();
  service.set(jobOf(440, "technique_mapping", "queued", { report_id: R.oauth, attempts: 0 }));
  service.set(jobOf(441, "indexing", "running", { report_id: 990 }));
  await open(page, api, { service, address: address(440) });
  await expect(jobName(page)).toHaveText("Job #440 · Technique mapping");
  await expect(actionNote(page)).toHaveText("Cancelling leaves the report ready with its previous evidence.");
  await cancelButton(page).click();
  await expect(dialog(page).locator("p").first()).toHaveText(
    `The report "${TITLES[R.oauth]}" stays ready with its previous evidence.`,
  );
  await keep(page).click();

  await row(page, 430).click();
  await expect(jobName(page)).toHaveText("Job #430 · ATT&CK import");
  await cancelButton(page).click();
  await expect(dialog(page).getByRole("heading", { level: 2 })).toHaveText("Cancel job #430?");
  await expect(dialog(page).locator("p").first()).toHaveText(
    "This job works on no report, so nothing else changes.",
  );
  await keep(page).click();

  await row(page, 429).click();
  await expect(jobName(page)).toHaveText("Job #429 · Ingest");
  await cancelButton(page).click();
  await expect(dialog(page).locator("p").first()).toHaveText(
    'The report "Report 58, no title yet" becomes failed and waits for a retry.',
  );
  await keep(page).click();

  // Its report is gone: the dialog says what the service does in general.
  await row(page, 441).click();
  await expect(jobName(page)).toHaveText("Job #441 · Indexing");
  await expect(actionNote(page)).toHaveText("Cancelling stops this job. It can be retried later.");
  await cancelButton(page).click();
  await expect(dialog(page).locator("p").first()).toHaveText(
    "A report that was waiting on this job becomes failed and waits for a retry.",
  );
  expect(writes(api)).toEqual([]);
});

test("the dialog's 'Cancel job' sends the request once; the job is cancelled on the page at once, in the whole list, with the focus on what can be done next", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { address: "/app/jobs?state=running&job=431" });
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  await expect(rows(page)).toHaveCount(2);
  const gate = held<void>();
  api.answer("post", "/jobs/{job_id}/cancel", async (call) => {
    await gate.promise;
    return service.cancel(Number(call.params["job_id"])) as ReturnType<typeof jobOf>;
  });
  const lists = listReads(api).length;
  const reads = jobReads(api).length;
  await cancelButton(page).click();
  await confirm(page).click();
  await expectBusy(confirm(page));
  // A second press, a double press and Enter send nothing more.
  await confirm(page).click({ force: true });
  await confirm(page).dblclick({ force: true });
  await confirm(page).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => cancels(api).length).toBe(1);
  const sent = cancels(api)[0]!;
  expect(sent.method).toBe("post");
  expect(sent.path).toBe("/jobs/431/cancel");
  expect(sent.query).toEqual({});
  expect(sent.body).toBeNull();
  // Nothing has changed yet.
  await expect(dialog(page)).toBeVisible();
  await expect(page.locator("main article h2 + span")).toHaveText("running");

  gate.release();
  await expect(dialog(page)).toBeHidden();
  await expect(chip(page)).toHaveText("cancelled");
  await expect(head(page).locator("> div").nth(1)).toHaveText("kind extraction · state cancelled");
  expect(await factsOf(page, "jb-time")).toEqual([
    "Created|2026-11-11 14:36:02|",
    "Started|2026-11-11 14:36:04|",
    "Cancelled|2026-11-11 14:40:00|",
    "Attempts started|1|",
  ]);
  // As the artboard does: the filter is taken off, and the job is in the list as cancelled.
  await expect(page).toHaveURL(/\/app\/jobs\?job=431$/);
  await expect(filter(page, "All")).toHaveAttribute("aria-pressed", "true");
  await expect(rows(page)).toHaveCount(15);
  expect((await drawn(page))[0]).toEqual([
    "#431",
    "Extraction",
    TITLES[R.kit]!,
    "cancelled",
    "stopped 14:40",
  ]);
  await expect(shownRow(page)).toHaveCount(1);
  // The report was waiting on the job: it has failed, and the job can be retried.
  await expect(part(page, "jb-rep").locator("a + div")).toHaveText(
    "Report state: failed. It stays failed until this job is retried.",
  );
  await expect(actions(page).locator("button")).toHaveText(["Retry as a new job"]);
  await expect(retryButton(page)).toBeFocused();
  // The job and the list were read again; the request was not repeated.
  await expect.poll(() => jobReads(api).length).toBeGreaterThan(reads);
  await expect.poll(() => listReads(api).length).toBeGreaterThan(lists);
  expect(cancels(api)).toHaveLength(1);
  expect(writes(api)).toEqual(["POST /jobs/431/cancel"]);
  // Back is the filter the job was cancelled under.
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/jobs\?state=running&job=431$/);
  await expect(rows(page)).toHaveCount(1);
  await expect(chip(page)).toHaveText("cancelled");
});

test("a job that has finished cannot be cancelled: the service's words beside the button, nothing more to send, and the job read again", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true });
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  await cancelButton(page).click();
  await page.clock.runFor(500);
  await expect(dialog(page)).toBeVisible();
  // The job ends behind the page, and the page has not asked since.
  service.change(431, { state: "succeeded", finished_at: NOW.toISOString(), heartbeat_at: null });
  service.reports.get(R.kit)!.state = "ready";
  api.answer("post", "/jobs/{job_id}/cancel", () => conflict(`The job has already finished. ${MARKUP}`));
  const gate = held<void>();
  api.answer("get", "/jobs/{job_id}", async (call) => {
    await gate.promise;
    return service.jobs.get(Number(call.params["job_id"]))!;
  });
  const reads = jobReads(api).length;
  await confirm(page).click();
  // In the service's words, as text, in the dialog; the button is withdrawn at once.
  await expect(dialog(page).locator("[role=alert]")).toHaveText(`The job has already finished. ${MARKUP}`);
  await expect(dialog(page).locator("img")).toHaveCount(0);
  await expect(dialog(page).locator("button")).toHaveText(["Keep the job"]);
  await expect.poll(() => jobReads(api).length).toBe(reads + 1);
  // Enter and a tick send nothing while the job is read again.
  await page.keyboard.press("Enter");
  expect(cancels(api)).toHaveLength(1);
  gate.release();
  // The job as it is: finished. The dialog stays, with the refusal, and offers nothing to send.
  await expect(chip(page)).toHaveText("succeeded");
  await expect(dialog(page).locator("[role=status]")).toHaveText(
    "This job is no longer queued or running, so there is nothing to cancel.",
  );
  await expect(dialog(page).locator("[role=alert]")).toHaveText(`The job has already finished. ${MARKUP}`);
  await expect(dialog(page).locator("button")).toHaveText(["Keep the job"]);
  await keep(page).click();
  await closes(page, dialog(page));
  // No button is left on the job: the focus goes into the job, to the
  // first thing in it that can be pressed.
  await expect(actions(page).locator("button")).toHaveCount(0);
  await expect(part(page, "jb-rep").locator("a")).toBeFocused();
  await expect(actionNote(page)).toHaveText("Nothing to do. A finished job cannot be cancelled or retried.");
  expect(writes(api)).toEqual(["POST /jobs/431/cancel"]);
});

test("a job that ends while its dialog is open: the dialog stays and offers nothing to send; a tick, and a row that leaves the list, do not close it", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true, address: "/app/jobs?state=running&job=431" });
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  await cancelButton(page).click();
  await page.clock.runFor(500);
  await expect(dialog(page)).toBeVisible();
  // Ticks pass, with another job arriving in the list: the dialog is as it was.
  service.set(jobOf(450, "indexing", "running", { report_id: R.supply, heartbeat_at: NOW.toISOString() }));
  const lists = listReads(api).length;
  await until(page, () => expect(listReads(api).length).toBeGreaterThan(lists + 1));
  await expect(dialog(page).getByRole("heading", { level: 2 })).toHaveText("Cancel job #431?");
  await expect(dialog(page).locator("button")).toHaveText(["Keep the job", "Cancel job"]);
  await expect(page.locator('main section[aria-labelledby="jb-list"] > div > a')).toHaveCount(3);

  // The job ends and leaves the list of running jobs.
  service.change(431, { state: "failed", error: ERRORS.timeout, finished_at: NOW.toISOString(), heartbeat_at: null });
  service.reports.get(R.kit)!.state = "failed";
  await until(page, () =>
    expect(dialog(page).locator("[role=status]")).toHaveText(
      "This job is no longer queued or running, so there is nothing to cancel.",
      SOON,
    ),
  );
  await expect(dialog(page).getByRole("heading", { level: 2 })).toHaveText("Cancel job #431?");
  await expect(dialog(page).locator("button")).toHaveText(["Keep the job"]);
  // The list learns of it at its own next tick, which may come after the job's.
  await until(page, () =>
    expect(page.locator('main section[aria-labelledby="jb-list"] > div > a')).toHaveCount(2, SOON),
  );
  await page.keyboard.press("Enter");
  await closes(page, dialog(page));
  expect(writes(api)).toEqual([]);
  // The job that failed can be retried: its button has the focus.
  await expect(retryButton(page)).toBeFocused();
});

test("a cancel refused or failing: a job that is gone, the service down, a fault, a key that may not, and a key refused, each in its place", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true });
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  const ask = async () => {
    await cancelButton(page).click();
    await page.clock.runFor(500);
    await expect(dialog(page)).toBeVisible();
  };

  // The service is down: the notice in the dialog, the page's own words; the button stays.
  await ask();
  api.answer("post", "/jobs/{job_id}/cancel", down);
  await confirm(page).click();
  await expect(dialog(page).locator("[role=status]")).toHaveText(
    "The service is not available. Nothing was changed. Try again in a while.",
  );
  await expect(dialog(page).locator("[role=alert]")).toHaveCount(0);
  await expectBusy(confirm(page), false);
  // A fault of the service.
  api.answer("post", "/jobs/{job_id}/cancel", broken);
  await confirm(page).click();
  await expect(dialog(page).locator("[role=status]")).toHaveText(/^The service could not answer\./);
  // A key that may not: beside the button.
  api.answer("post", "/jobs/{job_id}/cancel", forbidden);
  await confirm(page).click();
  await expect(dialog(page).locator("[role=alert]")).toHaveText(NOT_ALLOWED);
  await expect(dialog(page).locator("[role=status]")).toHaveCount(0);
  expect(cancels(api)).toHaveLength(3);
  await expect(chip(page)).toHaveText("running");

  // The key is refused: the key dialog opens over this one, and Escape closes it first.
  api.answer("post", "/jobs/{job_id}/cancel", unauthenticated);
  await confirm(page).click();
  await keyAsked(page);
  await page.keyboard.press("Escape");
  await closes(page, keyDialog(page));
  await expect(dialogs(page)).toHaveCount(1);
  await expect(page.locator("[role=dialog] h2")).toHaveText("Cancel job #431?");
  // Without a key nothing is offered that sends, and the way to a key is.
  await expect(page.locator("[role=dialog] button")).toHaveText(["Keep the job", "Enter a key"]);
  await page.locator("[role=dialog] button", { hasText: "Enter a key" }).click();
  await keyAsked(page);
  answerJobs(api, service);
  await enterKey(page, "another-operator-key", OPERATOR);
  // The dialog is as it was; nothing was sent again by itself.
  await expect(dialog(page).locator("button")).toHaveText(["Keep the job", "Cancel job"]);
  expect(cancels(api)).toHaveLength(4);

  // The job is gone: it says so in its place, and the dialog goes with it.
  service.jobs.delete(431);
  await confirm(page).click();
  await until(page, () =>
    expect(job(page).getByRole("heading", { level: 2 })).toHaveText("This job was not found", SOON),
  );
  await expect(job(page).locator("p")).toHaveText("Job not found.");
  await expect(dialogs(page)).toHaveCount(0);
  expect(cancels(api)).toHaveLength(5);
  expect(cancels(api).at(-1)!.key).toBe("another-operator-key");
});

test("a cancel under way when its dialog is closed and opened again cannot be sent a second time; answered then, it is on the page and the filter stays", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { address: "/app/jobs?state=running&job=431" });
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  const gate = held<void>();
  api.answer("post", "/jobs/{job_id}/cancel", async (call) => {
    await gate.promise;
    return service.cancel(Number(call.params["job_id"])) as ReturnType<typeof jobOf>;
  });
  await cancelButton(page).click();
  await confirm(page).click();
  await expect.poll(() => cancels(api).length).toBe(1);
  await keep(page).click();
  await expect(dialog(page)).toBeHidden();
  // Opened again: its button is busy with the request of before.
  await cancelButton(page).click();
  await expectBusy(confirm(page));
  await confirm(page).click({ force: true });
  await confirm(page).focus();
  await page.keyboard.press("Enter");
  await keep(page).click();
  await expect(dialog(page)).toBeHidden();
  gate.release();
  // The answer reaches the job; the dialog it was sent from is gone, so the filter is left alone.
  await expect(chip(page)).toHaveText("cancelled");
  await expect(page).toHaveURL(/\/app\/jobs\?state=running&job=431$/);
  await expect(rows(page)).toHaveCount(1);
  await expect(actions(page).locator("button")).toHaveText(["Retry as a new job"]);
  expect(cancels(api)).toHaveLength(1);
});

test("a cancel answered after another job was opened changes nothing there; one answered after the page was left changes nothing on the page shown", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  answerReports(api);
  let gate = held<void>();
  let refusal = false;
  api.answer("post", "/jobs/{job_id}/cancel", async (call) => {
    await gate.promise;
    if (refusal) return down();
    return service.cancel(Number(call.params["job_id"])) as ReturnType<typeof jobOf>;
  });
  await cancelButton(page).click();
  await confirm(page).click();
  await expect.poll(() => cancels(api).length).toBe(1);
  await keep(page).click();
  await row(page, 428).click();
  await expect(jobName(page)).toHaveText("Job #428 · Figure capture");
  gate.release();
  // The list has it, read again; the job shown and its address are the other job's.
  await expect(row(page, 431).locator("span > span").nth(3)).toHaveText("cancelled");
  await expect(page).toHaveURL(/\/app\/jobs\?job=428$/);
  await expect(jobName(page)).toHaveText("Job #428 · Figure capture");
  await expect(chip(page)).toHaveText("running");
  await expect(notices(page)).toHaveCount(0);

  // A failure that arrives after another job was opened is said on the page.
  gate = held<void>();
  refusal = true;
  await cancelButton(page).click();
  await confirm(page).click();
  await expect.poll(() => cancels(api).length).toBe(2);
  await keep(page).click();
  await row(page, 420).click();
  await expect(jobName(page)).toHaveText("Job #420 · Embedding backfill");
  gate.release();
  await expect(notices(page)).toHaveText([
    "The service is not available. Nothing was changed. Try again in a while.",
  ]);
  await expect(jobName(page)).toHaveText("Job #420 · Embedding backfill");

  // The page is left while a cancel is under way.
  gate = held<void>();
  refusal = false;
  await row(page, 430).click();
  await expect(jobName(page)).toHaveText("Job #430 · ATT&CK import");
  await cancelButton(page).click();
  await confirm(page).click();
  await expect.poll(() => cancels(api).length).toBe(3);
  await keep(page).click();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Reports" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  const asked = listReads(api).length;
  gate.release();
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect(page.locator("main h1")).toHaveText("Report inventory · newest first");
  expect(listReads(api)).toHaveLength(asked);
});

test("'Retry as a new job' queues a new job and opens it, in the whole list; it is sent once, and the job it repeated cannot be retried again from the page", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { address: "/app/jobs?state=failed&job=427" });
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
  const gate = held<void>();
  api.answer("post", "/jobs/{job_id}/retry", async (call) => {
    await gate.promise;
    return reply(service.retry(Number(call.params["job_id"])) as ReturnType<typeof jobOf>, 202);
  });
  await retryButton(page).click();
  await expectBusy(retryButton(page));
  // A second press, a double press and Enter send nothing more.
  await retryButton(page).click({ force: true });
  await retryButton(page).dblclick({ force: true });
  await retryButton(page).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => retries(api).length).toBe(1);
  const sent = retries(api)[0]!;
  expect(sent.method).toBe("post");
  expect(sent.path).toBe("/jobs/427/retry");
  expect(sent.query).toEqual({});
  expect(sent.body).toBeNull();
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");

  gate.release();
  // The new job is the one shown, at its own address, with the filter taken off.
  await expect(page).toHaveURL(/\/app\/jobs\?job=432$/);
  await expect(jobName(page)).toHaveText("Job #432 · Ingest");
  await expect(chip(page)).toHaveText("queued");
  await expect(filter(page, "All")).toHaveAttribute("aria-pressed", "true");
  expect((await drawn(page))[0]).toEqual(["#432", "Ingest", "Report 57, no title yet", "queued", "created 14:40"]);
  await expect(row(page, 432)).toHaveAttribute("aria-current", "true");
  await expect(part(page, "jb-rep").locator("a + div")).toHaveText(
    "Report state: ingesting. It can have no other job while this one is queued or running.",
  );
  expect(await factsOf(page, "jb-time")).toEqual([
    "Created|2026-11-11 14:40:00|",
    "Not started before|2026-11-11 14:40:00|",
    "Attempts started|0|not picked up by a worker yet",
  ]);
  await expect(actions(page).locator("button")).toHaveText(["Cancel job"]);
  expect(jobReads(api).map((call) => call.path)).toContain("/jobs/432");

  // Back is the job that was retried: it stays as history and cannot be retried again.
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/jobs\?state=failed&job=427$/);
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
  await expect(retryButton(page)).toBeDisabled();
  await expect(actionNote(page)).toHaveText(
    "Only the newest job of a report can be retried. Open job #432 instead.",
  );
  await retryButton(page).click({ force: true });
  expect(retries(api)).toHaveLength(1);
  expect(writes(api)).toEqual(["POST /jobs/427/retry"]);
});

test("a retry in a list of one kind keeps the kind: the state is taken off, and the new job is in the list", async ({
  page,
  api,
}) => {
  await open(page, api, { address: "/app/jobs?state=failed&kind=ingest&job=427" });
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
  await retryButton(page).click();
  await expect(page).toHaveURL(/\/app\/jobs\?kind=ingest&job=432$/);
  await expect(jobName(page)).toHaveText("Job #432 · Ingest");
  await expect(filter(page, "All")).toHaveAttribute("aria-pressed", "true");
  await expect(kind(page)).toHaveValue("ingest");
  await expect(rows(page)).toHaveCount(4);
  expect((await drawn(page)).map((one) => one[0])).toEqual(["#432", "#429", "#427", "#423"]);
  await expect(row(page, 432)).toHaveAttribute("aria-current", "true");
  expect(writes(api)).toEqual(["POST /jobs/427/retry"]);
});

test("a cancel in a list of one kind keeps the kind: the state is taken off, and the job is in the list as cancelled", async ({
  page,
  api,
}) => {
  await open(page, api, { address: "/app/jobs?state=running&kind=extraction&job=431" });
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  await expect(rows(page)).toHaveCount(1);
  await cancelButton(page).click();
  await button(dialog(page), "Cancel job").click();
  await expect(page).toHaveURL(/\/app\/jobs\?kind=extraction&job=431$/);
  await expect(filter(page, "All")).toHaveAttribute("aria-pressed", "true");
  await expect(kind(page)).toHaveValue("extraction");
  await expect(rows(page)).toHaveCount(2);
  expect((await drawn(page)).map((one) => [one[0], one[3]])).toEqual([
    ["#431", "cancelled"],
    ["#421", "cancelled"],
  ]);
  await expect(row(page, 431)).toHaveAttribute("aria-current", "true");
  expect(writes(api)).toEqual(["POST /jobs/431/cancel"]);
});

test("a retry answered after another kind was chosen leaves that kind and the job shown as they are", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { address: address(427) });
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
  answerReports(api);
  const gate = held<void>();
  api.answer("post", "/jobs/{job_id}/retry", async (call) => {
    await gate.promise;
    return reply(service.retry(Number(call.params["job_id"])) as ReturnType<typeof jobOf>, 202);
  });
  await retryButton(page).click();
  await expect.poll(() => retries(api).length).toBe(1);
  // The ingests alone: the job shown is one of them, and stays.
  await kind(page).selectOption({ label: "Ingest" });
  await expect(page).toHaveURL(/\/app\/jobs\?kind=ingest&job=427$/);
  const answered = page.waitForResponse(
    (response) => response.request().method() === "POST" && response.url().endsWith("/jobs/427/retry"),
  );
  gate.release();
  await answered;
  await expect(retryButton(page)).toBeDisabled();
  await expect(page).toHaveURL(/\/app\/jobs\?kind=ingest&job=427$/);
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
});

test("a retry by keyboard, of a job with no report: the new job is opened, and the old one says which job it was retried as", async ({
  page,
  api,
}) => {
  await open(page, api, { address: address(424) });
  await expect(jobName(page)).toHaveText("Job #424 · Brief drafting");
  await retryButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/jobs\?job=432$/);
  await expect(jobName(page)).toHaveText("Job #432 · Brief drafting");
  expect(await factsOf(page, "jb-time")).toContain(
    "Campaign|December 2026 · Build pipeline implant|the campaign the brief is drafted for",
  );
  expect(retries(api).map((call) => call.path)).toEqual(["/jobs/424/retry"]);
  await page.goBack();
  await expect(jobName(page)).toHaveText("Job #424 · Brief drafting");
  // The service would queue the work again; the page does not offer it twice.
  await expect(retryButton(page)).toBeDisabled();
  await expect(actionNote(page)).toHaveText("This job was retried as job #432. Open job #432 instead.");
  // Space on the retry of another job.
  await row(page, 419).click();
  await expect(jobName(page)).toHaveText("Job #419 · ATT&CK import");
  await retryButton(page).focus();
  await page.keyboard.press("Space");
  await expect(page).toHaveURL(/\/app\/jobs\?job=433$/);
  await expect(jobName(page)).toHaveText("Job #433 · ATT&CK import");
  expect(await factsOf(page, "jb-time")).toContain("ATT&CK release|18.1|the release to import");
  expect(retries(api).map((call) => call.path)).toEqual(["/jobs/424/retry", "/jobs/419/retry"]);
});

test("a retry refused: the service's words beside the button, which is withdrawn until the job is read again; one that fails for a while is the notice at the top", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { address: address(427) });
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
  api.answer("post", "/jobs/{job_id}/retry", () =>
    conflict(`The report already has a queued or running job. ${MARKUP}`),
  );
  const gate = held<void>();
  api.answer("get", "/jobs/{job_id}", async (call) => {
    await gate.promise;
    return service.jobs.get(Number(call.params["job_id"]))!;
  });
  const reads = jobReads(api).length;
  const lists = listReads(api).length;
  await retryButton(page).click();
  await expect(actions(page).locator("[role=alert]")).toHaveText(
    `The report already has a queued or running job. ${MARKUP}`,
  );
  await expect(actions(page).locator("img")).toHaveCount(0);
  // Withdrawn while the job is read again: nothing can be sent.
  await expect(retryButton(page)).toHaveCount(0);
  await expect.poll(() => jobReads(api).length).toBe(reads + 1);
  await expect.poll(() => listReads(api).length).toBe(lists + 1);
  gate.release();
  await expect(retryButton(page)).toBeEnabled();
  await expect(page).toHaveURL(/\/app\/jobs\?job=427$/);
  expect(retries(api)).toHaveLength(1);

  // The service is down: the notice at the top of the page, the page's own words.
  api.answer("post", "/jobs/{job_id}/retry", down);
  await retryButton(page).click();
  await expect(notices(page)).toHaveText([
    "The service is not available. Nothing was changed. Try again in a while.",
  ]);
  await expect(actions(page).locator("[role=alert]")).toHaveCount(0);
  await expectBusy(retryButton(page), false);
  // A key that may not: beside the button.
  api.answer("post", "/jobs/{job_id}/retry", forbidden);
  await retryButton(page).click();
  await expect(actions(page).locator("[role=alert]")).toHaveText(NOT_ALLOWED);
  await expect(notices(page)).toHaveCount(0);
  // An invalid request: the service's words.
  api.answer("post", "/jobs/{job_id}/retry", () => refuse(422, "invalid_request", "The request is not valid."));
  await retryButton(page).click();
  await expect(actions(page).locator("[role=alert]")).toHaveText("The request is not valid.");
  expect(retries(api)).toHaveLength(4);
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
});

test("a retry of a job that is gone says so in its place; a key refused on a retry opens the key dialog and nothing is sent again", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true, address: address(427) });
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
  api.answer("post", "/jobs/{job_id}/retry", unauthenticated);
  await retryButton(page).click();
  await keyAsked(page);
  // Under the dialog the job stays, with nothing that sends.
  await expect(page.locator("main article h2")).toHaveText("Job #427 · Ingest");
  await expect(page.locator('main article section[aria-label="Actions"] button')).toHaveText(["Enter a key"]);
  answerJobs(api, service);
  await enterKey(page, "another-operator-key", OPERATOR);
  await expect(retryButton(page)).toBeEnabled();
  expect(retries(api)).toHaveLength(1);
  await page.clock.runFor(10_000);
  expect(retries(api)).toHaveLength(1);

  service.jobs.delete(427);
  await retryButton(page).click();
  await until(page, () =>
    expect(job(page).getByRole("heading", { level: 2 })).toHaveText("This job was not found", SOON),
  );
  await expect(job(page).locator("p")).toHaveText("Job not found.");
  expect(retries(api)).toHaveLength(2);
  expect(retries(api)[1]!.key).toBe("another-operator-key");
  await expect(page).toHaveURL(/\/app\/jobs\?job=427$/);
});

test("a retry answered after another job was opened does not change the address; one answered after the page was left changes nothing on the page shown", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { address: address(427) });
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
  answerReports(api);
  let gate = held<void>();
  api.answer("post", "/jobs/{job_id}/retry", async (call) => {
    await gate.promise;
    return reply(service.retry(Number(call.params["job_id"])) as ReturnType<typeof jobOf>, 202);
  });
  await retryButton(page).click();
  await expect.poll(() => retries(api).length).toBe(1);
  await row(page, 426).click();
  await expect(jobName(page)).toHaveText("Job #426 · Technique mapping");
  gate.release();
  // The new job is in the list; the job shown and the address are as they were.
  await expect(row(page, 432)).toHaveCount(1);
  await expect(page).toHaveURL(/\/app\/jobs\?job=426$/);
  await expect(jobName(page)).toHaveText("Job #426 · Technique mapping");
  await expect(shownRow(page).locator("span > span").first()).toHaveText("#426");
  // The job that was retried cannot be retried again.
  await row(page, 427).click();
  await expect(retryButton(page)).toBeDisabled();
  await expect(actionNote(page)).toHaveText(
    "Only the newest job of a report can be retried. Open job #432 instead.",
  );

  // The page is left while a retry is under way.
  gate = held<void>();
  await row(page, 421).click();
  await expect(jobName(page)).toHaveText("Job #421 · Extraction");
  await retryButton(page).click();
  await expect.poll(() => retries(api).length).toBe(2);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Reports" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  const asked = listReads(api).length;
  gate.release();
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect(page.locator("main h1")).toHaveText("Report inventory · newest first");
  expect(listReads(api)).toHaveLength(asked);
  expect(retries(api).map((call) => call.path)).toEqual(["/jobs/427/retry", "/jobs/421/retry"]);
});

test("a retry answered after another filter was chosen leaves that filter and the job shown as they are", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { address: address(427) });
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
  answerReports(api);
  const gate = held<void>();
  api.answer("post", "/jobs/{job_id}/retry", async (call) => {
    await gate.promise;
    return reply(service.retry(Number(call.params["job_id"])) as ReturnType<typeof jobOf>, 202);
  });
  await retryButton(page).click();
  await expect.poll(() => retries(api).length).toBe(1);
  // The failed jobs alone: the job shown is one of them, and stays.
  await filter(page, "Failed").click();
  await expect(page).toHaveURL(/\/app\/jobs\?state=failed&job=427$/);
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
  const answered = page.waitForResponse(
    (response) => response.request().method() === "POST" && response.url().endsWith("/jobs/427/retry"),
  );
  gate.release();
  await answered;
  // The retry is known to the page: the job cannot be retried again.
  await expect(retryButton(page)).toBeDisabled();
  await expect(actionNote(page)).toHaveText(
    "Only the newest job of a report can be retried. Open job #432 instead.",
  );
  // The filter chosen since and the job shown are as they were.
  await expect(page).toHaveURL(/\/app\/jobs\?state=failed&job=427$/);
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
});

test("a retry's failure stays said when another filter is chosen and the job is still the one shown", async ({
  page,
  api,
}) => {
  await open(page, api, { address: address(427) });
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
  api.answer("post", "/jobs/{job_id}/retry", down);
  await retryButton(page).click();
  const NOTICE = "The service is not available. Nothing was changed. Try again in a while.";
  await expect(notices(page)).toHaveText([NOTICE]);
  // The failed jobs alone: the job is one of them, and stays shown with what its retry came to.
  const lists = listReads(api).length;
  await filter(page, "Failed").click();
  await expect(page).toHaveURL(/\/app\/jobs\?state=failed&job=427$/);
  await expect.poll(() => listReads(api).length).toBeGreaterThan(lists);
  await expect(rows(page).first()).toBeVisible();
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
  await expect(notices(page)).toHaveText([NOTICE]);
  expect(retries(api)).toHaveLength(1);
});

test("a retry answered after Back restored another filter leaves that filter and the job shown as they are", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { address: `${address(427).replace("?job=", "?state=failed&job=")}` });
  await expect(page).toHaveURL(/\/app\/jobs\?state=failed&job=427$/);
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
  await filter(page, "All").click();
  await expect(page).toHaveURL(/\/app\/jobs\?job=427$/);
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
  answerReports(api);
  const gate = held<void>();
  api.answer("post", "/jobs/{job_id}/retry", async (call) => {
    await gate.promise;
    return reply(service.retry(Number(call.params["job_id"])) as ReturnType<typeof jobOf>, 202);
  });
  await retryButton(page).click();
  await expect.poll(() => retries(api).length).toBe(1);
  // Back: the failed jobs alone again, with the same job shown.
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/jobs\?state=failed&job=427$/);
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
  const answered = page.waitForResponse(
    (response) => response.request().method() === "POST" && response.url().endsWith("/jobs/427/retry"),
  );
  gate.release();
  await answered;
  await expect(retryButton(page)).toBeDisabled();
  await expect(actionNote(page)).toHaveText(
    "Only the newest job of a report can be retried. Open job #432 instead.",
  );
  await expect(page).toHaveURL(/\/app\/jobs\?state=failed&job=427$/);
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
});

test("a job the service retried elsewhere: the page learns it from the report and blocks the retry", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true, address: address(421) });
  await expect(jobName(page)).toHaveText("Job #421 · Extraction");
  await expect(retryButton(page)).toBeEnabled();
  // Another client retries it; the page is told when it next reads the job.
  service.retry(421);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const reads = reportReads(api).length;
  await retryButton(page).click();
  // The service refuses: the report has a newer job.
  await expect(actions(page).locator("[role=alert]")).toHaveText("The report has a newer job; retry that one.");
  await until(page, () => expect(reportReads(api).length).toBeGreaterThan(reads));
  await expect(retryButton(page)).toBeDisabled();
  await expect(actionNote(page)).toHaveText(
    "Only the newest job of a report can be retried. Open job #432 instead.",
  );
  await expect(part(page, "jb-rep").locator("a + div")).toHaveText(
    "Report state: enriching. Job #432 is the newer job for this report.",
  );
  expect(retries(api)).toHaveLength(1);
});
