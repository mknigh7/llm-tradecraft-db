// Reports, /app/reports (the canvas's SearchLedger artboard): the list
// with its State filter, text filter and paging, the numbers, the search
// box, the roles, and how the page follows its list (design 8.6). The
// filter chips and their pickers are in reports.pickers.spec.ts, the
// look in reports.look.spec.ts.
import type { Page } from "@playwright/test";
import { OPERATOR, READER, SUBMITTER, type CurrentKey } from "./data/keys";
import { answerReport, unready } from "./data/report";
import {
  answerReports,
  COUNTS,
  NO_REPORTS,
  RELEASES,
  report,
  rows,
  SAMPLE,
  type Counts,
  type ReportRow,
} from "./data/reports";
import { RESULTS } from "./data/search";
import {
  expect,
  held,
  keyDialog,
  keyInUse,
  refuse,
  setVisible,
  signIn,
  storedKey,
  test,
  type Call,
} from "./fixtures";
import type { Api } from "./support/api";

const START = new Date("2026-11-13T10:00:00Z");
const down = () => refuse(503, "unavailable", "The service is temporarily unavailable.");
const limited = (seconds: number) =>
  refuse(429, "rate_limited", "Too many requests.", undefined, { "Retry-After": String(seconds) });

type Given = { who?: CurrentKey; rows?: ReportRow[]; counts?: Counts; address?: string };

async function open(page: Page, api: Api, given: Given = {}) {
  await signIn(page, api, given.who ?? OPERATOR);
  answerReports(api, given);
  // "Search" leaves for the page after a search, which makes the search.
  api.answer("post", "/search", RESULTS);
  await page.goto(given.address ?? "/app/reports");
}

/** The same with the page's clock stopped; the test moves it. */
async function openTimed(page: Page, api: Api, given: Given = {}) {
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await open(page, api, given);
}

const inventory = (page: Page) => page.getByRole("region", { name: "Reports" });
const waiting = (page: Page) => page.getByRole("region", { name: "Waiting on an operator" });
const table = (page: Page) => inventory(page).getByRole("table");
/** The rows of the table's body. */
const body = (page: Page) => table(page).locator("tbody tr");
const titles = (page: Page) => table(page).locator("tbody tr td:first-child a");
const states = (page: Page) => page.getByRole("group", { name: "State" });
const showing = (page: Page) => inventory(page).getByText(/^Showing /);
const find = (page: Page) => page.getByRole("searchbox", { name: "Find reports by title or publisher" });
const notice = (page: Page) => page.getByRole("main").getByRole("status").first();
const lists = (api: Api) => api.calls("get", "/reports");
const counted = (api: Api) => api.calls("get", "/counts").length;
/** Waits until what the page was reading has been taken in. */
async function answered(page: Page) {
  await expect(inventory(page)).toHaveAttribute("aria-busy", "false");
  await expect(waiting(page)).toHaveAttribute("aria-busy", "false");
}
const query = (call: Call) =>
  Object.fromEntries(Object.entries(call.query).map(([name, values]) => [name, values.join(",")]));

test("the page opens at its address with the list, the numbers and the release", async ({
  page,
  api,
}) => {
  await open(page, api);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Report inventory · newest first");
  await expect(page.getByRole("navigation", { name: "Main" }).locator('[aria-current="page"]')).toHaveText(
    ["Reports"],
  );

  // What it asked: one list, the counts, the releases, and nothing else.
  expect(api.log().sort()).toEqual(
    ["GET /attack/versions", "GET /counts", "GET /keys/current", "GET /reports?limit=51"].sort(),
  );
  expect(lists(api).map(query)).toEqual([{ limit: "51" }]);
  expect(api.calls("get", "/counts")[0]!.query).toEqual({});
  expect(api.calls("get", "/attack/versions")[0]!.query).toEqual({});

  // The search box, labelled with the number of ready reports.
  const box = page.getByRole("searchbox", {
    name: "Search the text, behaviors, technical details and figures of 196 ready reports",
  });
  await expect(box).toBeVisible();
  await expect(page.getByRole("button", { name: "Search", exact: true })).toBeVisible();

  // The four numbers, from the counts.
  await expect(waiting(page).getByRole("link")).toHaveText([
    "4Drafts to reviewConfirming freezes the text and its line numbers.",
    "2Figure selectionsPick which images are worth describing.",
    "11Unresolved mentionsNames that matched no alias exactly.",
    "1Failed jobA stage stopped; retry or inspect.",
  ]);

  // The table, as the service listed it.
  await expect(table(page).getByRole("columnheader")).toHaveText([
    "Report",
    "Published",
    "Actors",
    "Quality",
    "State",
  ]);
  await expect(body(page)).toHaveCount(7);
  await expect(body(page).nth(0).getByRole("cell")).toHaveText([
    "Loader chain abuses signed drivers to disable EDRSample Publisher One",
    "2026-11-06",
    "FIN7",
    "—",
    "awaiting review",
  ]);
  await expect(body(page).nth(1).getByRole("cell")).toHaveText([
    "Edge device persistence in telecom networksSample Publisher Two",
    "2026-11-04",
    "Volt Typhoon",
    "0.82",
    "ready",
  ]);
  await expect(body(page).locator("td:last-child")).toHaveText([
    "awaiting review",
    "ready",
    "ready",
    "figure selection",
    "enriching",
    "failed",
    "ready",
  ]);
  await expect(showing(page)).toHaveText(
    "Showing 7 of 212 reports · ATT&CK Enterprise 20.1 (current)",
  );
  // Nothing older to page to.
  await expect(inventory(page).getByRole("navigation")).toHaveCount(0);
});

test("a row shows what the service gave and a dash for what it did not", async ({ page, api }) => {
  await open(page, api, {
    rows: [
      report(9, { title: null, publisher: null, published_on: null, state: "ingesting" }),
      report(8, { actors: ["APT29", "FIN7"], quality: 0.9, state: "capturing_figures" }),
      report(7, { quality: 0, published_on: "2026-01-31" }),
    ],
  });
  await expect(body(page).nth(0).getByRole("cell")).toHaveText(["Report 9", "—", "—", "—", "ingesting"]);
  await expect(body(page).nth(1).getByRole("cell")).toHaveText([
    "Report number 8Sample Publisher One",
    "2026-11-02",
    "APT29, FIN7",
    "0.90",
    "capturing figures",
  ]);
  await expect(body(page).nth(2).getByRole("cell").nth(3)).toHaveText("0.00");
  // The state chips in the canvas's colours.
  const chip = (row: number) => body(page).nth(row).locator("td:last-child span");
  await expect(chip(0)).toHaveCSS("background-color", "rgb(30, 37, 48)");
  await expect(chip(1)).toHaveCSS("color", "rgb(143, 192, 255)");
  await expect(chip(2)).toHaveCSS("color", "rgb(127, 214, 168)");
  await expect(chip(2)).toHaveCSS("background-color", "rgb(18, 48, 31)");
});

test("while the page is being read it says so, then shows the list", async ({ page, api }) => {
  const slow = held();
  await signIn(page, api);
  answerReports(api);
  api.answer("get", "/counts", async () => {
    await slow.promise;
    return COUNTS;
  });
  await page.goto("/app/reports");
  await expect(page.getByRole("main").getByRole("status")).toHaveText("Loading…");
  await expect(page.getByRole("main").getByRole("heading")).toHaveCount(0);
  // "Add report" is in the header already.
  await expect(page.getByRole("banner").getByRole("link", { name: "Add report" })).toBeVisible();
  slow.release();
  await expect(body(page)).toHaveCount(7);
  await expect(page.getByRole("main").getByText("Loading…")).toHaveCount(0);
});

test("an empty service: zeros, and the table says there are no reports", async ({ page, api }) => {
  await open(page, api, { rows: [], counts: NO_REPORTS });
  await expect(
    page.getByRole("searchbox", {
      name: "Search the text, behaviors, technical details and figures of 0 ready reports",
    }),
  ).toBeVisible();
  await expect(waiting(page).getByRole("link")).toHaveText([
    /^0Drafts to review/,
    /^0Figure selections/,
    /^0Unresolved mentions/,
    /^0Failed jobs/,
  ]);
  await expect(body(page)).toHaveText(["No reports yet."]);
  await expect(showing(page)).toHaveText("Showing 0 of 0 reports · ATT&CK Enterprise 20.1 (current)");
});

test("one of each is written in the singular, and no current release leaves it out", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api, {
    rows: [report(1)],
    counts: {
      reports: { ...NO_REPORTS.reports, ready: 1, awaiting_review: 1, awaiting_figure_selection: 1 },
      unresolved_mentions: 1,
    },
    releases: RELEASES.map((release) => ({ ...release, is_current: false })),
  });
  await page.goto("/app/reports");
  await expect(
    page.getByRole("searchbox", {
      name: "Search the text, behaviors, technical details and figures of 1 ready report",
    }),
  ).toBeVisible();
  await expect(waiting(page).getByRole("link")).toHaveText([
    /^1Draft to review/,
    /^1Figure selection(?!s)/,
    /^1Unresolved mention(?!s)/,
    /^0Failed jobs/,
  ]);
  await expect(showing(page)).toHaveText("Showing 1 of 3 reports");
});

test("the State filter asks for each state it stands for, and is in the address", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(body(page)).toHaveCount(7);
  const chips = states(page).getByRole("button");
  await expect(chips).toHaveText(["All", "Ready", "Waiting on you", "In progress", "Failed"]);
  await expect(chips.nth(0)).toHaveAttribute("aria-pressed", "true");
  await expect(chips.nth(0)).toHaveCSS("color", "rgb(242, 163, 58)");
  await expect(chips.nth(1)).toHaveAttribute("aria-pressed", "false");
  await expect(chips.nth(1)).toHaveCSS("color", "rgb(169, 178, 191)");

  // Ready: one request, for that state.
  let before = lists(api).length;
  await chips.nth(1).click();
  await expect(page).toHaveURL(/\/app\/reports\?state=ready$/);
  await expect(body(page)).toHaveCount(3);
  await expect(chips.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(chips.nth(0)).toHaveAttribute("aria-pressed", "false");
  expect(lists(api).slice(before).map(query)).toEqual([{ state: "ready", limit: "51" }]);
  await expect(showing(page)).toContainText("Showing 3 of 196 ready reports ·");

  // Waiting on you: the two states an operator acts on, in one list.
  before = lists(api).length;
  await chips.nth(2).click();
  await expect(page).toHaveURL(/\/app\/reports\?state=waiting$/);
  await expect(titles(page)).toHaveText([
    "Loader chain abuses signed drivers to disable EDR",
    "OAuth application abuse in mail tenants",
  ]);
  expect(lists(api).slice(before).map(query)).toEqual([
    { state: "awaiting_review", limit: "51" },
    { state: "awaiting_figure_selection", limit: "51" },
  ]);
  await expect(showing(page)).toContainText("Showing 2 of 6 reports waiting on you ·");

  // In progress: three states.
  before = lists(api).length;
  await chips.nth(3).click();
  await expect(page).toHaveURL(/\/app\/reports\?state=running$/);
  await expect(titles(page)).toHaveText(["Ransomware affiliate playbook: hypervisor targeting"]);
  expect(lists(api).slice(before).map(query)).toEqual([
    { state: "ingesting", limit: "51" },
    { state: "capturing_figures", limit: "51" },
    { state: "enriching", limit: "51" },
  ]);
  await expect(showing(page)).toContainText("Showing 1 of 9 reports in progress ·");

  before = lists(api).length;
  await chips.nth(4).click();
  await expect(page).toHaveURL(/\/app\/reports\?state=failed$/);
  await expect(titles(page)).toHaveText(["Living-off-the-land lateral movement survey"]);
  expect(lists(api).slice(before).map(query)).toEqual([{ state: "failed", limit: "51" }]);
  await expect(showing(page)).toContainText("Showing 1 of 1 failed report ·");

  // All again: no state in the address or the request. Back goes to the
  // filter before.
  before = lists(api).length;
  await chips.nth(0).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect(body(page)).toHaveCount(7);
  expect(lists(api).slice(before).map(query)).toEqual([{ limit: "51" }]);
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/reports\?state=failed$/);
  await expect(chips.nth(4)).toHaveAttribute("aria-pressed", "true");
  await expect(titles(page)).toHaveText(["Living-off-the-land lateral movement survey"]);
});

test("the State filter works by keyboard, in the order drawn", async ({ page, api }) => {
  await open(page, api);
  await expect(body(page)).toHaveCount(7);
  const chips = states(page).getByRole("button");
  await find(page).focus();
  for (let index = 0; index < 5; index += 1) {
    await page.keyboard.press("Tab");
    await expect(chips.nth(index)).toBeFocused();
  }
  // Enter and Space both choose, and the chip keeps the focus.
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?state=failed$/);
  await expect(chips.nth(4)).toHaveAttribute("aria-pressed", "true");
  await expect(chips.nth(4)).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Space");
  await expect(page).toHaveURL(/\?state=running$/);
  await expect(chips.nth(3)).toHaveAttribute("aria-pressed", "true");
  await expect(chips.nth(3)).toBeFocused();
  // The rows of the chosen state have arrived: a row that the answer
  // takes away would take the focus with it.
  await expect(body(page)).toHaveCount(1);
  // After the chips comes the table's first link.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(titles(page).first()).toBeFocused();
});

test("a state opened from its address is asked for at once, and a state nobody has says so", async ({
  page,
  api,
}) => {
  await open(page, api, { rows: SAMPLE.filter((row) => row.state === "ready"), address: "/app/reports?state=waiting" });
  await expect(states(page).getByRole("button", { name: "Waiting on you" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(body(page)).toHaveText(["No report is waiting on you."]);
  expect(lists(api).map(query)).toEqual([
    { state: "awaiting_review", limit: "51" },
    { state: "awaiting_figure_selection", limit: "51" },
  ]);
  await states(page).getByRole("button", { name: "Failed" }).click();
  await expect(body(page)).toHaveText(["No report has failed."]);
  await states(page).getByRole("button", { name: "In progress" }).click();
  await expect(body(page)).toHaveText(["No report is in progress."]);
});

test("a state the address misspells is every state", async ({ page, api }) => {
  await open(page, api, { address: "/app/reports?state=enriching&before=abc" });
  await expect(body(page)).toHaveCount(7);
  await expect(states(page).getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
  expect(lists(api).map(query)).toEqual([{ limit: "51" }]);
});

test("the title-or-publisher filter asks as it is typed in, and is in the address", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api);
  api.answer("get", "/reports", (call) => {
    const q = (call.query["q"]?.[0] ?? "").toLowerCase();
    return SAMPLE.filter(
      (row) => row.title!.toLowerCase().includes(q) || row.publisher!.toLowerCase().includes(q),
    );
  });
  await page.goto("/app/reports?state=ready");
  await expect(body(page)).toHaveCount(7);
  await find(page).fill("publisher two");
  await expect(page).toHaveURL(/\/app\/reports\?state=ready&find=publisher\+two$/);
  await expect(titles(page)).toHaveText([
    "Edge device persistence in telecom networks",
    "Living-off-the-land lateral movement survey",
  ]);
  expect(query(lists(api).at(-1)!)).toEqual({ state: "ready", q: "publisher two", limit: "51" });
  // No total is known for a text: the line says what is shown.
  await expect(showing(page)).toHaveText(
    'Showing 2 with "publisher two" in the title or publisher · ATT&CK Enterprise 20.1 (current)',
  );
  await find(page).fill("zzz");
  await expect(body(page)).toHaveText(['No report has "zzz" in its title or publisher.']);
  await expect(showing(page)).toContainText('Showing 0 with "zzz" in the title or publisher');
  // Emptied: the whole list again, and the address without the text.
  await find(page).fill("");
  await expect(page).toHaveURL(/\/app\/reports\?state=ready$/);
  await expect(body(page)).toHaveCount(7);
  expect(query(lists(api).at(-1)!)).toEqual({ state: "ready", limit: "51" });
  // Typing did not fill the history: Back leaves the page it came from.
  expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(3);
});

test("a text opened from its address is in the field and in the request", async ({ page, api }) => {
  await open(page, api, { rows: [], address: "/app/reports?find=edr+killers" });
  await expect(find(page)).toHaveValue("edr killers");
  expect(lists(api).map(query)).toEqual([{ q: "edr killers", limit: "51" }]);
});

test("a slow answer for an older text never replaces a newer one, and is cancelled", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api);
  const slow = held();
  api.answer("get", "/reports", async (call) => {
    const q = call.query["q"]?.[0];
    if (q === "l") {
      // The first text answers long after the second.
      await slow.promise;
      return [report(99, { title: "A stale answer" })];
    }
    return q === undefined ? SAMPLE : [SAMPLE[0]!];
  });
  await page.goto("/app/reports");
  await expect(body(page)).toHaveCount(7);
  await find(page).pressSequentially("l");
  await expect(inventory(page)).toHaveAttribute("aria-busy", "true");
  // The rows that were there stay while the new ones are read.
  await expect(body(page)).toHaveCount(7);
  await find(page).pressSequentially("oader");
  await expect(titles(page)).toHaveText(["Loader chain abuses signed drivers to disable EDR"]);
  const first = lists(api).find((call) => call.query["q"]?.[0] === "l")!;
  await expect.poll(() => first.aborted).toBe(true);
  slow.release();
  await page.waitForTimeout(300);
  await expect(titles(page)).toHaveText(["Loader chain abuses signed drivers to disable EDR"]);
  await expect(page.getByText("A stale answer")).toHaveCount(0);
});

test("a full page offers the older reports, by the last ID shown", async ({ page, api }) => {
  await signIn(page, api);
  answerReports(api);
  // 120 reports, 300 down to 181.
  const all = rows(300, 120);
  api.answer("get", "/reports", (call) => {
    const before = Number(call.query["before"]?.[0] ?? Infinity);
    const limit = Number(call.query["limit"]![0]);
    return all.filter((row) => row.id < before).slice(0, limit);
  });
  await page.goto("/app/reports");
  await expect(body(page)).toHaveCount(50);
  await expect(titles(page).first()).toHaveText("Report number 300");
  await expect(titles(page).last()).toHaveText("Report number 251");
  await expect(showing(page)).toContainText("Showing 50 of 212 reports");
  const pages = inventory(page).getByRole("navigation", { name: "Pages of the inventory" });
  await expect(pages.getByRole("link")).toHaveText(["Older reports"]);
  await expect(pages.getByRole("link", { name: "Older reports" })).toHaveAttribute(
    "href",
    "/app/reports?before=251",
  );

  await pages.getByRole("link", { name: "Older reports" }).click();
  await expect(page).toHaveURL(/\/app\/reports\?before=251$/);
  await expect(titles(page).first()).toHaveText("Report number 250");
  expect(query(lists(api).at(-1)!)).toEqual({ before: "251", limit: "51" });
  await expect(pages.getByRole("link")).toHaveText(["Newest reports", "Older reports"]);

  // The last page: 20 rows, and nothing older.
  await pages.getByRole("link", { name: "Older reports" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/reports\?before=201$/);
  await expect(body(page)).toHaveCount(20);
  await expect(pages.getByRole("link")).toHaveText(["Newest reports"]);
  await expect(pages.getByRole("link", { name: "Newest reports" })).toHaveAttribute("href", "/app/reports");

  // An older page opened from its address, and the way back to the newest.
  await page.goto("/app/reports?before=190");
  await expect(titles(page).first()).toHaveText("Report number 189");
  await expect(body(page)).toHaveCount(9);
  await pages.getByRole("link", { name: "Newest reports" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect(titles(page).first()).toHaveText("Report number 300");
});

test("another state or text starts from the newest page again", async ({ page, api }) => {
  await open(page, api, { rows: rows(100, 60), address: "/app/reports?before=80&platform=Windows" });
  await expect(titles(page).first()).toHaveText("Report number 100");
  await states(page).getByRole("button", { name: "Ready" }).click();
  // The search filter of the address stays; the page does not.
  await expect(page).toHaveURL(/\/app\/reports\?platform=Windows&state=ready$/);
  await page.goto("/app/reports?before=80");
  await expect(body(page).first()).toBeVisible();
  await find(page).fill("x");
  await expect(page).toHaveURL(/\/app\/reports\?find=x$/);
});

test("Search goes to the page after a search with the query and the chosen filters", async ({
  page,
  api,
}) => {
  await open(page, api, {
    address: "/app/reports?state=ready&platform=Windows&technique=T1055&quality=0.5&find=edr",
  });
  const box = page.getByRole("searchbox", { name: /^Search the text/ });
  await expect(box).toHaveAttribute("placeholder", "process injection that avoids CreateRemoteThread");
  await box.fill("process injection & more");
  await page.keyboard.press("Enter");
  // The list's own state does not go with the search.
  await expect(page).toHaveURL(
    /\/app\/search\?q=process\+injection\+%26\+more&platform=Windows&technique=T1055&quality=0\.5$/,
  );
  // The page after a search makes that search, once, and shows its answer.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Top 4 reports · matched by words and by meaning · quality 0.30 and above",
  );
  expect(api.calls("post", "/search").map((call) => call.body)).toEqual([
    {
      query: "process injection & more",
      filters: { platforms: ["Windows"], techniques: ["T1055"], min_quality: 0.5 },
    },
  ]);
  await expect(page.getByRole("searchbox", { name: /^Search the text/ })).toHaveValue(
    "process injection & more",
  );
  // Back on Reports the filters are still chosen; the button does the same.
  await page.goBack();
  await expect(page.getByRole("button", { name: "Platform: Windows", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/search\?platform=Windows&technique=T1055&quality=0\.5$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "4 reports · newest first · quality 0.30 and above",
  );
  expect(api.calls("post", "/search").at(-1)!.body).toEqual({
    filters: { platforms: ["Windows"], techniques: ["T1055"], min_quality: 0.5 },
  });
});

test("Search with nothing typed and no filter is a search for everything", async ({ page, api }) => {
  await open(page, api);
  await page.getByRole("searchbox", { name: /^Search the text/ }).focus();
  // Tab goes from the field to its button, and Space presses it.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Search", exact: true })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page).toHaveURL(/\/app\/search$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "4 reports · newest first · quality 0.30 and above",
  );
  expect(api.calls("post", "/search").map((call) => call.body)).toEqual([{}]);
});

test("Tab goes through the page in the order it is drawn", async ({ page, api }) => {
  await open(page, api);
  await expect(body(page)).toHaveCount(7);
  const main = page.getByRole("main");
  const order = [
    page.getByRole("banner").getByRole("link", { name: "Add report" }),
    page.getByRole("searchbox", { name: /^Search the text/ }),
    page.getByRole("button", { name: "Search", exact: true }),
    ...["Platform", "Technique", "Published", "Actor", "Tool", "Publisher", "Tag", "Cluster", "Quality ≥", "Verified"].map(
      (name) => page.getByRole("group", { name: "Search filters" }).getByRole("button", { name, exact: true }),
    ),
    ...[0, 1, 2, 3].map((index) => waiting(page).getByRole("link").nth(index)),
    find(page),
    ...[0, 1, 2, 3, 4].map((index) => states(page).getByRole("button").nth(index)),
    ...[0, 1, 2, 3, 4, 5, 6].map((index) => titles(page).nth(index)),
  ];
  await order[0]!.focus();
  for (const next of order.slice(1)) {
    await page.keyboard.press("Tab");
    await expect(next).toBeFocused();
  }
  // Nothing else in the page takes the focus after the last row.
  await page.keyboard.press("Tab");
  expect(await main.evaluate((element) => element.contains(document.activeElement))).toBe(false);
});

test("the links of the page go where they say", async ({ page, api }) => {
  await open(page, api);
  await expect(page.getByRole("banner").getByRole("link", { name: "Add report" })).toHaveAttribute(
    "href",
    "/app/reports/new",
  );
  for (const card of await waiting(page).getByRole("link").all()) {
    await expect(card).toHaveAttribute("href", "/app/review");
  }
  await expect(titles(page).first()).toHaveAttribute("href", "/app/reports/212");
  // The report's page reads the report.
  answerReport(api, { report: unready("awaiting_review", { id: 212, title: SAMPLE[0]!.title }) });
  await titles(page).first().click();
  await expect(page).toHaveURL(/\/app\/reports\/212$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(SAMPLE[0]!.title!);
  // "Add report" is Reports' own: the report's page has none.
  await expect(page.getByRole("banner").getByRole("link", { name: "Add report" })).toHaveCount(0);
  await page.goBack();
  // The review queue reads the names as well.
  api.answer("get", "/mentions", []);
  await waiting(page).getByRole("link").first().click();
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Review queue");
  await expect(page.getByRole("region", { name: /^Text to confirm/ })).toContainText(SAMPLE[0]!.title!);
  await page.goBack();
  await page.getByRole("banner").getByRole("link", { name: "Add report" }).click();
  await expect(page).toHaveURL(/\/app\/reports\/new$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Add a report");
  // Add a report is built too: its form is there.
  await expect(page.getByRole("button", { name: "Add report" })).toBeVisible();
});

test("'Add report' sits at the right end of the header, after the key", async ({ page, api }) => {
  await open(page, api);
  const add = page.getByRole("banner").getByRole("link", { name: "Add report" });
  const key = (await keyInUse(page).boundingBox())!;
  const box = (await add.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(key.x + key.width);
  expect(box.height).toBeGreaterThanOrEqual(44);
  await expect(add).toHaveCSS("border-top-color", "rgb(58, 67, 82)");
  await expect(add).toHaveCSS("font-weight", "500");
});

for (const who of [READER, SUBMITTER, OPERATOR]) {
  test(`a ${who.role} sees what its key may use`, async ({ page, api }) => {
    await open(page, api, { who });
    await expect(body(page)).toHaveCount(7);
    const add = page.getByRole("banner").getByRole("link", { name: "Add report" });
    // Adding a report is for submitters and operators (design 10.1).
    await expect(add).toHaveCount(who.role === "reader" ? 0 : 1);
    // The numbers are read by every key; the review queue they lead to
    // is the operator's.
    await expect(waiting(page).getByText("Drafts to review")).toBeVisible();
    await expect(waiting(page).getByRole("link")).toHaveCount(who.role === "operator" ? 4 : 0);
    await expect(states(page).getByRole("button").nth(2)).toHaveText(
      who.role === "operator" ? "Waiting on you" : "Waiting on an operator",
    );
    await states(page).getByRole("button").nth(2).click();
    await expect(showing(page)).toContainText(
      who.role === "operator"
        ? "Showing 2 of 6 reports waiting on you"
        : "Showing 2 of 6 reports waiting on an operator",
    );
    // Every role reads the list, the search box and the filters.
    await expect(page.getByRole("button", { name: "Search", exact: true })).toBeVisible();
    await expect(page.getByRole("group", { name: "Search filters" }).getByRole("button")).toHaveCount(10);
    await expect(titles(page).first()).toHaveAttribute("href", "/app/reports/212");
  });
}

test("titles, publishers and actors with markup are shown as text", async ({ page, api }) => {
  const html = '<img src=x onerror="document.title=1"><script>document.title=2</script>';
  const markdown = "[link](javascript:document.title=3) **bold** ![x](https://example.com/x.png)";
  let alerted = false;
  page.on("dialog", (dialog) => {
    alerted = true;
    void dialog.dismiss();
  });
  await open(page, api, {
    rows: [
      report(5, { title: `${html} ${markdown}`, publisher: html, actors: [markdown, html] }),
    ],
  });
  const cells = body(page).first().getByRole("cell");
  await expect(cells.nth(0)).toHaveText(`${html} ${markdown}${html}`);
  await expect(cells.nth(2)).toHaveText(`${markdown}, ${html}`);
  await expect(table(page).locator("img, script, strong, [style]")).toHaveCount(0);
  // The one link of the row is the report's own.
  await expect(body(page).first().getByRole("link")).toHaveCount(1);
  await expect(body(page).first().getByRole("link")).toHaveAttribute("href", "/app/reports/5");
  await expect(page).toHaveTitle("llm-tradecraft-db");
  expect(alerted).toBe(false);
});

test("a text with markup is shown as text where the page repeats it", async ({ page, api }) => {
  const typed = '<img src=x onerror="document.title=1">';
  await open(page, api, { rows: [], address: `/app/reports?find=${encodeURIComponent(typed)}` });
  await expect(body(page)).toHaveText([`No report has "${typed}" in its title or publisher.`]);
  await expect(showing(page)).toContainText(`Showing 0 with "${typed}" in the title or publisher`);
  await expect(page.getByRole("main").locator("img")).toHaveCount(0);
  await expect(page).toHaveTitle("llm-tradecraft-db");
});

// Following the list (design 8.6, "Pages with a list").

test("the list is read again every 30 seconds while no row has work under way", async ({
  page,
  api,
}) => {
  await openTimed(page, api);
  await expect(body(page)).toHaveCount(7);
  await answered(page);
  expect(lists(api)).toHaveLength(1);
  await page.clock.runFor(29_999);
  expect(lists(api)).toHaveLength(1);
  await page.clock.runFor(1);
  await expect.poll(() => lists(api).length).toBe(2);
  await answered(page);
  await page.clock.runFor(30_000);
  await expect.poll(() => lists(api).length).toBe(3);
  expect(lists(api).map(query)).toEqual([{ limit: "51" }, { limit: "51" }, { limit: "51" }]);
});

test("the list is read again every 5 seconds while a row shown has a queued or running job", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api);
  let state: "running" | "queued" | "succeeded" = "running";
  let report208 = "enriching" as ReportRow["state"];
  api.answer("get", "/reports", () =>
    SAMPLE.map((row) =>
      row.id === 208
        ? { ...row, state: report208, latest_job: { id: 886, kind: "extraction" as const, state, error: null } }
        : row,
    ),
  );
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await page.goto("/app/reports");
  await expect(body(page)).toHaveCount(7);
  await answered(page);
  expect(lists(api)).toHaveLength(1);
  await page.clock.runFor(4999);
  expect(lists(api)).toHaveLength(1);
  await page.clock.runFor(1);
  await expect.poll(() => lists(api).length).toBe(2);
  await answered(page);
  // Queued is under way too.
  state = "queued";
  await page.clock.runFor(5000);
  await expect.poll(() => lists(api).length).toBe(3);
  await answered(page);
  // The job ends and the report is ready: the row changes, and the page
  // goes back to the slow rate.
  state = "succeeded";
  report208 = "ready";
  await page.clock.runFor(5000);
  await expect.poll(() => lists(api).length).toBe(4);
  await expect(body(page).nth(4).locator("td:last-child")).toHaveText("ready");
  await answered(page);
  await page.clock.runFor(29_999);
  expect(lists(api)).toHaveLength(4);
  await page.clock.runFor(1);
  await expect.poll(() => lists(api).length).toBe(5);
});

test("a filter of several states is one round of requests for each interval", async ({ page, api }) => {
  await openTimed(page, api, { address: "/app/reports?state=running" });
  await expect(body(page)).toHaveCount(1);
  await answered(page);
  expect(lists(api)).toHaveLength(3);
  await page.clock.runFor(30_000);
  await expect.poll(() => lists(api).length).toBe(6);
  expect(lists(api).slice(3).map((call) => call.query["state"]![0])).toEqual([
    "ingesting",
    "capturing_figures",
    "enriching",
  ]);
});

test("the numbers are read again every 30 seconds, and when a row shown changed", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api);
  let failed = false;
  api.answer("get", "/reports", () =>
    SAMPLE.map((row) =>
      row.id === 208
        ? failed
          ? { ...row, state: "failed" as const, latest_job: { id: 886, kind: "extraction" as const, state: "failed" as const, error: "No." } }
          : { ...row, latest_job: { id: 886, kind: "extraction" as const, state: "running" as const, error: null } }
        : row,
    ),
  );
  api.answer("get", "/counts", () =>
    failed ? { ...COUNTS, reports: { ...COUNTS.reports, enriching: 4, failed: 2 } } : COUNTS,
  );
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await page.goto("/app/reports");
  await expect(body(page)).toHaveCount(7);
  await answered(page);
  expect(counted(api)).toBe(1);
  // Two rounds of the list with nothing changed: the numbers are left.
  await page.clock.runFor(5000);
  await expect.poll(() => lists(api).length).toBe(2);
  await answered(page);
  expect(counted(api)).toBe(1);
  // The report fails: the row changes, and the numbers are read at once.
  failed = true;
  await page.clock.runFor(5000);
  await expect(body(page).nth(4).locator("td:last-child")).toHaveText("failed");
  await expect.poll(() => counted(api)).toBe(2);
  await expect(waiting(page).getByText("Failed jobs")).toBeVisible();
  await expect(waiting(page).getByRole("link").nth(3)).toHaveText(/^2Failed jobs/);
  await answered(page);
  // And by themselves 30 seconds after they were last read.
  await page.clock.runFor(30_000);
  await expect.poll(() => counted(api)).toBe(3);
});

test("a hidden tab asks nothing, and asks at once when it is seen again", async ({ page, api }) => {
  await openTimed(page, api);
  await expect(body(page)).toHaveCount(7);
  await answered(page);
  const before = api.log().length;
  await setVisible(page, false);
  await page.clock.runFor(120_000);
  expect(api.log()).toHaveLength(before);
  await setVisible(page, true);
  await expect.poll(() => lists(api).length).toBe(2);
  await expect.poll(() => counted(api)).toBe(2);
  await expect.poll(() => api.calls("get", "/attack/versions").length).toBe(2);
});

test("leaving the page ends its reads: nothing is asked afterwards, and a request under way is cancelled", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api);
  const slow = held();
  let hold = false;
  api.answer("get", "/reports", async () => {
    if (hold) await slow.promise;
    return SAMPLE;
  });
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await page.goto("/app/reports");
  await expect(body(page)).toHaveCount(7);
  await answered(page);
  // The next read is under way when the page is left.
  hold = true;
  await page.clock.runFor(30_000);
  await expect.poll(() => lists(api).length).toBe(2);
  // Campaigns reads its list once, and does not poll.
  api.answer("get", "/campaigns", []);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Campaigns" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Campaigns");
  await expect.poll(() => lists(api)[1]!.aborted).toBe(true);
  slow.release();
  const before = api.log().length;
  await page.clock.runFor(300_000);
  expect(api.log()).toHaveLength(before);
});

// The notice states of the artboard's `notice` setting.

test("too many requests: the notice over the list, the wait the service gave, and its retry", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api);
  let refused = false;
  api.answer("get", "/reports", () => (refused ? limited(20) : SAMPLE));
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await page.goto("/app/reports");
  await expect(body(page)).toHaveCount(7);
  await answered(page);
  await expect(notice(page)).toHaveCount(0);

  refused = true;
  await page.clock.runFor(30_000);
  await expect(notice(page)).toHaveText(
    "Too many requests. This key has reached its request limit. The page tries again in 20 seconds. What you see may be out of date.Try again now",
  );
  // The notice is the first thing in the page, over everything else.
  await expect(page.getByRole("main").locator("> *").first()).toHaveAttribute("role", "status");
  await expect(notice(page)).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(notice(page).locator("strong")).toHaveText("Too many requests.");
  // What was loaded stays.
  await expect(body(page)).toHaveCount(7);
  const made = lists(api).length;
  await page.clock.runFor(5000);
  await expect(notice(page)).toContainText("The page tries again in 15 seconds.");
  await page.clock.runFor(14_999);
  expect(lists(api)).toHaveLength(made);
  await page.clock.runFor(1);
  await expect.poll(() => lists(api).length).toBe(made + 1);
  await expect(notice(page)).toContainText("The page tries again in 20 seconds.");

  // "Try again now", by keyboard, once the service answers again.
  refused = false;
  const again = notice(page).getByRole("button", { name: "Try again now" });
  await again.focus();
  await page.keyboard.press("Enter");
  await expect(notice(page)).toHaveCount(0);
  expect(lists(api)).toHaveLength(made + 2);
  await answered(page);
  // Back to the page's rate.
  await page.clock.runFor(30_000);
  await expect.poll(() => lists(api).length).toBe(made + 3);
});

test("service unavailable: the notice, the growing waits, and its retry", async ({ page, api }) => {
  await signIn(page, api);
  answerReports(api);
  let answer: "up" | "down" = "up";
  api.answer("get", "/reports", () => (answer === "down" ? down() : SAMPLE));
  api.answer("get", "/counts", () => (answer === "down" ? down() : COUNTS));
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await page.goto("/app/reports");
  await expect(body(page)).toHaveCount(7);
  await answered(page);

  answer = "down";
  await page.clock.runFor(30_000);
  await expect(notice(page)).toHaveText(
    "The service is not available. Nothing was changed. What you see was loaded earlier. The page tries again in 5 seconds.Try again now",
  );
  // Both of the page's reads failed; there is one notice.
  await expect(page.getByRole("main").getByText("The service is not available.")).toHaveCount(1);
  await expect(body(page)).toHaveCount(7);
  const made = lists(api).length;
  await page.clock.runFor(5000);
  await expect.poll(() => lists(api).length).toBe(made + 1);
  await expect(notice(page)).toContainText("The page tries again in 10 seconds.");
  await page.clock.runFor(10_000);
  await expect.poll(() => lists(api).length).toBe(made + 2);
  await expect(notice(page)).toContainText("The page tries again in 20 seconds.");

  answer = "up";
  await notice(page).getByRole("button", { name: "Try again now" }).click();
  // The list is back; the numbers follow on their own wait, or at once.
  await expect.poll(() => lists(api).length).toBe(made + 3);
  await page.clock.runFor(20_000);
  await expect(notice(page)).toHaveCount(0);
  await expect(body(page)).toHaveCount(7);
});

test("a first load that fails is the whole page, and is tried again by itself", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api);
  let answer: "up" | "down" = "down";
  api.answer("get", "/reports", () => (answer === "down" ? down() : SAMPLE));
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await page.goto("/app/reports");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("The page could not be loaded");
  await expect(main.getByText(/^The service is not available\./)).toHaveText(
    "The service is not available. Nothing was changed. The page tries again in 5 seconds.",
  );
  await expect(table(page)).toHaveCount(0);
  answer = "up";
  await page.clock.runFor(5000);
  await expect(body(page)).toHaveCount(7);
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Report inventory · newest first");
});

test("a list the service refuses is the whole page, in the service's words", async ({ page, api }) => {
  const said = 'q must not contain <img src=x onerror="document.title=1">.';
  await signIn(page, api);
  answerReports(api);
  api.answer("get", "/reports", () => refuse(422, "invalid_request", said));
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await page.goto("/app/reports");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("The page could not be loaded");
  await expect(main.getByText(said)).toBeVisible();
  await expect(main.locator("img")).toHaveCount(0);
  // It is not tried again.
  await page.clock.runFor(300_000);
  expect(lists(api)).toHaveLength(1);
});

test("a later read the service refuses replaces the page, and is not tried again", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api);
  let refused = false;
  api.answer("get", "/reports", () =>
    refused ? refuse(403, "forbidden", "This key may not do that.") : SAMPLE,
  );
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await page.goto("/app/reports");
  await expect(body(page)).toHaveCount(7);
  await answered(page);
  refused = true;
  await page.clock.runFor(30_000);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("This key cannot open Reports");
  await expect(table(page)).toHaveCount(0);
  const made = lists(api).length;
  await page.clock.runFor(300_000);
  expect(lists(api)).toHaveLength(made);
});

test("an address changed from outside the page is taken up: Back, and a link to the page itself", async ({
  page,
  api,
}) => {
  await open(page, api, { address: "/app/reports?platform=Windows" });
  await expect(body(page)).toHaveCount(7);
  const chips = states(page).getByRole("button");
  await chips.nth(1).click();
  await chips.nth(4).click();
  await expect(page).toHaveURL(/\?platform=Windows&state=failed$/);
  await page.goBack();
  await expect(page).toHaveURL(/\?platform=Windows&state=ready$/);
  await expect(chips.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(body(page)).toHaveCount(3);
  await page.goForward();
  await expect(chips.nth(4)).toHaveAttribute("aria-pressed", "true");
  await expect(body(page)).toHaveCount(1);
  // The navigation's link to Reports is the page with nothing chosen.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Reports" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect(chips.nth(0)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("group", { name: "Search filters" }).getByRole("button")).toHaveCount(10);
  await expect(body(page)).toHaveCount(7);
  // A change of the page's own after that builds on the new address.
  await chips.nth(1).click();
  await expect(page).toHaveURL(/\/app\/reports\?state=ready$/);
});

test("a key refused in the middle opens the key dialog; with a new key the page reads again", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api);
  let refused = false;
  api.answer("get", "/reports", () =>
    refused ? refuse(401, "unauthenticated", "A valid API key is required.") : SAMPLE,
  );
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await page.goto("/app/reports");
  await expect(body(page)).toHaveCount(7);
  await answered(page);

  refused = true;
  await page.clock.runFor(30_000);
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  expect(await storedKey(page)).toBeNull();
  // The page stays under the dialog, and asks nothing more without a key.
  await expect(page.locator("table tbody tr")).toHaveCount(7);
  const before = api.log().length;
  await page.clock.runFor(120_000);
  expect(api.log()).toHaveLength(before);

  // A reader's key is accepted: the page reads again with it, and hides
  // what a reader may not use.
  refused = false;
  api.answer("get", "/keys/current", READER);
  await dialog.getByRole("textbox", { name: "API key" }).fill("ltdb_reader");
  await page.keyboard.press("Enter");
  await expect(keyInUse(page, READER)).toBeVisible();
  // The clock is the test's: the dialog's leaving needs it moved.
  await page.clock.runFor(1000);
  await expect(dialog).toBeHidden();
  await expect.poll(() => lists(api).at(-1)!.key).toBe("ltdb_reader");
  await expect.poll(() => api.calls("get", "/counts").at(-1)!.key).toBe("ltdb_reader");
  await expect(body(page)).toHaveCount(7);
  await expect(page.getByRole("banner").getByRole("link", { name: "Add report" })).toHaveCount(0);
  await expect(waiting(page).getByRole("link")).toHaveCount(0);
  await expect(states(page).getByRole("button").nth(2)).toHaveText("Waiting on an operator");
  // And it follows its list again.
  await answered(page);
  const made = lists(api).length;
  await page.clock.runFor(30_000);
  await expect.poll(() => lists(api).length).toBe(made + 1);
});

test("with no key in the tab the page asks the service nothing", async ({ page, api }) => {
  await signIn(page, api);
  answerReports(api);
  api.answer("get", "/reports", () => refuse(401, "unauthenticated", "A valid API key is required."));
  await page.goto("/app/reports");
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "API key" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  // Nothing was loaded and nothing is shown but the header.
  await expect(page.getByRole("main")).toHaveText("");
  const before = api.log().length;
  await page.waitForTimeout(500);
  expect(api.log()).toHaveLength(before);
});
