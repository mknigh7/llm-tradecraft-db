// The feed pages against the service itself: what each shows of the seeded
// feeds is what the service answers, worked out with the pages' own sums;
// what a reader is not given; and a check of an address that the service
// refuses without fetching anything.
import {
  barWords,
  counted,
  everyWords,
  itemTitle,
  lastArticle,
  ordered,
  perWeekWords,
  rateWords,
  readingOf,
  rowsOf,
  splitWords,
  tilesOf,
  totalsWords,
  weeksOf,
} from "../../../src/feeds/words";
import { expect, test } from "../../fixtures";
import {
  addLink,
  article,
  articleRow,
  articleRows,
  articles,
  bars,
  button,
  cells,
  chip,
  enabledSwitch,
  facts,
  field,
  group,
  head,
  main,
  names,
  notices,
  period,
  row,
  rows,
  settings,
  tiles,
  title,
} from "../../support/feedsPage";
import {
  feedOf,
  feedsOf,
  itemRequests,
  itemsOf,
  openAdd,
  openFeed,
  openFeeds,
  seeded,
  statsOf,
  writesOf,
} from "../feeds";
import { send, tabKey } from "../stack";

test("Feeds shows the service's feeds with their counts, for four weeks and for thirteen", async ({
  page,
}) => {
  const sent = writesOf(page);
  await openFeeds(page, "operator");
  const list = await feedsOf(page);
  const stats = await statsOf(page);
  expect(list.feeds.length).toBe(Object.keys(seeded().feeds).length);
  // The seed dates its items from this week: the weeks counted are not empty.
  expect(stats.feeds.length).toBeGreaterThan(0);
  for (const weeks of [4, 13] as const) {
    if (weeks === 13) await period(page, 13).click();
    const all = rowsOf(list.feeds, stats, weeks);
    const shown = ordered(all, "reports");
    await expect(names(page)).toHaveText(shown.map((one) => one.feed.name));
    for (const one of shown) {
      const line = cells(rows(page).nth(shown.indexOf(one)));
      const reading = readingOf(one.feed, list.intake);
      await expect(line.nth(0).locator("div > span")).toHaveText([one.feed.kind, one.feed.host]);
      await expect(line.nth(1)).toHaveText(String(one.counts.articles));
      await expect(line.nth(2).locator("> div").nth(1)).toHaveText(splitWords(one.feed, one.counts));
      if (one.counts.reports > 0) {
        await expect(line.nth(2).getByRole("img")).toHaveAccessibleName(barWords(one.counts));
      }
      await expect(line.nth(3)).toHaveText(rateWords(one.counts));
      await expect(line.nth(4)).toHaveText(perWeekWords(one.counts, weeks));
      await expect(line.nth(5)).toHaveText(lastArticle(one.feed));
      await expect(line.nth(6).locator("span")).toHaveText([reading.chip, reading.note]);
      await expect(line.nth(7).getByRole("switch")).toHaveAttribute(
        "aria-checked",
        String(one.feed.enabled),
      );
    }
    await expect(page.locator("main section").last().locator("> p")).toContainText(
      totalsWords(all, weeks),
    );
  }
  // The seeded vendor found articles in the last four weeks, some of them reports.
  const vendor = rowsOf(list.feeds, stats, 4).find((one) => one.feed.id === seeded().feeds.vendor.id)!;
  expect(vendor.counts.articles).toBeGreaterThan(0);
  expect(vendor.counts.reports).toBeGreaterThan(0);
  await expect(group(page, "Show").locator("button")).toHaveText([
    `All${list.feeds.length}`,
    `Enabled${list.feeds.filter((one) => one.enabled).length}`,
    `Disabled${list.feeds.filter((one) => !one.enabled).length}`,
    `Failing${list.feeds.filter((one) => one.enabled && one.consecutive_failures > 0).length}`,
  ]);
  await chip(page, "Show", "Failing").click();
  await expect(names(page)).toHaveText([seeded().feeds.wire.name]);
  // A name with markup is text.
  await expect(main(page).locator("img")).toHaveCount(0);
  await expect(addLink(page)).toBeVisible();
  expect(sent).toEqual([]);
});

test("a feed's page shows what the service has of it: settings, reading, counts, chart and articles", async ({
  page,
}) => {
  const { feeds, feed_items: items, reports } = seeded();
  const sent = writesOf(page);
  await openFeed(page, "operator", feeds.vendor.id);
  const feed = await feedOf(page, feeds.vendor.id);
  const stats = await statsOf(page, feed.id);
  const listed = await itemsOf(page, feed.id);
  await expect(title(page)).toHaveText(feed.name);
  // The operator is given the whole address.
  await expect(head(page).locator("div > div").nth(1)).toHaveText(feed.url!);
  await expect(head(page).locator("p")).toHaveText(feed.notes!);
  await expect(enabledSwitch(page)).toHaveAttribute("aria-checked", "true");
  const every = everyWords(feed.poll_minutes);
  await expect(facts(settings(page)).first()).toContainText(`${every.text} ${every.also}`);

  const weeks = weeksOf(stats, feed.id);
  expect(weeks).toHaveLength(13);
  for (const count of [4, 13] as const) {
    if (count === 13) await period(page, 13).click();
    const expected = tilesOf(counted(weeks, count), count);
    await expect(tiles(page)).toHaveText(expected.map((tile) => `${tile.key}${tile.value}${tile.note}`));
  }
  await expect(bars(page)).toHaveCount(13);
  // Every week's bar is as many parts as the week has kinds of outcome.
  for (const [index, week] of weeks.entries()) {
    const parts = [week.auto, week.review, week.none].filter((value) => value > 0).length;
    await expect(bars(page).nth(index).locator("path")).toHaveCount(parts);
  }

  // The articles, newest first, as the service lists them.
  expect(listed.total).toBe(feeds.vendor.items);
  await expect(articleRows(page)).toHaveCount(listed.items.length);
  await expect(articleRows(page).locator("> span:first-child > span:first-child")).toHaveText(
    listed.items.map((one) => itemTitle(one)),
  );
  // The article that was confirmed automatically, and its report.
  await articleRow(page, items["automatic"]!.title).click();
  await expect(article(page).locator("h3 + span")).toHaveText("report · automatic");
  const report = article(page).locator('section[aria-labelledby="feed-item-report"]');
  await expect(report.getByRole("link").first()).toHaveAttribute(
    "href",
    `/app/reports/${reports["advisory"]!.id}`,
  );
  await expect(report.locator("> div").nth(1)).toHaveText(
    "Confirmed automatically; no operator read the text.",
  );
  await expect(
    article(page).locator('section[aria-labelledby="feed-item-verdict"] dl > div').first(),
  ).toHaveText("Scopein_scope");
  // The one sent to review leads to its text.
  await articleRow(page, items["review"]!.title).click();
  await expect(article(page).getByRole("link", { name: "Review the text" })).toHaveAttribute(
    "href",
    `/app/review/${reports["review"]!.id}/text`,
  );
  // The one that failed can be made a report or judged again.
  await articleRow(page, items["failed"]!.title).click();
  await expect(article(page).locator("button")).toHaveText(["Make a report", "Judge again"]);
  await expect(article(page).locator('section[aria-labelledby="feed-item-failure"] span')).toHaveText(
    "network",
  );
  expect(sent).toEqual([]);
});

test("a feed whose reads fail, with markup in its name and in an article's title, is shown as text", async ({
  page,
}) => {
  const { feeds, feed_items: items, markup } = seeded();
  await openFeed(page, "operator", feeds.wire.id);
  await expect(title(page)).toHaveText(feeds.wire.name);
  await expect(title(page)).toContainText(markup.html);
  await expect(page.locator('main section[aria-labelledby="feed-reading"] h2 + span')).toHaveText(
    "failing",
  );
  await expect(settings(page).getByRole("switch")).toHaveCount(0);
  await expect(articleRow(page, "News of the week")).toContainText(items["markup"]!.title);
  await expect(main(page).locator("img")).toHaveCount(0);
  await expect(main(page).locator("strong, em")).toHaveCount(0);
});

for (const role of ["reader", "submitter"] as const) {
  test(`a ${role} key reads the feeds and a feed's counts, and is given neither the address nor the articles`, async ({
    page,
  }) => {
    const { feeds } = seeded();
    const sent = writesOf(page);
    const asked = itemRequests(page);
    await openFeeds(page, role);
    const list = await feedsOf(page, role);
    expect(list.feeds.every((one) => one.url === null)).toBe(true);
    await expect(rows(page)).toHaveCount(list.feeds.length);
    await expect(page.getByRole("switch")).toHaveCount(0);
    await expect(addLink(page)).toHaveCount(0);
    await row(page, feeds.vendor.name).getByRole("link").click();
    await expect(page).toHaveURL(new RegExp(`/app/feeds/${feeds.vendor.id}$`));
    await expect(tiles(page)).toHaveCount(4);
    await expect(head(page).locator("div > div").nth(1)).toHaveText(feeds.vendor.host);
    await expect(main(page)).not.toContainText("seed-token");
    await expect(main(page).getByRole("switch")).toHaveCount(0);
    await expect(button(main(page), "Delete feed")).toHaveCount(0);
    await expect(articles(page).locator("p")).toHaveText(
      "The articles of a feed and the verdicts on them are shown to operator keys.",
    );
    expect(asked).toEqual([]);
    // The service would refuse the articles, and adding a feed.
    const refused = await send(
      page,
      { key: await tabKey(page) },
      "GET",
      `/feed-items?feed_id=${feeds.vendor.id}`,
    );
    expect(refused.status()).toBe(403);
    await page.goto("/app/feeds/new");
    await expect(page.locator("main h1")).toHaveText("This key cannot open Add a feed");
    expect(sent).toEqual([]);
  });
}

test("a check of an address the service will not fetch says why, and one of the wrong form is refused", async ({
  page,
}) => {
  const sent = writesOf(page);
  await openAdd(page);
  // An address on this machine: refused before anything is looked up or fetched.
  await field(page, "Feed address").fill("http://127.0.0.1/feed.xml");
  await button(page, "Check feed").click();
  const refusal = page.locator("main section").first().locator("[role=alert]");
  await expect(refusal.locator("span").first()).toHaveText("fetch_blocked");
  await expect(refusal.locator("span").nth(1)).not.toHaveText("");
  await expect(page.locator("main h2")).toHaveText([
    "1 · Check the address",
    "What happens to its articles",
  ]);
  // Another port is not an address the service takes at all.
  await field(page, "Feed address").fill("https://feeds.example:8443/feed.xml");
  await button(page, "Check feed").click();
  await expect(refusal.locator("span")).toHaveCount(1);
  await expect(refusal).not.toHaveText("");
  // Neither is a notice at the top: the one there is of the service's
  // setting, when feed intake is off on the test stack.
  const intake = (await feedsOf(page)).intake;
  await expect(notices(page)).toHaveCount(intake.feeds_enabled ? 0 : 1);
  // Two checks, and nothing was stored by either.
  expect(sent.map((one) => `${one.method} ${one.path}`)).toEqual([
    "POST /feeds/check",
    "POST /feeds/check",
  ]);
  expect((await feedsOf(page)).feeds.length).toBe(Object.keys(seeded().feeds).length);
});
