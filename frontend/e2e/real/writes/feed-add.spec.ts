// An operator adds a feed, against the service itself. The build fetches no
// address, so the check of the address is answered by the test; the feed is
// added by the service, which refuses a name it has and then stores the
// feed.
import { check, CHECKED } from "../../data/feeds";
import { expect, test } from "../../fixtures";
import { button, field, names, title } from "../../support/feedsPage";
import { feedsOf, openAdd, seeded, writesOf } from "../feeds";

test("an operator adds a feed after a check: a name the service has is refused under the field, another is stored, and Feeds lists the feed", async ({
  page,
}) => {
  const { feeds } = seeded();
  const sent = writesOf(page);
  // The check alone is answered here: it would fetch the address.
  await page.route(
    (url) => url.pathname === "/feeds/check",
    (route) => route.fulfill({ status: 200, json: check() }),
  );
  await openAdd(page);
  await field(page, "Feed address").fill(CHECKED);
  await button(page, "Check feed").click();
  const form = page.locator("main section").nth(1);
  await field(form, "Name").fill(feeds.vendor.name);
  await field(form, "Read every").fill("90");
  await form.getByRole("checkbox", { name: /^Confirm articles/ }).check();
  await button(form, "Add feed").click();
  // The service's own refusal, under the name.
  await expect(form.locator("[role=alert]")).toHaveCount(1);
  await expect(field(form, "Name")).toHaveAttribute("aria-invalid", "true");
  expect((await feedsOf(page)).feeds.map((one) => one.name)).not.toContain("A feed of the test");

  await field(form, "Name").fill("A feed of the test");
  await button(form, "Add feed").click();
  const done = page.locator('main section[aria-label="Feed added"]');
  await expect(done.locator("h2")).toHaveText("Feed added");
  await expect(done.locator("h2 + span")).toHaveText("never read");
  const added = (await feedsOf(page)).feeds.find((one) => one.name === "A feed of the test")!;
  expect(added).toMatchObject({
    url: CHECKED,
    kind: "primary",
    auto_confirm: true,
    poll_minutes: 90,
    backfill_limit: 5,
    enabled: true,
    last_polled_at: null,
    items: 0,
  });
  expect(sent.filter((one) => one.path === "/feeds").map((one) => one.body)).toEqual([
    expect.objectContaining({ name: feeds.vendor.name, url: CHECKED }),
    expect.objectContaining({ name: "A feed of the test", url: CHECKED, poll_minutes: 90 }),
  ]);

  await done.getByRole("link", { name: "Go to feeds" }).click();
  await expect(title(page)).toHaveText("Feeds");
  await expect(names(page).filter({ hasText: "A feed of the test" })).toHaveCount(1);
});
