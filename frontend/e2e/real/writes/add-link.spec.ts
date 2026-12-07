// An operator adds a report from a link, on Add a report, against the
// service itself. The link is under example.invalid and nothing fetches it:
// no worker runs on the test stack, so the ingest job the service queues
// stays queued, and the page is seen to follow it.
import { expect, test } from "../../fixtures";
import {
  add,
  added,
  answerOf,
  form,
  link,
  openAdd,
  publisher,
  published,
  readsOf,
  recentRows,
  title,
  writesOf,
  type Job,
  type Report,
  type Row,
} from "../intake";
import { ask } from "../stack";

const LINK = "https://example.invalid/e2e/reports/edr-killers";

test("an operator adds a report from a link: the service's refusal of a link that is none, then the report and its queued job, which stays queued", async ({
  page,
}) => {
  const start = new Date();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
  const before = await ask<Row[]>(page, "operator", "/reports?limit=5");
  const sent = writesOf(page);
  const lists = readsOf(page, "/reports");
  await openAdd(page, "operator");

  // A link the service does not fetch: its words under the field, and nothing is added.
  await link(page).fill("ftp://example.invalid/e2e/report");
  await title(page).fill("EDR killers built on vulnerable drivers");
  await add(page).click();
  await expect(form(page).getByRole("alert")).toHaveText(["Value error, the URL must start with http:// or https://"]);
  await expect(link(page)).toHaveAttribute("aria-invalid", "true");
  expect(sent).toEqual([
    {
      method: "POST",
      path: "/reports/url",
      query: {},
      body: { url: "ftp://example.invalid/e2e/report", title: "EDR killers built on vulnerable drivers" },
      type: "application/json",
    },
  ]);
  expect((await ask<Row[]>(page, "operator", "/reports?limit=5")).map((row) => row.id)).toEqual(
    before.map((row) => row.id),
  );

  // The link, with every detail.
  await link(page).fill(LINK);
  await publisher(page).fill("Fabrikam Security");
  await published(page).fill("2026-11-02");
  await add(page).click();
  const card = added(page);
  await expect(card).toBeVisible();
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual({
    method: "POST",
    path: "/reports/url",
    query: {},
    body: {
      url: LINK,
      title: "EDR killers built on vulnerable drivers",
      publisher: "Fabrikam Security",
      published_on: "2026-11-02",
    },
    type: "application/json",
  });

  // The service has one more report, as it was given, and its ingest job is queued.
  const newest = await ask<Row[]>(page, "operator", "/reports?limit=5");
  const made = newest[0]!;
  expect(made.id).toBeGreaterThan(before[0]!.id);
  expect(newest.slice(1).map((row) => row.id)).toEqual(before.slice(0, 4).map((row) => row.id));
  expect(made).toMatchObject({
    state: "ingesting",
    source_url: LINK,
    title: "EDR killers built on vulnerable drivers",
    publisher: "Fabrikam Security",
    published_on: "2026-11-02",
    filename: null,
    content_hash: null,
  });
  expect(made.latest_job).toMatchObject({ kind: "ingest", state: "queued", error: null });
  const job = await ask<Job>(page, "operator", `/jobs/${made.latest_job!.id}`);
  expect(job).toMatchObject({ kind: "ingest", state: "queued", report_id: made.id, attempts: 0, started_at: null });

  // The page says what the service answered: the state, the queue, the job.
  await expect(card.getByRole("heading", { level: 2 })).toHaveText("Report added");
  await expect(card).toContainText("ingesting");
  await expect(card.locator("p")).toContainText("The ingest job is downloading it, storing a snapshot and converting it to Markdown.");
  await expect(card.getByRole("link", { name: "Go to review queue" })).toHaveAttribute("href", "/app/review");
  await expect(card.getByRole("link", { name: "Open the job" })).toHaveAttribute(
    "href",
    `/app/jobs?job=${job.id}`,
  );
  // "Added recently" has it first, from a link.
  await expect(recentRows(page)).toHaveCount(5);
  await expect(recentRows(page).first()).toContainText("EDR killers built on vulnerable drivers");
  await expect(recentRows(page).first()).toContainText("Fabrikam Security · added ");
  await expect(recentRows(page).first()).toContainText("from a linkingesting");
  await expect(recentRows(page).nth(1)).toContainText(before[0]!.title!);

  // The page follows the list every 5 seconds; no worker takes the job, so nothing moves.
  const first = lists.length;
  await expect(async () => {
    await page.clock.runFor(5000);
    expect(lists.length).toBeGreaterThanOrEqual(first + 2);
  }).toPass({ intervals: [20] });
  await expect(card).toContainText("ingesting");
  const after = await ask<Report>(page, "operator", `/reports/${made.id}`);
  expect(after.state).toBe("ingesting");
  expect(after.latest_job).toEqual(made.latest_job);
  // Nothing was sent again by the page.
  expect(sent).toHaveLength(2);
  // A reader's key reads the new report as well.
  const reader = await answerOf(page, "reader", "GET", `/reports/${made.id}`);
  expect(reader.status).toBe(200);
});
