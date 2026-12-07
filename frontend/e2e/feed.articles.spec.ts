// A feed's articles (the canvas's Feed artboard): the list with its filter,
// the article beside it, "Make a report" and "Judge again", and how the
// list is followed.
import {
  AUTOMATIC,
  conflict,
  CONFIRMED,
  down,
  DUPLICATE,
  FAILED,
  ID,
  item,
  ITEMS,
  NOT_SETTLED,
  REJECTED,
  Service,
  SHOWN,
  WAITING,
  type Action,
  type Item,
} from "./data/feeds";
import { expect, held, reply, test } from "./fixtures";
import {
  address,
  article,
  articleRow,
  articleRows,
  articles,
  button,
  chip,
  expectBusy,
  feedReads,
  group,
  itemReads,
  main,
  MARKUP,
  mostLine,
  noArticlesLine,
  open,
  pressed,
  retriages,
  statsReads,
  submits,
  QUICK,
  until,
  writes,
} from "./support/feedsPage";

const GROUP = "What became of the article";
const CHIPS = ["All12", "Report made6", "Out of scope3", "Duplicate1", "Failed1", "Waiting1"];
const at = (id: number, more = "") => `${address()}?item=${id}${more}`;
const withItems = (items: Item[]) => new Service({ items });

test("the articles are listed newest first, with what became of each, and the first is shown", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(articles(page).locator("h2")).toHaveText("Articles and their reports");
  await expect(articles(page).locator("h2 + p")).toHaveText(
    "Every entry the feed has shown, newest first, whatever became of it. All 12.",
  );
  await expect(group(page, GROUP).locator("button")).toHaveText(CHIPS);
  await expect(pressed(page, GROUP)).toHaveText("All12");
  await expect(articleRows(page)).toHaveCount(12);
  await expect(articleRows(page).first()).toHaveText(
    "Remote monitoring tools installed after a phishing callWaits for a triage jobwaiting2026-11-19",
  );
  await expect(articleRows(page).nth(1)).toHaveText(
    "Loader abuses a signed driver to switch off endpoint sensorsReport: readyreport · automatic2026-11-18",
  );
  await expect(articleRows(page).nth(2)).toHaveText(
    "Quarterly product update: new console themesmarketing · high confidenceout of scope2026-11-17",
  );
  await expect(articleRows(page).nth(8)).toHaveText(
    "Intrusion set returns with new persistence on Linux hostsIts article is a report alreadyduplicate2026-11-10",
  );
  await expect(articleRows(page).nth(9)).toHaveText(
    "Macro-less document lures deliver a remote access toolJudging failed: networkfailed2026-11-08",
  );
  // The first listed is shown beside the list.
  await expect(articleRows(page).first()).toHaveAttribute("aria-pressed", "true");
  await expect(articleRows(page).first()).toHaveCSS("border-left-color", "rgb(242, 163, 58)");
  await expect(articleRows(page).nth(1)).toHaveAttribute("aria-pressed", "false");
  await expect(article(page).locator("h3")).toHaveText(
    "Remote monitoring tools installed after a phishing call",
  );
  await expect(article(page).locator("h3 + span")).toHaveText("waiting");
  await expect(article(page).locator("> div > div").nth(1)).toHaveText(
    "item #4131 · research.vendor-one.example/2026/11/remote-monitoring-after-phishing",
  );
  await expect(article(page).locator("> div > div").nth(2)).toHaveText(
    "published 2026-11-19 · found 2026-11-19 13:05",
  );
  await expect(article(page).locator("> div > p")).toHaveText(
    "Found at the last read and not judged yet. Triage jobs are handed out newest first, within the daily limit.",
  );
  await expect(article(page).locator("h4")).toHaveCount(0);
  await expect(article(page).locator("button")).toHaveCount(0);
  await expect(article(page).locator('section[aria-label="Actions"] p')).toHaveText(
    "Nothing to do until it is judged.",
  );
  // An article's address is text: it came from the feed.
  await expect(article(page).locator("a")).toHaveCount(0);
});

test("an article is chosen by mouse and by keyboard, and is in the address", async ({ page, api }) => {
  await open(page, api);
  const entries = await page.evaluate(() => history.length);
  await articleRow(page, "Credential theft campaign").click();
  await expect(page).toHaveURL(new RegExp(`/app/feeds/1\\?item=${SHOWN}$`));
  await expect(articleRow(page, "Credential theft campaign")).toHaveAttribute("aria-pressed", "true");
  await expect(article(page).locator("h3")).toHaveText("Credential theft campaign against help desks");
  await expect(article(page).locator("h3 + span")).toHaveText("report · to review");
  await expect(article(page).locator("> div > p")).toHaveText(
    "Judged in scope, without what automatic confirmation needs. The report was sent to the review queue.",
  );
  // Its report, waiting for review, with the way to its text.
  const report = article(page).locator('section[aria-labelledby="feed-item-report"]');
  await expect(report.locator("h4")).toHaveText("Report");
  await expect(report.getByRole("link").first()).toHaveText("Credential theft campaign against help desks");
  await expect(report.getByRole("link").first()).toHaveAttribute("href", "/app/reports/207");
  await expect(report.locator("a + span")).toHaveText("awaiting review");
  await expect(report.locator("> div").nth(1)).toHaveText(
    "Waits in the review queue for its text to be confirmed.",
  );
  await expect(report.getByRole("link", { name: "Review the text" })).toHaveAttribute(
    "href",
    "/app/review/207/text",
  );
  // The verdict.
  const verdict = article(page).locator('section[aria-labelledby="feed-item-verdict"]');
  await expect(verdict.locator("h4")).toHaveText("The model's verdict");
  await expect(verdict.locator("dl > div")).toHaveText([
    "Scopein_scope",
    "Confidencemedium",
    "Kind of articleincident_report",
  ]);
  await expect(verdict.locator("dl + p")).toHaveText(
    "A campaign that calls help desks to have sign-in methods reset, then signs in and registers its own device.",
  );
  await expect(verdict.getByRole("list", { name: "Reasons" }).locator("li")).toHaveText([
    "Attacker behavior is described, mostly on the identity provider and little on the endpoint.",
    "Parts of the article repeat an earlier advisory by another publisher.",
  ]);
  await expect(verdict.locator("> p").last()).toHaveText(
    "Judged 2026-11-14 against scope version 3, with prompt triage-1.",
  );
  await expect(article(page).locator('section[aria-label="Actions"] p')).toHaveText(
    "Nothing to do here. Deleting the report keeps this entry and clears the link.",
  );

  // By keyboard: the next row, with Enter. Choosing adds nothing to the history.
  await articleRow(page, "Credential theft campaign").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(article(page).locator("h3")).toHaveText("Webinar: what we learned in 2026");
  await expect(page).toHaveURL(/item=4088$/);
  expect(await page.evaluate(() => history.length)).toBe(entries);
});

test("each kind of article says what became of it", async ({ page, api }) => {
  await open(page, api, { address: at(AUTOMATIC) });
  await expect(article(page).locator("h3 + span")).toHaveText("report · automatic");
  await expect(article(page).locator("h3 + span")).toHaveCSS("background-color", "rgb(22, 38, 63)");
  await expect(article(page).locator("> div > p")).toHaveText(
    "Judged in scope with high confidence. The report was confirmed with no human step and went on through the pipeline.",
  );
  const report = article(page).locator('section[aria-labelledby="feed-item-report"]');
  await expect(report.locator("a + span")).toHaveText("ready");
  await expect(report.locator("> div").nth(1)).toHaveText(
    "Confirmed automatically; no operator read the text.",
  );
  await expect(report.getByRole("link", { name: "Review the text" })).toHaveCount(0);

  // Sent to review and confirmed since: who confirmed it is not known to any answer.
  await articleRow(page, "Phishing kit proxies").click();
  await expect(page).toHaveURL(new RegExp(`item=${CONFIRMED}$`));
  await expect(report.locator("> div").nth(1)).toHaveText("Confirmed in the review queue.");

  // A duplicate names the report that has its article.
  await articleRow(page, "Intrusion set returns").click();
  await expect(page).toHaveURL(new RegExp(`item=${DUPLICATE}$`));
  await expect(article(page).locator("> div > p")).toHaveText(
    "Its article is a report already, so no second report was made. The report came from a link an operator submitted, or from another address that leads to the same article.",
  );
  await expect(report.locator("> div").nth(1)).toHaveText(
    "The report that has this article. It was not created by this entry.",
  );
  await expect(article(page).locator('section[aria-labelledby="feed-item-verdict"]')).toHaveCount(0);

  // Out of scope: the verdict, and the two things that can be done.
  await articleRow(page, "Quarterly product update").click();
  await expect(article(page).locator("> div > p")).toHaveText(
    "Judged out of scope. No report was made and nothing of the article is stored but this entry and the verdict.",
  );
  await expect(report).toHaveCount(0);
  await expect(article(page).locator("button")).toHaveText(["Make a report", "Judge again"]);
  await expect(article(page).locator('section[aria-label="Actions"] p')).toHaveText(
    '"Make a report" fetches the article like a link you submit; the report then waits for review. "Judge again" queues a new triage job against the scope as it is now.',
  );

  // Failed: why, and the same two.
  await articleRow(page, "Macro-less document lures").click();
  const failure = article(page).locator('section[aria-labelledby="feed-item-failure"]');
  await expect(failure.locator("h4")).toHaveText("Why it was not judged");
  await expect(failure.locator("span")).toHaveText("network");
  await expect(failure.locator("p")).toHaveText("A network request failed.");
  await expect(article(page).locator("button")).toHaveText(["Make a report", "Judge again"]);
});

test("the sentences follow what the service stored, not the state's name alone", async ({
  page,
  api,
}) => {
  const verdict = ITEMS[1]!.verdict!;
  const service = withItems([
    // Left out with the queue off: its verdict says in scope.
    item(1, "Left out with the queue off", {
      state: "out_of_scope",
      decision: "reject",
      verdict,
      error: "review_queue_off: The review queue is switched off.",
    }),
    // A report made after the model declined twice.
    item(2, "Declined by the model", {
      state: "ingested",
      decision: "review",
      error: "model_refused: The model declined to answer.",
      report: { id: 9, title: null, state: "awaiting_review", review_mode: "operator" },
    }),
    // An operator's report that has been confirmed since.
    item(3, "Made by an operator", {
      state: "ingested",
      decision: "operator",
      report: { id: 10, title: "Made by an operator", state: "ready", review_mode: "operator" },
    }),
    item(4, "Skipped", { state: "skipped" }),
    item(5, "Its report is gone", { state: "ingested", decision: "auto", verdict, report: null }),
    item(6, MARKUP, { state: "failed", error: `network: ${MARKUP}`, link: `https://x.example/${MARKUP}` }),
    item(7, "Being judged", { state: "triaging", verdict }),
  ]);
  await open(page, api, { service });
  await expect(group(page, GROUP).locator("button")).toHaveText([
    "All7",
    "Report made3",
    "Out of scope1",
    "Duplicate0",
    "Failed1",
    "Waiting1",
  ]);
  await expect(articleRows(page).first()).toContainText("Left out: the review queue is off");
  await expect(article(page).locator("> div > p")).toHaveText(
    "It would have waited for review, and was left out because the review queue is switched off. No report was made and nothing of the article is stored but this entry and the verdict.",
  );
  const failure = article(page).locator('section[aria-labelledby="feed-item-failure"]');
  await expect(failure.locator("h4")).toHaveText("Why it was left out");
  await expect(failure.locator("span")).toHaveText("review_queue_off");
  await expect(article(page).locator('section[aria-labelledby="feed-item-verdict"] dl > div').first()).toHaveText(
    "Scopein_scope",
  );
  await expect(article(page).locator("button")).toHaveText(["Make a report", "Judge again"]);

  await articleRow(page, "Declined by the model").click();
  await expect(article(page).locator("> div > p")).toHaveText(
    "The model gave no verdict on it, so the report was sent to the review queue for a person to judge.",
  );
  await expect(failure.locator("h4")).toHaveText("Why it was not judged");
  await expect(failure.locator("p")).toHaveText("The model declined to answer.");
  await expect(article(page).locator('section[aria-labelledby="feed-item-verdict"]')).toHaveCount(0);
  const report = article(page).locator('section[aria-labelledby="feed-item-report"]');
  // A report with no title of its own is named by its number.
  await expect(report.getByRole("link").first()).toHaveText("Report 9");

  await articleRow(page, "Made by an operator").click();
  await expect(article(page).locator("h3 + span")).toHaveText("report · by operator");
  await expect(report.locator("> div").nth(1)).toHaveText("Confirmed in the review queue.");

  await articleRow(page, "Skipped").click();
  await expect(article(page).locator("h3 + span")).toHaveText("skipped");
  await expect(article(page).locator("> div > p")).toHaveText(
    "Older than the first read's limit, so it was never judged.",
  );
  await expect(article(page).locator("button")).toHaveCount(0);

  await articleRow(page, "Its report is gone").click();
  await expect(articleRow(page, "Its report is gone")).toContainText("Its report was deleted");
  await expect(report).toHaveCount(0);
  await expect(article(page).locator('section[aria-label="Actions"] p')).toHaveText(
    "Nothing to do here. Its report was deleted; this entry stays.",
  );

  // Markup from a feed and from a failure is text.
  await articleRows(page).nth(5).click();
  await expect(article(page).locator("h3")).toHaveText(MARKUP);
  await expect(failure.locator("p")).toHaveText(MARKUP);
  await expect(main(page).locator("img")).toHaveCount(0);
  await expect(main(page).locator('a[href^="javascript"]')).toHaveCount(0);

  // While it is judged again the old verdict is not shown as its verdict.
  await articleRow(page, "Being judged").click();
  await expect(article(page).locator("h3 + span")).toHaveText("being judged");
  await expect(article(page).locator('section[aria-labelledby="feed-item-verdict"]')).toHaveCount(0);
});

test("the filter lists a group, is in the address, and keeps the article named when it is in another group", async ({
  page,
  api,
}) => {
  await open(page, api, { address: at(SHOWN) });
  await chip(page, GROUP, "Out of scope").click();
  await expect(page).toHaveURL(new RegExp(`\\?item=${SHOWN}&show=out_of_scope$`));
  await expect(articleRows(page)).toHaveCount(3);
  // The named article is not in the group: the group's first is shown.
  await expect(article(page).locator("h3")).toHaveText("Quarterly product update: new console themes");
  await expect(group(page, GROUP).locator("button")).toHaveText(CHIPS);
  await chip(page, GROUP, "Out of scope").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await expect(pressed(page, GROUP)).toHaveText("Duplicate1");
  await expect(articleRows(page)).toHaveCount(1);
  // Back is the group before; All shows the article that was named.
  await page.goBack();
  await expect(pressed(page, GROUP)).toHaveText("Out of scope3");
  await chip(page, GROUP, "All").click();
  await expect(page).toHaveURL(new RegExp(`\\?item=${SHOWN}$`));
  await expect(article(page).locator("h3")).toHaveText("Credential theft campaign against help desks");
  expect(itemReads(api)).toHaveLength(1);

  // A group with no article says so, and shows none.
  await open(page, api, {
    service: withItems(ITEMS.filter((one) => one.state !== "failed")),
    address: `${address()}?show=failed`,
  });
  await expect(articleRows(page)).toHaveCount(0);
  await expect(noArticlesLine(page)).toHaveText("None of the newest 11 articles is in this group.");
  await expect(article(page)).toHaveCount(0);
});

test("an article the address names and the list does not hold is taken out of the address", async ({
  page,
  api,
}) => {
  await open(page, api, { address: at(999999, "&weeks=13") });
  await expect(articleRows(page)).toHaveCount(12);
  await expect(page).toHaveURL(/\/app\/feeds\/1\?weeks=13$/);
  await expect(articleRows(page).first()).toHaveAttribute("aria-pressed", "true");
  // What is no ID is not asked about at all.
  await page.goto(`${address()}?item=abc&show=nothing`);
  await expect(pressed(page, GROUP)).toHaveText("All12");
  await expect(articleRows(page).first()).toHaveAttribute("aria-pressed", "true");
});

test("'Make a report' queues the article's report: one request, the article as answered, and the list read again", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { address: at(REJECTED, "&show=out_of_scope") });
  await button(article(page), "Make a report").click();
  // The write moved the article out of its group: the filter goes to All, and it stays shown.
  await expect(page).toHaveURL(new RegExp(`\\?item=${REJECTED}$`));
  await expect(pressed(page, GROUP)).toHaveText("All12");
  await expect(article(page).locator("h3")).toHaveText("Quarterly product update: new console themes");
  await expect(article(page).locator("h3")).toBeFocused();
  await expect(article(page).locator("h3 + span")).toHaveText("report · by operator");
  await expect(article(page).locator("> div > p")).toHaveText(
    "An operator made a report of it. It is fetched like a link that was submitted and then waits for review.",
  );
  const report = article(page).locator('section[aria-labelledby="feed-item-report"]');
  await expect(report.getByRole("link").first()).toHaveText("Report 301");
  await expect(report.locator("a + span")).toHaveText("ingesting");
  await expect(report.locator("> div").nth(1)).toHaveText(
    "Being fetched. It appears in the review queue when the ingest job finishes.",
  );
  await expect(article(page).locator("button")).toHaveCount(0);
  await expect(group(page, GROUP).locator("button")).toHaveText([
    "All12",
    "Report made7",
    "Out of scope2",
    "Duplicate1",
    "Failed1",
    "Waiting1",
  ]);
  expect(submits(api).map((call) => [call.params, call.body])).toEqual([
    [{ item_id: String(REJECTED) }, null],
  ]);
  await expect.poll(() => itemReads(api).length).toBe(2);
  // The feed and its counts are read again: an article is a report now.
  await expect.poll(() => feedReads(api).length).toBe(2);
  await expect.poll(() => statsReads(api).length).toBe(2);
  expect(service.item(REJECTED)!.state).toBe("ingested");
  expect(writes(api)).toHaveLength(1);
});

test("'Make a report' of an article that is a report already answers with that report, and queues nothing", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { address: at(FAILED) });
  api.answer("post", "/feed-items/{item_id}/submit", () => {
    service.settle(FAILED, {
      state: "duplicate",
      decision: "operator",
      error: null,
      report: { id: 198, title: "Already a report", state: "ready", review_mode: "operator" },
    });
    const answer: Action = { item: service.item(FAILED)!, job: null };
    return reply(structuredClone(answer), 200);
  });
  await button(article(page), "Make a report").click();
  await expect(article(page).locator("h3 + span")).toHaveText("duplicate");
  const report = article(page).locator('section[aria-labelledby="feed-item-report"]');
  await expect(report.getByRole("link").first()).toHaveText("Already a report");
  await expect(report.locator("> div").nth(1)).toHaveText(
    "The report that has this article. It was not created by this entry.",
  );
});

test("'Judge again' hands the article to a new triage job, and the list is followed until it has settled", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { address: at(FAILED), timed: true });
  await button(article(page), "Judge again").click();
  await page.clock.runFor(500);
  await expect(article(page).locator("h3 + span")).toHaveText("being judged");
  await expect(article(page).locator("> div > p")).toHaveText(
    "A new triage job has it. The article is fetched again and judged against the scope as it is now.",
  );
  await expect(article(page).locator('section[aria-labelledby="feed-item-failure"]')).toHaveCount(0);
  await expect(article(page).locator("button")).toHaveCount(0);
  await expect(articleRow(page, "Macro-less document lures")).toContainText("A triage job has it");
  expect(retriages(api).map((call) => [call.params, call.body])).toEqual([
    [{ item_id: String(FAILED) }, null],
  ]);
  await expect.poll(() => itemReads(api).length).toBe(2);

  // Followed every 5 seconds while it is being judged.
  await page.clock.runFor(5_500);
  await expect.poll(() => itemReads(api).length).toBe(3);
  const feeds = feedReads(api).length;
  const counts = statsReads(api).length;
  // A worker ends the job: the article is out of scope.
  service.settle(FAILED, {
    state: "out_of_scope",
    decision: "reject",
    verdict: { ...ITEMS[2]!.verdict! },
  });
  await until(page, async () => {
    await expect(article(page).locator("h3 + span")).toHaveText("out of scope", QUICK);
  });
  await expect(article(page).locator("button")).toHaveText(["Make a report", "Judge again"]);
  // What changed is read again, once: the feed and its counts.
  await expect.poll(() => feedReads(api).length).toBe(feeds + 1);
  await expect.poll(() => statsReads(api).length).toBe(counts + 1);
  // Settled, the list goes back to every 30 seconds.
  const reads = itemReads(api).length;
  await page.clock.runFor(20_000);
  expect(itemReads(api).length).toBeLessThanOrEqual(reads + 1);
});

test("a triage that a tick started is seen without a reload", async ({ page, api }) => {
  const service = await open(page, api, { address: at(WAITING), timed: true });
  await expect(article(page).locator("h3 + span")).toHaveText("waiting");
  service.settle(WAITING, { state: "triaging", triage_job_id: 15999 });
  await page.clock.runFor(31_000);
  await until(page, async () => {
    await expect(article(page).locator("h3 + span")).toHaveText("being judged", QUICK);
  });
  // And is followed closely from then on.
  const reads = itemReads(api).length;
  await page.clock.runFor(6_000);
  await expect.poll(() => itemReads(api).length).toBeGreaterThan(reads);
});

test("a refusal is said beside the two buttons in the service's words, and neither is sent twice", async ({
  page,
  api,
}) => {
  await open(page, api, { address: at(REJECTED) });
  const gate = held<void>();
  api.answer("post", "/feed-items/{item_id}/retriage", async () => {
    await gate.promise;
    return conflict("FEED_TRIAGE_MAX_IN_FLIGHT triage jobs are queued or running. Try again later.");
  });
  await button(article(page), "Judge again").click();
  await expectBusy(button(article(page), "Judge again"));
  await expectBusy(button(article(page), "Make a report"));
  await button(article(page), "Judge again").click({ force: true });
  await button(article(page), "Make a report").click({ force: true });
  gate.release();
  await expect(article(page).locator("[role=alert]")).toHaveText(
    "FEED_TRIAGE_MAX_IN_FLIGHT triage jobs are queued or running. Try again later.",
  );
  await expect(article(page).locator("h3 + span")).toHaveText("out of scope");
  expect(retriages(api)).toHaveLength(1);
  expect(submits(api)).toHaveLength(0);
  // A conflict says the page may be out of date: the list is read again.
  await expect.poll(() => itemReads(api).length).toBe(2);

  api.answer("post", "/feed-items/{item_id}/submit", () => conflict(NOT_SETTLED));
  await button(article(page), "Make a report").click();
  await expect(article(page).locator("[role=alert]")).toHaveText(NOT_SETTLED);

  api.answer("post", "/feed-items/{item_id}/submit", down);
  await button(article(page), "Make a report").click();
  await expect(article(page).locator("[role=status]")).toContainText(
    "The service is not available. Nothing was changed.",
  );
  await expect(article(page).locator("[role=alert]")).toHaveCount(0);
  // The refusal of one article is not shown under another.
  await articleRow(page, "Webinar").click();
  await expect(article(page).locator("[role=status], [role=alert]")).toHaveCount(0);
});

test("an answer that comes after another article was chosen changes its own article, not the one shown", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { address: at(REJECTED) });
  const gate = held<void>();
  api.answer("post", "/feed-items/{item_id}/submit", async (call) => {
    await gate.promise;
    return reply(service.submit(Number(call.params["item_id"])), 202);
  });
  await button(article(page), "Make a report").click();
  await articleRow(page, "Webinar").click();
  await expect(article(page).locator("h3")).toHaveText("Webinar: what we learned in 2026");
  gate.release();
  await expect(articleRow(page, "Quarterly product update")).toContainText("report · by operator");
  await expect(article(page).locator("h3")).toHaveText("Webinar: what we learned in 2026");
  await expect(page).toHaveURL(/item=4088$/);
  await expect(article(page).locator("button")).toHaveText(["Make a report", "Judge again"]);

  // A refusal that comes late is said at the top, with what it was about.
  const late = held<void>();
  api.answer("post", "/feed-items/{item_id}/retriage", async () => {
    await late.promise;
    return conflict(NOT_SETTLED);
  });
  await button(article(page), "Judge again").click();
  await articleRow(page, "Patch notes").click();
  late.release();
  await expect(main(page).locator("> div > [role=alert]")).toHaveText(
    `The article was not changed. ${NOT_SETTLED}`,
  );
  await expect(article(page).locator("[role=alert]")).toHaveCount(0);
});

test("a feed with more articles than one request holds shows more on demand, by a larger limit", async ({
  page,
  api,
}) => {
  const many = Array.from({ length: 230 }, (_, index) =>
    item(5000 - index, `Article ${index + 1}`, { state: "out_of_scope", decision: "reject" }),
  );
  await open(page, api, { service: withItems(many) });
  await expect(articles(page).locator("h2 + p")).toHaveText(
    "Every entry the feed has shown, newest first, whatever became of it. The newest 50 of 230.",
  );
  await expect(articleRows(page)).toHaveCount(50);
  await expect(group(page, GROUP).locator("button").first()).toHaveText("All50");
  await button(articles(page), "Show 50 more").click();
  await expect(articleRows(page)).toHaveCount(100);
  await button(articles(page), "Show 50 more").click();
  await button(articles(page), "Show 50 more").click();
  await expect(articleRows(page)).toHaveCount(200);
  await expect(articles(page).locator("h2 + p")).toContainText("The newest 200 of 230.");
  // One request each time, for the whole list from its start: never an offset.
  expect(itemReads(api).map((call) => call.query)).toEqual([
    { feed_id: ["1"], limit: ["50"] },
    { feed_id: ["1"], limit: ["100"] },
    { feed_id: ["1"], limit: ["150"] },
    { feed_id: ["1"], limit: ["200"] },
  ]);
  await expect(button(articles(page), "Show 50 more")).toHaveCount(0);
  await expect(mostLine(page)).toHaveText("The newest 200 are the most this page lists.");
  // The article that was shown stays shown while more are loaded.
  await expect(articleRows(page).first()).toHaveAttribute("aria-pressed", "true");
  expect(ID).toBe(1);
});

test("articles that cannot be read leave the rest of the page, under a notice", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true });
  api.answer("get", "/feed-items", down);
  await page.goto(address());
  await expect(page.locator("main h1")).toBeVisible();
  await expect(articles(page).locator("[role=status]")).toContainText(
    "The service is not available.",
  );
  await expect(articleRows(page)).toHaveCount(0);
  api.answer("get", "/feed-items", () => service.listItems(ID, 50));
  await until(page, async () => {
    await expect(articleRows(page)).toHaveCount(12, QUICK);
  });
});
