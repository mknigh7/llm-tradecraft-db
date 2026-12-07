// An operator changes decisions, against the service itself: a figure kept
// and then dropped, the figure the capture job set aside kept against the
// suggestion, and decisions made in the viewer, which goes on to the next
// figure after each. The service holds the last decision of each.
import { expect, test } from "../../fixtures";
import {
  box,
  counts,
  decision,
  drop,
  keep,
  movedOn,
  note,
  pressed,
  viewer,
  viewerButton,
  viewerDecision,
} from "../../support/reviewFiguresPage";
import { figuresOf, openSelection, seeded, writesOf } from "../reviewFigures";

test("an operator changes decisions: the last one of each figure is what the service holds, on a card and in the viewer", async ({
  page,
}) => {
  const { reports } = seeded();
  const id = reports["selection"]!.id;
  const sent = writesOf(page);
  await openSelection(page, "operator", id);

  // Kept, then dropped.
  await keep(decision(page, 1)).click();
  await expect(keep(decision(page, 1))).toHaveAttribute("aria-pressed", "true");
  expect((await figuresOf(page, id)).figures[0]).toMatchObject({ relevance: "relevant", relevance_source: "operator" });
  await drop(decision(page, 1)).click();
  await expect(drop(decision(page, 1))).toHaveAttribute("aria-pressed", "true");
  await expect(keep(decision(page, 1))).toHaveAttribute("aria-pressed", "false");
  expect((await figuresOf(page, id)).figures[0]).toMatchObject({ relevance: "irrelevant", relevance_source: "operator" });

  // The figure the capture job set aside: kept against the suggestion.
  await expect(note(page, 4)).toHaveText("Suggested drop · smaller than 64 pixels on one side");
  await keep(decision(page, 4)).click();
  await expect(keep(decision(page, 4))).toHaveAttribute("aria-pressed", "true");
  await expect(note(page, 4)).toHaveText("Your decision · suggestion was drop");
  expect((await figuresOf(page, id)).figures[3]).toMatchObject({ relevance: "relevant", relevance_source: "operator" });

  // In the viewer: the third figure kept, and the viewer goes on to the fourth. Then the second,
  // reached with "←", dropped; the viewer goes on to the third, and back on the second it is kept.
  await box(page, 3).click();
  await expect(viewer(page)).toHaveAccessibleName("Figure 3 of 4");
  await keep(viewerDecision(page)).click();
  await expect(viewer(page)).toHaveAccessibleName("Figure 4 of 4");
  await expect(keep(decision(page, 3))).toHaveAttribute("aria-pressed", "true");
  await viewerButton(page, "Previous figure").click();
  await expect(viewer(page)).toHaveAccessibleName("Figure 3 of 4");
  await expect(keep(viewerDecision(page))).toHaveAttribute("aria-pressed", "true");
  await viewerButton(page, "Previous figure").click();
  await expect(viewer(page)).toHaveAccessibleName("Figure 2 of 4");
  await movedOn(page);
  await drop(viewerDecision(page)).click();
  await expect(viewer(page)).toHaveAccessibleName("Figure 3 of 4");
  await expect(drop(decision(page, 2))).toHaveAttribute("aria-pressed", "true");
  await viewerButton(page, "Previous figure").click();
  await expect(viewer(page)).toHaveAccessibleName("Figure 2 of 4");
  await expect(drop(viewerDecision(page))).toHaveAttribute("aria-pressed", "true");
  await movedOn(page);
  await keep(viewerDecision(page)).click();
  await expect(viewer(page)).toHaveAccessibleName("Figure 3 of 4");
  await expect(keep(decision(page, 2))).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(viewer(page)).toBeHidden();
  await expect(box(page, 3)).toBeFocused();

  expect(sent.map((one) => [one.method, one.path, one.body])).toEqual([
    ["PUT", `/reports/${id}/figures/1`, { relevance: "relevant" }],
    ["PUT", `/reports/${id}/figures/1`, { relevance: "irrelevant" }],
    ["PUT", `/reports/${id}/figures/4`, { relevance: "relevant" }],
    ["PUT", `/reports/${id}/figures/3`, { relevance: "relevant" }],
    ["PUT", `/reports/${id}/figures/2`, { relevance: "irrelevant" }],
    ["PUT", `/reports/${id}/figures/2`, { relevance: "relevant" }],
  ]);
  // The service and the page agree on every figure.
  const now = await figuresOf(page, id);
  expect(now.figures.map((one) => [one.ordinal, one.relevance, one.relevance_source])).toEqual([
    [1, "irrelevant", "operator"],
    [2, "relevant", "operator"],
    [3, "relevant", "operator"],
    [4, "relevant", "operator"],
  ]);
  for (const one of now.figures) {
    expect(await pressed(decision(page, one.ordinal))).toBe(one.relevance === "relevant" ? "keep" : "drop");
  }
  await expect(counts(page)).toHaveText("3 kept · 1 dropped · 0 undecided");
  // And after the page is opened again.
  await page.reload();
  await expect(counts(page)).toHaveText("3 kept · 1 dropped · 0 undecided");
  expect(await pressed(decision(page, 1))).toBe("drop");
  expect(await pressed(decision(page, 4))).toBe("keep");
});
