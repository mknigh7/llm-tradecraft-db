// The look of the three feed pages against the canvas's Feeds, Feed and
// AddFeed artboards: a baseline for each
// state, and the computed values and measures that must hold. No
// reference picture exists for these artboards (the user's export is of
// Version 49), so a state is compared with its artboard's markup, and is
// pictured at the artboard's own width and height.
import {
  check,
  CHECKED,
  conflict,
  FAILED,
  FEEDS,
  ID,
  NAME_TAKEN,
  NEW_NAME,
  notAFeed,
  REJECTED,
  Service,
  SHOWN,
  stats,
} from "./data/feeds";
import { READER } from "./data/keys";
import { expect, test } from "./fixtures";
import {
  address,
  addLink,
  article,
  articleRows,
  bars,
  button,
  cells,
  changeEvery,
  chip,
  counts,
  deleteDialog,
  enabledSwitch,
  everyField,
  field,
  head,
  header,
  LIST,
  main,
  names,
  notices,
  open,
  openAdd,
  openList,
  period,
  reading,
  row,
  rows,
  settings,
  table,
  tiles,
  title,
  toggle,
} from "./support/feedsPage";
import { baseline, CANVAS, expectCanvasBasics, expectPrimary } from "./support/look";

const near = (value: number, wanted: number) => Math.abs(value - wanted) <= 1;
const FEEDS_SIZE = { width: 1440, height: 1240 };
const FEED_SIZE = { width: 1440, height: 2340 };
const ADD_SIZE = { width: 1440, height: 1560 };
const VENDOR_ONE = FEEDS[0]!.name;
const failing = () =>
  new Service({
    feeds: FEEDS.map((one) =>
      one.id === ID
        ? {
            ...one,
            consecutive_failures: 3,
            last_polled_at: "2026-11-19T13:05:00Z",
            last_success_at: "2026-11-19T10:05:00Z",
            next_poll_at: "2026-11-19T14:05:00Z",
            last_error: "network: A network request failed.",
          }
        : one,
    ),
  });

test("Feeds as drawn: its measures, its type and its colours", async ({ page, api }) => {
  await page.setViewportSize(FEEDS_SIZE);
  await openList(page, api);
  await expectCanvasBasics(page);
  // The content is 1280 wide, from 80; the heading is the artboards' 24px.
  const top = (await page.locator('main section[aria-label="Feeds"]').boundingBox())!;
  expect(near(top.x, 80)).toBe(true);
  expect(near(top.width, 1280)).toBe(true);
  await expect(title(page)).toHaveCSS("font-size", "24px");
  await expect(title(page)).toHaveCSS("font-weight", "600");
  await expectPrimary(addLink(page));
  await expect(addLink(page)).toHaveCSS("padding-left", "18px");
  // The filter: the chosen chip edged in the accent; the period's chosen button raised.
  await expect(chip(page, "Show", "All")).toHaveCSS("border-top-color", CANVAS.accent);
  await expect(chip(page, "Show", "All")).toHaveCSS("background-color", "rgb(30, 37, 48)");
  await expect(chip(page, "Show", "Failing")).toHaveCSS("border-top-color", "rgb(58, 67, 82)");
  expect(near((await chip(page, "Show", "All").boundingBox())!.height, CANVAS.control)).toBe(true);
  await expect(period(page, 4)).toHaveCSS("background-color", "rgb(43, 50, 61)");
  await expect(period(page, 13)).toHaveCSS("color", "rgb(169, 178, 191)");
  expect(near((await period(page, 4).boundingBox())!.height, 36)).toBe(true);
  // The table: its head in the small upper-case monospace, the name's link 44 high.
  const panel = (await table(page).locator("xpath=..").boundingBox())!;
  expect(near(panel.width, 1280)).toBe(true);
  const sorted = header(page, "Reports made").locator("button");
  await expect(sorted).toHaveCSS("font-size", "12px");
  await expect(sorted).toHaveCSS("text-transform", "uppercase");
  await expect(sorted).toHaveCSS("font-family", /JetBrains Mono/);
  await expect(sorted).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(header(page, "Feed").locator("button")).toHaveCSS("color", "rgb(169, 178, 191)");
  expect((await sorted.boundingBox())!.height).toBeGreaterThanOrEqual(CANVAS.control);
  expect(near((await names(page).first().boundingBox())!.height, CANVAS.control)).toBe(true);
  await expect(names(page).first()).toHaveCSS("font-weight", "600");
  await expect(names(page).first()).toHaveCSS("color", "rgb(242, 244, 247)");
  // A disabled feed's name is muted.
  await expect(row(page, "Sample Vendor Four advisories").locator("a")).toHaveCSS(
    "color",
    "rgb(169, 178, 191)",
  );
  // The bar's two colours, and the three chips of the reading.
  const bar = cells(row(page, VENDOR_ONE)).nth(2).locator("svg svg rect");
  await expect(bar.nth(0)).toHaveCSS("fill", "rgb(199, 127, 26)");
  await expect(bar.nth(1)).toHaveCSS("fill", "rgb(57, 135, 229)");
  expect(near((await cells(row(page, VENDOR_ONE)).nth(2).locator("svg").first().boundingBox())!.height, 12)).toBe(true);
  await expect(cells(row(page, VENDOR_ONE)).nth(6).locator("span").first()).toHaveCSS(
    "background-color",
    "rgb(18, 48, 31)",
  );
  await expect(cells(row(page, "Sample News Wire")).nth(6).locator("span").first()).toHaveCSS(
    "color",
    "rgb(255, 154, 143)",
  );
  // The switch: a green track when on, and tall enough to press.
  const on = toggle(row(page, VENDOR_ONE));
  expect((await on.boundingBox())!.height).toBeGreaterThanOrEqual(CANVAS.control);
  await expect(on.locator("span").first()).toHaveCSS("background-color", "rgb(127, 214, 168)");
  await expect(toggle(row(page, "Sample Vendor Four advisories")).locator("span").first()).toHaveCSS(
    "background-color",
    "rgb(58, 67, 82)",
  );
});

test("Feeds as drawn", async ({ page, api }, info) => {
  await page.setViewportSize(FEEDS_SIZE);
  await openList(page, api);
  await expect(rows(page)).toHaveCount(8);
  await baseline(page, info, "feeds-default");
});

test("Feeds while intake is off, as drawn", async ({ page, api }, info) => {
  await page.setViewportSize(FEEDS_SIZE);
  await openList(page, api, { service: new Service({ intake: { feeds_enabled: false } }) });
  await expect(notices(page).first()).toHaveCSS("border-top-color", "rgb(90, 69, 32)");
  await expect(notices(page).first()).toHaveCSS("color", "rgb(246, 189, 107)");
  await baseline(page, info, "feeds-intake-off");
});

test("the list's other states: thirteen weeks, a filter, an order, a feed switched, and a filter with none", async ({
  page,
  api,
}, info) => {
  await page.setViewportSize(FEEDS_SIZE);
  await openList(page, api);
  await period(page, 13).click();
  await expect(cells(row(page, VENDOR_ONE)).nth(1)).toHaveText("55");
  await page.mouse.move(0, 0);
  await baseline(page, info, "feeds-13-weeks");

  await openList(page, api, { address: `${LIST}?show=failing` });
  await expect(rows(page)).toHaveCount(1);
  await baseline(page, info, "feeds-failing");

  await openList(page, api, { address: `${LIST}?sort=name` });
  await expect(header(page, "Feed")).toHaveAttribute("aria-sort", "ascending");
  await baseline(page, info, "feeds-by-name");

  await openList(page, api);
  await toggle(row(page, VENDOR_ONE)).click();
  await expect(notices(page)).toHaveCount(1);
  await expect(notices(page).first()).toHaveCSS("border-top-color", "rgb(58, 67, 82)");
  await page.locator("main h1").click();
  await baseline(page, info, "feeds-switched-off");

  await openList(page, api, {
    service: new Service({ feeds: FEEDS.filter((one) => one.enabled) }),
    address: `${LIST}?show=disabled`,
  });
  await baseline(page, info, "feeds-none-disabled");
});

test("Feeds for a reader, with no feed, and after a feed was deleted", async ({ page, api }, info) => {
  await page.setViewportSize(FEEDS_SIZE);
  await openList(page, api, { who: READER });
  await baseline(page, info, "feeds-reader");
  await openList(page, api, {
    service: new Service({ feeds: [], weeks: { ...stats(), feeds: [] } }),
  });
  await baseline(page, info, "feeds-empty");

  await open(page, api);
  await button(settings(page), "Delete feed").click();
  await button(deleteDialog(page), "Delete feed").click();
  await expect(title(page)).toHaveText("Feeds");
  await expect(notices(page)).toHaveCount(1);
  await baseline(page, info, "feeds-deleted");
});

test("a feed as drawn: its measures, its type and its colours", async ({ page, api }) => {
  await page.setViewportSize(FEED_SIZE);
  await open(page, api, { address: `${address()}?item=${SHOWN}` });
  await expectCanvasBasics(page);
  const about = (await head(page).boundingBox())!;
  expect(near(about.x, 80)).toBe(true);
  expect(near(about.width, 1280)).toBe(true);
  await expect(title(page)).toHaveCSS("font-size", "24px");
  await expect(head(page).locator("h1 ~ span").first()).toHaveCSS("background-color", "rgb(30, 37, 48)");
  await expect(head(page).locator("div > div").nth(1)).toHaveCSS("font-family", /JetBrains Mono/);
  await expect(head(page).locator("p")).toHaveCSS("color", "rgb(201, 209, 219)");
  // The framed switch at the right edge.
  const framed = (await enabledSwitch(page).boundingBox())!;
  expect(near(framed.x + framed.width, 1360)).toBe(true);
  expect(framed.height).toBeGreaterThanOrEqual(CANVAS.control);
  await expect(enabledSwitch(page)).toHaveCSS("border-top-color", "rgb(58, 67, 82)");
  // The two panels: equal, 20px apart.
  const left = (await settings(page).boundingBox())!;
  const right = (await reading(page).boundingBox())!;
  expect(near(left.width, right.width)).toBe(true);
  expect(near(right.x - (left.x + left.width), 20)).toBe(true);
  await expect(settings(page).locator("h2")).toHaveCSS("text-transform", "uppercase");
  await expect(settings(page).locator("h2")).toHaveCSS("font-size", "12px");
  await expect(changeEvery(page)).toHaveCSS("color", CANVAS.accent);
  expect((await changeEvery(page).boundingBox())!.height).toBeGreaterThanOrEqual(CANVAS.control);
  await expect(button(settings(page), "Delete feed")).toHaveCSS("color", "rgb(255, 154, 143)");
  await expect(button(settings(page), "Delete feed")).toHaveCSS("border-top-color", "rgb(255, 154, 143)");
  await expect(settings(page).locator("dl dt").first()).toHaveCSS("color", "rgb(169, 178, 191)");
  expect(near((await settings(page).locator("dl dt").first().boundingBox())!.width, 150)).toBe(true);
  // The four numbers: equal boxes, the value 28px.
  const boxes = await Promise.all([0, 1, 2, 3].map((index) => tiles(page).nth(index).boundingBox()));
  expect(boxes.every((box) => near(box!.width, boxes[0]!.width))).toBe(true);
  await expect(tiles(page).first().locator("dd").first()).toHaveCSS("font-size", "28px");
  await expect(counts(page).locator("h2")).toHaveCSS("font-size", "18px");
  // The chart: thirteen bars 28 wide in a plot 160 high, in the three colours.
  const first = (await bars(page).first().locator("svg").boundingBox())!;
  expect(near(first.width, 28)).toBe(true);
  expect(near(first.height, 160)).toBe(true);
  const colours = await bars(page)
    .nth(9)
    .locator("path")
    .evaluateAll((paths) => paths.map((path) => getComputedStyle(path).fill));
  expect(colours).toEqual(["rgb(57, 135, 229)", "rgb(199, 127, 26)", "rgb(107, 118, 134)"]);
  // The articles: the chosen row edged in the accent, the article beside the list.
  const chosen = articleRows(page).filter({ hasText: "Credential theft campaign" });
  await expect(chosen).toHaveCSS("border-left-color", CANVAS.accent);
  await expect(chosen).toHaveCSS("background-color", "rgb(27, 33, 43)");
  expect((await chosen.boundingBox())!.height).toBeGreaterThanOrEqual(64);
  const list = (await articleRows(page).first().boundingBox())!;
  const beside = (await article(page).boundingBox())!;
  expect(near(beside.x - (list.x + list.width), 25)).toBe(true);
  expect(near(beside.x + beside.width, 1360)).toBe(true);
  await expect(article(page).locator("h3")).toHaveCSS("font-size", "18px");
  await expect(article(page).locator("h3 + span")).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(article(page).getByRole("link", { name: "Review the text" })).toHaveCSS(
    "color",
    CANVAS.accent,
  );
});

test("a feed as drawn", async ({ page, api }, info) => {
  await page.setViewportSize(FEED_SIZE);
  await open(page, api, { address: `${address()}?item=${SHOWN}` });
  await expect(article(page).locator("h3")).toHaveText("Credential theft campaign against help desks");
  await baseline(page, info, "feed-default");
});

test("a feed as it opens: the newest article is the one shown", async ({ page, api }, info) => {
  // The artboard starts on one of its samples; the page has no such
  // choice to make, and shows the first listed.
  await page.setViewportSize(FEED_SIZE);
  await open(page, api);
  await expect(article(page).locator("h3 + span")).toHaveText("waiting");
  await baseline(page, info, "feed-landing");
});

test("a feed whose reads fail, as drawn", async ({ page, api }, info) => {
  await page.setViewportSize(FEED_SIZE);
  await open(page, api, { service: failing(), address: `${address()}?item=${SHOWN}` });
  await expect(reading(page).locator("h2 + span")).toHaveCSS("background-color", "rgb(45, 22, 20)");
  await baseline(page, info, "feed-failing");
});

test("the interval being changed, refused and saved, as drawn", async ({ page, api }, info) => {
  await page.setViewportSize(FEED_SIZE);
  await open(page, api, { address: `${address()}?item=${SHOWN}` });
  await changeEvery(page).click();
  await expect(everyField(page)).toBeFocused();
  expect(near((await everyField(page).boundingBox())!.width, 110)).toBe(true);
  await expectPrimary(button(settings(page), "Save"));
  // The focus is moved off the field, as an artboard is pictured.
  await button(settings(page), "Cancel").focus();
  await baseline(page, info, "feed-interval");

  await everyField(page).fill("0");
  await button(settings(page), "Save").click();
  await expect(settings(page).locator("[role=alert]")).toHaveCSS("color", "rgb(255, 154, 143)");
  await button(settings(page), "Cancel").focus();
  await baseline(page, info, "feed-interval-refused");

  await everyField(page).fill("30");
  await button(settings(page), "Save").click();
  await expect(settings(page).locator("[role=status]")).toBeVisible();
  await page.locator("main h1").click();
  await baseline(page, info, "feed-interval-saved");
});

test("'Delete this feed?' as drawn, and for a disabled feed", async ({ page, api }, info) => {
  await page.setViewportSize(FEED_SIZE);
  await open(page, api, { address: `${address()}?item=${SHOWN}` });
  await button(settings(page), "Delete feed").click();
  const box = deleteDialog(page);
  await expect(box).toBeVisible();
  expect(near((await box.boundingBox())!.width, 560)).toBe(true);
  await expect(box.locator("p").nth(1)).toHaveCSS("background-color", CANVAS.page);
  await expect(button(box, "Delete feed")).toHaveCSS("color", "rgb(255, 154, 143)");
  await button(box, "Keep the feed").focus();
  await baseline(page, info, "feed-delete");
  await button(box, "Disable instead").click();
  await expect(box).toHaveCount(0);
  await expect(notices(page)).toHaveCount(1);
  await page.locator("main h1").click();
  await baseline(page, info, "feed-disabled");
});

test("a feed's other states: thirteen weeks, an article left out, one that failed, a filter with none", async ({
  page,
  api,
}, info) => {
  await page.setViewportSize(FEED_SIZE);
  await open(page, api, { address: `${address()}?item=${REJECTED}&weeks=13` });
  await expect(bars(page).first()).toHaveCSS("opacity", "1");
  await expectPrimary(button(article(page), "Make a report"));
  await baseline(page, info, "feed-13-weeks-out-of-scope");

  await open(page, api, { address: `${address()}?item=${FAILED}&show=failed` });
  await expect(article(page).locator('section[aria-labelledby="feed-item-failure"] span')).toHaveCSS(
    "background-color",
    "rgb(45, 22, 20)",
  );
  await baseline(page, info, "feed-article-failed");

  await button(article(page), "Judge again").click();
  await expect(article(page).locator("h3 + span")).toHaveText("being judged");
  await page.locator("main h1").click();
  await baseline(page, info, "feed-article-being-judged");

  await open(page, api, {
    service: new Service({ items: [] }),
    address: address(),
  });
  await expect(main(page).locator("article")).toHaveCount(0);
  await baseline(page, info, "feed-no-articles");
});

test("a feed for a reader, and an aggregator's", async ({ page, api }, info) => {
  await page.setViewportSize(FEED_SIZE);
  await open(page, api, { who: READER });
  await expect(main(page).getByRole("switch")).toHaveCount(0);
  await baseline(page, info, "feed-reader");
  await open(page, api, { address: address(3) });
  await expect(settings(page).getByRole("switch")).toHaveCount(0);
  await baseline(page, info, "feed-aggregator");
});

test("Add a feed as drawn: its measures, its type and its colours", async ({ page, api }) => {
  await page.setViewportSize(ADD_SIZE);
  await openAdd(page, api);
  await expectCanvasBasics(page);
  // The column is 920 wide, in the middle.
  const column = (await page.locator("main section").first().boundingBox())!;
  expect(near(column.width, 920)).toBe(true);
  expect(near(column.x, 260)).toBe(true);
  await expect(title(page)).toHaveCSS("font-size", "24px");
  const url = field(page, "Feed address");
  expect(near((await url.boundingBox())!.height, 52)).toBe(true);
  await expect(url).toHaveCSS("font-size", "16px");
  await expect(url).toHaveCSS("background-color", CANVAS.page);
  await expectPrimary(button(page, "Check feed"));
  expect(near((await button(page, "Check feed").boundingBox())!.height, 52)).toBe(true);
  await url.fill(CHECKED);
  await button(page, "Check feed").click();
  await expect(page.locator("main [role=status]").first().locator("span").first()).toHaveCSS(
    "background-color",
    "rgb(18, 48, 31)",
  );
  await expect(button(page, "Check again")).toHaveCSS("border-top-color", "rgb(58, 67, 82)");
  const form = page.locator("main section").nth(1);
  expect(near((await field(form, "Name").boundingBox())!.height, CANVAS.control)).toBe(true);
  expect(near((await field(form, "Read every").boundingBox())!.width, 110)).toBe(true);
  await expectPrimary(button(form, "Add feed"));
  await expect(button(form, "Add feed")).toHaveCSS("padding-left", "22px");
  const primary = form.locator("label", { hasText: "The publisher's own research." });
  await expect(primary).toHaveCSS("border-top-color", CANVAS.accent);
  await expect(primary).toHaveCSS("background-color", "rgb(27, 33, 43)");
  await expect(form.locator("h2")).toHaveCSS("font-size", "16px");
  await expect(page.locator("main ol > li").first()).toHaveCSS("border-top-color", "rgb(136, 146, 160)");
});

test("Add a feed: empty, not a feed, checked and added, as drawn", async ({ page, api }, info) => {
  await page.setViewportSize(ADD_SIZE);
  const service = await openAdd(page, api);
  await baseline(page, info, "add-feed-empty");

  service.checked = notAFeed();
  await field(page, "Feed address").fill("https://vendor-six.example/blog");
  await button(page, "Check feed").click();
  await expect(page.locator("main [role=alert]")).toBeVisible();
  await page.locator("main h1").click();
  await baseline(page, info, "add-feed-not-a-feed");

  service.checked = check();
  await field(page, "Feed address").fill(CHECKED);
  await button(page, "Check feed").click();
  const form = page.locator("main section").nth(1);
  await field(form, "Name").fill(NEW_NAME);
  await page.locator("main h1").click();
  await baseline(page, info, "add-feed-checked");

  await button(form, "Add feed").click();
  await expect(page.locator('main section[aria-label="Feed added"]')).toHaveCSS(
    "border-left-color",
    "rgb(143, 192, 255)",
  );
  await expectPrimary(page.getByRole("link", { name: "Go to feeds" }));
  await page.locator("main h1").click();
  await baseline(page, info, "add-feed-added");
});

test("Add a feed: an aggregator chosen, a name refused, an empty feed, and intake off", async ({
  page,
  api,
}, info) => {
  await page.setViewportSize(ADD_SIZE);
  const service = await openAdd(page, api, { service: new Service({ intake: { feeds_enabled: false } }) });
  await field(page, "Feed address").fill(CHECKED);
  await button(page, "Check feed").click();
  const form = page.locator("main section").nth(1);
  await form.getByRole("radio", { name: /^Aggregator/ }).check();
  await field(form, "Name").fill(VENDOR_ONE);
  api.answer("post", "/feeds", () => conflict(NAME_TAKEN, "body.name"));
  await button(form, "Add feed").click();
  await expect(form.locator("[role=alert]")).toHaveText([NAME_TAKEN]);
  await page.locator("main h1").click();
  await baseline(page, info, "add-feed-aggregator-name-refused");

  service.checked = check({
    entries: 0,
    dated: 0,
    oldest_published_at: null,
    newest_published_at: null,
    newest: [],
  });
  await button(page, "Check again").click();
  await expect(page.locator("main section")).toHaveCount(2);
  await page.locator("main h1").click();
  await baseline(page, info, "add-feed-empty-feed");
});
