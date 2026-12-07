// An operator deletes a report from its page, against the service itself:
// the dialog asks first, and the page goes to Reports, where the report is
// gone.
import { deleteLines } from "../../../src/report/words";
import { expect, test } from "../../fixtures";
import { answerOf, choose, openReport, seeded, title, writesOf, type Report } from "../report";
import { ask } from "../stack";

test("an operator deletes a report: the dialog asks first, and Reports no longer lists it", async ({ page }) => {
  const { reports, markup } = seeded();
  const one = reports["phishing"]!;
  const path = `/reports/${one.id}`;
  // Its title has markup, which the dialog shows as text.
  expect(one.title).toContain(markup.html);
  const sent = writesOf(page);
  await openReport(page, "operator", one.id);
  const before = await ask<Report>(page, "operator", path);
  await expect(title(page)).toHaveText(one.title);

  await choose(page, "Delete report");
  const asking = page.getByRole("dialog", { name: "Delete this report?" });
  await expect(asking.locator("p")).toHaveText([`"${one.title}" is removed for good. This cannot be undone.`]);
  await expect(asking.locator("img")).toHaveCount(0);
  await expect(asking.getByRole("listitem")).toHaveText(deleteLines(before));
  // "Keep the report" keeps it.
  await asking.getByRole("button", { name: "Keep the report" }).click();
  await expect(asking).toBeHidden();
  expect(sent).toEqual([]);
  expect((await answerOf(page, "operator", "GET", path)).status).toBe(200);

  await choose(page, "Delete report");
  await asking.getByRole("button", { name: "Delete report" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  expect(sent).toEqual([{ method: "DELETE", path, body: null }]);
  // Reports, without it.
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByRole("link", { name: reports["rich"]!.title })).toBeVisible();
  await expect(page.getByRole("link", { name: one.title })).toHaveCount(0);
  // The service no longer has it, and its address says so.
  const gone = await answerOf(page, "operator", "GET", path);
  expect(gone.status).toBe(404);
  await page.goto(`/app/reports/${one.id}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Report ${one.id} was not found`);
});
