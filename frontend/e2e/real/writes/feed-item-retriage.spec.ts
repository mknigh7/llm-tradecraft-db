// An operator has an article judged again, against the service itself. No
// worker runs on the test stack: the triage job stays queued, so the
// article stays "being judged".
import { expect, test } from "../../fixtures";
import { article, articleRow, button } from "../../support/feedsPage";
import { itemOf, jobOf, openFeed, seeded, tell, writesOf } from "../feeds";

test("'Judge again' of an article left out: the service has it triaging with a queued triage job that names it; judging it again meanwhile is a conflict", async ({
  page,
}) => {
  const { feeds, feed_items: items } = seeded();
  const id = items["rejected"]!.id;
  const sent = writesOf(page);
  await openFeed(page, "operator", feeds.vendor.id, `?item=${id}&show=out_of_scope`);
  await expect(article(page).locator("h3 + span")).toHaveText("out of scope");
  await button(article(page), "Judge again").click();
  await expect(article(page).locator("h3 + span")).toHaveText("being judged");
  await expect(article(page).locator("button")).toHaveCount(0);
  expect(sent).toEqual([{ method: "POST", path: `/feed-items/${id}/retriage`, body: null }]);
  // The filter went to "All", and the article stays shown.
  await expect(page).toHaveURL(new RegExp(`\\?item=${id}$`));
  await expect(articleRow(page, items["rejected"]!.title)).toContainText("A triage job has it");

  const item = await itemOf(page, feeds.vendor.id, id);
  expect([item.state, item.decision]).toEqual(["triaging", null]);
  const job = await jobOf(page, item.triage_job_id!);
  expect([job.kind, job.state, job.feed_item_id]).toEqual(["feed_triage", "queued", id]);

  // Another client asks the same while the job is queued: a conflict.
  const again = await tell(page, "operator", "POST", `/feed-items/${id}/retriage`);
  expect(again.status).toBe(409);
  const refusal = (again.json as { error: { code: string; message: string } }).error;
  expect(refusal.code).toBe("conflict");
  expect(refusal.message).not.toBe("");
});
