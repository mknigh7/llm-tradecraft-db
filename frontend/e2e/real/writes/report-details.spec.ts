// An operator edits a report's details and its score override on the
// report's page, against the service itself. What the page shows afterwards
// is the service's own answer.
import { metaLine, qualityLine } from "../../../src/report/words";
import { expect, test } from "../../fixtures";
import { choose, details, main, openReport, seeded, title, writesOf, type Report } from "../report";
import { ask } from "../stack";

test("an operator edits the details of a report and its score override", async ({ page }) => {
  const id = seeded().reports["ransomware"]!.id;
  const path = `/reports/${id}`;
  const sent = writesOf(page);
  await openReport(page, "operator", id);
  const before = await ask<Report>(page, "operator", path);
  expect(before.quality_override).not.toBeNull();

  // The dialog has the service's details.
  await choose(page, "Edit metadata");
  const form = page.getByRole("dialog", { name: "Edit report details" });
  await expect(form.getByRole("textbox", { name: "Title" })).toHaveValue(before.title!);
  await expect(form.getByRole("textbox", { name: "Publisher" })).toHaveValue(before.publisher!);
  await expect(form.getByLabel("Published on")).toHaveValue(before.published_on!);

  // A title the service refuses: its message under the field, and nothing stored.
  await form.getByRole("textbox", { name: "Title" }).fill("x".repeat(501));
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("textbox", { name: "Title" })).toHaveAccessibleDescription(
    "String should have at most 500 characters",
  );
  expect((await ask<Report>(page, "operator", path)).title).toBe(before.title);

  // The title and the date changed, the publisher emptied.
  await form.getByRole("textbox", { name: "Title" }).fill("Akira ransomware, as edited");
  await form.getByRole("textbox", { name: "Publisher" }).fill("");
  await form.getByLabel("Published on").fill("2026-02-03");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toBeHidden();
  expect(sent[sent.length - 1]).toEqual({
    method: "PATCH",
    path,
    body: { title: "Akira ransomware, as edited", publisher: null, published_on: "2026-02-03" },
  });
  const edited = await ask<Report>(page, "operator", path);
  expect(edited).toMatchObject({
    title: "Akira ransomware, as edited",
    publisher: null,
    published_on: "2026-02-03",
  });
  await expect(title(page)).toHaveText(edited.title!);
  await expect(main(page).locator("h1 + p")).toHaveText(metaLine(edited));
  // Opened again, the dialog has what the service has.
  await choose(page, "Edit metadata");
  await expect(form.getByRole("textbox", { name: "Publisher" })).toHaveValue("");
  await expect(form.getByLabel("Published on")).toHaveValue("2026-02-03");
  await form.getByRole("button", { name: "Cancel" }).click();

  // The override: cleared, then set.
  await page.getByRole("button", { name: "Report details" }).click();
  const drawer = details(page);
  await expect(drawer).toContainText(qualityLine(before));
  await drawer.getByRole("button", { name: "Override score" }).click();
  await expect(drawer.getByRole("spinbutton", { name: "Score, 0 to 1" })).toHaveValue(
    before.quality_override!.toFixed(2),
  );
  await drawer.getByRole("button", { name: "Clear override" }).click();
  await expect(drawer).toContainText("Computed score. No override.");
  expect(sent[sent.length - 1]).toEqual({ method: "PATCH", path, body: { quality_override: null } });
  const cleared = await ask<Report>(page, "operator", path);
  expect(cleared).toMatchObject({ quality_override: null, quality: before.quality_score });
  await expect(main(page).getByText(`quality ${cleared.quality!.toFixed(2)}`, { exact: true })).toBeAttached();

  await drawer.getByRole("button", { name: "Override score" }).click();
  await drawer.getByRole("spinbutton", { name: "Score, 0 to 1" }).fill("0.45");
  await drawer.getByRole("button", { name: "Save" }).click();
  await expect(drawer.getByRole("spinbutton")).toHaveCount(0);
  const set = await ask<Report>(page, "operator", path);
  expect(sent[sent.length - 1]).toEqual({ method: "PATCH", path, body: { quality_override: 0.45 } });
  expect(set).toMatchObject({ quality_override: 0.45, quality: 0.45 });
  await expect(drawer).toContainText(qualityLine(set));
  await expect(drawer.getByText("0.45", { exact: true })).toBeVisible();
  await expect(main(page).getByText("quality 0.45", { exact: true })).toBeAttached();
  // A reload shows the same: it is what the service has.
  await page.reload();
  await expect(title(page)).toHaveText("Akira ransomware, as edited");
  await expect(details(page)).toContainText(qualityLine(set));
});
