// An operator retries a failed drafting job from the campaign's page,
// against the service itself. The test stack has no worker: the new job is
// queued and stays queued. No model is called.
import { expect, test } from "../../fixtures";
import { briefsSection, button, stats, versions } from "../../support/campaignPage";
import { campaignOf, openCampaign, seeded, writesOf, type Job } from "../campaigns";
import { ask } from "../stack";

test("an operator retries the draft the model declined: the service queues a new job, and the row becomes that job's", async ({
  page,
}) => {
  const { campaigns } = seeded();
  const tabletop = campaigns.tabletop;
  const sent = writesOf(page);
  const before = await openCampaign(page, "operator", tabletop.id);
  const failed = before.latest_draft_job!;
  expect(failed).toMatchObject({ id: tabletop.latest_draft_job!.id, state: "failed" });
  await expect(versions(page).nth(0)).toContainText("draft failed");
  await expect(versions(page).nth(0).locator("a")).toHaveAttribute("href", `/app/jobs?job=${failed.id}`);

  await button(briefsSection(page), "Retry the job").click();
  // The row's chip, once the service has answered: the failed row's own
  // advice has the word "drafting" in it, and would be found at once.
  await expect(versions(page).nth(0).locator("> div").first()).toHaveText("Version 1drafting");
  expect(sent).toEqual([{ method: "POST", path: `/jobs/${failed.id}/retry`, body: null }]);
  const after = await campaignOf(page, tabletop.id);
  const job = after.latest_draft_job!;
  expect(job).toMatchObject({ kind: "brief_draft", state: "queued", error: null });
  expect(job.id).not.toBe(failed.id);
  expect(await ask<Job>(page, "operator", `/jobs/${job.id}`)).toMatchObject({
    state: "queued",
    campaign_id: tabletop.id,
    started_at: null,
  });
  // The old job stays as a record of the failure.
  expect(await ask<Job>(page, "operator", `/jobs/${failed.id}`)).toMatchObject({ state: "failed" });
  await expect(versions(page).nth(0).locator("> div")).toHaveText([
    "Version 1drafting",
    "Queued",
    `job #${job.id} queued again`,
  ]);
  await expect(stats(page).nth(3)).toHaveText("Brief versions0 + 1 drafting");
  await expect(button(briefsSection(page), "Retry the job")).toHaveCount(0);
  await expect(button(briefsSection(page), "Draft a brief")).toHaveAttribute("aria-disabled", "true");
  await expect(button(briefsSection(page), "Draft a brief")).toBeFocused();
  expect(sent).toHaveLength(1);
});
