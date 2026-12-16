// An operator decides several drafts at once in the review queue, against
// the service itself: one selected draft is confirmed at the revision the
// list gave, with its figure capture queued, and the other is rejected,
// which deletes it. A draft saved elsewhere after the list was read is
// refused by the service, said in its words, and stays.
import { expect, test } from "../../fixtures";
import { openQueue, section, waitingRows, writesOf } from "../intake";
import { messageOf, seeded, tell, type Draft, type Report, type Row } from "../reviewText";
import { ask } from "../stack";

test("an operator confirms and rejects selected drafts from the queue: a draft saved elsewhere is refused and stays, then each is decided with one request", async ({
  page,
}) => {
  const { reports } = seeded();
  const review = reports["review"]!.id;
  const duplicate = reports["duplicate"]!.id;
  const list = "/reports?state=awaiting_review&limit=200";
  const waiting = await ask<Row[]>(page, "operator", list);
  expect(waiting.map((row) => row.id)).toEqual(expect.arrayContaining([review, duplicate]));
  const rowOf = (id: number) => waiting.find((row) => row.id === id)!;

  const sent = writesOf(page);
  await openQueue(page, "operator", "?show=drafts");
  await expect(waitingRows(page, "drafts")).toHaveCount(waiting.length);
  const drafts = section(page, "drafts");
  const bar = drafts.getByRole("group", { name: "Selected reports" });
  const box = (id: number) => drafts.getByRole("checkbox", { name: `Select "${rowOf(id).title}"` });
  const outcome = drafts.locator("header [role=status]");

  // Another client saves the draft after the queue listed it.
  const draft = await ask<Draft>(page, "operator", `/reports/${review}/draft`);
  expect(draft.revision).toBe(rowOf(review).draft_revision);
  const saved = await tell(page, "operator", "PUT", `/reports/${review}/draft`, {
    revision: draft.revision,
    markdown: `${draft.markdown}\nA line saved elsewhere.`,
  });
  expect(saved.status).toBe(200);
  const refusal = await tell(page, "operator", "POST", `/reports/${review}/confirm`, {
    revision: draft.revision,
  });
  expect(refusal.status).toBe(409);

  await box(review).check();
  await bar.getByRole("button", { name: "Confirm text…" }).click();
  await page
    .getByRole("dialog", { name: "Confirm and freeze the text of 1 report?" })
    .getByRole("button", { name: "Confirm and freeze", exact: true })
    .click();
  await expect(outcome.locator("p")).toHaveText(["No report was confirmed.", "1 report was not confirmed:"]);
  await expect(outcome.locator("li")).toHaveText([`${rowOf(review).title}: ${messageOf(refusal.json)}`]);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({
    method: "POST",
    path: `/reports/${review}/confirm`,
    body: { revision: draft.revision },
  });
  expect((await ask<Report>(page, "operator", `/reports/${review}`)).state).toBe("awaiting_review");
  await expect(box(review)).not.toBeChecked();

  // Read again, the queue has the revision that was saved: the draft is confirmed at it.
  await page.reload();
  await expect(waitingRows(page, "drafts")).toHaveCount(waiting.length);
  await box(review).check();
  await bar.getByRole("button", { name: "Confirm text…" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm and freeze", exact: true }).click();
  await expect(outcome).toHaveText("1 text was confirmed and frozen.");
  expect(sent).toHaveLength(2);
  expect(sent[1]).toMatchObject({
    method: "POST",
    path: `/reports/${review}/confirm`,
    body: { revision: draft.revision + 1 },
  });
  const now = await ask<Report>(page, "operator", `/reports/${review}`);
  expect(now.state).toBe("capturing_figures");
  expect(now.confirmed_at).not.toBeNull();
  expect(now.latest_job).toMatchObject({ kind: "figure_capture", state: "queued", error: null });
  await expect(waitingRows(page, "drafts")).toHaveCount(waiting.length - 1);

  // The other draft is rejected: deleted, and the queue lists it no more.
  await box(duplicate).check();
  await bar.getByRole("button", { name: "Reject…" }).click();
  await page
    .getByRole("dialog", { name: "Reject 1 report?" })
    .getByRole("button", { name: "Delete 1 report", exact: true })
    .click();
  await expect(outcome).toHaveText("1 report was deleted.");
  expect(sent).toHaveLength(3);
  expect(sent[2]).toMatchObject({ method: "DELETE", path: `/reports/${duplicate}`, body: null });
  expect((await tell(page, "operator", "GET", `/reports/${duplicate}`)).status).toBe(404);
  const left = await ask<Row[]>(page, "operator", list);
  expect(left.map((row) => row.id)).toEqual(
    waiting.map((row) => row.id).filter((id) => id !== review && id !== duplicate),
  );
  await expect(waitingRows(page, "drafts")).toHaveCount(left.length);
});
