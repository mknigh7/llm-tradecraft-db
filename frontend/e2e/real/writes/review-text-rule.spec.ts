// A save one of the service's text rules refuses, against the service
// itself: a text of nothing but spaces "is empty" (design 6.10). The page
// shows the service's message after "Not saved.", keeps the text, and the
// draft the service holds is untouched.
import { expect, test } from "../../fixtures";
import { alert, area, barState, loadSaved, save } from "../../support/reviewTextPage";
import {
  messageOf,
  openReview,
  seeded,
  tell,
  writesOf,
  type Draft,
  type ErrorBody,
} from "../reviewText";
import { ask } from "../stack";

test("a text of spaces is refused by the service's rule: its words on the page, the text kept, the stored draft untouched; corrected, it is saved", async ({
  page,
}) => {
  const id = seeded().reports["review"]!.id;
  const before = await ask<Draft>(page, "operator", `/reports/${id}/draft`);
  const sent = writesOf(page);
  await openReview(page, "operator", id);
  const blank = "   \n\n  ";
  await area(page).fill(blank);

  await save(page).click();
  await expect(alert(page)).toContainText("Not saved.");
  // The service's own answer to the same text: a 422 that names no field.
  const refusal = await tell(page, "operator", "PUT", `/reports/${id}/draft`, {
    revision: before.revision,
    markdown: blank,
  });
  expect(refusal.status).toBe(422);
  expect(refusal.json).toMatchObject({ error: { code: "invalid_request" } });
  expect((refusal.json as ErrorBody).error.fields ?? null).toBeNull();
  await expect(alert(page)).toHaveText(`Not saved. ${messageOf(refusal.json)}`);
  // A text rule is not a change of state: there is no saved draft to load in its place.
  await expect(loadSaved(page)).toHaveCount(0);
  expect(sent).toEqual([
    {
      method: "PUT",
      path: `/reports/${id}/draft`,
      query: {},
      body: { markdown: blank, revision: before.revision },
      type: "application/json",
    },
  ]);
  await expect(area(page)).toHaveValue(blank);
  expect(await ask<Draft>(page, "operator", `/reports/${id}/draft`)).toEqual(before);

  // Corrected and sent again, from the same revision.
  await area(page).fill("# Kerberos relay\n\nCorrected.");
  await save(page).click();
  await expect(alert(page)).toHaveCount(0);
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  expect(sent[1]!.body).toEqual({ markdown: "# Kerberos relay\n\nCorrected.", revision: before.revision });
  expect(await ask<Draft>(page, "operator", `/reports/${id}/draft`)).toEqual({
    markdown: "# Kerberos relay\n\nCorrected.",
    revision: before.revision + 1,
  });
});
