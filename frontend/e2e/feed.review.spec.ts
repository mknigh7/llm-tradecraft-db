// Faults that reviews of the feed pages found: each test here failed
// before its fix. They are about answers that come late, a second press
// while a request is under way, and what a lesser key is shown of what an
// operator's key read.
import {
  answerStats,
  CHECKED,
  conflict,
  down,
  FAILED,
  feed,
  FEEDS,
  ID,
  invalid,
  item,
  NEW_NAME,
  REJECTED,
  Service,
  VENDOR_ONE,
  type Feed,
} from "./data/feeds";
import { READER } from "./data/keys";
import { empty, expect, held, refuse, reply, setVisible, test } from "./fixtures";
import { enterKey } from "./support/reportPage";
import {
  address,
  article,
  articleRow,
  articleRows,
  autoSwitch,
  back,
  button,
  cells,
  changeEvery,
  deleteDialog,
  deletes,
  enabledSwitch,
  everyField,
  expectBusy,
  field,
  head,
  itemReads,
  listReads,
  main,
  notices,
  open,
  openAdd,
  openList,
  patches,
  retriages,
  row,
  settings,
  submits,
  title,
  toggle,
} from "./support/feedsPage";

const unauthenticated = () => refuse(401, "unauthenticated", "A valid API key is required.");

test("a lesser key that takes an operator's place is not shown the address the operator was given", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true });
  await expect(head(page).locator("div > div").nth(1)).toHaveText(
    "https://research.vendor-one.example/feed/",
  );
  // The operator's key stops working; a reader's is entered, and the
  // feed cannot be read again yet: what the page holds is the operator's answer.
  api.answer("patch", "/feeds/{feed_id}", unauthenticated);
  await enabledSwitch(page).click();
  api.answer("get", "/keys/current", READER);
  api.answer("get", "/feeds/{feed_id}", down);
  answerStats(api, service);
  await enterKey(page, "ltdb_reader", READER);
  await expect(title(page)).toHaveText(VENDOR_ONE);
  await expect(main(page).getByRole("switch")).toHaveCount(0);
  await expect(head(page).locator("div > div").nth(1)).toHaveText("research.vendor-one.example");
  await expect(main(page)).not.toContainText("https://research.vendor-one.example/feed/");
});

test("while a delete is under way nothing else of the dialog can be chosen and no second delete is sent; closed meanwhile, the page says a refusal", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const gate = held<void>();
  let refused = true;
  api.answer("delete", "/feeds/{feed_id}", async () => {
    await gate.promise;
    if (refused) return down();
    service.remove(ID);
    return empty();
  });
  await button(settings(page), "Delete feed").click();
  const box = deleteDialog(page);
  await button(box, "Delete feed").click();
  await expectBusy(button(box, "Delete feed"));
  // "Disable instead" and "Keep the feed" would each be a second choice
  // about a feed whose delete is already sent.
  await expectBusy(button(box, "Disable instead"));
  await expectBusy(button(box, "Keep the feed"));
  await button(box, "Disable instead").click({ force: true });
  await button(box, "Keep the feed").click({ force: true });
  await expect(box).toBeVisible();
  await button(box, "Delete feed").click({ force: true });
  expect(patches(api)).toHaveLength(0);
  expect(deletes(api)).toHaveLength(1);
  // The dialog is no trap while the service does not answer: Escape closes
  // it, and opened again it still shows the delete as under way.
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  await button(settings(page), "Delete feed").click();
  await expectBusy(button(box, "Delete feed"));
  await button(box, "Delete feed").click({ force: true });
  expect(deletes(api)).toHaveLength(1);
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  // The service refuses while the dialog is closed: the page says so.
  gate.release();
  await expect(notices(page)).toHaveText([
    "The service is not available. Nothing was changed. Try again in a while.",
  ]);
  await expect(title(page)).toHaveText(VENDOR_ONE);
  // Now it can be deleted after all.
  refused = false;
  await button(settings(page), "Delete feed").click();
  await button(box, "Delete feed").click();
  await expect(title(page)).toHaveText("Feeds");
  expect(deletes(api)).toHaveLength(2);
});

test("a delete's refusal that was said in the dialog is not said again on the page after something else was done", async ({
  page,
  api,
}) => {
  await open(page, api);
  api.answer("delete", "/feeds/{feed_id}", down);
  await button(settings(page), "Delete feed").click();
  const box = deleteDialog(page);
  await button(box, "Delete feed").click();
  await expect(box.locator("[role=status]")).toContainText("The service is not available.");
  // The operator has read it, and disables the feed instead: that succeeds.
  await button(box, "Disable instead").click();
  await expect(box).toBeHidden();
  await expect(enabledSwitch(page)).toHaveAttribute("aria-checked", "false");
  await expect(notices(page)).toHaveText([
    "This feed is disabled. It is not read until it is enabled again; its articles and reports stay.",
  ]);
  // Opened again, the dialog does not repeat the old refusal either.
  await button(settings(page), "Delete feed").click();
  await expect(box.locator("[role=status]")).toHaveCount(0);
});

test("an interval that was typed and not saved is asked about before the feed's page is left", async ({
  page,
  api,
}) => {
  await open(page, api);
  await changeEvery(page).click();
  await everyField(page).fill("45");
  await back(page).click();
  const leave = page.getByRole("dialog", { name: "Leave this page?" });
  await expect(leave).toBeVisible();
  await button(leave, "Stay on the page").click();
  await expect(everyField(page)).toHaveValue("45");
  // Put back as it was, there is nothing to ask about.
  await everyField(page).fill("60");
  await back(page).click();
  await expect(title(page)).toHaveText("Feeds");
  await expect(leave).toHaveCount(0);
});

test("'Disable instead' is not offered while another change of the feed is under way: it would be dropped", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const gate = held<void>();
  api.answer("patch", "/feeds/{feed_id}", async (call) => {
    await gate.promise;
    return service.patch(ID, call.body as { auto_confirm: boolean });
  });
  await autoSwitch(page).click();
  await expectBusy(autoSwitch(page));
  await button(settings(page), "Delete feed").click();
  const box = deleteDialog(page);
  await expectBusy(button(box, "Disable instead"));
  await button(box, "Disable instead").click({ force: true });
  // The dialog stays: nothing was sent, and the feed is still read.
  await expect(box).toBeVisible();
  expect(patches(api)).toHaveLength(1);
  gate.release();
  await expect(button(box, "Disable instead")).not.toHaveAttribute("aria-disabled", "true");
  await button(box, "Disable instead").click();
  await expect(box).toBeHidden();
  await expect(enabledSwitch(page)).toHaveAttribute("aria-checked", "false");
  expect(patches(api).map((call) => call.body)).toEqual([{ auto_confirm: false }, { enabled: false }]);
});

test("a feed that another client deleted: its delete says so, and the page is that of a feed that is gone", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { service: new Service({ items: [] }) });
  service.remove(ID);
  await button(settings(page), "Delete feed").click();
  await button(deleteDialog(page), "Delete feed").click();
  await expect(page.locator("main h1")).toHaveText("Feed 1 was not found");
  await expect(main(page).getByRole("switch")).toHaveCount(0);
  expect(deletes(api)).toHaveLength(1);
});

test("an article's write that is under way is still under way when the article is come back to, whatever was written meanwhile, and its refusal is said under it", async ({
  page,
  api,
}) => {
  await open(page, api, { address: `${address()}?item=${FAILED}` });
  const gate = held<void>();
  api.answer("post", "/feed-items/{item_id}/retriage", async () => {
    await gate.promise;
    return conflict("FEED_TRIAGE_MAX_IN_FLIGHT triage jobs are queued or running. Try again later.");
  });
  await button(article(page), "Judge again").click();
  // Another article is written meanwhile: its buttons are its own.
  await articleRow(page, "Webinar").click();
  await expect(article(page).locator("h3")).toHaveText("Webinar: what we learned in 2026");
  await expect(button(article(page), "Make a report")).not.toHaveAttribute("aria-disabled", "true");
  await button(article(page), "Make a report").click();
  await expect(article(page).locator("h3 + span")).toHaveText("report · by operator");
  // Back on the first: its write is still the one under way.
  await articleRow(page, "Macro-less document lures").click();
  await expectBusy(button(article(page), "Make a report"));
  await expectBusy(button(article(page), "Judge again"));
  await button(article(page), "Make a report").click({ force: true });
  await button(article(page), "Judge again").click({ force: true });
  expect(retriages(api)).toHaveLength(1);
  expect(submits(api)).toHaveLength(1);
  // The service refuses it: said under the article it was about.
  gate.release();
  await expect(article(page).locator("[role=alert]")).toHaveText(
    "FEED_TRIAGE_MAX_IN_FLIGHT triage jobs are queued or running. Try again later.",
  );
  await expect(button(article(page), "Judge again")).not.toHaveAttribute("aria-disabled", "true");
});

test("what a write answered is shown though the list was read again while it was under way", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { address: `${address()}?item=${REJECTED}`, timed: true });
  const gate = held<void>();
  api.answer("post", "/feed-items/{item_id}/submit", async (call) => {
    await gate.promise;
    return reply(service.submit(Number(call.params["item_id"])), 202);
  });
  await button(article(page), "Make a report").click();
  // The list is read again meanwhile (the tab was seen again), and its
  // answer is on the page: another article has another title by then.
  service.settle(FAILED, { title: "Changed while the write was under way" });
  await setVisible(page, false);
  await setVisible(page, true);
  await expect.poll(() => itemReads(api).length).toBe(2);
  await page.clock.runFor(200);
  await expect(articleRow(page, "Changed while the write was under way")).toHaveCount(1);
  // The read that follows the write cannot be made: only the answer says what happened.
  api.answer("get", "/feed-items", down);
  gate.release();
  await page.clock.runFor(200);
  await expect(article(page).locator("h3 + span")).toHaveText("report · by operator");
  await expect(article(page).locator("button")).toHaveCount(0);
});

test("a switch on Feeds shows its answer though the list was read again while it was under way", async ({
  page,
  api,
}) => {
  const service = await openList(page, api, { timed: true });
  const gate = held<void>();
  api.answer("patch", "/feeds/{feed_id}", async (call) => {
    await gate.promise;
    return service.patch(Number(call.params["feed_id"]), call.body as { enabled: boolean });
  });
  const line = row(page, VENDOR_ONE);
  await toggle(line).click();
  // The list is read again meanwhile, and its answer is on the page:
  // another feed has another name by then.
  service.feeds[1]!.name = "Renamed while the switch was under way";
  await setVisible(page, false);
  await setVisible(page, true);
  await expect.poll(() => listReads(api).length).toBe(2);
  await page.clock.runFor(200);
  await expect(row(page, "Renamed while the switch was under way")).toHaveCount(1);
  api.answer("get", "/feeds", down);
  gate.release();
  await page.clock.runFor(200);
  await expect(notices(page).last()).toContainText(`${VENDOR_ONE} is disabled.`);
  await expect(toggle(line)).toHaveAttribute("aria-checked", "false");
});

test("a refusal of one address is not said under another that was typed, and entered, while the check was under way", async ({
  page,
  api,
}) => {
  await openAdd(page, api);
  const gate = held<void>();
  api.answer("post", "/feeds/check", async () => {
    await gate.promise;
    return invalid("The request is not valid.", [
      { field: "body.url", message: "The URL must start with http:// or https://." },
    ]);
  });
  const url = field(page, "Feed address");
  await url.fill("ftp://vendor-six.example/feed");
  await button(page, "Check feed").click();
  await url.fill(CHECKED);
  // Enter, while the first check is under way: nothing is sent for the new address.
  await url.press("Enter");
  gate.release();
  await expect(button(page, "Check feed")).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.locator("main section").first().locator("[role=alert]")).toHaveCount(0);
  expect(api.calls("post", "/feeds/check")).toHaveLength(1);
});

test("while a feed is being added the form is the one that was sent: nothing of it can be changed", async ({
  page,
  api,
}) => {
  const service = await openAdd(page, api);
  const url = field(page, "Feed address");
  await url.fill(CHECKED);
  await button(page, "Check feed").click();
  const form = page.locator("main section").nth(1);
  await field(form, "Name").fill(NEW_NAME);
  const gate = held<void>();
  api.answer("post", "/feeds", async (call) => {
    await gate.promise;
    return reply(service.create(call.body as Parameters<Service["create"]>[0]), 201);
  });
  await button(form, "Add feed").click();
  await expectBusy(button(form, "Add feed"));
  // The address cannot be changed, nor another check made, until the service has answered.
  await expect(url).toHaveAttribute("readonly", "");
  await expectBusy(button(page, "Check again"));
  await button(page, "Check again").click({ force: true });
  expect(api.calls("post", "/feeds/check")).toHaveLength(1);
  // Nor the description: a change made now would not be in what was sent.
  const enabled = form.getByRole("checkbox", { name: /^Enabled/ });
  await enabled.click();
  await expect(enabled).toBeChecked();
  await form.getByRole("radio", { name: /^Aggregator/ }).click({ force: true });
  await expect(form.getByRole("radio", { name: /^Primary/ })).toBeChecked();
  await expect(field(form, "Name")).toHaveAttribute("readonly", "");
  await expect(field(form, "Read every")).toHaveAttribute("readonly", "");
  await expect(field(form, /^Notes/)).toHaveAttribute("readonly", "");
  // "Cancel" would leave while the feed is being added, and the page
  // that said it was added would be gone.
  const cancel = form.getByRole("link", { name: "Cancel" });
  await expect(cancel).toHaveAttribute("aria-disabled", "true");
  await cancel.click({ force: true });
  await expect(page).toHaveURL(/\/app\/feeds\/new$/);
  gate.release();
  const done = page.locator('main section[aria-label="Feed added"]');
  await expect(done.locator("h2")).toHaveText("Feed added");
  // What the page says was added is what the form held when it was sent.
  await expect(done.locator("h2 + span")).toHaveText("never read");
  await expect(done.locator("> div").nth(1)).toHaveText(`${NEW_NAME}primary${CHECKED}`);
  expect(api.calls("post", "/feeds").map((call) => call.body)).toEqual([
    expect.objectContaining({ name: NEW_NAME, kind: "primary", enabled: true }),
  ]);
});

test("an interval that is being saved cannot be typed over, and one that could not be saved stays to be read when the key is gone", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const gate = held<void>();
  api.answer("patch", "/feeds/{feed_id}", async (call) => {
    await gate.promise;
    return service.patch(ID, call.body as { poll_minutes: number });
  });
  await changeEvery(page).click();
  await everyField(page).fill("45");
  await button(settings(page), "Save").click();
  await expectBusy(button(settings(page), "Save"));
  await expect(everyField(page)).toHaveAttribute("readonly", "");
  gate.release();
  await expect(everyField(page)).toHaveCount(0);
  await expect(settings(page).locator("[role=status]")).toContainText("every 45 minutes");

  // The key stops working while another interval is saved: the number stays on the page.
  await changeEvery(page).click();
  await everyField(page).fill("90");
  api.answer("patch", "/feeds/{feed_id}", unauthenticated);
  await button(settings(page), "Save").click();
  await page.keyboard.press("Escape");
  await expect(everyField(page)).toHaveValue("90");
  await expect(button(settings(page), "Save")).toHaveCount(0);
  await expect(settings(page).locator("[role=status]").last()).toHaveText(
    "No key is in use, so the interval cannot be saved.",
  );
});

test("an article that is past the first fifty is still the one shown when its address is opened", async ({
  page,
  api,
}) => {
  const many = Array.from({ length: 120 }, (_, index) =>
    item(5000 - index, `Article ${index + 1}`, { state: "out_of_scope", decision: "reject" }),
  );
  const wanted = many[69]!;
  const service = new Service({ items: many });
  const gate = held<void>();
  await open(page, api, { service, address: `${address()}?item=${wanted.id}` });
  // The first fifty answer; the larger list, which has the article, is held.
  api.answer("get", "/feed-items", async (call) => {
    const limit = Number(call.query["limit"]?.[0] ?? 50);
    if (limit > 50) await gate.promise;
    return service.listItems(ID, limit);
  });
  await page.goto(`${address()}?item=${wanted.id}`);
  await expect(articleRows(page)).toHaveCount(50);
  // Meanwhile no other article stands in for it, with buttons that would write to that one.
  await expect(article(page)).toHaveCount(0);
  await expect(main(page).getByRole("button", { name: "Make a report" })).toHaveCount(0);
  await expect(articleRows(page).first()).toHaveAttribute("aria-pressed", "false");
  gate.release();
  await expect(article(page).locator("h3")).toHaveText("Article 70");
  await expect(page).toHaveURL(new RegExp(`item=${wanted.id}$`));
  await expect(articleRows(page)).toHaveCount(100);
  // An article the feed does not have is still taken out of the address, once all were asked for.
  await page.goto(`${address()}?item=999999`);
  await expect(articleRows(page)).toHaveCount(120);
  await expect(page).toHaveURL(/\/app\/feeds\/1$/);
});

test("a feed with one automatic report beside a feed with hundreds has a bar in the automatic colour", async ({
  page,
  api,
}) => {
  const small: Feed = feed(21, "A small feed", { auto_confirm: true });
  const large: Feed = feed(22, "A large feed", { auto_confirm: false });
  const week = (more: object) => ({
    week: "2026-11-16",
    items: 0,
    reports: 0,
    auto: 0,
    review: 0,
    operator: 0,
    out_of_scope: 0,
    duplicate: 0,
    skipped: 0,
    failed: 0,
    waiting: 0,
    input_tokens: 0,
    output_tokens: 0,
    ...more,
  });
  await openList(page, api, {
    service: new Service({
      feeds: [small, large],
      weeks: {
        since: "2026-08-24T00:00:00Z",
        weeks: 13,
        feeds: [
          { feed_id: 21, weeks: [week({ items: 1, reports: 1, auto: 1 })] },
          { feed_id: 22, weeks: [week({ items: 300, reports: 300, review: 300 })] },
        ],
      },
    }),
  });
  const bar = cells(row(page, "A small feed")).nth(2).locator("svg svg rect");
  await expect(bar.first()).toHaveCSS("fill", "rgb(57, 135, 229)");
  await expect(bar.nth(1)).toHaveCSS("fill", "rgb(57, 135, 229)");
  expect(FEEDS.length).toBe(8);
});
