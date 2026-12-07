// An operator makes a report of an article that failed, against the
// service itself. No worker runs on the test stack: the report's ingest job
// stays queued, and nothing is fetched.
import { expect, test } from "../../fixtures";
import { article, articleRow, button } from "../../support/feedsPage";
import { itemOf, jobOf, openFeed, reportOf, seeded, writesOf } from "../feeds";

test("'Make a report' of a failed article: the service has a report of it and a queued ingest job, and the page shows the article as an operator's report", async ({
  page,
}) => {
  const { feeds, feed_items: items } = seeded();
  const id = items["failed"]!.id;
  const sent = writesOf(page);
  await openFeed(page, "operator", feeds.vendor.id, `?item=${id}`);
  await expect(article(page).locator("h3 + span")).toHaveText("failed");
  await button(article(page), "Make a report").click();
  await expect(article(page).locator("h3 + span")).toHaveText("report · by operator");
  await expect(article(page).locator("button")).toHaveCount(0);
  expect(sent).toEqual([{ method: "POST", path: `/feed-items/${id}/submit`, body: null }]);

  const item = await itemOf(page, feeds.vendor.id, id);
  expect([item.state, item.decision, item.error]).toEqual(["ingested", "operator", null]);
  const report = await reportOf(page, item.report!.id);
  expect([report.state, report.review_mode]).toEqual(["ingesting", "operator"]);
  expect(report.intake?.feed_item_id).toBe(id);
  const job = await jobOf(page, report.latest_job!.id);
  expect([job.kind, job.state, job.report_id]).toEqual(["ingest", "queued", report.id]);

  const section = article(page).locator('section[aria-labelledby="feed-item-report"]');
  await expect(section.getByRole("link").first()).toHaveAttribute("href", `/app/reports/${report.id}`);
  await expect(section.locator("a + span")).toHaveText("ingesting");
  await expect(section.locator("> div").nth(1)).toHaveText(
    "Being fetched. It appears in the review queue when the ingest job finishes.",
  );
  // The list has it under its new chip, and the address still names it.
  await expect(articleRow(page, items["failed"]!.title)).toContainText("report · by operator");
  await expect(page).toHaveURL(new RegExp(`item=${id}$`));
});
