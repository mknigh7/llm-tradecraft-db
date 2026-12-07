// An operator queues the import of an ATT&CK release, against the
// service itself. No worker runs on the test stack and nothing is fetched:
// the job the service queues stays queued, and the page is seen to follow
// it. A second import of the same version is the service's conflict.
import { expect, test } from "../../fixtures";
import {
  button,
  currentBox,
  importButton,
  importDialog,
  rows,
  told,
  versionAlert,
  versionField,
} from "../../support/attackPage";
import { jobOf, jobsOf, messageOf, openAttack, releasesOf, seeded, tell, writesOf } from "../admin";

const VERSION = "19.0";

test("an operator queues an import: the job the service queued is named and followed, and stays queued; a second import of that release is the service's conflict, beside the button", async ({
  page,
}) => {
  const { attack } = seeded();
  const before = await releasesOf(page);
  expect(before.some((one) => one.version === VERSION)).toBe(false);
  expect(await jobsOf(page, "kind=attack_import&state=queued")).toEqual([]);

  const start = new Date();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
  const sent = writesOf(page);
  const follows: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (/^\/jobs\/\d+$/.test(path)) follows.push(path);
  });
  await openAttack(page, "operator");
  await expect(rows(page)).toHaveCount(before.length);

  // The form refuses a release that is imported without asking the service.
  await importButton(page).click();
  await page.clock.runFor(500);
  await versionField(page).fill(attack.current);
  await button(importDialog(page), "Queue import").click();
  await expect(versionAlert(page)).toHaveText("That ATT&CK release is already imported.");
  expect(sent).toEqual([]);

  await versionField(page).fill(VERSION);
  await expect(currentBox(page)).not.toBeChecked();
  await button(importDialog(page), "Queue import").click();
  await expect(told(page)).toHaveCount(1);
  // The box was not ticked: the version alone is sent.
  expect(sent).toEqual([{ method: "POST", path: "/attack/imports", body: { version: VERSION } }]);

  // The service: one import job, queued, for that release.
  const queued = await jobsOf(page, "kind=attack_import&state=queued");
  expect(queued).toHaveLength(1);
  const job = queued[0]!;
  expect(job).toMatchObject({ attack_version: VERSION, attempts: 0, report_id: null, error: null });
  await expect(told(page)).toHaveText([
    `Import of ATT&CK ${VERSION} is queued as job #${job.id}. It appears below when the job succeeds.Open the job`,
  ]);
  await expect(told(page).locator("a")).toHaveAttribute("href", `/app/jobs?job=${job.id}`);

  // The job is followed every 5 seconds. No worker takes it: it stays queued,
  // and the release is not in the list.
  const first = follows.filter((path) => path === `/jobs/${job.id}`).length;
  await expect(async () => {
    await page.clock.runFor(5000);
    expect(follows.filter((path) => path === `/jobs/${job.id}`).length).toBeGreaterThanOrEqual(first + 2);
  }).toPass({ intervals: [20] });
  expect((await jobOf(page, job.id)).state).toBe("queued");
  expect(await releasesOf(page)).toEqual(before);
  await expect(rows(page)).toHaveCount(before.length);

  // The page refuses the same release again itself, since it follows that import.
  await importButton(page).click();
  await page.clock.runFor(500);
  await versionField(page).fill(VERSION);
  await button(importDialog(page), "Queue import").click();
  await expect(versionAlert(page)).toHaveText("An import of that ATT&CK release is already queued.");
  expect(sent).toHaveLength(1);

  // A page that does not know of it asks the service, which refuses: its words beside the button.
  const refused = await tell(page, "operator", "POST", "/attack/imports", { version: VERSION });
  expect(refused.status).toBe(409);
  await page.reload();
  await expect(page.locator("main h1")).toHaveText("ATT&CK releases");
  await expect(told(page)).toHaveCount(0);
  await importButton(page).click();
  await page.clock.runFor(500);
  await versionField(page).fill(VERSION);
  await currentBox(page).check();
  await button(importDialog(page), "Queue import").click();
  await expect(importDialog(page).locator("form > div").last().locator("[role=alert]")).toHaveText(
    messageOf(refused.json),
  );
  await expect(versionAlert(page)).toHaveCount(0);
  await expect(versionField(page)).toHaveValue(VERSION);
  // Nothing more was queued.
  expect(await jobsOf(page, "kind=attack_import&state=queued")).toHaveLength(1);
});
