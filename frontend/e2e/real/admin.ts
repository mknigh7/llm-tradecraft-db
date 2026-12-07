// What the real-API tests of Jobs and ATT&CK releases share: the pages
// opened with a role's key, and the service's own answers to compare the
// pages with. No worker runs on the test stack: a job that a test queues
// stays queued.
import type { Page } from "@playwright/test";
import type { components } from "../../src/api/schema";
import type { Names, OfReport } from "../../src/jobs/words";
import { expect } from "../fixtures";
import { ask, manifest, withKey, type Role } from "./stack";

type Schemas = components["schemas"];
export type Job = Schemas["JobOut"];
export type JobState = Schemas["JobState"];
export type Release = Schemas["AttackVersionOut"];
export type Row = Schemas["ReportSummary"];
export type Report = Schemas["ReportDetail"];
export type Campaign = Schemas["CampaignOut"];
export type Remap = Schemas["RemapOut"];

export { tell, writesOf, messageOf } from "./campaigns";

export type Seeded = {
  reports: Record<string, { id: number; title: string; state: string }>;
  campaigns: Record<string, { id: number; name: string; latest_draft_job?: { id: number } }>;
  attack: { current: string; older: string; versions: Record<string, { import_job_id: number }> };
  jobs: {
    total: number;
    by_state: Record<JobState, number>;
    queued_cancellable: number;
    queued_waiting_for_retry: number;
    running: number;
    failed_retryable: number;
    failed_import: number;
    failed_rerun_of_ready_report: number;
    cancelled: number;
    error_has_markup: number;
    import_with_warnings: number;
    remap: number;
  };
  markup: { html: string };
};
export const seeded = () => manifest<Seeded>();

export const jobsOf = (page: Page, query = "", role: Role = "operator") =>
  ask<Job[]>(page, role, `/jobs?${query === "" ? "" : `${query}&`}limit=200`);
export const jobOf = (page: Page, id: number, role: Role = "operator") =>
  ask<Job>(page, role, `/jobs/${id}`);
export const reportOf = (page: Page, id: number, role: Role = "operator") =>
  ask<Report>(page, role, `/reports/${id}`);
export const releasesOf = (page: Page, role: Role = "operator") =>
  ask<Release[]>(page, role, "/attack/versions");
export const toCheckOf = (page: Page, role: Role = "operator") =>
  ask<Row[]>(page, role, "/reports?needs_review=true&limit=50");
/** The remap jobs that are queued or running. */
export async function remapJobsOf(page: Page): Promise<Job[]> {
  return [
    ...(await jobsOf(page, "kind=attack_remap&state=queued")),
    ...(await jobsOf(page, "kind=attack_remap&state=running")),
  ];
}

/** The titles and names beside the jobs, as the page reads them. */
export async function namesOf(page: Page): Promise<Names> {
  const reports = await ask<Row[]>(page, "operator", "/reports?limit=200");
  const campaigns = await ask<Campaign[]>(page, "operator", "/campaigns?limit=200");
  return {
    reports: new Map(reports.map((one) => [one.id, one.title])),
    campaigns: new Map(campaigns.map((one) => [one.id, one.name])),
  };
}

/** What the page knows of a job's report, from the service. */
export async function ofReport(page: Page, job: Job): Promise<OfReport> {
  return job.report_id === null ? undefined : reportOf(page, job.report_id);
}

/** Opens Jobs with the key of a role, and waits for its list and for
    the job shown, when one is. */
export async function openJobs(page: Page, role: Role, address = "/app/jobs"): Promise<void> {
  await withKey(page, role);
  await page.goto(address);
  await expect(page.locator("main h1")).toHaveText("Jobs");
  await expect(page.locator("#jb-list")).toBeVisible();
  await expect(page.locator('main section[aria-labelledby="jb-list"] [role=status]')).toHaveCount(0);
  await expect(page.locator("main article [role=status]", { hasText: "Loading" })).toHaveCount(0);
}

/** Opens ATT&CK releases with the key of a role, and waits for what it reads. */
export async function openAttack(page: Page, role: Role): Promise<void> {
  await withKey(page, role);
  await page.goto("/app/attack");
  await expect(page.locator("main h1")).toHaveText("ATT&CK releases");
  await expect(page.locator("#ar-list")).toBeVisible();
}
