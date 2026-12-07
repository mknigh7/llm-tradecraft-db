// An operator confirms a text, against the service itself: unsaved text is
// saved first, the text is frozen as it was typed, and the report leaves
// the review with a figure capture queued. No worker runs on the test
// stack: the job stays queued, and the page is seen to follow the report. A
// second tab that still shows the text is refused by the service, keeps its
// text and can send nothing more.
import { lineCount } from "../../../src/review/text";
import { expect, test } from "../../fixtures";
import {
  alert,
  area,
  bar,
  button,
  cannot,
  chip,
  confirmText,
  freeze,
  pane,
  place,
  restore,
  save,
  title,
  type,
  openEditor,
} from "../../support/reviewTextPage";
import { openQueue, waitingRows } from "../intake";
import {
  address,
  messageOf,
  openReview,
  readsOf,
  seeded,
  tell,
  writesOf,
  type Draft,
  type Job,
  type Report,
  type Row,
  type TextOut,
} from "../reviewText";
import { ask, withKey } from "../stack";

test("an operator confirms a text: saved first, frozen as typed, the report capturing figures with its job queued; a second tab is refused and keeps its text", async ({
  page,
  context,
}) => {
  const { reports } = seeded();
  const id = reports["review"]!.id;
  const before = await ask<Draft>(page, "operator", `/reports/${id}/draft`);
  const waiting = await ask<Row[]>(page, "operator", "/reports?state=awaiting_review&limit=200");
  expect(waiting.map((row) => row.id)).toContain(id);

  // A second tab on the same text, which will not know of the confirmation.
  const other = await context.newPage();
  await withKey(other, "operator");
  await other.goto(address(id));
  await openEditor(other);
  await expect(area(other)).toHaveValue(before.markdown);
  await type(other, "\nThe other tab's line.");

  const start = new Date();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
  const sent = writesOf(page);
  const followed = readsOf(page, `/reports/${id}`);
  await openReview(page, "operator", id);
  await type(page, "\nThe last line, typed before confirming.");
  const text = `${before.markdown}\nThe last line, typed before confirming.`;
  const lines = lineCount(text);

  await confirmText(page).click();
  await page.clock.runFor(500);
  await expect(freeze(page).locator("p")).toContainText(`All ${lines} lines are frozen as they are now.`);
  await button(freeze(page), "Confirm and freeze").click();
  await expect(bar(page)).toContainText("Text confirmed.");
  // The save, then the confirmation of the revision the save came to.
  expect(sent).toEqual([
    {
      method: "PUT",
      path: `/reports/${id}/draft`,
      query: {},
      body: { markdown: text, revision: before.revision },
      type: "application/json",
    },
    {
      method: "POST",
      path: `/reports/${id}/confirm`,
      query: {},
      body: { revision: before.revision + 1 },
      type: "application/json",
    },
  ]);

  // The service: the text frozen as typed, the report capturing figures, the capture queued.
  const now = await ask<Report>(page, "operator", `/reports/${id}`);
  expect(now.state).toBe("capturing_figures");
  expect(now.line_count).toBe(lines);
  expect(now.confirmed_at).not.toBeNull();
  expect(now.latest_job).toMatchObject({ kind: "figure_capture", state: "queued", error: null });
  const job = await ask<Job>(page, "operator", `/jobs/${now.latest_job!.id}`);
  expect(job).toMatchObject({ report_id: id, kind: "figure_capture", state: "queued", attempts: 0 });
  const source = await ask<TextOut>(page, "reader", `/reports/${id}/source`);
  expect(source.line_count).toBe(lines);
  expect(source.text.split("\n").at(-1)).toMatch(/The last line, typed before confirming\.$/);
  expect((await ask<Row[]>(page, "operator", "/reports?state=awaiting_review&limit=200")).map((row) => row.id)).toEqual(
    waiting.map((row) => row.id).filter((one) => one !== id),
  );

  // The page: the green bar with the service's count, the chip, the text read-only.
  await expect(bar(page)).toContainText(
    `Text confirmed. ${lines} lines are frozen and figure capture has started.`,
  );
  await expect(chip(page)).toHaveText("capturing figures");
  await expect(area(page)).toHaveValue(text);
  await expect(area(page)).toHaveAttribute("readonly", "");
  await expect(save(page)).toHaveCount(0);
  await expect(restore(page)).toHaveCount(0);
  await expect(pane(page, "Draft Markdown").locator("h2")).toHaveText(
    `Draft Markdown · confirmed · ${lines} lines`,
  );
  await expect(bar(page).getByRole("link", { name: "Back to queue" })).toHaveAttribute("href", "/app/review");

  // The report is followed every 5 seconds. No worker takes the job: it stays queued.
  const first = followed.length;
  await expect(async () => {
    await page.clock.runFor(5000);
    expect(followed.length).toBeGreaterThanOrEqual(first + 2);
  }).toPass({ intervals: [20] });
  await expect(chip(page)).toHaveText("capturing figures");
  expect((await ask<Report>(page, "operator", `/reports/${id}`)).latest_job).toEqual(now.latest_job);
  expect(sent).toHaveLength(2);

  // The other tab saves the text it still shows: the service's conflict, in its
  // words; the text stays, and the controls that send go.
  const refusal = await tell(page, "operator", "PUT", `/reports/${id}/draft`, {
    revision: before.revision,
    markdown: "x",
  });
  expect(refusal.status).toBe(409);
  const otherSent = writesOf(other);
  await save(other).click();
  await expect(alert(other)).toContainText(`Not saved. ${messageOf(refusal.json)}`);
  await expect(cannot(other)).toHaveText(
    "This report is no longer awaiting review, so the text cannot be saved or confirmed. It stays here to read and copy.",
  );
  await expect(area(other)).toHaveValue(`${before.markdown}\nThe other tab's line.`);
  await expect(save(other)).toHaveCount(0);
  await expect(confirmText(other)).toHaveCount(0);
  await expect(chip(other)).toHaveText("capturing figures");
  expect(otherSent).toHaveLength(1);
  // Nothing was changed by it: the confirmed text and the job are as they were.
  expect(await ask<TextOut>(page, "reader", `/reports/${id}/source`)).toEqual(source);
  expect((await ask<Report>(page, "operator", `/reports/${id}`)).latest_job).toEqual(now.latest_job);

  // "Next draft" leads to the draft that was after this one; the queue no longer lists the report.
  const next = bar(page).getByRole("link", { name: /^Next draft · / });
  const rest = waiting.filter((row) => row.id !== id);
  if (rest.length > 0 && (await next.count()) > 0) {
    await next.click();
    await page.clock.runFor(500);
    await expect(page).toHaveURL(new RegExp(`/app/review/(${rest.map((row) => row.id).join("|")})/text$`));
    await expect(title(page)).not.toHaveText(now.title!);
    await expect(place(page)).toHaveText(new RegExp(`^Text to confirm · \\d+ of ${rest.length}$`));
  }
  await openQueue(page, "operator", "?show=drafts");
  await expect(waitingRows(page, "drafts")).toHaveCount(rest.length);
  await expect(page.getByRole("main")).not.toContainText(now.title!);
});
