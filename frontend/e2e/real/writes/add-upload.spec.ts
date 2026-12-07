// A submitter adds a report as a file, on Add a report, against the
// service itself. The file is made here. The request's body is the file
// itself, and the service stores those bytes. The ingest job stays queued:
// no worker runs on the test stack.
import { createHash } from "node:crypto";
import { PNG } from "../../data/png";
import { expect, test } from "../../fixtures";
import {
  add,
  added,
  answerOf,
  file,
  form,
  openAdd,
  recentRows,
  title,
  writesOf,
  type Report,
  type Row,
} from "../intake";
import { ask } from "../stack";

const TEXT = "# Loader notes\n\nThe loader is started by `rundll32.exe` with an export named `Start`.\n";
const BYTES = Buffer.from(TEXT, "utf8");

test("a submitter uploads a file: what the form refuses is not sent, what the service refuses is said in its words, and the file arrives byte for byte", async ({
  page,
}) => {
  const before = await ask<Row[]>(page, "submitter", "/reports?limit=5");
  const sent = writesOf(page);
  await openAdd(page, "submitter");
  await page.getByRole("button", { name: "Upload a file" }).click();
  const refusals = form(page).getByRole("alert");

  // A file of no kind the service converts, and an empty one: refused under the field,
  // and nothing is sent. (The service would take both and fail them in the ingest job.)
  await file(page).setInputFiles({ name: "figure.png", mimeType: "image/png", buffer: PNG });
  await add(page).click();
  await expect(refusals).toHaveText(["The file is not HTML, PDF, plain text or Markdown."]);
  await file(page).setInputFiles({ name: "empty.md", mimeType: "text/markdown", buffer: Buffer.alloc(0) });
  await add(page).click();
  await expect(refusals).toHaveText(["The file is empty."]);
  expect(sent).toEqual([]);

  // A title the service refuses: its words under the title, and nothing is added.
  await file(page).setInputFiles({ name: "loader notes.md", mimeType: "text/markdown", buffer: BYTES });
  await title(page).fill("t".repeat(501));
  await add(page).click();
  await expect(refusals).toHaveText(["String should have at most 500 characters"]);
  await expect(title(page)).toHaveAttribute("aria-invalid", "true");
  expect(sent).toHaveLength(1);
  // A file name the service refuses, with no field named: its words beside the button.
  await file(page).setInputFiles({ name: "loader\tnotes.md", mimeType: "text/markdown", buffer: BYTES });
  await title(page).fill("Loader notes");
  await add(page).click();
  await expect(refusals).toHaveText(["The filename must be a plain file name, without a path."]);
  await expect(form(page).locator("div:has(> button[type=submit]) [role=alert]")).toHaveCount(1);
  expect(sent).toHaveLength(2);
  expect((await ask<Row[]>(page, "submitter", "/reports?limit=5")).map((row) => row.id)).toEqual(
    before.map((row) => row.id),
  );

  // The file, as the route reads it: its name and the title in the query, its bytes as the body.
  await file(page).setInputFiles({ name: "loader notes.md", mimeType: "text/markdown", buffer: BYTES });
  await add(page).click();
  const card = added(page);
  await expect(card).toBeVisible();
  expect(sent).toHaveLength(3);
  const upload = sent[2]!;
  expect(upload.method).toBe("POST");
  expect(upload.path).toBe("/reports/upload");
  expect(upload.query).toEqual({ filename: "loader notes.md", title: "Loader notes" });
  expect(upload.type).toBe("text/markdown");
  // The body is a file, which the browser does not show a test that only
  // listens; what arrived is read from the service below.

  // The service has the report: the file's name, the type that was declared, and the
  // hash of exactly these bytes. Its ingest job is queued.
  const newest = await ask<Row[]>(page, "submitter", "/reports?limit=5");
  const made = newest[0]!;
  expect(made.id).toBeGreaterThan(before[0]!.id);
  expect(made).toMatchObject({
    state: "ingesting",
    title: "Loader notes",
    publisher: null,
    published_on: null,
    source_url: null,
    filename: "loader notes.md",
    mime_type: "text/markdown",
    content_hash: createHash("sha256").update(BYTES).digest("hex"),
  });
  expect(made.latest_job).toMatchObject({ kind: "ingest", state: "queued", error: null });
  // An operator downloads the original: the same bytes.
  const original = await answerOf(page, "operator", "GET", `/reports/${made.id}/original`);
  expect(original.status).toBe(200);
  expect(original.body.equals(BYTES)).toBe(true);

  // The page: "Report added", without the queue or the job for a submitter; the list has it, from a file.
  await expect(card).toContainText("ingesting");
  await expect(card.locator("p")).toContainText("The ingest job is converting it to Markdown.");
  await expect(card.getByRole("link")).toHaveCount(0);
  await expect(card.getByRole("button")).toHaveText(["Add another"]);
  await expect(recentRows(page).first()).toContainText("Loader notes");
  await expect(recentRows(page).first()).toContainText("from a fileingesting");
  // It stays as it is: nothing runs the job.
  const after = await ask<Report>(page, "submitter", `/reports/${made.id}`);
  expect(after.state).toBe("ingesting");
  expect(after.latest_job).toEqual(made.latest_job);
  expect(sent).toHaveLength(3);
});
