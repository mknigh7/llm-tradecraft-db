// The links to a job from the other pages, followed end to end: each opens
// that job, by the address `jobs?job={id}`, and "Jobs for this report"
// lists one report's jobs (`jobs?report={id}`). The review queue's "Open
// job" is followed in queue.spec.ts.
import { Service as Briefs } from "./data/briefs";
import { campaign, detail, failedJob, FAILED_JOB, Service as Campaigns } from "./data/campaigns";
import { answerAdd, submission } from "./data/intake";
import { ERRORS, job as jobOf, Service, type Job } from "./data/jobList";
import { ID, latestJob, report } from "./data/report";
import { expect, reply, signIn, test } from "./fixtures";
import type { Api } from "./support/api";
import { open as openBrief } from "./support/briefPage";
import { open as openCampaign, versions } from "./support/campaignPage";
import {
  factsOf,
  jobName,
  jobReads,
  listLabel,
  listReads,
  part,
  rows,
  shownRow,
} from "./support/jobsPage";
import { choose, dialog, jobNotice, open as openReport } from "./support/reportPage";

/** Answers what Jobs asks of the jobs themselves. What it reads beside
    them (the reports, the campaigns, a job's report) is the test's. */
function serve(api: Api, jobs: Job[]): Service {
  const service = new Service({ jobs, reports: {}, campaigns: [] });
  api.answer("get", "/jobs", (call) => service.list(call.query));
  api.answer("get", "/jobs/{job_id}", (call) => service.jobs.get(Number(call.params["job_id"]))!);
  return service;
}

test("a report's notice of its newest job: 'Open the job' opens that job, with the report it works on", async ({
  page,
  api,
}) => {
  const shown = report({ latest_job: latestJob(433, "technique_mapping", "queued") });
  await openReport(page, api, { report: shown });
  serve(api, [
    jobOf(434, "indexing", "succeeded"),
    jobOf(433, "technique_mapping", "queued", { report_id: ID, attempts: 0 }),
  ]);
  api.answer("get", "/reports", []);
  api.answer("get", "/campaigns", []);
  await jobNotice(page).getByRole("link", { name: "Open the job" }).click();
  await expect(page).toHaveURL(/\/app\/jobs\?job=433$/);
  await expect(jobName(page)).toHaveText("Job #433 · Technique mapping");
  await expect(shownRow(page)).toContainText("#433");
  // The job's report is the one the link came from.
  await expect(part(page, "jb-rep").locator("a")).toHaveText(shown.title!);
  await expect(part(page, "jb-rep").locator("a")).toHaveAttribute("href", `/app/reports/${ID}`);
  expect(jobReads(api).map((call) => call.path)).toEqual(["/jobs/433"]);
  // And back to the report.
  await part(page, "jb-rep").locator("a").click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}$`));
});

test("a report's menu: 'Jobs for this report' lists that report's jobs alone", async ({ page, api }) => {
  await openReport(page, api);
  serve(api, [
    jobOf(872, "indexing", "succeeded"),
    jobOf(871, "indexing", "succeeded", { report_id: ID }),
    jobOf(860, "extraction", "succeeded", { report_id: ID }),
  ]);
  api.answer("get", "/reports", []);
  api.answer("get", "/campaigns", []);
  await choose(page, "Jobs for this report");
  await expect(page).toHaveURL(new RegExp(`/app/jobs\\?report=${ID}&job=871$`));
  await expect(listLabel(page)).toHaveText(`All jobs of report ${ID}`);
  await expect(rows(page)).toHaveCount(2);
  expect(listReads(api).map((call) => call.query)).toEqual([{ limit: ["200"], report_id: [String(ID)] }]);
  await expect(jobName(page)).toHaveText("Job #871 · Indexing");
});

test("a re-run's dialog on a report with a job under way: 'Open the job' opens that job", async ({
  page,
  api,
}) => {
  await openReport(page, api, { report: report({ latest_job: latestJob(433, "extraction", "running") }) });
  serve(api, [jobOf(433, "extraction", "running", { report_id: ID })]);
  api.answer("get", "/reports", []);
  api.answer("get", "/campaigns", []);
  await choose(page, "Re-run technique mapping");
  await dialog(page, "Re-run technique mapping").getByRole("link", { name: "Open the job" }).click();
  await expect(page).toHaveURL(/\/app\/jobs\?job=433$/);
  await expect(jobName(page)).toHaveText("Job #433 · Extraction");
  // The dialog is gone with the page it was on.
  await expect(page.locator("[role=dialog]")).toHaveCount(0);
});

test("Add a report: 'Open the job' on 'Report added' opens the ingest job the service queued", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerAdd(api);
  const sent = submission(301, 911, { source_url: "https://example.invalid/reports/edr-killers" });
  api.answer("post", "/reports/url", () => reply(sent, 202));
  await page.goto("/app/reports/new");
  await page.locator('form[aria-label="New report"] input[type="url"]').fill("https://example.invalid/reports/edr-killers");
  await page.locator('form[aria-label="New report"] button[type="submit"]').click();
  const card = page.locator('section[aria-label="Report added"]');
  await expect(card).toBeVisible();
  const service = serve(api, [jobOf(911, "ingest", "queued", { report_id: 301, attempts: 0 })]);
  service.reports.set(301, { title: null, state: "ingesting" });
  api.answer("get", "/campaigns", []);
  api.answer("get", "/reports/{report_id}", (call) => service.report(Number(call.params["report_id"]))!);
  await card.getByRole("link", { name: "Open the job" }).click();
  await expect(page).toHaveURL(/\/app\/jobs\?job=911$/);
  await expect(jobName(page)).toHaveText("Job #911 · Ingest");
  await expect(part(page, "jb-rep").locator("a")).toHaveText("Report 301, no title yet");
  await expect(part(page, "jb-rep").locator("a + div")).toHaveText(
    "Report state: ingesting. It can have no other job while this one is queued or running.",
  );
});

test("a campaign's failed draft: 'Open the job' opens the drafting job, which names the campaign", async ({
  page,
  api,
}) => {
  const campaigns = await openCampaign(page, api, {
    service: new Campaigns({ campaign: detail({ latest_draft_job: failedJob("model_refused") }) }),
  });
  const { id, name } = campaigns.campaign;
  serve(api, [
    jobOf(FAILED_JOB, "brief_draft", "failed", { campaign_id: id, error: ERRORS.model_refused }),
  ]);
  api.answer("get", "/reports", []);
  api.answer("get", "/campaigns", [campaign(id, name)]);
  await versions(page).nth(0).getByRole("link", { name: "Open the job" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/jobs\\?job=${FAILED_JOB}$`));
  await expect(jobName(page)).toHaveText(`Job #${FAILED_JOB} · Brief drafting`);
  expect(await factsOf(page, "jb-time")).toContain(`Campaign|${name}|the campaign the brief is drafted for`);
  await expect(part(page, "jb-err").locator("> *")).toHaveText([
    "Why it failed",
    "model_refused",
    "The model declined to answer.",
    "This kind of failure is not retried automatically.",
  ]);
});

test("a brief: 'Open the drafting job' opens the job that drafted it", async ({ page, api }) => {
  await openBrief(page, api, { service: new Briefs() });
  serve(api, [jobOf(593, "brief_draft", "succeeded", { campaign_id: 5 })]);
  api.answer("get", "/reports", []);
  api.answer("get", "/campaigns", []);
  await page.locator("main").getByRole("link", { name: "Open the drafting job" }).click();
  await expect(page).toHaveURL(/\/app\/jobs\?job=593$/);
  await expect(jobName(page)).toHaveText("Job #593 · Brief drafting");
  await expect(part(page, "jb-rep").locator("p")).toHaveText("None. This kind of job works on no single report.");
});
