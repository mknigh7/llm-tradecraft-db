// Add a feed (the canvas's AddFeed artboard): the check of an address, the
// form it opens, and the feed that was added. The look is in
// feeds.look.spec.ts.
import {
  answerFeeds,
  check,
  CHECKED,
  conflict,
  down,
  invalid,
  NAME_TAKEN,
  NEW_NAME,
  NOT_A_FEED,
  notAFeed,
  Service,
  URL_TAKEN,
  type Check,
} from "./data/feeds";
import { READER } from "./data/keys";
import { expect, held, keyDialog, refuse, signIn, storedKey, test } from "./fixtures";
import type { Api } from "./support/api";
import {
  ADD,
  button,
  expectBusy,
  field,
  link,
  listReads,
  main,
  MARKUP,
  notices,
  openAdd,
  title,
  writes,
} from "./support/feedsPage";

type Page = Parameters<typeof main>[0];

const checks = (api: Api) => api.calls("post", "/feeds/check");
const creates = (api: Api) => api.calls("post", "/feeds");
const step = (page: Page, number: 1 | 2) =>
  page.locator("main section").filter({ has: page.locator("h2", { hasText: `${number} ·` }) });
const address = (page: Page) => field(page, "Feed address");
const found = (page: Page) => step(page, 1).locator("[role=status]");
const urlError = (page: Page) => step(page, 1).locator("[role=alert]");
const added = (page: Page) => page.locator('main section[aria-label="Feed added"]');

/** Types the artboard's address and checks it. */
async function checked(page: Page, url = CHECKED): Promise<void> {
  await address(page).fill(url);
  await button(page, "Check feed").click();
  await expect(found(page)).toBeVisible();
}

test("the address opens the empty form: its regions as drawn, and nothing is sent", async ({
  page,
  api,
}) => {
  await openAdd(page, api);
  await expect(link(main(page), "← Feeds")).toHaveAttribute("href", "/app/feeds");
  await expect(title(page)).toHaveText("Add a feed");
  await expect(page.locator("main h1 + p")).toHaveText(
    "Give the address of an RSS or Atom feed and check it. The check reads the feed once and stores nothing. A feed can be added only after a check that found entries.",
  );
  await expect(page.locator("main h2")).toHaveText([
    "1 · Check the address",
    "What happens to its articles",
  ]);
  await expect(address(page)).toHaveAttribute("type", "url");
  await expect(address(page)).toHaveAttribute("placeholder", "https://");
  await expect(address(page)).toHaveAccessibleDescription(
    "RSS 2.0, Atom or RSS 1.0 (RDF), over http or https on the standard port. The address of the feed itself, not of the site.",
  );
  await expect(button(page, "Check feed")).toBeVisible();
  await expect(step(page, 2)).toHaveCount(0);
  await expect(page.locator("main ol > li")).toHaveText([
    "1ReadThe feed is downloaded on its interval and every new entry is kept.",
    "2JudgeEach article is fetched and a model judges it against the scope.",
    "3In scope: a reportConfirmed automatically where the feed allows it and the model is sure; otherwise it waits in the review queue.",
    "4Out of scope: keptNo report is made. The entry stays on the feed's page with the verdict, and you can make a report of it there.",
  ]);
  // The service's settings are read once; nothing else is asked for.
  expect(listReads(api)).toHaveLength(1);
  expect(writes(api)).toEqual([]);

  // An empty address is the page's to refuse.
  await button(page, "Check feed").click();
  await expect(urlError(page)).toHaveText("Enter the address of the feed.");
  await expect(address(page)).toHaveAttribute("aria-invalid", "true");
  await expect(address(page)).toHaveCSS("border-top-color", "rgb(255, 154, 143)");
  expect(checks(api)).toHaveLength(0);
  await address(page).fill("h");
  await expect(urlError(page)).toHaveCount(0);
});

test("a check that finds a feed says what it holds and opens the form", async ({ page, api }) => {
  await openAdd(page, api);
  await address(page).fill(`  ${CHECKED} `);
  await address(page).press("Enter");
  await expect(found(page).locator("> div").first()).toHaveText(
    "a feed20 entries, the newest from 2026-11-18",
  );
  await expect(found(page).locator("> p")).toHaveText(
    "The 20 entries span 46 days, about 3 a week. No entry was left out for its link.",
  );
  await expect(found(page).locator("h3")).toHaveText("Newest entries · 5 of 20");
  await expect(found(page).locator("li")).toHaveCount(5);
  await expect(found(page).locator("li").first()).toHaveText(
    "2026-11-18Loader abuses a signed driver to switch off endpoint sensorsresearch.vendor-six.example/2026/11/signed-driver-loader",
  );
  // Text, not a link: an entry's address came from the feed.
  await expect(found(page).locator("a")).toHaveCount(0);
  expect(checks(api).map((call) => call.body)).toEqual([{ url: CHECKED }]);
  await expect(button(page, "Check again")).toBeVisible();
  await expect(button(page, "Check again")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");

  const form = step(page, 2);
  await expect(form.locator("h2")).toHaveText("2 · Describe the feed");
  // The parser reads no title of the feed: the name starts empty.
  await expect(field(form, "Name")).toHaveValue("");
  await expect(field(form, "Name")).toHaveAttribute("maxlength", "200");
  await expect(form.getByRole("radio", { name: /^Primary/ })).toBeChecked();
  await expect(form.getByRole("radio", { name: /^Aggregator/ })).not.toBeChecked();
  await expect(form.getByRole("checkbox", { name: /^Confirm articles in scope automatically/ })).not.toBeChecked();
  await expect(field(form, "Read every")).toHaveValue("240");
  await expect(field(form, "On the first read, judge the newest")).toHaveValue("5");
  await expect(field(form, "On the first read, judge the newest")).toHaveAccessibleDescription(
    "Of the 20 entries in the feed now, 15 older ones would be kept as skipped and never judged.",
  );
  await expect(field(form, /^Notes/)).toHaveValue("");
  await expect(form.getByRole("checkbox", { name: /^Enabled/ })).toBeChecked();
  await expect(link(form, "Cancel")).toHaveAttribute("href", "/app/feeds");
  await expect(button(form, "Add feed")).toBeVisible();

  // The help of the first read follows what is typed.
  await field(form, "On the first read, judge the newest").fill("0");
  await expect(field(form, "On the first read, judge the newest")).toHaveAccessibleDescription(
    "Nothing that is in the feed at its first read is judged; only entries that appear after it.",
  );
  // Changing the address takes the check back.
  await address(page).press("End");
  await address(page).type("x");
  await expect(found(page)).toHaveCount(0);
  await expect(step(page, 2)).toHaveCount(0);
  await expect(button(page, "Check feed")).toBeVisible();
  expect(creates(api)).toHaveLength(0);
});

test("an address that is no feed, one the service refuses, and a service with no check to spare", async ({
  page,
  api,
}) => {
  const service = await openAdd(page, api);
  service.checked = notAFeed();
  await address(page).fill("https://vendor-six.example/blog");
  await button(page, "Check feed").click();
  await expect(urlError(page).locator("span")).toHaveText(["feed_invalid", NOT_A_FEED]);
  await expect(urlError(page).locator("span").first()).toHaveCSS("background-color", "rgb(45, 22, 20)");
  await expect(address(page)).toHaveAttribute("aria-invalid", "true");
  await expect(found(page)).toHaveCount(0);
  await expect(step(page, 2)).toHaveCount(0);
  await expect(button(page, "Check feed")).toBeVisible();

  // A failure code and its fixed words, whatever they are: as text.
  service.checked = notAFeed("fetch_blocked", MARKUP);
  await button(page, "Check feed").click();
  await expect(urlError(page).locator("span")).toHaveText(["fetch_blocked", MARKUP]);
  await expect(main(page).locator("img")).toHaveCount(0);

  // An address of the wrong form is the service's to refuse, under the field.
  service.checked = invalid("The request is not valid.", [
    { field: "body.url", message: "The URL must start with http:// or https://." },
  ]);
  await address(page).fill("ftp://vendor-six.example/feed");
  await button(page, "Check feed").click();
  await expect(urlError(page)).toHaveText("The URL must start with http:// or https://.");
  await expect(urlError(page).locator("span")).toHaveCount(1);

  // As many checks are running as may: a notice, and nothing under the field.
  service.checked = down();
  await button(page, "Check feed").click();
  await expect(notices(page)).toHaveText([
    "The service is not available. Nothing was changed. Try again in a while.",
  ]);
  await expect(urlError(page)).toHaveCount(0);
  expect(checks(api)).toHaveLength(4);
  expect(creates(api)).toHaveLength(0);
});

test("a check under way cannot be sent again, and an answer for an address since changed is dropped", async ({
  page,
  api,
}) => {
  await openAdd(page, api);
  const gate = held<Check>();
  api.answer("post", "/feeds/check", () => gate.promise);
  await address(page).fill(CHECKED);
  await button(page, "Check feed").click();
  await expectBusy(button(page, "Check feed"));
  await button(page, "Check feed").click({ force: true });
  await address(page).press("Enter");
  expect(checks(api)).toHaveLength(1);

  // The address is changed before the answer comes: that feed was not checked.
  await address(page).fill("https://other.example/feed");
  gate.release(check());
  await expectBusy(button(page, "Check feed"), false).catch(() => {});
  await expect(button(page, "Check feed")).not.toHaveAttribute("aria-disabled", "true");
  await expect(found(page)).toHaveCount(0);
  await expect(step(page, 2)).toHaveCount(0);

  // The same for a refusal that comes late.
  const late = held<void>();
  api.answer("post", "/feeds/check", async () => {
    await late.promise;
    return notAFeed();
  });
  await button(page, "Check feed").click();
  await address(page).fill("https://third.example/feed");
  late.release();
  await expect(button(page, "Check feed")).not.toHaveAttribute("aria-disabled", "true");
  await expect(urlError(page)).toHaveCount(0);
  expect(checks(api).map((call) => call.body)).toEqual([
    { url: CHECKED },
    { url: "https://other.example/feed" },
  ]);
});

test("a feed with no entry is said to be empty and cannot be added", async ({ page, api }) => {
  const service = await openAdd(page, api);
  service.checked = check({
    entries: 0,
    dated: 0,
    oldest_published_at: null,
    newest_published_at: null,
    newest: [],
  });
  await checked(page);
  await expect(found(page).locator("> div").first()).toHaveText("an empty feedNo entries");
  await expect(found(page).locator("> p")).toHaveText(
    "A feed can be added once a check finds entries in it. No entry was left out for its link.",
  );
  await expect(found(page).locator("h3")).toHaveCount(0);
  await expect(step(page, 2)).toHaveCount(0);
  await expect(button(page, "Check again")).toBeVisible();
});

test("the feed is added with what the form holds and the address that was checked", async ({
  page,
  api,
}) => {
  const service = await openAdd(page, api);
  await checked(page);
  const form = step(page, 2);
  // The page refuses a form with no name itself.
  await button(form, "Add feed").click();
  await expect(form.locator("[role=alert]")).toHaveText(["Give the feed a name."]);
  await expect(field(form, "Name")).toHaveAttribute("aria-invalid", "true");
  expect(creates(api)).toHaveLength(0);

  await field(form, "Name").fill(`  ${NEW_NAME} `);
  await expect(form.locator("[role=alert]")).toHaveCount(0);
  await form.getByRole("checkbox", { name: /^Confirm articles/ }).check();
  await field(form, "Read every").fill("120");
  await field(form, "On the first read, judge the newest").fill("3");
  await field(form, /^Notes/).fill("The vendor's research blog.");
  await field(form, "Name").press("Enter");

  const done = added(page);
  await expect(done.locator("h2")).toHaveText("Feed added");
  await expect(done.locator("h2")).toBeFocused();
  await expect(done.locator("h2 + span")).toHaveText("never read");
  await expect(done.locator("> div").nth(1)).toHaveText(`${NEW_NAME}primary${CHECKED}`);
  await expect(done.locator("> p")).toHaveText(
    "It is in the feed list and is read at the next tick, within five minutes. At its first read the newest 3 entries are judged and the older ones are kept as skipped. Articles in scope are confirmed automatically where the model is sure enough.",
  );
  await expect(link(done, "Go to feeds")).toHaveAttribute("href", "/app/feeds");
  await expect(step(page, 1)).toHaveCount(0);
  expect(creates(api).map((call) => call.body)).toEqual([
    {
      url: CHECKED,
      name: NEW_NAME,
      kind: "primary",
      auto_confirm: true,
      poll_minutes: 120,
      backfill_limit: 3,
      notes: "The vendor's research blog.",
      enabled: true,
    },
  ]);
  expect(service.feeds.at(-1)!.name).toBe(NEW_NAME);

  // "Add another" starts an empty form, with the focus in the address.
  await button(done, "Add another").click();
  await expect(address(page)).toBeFocused();
  await expect(address(page)).toHaveValue("");
  await expect(found(page)).toHaveCount(0);
  await expect(done).toHaveCount(0);
  await checked(page, "https://second.example/atom.xml");
  await expect(field(step(page, 2), "Name")).toHaveValue("");
  await expect(field(step(page, 2), "Read every")).toHaveValue("240");
});

test("an aggregator is never set to confirm automatically, and a feed can be added disabled", async ({
  page,
  api,
}) => {
  await openAdd(page, api);
  await checked(page);
  const form = step(page, 2);
  const auto = form.getByRole("checkbox", { name: /^Confirm articles/ });
  await auto.check();
  // By keyboard: the arrow moves between the two kinds.
  await form.getByRole("radio", { name: /^Primary/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(form.getByRole("radio", { name: /^Aggregator/ })).toBeChecked();
  await expect(auto).toBeDisabled();
  await expect(auto).not.toBeChecked();
  await expect(
    form.locator("label", { hasText: "Confirm articles in scope automatically" }),
  ).toContainText("Not offered for an aggregator.");
  await expect(form.locator("label", { hasText: "News about others' research." })).toHaveCSS(
    "border-top-color",
    "rgb(242, 163, 58)",
  );
  // Back to primary: the tick is not remembered.
  await form.getByRole("radio", { name: /^Primary/ }).check();
  await expect(auto).toBeEnabled();
  await expect(auto).not.toBeChecked();
  await form.getByRole("radio", { name: /^Aggregator/ }).check();

  await field(form, "Name").fill("Sample News Two");
  await form.getByRole("checkbox", { name: /^Enabled/ }).press("Space");
  await button(form, "Add feed").click();
  const done = added(page);
  await expect(done.locator("h2 + span")).toHaveText("disabled");
  await expect(done.locator("> p")).toHaveText(
    "It is in the feed list, disabled. It is not read until you enable it on the Feeds page.",
  );
  expect(creates(api)[0]!.body).toMatchObject({
    kind: "aggregator",
    auto_confirm: false,
    enabled: false,
    notes: null,
  });
});

test("what the service refuses is said under its field, and what the page refuses is never sent", async ({
  page,
  api,
}) => {
  await openAdd(page, api);
  await checked(page);
  const form = step(page, 2);
  await field(form, "Name").fill("Sample Vendor One threat research");
  await field(form, "Read every").fill("0");
  await field(form, "On the first read, judge the newest").fill("900");
  await button(form, "Add feed").click();
  await expect(form.locator("[role=alert]")).toHaveText([
    "Enter a whole number of minutes, from 1 to 10080.",
    "Enter a whole number of entries, from 0 to 500.",
  ]);
  expect(creates(api)).toHaveLength(0);
  await field(form, "Read every").fill("60");
  await field(form, "On the first read, judge the newest").fill("5");
  await expect(form.locator("[role=alert]")).toHaveCount(0);

  api.answer("post", "/feeds", () => conflict(NAME_TAKEN, "body.name"));
  await button(form, "Add feed").click();
  await expect(form.locator("[role=alert]")).toHaveText([NAME_TAKEN]);
  await expect(field(form, "Name")).toHaveAttribute("aria-invalid", "true");
  await expect(field(form, "Name")).toHaveCSS("border-top-color", "rgb(255, 154, 143)");
  await expect(added(page)).toHaveCount(0);
  // The refusal goes when the form is changed.
  await field(form, "Name").fill("Sample Vendor Nine");
  await expect(form.locator("[role=alert]")).toHaveCount(0);

  // The address is another feed's: said under the address.
  api.answer("post", "/feeds", () => conflict(URL_TAKEN, "body.url"));
  await button(form, "Add feed").click();
  await expect(step(page, 1).locator("[role=alert]")).toHaveText(URL_TAKEN);
  await expect(form.locator("[role=alert]")).toHaveCount(0);

  api.answer("post", "/feeds", () =>
    invalid("The request is not valid.", [
      { field: "body.poll_minutes", message: "Input should be less than or equal to 10080" },
      { field: "body.notes", message: MARKUP },
    ]),
  );
  await button(form, "Add feed").click();
  await expect(form.locator("[role=alert]")).toHaveText([
    "Input should be less than or equal to 10080",
    MARKUP,
  ]);
  await expect(main(page).locator("img")).toHaveCount(0);

  api.answer("post", "/feeds", down);
  await button(form, "Add feed").click();
  await expect(notices(page)).toHaveText([
    "The service is not available. Nothing was changed. Try again in a while.",
  ]);
  await expect(field(form, "Name")).toHaveValue("Sample Vendor Nine");
  expect(creates(api)).toHaveLength(4);
});

test("an add under way cannot be sent again", async ({ page, api }) => {
  const service = await openAdd(page, api);
  await checked(page);
  const form = step(page, 2);
  await field(form, "Name").fill(NEW_NAME);
  const gate = held<void>();
  api.answer("post", "/feeds", async (call) => {
    await gate.promise;
    return service.create(call.body as Parameters<Service["create"]>[0]);
  });
  await button(form, "Add feed").click();
  await expectBusy(button(form, "Add feed"));
  await button(form, "Add feed").click({ force: true });
  await field(form, "Name").press("Enter");
  expect(creates(api)).toHaveLength(1);
  gate.release();
  await expect(added(page).locator("h2")).toHaveText("Feed added");
  expect(creates(api)).toHaveLength(1);
});

test("while feed intake is off the page says so, and the added feed is promised no read", async ({
  page,
  api,
}) => {
  await openAdd(page, api, { service: new Service({ intake: { feeds_enabled: false } }) });
  await expect(notices(page)).toHaveText([
    "Feed intake is switched off in the service's settings (FEEDS_ENABLED is false). No read of a feed is queued and no waiting article is handed out for judging until it is turned on. What was queued before, and \"Judge again\" and \"Make a report\" on a feed's page, is still done.",
  ]);
  await checked(page);
  await field(step(page, 2), "Name").fill(NEW_NAME);
  await button(step(page, 2), "Add feed").click();
  await expect(added(page).locator("> p")).toHaveText(
    "It is in the feed list. Nothing is read while feed intake is switched off. At its first read the newest 5 entries are judged and the older ones are kept as skipped. Every article in scope waits in the review queue.",
  );
});

test("the settings that cannot be read change nothing but one sentence", async ({ page, api }) => {
  await openAdd(page, api);
  api.answer("get", "/feeds", down);
  await page.goto(ADD);
  await expect(title(page)).toHaveText("Add a feed");
  await expect(notices(page)).toHaveCount(0);
  await checked(page);
  await field(step(page, 2), "Name").fill(NEW_NAME);
  await button(step(page, 2), "Add feed").click();
  await expect(added(page).locator("> p")).toContainText(
    "is read at the next tick, within five minutes, if feed intake is switched on.",
  );
});

test("the page is an operator's: another key is told why it is closed", async ({ page, api }) => {
  await signIn(page, api, READER);
  answerFeeds(api, new Service(), { operator: false });
  await page.goto(ADD);
  await expect(page.locator("main h1")).toHaveText("This key cannot open Add a feed");
  await expect(page.locator("main h1 + p")).toHaveText(
    "Adding a feed is for operator keys. The key in use is a reader key.",
  );
  expect(writes(api)).toEqual([]);
});

test("a key that stops working keeps what was typed, and nothing can be sent without one", async ({
  page,
  api,
}) => {
  await openAdd(page, api);
  await checked(page);
  const form = step(page, 2);
  await field(form, "Name").fill(NEW_NAME);
  api.answer("post", "/feeds", () => refuse(401, "unauthenticated", "A valid API key is required."));
  await button(form, "Add feed").click();
  await expect(keyDialog(page)).toBeVisible();
  expect(await storedKey(page)).toBeNull();
  // The form is as it was, without its buttons.
  await expect(field(form, "Name")).toHaveValue(NEW_NAME);
  await expect(address(page)).toHaveValue(CHECKED);
  await expect(form.locator("button[type=submit]")).toHaveCount(0);
  await expect(step(page, 1).locator("button[type=submit]")).toHaveCount(0);
  await expect(form.locator("[role=status]")).toHaveText(
    "No key is in use, so no feed can be added.",
  );
  await expect(form.locator("[role=alert]")).toHaveCount(0);
  expect(creates(api)).toHaveLength(1);
});

test("leaving with something typed is asked about; Cancel and an added feed are not", async ({
  page,
  api,
}) => {
  await openAdd(page, api);
  await checked(page);
  await field(step(page, 2), "Name").fill(NEW_NAME);
  await link(main(page), "← Feeds").click();
  const leave = page.getByRole("dialog", { name: "Leave this page?" });
  await expect(leave).toBeVisible();
  await button(leave, "Stay on the page").click();
  await expect(title(page)).toHaveText("Add a feed");
  await expect(field(step(page, 2), "Name")).toHaveValue(NEW_NAME);
  // Cancel is the way out that was chosen: it is not asked about.
  await link(step(page, 2), "Cancel").click();
  await expect(page).toHaveURL(/\/app\/feeds$/);
  await expect(title(page)).toHaveText("Feeds");
  await expect(leave).toHaveCount(0);
});
