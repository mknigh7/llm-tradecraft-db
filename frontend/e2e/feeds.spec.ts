// Feeds (the canvas's Feeds artboard): the list with what each feed brought
// in, its filter, the period counted, the order, and the switch that
// enables a feed. The look is in feeds.look.spec.ts.
import {
  answerFeeds,
  broken,
  conflict,
  down,
  feed,
  FEEDS,
  NEWS_WIRE,
  Service,
  stats,
  VENDOR_ONE,
  type Feed,
  type FeedList,
} from "./data/feeds";
import { READER, SUBMITTER } from "./data/keys";
import { expect, held, keyDialog, setVisible, signIn, test } from "./fixtures";
import {
  addLink,
  cells,
  chip,
  expectBusy,
  group,
  header,
  LIST,
  listReads,
  main,
  MARKUP,
  names,
  notices,
  openList,
  patches,
  period,
  pressed,
  row,
  rows,
  statsReads,
  table,
  title,
  toggle,
  QUICK,
  until,
  writes,
} from "./support/feedsPage";

// The artboard's order: the most reports first, the higher rate before the lower.
const BY_REPORTS = [
  VENDOR_ONE,
  "Sample Security News Daily",
  "Sample Vendor Two labs",
  "Sample Vendor Three blog",
  "Sample Researcher blog",
  NEWS_WIRE,
  "Sample Vendor Four advisories",
  "Sample Vendor Five research",
];
const CHIPS = ["All8", "Enabled7", "Disabled1", "Failing1"];
const FOUR_WEEKS =
  "In the last 4 weeks: 222 articles from 8 feeds, 39 reports made (17 confirmed automatically, 22 sent to review).";

test("the address opens the list: its regions in the order drawn, what a row says, and what it asks for", async ({
  page,
  api,
}) => {
  await openList(page, api, { timed: true });
  await expect(title(page)).toHaveText("Feeds");
  await expect(page.locator("main h1 + p")).toHaveText(
    "The RSS and Atom feeds that are read for new articles. A model judges each article against the scope, and an article in scope becomes a report: confirmed automatically, or sent to the review queue. The report rate is the share of a feed's articles that became a report.",
  );
  await expect(addLink(page)).toHaveAttribute("href", "/app/feeds/new");
  await expect(group(page, "Show").locator("button")).toHaveText(CHIPS);
  await expect(pressed(page, "Show")).toHaveText("All8");
  await expect(group(page, "Period counted").locator("button")).toHaveText([
    "Last 4 weeks",
    "Last 13 weeks",
  ]);
  await expect(pressed(page, "Period counted")).toHaveText("Last 4 weeks");
  await expect(page.locator("main h2")).toHaveText("All feeds · last 4 weeks");
  await expect(page.locator('main [aria-label="Colours of the reports bar"] > span')).toHaveText([
    "confirmed automatically",
    "sent to review",
  ]);
  await expect(table(page)).toHaveAttribute("aria-label", "Feeds and what they brought in");
  await expect(table(page).locator("[role=columnheader]")).toHaveText([
    "Feed",
    "Articles",
    "Reports made↓",
    "Report rate",
    "A week",
    "Last article",
    "Reading",
    "Enabled",
  ]);
  await expect(header(page, "Reports made")).toHaveAttribute("aria-sort", "descending");
  await expect(header(page, "Feed")).toHaveAttribute("aria-sort", "none");
  await expect(header(page, "Reading")).not.toHaveAttribute("aria-sort");
  await expect(names(page)).toHaveText(BY_REPORTS);

  const first = cells(row(page, VENDOR_ONE));
  await expect(first.nth(0).locator("a")).toHaveAttribute("href", "/app/feeds/1");
  await expect(first.nth(0).locator("div > span")).toHaveText([
    "primary",
    "research.vendor-one.example",
  ]);
  await expect(first.nth(1)).toHaveText("18");
  await expect(first.nth(2).locator("div > span").first()).toHaveText("12");
  await expect(first.nth(2).locator("> div").nth(1)).toHaveText("9 automatic · 3 to review");
  await expect(first.nth(2).getByRole("img")).toHaveAccessibleName(
    "9 confirmed automatically, 3 sent to review",
  );
  await expect(first.nth(3)).toHaveText("67%");
  await expect(first.nth(4)).toHaveText("4.5");
  await expect(first.nth(5)).toHaveText("2026-11-18");
  await expect(first.nth(6).locator("span")).toHaveText(["ok", "read 14:05 · every 60 min"]);
  await expect(toggle(row(page, VENDOR_ONE))).toHaveAccessibleName(`Read ${VENDOR_ONE}`);
  await expect(toggle(row(page, VENDOR_ONE))).toHaveAttribute("aria-checked", "true");
  await expect(toggle(row(page, VENDOR_ONE))).toHaveText("On");

  // An aggregator, a failing feed, a disabled one and one never read.
  await expect(cells(row(page, "Sample Security News Daily")).nth(2).locator("> div").nth(1)).toHaveText(
    "all to review",
  );
  await expect(cells(row(page, NEWS_WIRE)).nth(6).locator("span")).toHaveText([
    "failing",
    "3 reads failed · not a feed",
  ]);
  const off = cells(row(page, "Sample Vendor Four advisories"));
  await expect(off.nth(2).locator("> div").nth(1)).toHaveText("none");
  await expect(off.nth(2).getByRole("img")).toHaveCount(0);
  await expect(off.nth(3)).toHaveText("–");
  await expect(off.nth(4)).toHaveText("–");
  await expect(off.nth(6).locator("span")).toHaveText(["disabled", "not read"]);
  await expect(toggle(row(page, "Sample Vendor Four advisories"))).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await expect(toggle(row(page, "Sample Vendor Four advisories"))).toHaveText("Off");
  const fresh = cells(row(page, "Sample Vendor Five research"));
  await expect(fresh.nth(5)).toHaveText("none yet");
  await expect(fresh.nth(6).locator("span")).toHaveText(["never read", "due at the next tick"]);

  await expect(page.locator("main section").last().locator("> p")).toHaveText(
    `${FOUR_WEEKS} Counted by the day an article was found. An article that two feeds show is counted for the feed that showed it first. A disabled feed is not read; its articles and reports stay. Times are UTC.`,
  );
  // The regions in the order drawn; no notice while intake is on.
  expect(
    await page
      .locator("main > *")
      .evaluateAll((parts) => parts.map((part) => part.getAttribute("aria-label") ?? part.tagName)),
  ).toEqual(["Feeds", "DIV", "SECTION"]);

  // The list and thirteen weeks of counts, once; the page does not poll.
  expect(listReads(api).map((call) => call.query)).toEqual([{}]);
  expect(statsReads(api).map((call) => call.query)).toEqual([{ weeks: ["13"] }]);
  await page.clock.runFor(120_000);
  expect(listReads(api)).toHaveLength(1);
  expect(statsReads(api)).toHaveLength(1);
  expect(writes(api)).toEqual([]);
});

test("the period counted changes the numbers, is in the address, and asks for nothing", async ({
  page,
  api,
}) => {
  await openList(page, api);
  await period(page, 13).click();
  await expect(page).toHaveURL(/\/app\/feeds\?weeks=13$/);
  await expect(pressed(page, "Period counted")).toHaveText("Last 13 weeks");
  await expect(page.locator("main h2")).toHaveText("All feeds · last 13 weeks");
  const first = cells(row(page, VENDOR_ONE));
  await expect(first.nth(1)).toHaveText("55");
  await expect(first.nth(2).locator("> div").nth(1)).toHaveText("26 automatic · 8 to review");
  await expect(first.nth(3)).toHaveText("62%");
  await expect(first.nth(4)).toHaveText("4.2");
  // A feed that found nothing in the last four weeks did before.
  const old = cells(row(page, "Sample Vendor Four advisories"));
  await expect(old.nth(1)).toHaveText("52");
  await expect(old.nth(2).locator("> div").nth(1)).toHaveText("all to review");
  await expect(page.locator("main section").last().locator("> p")).toContainText(
    "In the last 13 weeks: 804 articles from 8 feeds, 118 reports made (47 confirmed automatically, 71 sent to review).",
  );
  // Still the most reports first: 34, then the aggregator's 32.
  await expect(names(page).nth(0)).toHaveText(VENDOR_ONE);
  await expect(names(page).nth(1)).toHaveText("Sample Security News Daily");

  // By keyboard, and Back is the period before.
  await period(page, 13).focus();
  await page.keyboard.press("Shift+Tab");
  await expect(period(page, 4)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page).toHaveURL(/\/app\/feeds$/);
  await expect(first.nth(1)).toHaveText("18");
  await page.goBack();
  await expect(first.nth(1)).toHaveText("55");
  await expect(pressed(page, "Period counted")).toHaveText("Last 13 weeks");
  expect(statsReads(api)).toHaveLength(1);
  expect(listReads(api)).toHaveLength(1);
});

test("the filter shows its feeds, is in the address, and says so when it has none", async ({
  page,
  api,
}) => {
  await openList(page, api);
  await chip(page, "Show", "Failing").click();
  await expect(names(page)).toHaveText([NEWS_WIRE]);
  await expect(page).toHaveURL(/\/app\/feeds\?show=failing$/);
  await expect(pressed(page, "Show")).toHaveText("Failing1");
  await expect(page.locator("main h2")).toHaveText("Failing feeds · last 4 weeks");
  // The counts and the totals stay those of every feed.
  await expect(group(page, "Show").locator("button")).toHaveText(CHIPS);
  await expect(page.locator("main section").last().locator("> p")).toContainText(FOUR_WEEKS);

  await chip(page, "Show", "Failing").focus();
  await page.keyboard.press("Shift+Tab");
  await expect(chip(page, "Show", "Disabled")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(names(page)).toHaveText(["Sample Vendor Four advisories"]);
  await chip(page, "Show", "Enabled").click();
  await expect(names(page)).toHaveCount(7);
  await page.goBack();
  await expect(names(page)).toHaveText(["Sample Vendor Four advisories"]);
  await chip(page, "Show", "All").click();
  await expect(page).toHaveURL(/\/app\/feeds$/);
  await expect(names(page)).toHaveText(BY_REPORTS);
  expect(listReads(api)).toHaveLength(1);

  // No feed of a kind.
  const healthy = FEEDS.filter((one) => one.enabled && one.consecutive_failures === 0);
  await openList(page, api, { service: new Service({ feeds: healthy }), address: `${LIST}?show=failing` });
  await expect(rows(page)).toHaveCount(0);
  await expect(table(page).locator("p")).toHaveText("No enabled feed is failing.");
  await chip(page, "Show", "Disabled").click();
  await expect(table(page).locator("p")).toHaveText("No feed is disabled.");
  await expect(group(page, "Show").locator("button")).toHaveText([
    "All6",
    "Enabled6",
    "Disabled0",
    "Failing0",
  ]);
});

test("a column orders the list, by mouse and by keyboard, and the order is in the address", async ({
  page,
  api,
}) => {
  await openList(page, api);
  await header(page, "Feed").locator("button").click();
  await expect(page).toHaveURL(/\/app\/feeds\?sort=name$/);
  await expect(header(page, "Feed")).toHaveAttribute("aria-sort", "ascending");
  await expect(header(page, "Feed").locator("button")).toHaveText("Feed↑");
  await expect(header(page, "Reports made")).toHaveAttribute("aria-sort", "none");
  await expect(names(page)).toHaveText([...BY_REPORTS].sort((a, b) => a.localeCompare(b)));

  await header(page, "Feed").locator("button").focus();
  await page.keyboard.press("Tab");
  await expect(header(page, "Articles").locator("button")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(header(page, "Articles")).toHaveAttribute("aria-sort", "descending");
  await expect(names(page).first()).toHaveText("Sample Security News Daily");
  await expect(names(page).nth(1)).toHaveText(NEWS_WIRE);
  await header(page, "Report rate").locator("button").click();
  await expect(page).toHaveURL(/sort=rate$/);
  await expect(names(page)).toHaveText([
    "Sample Researcher blog",
    VENDOR_ONE,
    "Sample Vendor Two labs",
    "Sample Vendor Three blog",
    "Sample Security News Daily",
    NEWS_WIRE,
    "Sample Vendor Four advisories",
    "Sample Vendor Five research",
  ]);
  await header(page, "A week").locator("button").click();
  await expect(page).toHaveURL(/sort=week$/);
  await expect(names(page).first()).toHaveText("Sample Security News Daily");
  // The order drawn takes the parameter out again.
  await header(page, "Reports made").locator("button").click();
  await expect(page).toHaveURL(/\/app\/feeds$/);
  await expect(names(page)).toHaveText(BY_REPORTS);
  // The columns that are not ordered by have no button.
  for (const label of ["Last article", "Reading", "Enabled"]) {
    await expect(header(page, label).locator("button")).toHaveCount(0);
  }
  expect(listReads(api)).toHaveLength(1);
});

test("what the address holds is the page's when it opens; what is none of its values is dropped", async ({
  page,
  api,
}) => {
  await openList(page, api, { address: `${LIST}?show=enabled&weeks=13&sort=name` });
  await expect(pressed(page, "Show")).toHaveText("Enabled7");
  await expect(pressed(page, "Period counted")).toHaveText("Last 13 weeks");
  await expect(header(page, "Feed")).toHaveAttribute("aria-sort", "ascending");
  await expect(names(page)).toHaveCount(7);
  await expect(names(page).first()).toHaveText(NEWS_WIRE);

  await page.goto(`${LIST}?show=broken&weeks=52&sort=host`);
  await expect(pressed(page, "Show")).toHaveText("All8");
  await expect(pressed(page, "Period counted")).toHaveText("Last 4 weeks");
  await expect(names(page)).toHaveText(BY_REPORTS);
});

test("the switch disables a feed and enables it again: one request each, the notice, and the row as the service answered", async ({
  page,
  api,
}) => {
  const service = await openList(page, api);
  const line = row(page, VENDOR_ONE);
  await toggle(line).click();
  await expect(toggle(line)).toHaveAttribute("aria-checked", "false");
  await expect(toggle(line)).toHaveText("Off");
  await expect(notices(page)).toHaveText([
    `${VENDOR_ONE} is disabled. It is not read until it is enabled again; its articles and reports stay.`,
  ]);
  await expect(cells(line).nth(6).locator("span")).toHaveText(["disabled", "not read"]);
  await expect(group(page, "Show").locator("button")).toHaveText([
    "All8",
    "Enabled6",
    "Disabled2",
    "Failing1",
  ]);
  expect(patches(api).map((call) => [call.params, call.body])).toEqual([
    [{ feed_id: "1" }, { enabled: false }],
  ]);
  // The list is read again after the page's own write.
  await expect.poll(() => listReads(api).length).toBe(2);
  expect(service.feed(1)!.enabled).toBe(false);

  // By keyboard. The read planned before stays, and the notice says when.
  await toggle(line).focus();
  await page.keyboard.press("Space");
  await expect(toggle(line)).toHaveAttribute("aria-checked", "true");
  await expect(notices(page)).toHaveText([
    `${VENDOR_ONE} is enabled. Its next read is due 2026-11-19 15:05; due feeds are picked up every five minutes.`,
  ]);
  expect(patches(api).at(-1)!.body).toEqual({ enabled: true });
  // A feed with no read planned is due at the next tick.
  const fresh = row(page, "Sample Vendor Five research");
  await toggle(fresh).click();
  await toggle(fresh).press("Enter");
  await expect(notices(page)).toHaveText([
    "Sample Vendor Five research is enabled. It is read at the next tick, within five minutes.",
  ]);
  expect(writes(api)).toHaveLength(4);
});

test("a switch under way cannot be pressed again, and takes from its answer only what it switched", async ({
  page,
  api,
}) => {
  const service = await openList(page, api);
  const gate = held<void>();
  // The answer is the whole feed, and says more than was asked for.
  api.answer("patch", "/feeds/{feed_id}", async (call) => {
    await gate.promise;
    return { ...service.patch(Number(call.params["feed_id"]), call.body as { enabled: boolean }), name: "Renamed", poll_minutes: 5 };
  });
  const line = row(page, VENDOR_ONE);
  await toggle(line).click();
  await expectBusy(toggle(line));
  await expect(toggle(line)).toHaveAttribute("aria-checked", "true");
  await toggle(line).click({ force: true });
  await toggle(row(page, NEWS_WIRE)).click({ force: true });
  expect(patches(api)).toHaveLength(1);
  gate.release();
  await expect(toggle(line)).toHaveAttribute("aria-checked", "false");
  await expect(toggle(line)).not.toHaveAttribute("aria-disabled", "true");
  // The name and the interval are the list's, as it was read.
  await expect(names(page).first()).toHaveText(VENDOR_ONE);
  expect(patches(api)).toHaveLength(1);
});

test("a switch the service refuses says so beside it, and a service that is down at the top", async ({
  page,
  api,
}) => {
  await openList(page, api);
  const line = row(page, NEWS_WIRE);
  api.answer("patch", "/feeds/{feed_id}", () => conflict("The feed is being read."));
  await toggle(line).click();
  await expect(line.locator("[role=alert]")).toHaveText("The feed is being read.");
  await expect(toggle(line)).toHaveAttribute("aria-checked", "true");
  await expect(notices(page)).toHaveCount(0);
  // A refusal that says the page is out of date reads the list again.
  await expect.poll(() => listReads(api).length).toBe(2);
  await expect(rows(page).locator("[role=alert]")).toHaveCount(1);

  api.answer("patch", "/feeds/{feed_id}", down);
  await toggle(row(page, VENDOR_ONE)).click();
  await expect(notices(page)).toHaveText([
    "The service is not available. Nothing was changed. Try again in a while.",
  ]);
  await expect(rows(page).locator("[role=alert]")).toHaveCount(0);
  await expect(toggle(row(page, VENDOR_ONE))).toHaveAttribute("aria-checked", "true");
  expect(patches(api)).toHaveLength(2);
});

test("while feed intake is off the page says so, and a feed switched on is not promised a read", async ({
  page,
  api,
}) => {
  await openList(page, api, { service: new Service({ intake: { feeds_enabled: false } }) });
  await expect(notices(page)).toHaveText([
    "Feed intake is switched off in the service's settings (FEEDS_ENABLED is false). No read of a feed is queued and no waiting article is handed out for judging until it is turned on. What was queued before, and \"Judge again\" and \"Make a report\" on a feed's page, is still done.",
  ]);
  await expect(notices(page).first()).toHaveCSS("background-color", "rgb(42, 34, 19)");
  expect(
    await page
      .locator("main > *")
      .evaluateAll((parts) => parts.map((part) => part.getAttribute("aria-label") ?? part.tagName)),
  ).toEqual(["Feeds", "DIV", "DIV", "SECTION"]);
  const off = row(page, "Sample Vendor Four advisories");
  await toggle(off).click();
  await expect(notices(page).nth(1)).toHaveText(
    "Sample Vendor Four advisories is enabled. Nothing is read while feed intake is switched off.",
  );
});

test("loading, no feed at all, a list that cannot be read yet, and the tab seen again", async ({
  page,
  api,
}) => {
  await page.clock.install({ time: new Date("2026-11-19T14:20:00Z") });
  await page.clock.pauseAt(new Date("2026-11-19T14:20:01Z"));
  await signIn(page, api);
  const service = answerFeeds(api, new Service({ feeds: [], weeks: { ...stats(), feeds: [] } }));
  const gate = held<void>();
  let answer: () => unknown = () => service.list(true);
  api.answer("get", "/feeds", async () => {
    await gate.promise;
    return answer() as FeedList;
  });
  await page.goto(LIST);
  await expect(page.locator("main [role=status]")).toHaveText("Loading…");
  await expect(page.locator("main h1")).toHaveCount(0);
  gate.release();
  await expect(title(page)).toHaveText("Feeds");
  await expect(rows(page)).toHaveCount(0);
  await expect(table(page).locator("p")).toHaveText("No feed is added yet.");
  await expect(group(page, "Show").locator("button")).toHaveText([
    "All0",
    "Enabled0",
    "Disabled0",
    "Failing0",
  ]);
  await expect(page.locator("main section").last().locator("> p")).toContainText(
    "In the last 4 weeks: 0 articles from 0 feeds, 0 reports made (0 confirmed automatically, 0 sent to review).",
  );

  // Opened while the service is down: the whole page, tried again on the waits.
  answer = down;
  await page.goto(LIST);
  await expect(page.locator("main h1")).toHaveText("The page could not be loaded");
  await expect(page.locator("main h1 + p")).toHaveText(
    "The service is not available. Nothing was changed. The page tries again in 5 seconds.",
  );
  const before = listReads(api).length;
  answer = () => ({ ...service.list(true), feeds: FEEDS });
  api.answer("get", "/feeds/stats", () => stats());
  await until(page, async () => {
    await expect(title(page)).toHaveText("Feeds", QUICK);
  });
  expect(listReads(api).length).toBe(before + 1);
  await expect(names(page)).toHaveCount(8);
});

test("the tab seen again reads the list again; a read that fails then leaves the list under the notice", async ({
  page,
  api,
}) => {
  const service = await openList(page, api, { timed: true });
  await setVisible(page, false);
  await setVisible(page, true);
  await expect.poll(() => listReads(api).length).toBe(2);
  // The two are asked for together, and arrive one after the other.
  await expect.poll(() => statsReads(api).length).toBe(2);

  api.answer("get", "/feeds", broken);
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notices(page).first()).toContainText("The service could not answer.");
  await expect(names(page)).toHaveCount(8);
  service.feeds = service.feeds.slice(0, 2);
  api.answer("get", "/feeds", () => service.list(true));
  await until(page, async () => {
    await expect(names(page)).toHaveCount(2, QUICK);
  });
  await expect(notices(page)).toHaveCount(0);
});

for (const who of [READER, SUBMITTER]) {
  test(`a ${who.role} key sees the list and its counts, and nothing that changes a feed`, async ({
    page,
    api,
  }) => {
    await openList(page, api, { who });
    await expect(names(page)).toHaveText(BY_REPORTS);
    await expect(addLink(page)).toHaveCount(0);
    await expect(page.getByRole("switch")).toHaveCount(0);
    await expect(cells(row(page, VENDOR_ONE)).nth(7)).toHaveText("On");
    await expect(cells(row(page, "Sample Vendor Four advisories")).nth(7)).toHaveText("Off");
    await expect(cells(row(page, VENDOR_ONE)).nth(1)).toHaveText("18");
    // The host, never the address: this key is not given it.
    await expect(main(page)).not.toContainText("subscriber-secret");
    await expect(cells(row(page, NEWS_WIRE)).nth(0).locator("div > span").nth(1)).toHaveText(
      "wire.example",
    );
    expect(writes(api)).toEqual([]);
  });
}

test("an operator's list does not show a feed's whole address either, and markup in a name is text", async ({
  page,
  api,
}) => {
  const marked: Feed = feed(9, MARKUP, {
    host: "vendor.example",
    consecutive_failures: 2,
    last_error: `${MARKUP}: ${MARKUP}`,
  });
  await openList(page, api, { service: new Service({ feeds: [...FEEDS, marked] }) });
  await expect(main(page)).not.toContainText("subscriber-secret");
  await expect(names(page).last()).toHaveText(MARKUP);
  await expect(main(page).locator("img")).toHaveCount(0);
  await expect(main(page).locator("strong")).toHaveCount(0);
  await expect(toggle(rows(page).last())).toHaveAccessibleName(`Read ${MARKUP}`);
  await toggle(rows(page).last()).click();
  await expect(notices(page)).toHaveText([
    `${MARKUP} is disabled. It is not read until it is enabled again; its articles and reports stay.`,
  ]);
  await expect(main(page).locator("img")).toHaveCount(0);
  await expect(keyDialog(page)).toHaveCount(0);
});
