// Jobs against the service itself, on the seeded test database: what the
// page shows is compared with the service's own answers and with what was
// seeded. Nothing is written here; the writes are in
// e2e/real/writes/job-*.spec.ts.
import type { Page } from "@playwright/test";
import { jobChip } from "../../../src/components/chips";
import {
  actions as actionsOf,
  facts,
  failure,
  FILTER_LABEL,
  KIND,
  listedCount,
  reportName,
  reportNote,
  rowAbout,
  rowWhen,
  stored,
  type Names,
} from "../../../src/jobs/words";
import { expect, test } from "../../fixtures";
import {
  actionNote,
  actions,
  drawn,
  factsOf,
  filter,
  head,
  job as shown,
  jobName,
  listLabel,
  part,
  row,
  rows,
  shownRow,
} from "../../support/jobsPage";
import {
  jobOf,
  jobsOf,
  namesOf,
  ofReport,
  openJobs,
  reportOf,
  seeded,
  writesOf,
  type Job,
  type JobState,
} from "../admin";
import { ask, send, tabKey, withKey } from "../stack";

const rowOf = (job: Job, names: Names) => {
  const look = jobChip(job.state, job.error);
  return [`#${job.id}`, KIND[job.kind][0], rowAbout(job, names), look.label, rowWhen(job)];
};

/** The job shown is the service's, region by region. */
async function expectJob(page: Page, job: Job, names: Names): Promise<void> {
  const report = await ofReport(page, job);
  await expect(jobName(page)).toHaveText(`Job #${job.id} · ${KIND[job.kind][0]}`);
  await expect(head(page).locator("h2 + span")).toHaveText(jobChip(job.state, job.error).label);
  await expect(head(page).locator("> div").nth(1)).toHaveText(`kind ${job.kind} · state ${job.state}`);
  await expect(head(page).locator("> p")).toHaveText(KIND[job.kind][1]);
  const failed = failure(job);
  if (failed === null) await expect(part(page, "jb-err")).toHaveCount(0);
  else {
    await expect(part(page, "jb-err").locator("> *")).toHaveText(
      [failed.head, failed.code ?? "", failed.text, failed.note].filter((one) => one !== ""),
    );
  }
  if (job.report_id === null) {
    await expect(part(page, "jb-rep").locator("p")).toHaveText("None. This kind of job works on no single report.");
  } else {
    const link = part(page, "jb-rep").locator("a");
    await expect(link).toHaveText(reportName(job.report_id, report!.title));
    await expect(link).toHaveAttribute("href", `/app/reports/${job.report_id}`);
    await expect(part(page, "jb-rep").locator("a + div")).toHaveText(reportNote(job, report));
  }
  // The notes of a heartbeat depend on the time; the keys and the values do not.
  const wanted = facts(job, names, Date.now()).map((fact) => `${fact.k}|${fact.v}`);
  // The campaign's name is read beside the list, after the job can be shown: the read is made again until it is there.
  await expect
    .poll(async () => (await factsOf(page, "jb-time")).map((line) => line.split("|").slice(0, 2).join("|")))
    .toEqual(wanted);
  const sum = stored(job);
  if (sum === null) await expect(part(page, "jb-sum")).toHaveCount(0);
  else {
    expect(await factsOf(page, "jb-sum")).toEqual(sum.facts.map((fact) => `${fact.k}|${fact.v}|${fact.note}`));
    await expect(part(page, "jb-sum").locator("h3").last()).toHaveText(sum.warnHead);
    await expect(part(page, "jb-sum").locator("li")).toHaveText(sum.warnings);
  }
  const can = actionsOf(job, report);
  await expect(actions(page).locator("button")).toHaveText([
    ...(can.canCancel ? ["Cancel job"] : []),
    ...(can.canRetry || can.retryBlocked ? ["Retry as a new job"] : []),
  ]);
  await expect(actionNote(page)).toHaveText(can.note);
}

test("an operator sees the jobs as the service lists them, newest first, each with the title of its report or the name of its campaign, and the first job shown", async ({
  page,
}) => {
  const sent = writesOf(page);
  await openJobs(page, "operator");
  const list = await jobsOf(page);
  const { jobs } = seeded();
  expect(list).toHaveLength(jobs.total);
  const names = await namesOf(page);
  // The titles and names are read after the list, so a row can be drawn
  // before its title: the read is made again until the rows have them.
  await expect.poll(() => drawn(page)).toEqual(list.map((one) => rowOf(one, names)));
  await expect(listLabel(page)).toHaveText("All jobs");
  await expect(filter(page, "All")).toHaveText(`All${listedCount(list.length)}`);
  // The titles are the reports' own: a job carries only the report's number.
  const titled = list.find((one) => one.report_id !== null)!;
  const report = await reportOf(page, titled.report_id!);
  await expect(row(page, titled.id).locator("span > span").nth(2)).toContainText(report.title!);
  // The first is shown, at its own address.
  await expect(page).toHaveURL(new RegExp(`/app/jobs\\?job=${list[0]!.id}$`));
  await expect(shownRow(page).locator("span > span").first()).toHaveText(`#${list[0]!.id}`);
  await expectJob(page, list[0]!, names);
  expect(sent).toEqual([]);
});

test("each state filters the list as the service does, and the seeded numbers are the ones listed", async ({
  page,
}) => {
  await openJobs(page, "operator");
  const { jobs } = seeded();
  const names = await namesOf(page);
  for (const state of ["queued", "running", "failed", "succeeded", "cancelled"] as JobState[]) {
    await filter(page, FILTER_LABEL[state]).click();
    await expect(listLabel(page)).toHaveText(`${FILTER_LABEL[state]} jobs`);
    const list = await jobsOf(page, `state=${state}`);
    expect(list).toHaveLength(jobs.by_state[state]);
    await expect(rows(page)).toHaveCount(list.length);
    await expect.poll(() => drawn(page)).toEqual(list.map((one) => rowOf(one, names)));
    await expect(filter(page, FILTER_LABEL[state])).toHaveText(`${FILTER_LABEL[state]}${list.length}`);
    await expect(page).toHaveURL(new RegExp(`/app/jobs\\?state=${state}&job=\\d+$`));
  }
  // Back restores the filter before.
  await page.goBack();
  await expect(listLabel(page)).toHaveText("Succeeded jobs");
});

test("each seeded job is shown as the service has it: failed, waiting to retry, running, cancelled, an import with warnings, a remap, and an error with markup as text", async ({
  page,
}) => {
  const { jobs, markup } = seeded();
  const names = await namesOf(page);
  await openJobs(page, "operator");
  for (const id of [
    jobs.failed_retryable,
    jobs.queued_waiting_for_retry,
    jobs.queued_cancellable,
    jobs.running,
    jobs.cancelled,
    jobs.failed_rerun_of_ready_report,
    jobs.failed_import,
    jobs.import_with_warnings,
    jobs.remap,
    jobs.error_has_markup,
  ]) {
    await page.goto(`/app/jobs?job=${id}`);
    const job = await jobOf(page, id);
    await expectJob(page, job, names);
    await expect(row(page, id)).toHaveAttribute("aria-current", "true");
  }
  // The last one's error holds markup: it is text, and no element was made of it.
  const hostile = await jobOf(page, jobs.error_has_markup);
  expect(hostile.error).toContain(markup.html);
  await expect(part(page, "jb-err")).toContainText(markup.html);
  await expect(shown(page).locator("img")).toHaveCount(0);
  // The import's warnings are the service's own lines.
  const imported = await jobOf(page, jobs.import_with_warnings);
  expect(imported.import_summary!.warnings_total).toBeGreaterThan(0);
});

test("'Jobs for this report' on a report's page lists that report's jobs alone, as the service does", async ({
  page,
}) => {
  const { reports } = seeded();
  const id = reports["rich"]!.id;
  await withKey(page, "operator");
  await page.goto(`/app/reports/${id}`);
  await page.locator('main button[aria-label="More actions"]').click();
  await page.getByRole("menuitem", { name: "Jobs for this report", exact: true }).click();
  const list = await jobsOf(page, `report_id=${id}`);
  expect(list.length).toBeGreaterThan(1);
  await expect(page).toHaveURL(new RegExp(`/app/jobs\\?report=${id}&job=${list[0]!.id}$`));
  await expect(listLabel(page)).toHaveText(`All jobs of report ${id}`);
  expect((await drawn(page)).map((one) => one[0])).toEqual(list.map((one) => `#${one.id}`));
  for (const one of list) expect(one.report_id).toBe(id);
  await expect(jobName(page)).toHaveText(`Job #${list[0]!.id} · ${KIND[list[0]!.kind][0]}`);
  // And back to every report's jobs.
  await page.getByRole("link", { name: "Show the jobs of every report" }).click();
  await expect(listLabel(page)).toHaveText("All jobs");
  await expect(rows(page)).toHaveCount(seeded().jobs.total);
});

test("the links to a job from the other pages open that job: the review queue, a report, a campaign and a brief", async ({
  page,
}) => {
  const { reports, campaigns, jobs } = seeded();
  const names = await namesOf(page);
  await withKey(page, "operator");

  // The review queue: "Open job" on the failed report.
  await page.goto("/app/review");
  await page.getByRole("link", { name: "Open job" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/jobs\\?job=${jobs.failed_retryable}$`));
  await expectJob(page, await jobOf(page, jobs.failed_retryable), names);

  // A report: "Open the job" in the notice of its newest job.
  const queued = reports["ingesting"]!.id;
  const report = await reportOf(page, queued);
  await page.goto(`/app/reports/${queued}`);
  await page.locator("main").getByRole("link", { name: "Open the job" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/jobs\\?job=${report.latest_job!.id}$`));
  await expectJob(page, await jobOf(page, report.latest_job!.id), names);

  // A campaign: "Open the job" on its failed draft.
  const spring = campaigns["spring"]!;
  await page.goto(`/app/campaigns/${spring.id}`);
  await page.locator("main").getByRole("link", { name: "Open the job" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/jobs\\?job=${spring.latest_draft_job!.id}$`));
  const draft = await jobOf(page, spring.latest_draft_job!.id);
  expect(draft.campaign_id).toBe(spring.id);
  await expectJob(page, draft, names);
  expect(await factsOf(page, "jb-time")).toContain(
    `Campaign|${spring.name}|the campaign the brief is drafted for`,
  );

  // A brief: "Open the drafting job".
  const briefs = await ask<{ id: number; job_id: number | null }[]>(
    page,
    "operator",
    `/campaigns/${spring.id}/briefs`,
  );
  const brief = briefs.find((one) => one.job_id !== null)!;
  await page.goto(`/app/briefs/${brief.id}`);
  await page.locator("main").getByRole("link", { name: "Open the drafting job" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/jobs\\?job=${brief.job_id}$`));
  await expectJob(page, await jobOf(page, brief.job_id!), names);
});

for (const role of ["reader", "submitter"] as const) {
  test(`a ${role} cannot reach Jobs and is shown why; the navigation does not offer it`, async ({ page }) => {
    const { jobs } = seeded();
    const asked: string[] = [];
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith("/jobs")) asked.push(path);
    });
    await withKey(page, role);
    await page.goto(`/app/jobs?job=${jobs.failed_retryable}`);
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toHaveText("This key cannot open Jobs");
    await expect(main.getByRole("paragraph")).toHaveText(
      `Jobs are for operator keys. The key in use is a ${role} key.`,
    );
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText([
      "Reports",
      "Entities",
      "Campaigns",
      "Clusters",
      "Feeds",
    ]);
    // The page asked nothing of the jobs; the service would refuse the list.
    expect(asked).toEqual([]);
    const refused = await send(page, { key: await tabKey(page) }, "GET", "/jobs");
    expect(refused.status()).toBe(403);
  });
}
