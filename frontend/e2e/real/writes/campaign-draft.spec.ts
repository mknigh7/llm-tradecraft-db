// An operator drafts a brief, against the service itself. The test stack
// has no worker: the job is queued and stays queued, and the test goes no
// further. No model is called.
import { reportTitle, scopeWords, currentOf } from "../../../src/campaigns/words";
import { expect, test } from "../../fixtures";
import {
  briefsSection,
  button,
  dialog,
  picks,
  stats,
  title,
  versions,
} from "../../support/campaignPage";
import {
  briefsOf,
  campaignOf,
  messageOf,
  openCampaign,
  seeded,
  tell,
  writesOf,
  type Job,
} from "../campaigns";
import { ask, withKey } from "../stack";

test("an operator drafts a brief from one of two reports: the service queues the job, the page shows it and follows it; a second draft is the service's conflict", async ({
  page,
}) => {
  const { campaigns, reports } = seeded();
  const spring = campaigns.spring;
  // A second tab, opened before the draft, with its own dialog open.
  const other = await page.context().newPage();
  await withKey(other, "operator");
  await other.goto(`/app/campaigns/${spring.id}`);
  await expect(title(other)).toHaveText(spring.name);
  const otherSent = writesOf(other);
  const briefs = await briefsOf(page, spring.id);
  const next = Math.max(...briefs.map((one) => one.version)) + 1;
  await button(briefsSection(other), "Draft a brief").click();
  await expect(dialog(other, `Draft brief version ${next}`)).toBeVisible();

  const sent = writesOf(page);
  const before = await openCampaign(page, "operator", spring.id);
  expect(before.latest_draft_job).toMatchObject({ state: "failed" });
  const reads: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === "GET" && path === `/campaigns/${spring.id}`) reads.push(path);
  });

  await button(briefsSection(page), "Draft a brief").click();
  const box = dialog(page, `Draft brief version ${next}`);
  const rich = before.linked.find((entry) => entry.report.id === reports["rich"]!.id)!;
  const left = before.linked.find((entry) => entry.report.id === reports["ransomware"]!.id)!;
  await picks(box).filter({ hasText: reportTitle(left.report) }).click();
  await button(box, "Draft from 1 report").click();
  await expect(box).toBeHidden();
  expect(sent).toEqual([
    { method: "POST", path: `/campaigns/${spring.id}/briefs`, body: { report_ids: [rich.report.id] } },
  ]);

  // The service has a queued drafting job for the campaign, and no new version.
  const after = await campaignOf(page, spring.id);
  const job = after.latest_draft_job!;
  expect(job).toMatchObject({ kind: "brief_draft", state: "queued", error: null });
  expect(job.id).not.toBe(before.latest_draft_job!.id);
  const queued = await ask<Job>(page, "operator", `/jobs/${job.id}`);
  expect(queued).toMatchObject({
    kind: "brief_draft",
    state: "queued",
    campaign_id: spring.id,
    report_id: null,
    attempts: 0,
    started_at: null,
  });
  expect(await briefsOf(page, spring.id)).toEqual(briefs);

  // The page: the drafting row with what it drafts from, the number, the greyed button and its line.
  await expect(versions(page).nth(0).locator("> div")).toHaveText([
    `Version ${next}drafting`,
    `Queued · ${scopeWords(1, currentOf(rich).length)}`,
    `job #${job.id} queued`,
  ]);
  await expect(versions(page)).toHaveCount(briefs.length + 1);
  await expect(stats(page).nth(3)).toHaveText(`Brief versions${briefs.length} + 1 drafting`);
  await expect(button(briefsSection(page), "Draft a brief")).toHaveAttribute("aria-disabled", "true");
  await expect(briefsSection(page).locator("> p[role=status]")).toHaveText(
    "A draft is queued or running for this campaign. Another can be started when it has ended.",
  );
  // It follows the job: the campaign is asked for again, and the job is still queued (nothing runs it).
  const asked = reads.length;
  await expect.poll(() => reads.length, { timeout: 15_000 }).toBeGreaterThan(asked);
  await expect(versions(page).nth(0)).toContainText(`job #${job.id} queued`);
  expect((await campaignOf(page, spring.id)).latest_draft_job).toMatchObject({
    id: job.id,
    state: "queued",
  });

  // A second draft while one is queued: the service refuses it, in the other tab's dialog.
  const refused = await tell(page, "operator", "POST", `/campaigns/${spring.id}/briefs`);
  expect(refused.status).toBe(409);
  const pending = dialog(other, `Draft brief version ${next}`);
  await button(pending, `Draft from ${before.linked.length} reports`).click();
  await expect(pending.locator("[role=alert]")).toHaveText(messageOf(refused.json));
  expect(otherSent).toEqual([
    {
      method: "POST",
      path: `/campaigns/${spring.id}/briefs`,
      body: { report_ids: before.linked.map((entry) => entry.report.id).sort((a, b) => a - b) },
    },
  ]);
  // The tab read the campaign again: its dialog says a draft is under way, and offers nothing to send.
  await expect(pending.locator("> p[role=status]")).toHaveText(
    "A draft is queued or running for this campaign. Another can be started when it has ended.",
  );
  await expect(pending.locator("> div:last-child button")).toHaveText(["Cancel"]);
  await button(pending, "Cancel").click();
  await expect(versions(other).nth(0)).toContainText(`job #${job.id} queued`);
  // One job was queued, and it is still the campaign's newest.
  expect((await campaignOf(page, spring.id)).latest_draft_job!.id).toBe(job.id);
  expect(otherSent).toHaveLength(1);
  expect(sent).toHaveLength(1);
});
