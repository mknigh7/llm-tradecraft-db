// An operator queues a new technique mapping of a report, on the
// report's page, against the service itself. No worker runs on the test
// stack: the job stays queued, and the page is seen to follow it. A second
// run is the service's conflict.
import { expect, test } from "../../fixtures";
import { choose, jobNotice, menuButton, openReport, seeded, title, writesOf, type Report } from "../report";
import { ask, withKey } from "../stack";

test("an operator re-runs technique mapping: the queued job is shown and followed; a second run is refused by the service", async ({
  page,
  context,
}) => {
  const { reports, attack } = seeded();
  const id = reports["ransomware"]!.id;
  const path = `/reports/${id}`;
  const before = await ask<Report>(page, "operator", path);
  expect(before.latest_job!.state).toBe("succeeded");

  // A second tab on the same report, with its dialog open, that will not know of the job.
  const other = await context.newPage();
  await withKey(other, "operator");
  await other.goto(`/app${path}`);
  await expect(title(other)).toBeVisible();
  await choose(other, "Re-run technique mapping");
  const otherBox = other.getByRole("dialog", { name: "Re-run technique mapping" });
  await expect(otherBox.getByRole("button", { name: "Queue mapping run" })).toBeVisible();

  // The page: the dialog says where the mappings stand, and queues the run.
  await page.clock.install({ time: new Date("2026-11-13T10:00:00Z") });
  await page.clock.pauseAt(new Date("2026-11-13T10:00:01Z"));
  const sent = writesOf(page);
  const asked: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (request.method() === "GET" && url.pathname === path) asked.push(url.pathname);
  });
  await openReport(page, "operator", id);
  await menuButton(page).click();
  await page.clock.runFor(500);
  await page.getByRole("menuitem", { name: "Re-run technique mapping", exact: true }).click();
  await page.clock.runFor(500);
  const box = page.getByRole("dialog", { name: "Re-run technique mapping" });
  await expect(box.locator("dd").first()).toHaveText(`ATT&CK ${attack.current} · current release`);
  await expect(box.locator("dd").nth(1)).toContainText(`ATT&CK ${attack.older} · model run, `);
  await expect(box).toContainText(
    `These mappings were made against ${attack.older}. A new run maps the behaviors directly against ${attack.current}.`,
  );
  await box.getByRole("button", { name: "Queue mapping run" }).click();
  await expect(jobNotice(page)).toContainText("Technique mapping is queued as job #");
  expect(sent).toEqual([{ method: "POST", path: `${path}/mappings`, body: null }]);
  // The job is the service's newest for the report, and it is queued.
  const queued = await ask<Report>(page, "operator", path);
  expect(queued.latest_job).toMatchObject({ kind: "technique_mapping", state: "queued", error: null });
  expect(queued.latest_job!.id).toBeGreaterThan(before.latest_job!.id);
  await expect(jobNotice(page)).toHaveText(
    `Technique mapping is queued as job #${queued.latest_job!.id}. The mappings shown here stay in place until it succeeds.Open the job`,
  );
  await expect(jobNotice(page).getByRole("link", { name: "Open the job" })).toHaveAttribute(
    "href",
    `/app/jobs?job=${queued.latest_job!.id}`,
  );
  // The page follows it: the report is asked for again, every 5 seconds.
  const first = asked.length;
  await expect(async () => {
    await page.clock.runFor(5000);
    expect(asked.length).toBeGreaterThanOrEqual(first + 2);
  }).toPass();
  // No worker takes it: it stays queued, and the dialog offers nothing to queue.
  await menuButton(page).click();
  await page.clock.runFor(500);
  await page.getByRole("menuitem", { name: "Re-run technique mapping", exact: true }).click();
  await page.clock.runFor(500);
  await expect(box.getByRole("alert")).toHaveText(
    `Job #${queued.latest_job!.id} is already queued for this report. A report can have one queued or running job at a time.Open the job`,
  );
  await expect(box.getByRole("button")).toHaveText(["Close"]);
  expect(sent).toHaveLength(1);

  // The other tab does not know: its request is the service's conflict, in the
  // service's words; then it reads the report again and knows.
  const otherSent = writesOf(other);
  await otherBox.getByRole("button", { name: "Queue mapping run" }).click();
  await expect(otherBox.getByRole("alert").filter({ hasText: "already has" })).toHaveText(
    "The report already has a queued or running job.",
  );
  expect(otherSent).toEqual([{ method: "POST", path: `${path}/mappings`, body: null }]);
  await expect(otherBox.getByRole("alert").first()).toContainText(
    `Job #${queued.latest_job!.id} is already queued for this report.`,
  );
  await expect(otherBox.getByRole("button")).toHaveText(["Close"]);
  await otherBox.getByRole("button", { name: "Close" }).click();
  await expect(jobNotice(other)).toContainText(`Technique mapping is queued as job #${queued.latest_job!.id}.`);
  // Nothing more was queued.
  const after = await ask<Report>(page, "operator", path);
  expect(after.latest_job).toEqual(queued.latest_job);
});
