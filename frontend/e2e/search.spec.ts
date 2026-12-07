// After a search, /app/search (the canvas's SearchResults artboard): the
// search of the address made once, the five states of the artboard's
// `state` setting, the hits with their passages and citations, the search
// box, the filter chips, "Search again" and "Show up to 50", the reads'
// failures, the roles and the key. The pickers themselves are tested on
// Reports (reports.pickers.spec.ts).
import type { Page } from "@playwright/test";
import { answerClusters, Service as Clusters } from "./data/clusters";
import { OPERATOR, READER, SUBMITTER, type CurrentKey } from "./data/keys";
import { answerReport, TITLE as REPORT_TITLE } from "./data/report";
import { answerQueue } from "./data/queue";
import { answerReports, COUNTS, RELEASES, type Counts } from "./data/reports";
import {
  answerPickers,
  AT_LIMIT,
  FILTERS_ADDRESS,
  FILTERS_ONLY,
  FOUR,
  hit,
  hits,
  NO_RESULTS,
  QUERY,
  result,
  RESULTS,
  SAMPLE_ADDRESS,
  SAMPLE_FILTERS,
  snippet,
  WORDS_ONLY,
  type SearchResult,
} from "./data/search";
import {
  expect,
  held,
  keyDialog,
  keyInUse,
  noAnswer,
  refuse,
  setVisible,
  signIn,
  storedKey,
  test,
} from "./fixtures";
import type { Api } from "./support/api";

const START = new Date("2026-11-13T10:00:00Z");
const down = () => refuse(503, "unavailable", "The service is temporarily unavailable.");
const limited = (seconds: number) =>
  refuse(429, "rate_limited", "Too many requests.", undefined, { "Retry-After": String(seconds) });
const unauthenticated = () => refuse(401, "unauthenticated", "A valid API key is required.");

type Given = { who?: CurrentKey; result?: SearchResult; counts?: Counts; address?: string };

async function open(page: Page, api: Api, given: Given = {}) {
  await signIn(page, api, given.who ?? OPERATOR);
  api.answer("post", "/search", given.result ?? RESULTS);
  api.answer("get", "/counts", given.counts ?? COUNTS);
  api.answer("get", "/attack/versions", RELEASES);
  answerPickers(api);
  await page.goto(given.address ?? SAMPLE_ADDRESS);
}

/** The page's clock stopped before it opens; the test moves it. */
async function stopClock(page: Page) {
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
}

const SAMPLE_BODY = { query: QUERY, filters: SAMPLE_FILTERS };
const HEADLINE = "Top 4 reports · matched by words and by meaning · quality 0.30 and above";
const FOOTER =
  'A search returns the 10 best-matching reports; this one found 4. 1 more report matches below quality 0.30; lower "Quality ≥" to include it.';

const results = (page: Page) => page.getByRole("region", { name: "Matching reports" });
const headline = (page: Page) => results(page).getByRole("heading", { level: 1 });
const cards = (page: Page) => results(page).getByRole("article");
const passages = (page: Page, card: number) => cards(page).nth(card).getByRole("listitem");
const box = (page: Page) => page.getByRole("searchbox", { name: /^Search the text/ });
const searchButton = (page: Page) => page.getByRole("button", { name: "Search", exact: true });
const strip = (page: Page) => page.getByRole("navigation", { name: "Waiting on an operator" });
const more = (page: Page) => page.getByRole("button", { name: "Show up to 50" });
const wordsNotice = (page: Page) => results(page).getByRole("status").first();
const notice = (page: Page) => page.locator("main > [role=status]");
const footer = (page: Page) => results(page).locator("> p");
const searches = (api: Api) => api.calls("post", "/search");
const bodies = (api: Api) => searches(api).map((call) => call.body);
/** Waits until the search under way has been taken in. */
const answered = (page: Page) => expect(results(page)).toHaveAttribute("aria-busy", "false");

// The pickers' parts, by their markup: a find field's open list hides the
// rest of the page from roles (reports.pickers.spec.ts).
const whole = (text: string) => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
const chips = (page: Page) => page.locator('[role="group"][aria-label="Search filters"]');
const chip = (page: Page, name: string) =>
  chips(page).locator("button:not([aria-label])").filter({ hasText: whole(name) });
const remove = (page: Page, label: string) =>
  chips(page).locator(`button[aria-label=${JSON.stringify(`Remove the filter ${label}`)}]`);
const panel = (page: Page, title: string) => page.locator(`section[aria-label="${title}"]`);
const openPanels = (page: Page) => page.locator("section").filter({ hasText: "Clear this filter" });
const value = (page: Page, title: string, name: string) =>
  panel(page, title)
    .locator(`[role="group"][aria-label="${title}"] button`)
    .filter({ hasText: whole(name) });
const panelButton = (page: Page, title: string, name: string) =>
  panel(page, title).locator("button").filter({ hasText: whole(name) });

// Opening, and the five states of the artboard.

test("results: the four sample hits as the service gives them", async ({ page, api }) => {
  await open(page, api);
  await expect(headline(page)).toHaveText(HEADLINE);
  await expect(page.getByRole("navigation", { name: "Main" }).locator('[aria-current="page"]')).toHaveText(
    ["Reports"],
  );

  // What it asked: the search of the address, the numbers, the releases.
  expect(api.log().sort()).toEqual(
    ["GET /attack/versions", "GET /counts", "GET /keys/current", "POST /search"].sort(),
  );
  expect(bodies(api)).toEqual([SAMPLE_BODY]);
  expect(searches(api)[0]!.query).toEqual({});
  expect(api.calls("get", "/counts")[0]!.query).toEqual({});

  // The search box holds the query, under its label with the ready reports.
  await expect(
    page.getByRole("searchbox", {
      name: "Search the text, behaviors, technical details and figures of 196 ready reports",
    }),
  ).toHaveValue(QUERY);
  await expect(box(page)).toHaveAttribute("placeholder", QUERY);
  await expect(page.getByRole("main").getByRole("link", { name: "Clear", exact: true })).toHaveAttribute(
    "href",
    "/app/reports",
  );
  // The filters of the address are on their chips.
  await expect(chips(page).locator("button:not([aria-label])")).toHaveText([
    "Platform: Windows",
    "Technique: T1055 and sub-techniques",
    "Published",
    "Actor",
    "Tool",
    "Publisher",
    "Tag",
    "Cluster",
    "Quality ≥",
    "Verified",
  ]);
  await expect(chip(page, "Platform: Windows")).toHaveAttribute("aria-pressed", "true");

  // The numbers that wait on an operator.
  await expect(strip(page).locator("span").first()).toHaveText("Waiting on you");
  await expect(strip(page).getByRole("link")).toHaveText([
    "4 drafts to review",
    "2 figure selections",
    "11 unresolved mentions",
    "1 failed job",
  ]);

  // The line beside the headline, the hits, the footer.
  await expect(results(page)).toContainText(
    "Filters apply to the report as a whole, so a matched passage may not meet every filter by itself.",
  );
  await expect(cards(page)).toHaveCount(4);
  await expect(cards(page).locator("> div:first-child a")).toHaveText(
    FOUR.map((one) => one.title!),
  );
  const first = cards(page).first();
  await expect(first.getByRole("link", { name: "Supply chain implant in build pipelines" })).toHaveAttribute(
    "href",
    "/app/reports/206",
  );
  await expect(first).toContainText("Sample Publisher Five · 2026-10-22 · quality 0.91");
  await expect(first.locator("div").nth(1).locator("> span")).toHaveText([
    "Lazarus Group",
    "31 behaviors · 14 commands and scripts · 4 figures",
  ]);
  const cluster = first.getByRole("link", { name: "cluster · Build pipeline intrusions" });
  await expect(cluster).toHaveAttribute("href", "/app/clusters/1");

  // The passages: what each is, its text, its citation.
  await expect(passages(page, 0)).toHaveCount(3);
  await expect(passages(page, 0).nth(0).locator("> span").first().locator("span")).toHaveText([
    "behavior",
    "",
  ]);
  await expect(passages(page, 0).nth(0)).toContainText(
    "The implant maps a section into the target and redirects an existing thread to it by rewriting the thread context, without creating a remote thread.",
  );
  await expect(passages(page, 0).nth(0).locator("> span").last()).toHaveText("B17 · L96–117");
  await expect(passages(page, 0).nth(1).locator("> span").first().locator("span")).toHaveText([
    "technical detail",
    "API call",
  ]);
  await expect(passages(page, 0).nth(1).locator("> span").nth(1)).toHaveText(
    "NtMapViewOfSection → SetThreadContext → ResumeThread",
  );
  await expect(passages(page, 0).nth(1).locator("> span").last()).toHaveText("L104");
  await expect(passages(page, 0).nth(2).locator("> span").first().locator("span")).toHaveText([
    "figure",
    "Injection routine, decompiled",
  ]);
  await expect(passages(page, 0).nth(2).locator("> span").last()).toHaveText("F3");
  await expect(passages(page, 1).nth(1).locator("> span").first().locator("span")).toHaveText([
    "report text",
    "Process injection",
  ]);
  await expect(passages(page, 2).nth(1).locator("> span").first().locator("span")).toHaveText([
    "name in the report",
    "tool",
  ]);
  await expect(passages(page, 2).nth(1).locator("> span").nth(1)).toHaveText("Sample Injection Toolkit");
  // A hit with no linked actor and no cluster has neither chip.
  await expect(cards(page).nth(3).locator("div").nth(1).locator("> *")).toHaveText([
    "12 behaviors · 9 commands and scripts · 5 figures",
  ]);

  await expect(footer(page)).toHaveText(FOOTER);
  // None of the other states' parts.
  await expect(more(page)).toHaveCount(0);
  await expect(results(page).getByRole("status")).toHaveCount(0);
  await expect(results(page).getByText("No report meets these filters.")).toHaveCount(0);
});

test("a search opened from its address runs once and shows the same result", async ({ page, api }) => {
  await open(page, api);
  await expect(headline(page)).toHaveText(HEADLINE);
  await answered(page);
  const shown = await results(page).innerText();
  // Nothing asks a second time: the page has settled with one search made.
  await page.waitForLoadState("networkidle");
  expect(bodies(api)).toEqual([SAMPLE_BODY]);

  // Reloaded, the address makes the same search, once, to the same result.
  await page.reload();
  await expect(headline(page)).toHaveText(HEADLINE);
  await answered(page);
  await page.waitForLoadState("networkidle");
  expect(bodies(api)).toEqual([SAMPLE_BODY, SAMPLE_BODY]);
  expect(await results(page).innerText()).toBe(shown);
  await expect(box(page)).toHaveValue(QUERY);
  await expect(page).toHaveURL(new RegExp(`${SAMPLE_ADDRESS.replace(/[+?]/g, "\\$&")}$`));
});

test("a citation's link carries the report and the line range, the behavior or the figure", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(cards(page)).toHaveCount(4);
  const cites = results(page).locator("li > span:last-child a");
  await expect(cites).toHaveText([
    "B17",
    "L96–117",
    "L104",
    "F3",
    "B9",
    "L340–351",
    "L338–346",
    "B12",
    "L201–209",
    "L188",
    "L58–64",
  ]);
  expect(await cites.evaluateAll((links) => links.map((link) => link.getAttribute("href")))).toEqual([
    "/app/reports/206?behavior=4117",
    "/app/reports/206/text?lines=96-117",
    "/app/reports/206/text?lines=104",
    "/app/reports/206/figures?figure=3",
    "/app/reports/211?behavior=4209",
    "/app/reports/211/text?lines=340-351",
    "/app/reports/211/text?lines=338-346",
    "/app/reports/210?behavior=4312",
    "/app/reports/210/text?lines=201-209",
    "/app/reports/210/text?lines=188",
    "/app/reports/203/text?lines=58-64",
  ]);

  // By mouse: the range opens the report's full text at those lines. The
  // report's pages are its shell, which reads the report.
  answerReport(api);
  await passages(page, 0).nth(0).getByRole("link", { name: "L96–117" }).click();
  await expect(page).toHaveURL(/\/app\/reports\/206\/text\?lines=96-117$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(REPORT_TITLE);
  // The full text, with the range marked (report.text.spec.ts has the rest).
  await expect(page.locator("#L96")).toHaveAttribute("data-marked", "");
  await expect(page.locator("[data-marked]")).toHaveCount(22);
  // Back is the search again, made again from its address.
  await page.goBack();
  await expect(headline(page)).toHaveText(HEADLINE);
  await expect(box(page)).toHaveValue(QUERY);

  // By keyboard: the behavior's number, then the figure's.
  await passages(page, 0).nth(0).getByRole("link", { name: "B17" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/reports\/206\?behavior=4117$/);
  // The report's evidence, with that behavior's panel open over it.
  await expect(page.locator("main h1")).toHaveText(REPORT_TITLE);
  await expect(page.getByRole("dialog", { name: "Behavior B17 · report-supported" })).toBeVisible();
  await page.goBack();
  await passages(page, 0).nth(2).getByRole("link", { name: "F3" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/reports\/206\/figures\?figure=3$/);
  // By its markup: the viewer that opens hides the page under it from roles.
  await expect(page.locator("main h1")).toHaveText(REPORT_TITLE);
  // The figures, with the viewer on that one.
  await expect(page.getByRole("dialog", { name: "Figure F3 · anchored at L109" })).toBeVisible();
});

test("a hit's title opens the report, and its cluster chip the cluster", async ({ page, api }) => {
  await open(page, api);
  answerReport(api);
  await cards(page).first().getByRole("link", { name: "Supply chain implant in build pipelines" }).click();
  await expect(page).toHaveURL(/\/app\/reports\/206$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(REPORT_TITLE);
  await page.goBack();
  const cluster = cards(page).first().getByRole("link", { name: "cluster · Build pipeline intrusions" });
  answerClusters(
    api,
    new Clusters({
      clusters: [
        { id: 2, name: "Mail tenant consent phishing", notes: null, members: [] },
        { id: 1, name: "Build pipeline intrusions", notes: null, members: [184] },
      ],
    }),
  );
  await cluster.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/clusters\/1$/);
  // Clusters, with that cluster shown.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Clusters");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText("Build pipeline intrusions");
  await expect(page.getByRole("navigation", { name: "Clusters" }).locator('[aria-current="true"]')).toHaveText([
    "Build pipeline intrusions1 report",
  ]);
});

test("words only: the notice, and the headline says so", async ({ page, api }) => {
  await open(page, api, { result: WORDS_ONLY });
  await expect(headline(page)).toHaveText("Top 4 reports · matched by words only · quality 0.30 and above");
  await expect(wordsNotice(page)).toHaveText(
    "Matched by words only. The query could not be matched by meaning, so these reports contain at least one of its words. Reports that describe the same thing in other words may be missing.Search again",
  );
  // It comes before the headline, inside the results.
  await expect(results(page).locator("> *").first()).toHaveAttribute("role", "status");
  await expect(cards(page)).toHaveCount(4);
  await expect(footer(page)).toHaveText(FOOTER);
});

test("'Search again' asks again, and says when it is still by words", async ({ page, api }) => {
  await open(page, api, { result: WORDS_ONLY });
  const again = wordsNotice(page).getByRole("button", { name: "Search again" });
  await expect(again).toBeVisible();
  await expect(wordsNotice(page).getByText("Searched again.")).toHaveCount(0);
  // The second answer is held, so that the search under way can be seen.
  const slow = held();
  api.answer("post", "/search", async () => {
    await slow.promise;
    return WORDS_ONLY;
  });
  await again.focus();
  await page.keyboard.press("Enter");
  await expect(results(page)).toHaveAttribute("aria-busy", "true");
  await expect(again).toHaveAttribute("aria-disabled", "true");
  // The hits stay, since they are of this search; nothing is said yet,
  // and a second press asks nothing more.
  await expect(cards(page)).toHaveCount(4);
  await expect(wordsNotice(page).getByText("Searched again.")).toHaveCount(0);
  await page.keyboard.press("Enter");
  slow.release();
  await expect(wordsNotice(page).getByRole("status")).toHaveText(
    "Searched again. Still matched by words only.",
  );
  await expect(again).toBeFocused();
  await expect(again).toHaveAttribute("aria-disabled", "false");
  expect(bodies(api)).toEqual([SAMPLE_BODY, SAMPLE_BODY]);

  // Another search has not been searched again: the line goes with it.
  await box(page).fill("lsass");
  await page.keyboard.press("Enter");
  await expect.poll(() => searches(api).length).toBe(3);
  await answered(page);
  await expect(wordsNotice(page).getByRole("button", { name: "Search again" })).toBeVisible();
  await expect(wordsNotice(page).getByText("Searched again.")).toHaveCount(0);
});

test("'Search again' that is answered by meaning takes the notice away", async ({ page, api }) => {
  await open(page, api, { result: WORDS_ONLY });
  await expect(wordsNotice(page)).toContainText("Matched by words only.");
  api.answer("post", "/search", RESULTS);
  await wordsNotice(page).getByRole("button", { name: "Search again" }).click();
  await expect(headline(page)).toHaveText(HEADLINE);
  await expect(results(page).getByRole("status")).toHaveCount(0);
  expect(bodies(api)).toEqual([SAMPLE_BODY, SAMPLE_BODY]);
});

test("at the limit: the footer says more match, and 'Show up to 50' asks for 50", async ({ page, api }) => {
  await open(page, api, { result: AT_LIMIT });
  await expect(headline(page)).toHaveText(
    "Top 10 reports · matched by words and by meaning · quality 0.30 and above",
  );
  await expect(cards(page)).toHaveCount(10);
  await expect(footer(page)).toHaveText(
    "These are the 10 best-matching reports, and more reports match. Narrow the search with a filter, or show up to 50. 1 more report matches below quality 0.30.",
  );
  // The button is the last thing in the results.
  await expect(results(page).locator("> *").last().getByRole("button")).toHaveText("Show up to 50");

  // By keyboard. The service has 23 that match.
  api.answer("post", "/search", (call) =>
    (call.body as { limit?: number }).limit === 50 ? result(hits(23), { below_quality: 0 }) : AT_LIMIT,
  );
  await more(page).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`${SAMPLE_ADDRESS.replace(/[+?]/g, "\\$&")}&limit=50$`));
  await expect(headline(page)).toHaveText(
    "Top 23 reports · matched by words and by meaning · quality 0.30 and above",
  );
  expect(bodies(api)).toEqual([SAMPLE_BODY, { ...SAMPLE_BODY, limit: 50 }]);
  await expect(cards(page)).toHaveCount(23);
  await expect(footer(page)).toHaveText("A search returns the 50 best-matching reports; this one found 23.");
  await expect(more(page)).toHaveCount(0);
  // The button went with its list: the results' heading has the focus.
  await expect(headline(page)).toBeFocused();

  // Back is the ten again; the address with the limit loads by itself.
  await page.goBack();
  await expect(cards(page)).toHaveCount(10);
  await expect(more(page)).toBeVisible();
  await page.goForward();
  await expect(cards(page)).toHaveCount(23);
  await page.reload();
  await expect(cards(page)).toHaveCount(23);
  expect(bodies(api).at(-1)).toEqual({ ...SAMPLE_BODY, limit: 50 });
});

test("with 50 asked for and more to come, there is no button", async ({ page, api }) => {
  await open(page, api, {
    address: `${SAMPLE_ADDRESS}&limit=50`,
    result: result(hits(50), { has_more: true, below_quality: 0 }),
  });
  await expect(cards(page)).toHaveCount(50);
  await expect(footer(page)).toHaveText(
    "These are the 50 best-matching reports, and more reports match. Narrow the search with a filter.",
  );
  await expect(more(page)).toHaveCount(0);
  expect(bodies(api)).toEqual([{ ...SAMPLE_BODY, limit: 50 }]);
});

test("filters only: newest first, no passages, and no query is sent", async ({ page, api }) => {
  await open(page, api, { address: FILTERS_ADDRESS, result: FILTERS_ONLY });
  await expect(headline(page)).toHaveText("4 reports · newest first · quality 0.30 and above");
  expect(bodies(api)).toEqual([{ filters: SAMPLE_FILTERS }]);
  await expect(box(page)).toHaveValue("");
  await expect(cards(page).locator("> div:first-child a")).toHaveText([
    "Edge device persistence in telecom networks",
    "Help desk social engineering to cloud takeover",
    "Supply chain implant in build pipelines",
    "Kernel callback removal in recent intrusions",
  ]);
  await expect(results(page).getByRole("list")).toHaveCount(0);
  await expect(footer(page)).toHaveText(
    "Every report that meets the filters. Without a query there are no matched passages. 1 more report meets the filters below quality 0.30.",
  );
  // `semantic` is false without a query, and that is not "words only".
  await expect(results(page).getByRole("status")).toHaveCount(0);
});

test("filters only, cut off: the footer says so and 'Show up to 50' asks for 50", async ({ page, api }) => {
  await open(page, api, {
    address: FILTERS_ADDRESS,
    result: result(
      hits(10).map((one) => ({ ...one, snippets: [], score: null })),
      { has_more: true, semantic: false, below_quality: 0 },
    ),
  });
  await expect(footer(page)).toHaveText(
    "These are the newest 10 reports that meet the filters, and more reports meet them. Narrow the search with a filter, or show up to 50. Without a query there are no matched passages.",
  );
  await more(page).click();
  await expect.poll(() => bodies(api).at(-1)).toEqual({ filters: SAMPLE_FILTERS, limit: 50 });
});

test("no results: the empty state, its footer and its link", async ({ page, api }) => {
  await open(page, api, { address: FILTERS_ADDRESS, result: NO_RESULTS });
  await expect(headline(page)).toHaveText("No reports · quality 0.30 and above");
  await expect(cards(page)).toHaveCount(0);
  const empty = results(page).locator("> div").last();
  await expect(empty).toHaveText(
    "No report meets these filters.A report has to meet every filter. Only reports that are ready are searched; a report still being reviewed or enriched is not.Clear the search and filters",
  );
  await expect(footer(page)).toHaveText(
    '1 report meets the filters below quality 0.30; lower "Quality ≥" to include it.',
  );
  await expect(more(page)).toHaveCount(0);
  // The link leaves for Reports with nothing chosen.
  answerReports(api);
  const link = empty.getByRole("link", { name: "Clear the search and filters" });
  await expect(link).toHaveAttribute("href", "/app/reports");
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Report inventory · newest first");
  await expect(chips(page).locator('button[aria-pressed="true"]')).toHaveCount(0);
});

test("no results for a query, with nothing below the threshold: no footer", async ({ page, api }) => {
  await open(page, api, { result: result([], { below_quality: 0, min_quality: 0 }), address: "/app/search?q=zebra&quality=0" });
  await expect(headline(page)).toHaveText("No reports · quality 0 and above");
  await expect(results(page).getByText("No report meets these filters.")).toBeVisible();
  await expect(footer(page)).toHaveCount(0);
  expect(bodies(api)).toEqual([{ query: "zebra", filters: { min_quality: 0 } }]);
  await expect(chip(page, "Quality ≥ 0")).toHaveAttribute("aria-pressed", "true");
});

// What a hit may lack, and text that is not to be trusted.

test("a hit with nothing but its number, a passage of an unknown kind, and counts of one", async ({
  page,
  api,
}) => {
  await open(page, api, {
    counts: {
      reports: { ...COUNTS.reports, awaiting_review: 1, awaiting_figure_selection: 1, failed: 2, ready: 1 },
      unresolved_mentions: 1,
    },
    result: result(
      [
        hit(7, {
          title: null,
          publisher: null,
          published_on: null,
          quality: 0.3,
          cluster_id: 4,
          cluster_name: null,
          actors: ["APT29", "FIN7"],
          summary: { behaviors: 1, technical_details: 1, commands: 1, figures: 1, techniques: 0 },
          snippets: [
            snippet("section", 1, "Text with no heading and no place.", {}),
            { ...snippet("section", 2, "A passage of a new kind.", { heading: "Step 2", start_line: 5, end_line: 5 }), kind: "procedure_step" },
            snippet("behavior", 3, "A behavior cited to a figure.", {
              behavior_ordinal: 2,
              figure_id: 9,
              figure_ordinal: 4,
            }),
          ],
        }),
      ],
      { below_quality: 0 },
    ),
  });
  await expect(headline(page)).toHaveText("Top 1 report · matched by words and by meaning · quality 0.30 and above");
  await expect(page.getByRole("searchbox", { name: /of 1 ready report$/ })).toBeVisible();
  await expect(strip(page).getByRole("link")).toHaveText([
    "1 draft to review",
    "1 figure selection",
    "1 unresolved mention",
    "2 failed jobs",
  ]);
  const card = cards(page).first();
  await expect(card.getByRole("link", { name: "Report 7", exact: true })).toHaveAttribute("href", "/app/reports/7");
  await expect(card.locator("> div").first().locator("> span")).toHaveText("quality 0.30");
  await expect(card.locator("> div").nth(1).locator("> *")).toHaveText([
    "APT29",
    "FIN7",
    "cluster · 4",
    "1 behavior · 1 command or script · 1 figure",
  ]);
  // A passage with no place has no citation.
  await expect(passages(page, 0).nth(0).locator("> span")).toHaveCount(2);
  await expect(passages(page, 0).nth(0).getByRole("link")).toHaveCount(0);
  await expect(passages(page, 0).nth(1).locator("> span").first().locator("span")).toHaveText([
    "procedure step",
    "Step 2",
  ]);
  await expect(passages(page, 0).nth(1).locator("> span").last()).toHaveText("L5");
  await expect(passages(page, 0).nth(2).locator("> span").last()).toHaveText("B2 · F4");
  await expect(passages(page, 0).nth(2).getByRole("link", { name: "F4" })).toHaveAttribute(
    "href",
    "/app/reports/7/figures?figure=4",
  );
  await expect(footer(page)).toHaveText("A search returns the 10 best-matching reports; this one found 1.");
});

test("markup in a title, a name, a heading and a passage shows as text", async ({ page, api }) => {
  const html = '<img src=x onerror="window.__hit=1"><b>bold</b>';
  const markdown = "**strong** [link](javascript:alert(1)) ![image](https://example.invalid/x.png)";
  await open(page, api, {
    result: result([
      hit(9, {
        title: `${html} ${markdown}`,
        publisher: `<script>window.__hit=1</script> ${markdown}`,
        actors: [`<i>actor</i> ${markdown}`],
        cluster_id: 2,
        cluster_name: `<u>cluster</u> ${markdown}`,
        snippets: [
          snippet("section", 1, `${html} ${markdown}`, {
            heading: `<h1>heading</h1> ${markdown}`,
            start_line: 1,
            end_line: 2,
          }),
          snippet("technical_detail", 2, `${html} \`code\``, { detail_kind: "<b>kind</b>", start_line: 3, end_line: 3 }),
        ],
      }),
    ]),
  });
  const card = cards(page).first();
  await expect(card.getByRole("link").first()).toHaveText(`${html} ${markdown}`);
  await expect(card).toContainText(`<script>window.__hit=1</script> ${markdown} · 2026-11-02`);
  await expect(card).toContainText(`<i>actor</i> ${markdown}`);
  await expect(card).toContainText(`cluster · <u>cluster</u> ${markdown}`);
  await expect(passages(page, 0).nth(0)).toContainText(`<h1>heading</h1> ${markdown}`);
  await expect(passages(page, 0).nth(0).locator("> span").nth(1)).toHaveText(`${html} ${markdown}`);
  await expect(passages(page, 0).nth(1).locator("> span").first()).toContainText("<b>kind</b>");
  // Nothing of it became an element, and nothing of it ran.
  await expect(results(page).locator("article").locator("img, script, b, i, u, strong, em, code, h1")).toHaveCount(0);
  await expect(results(page).locator('a[href^="javascript"], a[href*="example.invalid"]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __hit?: number }).__hit)).toBeUndefined();
});

test("a refusal's message with markup shows as text, in the results' place", async ({ page, api }) => {
  const message = 'limit <b>must</b> be [less](javascript:alert(1)) <img src=x onerror="window.__hit=1">';
  await open(page, api);
  api.answer("post", "/search", () => refuse(422, "invalid_request", message));
  await box(page).fill("other");
  await page.keyboard.press("Enter");
  await expect(results(page).getByRole("heading", { level: 1 })).toHaveText("The page could not be loaded");
  await expect(results(page)).toContainText(message);
  await expect(results(page).locator("b, img")).toHaveCount(0);
  await expect(cards(page)).toHaveCount(0);
  // It is not tried again, and the search box is still there to search with.
  await page.waitForLoadState("networkidle");
  expect(searches(api)).toHaveLength(2);
  api.answer("post", "/search", RESULTS);
  await box(page).fill("another");
  await searchButton(page).click();
  await expect(headline(page)).toHaveText(HEADLINE);
  expect(await page.evaluate(() => (window as unknown as { __hit?: number }).__hit)).toBeUndefined();
});

// The search box.

test("a query typed and searched for is in the address and in the request, by Enter and by the button", async ({
  page,
  api,
}) => {
  await open(page, api, { address: `${SAMPLE_ADDRESS}&limit=50` });
  await expect(headline(page)).toHaveText(HEADLINE);
  await box(page).fill("  credential theft & more  ");
  // Typing searches nothing.
  await page.waitForLoadState("networkidle");
  expect(searches(api)).toHaveLength(1);
  await page.keyboard.press("Enter");
  // The filters stay; the limit is the service's own again.
  await expect(page).toHaveURL(
    /\/app\/search\?q=credential\+theft\+%26\+more&platform=Windows&technique=T1055$/,
  );
  await expect.poll(() => bodies(api).at(-1)).toEqual({
    query: "credential theft & more",
    filters: SAMPLE_FILTERS,
  });
  await expect(box(page)).toHaveValue("credential theft & more");
  await expect(box(page)).toBeFocused();

  // The button; Tab goes from the field to it, and Space presses it.
  await box(page).fill("lsass");
  await page.keyboard.press("Tab");
  await expect(searchButton(page)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page).toHaveURL(/\/app\/search\?q=lsass&platform=Windows&technique=T1055$/);
  await expect.poll(() => bodies(api).at(-1)).toEqual({ query: "lsass", filters: SAMPLE_FILTERS });
  expect(searches(api)).toHaveLength(3);

  // Back is the search before, with its query in the box.
  await page.goBack();
  await expect(box(page)).toHaveValue("credential theft & more");
  await expect.poll(() => bodies(api).at(-1)).toEqual({
    query: "credential theft & more",
    filters: SAMPLE_FILTERS,
  });

  // An empty box searches without a query.
  await box(page).fill("");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/search\?platform=Windows&technique=T1055$/);
  await expect.poll(() => bodies(api).at(-1)).toEqual({ filters: SAMPLE_FILTERS });
  await expect(headline(page)).toHaveText("4 reports · newest first · quality 0.30 and above");
});

test("'Search' with nothing changed makes the same search again", async ({ page, api }) => {
  await open(page, api);
  await expect(headline(page)).toHaveText(HEADLINE);
  await answered(page);
  await searchButton(page).click();
  await expect.poll(() => searches(api).length).toBe(2);
  await answered(page);
  expect(bodies(api)).toEqual([SAMPLE_BODY, SAMPLE_BODY]);
  await expect(cards(page)).toHaveCount(4);
  await expect(page).toHaveURL(new RegExp(`${SAMPLE_ADDRESS.replace(/[+?]/g, "\\$&")}$`));
});

test("'Clear' leaves for Reports with no search and no filter", async ({ page, api }) => {
  await open(page, api);
  answerReports(api);
  await page.getByRole("main").getByRole("link", { name: "Clear", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Report inventory · newest first");
  await expect(chips(page).locator('button[aria-pressed="true"]')).toHaveCount(0);
});

test("an address the service would refuse parts of makes the search of the rest", async ({ page, api }) => {
  await open(page, api, {
    address: "/app/search?q=%20%20&limit=999&technique=nonsense&quality=7&cluster=abc&platform=Linux",
    result: FILTERS_ONLY,
  });
  await expect(headline(page)).toHaveText("4 reports · newest first · quality 0.30 and above");
  expect(bodies(api)).toEqual([{ filters: { platforms: ["Linux"] } }]);
});

// The filter chips on this page.

test("a filter chosen in its picker is in the address and in the next request", async ({ page, api }) => {
  await open(page, api);
  await expect(headline(page)).toHaveText(HEADLINE);
  const entries = await page.evaluate(() => history.length);
  // Text typed and not searched for stays in the box and out of the search.
  await box(page).fill("typed and not searched");
  await chip(page, "Publisher").click();
  await value(page, "Publisher", "Sample Publisher Two").click();
  await expect(page).toHaveURL(/&technique=T1055&publisher=Sample\+Publisher\+Two$/);
  await expect.poll(() => bodies(api).at(-1)).toEqual({
    query: QUERY,
    filters: { ...SAMPLE_FILTERS, publisher: "Sample Publisher Two" },
  });
  await expect(chip(page, "Publisher: Sample Publisher Two")).toHaveAttribute("aria-pressed", "true");
  await expect(box(page)).toHaveValue("typed and not searched");
  // The picker stays open over the new result.
  await expect(panel(page, "Publisher")).toBeVisible();
  await expect(headline(page)).toHaveText(HEADLINE);

  // Several values, by keyboard: each is a search.
  await chip(page, "Platform: Windows").click();
  await value(page, "Platform", "Linux").focus();
  await page.keyboard.press("Space");
  await expect.poll(() => bodies(api).at(-1)).toEqual({
    query: QUERY,
    filters: { platforms: ["Windows", "Linux"], techniques: ["T1055"], publisher: "Sample Publisher Two" },
  });
  await expect(chip(page, "Platform: Windows and Linux")).toBeVisible();
  expect(searches(api)).toHaveLength(3);
  // A filter change replaces the entry: Back leaves the page it came from.
  expect(await page.evaluate(() => history.length)).toBe(entries);
});

test("'✕' and 'Clear this filter' take a filter off and search again", async ({ page, api }) => {
  await open(page, api);
  await expect(headline(page)).toHaveText(HEADLINE);
  await remove(page, "Platform: Windows").click();
  await expect(page).toHaveURL(/\/app\/search\?q=[^&]+&technique=T1055$/);
  await expect.poll(() => bodies(api).at(-1)).toEqual({ query: QUERY, filters: { techniques: ["T1055"] } });
  await chip(page, "Technique: T1055 and sub-techniques").click();
  await panelButton(page, "Technique", "Clear this filter").click();
  await expect(page).toHaveURL(/\/app\/search\?q=[^&]+$/);
  await expect.poll(() => bodies(api).at(-1)).toEqual({ query: QUERY });
  expect(searches(api)).toHaveLength(3);
  await expect(chips(page).locator('button[aria-pressed="true"]')).toHaveCount(0);
});

const KINDS = [
  "Platform",
  "Technique",
  "Published",
  "Actor",
  "Tool",
  "Publisher",
  "Tag",
  "Cluster",
  "Quality ≥",
  "Verified",
];

test("each of the ten chips opens its picker here, and Escape gives the focus back", async ({ page, api }) => {
  await open(page, api, { address: "/app/search?q=lsass" });
  await expect(headline(page)).toHaveText(HEADLINE);
  await expect(chips(page).locator("button")).toHaveText(KINDS);
  for (const name of KINDS) {
    const title = name === "Quality ≥" ? "Quality" : name;
    const button = chip(page, name);
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(openPanels(page)).toHaveCount(1);
    await expect(panel(page, title).locator("h2")).toHaveText(title);
    await expect(button).toHaveAttribute("aria-expanded", "true");
    // The picker is under the chips, before the numbers and the results.
    await expect(chips(page).locator("xpath=following-sibling::*[1]")).toHaveAttribute("aria-label", title);
    await page.keyboard.press("Escape");
    await expect(openPanels(page)).toHaveCount(0);
    await expect(button).toBeFocused();
  }
  // Opening and closing pickers searched nothing.
  expect(searches(api)).toHaveLength(1);
});

for (const [state, given] of [
  ["with results", { result: RESULTS }],
  ["with no results", { result: NO_RESULTS }],
  ["with the search failed", { result: undefined }],
] as const) {
  test(`Escape closes a find list first and the picker second, ${state}`, async ({ page, api }) => {
    await open(page, api, { address: "/app/search?q=lsass", ...given });
    if (given.result === undefined) {
      api.answer("post", "/search", () => refuse(422, "invalid_request", "The query is not valid."));
      await page.reload();
      await expect(results(page)).toContainText("The query is not valid.");
    } else {
      await expect(headline(page)).toBeVisible();
    }
    await chip(page, "Actor").focus();
    await page.keyboard.press("Enter");
    const field = page.getByRole("combobox", { name: "Find an actor by name or alias" });
    await expect(field).toBeFocused();
    // A list with something in it, then one with nothing.
    const listed = [
      ["fin", page.getByRole("option", { name: "FIN7", exact: true })],
      ["zzz", page.getByText('Nothing found for "zzz".')],
    ] as const;
    for (const [typed, shown] of listed) {
      await field.fill(typed);
      await expect(shown).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(shown).toBeHidden();
      await expect(panel(page, "Actor")).toBeVisible();
    }
    await page.keyboard.press("Escape");
    await expect(openPanels(page)).toHaveCount(0);
    await expect(chip(page, "Actor")).toBeFocused();
    // The page is where it was.
    await expect(page).toHaveURL(/\/app\/search\?q=lsass$/);
  });
}

test("at 20 values a filter refuses one more, and the search is not made again", async ({ page, api }) => {
  const twenty = Array.from({ length: 20 }, (_, index) => `platform=${encodeURIComponent(`value ${index + 1}`)}`).join("&");
  await open(page, api, { address: `/app/search?q=lsass&${twenty}` });
  await expect(headline(page)).toHaveText(HEADLINE);
  await chips(page).locator("button").filter({ hasText: /^Platform: / }).first().click();
  await expect(
    panel(page, "Platform").getByText("This filter has 20 values, the most it takes. Remove one to add another."),
  ).toHaveCSS("color", "rgb(246, 189, 107)");
  await value(page, "Platform", "Linux").click();
  await expect(panel(page, "Platform").locator('[role="alert"]')).toHaveText(
    "A filter takes at most 20 values. Remove one to add another.",
  );
  await page.waitForLoadState("networkidle");
  expect(searches(api)).toHaveLength(1);
  expect((bodies(api)[0] as { filters: { platforms: string[] } }).filters.platforms).toHaveLength(20);
});

// Slow answers, answers out of order, leaving.

test("while another search is read, nothing of the last one is shown or offered", async ({ page, api }) => {
  await open(page, api, { result: AT_LIMIT });
  await expect(cards(page)).toHaveCount(10);
  await expect(more(page)).toBeVisible();
  const slow = held();
  api.answer("post", "/search", async () => {
    await slow.promise;
    return WORDS_ONLY;
  });
  await box(page).fill("lsass");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/search\?q=lsass&/);
  // The hits, the footer and "Show up to 50" were of the search before.
  await expect(headline(page)).toHaveText("Searching…");
  await expect(results(page)).toHaveAttribute("aria-busy", "true");
  await expect(cards(page)).toHaveCount(0);
  await expect(footer(page)).toHaveCount(0);
  await expect(more(page)).toHaveCount(0);
  await expect(results(page).getByRole("status")).toHaveCount(0);
  slow.release();
  await expect(headline(page)).toHaveText("Top 4 reports · matched by words only · quality 0.30 and above");
  await expect(cards(page)).toHaveCount(4);
  await expect(more(page)).toHaveCount(0);
});

test("a slow answer for an older search never replaces a newer one, and is given up", async ({ page, api }) => {
  await open(page, api);
  await expect(headline(page)).toHaveText(HEADLINE);
  const slow = held();
  api.answer("post", "/search", async (call) => {
    const query = (call.body as { query?: string }).query;
    if (query === "first") {
      await slow.promise;
      return AT_LIMIT;
    }
    return result(hits(2), { below_quality: 0 });
  });
  await box(page).fill("first");
  await page.keyboard.press("Enter");
  await expect.poll(() => searches(api).length).toBe(2);
  await box(page).fill("second");
  await page.keyboard.press("Enter");
  await expect(headline(page)).toHaveText("Top 2 reports · matched by words and by meaning · quality 0.30 and above");
  // The first was given up when the second was asked for.
  await expect.poll(() => searches(api)[1]!.aborted).toBe(true);
  slow.release();
  await page.waitForLoadState("networkidle");
  await expect(cards(page)).toHaveCount(2);
  await expect(more(page)).toHaveCount(0);
  await expect(box(page)).toHaveValue("second");
});

test("leaving the page gives the search up", async ({ page, api }) => {
  await signIn(page, api);
  answerReports(api);
  const slow = held();
  api.answer("post", "/search", async () => {
    await slow.promise;
    return RESULTS;
  });
  await page.goto(SAMPLE_ADDRESS);
  await expect(headline(page)).toHaveText("Searching…");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Reports" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect.poll(() => searches(api)[0]!.aborted).toBe(true);
  slow.release();
});

// Failures.

test("a search that fails before it has answered says so in the results' place, and is tried again", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await signIn(page, api);
  answerReports(api);
  answerPickers(api);
  let up = false;
  api.answer("post", "/search", () => (up ? RESULTS : down()));
  await page.goto(SAMPLE_ADDRESS);
  const state = results(page);
  await expect(state.getByRole("heading", { level: 1 })).toHaveText("The page could not be loaded");
  await expect(state).toContainText("The service is not available.");
  await expect(state).toContainText("The page tries again in 5 seconds.");
  // The rest of the page is there: the box, the chips, the numbers.
  await expect(box(page)).toHaveValue(QUERY);
  await expect(chip(page, "Platform: Windows")).toBeVisible();
  await expect(strip(page).getByRole("link")).toHaveCount(4);
  await expect(notice(page)).toHaveCount(0);
  expect(searches(api)).toHaveLength(1);

  // The waits of design 8.6: 5 seconds, then 10.
  await page.clock.runFor(5000);
  await expect.poll(() => searches(api).length).toBe(2);
  await expect(state).toContainText("The page tries again in 10 seconds.");
  await page.clock.runFor(9000);
  expect(searches(api)).toHaveLength(2);
  up = true;
  await page.clock.runFor(1000);
  await expect(headline(page)).toHaveText(HEADLINE);
  await expect(cards(page)).toHaveCount(4);
  expect(bodies(api)).toEqual([SAMPLE_BODY, SAMPLE_BODY, SAMPLE_BODY]);
});

test("'Try again now' searches at once, and a filter chosen meanwhile searches for itself", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await signIn(page, api);
  answerReports(api);
  answerPickers(api);
  let up = false;
  api.answer("post", "/search", () => (up ? RESULTS : noAnswer()));
  await page.goto(SAMPLE_ADDRESS);
  await expect(results(page)).toContainText("No connection to the service.");
  await results(page).getByRole("button", { name: "Try again now" }).click();
  await expect.poll(() => searches(api).length).toBe(2);
  await expect(results(page)).toContainText("The page tries again in 10 seconds.");
  // The search is changed while the last one waits: the new one is asked
  // at once, and the old one's try does not come after it.
  up = true;
  await remove(page, "Platform: Windows").click();
  await expect(headline(page)).toHaveText(HEADLINE);
  expect(searches(api)).toHaveLength(3);
  await page.clock.runFor(60_000);
  expect(searches(api)).toHaveLength(3);
});

test("too many requests: the search waits as long as the service asked", async ({ page, api }) => {
  await stopClock(page);
  await signIn(page, api);
  answerReports(api);
  let refused = true;
  api.answer("post", "/search", () => (refused ? limited(60) : RESULTS));
  await page.goto(SAMPLE_ADDRESS);
  await expect(results(page)).toContainText("Too many requests.");
  await expect(results(page)).toContainText("The page tries again in 60 seconds.");
  refused = false;
  await page.clock.runFor(59_000);
  expect(searches(api)).toHaveLength(1);
  await page.clock.runFor(1000);
  await expect(headline(page)).toHaveText(HEADLINE);
  expect(searches(api)).toHaveLength(2);
});

test("a search that fails when the tab is seen again keeps its result under the notice", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await signIn(page, api);
  answerReports(api);
  let up = true;
  api.answer("post", "/search", () => (up ? RESULTS : down()));
  await page.goto(SAMPLE_ADDRESS);
  await expect(cards(page)).toHaveCount(4);
  await answered(page);

  up = false;
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notice(page)).toContainText("The service is not available.");
  await expect(notice(page)).toContainText("What you see was loaded earlier.");
  await expect(notice(page)).toContainText("The page tries again in 5 seconds.");
  // The result is of this same search, and stays.
  await expect(cards(page)).toHaveCount(4);
  await expect(headline(page)).toHaveText(HEADLINE);
  expect(searches(api)).toHaveLength(2);
  up = true;
  await notice(page).getByRole("button", { name: "Try again now" }).click();
  await expect(notice(page)).toHaveCount(0);
  expect(searches(api)).toHaveLength(3);
  await expect(cards(page)).toHaveCount(4);
});

test("the tab seen again reads the search, the numbers and the releases once more", async ({ page, api }) => {
  await open(page, api);
  await expect(cards(page)).toHaveCount(4);
  await answered(page);
  await page.waitForLoadState("networkidle");
  await setVisible(page, false);
  await setVisible(page, true);
  await expect.poll(() => searches(api).length).toBe(2);
  await expect.poll(() => api.calls("get", "/counts").length).toBe(2);
  await expect.poll(() => api.calls("get", "/attack/versions").length).toBe(2);
  expect(bodies(api)).toEqual([SAMPLE_BODY, SAMPLE_BODY]);
  await expect(cards(page)).toHaveCount(4);
});

test("the page does not poll", async ({ page, api }) => {
  await stopClock(page);
  await open(page, api);
  await expect(cards(page)).toHaveCount(4);
  await answered(page);
  const made = api.log().length;
  await page.clock.runFor(10 * 60_000);
  expect(api.log()).toHaveLength(made);
});

test("the numbers cannot be read when the page opens: the whole page says so, and is tried again", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await signIn(page, api);
  answerReports(api);
  api.answer("post", "/search", RESULTS);
  let up = false;
  api.answer("get", "/counts", () => (up ? COUNTS : down()));
  await page.goto(SAMPLE_ADDRESS);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("The page could not be loaded");
  await expect(main).toContainText("The page tries again in 5 seconds.");
  await expect(box(page)).toHaveCount(0);
  up = true;
  await page.clock.runFor(5000);
  await expect(headline(page)).toHaveText(HEADLINE);
  await expect(box(page)).toHaveValue(QUERY);
});

test("the numbers refused: the whole page, in the service's words", async ({ page, api }) => {
  await signIn(page, api);
  answerReports(api);
  api.answer("post", "/search", RESULTS);
  api.answer("get", "/counts", () => refuse(403, "forbidden", "This key may not do that."));
  await page.goto(SAMPLE_ADDRESS);
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText(
    "This key cannot open After a search",
  );
});

for (const [what, path] of [
  ["numbers", "/counts"],
  ["releases", "/attack/versions"],
] as const) {
  test(`the ${what} fail beside a result that is shown: a notice says so, and its retry reads them`, async ({
    page,
    api,
  }) => {
    await stopClock(page);
    await signIn(page, api);
    answerReports(api);
    api.answer("post", "/search", RESULTS);
    let up = what === "numbers";
    const good = what === "numbers" ? COUNTS : RELEASES;
    api.answer("get", path, () => (up ? good : down()));
    await page.goto(SAMPLE_ADDRESS);
    await expect(cards(page)).toHaveCount(4);
    if (what === "numbers") {
      // The numbers were read; they fail when the tab is seen again.
      await answered(page);
      up = false;
      await setVisible(page, false);
      await setVisible(page, true);
    }
    await expect(notice(page)).toContainText("The service is not available.");
    await expect(notice(page)).toContainText("The page tries again in 5 seconds.");
    await expect(cards(page)).toHaveCount(4);
    const made = api.calls("get", path).length;
    up = true;
    await notice(page).getByRole("button", { name: "Try again now" }).click();
    await expect(notice(page)).toHaveCount(0);
    expect(api.calls("get", path)).toHaveLength(made + 1);
  });
}

test("a search refused under its result, with the releases failing too: both are said", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await open(page, api);
  await expect(cards(page)).toHaveCount(4);
  await answered(page);
  api.answer("post", "/search", () => refuse(422, "invalid_request", "The query is not valid."));
  api.answer("get", "/attack/versions", down);
  await setVisible(page, false);
  await setVisible(page, true);
  // The refusal is in the results' place, and the releases' failure in
  // the notice over the page.
  await expect(results(page).getByRole("heading", { level: 1 })).toHaveText("The page could not be loaded");
  await expect(results(page)).toContainText("The query is not valid.");
  await expect(cards(page)).toHaveCount(0);
  await expect(notice(page)).toContainText("The service is not available.");
  await expect(notice(page)).toContainText("The page tries again in 5 seconds.");
});

// The key.

test("a key refused in the middle opens the key dialog; the page stays, and a new key searches again", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await open(page, api);
  await expect(cards(page)).toHaveCount(4);
  await answered(page);
  await expect(page.getByRole("banner").getByRole("link", { name: "Add report" })).toBeVisible();

  let refused = true;
  api.answer("post", "/search", () => (refused ? unauthenticated() : RESULTS));
  await setVisible(page, false);
  await setVisible(page, true);
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  expect(await storedKey(page)).toBeNull();
  // The page keeps what it shows, hides what needs a role, and asks
  // nothing more without a key.
  await expect(page.locator("article")).toHaveCount(4);
  await expect(page.locator("header").getByText("Add report")).toHaveCount(0);
  await expect(page.locator('nav[aria-label="Waiting on an operator"] a')).toHaveCount(0);
  const before = api.log().length;
  await page.clock.runFor(120_000);
  expect(api.log()).toHaveLength(before);

  // A reader's key: the search is made again with it.
  refused = false;
  api.answer("get", "/keys/current", READER);
  await dialog.getByRole("textbox", { name: "API key" }).fill("ltdb_reader");
  await page.keyboard.press("Enter");
  await expect(keyInUse(page, READER)).toBeVisible();
  await page.clock.runFor(1000);
  await expect(dialog).toBeHidden();
  await expect.poll(() => searches(api).at(-1)!.key).toBe("ltdb_reader");
  await expect.poll(() => api.calls("get", "/counts").at(-1)!.key).toBe("ltdb_reader");
  expect(bodies(api).at(-1)).toEqual(SAMPLE_BODY);
  await expect(cards(page)).toHaveCount(4);
  await expect(headline(page)).toHaveText(HEADLINE);
  await expect(page.getByRole("banner").getByRole("link", { name: "Add report" })).toHaveCount(0);
  await expect(strip(page).getByRole("link")).toHaveCount(0);
  await expect(strip(page).locator("span").first()).toHaveText("Waiting on an operator");
});

test("with the key dialog closed, a search asks the service nothing and opens the dialog again", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(cards(page)).toHaveCount(4);
  await answered(page);
  api.answer("post", "/search", unauthenticated);
  await searchButton(page).click();
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  const made = api.log().length;
  // The page is still there to read; a new search goes nowhere.
  await expect(cards(page)).toHaveCount(4);
  await box(page).fill("another");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  expect(api.log()).toHaveLength(made);
  // Under the dialog the page is found by its markup, not by its roles.
  await expect(page.locator('section[aria-label="Matching reports"] h1')).toHaveText(
    "Not searched yet",
  );
  await expect(page.locator("article")).toHaveCount(0);
});

test("a key refused as the page opens: the dialog, nothing shown, and a new key makes the search", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  let refused = true;
  const answer = <T,>(good: T) => () => (refused ? unauthenticated() : good);
  api.answer("get", "/keys/current", answer(OPERATOR));
  api.answer("post", "/search", answer(RESULTS));
  api.answer("get", "/counts", answer(COUNTS));
  api.answer("get", "/attack/versions", answer(RELEASES));
  await page.goto(SAMPLE_ADDRESS);
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  // Nothing of the page is under it, and nothing more is asked.
  await expect(page.locator("main")).toHaveText("");
  const before = api.log().length;
  refused = false;
  await dialog.getByRole("textbox", { name: "API key" }).fill("ltdb_operator");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(headline(page)).toHaveText(HEADLINE);
  await expect(cards(page)).toHaveCount(4);
  // The search of the address, once, with the new key.
  const made = searches(api).filter((call) => call.key === "ltdb_operator");
  expect(made.map((call) => call.body)).toEqual([SAMPLE_BODY]);
  expect(api.log().length).toBeGreaterThan(before);
  await expect(page).toHaveURL(new RegExp(`${SAMPLE_ADDRESS.replace(/[+?]/g, "\\$&")}$`));
});

// Roles.

for (const who of [READER, SUBMITTER, OPERATOR]) {
  test(`a ${who.role} sees the search; "Add report" and the queue's links follow the role`, async ({
    page,
    api,
  }) => {
    await open(page, api, { who });
    await expect(headline(page)).toHaveText(HEADLINE);
    await expect(cards(page)).toHaveCount(4);
    // The hits' links are the same for every role.
    await expect(cards(page).first().getByRole("link")).toHaveCount(6);
    const add = page.getByRole("banner").getByRole("link", { name: "Add report" });
    if (who.role === "reader") await expect(add).toHaveCount(0);
    else await expect(add).toHaveAttribute("href", "/app/reports/new");
    if (who.role === "operator") {
      await expect(strip(page).locator("span").first()).toHaveText("Waiting on you");
      const links = strip(page).getByRole("link");
      await expect(links).toHaveCount(4);
      for (const href of await links.evaluateAll((all) => all.map((one) => one.getAttribute("href")))) {
        expect(href).toBe("/app/review");
      }
      // The review queue reads what waits.
      answerQueue(api);
      await links.first().click();
      await expect(page).toHaveURL(/\/app\/review$/);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Review queue");
    } else {
      await expect(strip(page).locator("span").first()).toHaveText("Waiting on an operator");
      await expect(strip(page).getByRole("link")).toHaveCount(0);
      await expect(strip(page)).toContainText("4 drafts to review");
      await expect(strip(page)).toContainText("1 failed job");
    }
  });
}

// The keyboard.

test("Tab goes through the page in the order it is drawn", async ({ page, api }) => {
  await open(page, api, { result: result([FOUR[0]!], { has_more: true, semantic: false }) });
  await expect(cards(page)).toHaveCount(1);
  const card = cards(page).first();
  const order = [
    page.getByRole("banner").getByRole("link", { name: "Add report" }),
    box(page),
    searchButton(page),
    page.getByRole("main").getByRole("link", { name: "Clear", exact: true }),
    chip(page, "Platform: Windows"),
    remove(page, "Platform: Windows"),
    chip(page, "Technique: T1055 and sub-techniques"),
    remove(page, "Technique: T1055 and sub-techniques"),
    ...KINDS.slice(2).map((name) => chip(page, name)),
    ...[0, 1, 2, 3].map((index) => strip(page).getByRole("link").nth(index)),
    wordsNotice(page).getByRole("button", { name: "Search again" }),
    card.getByRole("link", { name: "Supply chain implant in build pipelines" }),
    card.getByRole("link", { name: "cluster · Build pipeline intrusions" }),
    card.getByRole("link", { name: "B17" }),
    card.getByRole("link", { name: "L96–117" }),
    card.getByRole("link", { name: "L104" }),
    card.getByRole("link", { name: "F3" }),
    more(page),
  ];
  await keyInUse(page).focus();
  for (const target of order) {
    await page.keyboard.press("Tab");
    await expect(target).toBeFocused();
  }
});

test("text typed and not searched for does not come back with its address", async ({ page, api }) => {
  await open(page, api, { address: "/app/search?q=alpha" });
  await expect(box(page)).toHaveValue("alpha");
  await box(page).fill("bravo");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/search\?q=bravo$/);
  await expect(cards(page)).toHaveCount(4);
  await box(page).fill("charlie");

  await page.goBack();
  await expect(page).toHaveURL(/\/app\/search\?q=alpha$/);
  await expect(box(page)).toHaveValue("alpha");
  await page.goForward();
  await expect(page).toHaveURL(/\/app\/search\?q=bravo$/);
  await expect(cards(page)).toHaveCount(4);
  // The box says what the results are of.
  await expect(box(page)).toHaveValue("bravo");
});
