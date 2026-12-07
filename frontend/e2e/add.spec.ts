// Add a report, /app/reports/new (the canvas's AddReport artboard): the
// list of reports added recently and how the page follows it, the form
// from a link and from a file, each request as it is sent, each refusal
// in its place, the key lost with text typed, and the roles. The look is
// in intake.look.spec.ts.
import type { Page } from "@playwright/test";
import { addedRow, answerAdd, NOW, RECENT, submission } from "./data/intake";
import { OPERATOR, READER, SUBMITTER, type CurrentKey } from "./data/keys";
import { PNG } from "./data/png";
import { answerQueue } from "./data/queue";
import { answerReports, report, type ReportRow } from "./data/reports";
import { answerSearch } from "./data/search";
import {
  expect,
  held,
  keyDialog,
  keyInUse,
  noAnswer,
  refuse,
  reply,
  setVisible,
  signIn,
  storedKey,
  test,
  TEST_KEY,
} from "./fixtures";
import type { Api } from "./support/api";

const ADDRESS = "/app/reports/new";
const LINK = "https://example.invalid/reports/edr-killers";
const MARKUP = '<img src=x onerror=alert(1)> **bold** [link](javascript:alert(1))';

const down = () => refuse(503, "unavailable", "The service is temporarily unavailable.");
const limited = (seconds: number) =>
  refuse(429, "rate_limited", "Too many requests.", undefined, { "Retry-After": String(seconds) });
const unauthenticated = () => refuse(401, "unauthenticated", "A valid API key is required.");
const invalid = (fields: { field: string; message: string }[]) =>
  refuse(422, "invalid_request", "The request is not valid.", fields);

type Given = { who?: CurrentKey; rows?: ReportRow[] };

async function open(page: Page, api: Api, given: Given & { timed?: boolean } = {}) {
  // The time is the fixtures': "added 6 h ago" is read against it.
  if (given.timed !== true) await page.clock.setFixedTime(NOW);
  await signIn(page, api, given.who ?? OPERATOR);
  answerAdd(api, given);
  await page.goto(ADDRESS);
  await expect(page.locator("main h1")).toHaveText("Add a report");
}

/** Moves a stopped clock on, a second at a time, until `check` holds:
    the read before may have been answered a moment after the clock was
    set, so one move is not always enough. */
async function until(page: Page, check: () => void | Promise<void>): Promise<void> {
  await expect(async () => {
    await page.clock.runFor(1000);
    await check();
  }).toPass({ intervals: [20] });
}

/** The same with the page's clock stopped; the test moves it. */
async function openTimed(page: Page, api: Api, given: Given = {}) {
  await page.clock.install({ time: NOW });
  await page.clock.pauseAt(new Date(NOW.getTime() + 1000));
  await open(page, api, { ...given, timed: true });
}

// By their markup where the key dialog may be open: it hides the page from roles.
const form = (page: Page) => page.locator('form[aria-label="New report"]');
const source = (page: Page, name: string) =>
  form(page).locator('[role=group][aria-label="Source"] button', { hasText: name });
const link = (page: Page) => form(page).locator('input[type="url"]');
const file = (page: Page) => form(page).locator('input[type="file"]');
const title = (page: Page) => form(page).locator('input[type="text"]').first();
const publisher = (page: Page) => form(page).locator('input[type="text"]').nth(1);
const published = (page: Page) => form(page).locator('input[type="date"]');
const add = (page: Page) => form(page).locator('button[type="submit"]');
const added = (page: Page) => page.locator('section[aria-label="Report added"]');
const recent = (page: Page) => page.getByRole("region", { name: "Added recently" });
const rows = (page: Page) => recent(page).locator("div[aria-busy] > div");
const notices = (page: Page) => page.locator("main > [role=status]");
const listReads = (api: Api) => api.calls("get", "/reports");
const writes = (api: Api) => api.log().filter((line) => !line.startsWith("GET "));

const MARKDOWN = "# EDR killers\n\nA short report.\n";
const markdownFile = { name: "edr killers.md", mimeType: "text/markdown", buffer: Buffer.from(MARKDOWN) };

test("the address opens the page: its regions in the order drawn, and one request for the list", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(page).toHaveTitle(/.+/);
  await expect(page.getByRole("navigation", { name: "Main" }).locator('[aria-current="page"]')).toHaveText(
    "Reports",
  );
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: "← Reports" })).toHaveAttribute("href", "/app/reports");
  await expect(main.locator("h1 + p")).toHaveText(
    "Give a link or a file. The text is converted to Markdown and then waits for you to confirm it. No model sees it before that.",
  );
  // The regions, top to bottom.
  await expect(main.locator("form, section")).toHaveCount(3);
  expect(
    await main
      .locator("form, section")
      .evaluateAll((all) => all.map((one) => one.getAttribute("aria-label") ?? one.querySelector("h2")?.textContent)),
  ).toEqual(["New report", "What happens next", "Added recently"]);
  // The form as drawn.
  await expect(source(page, "From a link")).toHaveAttribute("aria-pressed", "true");
  await expect(source(page, "Upload a file")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("textbox", { name: "Report link" })).toHaveAttribute("placeholder", "https://");
  await expect(form(page)).toContainText(
    "The page or file at the link is downloaded once and a snapshot is stored, so the report survives if the link dies.",
  );
  await expect(form(page).locator("legend")).toHaveText("Details · optional, editable later");
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("");
  await expect(page.getByRole("textbox", { name: "Publisher" })).toHaveValue("");
  await expect(page.getByLabel("Published on")).toHaveValue("");
  await expect(form(page).getByRole("link", { name: "Cancel" })).toHaveAttribute("href", "/app/reports");
  await expect(page.getByRole("button", { name: "Add report" })).toBeVisible();
  // The file's field is not shown until it is chosen.
  await expect(file(page)).toBeHidden();
  // What happens next: the five steps, two of them the operator's.
  const steps = page.getByRole("region", { name: "What happens next" });
  await expect(steps).toContainText(
    'Steps marked "you" stop and wait in the review queue. Feeds using a submitter API key go through the same review.',
  );
  await expect(steps.getByRole("listitem")).toHaveText([
    "1Ingestautomatic · download, snapshot, convert to Markdown",
    "2Confirm the textyou · edit the draft, then freeze it",
    "3Capture figuresautomatic · find and download the images",
    "4Select figuresyou · keep the ones worth describing",
    "5Enrichautomatic · behaviors, techniques, entities, quality score, search index; then ready",
  ]);
  await expect(recent(page).getByRole("link", { name: "All reports" })).toHaveAttribute(
    "href",
    "/app/reports",
  );

  // One request for the list, with its limit, and the key's own.
  expect(api.log()).toEqual(["GET /keys/current", "GET /reports?limit=5"]);
  expect(listReads(api)[0]!.query).toEqual({ limit: ["5"] });
  expect(listReads(api)[0]!.key).toBe(TEST_KEY);
});

test("the list: loading, then the newest reports as the service gives them, with 'Review text' on one that waits for it", async ({
  page,
  api,
}) => {
  const gate = held();
  await page.clock.install({ time: NOW });
  await page.clock.pauseAt(new Date(NOW.getTime() + 1000));
  await signIn(page, api);
  api.answer("get", "/reports", async () => {
    await gate.promise;
    return [
      ...RECENT,
      report(212, { title: null, publisher: null, source_url: null, state: "failed", ingested_at: "2026-11-09T09:00:00Z" }),
      report(211, { title: MARKUP, publisher: "<b>Publisher</b>", state: "ready", ingested_at: "2026-11-13T09:59:40Z" }),
    ];
  });
  await page.goto(ADDRESS);
  // The form is there while the list is read.
  await expect(add(page)).toBeVisible();
  await expect(recent(page).getByRole("status")).toHaveText("Loading…");
  gate.release();
  await expect(rows(page)).toHaveCount(5);
  await expect(rows(page)).toHaveText([
    "Remote management tools in intrusion setsSample Publisher Two · added 4 min ago from a linkingesting",
    "Kernel callback removal in recent intrusionsSample Publisher Four · added 11 h ago from a filefigure selection",
    "Phishing kit targets identity provider sign-in pagesSample Publisher Five · added 6 h ago from a linkawaiting reviewReview text",
    "Report 212added 4 d ago from a filefailed",
    `${MARKUP}<b>Publisher</b> · added under 1 min ago from a fileready`,
  ]);
  // A title is text, whatever it holds, and is not a link.
  await expect(recent(page).locator("img, b, strong")).toHaveCount(0);
  await expect(recent(page).getByRole("link")).toHaveText(["All reports", "Review text"]);
  await expect(recent(page).getByRole("link", { name: "Review text" })).toHaveAttribute(
    "href",
    "/app/review/213/text",
  );
});

test("no reports yet: the list says so, and the form is as usable as ever", async ({ page, api }) => {
  await open(page, api, { rows: [] });
  await expect(recent(page)).toContainText("No reports yet.");
  await expect(rows(page)).toHaveCount(0);
  await expect(add(page)).toBeVisible();
});

test("the list is read again every 30 seconds, every 5 while a report shown has a job under way, and when the tab is seen again", async ({
  page,
  api,
}) => {
  let shown = RECENT;
  await page.clock.install({ time: NOW });
  await page.clock.pauseAt(new Date(NOW.getTime() + 1000));
  await signIn(page, api);
  api.answer("get", "/reports", () => shown);
  await page.goto(ADDRESS);
  await expect(rows(page)).toHaveCount(3);
  expect(listReads(api)).toHaveLength(1);

  // Nothing under way: not before 30 seconds.
  await page.clock.runFor(29_000);
  expect(listReads(api)).toHaveLength(1);
  shown = [
    report(216, {
      title: "Added elsewhere",
      state: "ingesting",
      ingested_at: NOW.toISOString(),
      latest_job: { id: 910, kind: "ingest", state: "running", error: null },
    }),
    ...RECENT,
  ];
  await until(page, () => {
    expect(listReads(api)).toHaveLength(2);
  });
  await expect(rows(page).first()).toContainText("Added elsewhere");
  await expect(rows(page).first()).toContainText("ingesting");

  // A job under way: every 5 seconds, and not sooner. (The clock may have gone a
  // second past the read above before the test saw it.)
  await page.clock.runFor(3000);
  expect(listReads(api)).toHaveLength(2);
  shown = [{ ...shown[0]!, state: "awaiting_review", latest_job: { id: 910, kind: "ingest", state: "succeeded", error: null } }, ...RECENT];
  await until(page, () => {
    expect(listReads(api)).toHaveLength(3);
  });
  await expect(rows(page).first()).toContainText("awaiting review");
  // It ended: back to the slow rate.
  await page.clock.runFor(20_000);
  expect(listReads(api)).toHaveLength(3);

  // Hidden, the page asks nothing; seen again, it asks at once.
  await setVisible(page, false);
  await page.clock.runFor(60_000);
  expect(listReads(api)).toHaveLength(3);
  await setVisible(page, true);
  await expect.poll(() => listReads(api).length).toBe(4);
  for (const call of listReads(api)) expect(call.query).toEqual({ limit: ["5"] });
});

test("the list fails: the notice says so with its wait and 'Try again now', and the form still adds a report", async ({
  page,
  api,
}) => {
  await page.clock.install({ time: NOW });
  await page.clock.pauseAt(new Date(NOW.getTime() + 1000));
  await signIn(page, api);
  api.answer("get", "/reports", down);
  api.answer("post", "/reports/url", () => reply(submission(301, 911, { source_url: LINK }), 202));
  await page.goto(ADDRESS);
  await expect(notices(page)).toHaveCount(1);
  await expect(notices(page)).toContainText("The service is not available.");
  await expect(notices(page)).toContainText("The page tries again in 5 seconds.");
  await expect(recent(page)).toContainText("The reports are not read yet.");
  // The form does not wait for the list.
  await link(page).fill(LINK);
  await add(page).click();
  await expect(added(page)).toBeVisible();
  // The list's wait was not cut short by the report that was added.
  expect(listReads(api)).toHaveLength(1);
  // "Try again now" asks at once.
  answerAdd(api);
  await notices(page).getByRole("button", { name: "Try again now" }).click();
  await expect(rows(page)).toHaveCount(3);
  await expect(notices(page)).toHaveCount(0);
  expect(listReads(api)).toHaveLength(2);
});

test("a wait the service asked for is kept when a report is added meanwhile", async ({ page, api }) => {
  await openTimed(page, api);
  await expect(rows(page)).toHaveCount(3);
  // The next read of the list is told to wait a minute.
  api.answer("get", "/reports", () => limited(60));
  await page.clock.runFor(28_000);
  await until(page, () => {
    expect(listReads(api)).toHaveLength(2);
  });
  await expect(notices(page)).toContainText("Too many requests.");
  // A report is added: the list is not asked for before the minute is over.
  const sent = submission(301, 911, { source_url: LINK });
  api.answer("post", "/reports/url", () => reply(sent, 202));
  await link(page).fill(LINK);
  await add(page).click();
  await expect(added(page)).toBeVisible();
  await page.clock.runFor(50_000);
  expect(listReads(api)).toHaveLength(2);
  api.answer("get", "/reports", [addedRow(sent), ...RECENT]);
  await until(page, () => {
    expect(listReads(api)).toHaveLength(3);
  });
  await expect(rows(page)).toHaveCount(4);
  await expect(notices(page)).toHaveCount(0);
});

test("leaving the page gives up the list's read", async ({ page, api }) => {
  const gate = held();
  await signIn(page, api);
  answerReports(api);
  await page.goto("/app/reports");
  await expect(page.getByRole("region", { name: "Reports" })).toBeVisible();
  api.answer("get", "/reports", async (call) => {
    if (call.query["limit"]?.[0] !== "5") return [];
    await gate.promise;
    return RECENT;
  });
  await page.getByRole("banner").getByRole("link", { name: "Add report" }).click();
  await expect(page.locator("main h1")).toHaveText("Add a report");
  await expect.poll(() => listReads(api).filter((call) => call.query["limit"]?.[0] === "5").length).toBe(1);
  await page.getByRole("link", { name: "← Reports" }).click();
  await expect(page.getByRole("region", { name: "Reports" })).toBeVisible();
  await expect
    .poll(() => listReads(api).find((call) => call.query["limit"]?.[0] === "5")!.aborted)
    .toBe(true);
  gate.release();
});

test("'Source' by mouse and by keyboard: one of the two is pressed, and what was typed stays", async ({
  page,
  api,
}) => {
  await open(page, api);
  // The order of the form's controls.
  await page.getByRole("link", { name: "← Reports" }).focus();
  const order: string[] = [];
  for (let step = 0; step < 8; step++) {
    await page.keyboard.press("Tab");
    order.push(
      await page.evaluate(() => {
        const at = document.activeElement as HTMLElement;
        return at.getAttribute("aria-label") ?? (at.id ? document.querySelector(`label[for="${at.id}"]`)?.textContent : null) ?? at.textContent ?? "";
      }),
    );
  }
  expect(order.slice(0, 5)).toEqual(["From a link", "Upload a file", "Report link", "Title", "Publisher"]);
  // The date field has as many stops as the browser gives it; then the two at the foot.
  expect(order.slice(5)).toContain("Published on");

  await link(page).fill(LINK);
  await title(page).fill("A title");
  // Space on the second button.
  await source(page, "Upload a file").focus();
  await page.keyboard.press("Space");
  await expect(source(page, "Upload a file")).toHaveAttribute("aria-pressed", "true");
  await expect(source(page, "From a link")).toHaveAttribute("aria-pressed", "false");
  await expect(source(page, "Upload a file")).toBeFocused();
  await expect(link(page)).toBeHidden();
  await expect(file(page)).toBeVisible();
  await expect(file(page)).toHaveAttribute("accept", ".html,.htm,.pdf,.txt,.md,.markdown");
  await expect(form(page)).toContainText("Drop a file here, or choose one");
  await expect(form(page)).toContainText(
    "HTML, PDF, plain text or Markdown, up to 100 MiB. The type is read from the content, not from the file name.",
  );
  await expect(form(page)).toContainText(
    "An uploaded file has no source link; the file name is kept with the report.",
  );
  await expect(page.getByLabel("Report file")).toBeVisible();
  await file(page).setInputFiles(markdownFile);
  // Enter on the first: back, with the link and the title as they were typed.
  await source(page, "From a link").focus();
  await page.keyboard.press("Enter");
  await expect(source(page, "From a link")).toHaveAttribute("aria-pressed", "true");
  await expect(link(page)).toHaveValue(LINK);
  await expect(title(page)).toHaveValue("A title");
  // And by mouse: the file chosen is still chosen.
  await source(page, "Upload a file").click();
  expect(await file(page).evaluate((input: HTMLInputElement) => input.files?.[0]?.name)).toBe(
    "edr killers.md",
  );
  expect(writes(api)).toEqual([]);
});

test("from a link: one request with the link alone, then 'Report added' with what the service answered", async ({
  page,
  api,
}) => {
  await open(page, api);
  const gate = held();
  const sent = submission(301, 911, { source_url: LINK });
  api.answer("post", "/reports/url", async () => {
    await gate.promise;
    return reply(sent, 202);
  });
  await link(page).fill(`  ${LINK} `);
  await add(page).click();
  // Under way: the button cannot be pressed again, and Enter sends nothing more.
  await expect(add(page)).toHaveAttribute("aria-disabled", "true");
  await add(page).click({ force: true });
  await add(page).dblclick({ force: true });
  await link(page).press("Enter");
  await title(page).press("Enter");
  expect(api.calls("post", "/reports/url")).toHaveLength(1);
  // The list is as it was until the service has answered.
  expect(listReads(api)).toHaveLength(1);
  api.answer("get", "/reports", [addedRow(sent), ...RECENT]);
  gate.release();

  const card = added(page);
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute("role", "status");
  await expect(card.getByRole("heading", { level: 2 })).toHaveText("Report added");
  await expect(card.getByRole("heading", { level: 2 })).toBeFocused();
  await expect(card).toContainText("ingesting");
  await expect(card.locator("p")).toHaveText(
    'The ingest job is downloading it, storing a snapshot and converting it to Markdown. You don\'t need to stay on this page. When it finishes, the report appears in the review queue under "Text to confirm".',
  );
  await expect(card.getByRole("link", { name: "Go to review queue" })).toHaveAttribute("href", "/app/review");
  await expect(card.getByRole("link", { name: "Open the job" })).toHaveAttribute("href", "/app/jobs?job=911");
  await expect(card.getByRole("button", { name: "Add another" })).toBeVisible();
  await expect(form(page)).toHaveCount(0);

  // The request, whole: the link without the spaces around it, and nothing else.
  const call = api.calls("post", "/reports/url")[0]!;
  expect(call.body).toEqual({ url: LINK });
  expect(call.query).toEqual({});
  expect(call.key).toBe(TEST_KEY);
  expect(call.headers["idempotency-key"]).toBeUndefined();
  expect(writes(api)).toEqual(["POST /reports/url"]);
  // The list was read again, and has the report.
  await expect(rows(page)).toHaveCount(4);
  await expect(rows(page).first()).toHaveText("Report 301added under 1 min ago from a linkingesting");
  expect(listReads(api)).toHaveLength(2);
});

test("from a link with its details: each one that is filled in is sent, by Enter; 'Add another' gives an empty form", async ({
  page,
  api,
}) => {
  await open(page, api);
  const sent = submission(301, 911, {
    source_url: LINK,
    title: "EDR killers built on vulnerable drivers",
    publisher: "Sample Publisher Six",
    published_on: "2026-11-02",
  });
  api.answer("post", "/reports/url", () => reply(sent, 202));
  await link(page).fill(LINK);
  await title(page).fill("  EDR killers built on vulnerable drivers ");
  await publisher(page).fill("Sample Publisher Six");
  await published(page).fill("2026-11-02");
  await publisher(page).press("Enter");
  await expect(added(page)).toBeVisible();
  expect(api.calls("post", "/reports/url")).toHaveLength(1);
  expect(api.calls("post", "/reports/url")[0]!.body).toEqual({
    url: LINK,
    title: "EDR killers built on vulnerable drivers",
    publisher: "Sample Publisher Six",
    published_on: "2026-11-02",
  });

  // "Add another", by keyboard: the form again, empty, on the source it was on.
  await page.getByRole("button", { name: "Add another" }).focus();
  await page.keyboard.press("Enter");
  await expect(added(page)).toHaveCount(0);
  await expect(source(page, "From a link")).toHaveAttribute("aria-pressed", "true");
  await expect(source(page, "From a link")).toBeFocused();
  await expect(link(page)).toHaveValue("");
  await expect(title(page)).toHaveValue("");
  await expect(publisher(page)).toHaveValue("");
  await expect(published(page)).toHaveValue("");
  // A publisher alone, with a second link.
  await link(page).fill("https://example.invalid/second");
  await publisher(page).fill(" Only a publisher ");
  await add(page).click();
  await expect(added(page)).toBeVisible();
  expect(api.calls("post", "/reports/url")[1]!.body).toEqual({
    url: "https://example.invalid/second",
    publisher: "Only a publisher",
  });
  expect(writes(api)).toEqual(["POST /reports/url", "POST /reports/url"]);
});

test("the state on 'Report added' follows the report as the list reads it", async ({ page, api }) => {
  await openTimed(page, api);
  const sent = submission(301, 911, { source_url: LINK });
  api.answer("post", "/reports/url", () => reply(sent, 202));
  api.answer("get", "/reports", [addedRow(sent), ...RECENT]);
  await link(page).fill(LINK);
  await add(page).click();
  await expect(added(page)).toContainText("ingesting");
  await expect(rows(page)).toHaveCount(4);
  const before = listReads(api).length;
  // Its job is queued: the list is read every 5 seconds, and the report moves on.
  api.answer("get", "/reports", [
    addedRow(sent, {
      state: "awaiting_review",
      latest_job: { id: 911, kind: "ingest", state: "succeeded", error: null },
    }),
    ...RECENT,
  ]);
  await until(page, () => {
    expect(listReads(api).length).toBeGreaterThan(before);
  });
  await expect(added(page)).toContainText("awaiting review");
  await expect(added(page)).not.toContainText("ingesting");
  await expect(rows(page).first().getByRole("link", { name: "Review text" })).toHaveAttribute(
    "href",
    "/app/review/301/text",
  );
});

test("an empty link is refused under the field, and nothing is sent", async ({ page, api }) => {
  await open(page, api);
  await add(page).click();
  const refusal = form(page).getByRole("alert");
  await expect(refusal).toHaveText("Give the link to the report.");
  await expect(link(page)).toHaveAttribute("aria-invalid", "true");
  expect(await link(page).getAttribute("aria-describedby")).toContain(await refusal.getAttribute("id"));
  await link(page).fill("   ");
  await link(page).press("Enter");
  await expect(refusal).toHaveText("Give the link to the report.");
  // Typing takes the refusal off.
  await link(page).fill("h");
  await expect(refusal).toHaveCount(0);
  await expect(link(page)).not.toHaveAttribute("aria-invalid", "true");
  expect(writes(api)).toEqual([]);
});

test("the service refuses a link or a detail: its words under the field it names, as text, and the form stays", async ({
  page,
  api,
}) => {
  await open(page, api);
  // The link: what is typed is the service's to judge, not the browser's.
  api.answer("post", "/reports/url", () =>
    invalid([{ field: "body.url", message: "Value error, the URL must start with http:// or https://" }]),
  );
  await link(page).fill("ftp://example.invalid/report");
  await title(page).fill("A title");
  await add(page).click();
  const refusals = form(page).getByRole("alert");
  await expect(refusals).toHaveText(["Value error, the URL must start with http:// or https://"]);
  await expect(link(page)).toHaveAttribute("aria-invalid", "true");
  await expect(link(page)).toHaveValue("ftp://example.invalid/report");
  await expect(title(page)).toHaveValue("A title");
  await expect(add(page)).toHaveAttribute("aria-disabled", "false");
  expect(api.calls("post", "/reports/url")[0]!.body).toEqual({
    url: "ftp://example.invalid/report",
    title: "A title",
  });

  // Two details at once, one with markup in the service's words.
  api.answer("post", "/reports/url", () =>
    invalid([
      { field: "body.title", message: MARKUP },
      { field: "body.published_on", message: "Input should be a valid date" },
    ]),
  );
  await link(page).fill(LINK);
  await add(page).click();
  await expect(refusals).toHaveText([MARKUP, "Input should be a valid date"]);
  await expect(form(page).locator("img, strong")).toHaveCount(0);
  await expect(title(page)).toHaveAttribute("aria-invalid", "true");
  await expect(published(page)).toHaveAttribute("aria-invalid", "true");
  await expect(link(page)).not.toHaveAttribute("aria-invalid", "true");
  expect(await title(page).getAttribute("aria-describedby")).toBe(await refusals.first().getAttribute("id"));

  // A conflict that names no field of the form: beside the button.
  api.answer("post", "/reports/url", () =>
    refuse(409, "conflict", "That idempotency key was already used for a different request."),
  );
  await add(page).click();
  await expect(refusals).toHaveText(["That idempotency key was already used for a different request."]);
  await expect(form(page).locator("div:has(> button[type=submit]) [role=alert]")).toHaveCount(1);
  // A refusal for want of the role, in the page's words.
  api.answer("post", "/reports/url", () =>
    refuse(403, "forbidden", "This API key's role does not allow the request."),
  );
  await add(page).click();
  await expect(refusals).toHaveText([
    "This key is not allowed to do that. A submitter or operator key is needed.",
  ]);
  // Changing a field takes the refusal off.
  await publisher(page).fill("P");
  await expect(refusals).toHaveCount(0);
  expect(api.calls("post", "/reports/url")).toHaveLength(4);
  await expect(added(page)).toHaveCount(0);
});

test("a failure that may pass is the notice at the top; the report is not sent again, and what was typed stays", async ({
  page,
  api,
}) => {
  await openTimed(page, api);
  await link(page).fill(LINK);
  await title(page).fill("A title");

  api.answer("post", "/reports/url", down);
  await add(page).click();
  await expect(notices(page)).toHaveText(["The service is not available. Nothing was changed. Try again in a while."]);
  api.answer("post", "/reports/url", () => limited(20));
  await add(page).click();
  await expect(notices(page)).toHaveText([
    "Too many requests. This key has reached its request limit. Nothing was changed. Try again in 20 seconds.",
  ]);
  api.answer("post", "/reports/url", () => refuse(500, "internal", "Internal error."));
  await add(page).click();
  await expect(notices(page)).toContainText("The service could not answer.");
  api.answer("post", "/reports/url", noAnswer);
  await add(page).click();
  await expect(notices(page)).toHaveText([
    "No connection to the service. It is not known whether the change was stored. Read the page again before trying once more.",
  ]);
  // Each press was one request; the page sends none by itself, however long it waits.
  expect(api.calls("post", "/reports/url")).toHaveLength(4);
  await page.clock.runFor(120_000);
  expect(api.calls("post", "/reports/url")).toHaveLength(4);
  await expect(link(page)).toHaveValue(LINK);
  await expect(title(page)).toHaveValue("A title");
  await expect(form(page).getByRole("alert")).toHaveCount(0);
  // The operator sends it again, and it is added.
  api.answer("post", "/reports/url", () => reply(submission(301, 911, { source_url: LINK }), 202));
  await add(page).click();
  await expect(added(page)).toBeVisible();
  await expect(notices(page)).toHaveCount(0);
  expect(api.calls("post", "/reports/url")).toHaveLength(5);
});

test("a file: the request's body is the file itself, with its name and the details in the query", async ({
  page,
  api,
}) => {
  await open(page, api);
  const gate = held();
  const sent = submission(302, 912, { filename: "edr killers.md" });
  api.answer("post", "/reports/upload", async () => {
    await gate.promise;
    return reply(sent, 202);
  });
  await source(page, "Upload a file").click();
  await file(page).setInputFiles(markdownFile);
  await title(page).fill("EDR killers");
  await published(page).fill("2026-10-31");
  await add(page).click();
  await expect(add(page)).toHaveAttribute("aria-disabled", "true");
  await add(page).click({ force: true });
  await title(page).press("Enter");
  expect(api.calls("post", "/reports/upload")).toHaveLength(1);
  gate.release();
  await expect(added(page)).toBeVisible();
  // A file was stored as it arrived: nothing is downloaded.
  await expect(added(page).locator("p")).toHaveText(
    'The ingest job is converting it to Markdown. You don\'t need to stay on this page. When it finishes, the report appears in the review queue under "Text to confirm".',
  );
  await expect(added(page).getByRole("link", { name: "Open the job" })).toHaveAttribute(
    "href",
    "/app/jobs?job=912",
  );

  // As the route reads it (design 6.10): no form, the bytes as the body.
  const call = api.calls("post", "/reports/upload")[0]!;
  expect(call.query).toEqual({
    filename: ["edr killers.md"],
    title: ["EDR killers"],
    published_on: ["2026-10-31"],
  });
  expect(call.bytes?.toString("utf8")).toBe(MARKDOWN);
  expect(call.headers["content-type"]).toBe("text/markdown");
  expect(call.headers["content-type"]).not.toContain("multipart");
  expect(call.key).toBe(TEST_KEY);
  expect(writes(api)).toEqual([
    "POST /reports/upload?filename=edr+killers.md&title=EDR+killers&published_on=2026-10-31",
  ]);
});

test("a file of a type the browser does not know is sent as bytes of no stated type; a PDF is sent whole", async ({
  page,
  api,
}) => {
  await open(page, api);
  api.answer("post", "/reports/upload", () => reply(submission(302, 912), 202));
  await source(page, "Upload a file").click();
  await file(page).setInputFiles({ name: "notes", mimeType: "", buffer: Buffer.from("plain notes\n") });
  await add(page).click();
  await expect(added(page)).toBeVisible();
  const first = api.calls("post", "/reports/upload")[0]!;
  expect(first.query).toEqual({ filename: ["notes"] });
  expect(first.headers["content-type"]).toBe("application/octet-stream");
  expect(first.bytes?.toString("utf8")).toBe("plain notes\n");

  // A PDF holds NUL bytes and is known by its first bytes.
  const pdf = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.from([0, 1, 2, 3, 0, 255]), Buffer.from("\n%%EOF\n")]);
  await page.getByRole("button", { name: "Add another" }).click();
  await expect(source(page, "Upload a file")).toHaveAttribute("aria-pressed", "true");
  await file(page).setInputFiles({ name: "report.pdf", mimeType: "application/pdf", buffer: pdf });
  await add(page).click();
  await expect(added(page)).toBeVisible();
  const second = api.calls("post", "/reports/upload")[1]!;
  expect(second.query).toEqual({ filename: ["report.pdf"] });
  expect(second.headers["content-type"]).toBe("application/pdf");
  expect(second.bytes?.equals(pdf)).toBe(true);
});

test("a file dropped on the well is the file that is sent", async ({ page, api }) => {
  await open(page, api);
  api.answer("post", "/reports/upload", () => reply(submission(302, 912), 202));
  await source(page, "Upload a file").click();
  await file(page).evaluate((input) => {
    const carried = new DataTransfer();
    carried.items.add(new File(["# Dropped\n"], "dropped.md", { type: "text/markdown" }));
    const well = input.parentElement!;
    well.dispatchEvent(new DragEvent("dragover", { dataTransfer: carried, bubbles: true, cancelable: true }));
    well.dispatchEvent(new DragEvent("drop", { dataTransfer: carried, bubbles: true, cancelable: true }));
  });
  // The field shows it as if it had been chosen there.
  await expect
    .poll(() => file(page).evaluate((input: HTMLInputElement) => input.files?.[0]?.name))
    .toBe("dropped.md");
  await add(page).click();
  await expect(added(page)).toBeVisible();
  const call = api.calls("post", "/reports/upload")[0]!;
  expect(call.query).toEqual({ filename: ["dropped.md"] });
  expect(call.bytes?.toString("utf8")).toBe("# Dropped\n");
});

test("the form refuses a file under its field without sending it: none chosen, empty, over 100 MiB, of no kind the service converts", async ({
  page,
  api,
}) => {
  await open(page, api);
  await source(page, "Upload a file").click();
  const refusal = form(page).getByRole("alert");

  await add(page).click();
  await expect(refusal).toHaveText("Choose a file.");
  await expect(file(page)).toHaveAttribute("aria-invalid", "true");
  expect(await file(page).getAttribute("aria-describedby")).toContain(await refusal.getAttribute("id"));

  await file(page).setInputFiles({ name: "empty.txt", mimeType: "text/plain", buffer: Buffer.alloc(0) });
  await expect(refusal).toHaveCount(0);
  await add(page).click();
  await expect(refusal).toHaveText("The file is empty.");

  // A picture: its first bytes hold a NUL and it is no PDF.
  await file(page).setInputFiles({ name: "figure.png", mimeType: "image/png", buffer: PNG });
  await expect(refusal).toHaveCount(0);
  await add(page).click();
  await expect(refusal).toHaveText("The file is not HTML, PDF, plain text or Markdown.");
  // The name does not decide: the same bytes called a PDF are refused as well.
  await file(page).setInputFiles({ name: "figure.pdf", mimeType: "application/pdf", buffer: PNG });
  await add(page).click();
  await expect(refusal).toHaveText("The file is not HTML, PDF, plain text or Markdown.");

  // One byte over 100 MiB. No such file is made: a small one that says it is that
  // large is dropped on the well, since the form goes by the size the file states.
  await file(page).evaluate((input: HTMLInputElement) => {
    const large = new File(["x"], "large.txt", { type: "text/plain" });
    Object.defineProperty(large, "size", { value: 100 * 1024 * 1024 + 1 });
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", { value: { files: [large] } });
    input.parentElement!.dispatchEvent(drop);
  });
  await expect(refusal).toHaveCount(0);
  await add(page).click();
  await expect(refusal).toHaveText("The file is larger than 100 MiB.");
  await expect(form(page).locator("div:has(> input[type=file])")).toHaveCSS("border-color", "rgb(255, 154, 143)");

  expect(writes(api)).toEqual([]);
  await expect(added(page)).toHaveCount(0);
});

test("the service refuses a file: its size and the time it took under the file's field, a detail under its own, the rest beside the button", async ({
  page,
  api,
}) => {
  await open(page, api);
  await source(page, "Upload a file").click();
  await file(page).setInputFiles(markdownFile);
  const refusals = form(page).getByRole("alert");
  const underFile = form(page).locator("div:has(> label):has(input[type=file]) > [role=alert]");
  const beside = form(page).locator("div:has(> button[type=submit]) [role=alert]");

  // Too large: the service's limit can be lower than the page's.
  api.answer("post", "/reports/upload", () =>
    refuse(413, "too_large", "The request body is larger than the limit."),
  );
  await add(page).click();
  await expect(refusals).toHaveText(["The request body is larger than the limit."]);
  await expect(underFile).toHaveText("The request body is larger than the limit.");
  await expect(file(page)).toHaveAttribute("aria-invalid", "true");
  await expect(beside).toHaveCount(0);

  api.answer("post", "/reports/upload", () =>
    refuse(408, "timeout", "The request body took too long to arrive."),
  );
  await add(page).click();
  await expect(underFile).toHaveText("The request body took too long to arrive.");

  // The file's name, as the query names it.
  api.answer("post", "/reports/upload", () =>
    invalid([{ field: "query.filename", message: "String should have at most 255 characters" }]),
  );
  await add(page).click();
  await expect(underFile).toHaveText("String should have at most 255 characters");

  // A detail, as the query names it.
  api.answer("post", "/reports/upload", () =>
    invalid([{ field: "query.title", message: "String should have at most 500 characters" }]),
  );
  await title(page).fill("A title");
  await add(page).click();
  await expect(refusals).toHaveText(["String should have at most 500 characters"]);
  await expect(underFile).toHaveCount(0);
  await expect(title(page)).toHaveAttribute("aria-invalid", "true");

  // A refusal that names no field: beside the button, in the service's words, as text.
  api.answer("post", "/reports/upload", () =>
    refuse(422, "invalid_request", `The filename must be a plain file name, without a path. ${MARKUP}`),
  );
  await add(page).click();
  await expect(beside).toHaveText(`The filename must be a plain file name, without a path. ${MARKUP}`);
  await expect(form(page).locator("img, strong")).toHaveCount(0);
  await expect(underFile).toHaveCount(0);

  // Two uploads are under way already: the notice, and nothing sent again.
  api.answer("post", "/reports/upload", down);
  await add(page).click();
  await expect(notices(page)).toHaveText(["The service is not available. Nothing was changed. Try again in a while."]);
  await expect(refusals).toHaveCount(0);

  expect(api.calls("post", "/reports/upload")).toHaveLength(6);
  // The file is still chosen, and is sent when the service takes it.
  api.answer("post", "/reports/upload", () => reply(submission(302, 912), 202));
  await add(page).click();
  await expect(added(page)).toBeVisible();
  expect(api.calls("post", "/reports/upload")[6]!.bytes?.toString("utf8")).toBe(MARKDOWN);
});

test("a key refused on 'Add report': the key dialog opens over the form, the text and the file stay, and nothing is sent until the operator sends it", async ({
  page,
  api,
}) => {
  await open(page, api);
  await source(page, "Upload a file").click();
  await file(page).setInputFiles(markdownFile);
  await title(page).fill("Typed and not sent");
  await publisher(page).fill("A publisher");
  api.answer("post", "/reports/upload", unauthenticated);
  await add(page).click();

  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  expect(await storedKey(page)).toBeNull();
  // The form is as it was, without its buttons: nothing can be sent without a key.
  await expect(title(page)).toHaveValue("Typed and not sent");
  await expect(publisher(page)).toHaveValue("A publisher");
  expect(await file(page).evaluate((input: HTMLInputElement) => input.files?.[0]?.name)).toBe("edr killers.md");
  await expect(add(page)).toHaveCount(0);
  await expect(form(page).locator("[role=status]")).toHaveText("No key is in use, so no report can be added.");
  await expect(form(page).locator("[role=alert]")).toHaveCount(0);
  // Closed, the dialog can be opened again from the form.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await title(page).press("Enter");
  await page.getByRole("button", { name: "Enter a key", exact: true }).click();
  await expect(dialog).toBeVisible();
  expect(api.calls("post", "/reports/upload")).toHaveLength(1);

  // A reader's key: the text stays, and the line says why it cannot be sent.
  api.answer("get", "/keys/current", READER);
  await dialog.getByRole("textbox", { name: "API key" }).fill("ltdb_reader");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(keyInUse(page, READER)).toBeVisible();
  await expect(add(page)).toHaveCount(0);
  await expect(form(page).locator("[role=status]")).toHaveText(
    "This key cannot add a report: a submitter or operator key is needed.",
  );
  await expect(page.getByRole("button", { name: "Enter a key", exact: true })).toHaveCount(0);
  await expect(title(page)).toHaveValue("Typed and not sent");
  await title(page).press("Enter");
  expect(api.calls("post", "/reports/upload")).toHaveLength(1);
  // A reader is given no way into the queue.
  await expect(recent(page).getByRole("link", { name: "Review text" })).toHaveCount(0);
});

test("after a key is refused and another accepted, the page sends nothing by itself; the operator's press sends the form as it stands", async ({
  page,
  api,
}) => {
  await open(page, api);
  await link(page).fill(LINK);
  await title(page).fill("Typed and not sent");
  api.answer("post", "/reports/url", unauthenticated);
  await add(page).click();
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  const sent = submission(301, 911, { source_url: LINK, title: "Typed and not sent" });
  api.answer("post", "/reports/url", () => reply(sent, 202));
  api.answer("get", "/keys/current", SUBMITTER);
  await dialog.getByRole("textbox", { name: "API key" }).fill("ltdb_submitter");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  // The list is read again with the new key; the write is not made again.
  await expect.poll(() => listReads(api).length).toBe(2);
  expect(listReads(api)[1]!.key).toBe("ltdb_submitter");
  expect(api.calls("post", "/reports/url")).toHaveLength(1);
  await expect(link(page)).toHaveValue(LINK);
  await expect(title(page)).toHaveValue("Typed and not sent");
  await add(page).click();
  await expect(added(page)).toBeVisible();
  expect(api.calls("post", "/reports/url")).toHaveLength(2);
  expect(api.calls("post", "/reports/url")[1]!.body).toEqual({ url: LINK, title: "Typed and not sent" });
  expect(api.calls("post", "/reports/url")[1]!.key).toBe("ltdb_submitter");
  // A submitter is offered neither the queue nor the job.
  await expect(added(page).getByRole("link")).toHaveCount(0);
  await expect(added(page).getByRole("button")).toHaveText(["Add another"]);
});

test("what was typed is asked about before the page is left, 'Cancel' leaves without asking, and Back does not bring it back", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api);
  await page.goto("/app/reports");
  await expect(page.getByRole("region", { name: "Reports" })).toBeVisible();
  await page.getByRole("banner").getByRole("link", { name: "Add report" }).click();
  await expect(page.locator("main h1")).toHaveText("Add a report");
  await link(page).fill(LINK);
  await title(page).fill("Typed and not sent");

  // A link of the page, and Back: the application asks.
  await page.getByRole("link", { name: "All reports" }).click();
  const leave = page.getByRole("dialog", { name: "Leave this page?" });
  await expect(leave).toBeVisible();
  await leave.getByRole("button", { name: "Stay on the page" }).click();
  await expect(leave).toBeHidden();
  await expect(page).toHaveURL(/\/app\/reports\/new$/);
  await expect(link(page)).toHaveValue(LINK);
  // The browser is asked to warn before a reload.
  expect(
    await page.evaluate(() => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }),
  ).toBe(true);

  // "Cancel" is the operator's own word for it: nothing is asked.
  await form(page).getByRole("link", { name: "Cancel" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect(leave).toHaveCount(0);
  // Back: the form is empty. Nothing typed is kept with an address.
  await page.goBack();
  await expect(page.locator("main h1")).toHaveText("Add a report");
  await expect(link(page)).toHaveValue("");
  await expect(title(page)).toHaveValue("");
  await expect(page).toHaveURL(/\/app\/reports\/new$/);
  expect(await page.evaluate(() => Object.keys(sessionStorage))).toEqual(["ltdb.key"]);
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
  // With nothing typed, nothing is asked.
  await page.getByRole("link", { name: "← Reports" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  expect(writes(api)).toEqual([]);
});

test("a report added after the page was left shows nothing on the page that follows", async ({ page, api }) => {
  await signIn(page, api);
  answerReports(api);
  answerAdd(api);
  const gate = held();
  api.answer("post", "/reports/url", async () => {
    await gate.promise;
    return refuse(409, "conflict", "A request with that idempotency key was in progress. Try again.");
  });
  await page.goto(ADDRESS);
  await link(page).fill(LINK);
  await add(page).click();
  await expect(add(page)).toHaveAttribute("aria-disabled", "true");
  // The page is left while the request is under way.
  await form(page).getByRole("link", { name: "Cancel" }).click();
  await expect(page.getByRole("region", { name: "Reports" })).toBeVisible();
  const answered = page.waitForResponse((response) => response.url().endsWith("/reports/url"));
  gate.release();
  await answered;
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.locator("main > [role=status]")).toHaveCount(0);
  await expect(page).toHaveURL(/\/app\/reports$/);
  expect(api.calls("post", "/reports/url")).toHaveLength(1);
});

test("a submitter adds a report and is offered nothing of the queue or the jobs", async ({ page, api }) => {
  await open(page, api, { who: SUBMITTER });
  // The navigation has no review queue and no jobs.
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText([
    "Reports",
    "Entities",
    "Campaigns",
    "Clusters",
    "Feeds",
  ]);
  // The list is read, without the way into the review.
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).nth(2)).toHaveText(
    "Phishing kit targets identity provider sign-in pagesSample Publisher Five · added 6 h ago from a linkawaiting review",
  );
  await expect(recent(page).getByRole("link")).toHaveText(["All reports"]);
  const sent = submission(301, 911, { source_url: LINK });
  api.answer("post", "/reports/url", () => reply(sent, 202));
  await link(page).fill(LINK);
  await add(page).click();
  await expect(added(page)).toBeVisible();
  await expect(added(page)).toContainText("Report added");
  await expect(added(page).getByRole("link")).toHaveCount(0);
  await expect(added(page).getByRole("button")).toHaveText(["Add another"]);
  expect(api.calls("post", "/reports/url")[0]!.body).toEqual({ url: LINK });
  expect(api.log().filter((line) => line.startsWith("GET /jobs") || line.startsWith("GET /mentions"))).toEqual([]);
});

test("a reader is shown why the page is closed, and nothing is asked for", async ({ page, api }) => {
  await signIn(page, api, READER);
  await page.goto(ADDRESS);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This key cannot open Add a report");
  await expect(page.getByRole("main")).toContainText(
    "Adding a report is for submitter and operator keys. The key in use is a reader key.",
  );
  await expect(page.locator("form")).toHaveCount(0);
  expect(api.log()).toEqual(["GET /keys/current"]);
});

test("from the page after a search: 'Add report' in the header opens the page, and '← Reports' leads back to Reports", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerSearch(api);
  await page.goto("/app/search?q=process+injection");
  await expect(page.getByRole("banner").getByRole("link", { name: "Add report" })).toBeVisible();
  answerAdd(api);
  await page.getByRole("banner").getByRole("link", { name: "Add report" }).click();
  await expect(page).toHaveURL(/\/app\/reports\/new$/);
  await expect(page.locator("main h1")).toHaveText("Add a report");
  await expect(add(page)).toBeVisible();
  await expect(rows(page)).toHaveCount(3);
  // The page has no "Add report" of its own in the header.
  await expect(page.getByRole("banner").getByRole("link", { name: "Add report" })).toHaveCount(0);
  answerReports(api);
  await page.getByRole("link", { name: "← Reports" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect(page.getByRole("region", { name: "Reports" })).toBeVisible();
});

test("'Go to review queue' after a report was added opens the queue", async ({ page, api }) => {
  await open(page, api);
  api.answer("post", "/reports/url", () => reply(submission(301, 911, { source_url: LINK }), 202));
  await link(page).fill(LINK);
  await add(page).click();
  answerQueue(api);
  await added(page).getByRole("link", { name: "Go to review queue" }).click();
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect(page.locator("main h1")).toHaveText("Review queue");
  await expect(page.getByRole("region", { name: /^Text to confirm/ })).toBeVisible();
});
