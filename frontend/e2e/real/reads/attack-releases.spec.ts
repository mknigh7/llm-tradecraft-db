// ATT&CK releases against the service itself, on the seeded test database:
// what the page shows is compared with the service's own answers and with
// what was seeded. Nothing is written here; the writes are in
// e2e/real/writes/attack-*.spec.ts.
import {
  behind as behindOf,
  checkFoot,
  checkHead,
  checkMeta,
  checkTitle,
  currentOf,
  listLabel as labelOf,
  rowWords,
  warningsOf,
} from "../../../src/attack/words";
import { expect, test } from "../../fixtures";
import {
  behind,
  cells,
  checkRows,
  currentPart,
  importButton,
  listLabel,
  makeButton,
  mappings,
  remapButton,
  remapNotice,
  row,
  rows,
  toCheck,
} from "../../support/attackPage";
import {
  jobOf,
  openAttack,
  releasesOf,
  remapJobsOf,
  seeded,
  toCheckOf,
  writesOf,
} from "../admin";
import { withKey } from "../stack";

test("an operator sees the releases as the service lists them, the current one, the import warnings of each, and the mappings on other releases", async ({
  page,
}) => {
  const sent = writesOf(page);
  await openAttack(page, "operator");
  const list = await releasesOf(page);
  const { attack } = seeded();
  expect(list.map((one) => one.version).sort()).toEqual(Object.keys(attack.versions).sort());
  const current = currentOf(list)!;
  expect(current.version).toBe(attack.current);
  await expect(listLabel(page)).toHaveText(labelOf(list.length));
  await expect(rows(page).locator("h3")).toHaveText(list.map((one) => one.version));
  await expect(currentPart(page).locator("p").first()).toHaveText(`ATT&CK ${current.version}`);
  for (const one of list) {
    const words = rowWords(one);
    const job = one.import_job_id !== null ? await jobOf(page, one.import_job_id) : null;
    const warnings = warningsOf(one, job);
    await expect(row(page, one.version).locator("dd").nth(5)).toHaveText(warnings.text);
    expect(await cells(page, one.version)).toEqual([
      words.released,
      words.techniques,
      words.reports,
      words.imported,
      one.import_job_id !== null ? `#${one.import_job_id}` : "none, admin command",
      warnings.text,
      words.detection,
    ]);
    await expect(row(page, one.version).locator("h3 + span")).toHaveCount(one.is_current ? 1 : 0);
    await expect(makeButton(page, one.version)).toHaveCount(one.is_current ? 0 : 1);
  }
  // The seeded import with warnings is said on its release.
  const warned = list.find((one) => one.import_job_id === seeded().jobs.import_with_warnings)!;
  await expect(row(page, warned.version).locator("a").last()).toHaveAttribute(
    "href",
    `/app/jobs?job=${warned.import_job_id}`,
  );

  // The mappings: the older release has reports, so a remap is offered,
  // unless one is under way.
  const words = behindOf(list)!;
  await expect(behind(page)).toHaveText([words.head, words.text]);
  expect(words.canRemap).toBe(true);
  const under = await remapJobsOf(page);
  await expect(remapButton(page)).toHaveCount(under.length === 0 ? 1 : 0);
  await expect(remapNotice(page)).toHaveCount(under.length === 0 ? 0 : 1);

  // The reports with mappings to check are the service's.
  const reports = await toCheckOf(page);
  expect(reports.length).toBeGreaterThan(0);
  await expect(toCheck(page)).toHaveText(checkHead(reports.length));
  await expect(checkRows(page)).toHaveText(reports.map((one) => `${checkTitle(one)}${checkMeta(one)}`));
  await expect(mappings(page).locator("h3 ~ p").last()).toHaveText(checkFoot(reports.length));
  await expect(importButton(page)).toHaveText("Import a release");
  expect(sent).toEqual([]);
});

test("a release's import job opens that job on Jobs, with what the import stored; a report to check opens its report", async ({
  page,
}) => {
  await openAttack(page, "operator");
  const { jobs } = seeded();
  const list = await releasesOf(page);
  const warned = list.find((one) => one.import_job_id === jobs.import_with_warnings)!;
  const job = await jobOf(page, jobs.import_with_warnings);
  await row(page, warned.version).locator("a").first().click();
  await expect(page).toHaveURL(new RegExp(`/app/jobs\\?job=${job.id}$`));
  await expect(page.locator("main article h2")).toHaveText(`Job #${job.id} · ATT&CK import`);
  await expect(page.locator('main article section[aria-labelledby="jb-sum"] li')).toHaveText(
    job.import_summary!.warnings,
  );
  await page.goBack();
  const reports = await toCheckOf(page);
  await checkRows(page).first().locator("a").click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${reports[0]!.id}$`));
  await expect(page.locator("main h1")).toHaveText(reports[0]!.title!);
});

for (const role of ["reader", "submitter"] as const) {
  test(`a ${role} cannot reach ATT&CK releases and is shown why; the navigation does not offer it`, async ({
    page,
  }) => {
    await withKey(page, role);
    await page.goto("/app/attack");
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toHaveText("This key cannot open ATT&CK releases");
    await expect(main.getByRole("paragraph")).toHaveText(
      `ATT&CK releases are for operator keys. The key in use is a ${role} key.`,
    );
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText([
      "Reports",
      "Entities",
      "Campaigns",
      "Clusters",
      "Feeds",
    ]);
    await expect(main.locator("button")).toHaveCount(0);
  });
}
