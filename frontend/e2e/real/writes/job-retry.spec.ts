// An operator retries a failed job on Jobs, against the service itself. No
// worker runs on the test stack: the NEW job the service queues stays
// queued, and the page opens it. The old job cannot be retried a second
// time: from the page it is blocked, and in a tab that does not know of the
// retry the service refuses.
import { KIND } from "../../../src/jobs/words";
import { expect, test } from "../../fixtures";
import {
  actionNote,
  actions,
  head,
  jobName,
  part,
  retryButton,
  row,
} from "../../support/jobsPage";
import { jobOf, jobsOf, openJobs, reportOf, seeded, writesOf } from "../admin";

test("an operator retries a failed job: the new job the service queued is opened, and the old one cannot be retried again, here or in another tab", async ({
  page,
  context,
}) => {
  const { jobs, reports } = seeded();
  const old = jobs.failed_retryable;
  const before = await jobOf(page, old);
  expect(before.state).toBe("failed");
  expect(before.report_id).toBe(reports["failed"]!.id);
  const total = (await jobsOf(page)).length;

  // A second tab on the same job, which will not know of the retry.
  const other = await context.newPage();
  await openJobs(other, "operator", `/app/jobs?job=${old}`);
  await expect(retryButton(other)).toBeEnabled();

  const sent = writesOf(page);
  await openJobs(page, "operator", `/app/jobs?state=failed&job=${old}`);
  await expect(jobName(page)).toHaveText(`Job #${old} · ${KIND[before.kind][0]}`);
  await retryButton(page).click();

  // The service: a new job of the same kind and report, queued; the old one is as it was.
  await expect(page).not.toHaveURL(new RegExp(`job=${old}$`));
  expect(sent).toEqual([{ method: "POST", path: `/jobs/${old}/retry`, body: null }]);
  const list = await jobsOf(page);
  expect(list).toHaveLength(total + 1);
  const made = list[0]!;
  expect(made).toMatchObject({
    kind: before.kind,
    report_id: before.report_id,
    state: "queued",
    attempts: 0,
    error: null,
  });
  expect(made.id).toBeGreaterThan(old);
  expect((await jobOf(page, old)).state).toBe("failed");
  const report = await reportOf(page, before.report_id!);
  expect(report.state).not.toBe("failed");
  expect(report.latest_job!.id).toBe(made.id);

  // The page opened the new job, in the whole list.
  await expect(page).toHaveURL(new RegExp(`/app/jobs\\?job=${made.id}$`));
  await expect(jobName(page)).toHaveText(`Job #${made.id} · ${KIND[made.kind][0]}`);
  await expect(head(page).locator("h2 + span")).toHaveText("queued");
  await expect(row(page, made.id)).toHaveAttribute("aria-current", "true");
  await expect(actions(page).locator("button")).toHaveText(["Cancel job"]);
  await expect(part(page, "jb-rep").locator("a")).toHaveText(report.title!);

  // Back, the old job says which job is the newer one, and offers no retry.
  await page.goBack();
  await expect(jobName(page)).toHaveText(`Job #${old} · ${KIND[before.kind][0]}`);
  await expect(retryButton(page)).toBeDisabled();
  await expect(actionNote(page)).toHaveText(
    `Only the newest job of a report can be retried. Open job #${made.id} instead.`,
  );

  // The other tab retries the job it still shows: the service's conflict, in its words.
  const otherSent = writesOf(other);
  await retryButton(other).click();
  await expect(actions(other).locator("[role=alert]")).toHaveText(
    "The report has a newer job; retry that one.",
  );
  expect(otherSent).toEqual([{ method: "POST", path: `/jobs/${old}/retry`, body: null }]);
  // It reads the job and its report again, and then knows.
  await expect(retryButton(other)).toBeDisabled();
  await expect(actionNote(other)).toHaveText(
    `Only the newest job of a report can be retried. Open job #${made.id} instead.`,
  );
  // Nothing more was queued, and the job stays queued: no worker runs here.
  expect(await jobsOf(page)).toHaveLength(total + 1);
  expect((await jobOf(page, made.id)).state).toBe("queued");
  expect(sent).toHaveLength(1);
});
