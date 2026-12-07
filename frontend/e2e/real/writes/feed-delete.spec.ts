// An operator deletes a feed, against the service itself: its articles go
// with it, the reports made from them stay, and such a report no longer
// says which article made it.
import { expect, test } from "../../fixtures";
import { button, deleteDialog, names, notices, settings, title } from "../../support/feedsPage";
import { feedOf, feedsOf, openFeed, reportOf, seeded, writesOf } from "../feeds";
import { send, tabKey } from "../stack";

test("an operator deletes a feed through the dialog: the feed and its articles are gone, its reports stay, and Feeds says so", async ({
  page,
}) => {
  const { feeds, feed_items: items, reports } = seeded();
  const id = feeds.vendor.id;
  const made = reports["advisory"]!.id;
  expect((await reportOf(page, made)).intake?.feed_item_id).toBe(items["automatic"]!.id);
  const sent = writesOf(page);

  await openFeed(page, "operator", id);
  const feed = await feedOf(page, id);
  await button(settings(page), "Delete feed").click();
  const box = deleteDialog(page);
  await expect(box.locator("li").nth(1)).toContainText(`Its ${feed.items} articles are deleted`);
  // "Keep the feed" sends nothing.
  await button(box, "Keep the feed").click();
  await expect(box).toBeHidden();
  expect(sent).toEqual([]);

  await button(settings(page), "Delete feed").click();
  await button(box, "Delete feed").click();
  await expect(title(page)).toHaveText("Feeds");
  await expect(notices(page).last()).toHaveText(
    `Feed deleted. "${feed.name}" is no longer read. Its articles and the verdicts on them were deleted. The reports made from them stay.`,
  );
  await expect(names(page).filter({ hasText: feed.name })).toHaveCount(0);
  expect(sent).toEqual([{ method: "DELETE", path: `/feeds/${id}`, body: null }]);

  const left = await feedsOf(page);
  expect(left.feeds.map((one) => one.id)).not.toContain(id);
  const gone = await send(page, { key: await tabKey(page) }, "GET", `/feed-items?feed_id=${id}`);
  expect(((await gone.json()) as { total: number }).total).toBe(0);
  // The report stays, and keeps how it was confirmed; what made it is gone.
  const report = await reportOf(page, made);
  expect([report.id, report.review_mode, report.intake]).toEqual([made, "automatic", null]);
  // The feed's own address is not found.
  await page.goto(`/app/feeds/${id}`);
  await expect(page.locator("main h1")).toHaveText(`Feed ${id} was not found`);
});
