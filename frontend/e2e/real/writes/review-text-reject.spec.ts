// An operator rejects a draft from Confirm text, against the service
// itself: the dialog asks first, the report is deleted with the text
// that was typed and not saved, and the page goes to the queue, which
// no longer lists it.
import { deleteLines } from "../../../src/report/words";
import { expect, test } from "../../fixtures";
import { area, button, reject, rejecting, type } from "../../support/reviewTextPage";
import { waitingRows } from "../intake";
import { openReview, seeded, tell, writesOf, type Draft, type Report, type Row } from "../reviewText";
import { ask } from "../stack";

test("an operator rejects a draft: the dialog asks first, the report is deleted, and the queue no longer lists it", async ({
  page,
}) => {
  const id = seeded().reports["review"]!.id;
  const path = `/reports/${id}`;
  const before = await ask<Report>(page, "operator", path);
  expect(before.state).toBe("awaiting_review");
  const draft = await ask<Draft>(page, "operator", `${path}/draft`);
  const waiting = await ask<Row[]>(page, "operator", "/reports?state=awaiting_review&limit=200");
  expect(waiting.map((row) => row.id)).toContain(id);
  const sent = writesOf(page);
  await openReview(page, "operator", id);
  await expect(area(page)).toHaveValue(draft.markdown);

  // "Keep the report" keeps it.
  await reject(page).click();
  const asking = rejecting(page);
  await expect(asking.getByRole("listitem")).toHaveText(deleteLines(before));
  await button(asking, "Keep the report").click();
  await expect(asking).toBeHidden();
  expect(sent).toEqual([]);
  expect((await tell(page, "operator", "GET", path)).status).toBe(200);

  // With text that is not saved: said first, and not asked about again on the way out.
  await type(page, "\nA line that is never saved.");
  await reject(page).click();
  await expect(asking.getByRole("listitem")).toHaveText([
    "The text you changed is not saved, and is lost with the report.",
    ...deleteLines(before),
  ]);
  await button(asking, "Delete report").click();
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect(page.locator("main h1")).toHaveText("Review queue");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ method: "DELETE", path, body: null });

  // The service no longer has it, and the queue lists the drafts that are left.
  expect((await tell(page, "operator", "GET", path)).status).toBe(404);
  const left = await ask<Row[]>(page, "operator", "/reports?state=awaiting_review&limit=200");
  expect(left.map((row) => row.id)).toEqual(waiting.map((row) => row.id).filter((one) => one !== id));
  await expect(waitingRows(page, "drafts")).toHaveCount(left.length);
});
