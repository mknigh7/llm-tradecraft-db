// An operator queues a new extraction of a report, on the report's page,
// against the service itself. No worker runs on the test stack: the job
// stays queued. A second run is the service's conflict.
import { extractionIntro } from "../../../src/report/words";
import { expect, test } from "../../fixtures";
import { choose, jobNotice, openReport, seeded, title, writesOf, type Report } from "../report";
import { ask, withKey } from "../stack";

test("an operator re-runs extraction: the queued job is shown; a second run is refused by the service", async ({
  page,
  context,
}) => {
  const id = seeded().reports["advisory"]!.id;
  const path = `/reports/${id}`;
  const before = await ask<Report>(page, "operator", path);
  // Its last re-run failed: the report is ready, and nothing is under way.
  expect(before).toMatchObject({ state: "ready", latest_job: { kind: "extraction", state: "failed" } });

  const other = await context.newPage();
  await withKey(other, "operator");
  await other.goto(`/app${path}`);
  await expect(title(other)).toBeVisible();
  await choose(other, "Re-run extraction");
  const otherBox = other.getByRole("dialog", { name: "Re-run extraction" });
  await expect(otherBox.getByRole("button", { name: "Queue extraction" })).toBeVisible();

  const sent = writesOf(page);
  await openReport(page, "operator", id);
  await expect(jobNotice(page)).toContainText(`Extraction failed as job #${before.latest_job!.id}.`);
  await choose(page, "Re-run extraction");
  const box = page.getByRole("dialog", { name: "Re-run extraction" });
  await expect(box.locator("p")).toHaveText([extractionIntro(before.summary)]);
  await expect(box.getByRole("listitem").nth(1)).toHaveText(
    `The new behaviors then replace the current ${before.summary!.behaviors}. The old ones are kept for the record.`,
  );
  await box.getByRole("button", { name: "Queue extraction" }).click();
  await expect(box).toBeHidden();
  expect(sent).toEqual([{ method: "POST", path: `${path}/analyses`, body: null }]);
  const queued = await ask<Report>(page, "operator", path);
  expect(queued.latest_job).toMatchObject({ kind: "extraction", state: "queued", error: null });
  expect(queued.latest_job!.id).toBeGreaterThan(before.latest_job!.id);
  // The report stays ready and keeps what it shows.
  expect(queued.state).toBe("ready");
  expect(queued.active_extraction_id).toBe(before.active_extraction_id);
  await expect(jobNotice(page)).toHaveText(
    `Extraction is queued as job #${queued.latest_job!.id}. The behaviors shown here stay in place until the whole run has finished.Open the job`,
  );
  // The page knows the job: its dialogs offer nothing to queue.
  await choose(page, "Re-run extraction");
  await expect(box.getByRole("alert")).toHaveText(
    `Job #${queued.latest_job!.id} is already queued for this report. A report can have one queued or running job at a time.`,
  );
  await expect(box.getByRole("button")).toHaveText(["Close"]);
  await box.getByRole("button", { name: "Close" }).click();
  await choose(page, "Re-run technique mapping");
  await expect(page.getByRole("dialog", { name: "Re-run technique mapping" }).getByRole("button")).toHaveText([
    "Close",
  ]);
  expect(sent).toHaveLength(1);

  // The other tab does not know: the service's conflict, in its words.
  const otherSent = writesOf(other);
  await otherBox.getByRole("button", { name: "Queue extraction" }).click();
  await expect(otherBox.getByRole("alert").filter({ hasText: "already has" })).toHaveText(
    "The report already has a queued or running job.",
  );
  expect(otherSent).toEqual([{ method: "POST", path: `${path}/analyses`, body: null }]);
  await expect(otherBox.getByRole("button")).toHaveText(["Close"]);
  const after = await ask<Report>(page, "operator", path);
  expect(after.latest_job).toEqual(queued.latest_job);
});
