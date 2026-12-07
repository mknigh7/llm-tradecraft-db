// An operator cancels a queued job through the dialog on Jobs, against
// the service itself. The seed has no job that the page would offer to
// cancel and the service would refuse (that needs a job that ended behind
// the page, and no worker runs here): a tab that cancels a job another tab
// has already cancelled is answered the job unchanged, as the service
// documents. The refusal itself is tested with answered requests
// (e2e/jobs.writes.spec.ts).
import { KIND } from "../../../src/jobs/words";
import { expect, test } from "../../fixtures";
import {
  actions,
  button,
  cancelButton,
  dialog,
  factsOf,
  filter,
  head,
  jobName,
  part,
  retryButton,
  row,
} from "../../support/jobsPage";
import { jobOf, openJobs, reportOf, seeded, writesOf } from "../admin";

test("an operator cancels a queued job through the dialog: the service has it cancelled and its report failed, and the page shows both; cancelling it again from another tab changes nothing", async ({
  page,
  context,
}) => {
  const { jobs } = seeded();
  const id = jobs.queued_cancellable;
  const before = await jobOf(page, id);
  expect(before.state).toBe("queued");
  const report = await reportOf(page, before.report_id!);
  expect(report.state).not.toBe("ready");

  // A second tab with the dialog of the same job open.
  const other = await context.newPage();
  await openJobs(other, "operator", `/app/jobs?job=${id}`);
  await cancelButton(other).click();
  await expect(dialog(other)).toBeVisible();
  // That tab reads the job again every 5 seconds while it is queued, and a
  // read that arrived after the first tab's cancel would rightly take
  // "Cancel job" out of its dialog. So that it "still offers the cancel"
  // whatever the time the first tab takes, its reads of the jobs are held
  // from here (held, not answered: the service answers each one) and let
  // through once its own cancel has been sent.
  let release = (): void => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await other.route(
    (url) => url.pathname === "/jobs" || url.pathname.startsWith("/jobs/"),
    async (route) => {
      if (route.request().method() === "GET") await held;
      await route.continue();
    },
  );

  const sent = writesOf(page);
  await openJobs(page, "operator", `/app/jobs?state=queued&job=${id}`);
  await expect(jobName(page)).toHaveText(`Job #${id} · ${KIND[before.kind][0]}`);
  await cancelButton(page).click();
  await expect(dialog(page).getByRole("heading", { level: 2 })).toHaveText(`Cancel job #${id}?`);
  await expect(dialog(page).locator("p").first()).toHaveText(
    `The report "${report.title}" becomes failed and waits for a retry.`,
  );
  // "Keep the job" sends nothing.
  await button(dialog(page), "Keep the job").click();
  await expect(dialog(page)).toBeHidden();
  expect(sent).toEqual([]);
  await cancelButton(page).click();
  await button(dialog(page), "Cancel job").click();
  await expect(dialog(page)).toBeHidden();
  expect(sent).toEqual([{ method: "POST", path: `/jobs/${id}/cancel`, body: null }]);

  // The service: the job is cancelled, and its report has failed.
  const after = await jobOf(page, id);
  expect(after.state).toBe("cancelled");
  expect(after.finished_at).not.toBeNull();
  expect((await reportOf(page, before.report_id!)).state).toBe("failed");
  // The page: the same, in the whole list, with the retry offered.
  await expect(head(page).locator("h2 + span")).toHaveText("cancelled");
  await expect(page).toHaveURL(new RegExp(`/app/jobs\\?job=${id}$`));
  await expect(filter(page, "All")).toHaveAttribute("aria-pressed", "true");
  await expect(row(page, id).locator("span > span").nth(3)).toHaveText("cancelled");
  await expect(part(page, "jb-rep").locator("a + div")).toHaveText(
    "Report state: failed. It stays failed until this job is retried.",
  );
  expect((await factsOf(page, "jb-time")).some((line) => line.startsWith("Cancelled|"))).toBe(true);
  await expect(actions(page).locator("button")).toHaveText(["Retry as a new job"]);
  await expect(retryButton(page)).toBeFocused();

  // The other tab, which still offers the cancel: the service answers the
  // job unchanged, and that tab shows it cancelled, with no refusal.
  const otherSent = writesOf(other);
  const posted = other.waitForRequest((request) => request.method() === "POST");
  await button(dialog(other), "Cancel job").click();
  await posted;
  release();
  await expect(dialog(other)).toBeHidden();
  expect(otherSent).toEqual([{ method: "POST", path: `/jobs/${id}/cancel`, body: null }]);
  await expect(head(other).locator("h2 + span")).toHaveText("cancelled");
  await expect(other.locator("[role=alert]")).toHaveCount(0);
  expect((await jobOf(page, id)).finished_at).toBe(after.finished_at);
});
