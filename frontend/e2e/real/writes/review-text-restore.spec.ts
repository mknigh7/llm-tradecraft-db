// "Restore conversion" against the service itself: the converter's output,
// as the service serves it, replaces the text in the text area; nothing is
// stored until it is saved, and then the draft the service holds is the
// conversion.
import { expect, test } from "../../fixtures";
import {
  area,
  barState,
  button,
  converted,
  replace,
  restore,
  save,
  type,
  showConverted,
} from "../../support/reviewTextPage";
import { openReview, readsOf, seeded, writesOf, type Converted, type Draft } from "../reviewText";
import { ask } from "../stack";

test("an operator restores the conversion and saves it: the service's draft is its converter's output", async ({
  page,
}) => {
  const id = seeded().reports["review"]!.id;
  const before = await ask<Draft>(page, "operator", `/reports/${id}/draft`);
  const conversion = await ask<Converted>(page, "operator", `/reports/${id}/converted`);
  expect(before.markdown).not.toBe(conversion.markdown);
  const sent = writesOf(page);
  const reads = readsOf(page, `/reports/${id}/converted`);
  await openReview(page, "operator", id);
  await showConverted(page);
  await expect(converted(page)).toHaveText(conversion.markdown);

  // Unsaved text of the operator's: the page asks before it replaces it.
  await type(page, "\nMine.");
  await restore(page).click();
  await expect(replace(page)).toBeVisible();
  await button(replace(page), "Replace the text").click();
  await expect(area(page)).toHaveValue(conversion.markdown);
  await expect(barState(page)).toHaveText("Not saved yet. Models see nothing until you confirm.");
  // The conversion was read once, when the page opened; nothing is stored yet.
  expect(reads).toHaveLength(1);
  expect(sent).toEqual([]);
  expect(await ask<Draft>(page, "operator", `/reports/${id}/draft`)).toEqual(before);

  await save(page).click();
  await expect(barState(page)).toHaveText(
    "This is the conversion, not edited. Models see nothing until you confirm.",
  );
  expect(sent).toEqual([
    {
      method: "PUT",
      path: `/reports/${id}/draft`,
      query: {},
      body: { markdown: conversion.markdown, revision: before.revision },
      type: "application/json",
    },
  ]);
  expect(await ask<Draft>(page, "operator", `/reports/${id}/draft`)).toEqual({
    markdown: conversion.markdown,
    revision: before.revision + 1,
  });
  expect(await ask<Converted>(page, "operator", `/reports/${id}/converted`)).toEqual(conversion);
});
