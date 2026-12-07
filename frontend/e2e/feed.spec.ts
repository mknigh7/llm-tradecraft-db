// A feed's page (the canvas's Feed artboard): what it reads and shows of
// the feed, its reading, and what it brought in. Its writes are in
// feed.writes.spec.ts, its articles in feed.articles.spec.ts, the look in
// feeds.look.spec.ts.
import {
  answerFeeds,
  answerStats,
  broken,
  down,
  feed,
  FEEDS,
  ID,
  NEWS_WIRE,
  Service,
  VENDOR_ONE,
} from "./data/feeds";
import { READER, SUBMITTER } from "./data/keys";
import { expect, held, setVisible, signIn, test } from "./fixtures";
import {
  address,
  articleRows,
  articles,
  autoSwitch,
  back,
  bars,
  changeEvery,
  counts,
  enabledSwitch,
  facts,
  feedReads,
  head,
  itemReads,
  listReads,
  main,
  MARKUP,
  notices,
  open,
  period,
  pressed,
  reading,
  settings,
  statsReads,
  tiles,
  title,
  QUICK,
  until,
  writes,
} from "./support/feedsPage";

const withFeed = (id: number, more: Parameters<typeof feed>[2]) =>
  new Service({ feeds: FEEDS.map((one) => (one.id === id ? { ...one, ...more } : one)) });

test("the address opens the feed: its regions in the order drawn, and what it asks for", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  await expect(back(page)).toHaveAttribute("href", "/app/feeds");
  await expect(title(page)).toHaveText(VENDOR_ONE);
  await expect(head(page).locator("h1 ~ span")).toHaveText(["primary", "enabled"]);
  await expect(head(page).locator("h1 ~ span").nth(1)).toHaveCSS("background-color", "rgb(18, 48, 31)");
  // An operator's key is given the whole address.
  await expect(head(page).locator("div > div").nth(1)).toHaveText(
    "https://research.vendor-one.example/feed/",
  );
  await expect(head(page).locator("p")).toHaveText(
    "The vendor's research team: campaign write-ups with endpoint detail.",
  );
  await expect(enabledSwitch(page)).toHaveAttribute("aria-checked", "true");
  await expect(enabledSwitch(page)).toHaveAccessibleName("Enabled");
  expect(
    await page
      .locator("main > *")
      .evaluateAll((parts) => parts.map((part) => part.getAttribute("aria-labelledby") ?? part.tagName)),
  ).toEqual(["A", "feed-name", "DIV", "feed-counts", "feed-articles"]);

  // Settings.
  await expect(settings(page).locator("h2")).toHaveText("Settings");
  await expect(autoSwitch(page)).toHaveAccessibleName("Confirm articles in scope automatically");
  await expect(autoSwitch(page)).toHaveAttribute("aria-checked", "true");
  await expect(autoSwitch(page)).toHaveText("On");
  await expect(settings(page).locator("#feed-auto + div")).toHaveText(
    "An article judged in scope with the confidence the service asks for (high, unless it is set lower) becomes a ready report with no human step. Everything else in scope waits in review.",
  );
  await expect(facts(settings(page))).toHaveText([
    "Read every60 minutes 1 hourChange",
    "First read judgedthe newest 5 older entries were skipped",
    "Added2026-08-12 09:30",
  ]);
  await expect(settings(page).getByRole("button", { name: "Delete feed" })).toBeVisible();

  // Reading.
  await expect(reading(page).locator("h2 + span")).toHaveText("ok");
  await expect(facts(reading(page))).toHaveText([
    "Last read2026-11-19 14:05 succeeded",
    "Failures in a row0 ",
    "Next read2026-11-19 15:05 picked up within five minutes of that",
  ]);

  // What it brought in, over the last four weeks.
  await expect(counts(page).locator("h2")).toHaveText("What this feed brought in");
  await expect(pressed(page, "Period counted")).toHaveText("Last 4 weeks");
  await expect(tiles(page)).toHaveText([
    "Articles184.5 a week",
    "Reports made129 confirmed automatically · 3 sent to review",
    "Report rate67%12 of 18 articles became a report",
    "Triage tokens321k27k for each report made",
  ]);
  await expect(counts(page).locator("figcaption")).toHaveText(
    "Articles a week, by what became of them",
  );
  await expect(counts(page).locator('[aria-label="Colours"] > span')).toHaveText([
    "report, confirmed automatically",
    "report, sent to review",
    "no report",
  ]);
  await expect(bars(page)).toHaveCount(13);
  await expect(bars(page).first()).toHaveAccessibleName(
    "Week of 24 Aug: 1 confirmed automatically, 0 sent to review, 2 with no report",
  );
  await expect(bars(page).last()).toHaveAccessibleName(
    "Week of 16 Nov: 3 confirmed automatically, 0 sent to review, 1 with no report",
  );
  // The nine weeks the period does not count are dimmed; the last four are not.
  await expect(bars(page).nth(8)).toHaveCSS("opacity", "0.4");
  await expect(bars(page).nth(9)).toHaveCSS("opacity", "1");
  // The axis ends at the largest week, six articles.
  await expect(counts(page).locator("figure div[aria-hidden=true]").first().locator("span")).toHaveText([
    "6",
    "3",
    "0",
  ]);
  await expect(counts(page).locator("figure > p")).toHaveText(
    'Each bar is the week that starts on that Monday; the week of 16 Nov is not over. The four weeks counted above are at full strength. "No report" is an article judged out of scope, one that is a report already, one that was skipped or still waits, or one whose judging failed.',
  );
  // A bar's measures are attributes of its drawing, never a style.
  expect(await main(page).locator("[style]").count()).toBe(0);
  await expect(bars(page).first().locator("path")).toHaveCount(2);

  // The feed, its thirteen weeks, the settings and the articles: once each.
  expect(feedReads(api).map((call) => call.params)).toEqual([{ feed_id: "1" }]);
  expect(statsReads(api).map((call) => call.query)).toEqual([{ weeks: ["13"], feed_id: ["1"] }]);
  expect(listReads(api)).toHaveLength(1);
  expect(itemReads(api).map((call) => call.query)).toEqual([{ feed_id: ["1"], limit: ["50"] }]);
  // The articles are followed as a list is: every 30 seconds while none
  // is being judged. Nothing else is asked for again.
  await page.clock.runFor(29_000);
  expect(itemReads(api)).toHaveLength(1);
  await page.clock.runFor(2_000);
  await expect.poll(() => itemReads(api).length).toBe(2);
  expect(feedReads(api)).toHaveLength(1);
  expect(statsReads(api)).toHaveLength(1);
  expect(writes(api)).toEqual([]);
});

test("the period counted changes the four numbers and what the chart dims, and asks for nothing", async ({
  page,
  api,
}) => {
  await open(page, api);
  await period(page, 13).click();
  await expect(page).toHaveURL(/\/app\/feeds\/1\?weeks=13$/);
  await expect(tiles(page)).toHaveText([
    "Articles554.2 a week",
    "Reports made3426 confirmed automatically · 8 sent to review",
    "Report rate62%34 of 55 articles became a report",
    "Triage tokens980k29k for each report made",
  ]);
  await expect(bars(page).first()).toHaveCSS("opacity", "1");
  await expect(counts(page).locator("figure > p")).toContainText(
    "All thirteen weeks are counted above.",
  );
  await page.goBack();
  await expect(pressed(page, "Period counted")).toHaveText("Last 4 weeks");
  await expect(bars(page).first()).toHaveCSS("opacity", "0.4");
  expect(statsReads(api)).toHaveLength(1);
});

test("a feed whose reads fail says why, and one that is disabled or was never read says so", async ({
  page,
  api,
}) => {
  const failing = withFeed(ID, {
    consecutive_failures: 3,
    last_polled_at: "2026-11-19T13:05:00Z",
    last_success_at: "2026-11-19T10:05:00Z",
    next_poll_at: "2026-11-19T14:05:00Z",
    last_error: "network: A network request failed.",
  });
  await open(page, api, { service: failing });
  await expect(reading(page).locator("h2 + span")).toHaveText("failing");
  await expect(reading(page).locator("h2 + span")).toHaveCSS("color", "rgb(255, 154, 143)");
  await expect(reading(page).locator("> div").nth(1).locator("span, p")).toHaveText([
    "network",
    "A network request failed.",
    "A failed read waits a full interval before the next. Nothing is lost: entries still in the feed are picked up when it answers again.",
  ]);
  await expect(facts(reading(page))).toHaveText([
    "Last read2026-11-19 13:05 failed",
    "Last success2026-11-19 10:05 ",
    "Failures in a row3 ",
    "Next read2026-11-19 14:05 ",
  ]);

  // Disabled: the chip, the notice, and no read planned.
  await open(page, api, { address: address(7) });
  await expect(title(page)).toHaveText("Sample Vendor Four advisories");
  await expect(head(page).locator("h1 ~ span")).toHaveText(["primary", "disabled"]);
  await expect(enabledSwitch(page)).toHaveAttribute("aria-checked", "false");
  await expect(enabledSwitch(page)).toHaveText("Disabled");
  await expect(notices(page)).toHaveText([
    "This feed is disabled. It is not read until it is enabled again; its articles and reports stay.",
  ]);
  await expect(reading(page).locator("h2 + span")).toHaveText("not read");
  await expect(facts(reading(page)).last()).toHaveText("Next readnone the feed is disabled");
  // It found nothing in the last four weeks.
  await expect(tiles(page).nth(2)).toHaveText("Report rate–no article was found");
  await expect(tiles(page).nth(3)).toHaveText("Triage tokens0no report was made");

  // Never read, and with no article at all.
  await open(page, api, { address: address(8) });
  await expect(reading(page).locator("h2 + span")).toHaveText("never read");
  await expect(facts(reading(page))).toHaveText([
    "Last readnone yet ",
    "Failures in a row0 ",
    "Next readat the next tick within five minutes",
  ]);
  await expect(bars(page).locator("path")).toHaveCount(0);
  await expect(articles(page).locator("p")).toHaveText([
    "Every entry the feed has shown, newest first, whatever became of it.",
    "The feed has shown no article yet.",
  ]);
});

test("an aggregator is not offered automatic confirmation, and a first read of nothing says so", async ({
  page,
  api,
}) => {
  await open(page, api, {
    service: withFeed(3, { backfill_limit: 0, poll_minutes: 1440 }),
    address: address(3),
  });
  await expect(head(page).locator("h1 ~ span")).toHaveText(["aggregator", "enabled"]);
  await expect(settings(page).getByRole("switch")).toHaveCount(0);
  await expect(settings(page).locator("#feed-auto + div")).toHaveText(
    "Not offered for an aggregator.",
  );
  await expect(facts(settings(page))).toHaveText([
    "Read every1,440 minutes 1 dayChange",
    "First read judgednothing only entries first seen on a later read are judged",
    "Added2026-08-12 09:30",
  ]);
});

for (const who of [READER, SUBMITTER]) {
  test(`a ${who.role} key sees the feed and its counts, the host for its address, and nothing that changes it`, async ({
    page,
    api,
  }) => {
    await open(page, api, { who, address: address(6) });
    await expect(title(page)).toHaveText(NEWS_WIRE);
    await expect(head(page).locator("div > div").nth(1)).toHaveText("wire.example");
    await expect(main(page)).not.toContainText("subscriber-secret");
    await expect(main(page).getByRole("switch")).toHaveCount(0);
    await expect(changeEvery(page)).toHaveCount(0);
    await expect(main(page).getByRole("button", { name: "Delete feed" })).toHaveCount(0);
    await expect(settings(page)).not.toContainText("Delete this feed");
    await expect(settings(page).locator("#feed-auto ~ div, #feed-auto + div").first()).toHaveText(
      "Not offered for an aggregator.",
    );
    await expect(reading(page).locator("h2 + span")).toHaveText("failing");
    await expect(tiles(page).first()).toHaveText("Articles4611.5 a week");
    await expect(bars(page)).toHaveCount(13);
    // The articles are an operator's: one line, and no request for them.
    await expect(articles(page).locator("p")).toHaveText(
      "The articles of a feed and the verdicts on them are shown to operator keys.",
    );
    await expect(articleRows(page)).toHaveCount(0);
    expect(itemReads(api)).toHaveLength(0);
    expect(writes(api)).toEqual([]);
  });
}

test("a feed that is not there says so, with the way to the feeds", async ({ page, api }) => {
  await signIn(page, api);
  answerFeeds(api);
  await page.goto(address(99));
  await expect(page.locator("main h1")).toHaveText("Feed 99 was not found");
  await expect(page.getByRole("link", { name: "All feeds" })).toHaveAttribute("href", "/app/feeds");
});

test("a feed that cannot be read yet: loading, then the whole page, tried again until it can", async ({
  page,
  api,
}) => {
  await page.clock.install({ time: new Date("2026-11-19T14:20:00Z") });
  await page.clock.pauseAt(new Date("2026-11-19T14:20:01Z"));
  await signIn(page, api);
  const service = answerFeeds(api);
  // Loading, then the service is down: the whole page, tried again.
  const gate = held<void>();
  let answer: () => unknown = down;
  api.answer("get", "/feeds/{feed_id}", async () => {
    await gate.promise;
    return answer() as never;
  });
  answerStats(api, service);
  await page.goto(address());
  await expect(page.locator("main [role=status]").first()).toHaveText("Loading…");
  gate.release();
  await expect(page.locator("main h1")).toHaveText("The page could not be loaded");
  answer = () => service.feed(ID);
  await until(page, async () => {
    await expect(title(page)).toHaveText(VENDOR_ONE, QUICK);
  });
});

test("counts that cannot be read leave the feed on the page under a notice, and come when they can", async ({
  page,
  api,
}) => {
  await page.clock.install({ time: new Date("2026-11-19T14:20:00Z") });
  await page.clock.pauseAt(new Date("2026-11-19T14:20:01Z"));
  await signIn(page, api);
  const service = answerFeeds(api);
  api.answer("get", "/feeds/stats", broken);
  await page.goto(address());
  await expect(title(page)).toHaveText(VENDOR_ONE);
  await expect(notices(page).first()).toContainText("The service could not answer.");
  await expect(tiles(page)).toHaveCount(0);
  api.answer("get", "/feeds/stats", () => service.stats(ID));
  await until(page, async () => {
    await expect(tiles(page)).toHaveCount(4, QUICK);
  });
  await expect(notices(page)).toHaveCount(0);
});

test("the tab seen again reads the feed and its counts again", async ({ page, api }) => {
  await open(page, api, { timed: true });
  await setVisible(page, false);
  await setVisible(page, true);
  await expect.poll(() => feedReads(api).length).toBe(2);
  await expect.poll(() => statsReads(api).length).toBe(2);
  // The settings are read once.
  expect(listReads(api)).toHaveLength(1);
});

test("the service's settings change what the page says of reading and of automatic confirmation", async ({
  page,
  api,
}) => {
  await open(page, api, {
    service: new Service({ intake: { feeds_enabled: false, auto_confirm: false, review_queue: false } }),
  });
  await expect(notices(page)).toHaveText([
    "Feed intake is switched off in the service's settings (FEEDS_ENABLED is false). No read of a feed is queued and no waiting article is handed out for judging until it is turned on. What was queued before, and \"Judge again\" and \"Make a report\" on a feed's page, is still done.",
  ]);
  // No read is promised while intake is off.
  await expect(facts(reading(page)).last()).toHaveText("Next readnone feed intake is switched off");
  await expect(settings(page).locator("#feed-auto + div")).toHaveText(
    "Automatic confirmation is switched off for all feeds in the service's settings (FEED_AUTO_CONFIRM is false), so every report this feed creates waits in the review queue. The review queue is switched off (FEED_REVIEW_QUEUE is false): an article in scope that is not confirmed automatically is left out.",
  );
});

test("markup in a feed's name, notes and failure is text", async ({ page, api }) => {
  await open(page, api, {
    service: withFeed(ID, {
      name: MARKUP,
      notes: MARKUP,
      consecutive_failures: 1,
      last_error: `network: ${MARKUP}`,
    }),
  });
  await expect(title(page)).toHaveText(MARKUP);
  await expect(head(page).locator("p")).toHaveText(MARKUP);
  await expect(reading(page).locator("p").first()).toHaveText(MARKUP);
  await expect(main(page).locator("img")).toHaveCount(0);
  await expect(main(page).locator("strong")).toHaveCount(0);
  await expect(main(page).locator('a[href^="javascript"]')).toHaveCount(0);
});
