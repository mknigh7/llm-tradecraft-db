// A confirmation while a figure is undecided, against the service itself.
// The page cannot send it: it offers the confirmation only when no figure
// it holds is undecided, and a figure never goes back to undecided. So the
// refusal is the service's answer to a request made beside the page, as
// another client would make it; the page is then seen to be unchanged, and
// to offer the confirmation once the last figure is decided. What the page
// does with such a refusal is tested with answered requests
// (review.figures.guard.spec.ts).
import { expect, test } from "../../fixtures";
import {
  bar,
  blocked,
  chip,
  confirm,
  counts,
  decision,
  drop,
  keep,
} from "../../support/reviewFiguresPage";
import { figuresOf, messageOf, openSelection, seeded, tell, writesOf, type Report } from "../reviewFigures";
import { ask } from "../stack";

test("while a figure is undecided the page offers no confirmation and the service refuses one; nothing is changed, and the last decision brings the confirmation", async ({
  page,
}) => {
  const { reports } = seeded();
  const id = reports["selection"]!.id;
  const sent = writesOf(page);
  await openSelection(page, "operator", id);
  const before = await figuresOf(page, id);

  // Three undecided: nothing to confirm with, by mouse or by keyboard.
  await expect(blocked(page)).toHaveText("Decide the remaining 3 figures to continue.");
  await expect(confirm(page)).toHaveCount(0);
  await expect(bar(page).locator("button")).toHaveCount(0);
  // The service, asked beside the page: a conflict that counts the undecided.
  const refusal = await tell(page, "operator", "POST", `/reports/${id}/figures/confirm`);
  expect(refusal.status).toBe(409);
  expect(messageOf(refusal.json)).toBe("3 of the report's figures are still undecided.");
  expect(await figuresOf(page, id)).toEqual(before);
  const report = await ask<Report>(page, "operator", `/reports/${id}`);
  expect(report.state).toBe("awaiting_figure_selection");
  expect(report.latest_job).toMatchObject({ kind: "figure_capture", state: "succeeded" });

  // Two decided: one is left, and the service says so too.
  await keep(decision(page, 1)).click();
  await expect(keep(decision(page, 1))).toHaveAttribute("aria-pressed", "true");
  await drop(decision(page, 2)).click();
  await expect(drop(decision(page, 2))).toHaveAttribute("aria-pressed", "true");
  await expect(blocked(page)).toHaveText("Decide the remaining figure to continue.");
  await expect(confirm(page)).toHaveCount(0);
  const still = await tell(page, "operator", "POST", `/reports/${id}/figures/confirm`);
  expect(still.status).toBe(409);
  expect(messageOf(still.json)).toBe("1 of the report's figures are still undecided.");

  // The last one: the confirmation is offered, and is not sent by this test.
  await keep(decision(page, 3)).click();
  await expect(confirm(page)).toHaveText("Confirm selection · describe 2 figures");
  await expect(counts(page)).toHaveText("2 kept · 2 dropped · 0 undecided");
  await expect(blocked(page)).toHaveCount(0);
  await expect(chip(page)).toHaveText("figure selection");
  expect(sent.map((one) => `${one.method} ${one.path}`)).toEqual([
    `PUT /reports/${id}/figures/1`,
    `PUT /reports/${id}/figures/2`,
    `PUT /reports/${id}/figures/3`,
  ]);
  expect((await ask<Report>(page, "operator", `/reports/${id}`)).state).toBe("awaiting_figure_selection");
});
