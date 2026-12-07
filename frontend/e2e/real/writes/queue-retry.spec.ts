// An operator retries a failed job from the review queue, against the
// service itself. No worker runs on the test stack: the job the service
// queues stays queued, and the page is seen to follow its report. A second
// retry of the old job is the service's conflict.
import { expect, test } from "../../fixtures";
import {
  button,
  failedRows,
  heading,
  nameRows,
  openQueue,
  readsOf,
  seeded,
  writesOf,
  type Counts,
  type Job,
  type Report,
  type Row,
} from "../intake";
import { ask, withKey } from "../stack";

test("an operator retries a failed job: the job the service queued is named and followed; in another tab the old job's retry is refused by the service", async ({
  page,
  context,
}) => {
  const { reports, jobs } = seeded();
  const id = reports["failed"]!.id;
  const before = await ask<Report>(page, "operator", `/reports/${id}`);
  expect(before.state).toBe("failed");
  expect(before.latest_job).toMatchObject({ id: jobs.failed_retryable, state: "failed" });

  // A second tab on the queue, which will not know of the retry.
  const other = await context.newPage();
  await withKey(other, "operator");
  await other.goto("/app/review");
  await expect(failedRows(other)).toHaveCount(1);

  const start = new Date();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
  const sent = writesOf(page);
  const followed = readsOf(page, `/reports/${id}`);
  await openQueue(page, "operator");
  const row = failedRows(page).first();
  await expect(row).toContainText(before.title!);
  await button(row, "Retry").click();
  await expect(row.getByRole("status")).toContainText("Queued again as job #");
  expect(sent).toEqual([
    { method: "POST", path: `/jobs/${jobs.failed_retryable}/retry`, query: {}, body: null, type: null },
  ]);

  // The service: a new job of the same kind, queued, and the report is being processed again.
  const now = await ask<Report>(page, "operator", `/reports/${id}`);
  expect(now.state).not.toBe("failed");
  expect(now.latest_job).toMatchObject({ kind: before.latest_job!.kind, state: "queued", error: null });
  expect(now.latest_job!.id).toBeGreaterThan(jobs.failed_retryable);
  const job = await ask<Job>(page, "operator", `/jobs/${now.latest_job!.id}`);
  expect(job).toMatchObject({ report_id: id, state: "queued", attempts: 0 });
  const old = await ask<Job>(page, "operator", `/jobs/${jobs.failed_retryable}`);
  expect(old.state).toBe("failed");
  // The page names that job, and links to it.
  await expect(row.getByRole("status")).toHaveText(`Queued again as job #${job.id}`);
  await expect(row.getByRole("link", { name: "Open job" })).toHaveAttribute("href", `/app/jobs?job=${job.id}`);
  await expect(row.locator("button")).toHaveCount(0);
  // The queue no longer counts it; the row stays while its work is under way.
  const counts = await ask<Counts>(page, "operator", "/counts");
  expect(counts.reports["failed"]).toBe(0);
  await expect(heading(page, "failed")).toHaveText("Failed · 0");
  expect(await ask<Row[]>(page, "operator", "/reports?state=failed")).toEqual([]);
  await expect(failedRows(page)).toHaveCount(1);

  // The report is followed every 5 seconds. No worker takes the job: it stays queued.
  const first = followed.length;
  await expect(async () => {
    await page.clock.runFor(5000);
    expect(followed.length).toBeGreaterThanOrEqual(first + 2);
  }).toPass({ intervals: [20] });
  await expect(row.getByRole("status")).toHaveText(`Queued again as job #${job.id}`);
  expect((await ask<Report>(page, "operator", `/reports/${id}`)).latest_job).toEqual(now.latest_job);
  expect(sent).toHaveLength(1);
  // The names are as they were.
  await expect(nameRows(page)).toHaveCount(4);

  // The other tab retries the job it still shows: the service's conflict, in its
  // words; the row stays with them and offers no retry, since the report is no
  // longer failed.
  const otherSent = writesOf(other);
  const stale = failedRows(other).first();
  await button(stale, "Retry").click();
  await expect(stale.getByRole("alert")).toHaveText("The report has a newer job; retry that one.");
  expect(otherSent).toEqual([
    { method: "POST", path: `/jobs/${jobs.failed_retryable}/retry`, query: {}, body: null, type: null },
  ]);
  await expect(stale.locator("button")).toHaveCount(0);
  await expect(stale.getByRole("status")).toHaveCount(0);
  // Nothing more was queued.
  expect((await ask<Report>(page, "operator", `/reports/${id}`)).latest_job).toEqual(now.latest_job);
});
