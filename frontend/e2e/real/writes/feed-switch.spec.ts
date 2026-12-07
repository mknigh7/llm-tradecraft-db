// An operator disables a feed, enables it again and changes its interval,
// against the service itself: each is one `PATCH /feeds/{id}` with the one
// field, and the read planned stays.
import { expect, test } from "../../fixtures";
import {
  autoSwitch,
  button,
  changeEvery,
  enabledSwitch,
  everyField,
  facts,
  notices,
  row,
  settings,
  title,
  toggle,
} from "../../support/feedsPage";
import { feedOf, openFeeds, seeded, writesOf } from "../feeds";

test("an operator switches a feed off on Feeds and on again on its page, changes its interval and switches automatic confirmation off: the service has each, and the read planned stays", async ({
  page,
}) => {
  const { feeds } = seeded();
  const id = feeds.vendor.id;
  const before = await feedOf(page, id);
  expect(before.enabled).toBe(true);
  const sent = writesOf(page);

  await openFeeds(page, "operator");
  const line = row(page, feeds.vendor.name);
  await toggle(line).click();
  await expect(toggle(line)).toHaveAttribute("aria-checked", "false");
  await expect(notices(page).last()).toHaveText(
    `${feeds.vendor.name} is disabled. It is not read until it is enabled again; its articles and reports stay.`,
  );
  expect((await feedOf(page, id)).enabled).toBe(false);
  expect(sent).toEqual([{ method: "PATCH", path: `/feeds/${id}`, body: { enabled: false } }]);

  // On its own page: enabled again.
  await line.getByRole("link").click();
  await expect(title(page)).toHaveText(feeds.vendor.name);
  await expect(enabledSwitch(page)).toHaveAttribute("aria-checked", "false");
  await enabledSwitch(page).click();
  await expect(enabledSwitch(page)).toHaveAttribute("aria-checked", "true");
  const enabled = await feedOf(page, id);
  expect(enabled.enabled).toBe(true);
  expect(enabled.next_poll_at).toBe(before.next_poll_at);

  // The interval, in its row. What is out of range is the service's to refuse too.
  await changeEvery(page).click();
  await everyField(page).fill("45");
  await button(settings(page), "Save").click();
  await expect(facts(settings(page)).first()).toContainText("45 minutes");
  await expect(settings(page).locator("[role=status]")).toContainText("Saved.");
  const changed = await feedOf(page, id);
  expect(changed.poll_minutes).toBe(45);
  // A change of interval leaves the read already planned where it is.
  expect(changed.next_poll_at).toBe(before.next_poll_at);
  expect(sent.slice(1)).toEqual([
    { method: "PATCH", path: `/feeds/${id}`, body: { enabled: true } },
    { method: "PATCH", path: `/feeds/${id}`, body: { poll_minutes: 45 } },
  ]);

  // Automatic confirmation, switched off: the service has it, and nothing else changed.
  expect(changed.auto_confirm).toBe(true);
  await autoSwitch(page).click();
  await expect(autoSwitch(page)).toHaveAttribute("aria-checked", "false");
  const manual = await feedOf(page, id);
  expect([manual.auto_confirm, manual.enabled, manual.poll_minutes]).toEqual([false, true, 45]);
  expect(sent.at(-1)).toEqual({
    method: "PATCH",
    path: `/feeds/${id}`,
    body: { auto_confirm: false },
  });
});
