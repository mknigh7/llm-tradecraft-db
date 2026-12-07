// Confirm text against the service itself, on the seeded test database:
// what the page shows is compared with the service's own answers, with a
// key of each role. Nothing is written here; the writes are in
// e2e/real/writes/review-text-*.spec.ts.
import { readFile } from "node:fs/promises";
import { lineCount, metaWords, placeOf, placeWords } from "../../../src/review/text";
import { expect, test } from "../../fixtures";
import {
  area,
  back,
  bar,
  barState,
  chip,
  confirmText,
  converted,
  download,
  find,
  findCount,
  findField,
  gutter,
  meta,
  pane,
  place,
  preview,
  restore,
  save,
  skip,
  title,
  openEditor,
  showConverted,
  side,
} from "../../support/reviewTextPage";
import { openAdd, openQueue, recent, waitingRows } from "../intake";
import {
  address,
  messageOf,
  openReview,
  readsOf,
  seeded,
  tell,
  writesOf,
  type Converted,
  type Draft,
  type Report,
  type Row,
} from "../reviewText";
import { ask, withKey } from "../stack";

test("an operator opens the review of a report that awaits it: the report, its place, the conversion and the draft as the service has them", async ({
  page,
}) => {
  const { reports } = seeded();
  const id = reports["review"]!.id;
  const sent = writesOf(page);
  const drafts = readsOf(page, `/reports/${id}/draft`);
  await openReview(page, "operator", id);

  const report = await ask<Report>(page, "operator", `/reports/${id}`);
  const draft = await ask<Draft>(page, "operator", `/reports/${id}/draft`);
  const conversion = await ask<Converted>(page, "operator", `/reports/${id}/converted`);
  const waiting = await ask<Row[]>(page, "operator", "/reports?state=awaiting_review&limit=200");
  expect(report.state).toBe("awaiting_review");
  // The seed's draft differs from its conversion, and an operator has saved it before.
  expect(draft.markdown).not.toBe(conversion.markdown);
  expect(draft.revision).toBe(report.draft_revision);
  expect(waiting.map((row) => row.id)).toContain(id);
  expect(waiting.length).toBeGreaterThanOrEqual(2);

  await expect(title(page)).toHaveText(report.title!);
  await expect(chip(page)).toHaveText("awaiting review");
  await expect(meta(page)).toHaveText(metaWords(report, lineCount(conversion.markdown), report.intake?.feed_name ?? null));
  await expect(meta(page)).toContainText(`${report.publisher} · published ${report.published_on} · PDF`);
  await expect(place(page)).toHaveText(placeWords(placeOf(waiting, id)));
  const next = placeOf(waiting, id).next;
  if (next === null) await expect(skip(page)).toHaveCount(0);
  else await expect(skip(page)).toHaveAttribute("href", `/app/review/${next.id}/text`);

  // The two texts, whole, each line numbered.
  await showConverted(page);
  await expect(converted(page)).toHaveText(conversion.markdown);
  await expect(area(page)).toHaveValue(draft.markdown);
  expect(await gutter(page, "Converter output").innerText()).toBe(
    Array.from({ length: lineCount(conversion.markdown) }, (_, index) => String(index + 1)).join("\n"),
  );
  await expect(pane(page, "Draft Markdown").locator("h2")).toHaveText(
    `Draft Markdown · editable · ${lineCount(draft.markdown)} lines`,
  );
  // The preview is the draft through the renderer: its first heading.
  await side(page, "Preview").click();
  const heading = /^# (.+)$/m.exec(draft.markdown)![1]!;
  await expect(preview(page).locator("h1")).toHaveText(heading);
  await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
  await expect(save(page)).toBeVisible();
  await expect(confirmText(page)).toBeVisible();
  await expect(restore(page)).toBeVisible();

  // Find reads the text the service gave.
  await find(page).click();
  await findField(page).fill("kerberos");
  const count = draft.markdown.toLowerCase().split("kerberos").length - 1;
  expect(count).toBeGreaterThan(0);
  await expect(findCount(page)).toHaveText(String(count));

  // The original: the service's bytes, under the service's name for them.
  const original = await tell(page, "operator", "GET", `/reports/${id}/original`);
  expect(original.status).toBe(200);
  await expect(download(page)).toHaveText("Download original PDF");
  const saving = page.waitForEvent("download");
  await download(page).click();
  const file = await saving;
  const named = /filename="([^"]*)"/.exec(original.headers["content-disposition"] ?? "")![1]!;
  expect(named).toMatch(new RegExp(`^report-${id}-[A-Za-z0-9._-]+$`));
  expect(file.suggestedFilename()).toBe(named);
  expect((await readFile(await file.path())).equals(original.body)).toBe(true);

  // The draft was read once, and nothing was written.
  expect(drafts).toHaveLength(1);
  expect(sent).toEqual([]);
  expect((await ask<Draft>(page, "operator", `/reports/${id}/draft`)).revision).toBe(draft.revision);
});

for (const role of ["reader", "submitter"] as const) {
  test(`a ${role} cannot open the review of a text: the page says why and asks for none of it, as the service would refuse`, async ({
    page,
  }) => {
    const { reports } = seeded();
    const id = reports["review"]!.id;
    const asked: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (!url.pathname.startsWith("/app")) asked.push(`${request.method()} ${url.pathname}`);
    });
    await withKey(page, role);
    await page.goto(address(id));
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toHaveText("This key cannot open the review queue");
    await expect(main).toContainText(`The key in use is a ${role} key.`);
    await expect(area(page)).toHaveCount(0);
    expect(asked).toEqual(["GET /keys/current"]);
    // The routes are the operator's: the service refuses each to this key.
    for (const path of ["draft", "converted", "original"]) {
      expect((await tell(page, role, "GET", `/reports/${id}/${path}`)).status).toBe(403);
    }
    expect((await tell(page, role, "PUT", `/reports/${id}/draft`, { revision: 2, markdown: "x" })).status).toBe(403);
    expect((await tell(page, role, "POST", `/reports/${id}/confirm`, { revision: 2 })).status).toBe(403);
    // Nothing was changed by the refused requests.
    expect((await ask<Report>(page, role, `/reports/${id}`)).state).toBe("awaiting_review");
  });
}

test("reports that are not awaiting review, and one that does not exist: the page says so and asks for no draft", async ({
  page,
}) => {
  const { reports } = seeded();
  await withKey(page, "operator");
  const main = page.getByRole("main");
  for (const name of ["ingesting", "capturing", "selection", "rich", "failed"]) {
    const id = reports[name]!.id;
    const report = await ask<Report>(page, "operator", `/reports/${id}`);
    expect(report.state).not.toBe("awaiting_review");
    const drafts = readsOf(page, `/reports/${id}/draft`);
    await page.goto(address(id));
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(
      "This report's text is not waiting to be confirmed",
    );
    await expect(main.getByRole("link", { name: "Back to queue" })).toHaveAttribute("href", "/app/review");
    await expect(main.getByRole("link", { name: "Open the report" })).toHaveAttribute(
      "href",
      report.confirmed_at === null ? `/app/reports/${id}` : `/app/reports/${id}/text`,
    );
    if (report.confirmed_at !== null) await expect(main).toContainText("Its text was confirmed on ");
    await expect(area(page)).toHaveCount(0);
    expect(drafts).toEqual([]);
  }

  // The report the seed deleted: the service's 404, in its words.
  const gone = reports["deleted"]!.id;
  const answer = await tell(page, "operator", "GET", `/reports/${gone}`);
  expect(answer.status).toBe(404);
  await page.goto(address(gone));
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(`Report ${gone} was not found`);
  await expect(main).toContainText(messageOf(answer.json));
  await expect(area(page)).toHaveCount(0);
});

test("the links to the page and from it: the queue's and Add a report's 'Review text', a report's 'Confirm the text', 'Skip to next draft' and '← Review queue'", async ({
  page,
}) => {
  const { reports } = seeded();
  const id = reports["review"]!.id;
  const report = await ask<Report>(page, "operator", `/reports/${id}`);
  const draft = await ask<Draft>(page, "operator", `/reports/${id}/draft`);
  const waiting = await ask<Row[]>(page, "operator", "/reports?state=awaiting_review&limit=200");

  // The queue: the row of the report that has waited longest.
  await openQueue(page, "operator", "?show=drafts");
  const first = placeOf(waiting, id).at === 1 ? id : reports["duplicate"]!.id;
  await waitingRows(page, "drafts").first().getByRole("link", { name: "Review text" }).click();
  await expect(page).toHaveURL(new RegExp(`${address(first)}$`));
  const shown = await ask<Report>(page, "operator", `/reports/${first}`);
  await expect(title(page)).toHaveText(shown.title!);
  await openEditor(page);
  await expect(area(page)).toHaveValue((await ask<Draft>(page, "operator", `/reports/${first}/draft`)).markdown);
  await expect(place(page)).toHaveText(`Text to confirm · 1 of ${waiting.length}`);

  // "Skip to next draft": the next of the queue's order, with its own text; the last has none.
  const next = placeOf(waiting, first).next!;
  await skip(page).click();
  await expect(page).toHaveURL(new RegExp(`${address(next.id)}$`));
  await expect(title(page)).toHaveText((await ask<Report>(page, "operator", `/reports/${next.id}`)).title!);
  await openEditor(page);
  await expect(area(page)).toHaveValue((await ask<Draft>(page, "operator", `/reports/${next.id}/draft`)).markdown);
  await expect(place(page)).toHaveText(`Text to confirm · 2 of ${waiting.length}`);
  if (waiting.length === 2) await expect(skip(page)).toHaveCount(0);

  // "← Review queue".
  await back(page).click();
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect(page.getByRole("heading", { level: 1, name: "Review queue" })).toBeVisible();

  // Add a report: "Review text" on a recent report that awaits review.
  await openAdd(page, "operator");
  const link = recent(page).getByRole("link", { name: "Review text" }).first();
  const target = Number(/\/app\/review\/(\d+)\/text$/.exec((await link.getAttribute("href"))!)![1]);
  expect(waiting.map((row) => row.id)).toContain(target);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`${address(target)}$`));
  await openEditor(page);
  await expect(area(page)).toHaveValue((await ask<Draft>(page, "operator", `/reports/${target}/draft`)).markdown);

  // A report's own page, on its evidence tab and on its Full text tab.
  for (const tab of ["", "/text"]) {
    await page.goto(`/app/reports/${id}${tab}`);
    await page.getByRole("main").getByRole("link", { name: "Confirm the text" }).click();
    await expect(page).toHaveURL(new RegExp(`${address(id)}$`));
    await expect(title(page)).toHaveText(report.title!);
    await openEditor(page);
    await expect(area(page)).toHaveValue(draft.markdown);
    await expect(bar(page).locator("button")).toHaveText(["Reject report…", "Save draft", "Confirm text…"]);
  }
});
