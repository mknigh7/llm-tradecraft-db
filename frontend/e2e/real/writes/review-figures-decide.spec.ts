// An operator keeps a figure and drops another, against the service
// itself: each decision is one request, the page shows what the service
// answered, the service's list says the same, and both survive the page
// being opened again.
import { expect, test } from "../../fixtures";
import {
  blocked,
  card,
  cards,
  chip,
  confirm,
  counts,
  decision,
  drop,
  keep,
  note,
  pressed,
} from "../../support/reviewFiguresPage";
import { figuresOf, openSelection, readsOf, seeded, writesOf, type Report } from "../reviewFigures";
import { ask } from "../stack";

test("an operator keeps a figure and drops another: one request each, stored as sent, and still there when the page is opened again", async ({
  page,
}) => {
  const { reports } = seeded();
  const id = reports["selection"]!.id;
  const before = await figuresOf(page, id);
  expect(before.figures.map((one) => one.relevance)).toEqual(["undecided", "undecided", "undecided", "irrelevant"]);
  const sent = writesOf(page);
  const lists = readsOf(page, `/reports/${id}/figures`);
  await openSelection(page, "operator", id);

  await keep(decision(page, 1)).click();
  await expect(keep(decision(page, 1))).toHaveAttribute("aria-pressed", "true");
  await expect(note(page, 1)).toHaveText("Your decision · there was no suggestion");
  await drop(decision(page, 2)).focus();
  await page.keyboard.press("Enter");
  await expect(drop(decision(page, 2))).toHaveAttribute("aria-pressed", "true");
  await expect(counts(page)).toHaveText("1 kept · 2 dropped · 1 undecided");
  await expect(blocked(page)).toHaveText("Decide the remaining figure to continue.");
  await expect(confirm(page)).toHaveCount(0);
  expect(sent).toEqual([
    {
      method: "PUT",
      path: `/reports/${id}/figures/1`,
      query: {},
      body: { relevance: "relevant" },
      type: "application/json",
    },
    {
      method: "PUT",
      path: `/reports/${id}/figures/2`,
      query: {},
      body: { relevance: "irrelevant" },
      type: "application/json",
    },
  ]);
  // The list was read again after each decision.
  await expect.poll(() => lists.length).toBe(3);

  // The service: the two figures decided by an operator, the others as they were.
  const now = await figuresOf(page, id);
  expect(now.figures.map((one) => [one.ordinal, one.relevance, one.relevance_source])).toEqual([
    [1, "relevant", "operator"],
    [2, "irrelevant", "operator"],
    [3, "undecided", null],
    [4, "irrelevant", "heuristic"],
  ]);
  // Nothing else of a figure was changed, and a reader's key sees the same.
  expect(now.figures.map((one) => ({ ...one, relevance: "", relevance_source: null }))).toEqual(
    before.figures.map((one) => ({ ...one, relevance: "", relevance_source: null })),
  );
  expect(await figuresOf(page, id, "reader")).toEqual(now);
  expect(now.capture).toEqual(before.capture);
  // The page matches the service's answer, figure by figure.
  for (const one of now.figures) {
    expect(await pressed(decision(page, one.ordinal))).toBe(
      one.relevance === "relevant" ? "keep" : one.relevance === "irrelevant" ? "drop" : null,
    );
    await expect(card(page, one.ordinal)).toHaveAttribute("data-decision", one.relevance);
  }
  // The report still awaits its figures: one is undecided.
  expect((await ask<Report>(page, "operator", `/reports/${id}`)).state).toBe("awaiting_figure_selection");
  await expect(chip(page)).toHaveText("figure selection");

  // Opened again: the decisions are the service's.
  await page.reload();
  await expect(cards(page)).toHaveCount(4);
  expect(await pressed(decision(page, 1))).toBe("keep");
  expect(await pressed(decision(page, 2))).toBe("drop");
  expect(await pressed(decision(page, 3))).toBeNull();
  expect(await pressed(decision(page, 4))).toBe("drop");
  await expect(note(page, 1)).toHaveText("Decided by an operator");
  await expect(note(page, 3)).toHaveText("No suggestion");
  await expect(note(page, 4)).toHaveText("Suggested drop · smaller than 64 pixels on one side");
  await expect(counts(page)).toHaveText("1 kept · 2 dropped · 1 undecided");
  expect(sent).toHaveLength(2);
});
