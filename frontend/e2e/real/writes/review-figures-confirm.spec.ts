// An operator decides every figure and confirms the selection, against
// the service itself: the report leaves the review with the enrichment of
// its kept figures queued. No worker runs on the test stack: the job stays
// queued, and the page is seen to follow the report. A second tab that
// still shows the figures is refused by the service, keeps its figures and
// can send nothing more.
import { expect, test } from "../../fixtures";
import {
  alert,
  bar,
  blocked,
  box,
  cannot,
  cards,
  chip,
  confirm,
  counts,
  decision,
  drop,
  keep,
  refusedOn,
  settled,
  viewer,
  viewerDecision,
} from "../../support/reviewFiguresPage";
import { openQueue, section, waitingRows } from "../intake";
import {
  address,
  figuresOf,
  messageOf,
  openSelection,
  readsOf,
  seeded,
  tell,
  WAITING,
  writesOf,
  type Job,
  type Report,
  type Row,
} from "../reviewFigures";
import { ask, withKey } from "../stack";

test("an operator confirms a selection: the report enriching with its job queued and staying queued; a second tab is refused and keeps its figures", async ({
  page,
  context,
}) => {
  const { reports } = seeded();
  const id = reports["selection"]!.id;
  const waiting = await ask<Row[]>(page, "operator", WAITING);
  expect(waiting.map((row) => row.id)).toContain(id);

  // A second tab on the same figures, which will not know of the confirmation.
  const other = await context.newPage();
  await withKey(other, "operator");
  await other.goto(address(id));
  await expect(cards(other)).toHaveCount(4);

  const start = new Date();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
  const sent = writesOf(page);
  const followed = readsOf(page, `/reports/${id}`);
  await openSelection(page, "operator", id);
  await expect(confirm(page)).toHaveCount(0);

  // The three undecided figures: two kept (one in the viewer), one dropped.
  await keep(decision(page, 1)).click();
  await expect(keep(decision(page, 1))).toHaveAttribute("aria-pressed", "true");
  await box(page, 2).click();
  await page.clock.runFor(500);
  await expect(viewer(page)).toBeVisible();
  await keep(viewerDecision(page)).click();
  // Stored: the card says so, and the viewer went on to the next figure.
  await expect(keep(decision(page, 2))).toHaveAttribute("aria-pressed", "true");
  await expect(viewer(page)).toHaveAccessibleName(/^Figure 3 of \d+$/);
  await page.keyboard.press("Escape");
  await page.clock.runFor(500);
  await expect(viewer(page)).toBeHidden();
  await expect(blocked(page)).toHaveText("Decide the remaining figure to continue.");
  await drop(decision(page, 3)).click();
  await expect(drop(decision(page, 3))).toHaveAttribute("aria-pressed", "true");
  // Every figure is decided: the confirmation is offered, and names the two kept.
  await expect(counts(page)).toHaveText("2 kept · 2 dropped · 0 undecided");
  await expect(confirm(page)).toHaveText("Confirm selection · describe 2 figures");
  const decided = await figuresOf(page, id);
  expect(decided.figures.map((one) => one.relevance)).toEqual(["relevant", "relevant", "irrelevant", "irrelevant"]);

  await confirm(page).click();
  await expect(bar(page)).toContainText("Selection confirmed.");
  expect(sent.map((one) => [one.method, one.path, one.body])).toEqual([
    ["PUT", `/reports/${id}/figures/1`, { relevance: "relevant" }],
    ["PUT", `/reports/${id}/figures/2`, { relevance: "relevant" }],
    ["PUT", `/reports/${id}/figures/3`, { relevance: "irrelevant" }],
    ["POST", `/reports/${id}/figures/confirm`, null],
  ]);
  expect(sent[3]!.query).toEqual({});

  // The service: the report enriching, the enrichment of the kept figures queued, the selection as it was.
  const now = await ask<Report>(page, "operator", `/reports/${id}`);
  expect(now.state).toBe("enriching");
  expect(now.latest_job).toMatchObject({ kind: "figure_enrichment", state: "queued", error: null });
  const job = await ask<Job>(page, "operator", `/jobs/${now.latest_job!.id}`);
  expect(job).toMatchObject({ report_id: id, kind: "figure_enrichment", state: "queued", attempts: 0 });
  expect((await figuresOf(page, id)).figures).toEqual(decided.figures);
  expect((await ask<Row[]>(page, "operator", WAITING)).map((row) => row.id)).toEqual(
    waiting.map((row) => row.id).filter((one) => one !== id),
  );

  // The page: the green bar with the count of kept figures, the chip, the decisions as text.
  await expect(bar(page)).toContainText(
    "Selection confirmed. 2 figures are being described, then extraction runs. Nothing more is needed from you on this report.",
  );
  await expect(chip(page)).toHaveText("enriching");
  await expect(cards(page)).toHaveCount(4);
  await expect(page.locator("main article button", { hasText: /^(Keep|Drop)$/ })).toHaveCount(0);
  await expect(settled(page, 1)).toHaveText("Kept");
  await expect(settled(page, 3)).toHaveText("Dropped");
  await expect(settled(page, 4)).toHaveText("Dropped");
  await expect(bar(page).getByRole("link", { name: "Back to queue" })).toHaveAttribute("href", "/app/review");
  // It was the only report waiting for its figures: no next one is offered.
  if (waiting.length === 1) await expect(bar(page).getByRole("link")).toHaveText(["Back to queue"]);

  // The report is followed every 5 seconds. No worker takes the job: it stays queued.
  const first = followed.length;
  await expect(async () => {
    await page.clock.runFor(5000);
    expect(followed.length).toBeGreaterThanOrEqual(first + 2);
  }).toPass({ intervals: [20] });
  await expect(chip(page)).toHaveText("enriching");
  expect((await ask<Report>(page, "operator", `/reports/${id}`)).latest_job).toEqual(now.latest_job);
  expect((await ask<Job>(page, "operator", `/jobs/${job.id}`)).state).toBe("queued");
  expect(sent).toHaveLength(4);

  // The other tab still offers its buttons. A decision there: the service's
  // conflict, in its words; the figures stay, and the controls that send go.
  const refusal = await tell(page, "operator", "PUT", `/reports/${id}/figures/3`, { relevance: "relevant" });
  expect(refusal.status).toBe(409);
  const otherSent = writesOf(other);
  await keep(decision(other, 3)).click();
  await expect(alert(other)).toHaveText(`Not stored. ${messageOf(refusal.json)}`);
  await expect(refusedOn(other, 3)).toHaveText(messageOf(refusal.json));
  await expect(cannot(other)).toHaveText(
    "This report is no longer awaiting figure selection, so its figures cannot be decided or confirmed here. They stay as they were last read.",
  );
  await expect(chip(other)).toHaveText("enriching");
  await expect(cards(other)).toHaveCount(4);
  await expect(other.locator("main article button", { hasText: /^(Keep|Drop)$/ })).toHaveCount(0);
  // Its figures are as the service has them now, read again after the refusal.
  await expect(settled(other, 1)).toHaveText("Kept");
  await expect(settled(other, 3)).toHaveText("Dropped");
  await expect(bar(other)).not.toContainText("Selection confirmed.");
  expect(otherSent).toHaveLength(1);
  // A confirmation made beside the page is refused the same way; nothing was changed by either.
  const again = await tell(page, "operator", "POST", `/reports/${id}/figures/confirm`);
  expect(again.status).toBe(409);
  expect(messageOf(again.json)).toBe(messageOf(refusal.json));
  expect((await figuresOf(page, id)).figures).toEqual(decided.figures);
  expect((await ask<Report>(page, "operator", `/reports/${id}`)).latest_job).toEqual(now.latest_job);

  // The queue no longer lists the report among the figures to select.
  await openQueue(page, "operator", "?show=figures");
  await expect(waitingRows(page, "figures")).toHaveCount(waiting.length - 1);
  await expect(section(page, "figures")).not.toContainText(now.title!);
});
