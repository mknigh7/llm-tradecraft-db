// A submitter, start to end, against the service of the test stack: the key
// typed into the key page, every page a submitter may see by the pages' own
// links, every page it may not see, which says why, and the two writes a
// submitter may make: a report from a link and a report from a file. Each
// queues an ingest job, which stays queued: no worker runs on the test
// stack. The database is seeded again before this file.
import { createHash } from "node:crypto";
import { expect, test } from "../../fixtures";
import { add, added, file, form, link, recent, recentRows, title, type Report, type Row } from "../intake";
import { ask } from "../stack";
import { closedPages, readingTour, signIn, written } from "../walk";

const LINK = "https://example.invalid/e2e/walk/submitter";
const TEXT = "# Notes of a submitter\n\nThe service is installed with `sc.exe create`.\n";
const BYTES = Buffer.from(TEXT, "utf8");

test("a submitter walks through the application: the sign-in, every page it may see, why the others are closed, and a report added from a link and one from a file", async ({
  page,
}) => {
  test.setTimeout(240_000);
  // A control that is not there fails its step at once, not the whole walk at its end.
  page.setDefaultTimeout(20_000);
  const sent = written(page);

  await test.step("sign in: Add a report is asked for, and 'Continue' leads on to it", async () => {
    await signIn(page, "submitter", "/app/reports/new");
    await expect(page.locator("main h1")).toHaveText("Add a report");
    await expect(recentRows(page).first()).toBeVisible();
    // The three ways back to Reports, each followed, with "Add report" in
    // Reports' header as the way here again: "All reports" over the list,
    // "Cancel", which does not ask about what was typed, and "← Reports".
    const reports = page.getByRole("heading", { level: 1, name: "Report inventory · newest first" });
    const again = async () => {
      await expect(reports).toBeVisible();
      await page.getByRole("banner").getByRole("link", { name: "Add report" }).click();
      await expect(page.locator("main h1")).toHaveText("Add a report");
    };
    await recent(page).getByRole("link", { name: "All reports" }).click();
    await again();
    await title(page).fill("Typed, and given up");
    await form(page).getByRole("link", { name: "Cancel" }).click();
    await again();
    await expect(title(page)).toHaveValue("");
    await page.getByRole("main").getByRole("link", { name: "← Reports" }).click();
    await expect(reports).toBeVisible();
  });

  await readingTour(page, "submitter");
  await closedPages(page, "submitter");
  // closedPages ends on Reports, by "All reports".
  expect(sent.filter((line) => line !== "POST /search")).toEqual([]);

  const before = await ask<Row[]>(page, "submitter", "/reports?limit=5");
  let first!: Row;
  await test.step("Add a report, from the header of the page after a search: a report from a link, whose ingest job is queued", async () => {
    const box = page.getByRole("searchbox", { name: /^Search the text/ });
    await box.fill("vssadmin");
    await box.press("Enter");
    await expect.poll(() => new URL(page.url()).pathname).toBe("/app/search");
    await page.getByRole("banner").getByRole("link", { name: "Add report" }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/app/reports/new");
    await expect(page.locator("main h1")).toHaveText("Add a report");
    await link(page).fill(LINK);
    await title(page).fill("A submitter's report, from a link");
    await add(page).click();
    const card = added(page);
    await expect(card.getByRole("heading", { level: 2 })).toHaveText("Report added");
    expect(sent.filter((line) => line !== "POST /search")).toEqual(["POST /reports/url"]);
    first = (await ask<Row[]>(page, "submitter", "/reports?limit=5"))[0]!;
    expect(first.id).toBeGreaterThan(before[0]!.id);
    expect(first).toMatchObject({
      state: "ingesting",
      source_url: LINK,
      title: "A submitter's report, from a link",
      filename: null,
    });
    expect(first.latest_job).toMatchObject({ kind: "ingest", state: "queued", error: null });
    await expect(card).toContainText("ingesting");
    await expect(card.locator("p")).toContainText(
      "The ingest job is downloading it, storing a snapshot and converting it to Markdown.",
    );
    // The queue and the job are an operator's: a submitter is given no link to them.
    await expect(card.getByRole("link")).toHaveCount(0);
    await expect(recentRows(page).first()).toContainText("A submitter's report, from a link");
    await expect(recentRows(page).first()).toContainText("from a linkingesting");
  });

  await test.step("'Add another': a report from a file, which arrives byte for byte and is queued too", async () => {
    await added(page).getByRole("button", { name: "Add another" }).click();
    await page.getByRole("button", { name: "Upload a file" }).click();
    await file(page).setInputFiles({ name: "submitter notes.md", mimeType: "text/markdown", buffer: BYTES });
    await title(page).fill("A submitter's report, from a file");
    await add(page).click();
    const card = added(page);
    await expect(card.getByRole("heading", { level: 2 })).toHaveText("Report added");
    expect(sent.filter((line) => line !== "POST /search")).toEqual(["POST /reports/url", "POST /reports/upload"]);
    const second = (await ask<Row[]>(page, "submitter", "/reports?limit=5"))[0]!;
    expect(second.id).toBeGreaterThan(first.id);
    expect(second).toMatchObject({
      state: "ingesting",
      title: "A submitter's report, from a file",
      source_url: null,
      filename: "submitter notes.md",
      content_hash: createHash("sha256").update(BYTES).digest("hex"),
    });
    expect(second.latest_job).toMatchObject({ kind: "ingest", state: "queued", error: null });
    await expect(card.locator("p")).toContainText("The ingest job is converting it to Markdown.");
    await expect(card.getByRole("link")).toHaveCount(0);
    await expect(recentRows(page).first()).toContainText("from a fileingesting");
    await expect(recentRows(page).nth(1)).toContainText("from a linkingesting");

    // Both are in the inventory, and each opens: a report with no text yet.
    await page.getByRole("main").getByRole("link", { name: "← Reports" }).click();
    const inventory = page.getByRole("region", { name: "Reports" });
    await inventory.getByRole("link", { name: "A submitter's report, from a file", exact: true }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/app/reports/${second.id}`);
    await expect(page.locator("main h1")).toHaveText("A submitter's report, from a file");
    await expect(page.locator("main [role=status]").filter({ hasText: "as job #" })).toContainText(
      `job #${second.latest_job!.id}`,
    );
    // Neither job has moved: nothing works on the test stack.
    for (const row of [first, second]) {
      const now = await ask<Report>(page, "submitter", `/reports/${row.id}`);
      expect(now.state).toBe("ingesting");
      expect(now.latest_job).toEqual(row.latest_job);
    }
    expect(sent.filter((line) => line !== "POST /search")).toHaveLength(2);
  });
});
