// A feed's page, what it changes (the canvas's Feed artboard): the two
// switches, the interval, and the delete with "Disable instead". Every
// change is `PATCH /feeds/{id}` with one field.
import { answerStats, conflict, down, ID, invalid, Service, VENDOR_ONE } from "./data/feeds";
import { empty, expect, held, keyDialog, refuse, test } from "./fixtures";
import {
  address,
  autoSwitch,
  button,
  changeEvery,
  deleteDialog,
  deletes,
  enabledSwitch,
  everyField,
  expectBusy,
  facts,
  feedReads,
  head,
  LIST,
  main,
  names,
  notices,
  open,
  patches,
  reading,
  settings,
  title,
  writes,
} from "./support/feedsPage";

const every = (page: Parameters<typeof settings>[0]) => facts(settings(page)).first();

test("the two switches each send the one field they change", async ({ page, api }) => {
  const service = await open(page, api);
  await enabledSwitch(page).click();
  await expect(enabledSwitch(page)).toHaveAttribute("aria-checked", "false");
  await expect(enabledSwitch(page)).toHaveText("Disabled");
  await expect(head(page).locator("h1 ~ span").nth(1)).toHaveText("disabled");
  await expect(notices(page)).toHaveText([
    "This feed is disabled. It is not read until it is enabled again; its articles and reports stay.",
  ]);
  await expect(reading(page).locator("h2 + span")).toHaveText("not read");
  await expect(facts(reading(page)).last()).toHaveText("Next readnone the feed is disabled");
  expect(patches(api).map((call) => [call.params, call.body])).toEqual([
    [{ feed_id: "1" }, { enabled: false }],
  ]);
  // The feed is read again after the page's own write.
  await expect.poll(() => feedReads(api).length).toBe(2);
  expect(service.feed(ID)!.enabled).toBe(false);

  // Automatic confirmation, by keyboard.
  await autoSwitch(page).focus();
  await page.keyboard.press("Space");
  await expect(autoSwitch(page)).toHaveAttribute("aria-checked", "false");
  await expect(autoSwitch(page)).toHaveText("Off");
  await expect(settings(page).locator("#feed-auto + div")).toHaveText(
    "Every report this feed creates waits in the review queue.",
  );
  expect(patches(api).at(-1)!.body).toEqual({ auto_confirm: false });
  await enabledSwitch(page).press("Enter");
  await expect(enabledSwitch(page)).toHaveAttribute("aria-checked", "true");
  await expect(notices(page)).toHaveCount(0);
  expect(writes(api)).toHaveLength(3);
});

test("a change under way holds the other back, and only what was changed is taken from its answer", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const gate = held<void>();
  const read = held<void>();
  // The answer is the whole feed as the service has it by then: another
  // client has changed the interval and automatic confirmation meanwhile.
  api.answer("patch", "/feeds/{feed_id}", async (call) => {
    await gate.promise;
    const answer = service.patch(ID, call.body as { enabled: boolean });
    return { ...answer, auto_confirm: false, poll_minutes: 5, name: "Renamed" };
  });
  await enabledSwitch(page).click();
  await expectBusy(enabledSwitch(page));
  await expectBusy(autoSwitch(page));
  // Neither switch sends anything while the first change is under way.
  await autoSwitch(page).click({ force: true });
  await enabledSwitch(page).click({ force: true });
  expect(patches(api)).toHaveLength(1);
  // The read that follows the write is held, so that the answer alone is on the page.
  api.answer("get", "/feeds/{feed_id}", async () => {
    await read.promise;
    return service.feed(ID)!;
  });
  answerStats(api, service);
  gate.release();
  await expect(enabledSwitch(page)).toHaveAttribute("aria-checked", "false");
  await expect(autoSwitch(page)).toHaveAttribute("aria-checked", "true");
  await expect(every(page)).toContainText("60 minutes");
  await expect(title(page)).toHaveText(VENDOR_ONE);
  read.release();
  await expect(autoSwitch(page)).not.toHaveAttribute("aria-disabled", "true");
  expect(patches(api)).toHaveLength(1);
});

test("a switch the service refuses says so beside it; a service that is down, at the top", async ({
  page,
  api,
}) => {
  await open(page, api);
  api.answer("patch", "/feeds/{feed_id}", () =>
    invalid("An aggregator cannot confirm automatically."),
  );
  await autoSwitch(page).click();
  await expect(settings(page).locator("[role=alert]")).toHaveText(
    "An aggregator cannot confirm automatically.",
  );
  await expect(autoSwitch(page)).toHaveAttribute("aria-checked", "true");
  await expect(head(page).locator("[role=alert]")).toHaveCount(0);

  api.answer("patch", "/feeds/{feed_id}", () => conflict("The feed is being read."));
  await enabledSwitch(page).click();
  await expect(head(page).locator("[role=alert]")).toHaveText("The feed is being read.");
  // The refusal of the other switch is gone with the next change.
  await expect(settings(page).locator("[role=alert]")).toHaveCount(0);
  await expect(enabledSwitch(page)).toHaveAttribute("aria-checked", "true");

  api.answer("patch", "/feeds/{feed_id}", down);
  await enabledSwitch(page).click();
  await expect(notices(page)).toHaveText([
    "The service is not available. Nothing was changed. Try again in a while.",
  ]);
  await expect(main(page).locator("[role=alert]")).toHaveCount(0);

  // A key the service no longer takes: the dialog, and the page as it was.
  api.answer("patch", "/feeds/{feed_id}", () =>
    refuse(401, "unauthenticated", "A valid API key is required."),
  );
  await enabledSwitch(page).click();
  await expect(keyDialog(page)).toBeVisible();
  await expect(title(page)).toHaveText(VENDOR_ONE);
  await expect(main(page).getByRole("switch")).toHaveCount(0);
});

test("the interval is changed in its row: Enter saves, Escape cancels, and the page refuses what is no interval", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  await changeEvery(page).click();
  await expect(everyField(page)).toBeFocused();
  await expect(everyField(page)).toHaveValue("60");
  await expect(everyField(page)).toHaveAccessibleName("Read every");
  await expect(everyField(page)).toHaveAccessibleDescription(
    "From 1 minute to 7 days (10,080). Due feeds are picked up every five minutes.",
  );
  await expect(button(settings(page), "Save")).toBeVisible();
  await expect(changeEvery(page)).toHaveCount(0);

  // Escape puts the row back, with the focus on "Change".
  await everyField(page).fill("15");
  await page.keyboard.press("Escape");
  await expect(everyField(page)).toHaveCount(0);
  await expect(changeEvery(page)).toBeFocused();
  await expect(every(page)).toContainText("60 minutes 1 hour");

  // What is no whole number of minutes in range is the page's to refuse.
  await page.keyboard.press("Enter");
  for (const bad of ["0", "10081", "1.5", ""]) {
    await everyField(page).fill(bad);
    await page.keyboard.press("Enter");
    await expect(settings(page).locator("[role=alert]")).toHaveText(
      "Enter a whole number of minutes, from 1 to 10080.",
    );
    await expect(everyField(page)).toHaveAttribute("aria-invalid", "true");
    await expect(everyField(page)).toHaveCSS("border-top-color", "rgb(255, 154, 143)");
  }
  expect(patches(api)).toHaveLength(0);
  await everyField(page).fill("3");
  await expect(settings(page).locator("[role=alert]")).toHaveCount(0);

  // The same interval is nothing to save.
  await everyField(page).fill("60");
  await button(settings(page), "Save").click();
  await expect(everyField(page)).toHaveCount(0);
  await expect(settings(page).locator("[role=status]")).toHaveCount(0);
  expect(patches(api)).toHaveLength(0);

  await changeEvery(page).click();
  await everyField(page).fill("30");
  await page.keyboard.press("Enter");
  await expect(everyField(page)).toHaveCount(0);
  await expect(every(page)).toContainText("30 minutes");
  await expect(settings(page).locator("[role=status]")).toHaveText(
    "Saved. The read planned for 2026-11-19 15:05 stays; after it the feed is read every 30 minutes.",
  );
  await expect(settings(page).locator("[role=status]")).toHaveCSS("color", "rgb(127, 214, 168)");
  await expect(changeEvery(page)).toBeFocused();
  expect(patches(api).map((call) => call.body)).toEqual([{ poll_minutes: 30 }]);
  expect(service.feed(ID)!.poll_minutes).toBe(30);
  // Opening the form again takes the note away.
  await changeEvery(page).click();
  await expect(settings(page).locator("[role=status]")).toHaveCount(0);
  await button(settings(page), "Cancel").click();
  await expect(changeEvery(page)).toBeFocused();
});

test("an interval the service refuses is said under the field, and the form stays", async ({
  page,
  api,
}) => {
  await open(page, api);
  await changeEvery(page).click();
  api.answer("patch", "/feeds/{feed_id}", () =>
    invalid("The request is not valid.", [
      { field: "body.poll_minutes", message: "Input should be less than or equal to 10080" },
    ]),
  );
  await everyField(page).fill("45");
  await button(settings(page), "Save").click();
  await expect(settings(page).locator("[role=alert]")).toHaveText(
    "Input should be less than or equal to 10080",
  );
  await expect(everyField(page)).toHaveValue("45");

  // While the service is down the form stays, with the notice in its row.
  const gate = held<void>();
  api.answer("patch", "/feeds/{feed_id}", async () => {
    await gate.promise;
    return down();
  });
  await button(settings(page), "Save").click();
  await expectBusy(button(settings(page), "Save"));
  await button(settings(page), "Save").click({ force: true });
  gate.release();
  await expect(settings(page).locator("[role=status]")).toContainText(
    "The service is not available. Nothing was changed.",
  );
  await expect(everyField(page)).toHaveValue("45");
  expect(patches(api)).toHaveLength(2);
});

test("a saved interval of a disabled feed counts from when it is enabled", async ({ page, api }) => {
  await open(page, api, { address: address(7) });
  await changeEvery(page).click();
  await everyField(page).fill("240");
  await button(settings(page), "Save").click();
  await expect(settings(page).locator("[role=status]")).toHaveText(
    "Saved. It counts from the first read after the feed is enabled.",
  );
  await expect(every(page)).toContainText("240 minutes 4 hours");
});

test("the delete says what goes with the feed; 'Disable instead' keeps it", async ({ page, api }) => {
  await open(page, api);
  await button(settings(page), "Delete feed").click();
  const box = deleteDialog(page);
  await expect(box).toBeVisible();
  await expect(box.locator("p").first()).toHaveText(
    `"${VENDOR_ONE}" is removed for good. This cannot be undone.`,
  );
  await expect(box.locator("li")).toHaveText([
    "The feed is no longer read.",
    "Its 61 articles are deleted with the model's verdict on each, the ones judged out of scope included.",
    "The reports made from them stay. They no longer say which feed and which verdict they came from.",
    "An article of this feed that another feed shows later is treated as new and judged again.",
  ]);
  await expect(box.locator("p").nth(1)).toHaveText(
    "To stop reading it and keep all of this, disable the feed instead.",
  );
  await expect(box.locator("button")).toHaveText(["Keep the feed", "Disable instead", "Delete feed"]);

  // Escape closes it, and the focus is back on the button that opened it.
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(button(settings(page), "Delete feed")).toBeFocused();
  await page.keyboard.press("Enter");
  await button(box, "Keep the feed").click();
  await expect(box).toHaveCount(0);
  expect(writes(api)).toEqual([]);

  await button(settings(page), "Delete feed").click();
  await button(box, "Disable instead").click();
  await expect(box).toHaveCount(0);
  await expect(enabledSwitch(page)).toHaveAttribute("aria-checked", "false");
  expect(patches(api).map((call) => call.body)).toEqual([{ enabled: false }]);
  expect(deletes(api)).toHaveLength(0);

  // A disabled feed is not offered what it has already.
  await button(settings(page), "Delete feed").click();
  await expect(box.locator("button")).toHaveText(["Keep the feed", "Delete feed"]);
  await expect(box.locator("p").nth(1)).toHaveText(
    "The feed is disabled, so it is not read now. All of this is kept for as long as the feed is.",
  );
});

test("a deleted feed leaves for Feeds, which says so; a refusal stays in the dialog", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  await button(settings(page), "Delete feed").click();
  const box = deleteDialog(page);
  api.answer("delete", "/feeds/{feed_id}", down);
  await button(box, "Delete feed").click();
  await expect(box.locator("[role=status]")).toContainText(
    "The service is not available. Nothing was changed.",
  );
  await expect(box).toBeVisible();
  await expect(page).toHaveURL(/\/app\/feeds\/1$/);

  const gate = held<void>();
  api.answer("delete", "/feeds/{feed_id}", async () => {
    await gate.promise;
    service.remove(ID);
    return empty();
  });
  await button(box, "Delete feed").click();
  await expectBusy(button(box, "Delete feed"));
  await button(box, "Delete feed").click({ force: true });
  gate.release();
  await expect(page).toHaveURL(/\/app\/feeds$/);
  await expect(title(page)).toHaveText("Feeds");
  await expect(notices(page)).toHaveText([
    `Feed deleted. "${VENDOR_ONE}" is no longer read. Its articles and the verdicts on them were deleted. The reports made from them stay.`,
  ]);
  await expect(names(page)).toHaveCount(7);
  expect(deletes(api).map((call) => call.params)).toEqual([
    { feed_id: "1" },
    { feed_id: "1" },
  ]);
  // Its own address is not found now.
  await page.goto(address());
  await expect(page.locator("main h1")).toHaveText("Feed 1 was not found");
});

test("a delete that answers after another feed was opened does not leave that feed's page", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { address: LIST });
  await page.getByRole("link", { name: VENDOR_ONE }).click();
  await expect(title(page)).toHaveText(VENDOR_ONE);
  const gate = held<void>();
  api.answer("delete", "/feeds/{feed_id}", async () => {
    await gate.promise;
    service.remove(ID);
    return empty();
  });
  await button(settings(page), "Delete feed").click();
  await button(deleteDialog(page), "Delete feed").click();
  await expectBusy(button(deleteDialog(page), "Delete feed"));
  // The operator does not wait. The dialog stays while the delete is
  // under way, so it is the browser's Back that leaves: to the list, and
  // on to another feed.
  await page.goBack();
  await expect(title(page)).toHaveText("Feeds");
  await page.getByRole("link", { name: "Sample Vendor Two labs" }).click();
  await expect(title(page)).toHaveText("Sample Vendor Two labs");
  gate.release();
  await expect.poll(() => service.feed(ID)).toBeUndefined();
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/\/app\/feeds\/2$/);
  await expect(title(page)).toHaveText("Sample Vendor Two labs");
});

test("a feed that another client deleted: the page's next change says it is gone", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  service.remove(ID);
  await enabledSwitch(page).click();
  await expect(page.locator("main h1")).toHaveText("Feed 1 was not found");
  expect(new Service().feed(ID)).toBeDefined();
});
