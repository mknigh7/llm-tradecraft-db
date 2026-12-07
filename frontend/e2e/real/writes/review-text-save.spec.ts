// An operator edits a draft and saves it, against the service itself: the
// service holds the text as typed and its revision moves by one for each
// save; opened again, the page shows what was saved and saves from the new
// revision.
import { expect, test } from "../../fixtures";
import { area, barState, pane, preview, save, type, openEditor, showConverted } from "../../support/reviewTextPage";
import { openReview, readsOf, seeded, writesOf, type Draft, type Report } from "../reviewText";
import { ask } from "../stack";

test("an operator saves a draft twice: the service holds the text and the revision moves; loaded again, the page shows it", async ({
  page,
}) => {
  const id = seeded().reports["review"]!.id;
  const before = await ask<Draft>(page, "operator", `/reports/${id}/draft`);
  const conversion = await ask<{ markdown: string }>(page, "operator", `/reports/${id}/converted`);
  const sent = writesOf(page);
  const drafts = readsOf(page, `/reports/${id}/draft`);
  await openReview(page, "operator", id);
  await expect(area(page)).toHaveValue(before.markdown);

  // Markup and a command, typed as an operator types them: stored exactly.
  const added = '\n\n<b>bold</b> and `certutil -urlcache -f "https://example.invalid/a b"`  ';
  await type(page, added);
  const first = `${before.markdown}${added}`;
  await expect(area(page)).toHaveValue(first);
  await expect(barState(page)).toHaveText("Not saved yet. Models see nothing until you confirm.");
  // Nothing is sent until "Save draft" is pressed.
  expect(sent).toEqual([]);
  expect((await ask<Draft>(page, "operator", `/reports/${id}/draft`)).revision).toBe(before.revision);

  await save(page).click();
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  expect(sent).toEqual([
    {
      method: "PUT",
      path: `/reports/${id}/draft`,
      query: {},
      body: { markdown: first, revision: before.revision },
      type: "application/json",
    },
  ]);
  const stored = await ask<Draft>(page, "operator", `/reports/${id}/draft`);
  expect(stored).toEqual({ markdown: first, revision: before.revision + 1 });
  expect((await ask<Report>(page, "operator", `/reports/${id}`)).draft_revision).toBe(before.revision + 1);
  // The page shows what it sent, and the typed HTML as text in the preview.
  await expect(area(page)).toHaveValue(first);
  await expect(preview(page)).toContainText("<b>bold</b> and certutil");
  await expect(preview(page).locator("b")).toHaveCount(0);

  // A second save goes from the revision the service answered.
  await type(page, "\nA last line.");
  await save(page).click();
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  expect(sent).toHaveLength(2);
  expect(sent[1]!.body).toEqual({ markdown: `${first}\nA last line.`, revision: before.revision + 1 });
  const second = await ask<Draft>(page, "operator", `/reports/${id}/draft`);
  expect(second).toEqual({ markdown: `${first}\nA last line.`, revision: before.revision + 2 });
  // The page did not read the draft again for either save.
  expect(drafts).toHaveLength(1);

  // Loaded again: the page shows the saved draft, and the conversion is as it was.
  await page.reload();
  await openEditor(page);
  await expect(area(page)).toHaveValue(second.markdown);
  await showConverted(page);
  await expect(pane(page, "Converter output").locator("pre")).toHaveText(conversion.markdown);
  expect(await ask<{ markdown: string }>(page, "operator", `/reports/${id}/converted`)).toEqual(conversion);
  await type(page, "\nAfter the reload.");
  await save(page).click();
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  expect(sent[2]!.body).toEqual({
    markdown: `${second.markdown}\nAfter the reload.`,
    revision: before.revision + 2,
  });
  expect((await ask<Draft>(page, "operator", `/reports/${id}/draft`)).revision).toBe(before.revision + 3);
  // The report still awaits review: a save confirms nothing.
  const report = await ask<Report>(page, "operator", `/reports/${id}`);
  expect(report.state).toBe("awaiting_review");
  expect(report.confirmed_at).toBeNull();
});
