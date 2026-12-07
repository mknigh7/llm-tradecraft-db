// A save the service's revision check refuses, against the service
// itself: the draft is saved through the API, as another client saves it,
// between the page's load and its save. The page shows the service's
// message and keeps the text; "Load the saved draft" brings what the other
// client saved, and its revision.
import { expect, test } from "../../fixtures";
import {
  alert,
  area,
  barState,
  button,
  loadSaved,
  replace,
  save,
  type,
} from "../../support/reviewTextPage";
import {
  messageOf,
  openReview,
  readsOf,
  seeded,
  tell,
  writesOf,
  type Draft,
  type ErrorBody,
} from "../reviewText";
import { ask } from "../stack";

test("a draft saved elsewhere after the page opened: the page's save is refused in the service's words, its text kept, and the saved draft loaded on request", async ({
  page,
}) => {
  const id = seeded().reports["review"]!.id;
  const before = await ask<Draft>(page, "operator", `/reports/${id}/draft`);
  const sent = writesOf(page);
  const drafts = readsOf(page, `/reports/${id}/draft`);
  await openReview(page, "operator", id);
  await type(page, "\nMine, typed on the page.");
  const mine = `${before.markdown}\nMine, typed on the page.`;

  // Another client saves the draft: the revision moves on.
  const theirs = `${before.markdown}\nTheirs, saved through the API.`;
  const elsewhere = await tell(page, "operator", "PUT", `/reports/${id}/draft`, {
    revision: before.revision,
    markdown: theirs,
  });
  expect(elsewhere.status).toBe(200);
  expect(elsewhere.json).toEqual({ revision: before.revision + 1, markdown: theirs });
  // What the service says to a save from the old revision.
  const refusal = await tell(page, "operator", "PUT", `/reports/${id}/draft`, {
    revision: before.revision,
    markdown: mine,
  });
  expect(refusal.status).toBe(409);
  // A conflict about the state: it names no field.
  expect(refusal.json).toMatchObject({ error: { code: "conflict" } });
  expect((refusal.json as ErrorBody).error.fields ?? null).toBeNull();

  await save(page).click();
  await expect(alert(page)).toHaveText(`Not saved. ${messageOf(refusal.json)}Load the saved draft`);
  expect(sent).toEqual([
    {
      method: "PUT",
      path: `/reports/${id}/draft`,
      query: {},
      body: { markdown: mine, revision: before.revision },
      type: "application/json",
    },
  ]);
  // The text is kept, and the service still holds the other client's.
  await expect(area(page)).toHaveValue(mine);
  expect(await ask<Draft>(page, "operator", `/reports/${id}/draft`)).toEqual(elsewhere.json);
  // Saving again is refused again: the page did not take the new revision by itself.
  await save(page).click();
  await expect(alert(page)).toContainText(messageOf(refusal.json));
  expect(sent).toHaveLength(2);
  expect(sent[1]!.body).toEqual({ markdown: mine, revision: before.revision });
  expect(drafts).toHaveLength(1);

  // "Load the saved draft" asks, since the text is not saved, and then brings the service's draft.
  await loadSaved(page).click();
  await expect(replace(page)).toBeVisible();
  await button(replace(page), "Keep my text").click();
  await expect(area(page)).toHaveValue(mine);
  expect(drafts).toHaveLength(1);
  await loadSaved(page).click();
  await button(replace(page), "Replace the text").click();
  await expect(area(page)).toHaveValue(theirs);
  await expect(alert(page)).toHaveCount(0);
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  expect(drafts).toHaveLength(2);

  // A save from the loaded revision is accepted.
  await type(page, "\nMine again.");
  await save(page).click();
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  expect(sent[2]!.body).toEqual({ markdown: `${theirs}\nMine again.`, revision: before.revision + 1 });
  expect(await ask<Draft>(page, "operator", `/reports/${id}/draft`)).toEqual({
    markdown: `${theirs}\nMine again.`,
    revision: before.revision + 2,
  });
});
