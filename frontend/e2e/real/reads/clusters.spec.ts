// Clusters against the service itself, on the seeded test database: what
// the page shows is compared with the service's own answers and with what
// was seeded, with a key of each role. Nothing is written here; the writes
// are in e2e/real/writes/cluster-*.spec.ts.
import type { Page } from "@playwright/test";
import {
  evidenceNote,
  evidenceRows,
  FIRST,
  foundWords,
  listNote,
  memberMeta,
  offered,
  reportsCount,
  reportTitle,
  showAll,
} from "../../../src/clusters/words";
import { expect, test } from "../../fixtures";
import {
  cluster,
  clusterName,
  evidence,
  evidenceBlock,
  findButton,
  findField,
  found,
  listNote as note,
  members,
  membersBlock,
  moreButton,
  newButton,
  notes,
  renameButton,
  row,
  rows,
  saveButton,
  shownRow,
} from "../../support/clustersPage";
import {
  clusterOf,
  clustersOf,
  messageOf,
  openClusters,
  reportsOf,
  ROLES,
  seeded,
  writesOf,
  type ClusterDetail,
} from "../entities";
import { answerOf, details, openReport } from "../report";
import { ask, withKey, type Role } from "../stack";

/** The cluster shown is the service's, part by part. */
async function expectCluster(page: Page, detail: ClusterDetail, role: Role): Promise<void> {
  const operator = role === "operator";
  await expect(clusterName(page)).toHaveText(detail.name);
  await expect(cluster(page)).toHaveAttribute("aria-label", detail.name);
  await expect(notes(page)).toHaveValue(detail.notes ?? "");
  await expect(membersBlock(page).locator("h3")).toHaveText(`Reports in this cluster · ${detail.members.length}`);
  await expect(members(page)).toHaveText(
    detail.members.map((one) => `${reportTitle(one)}${memberMeta(one)}${operator ? "Remove" : ""}`),
  );
  await expect(evidenceBlock(page).locator("h3 + span")).toHaveText(evidenceNote(detail.members.length));
  const all = evidenceRows(detail);
  await expect(evidence(page)).toHaveText(all.slice(0, FIRST).map((one) => `${one.text}${one.source}`));
  if (all.length > FIRST) await expect(moreButton(page)).toHaveText(showAll(detail));
  // What writes is offered to an operator alone; the notes are read-only otherwise.
  const offers = operator ? 1 : 0;
  await expect(renameButton(page)).toHaveCount(offers);
  await expect(saveButton(page)).toHaveCount(offers);
  await expect(findField(page)).toHaveCount(offers);
  if (!operator) await expect(notes(page)).toHaveAttribute("readonly", "");
}

for (const role of ROLES) {
  test(`a ${role} sees the clusters as the service lists them, and each cluster as the service has it`, async ({
    page,
  }) => {
    const sent = writesOf(page);
    await openClusters(page, role);
    const list = await clustersOf(page, role);
    const { clusters } = seeded();
    expect(list.map((one) => one.name).sort()).toEqual(Object.values(clusters).map((one) => one.name).sort());
    for (const one of Object.values(clusters)) {
      expect(list.find((each) => each.id === one.id)!.reports).toBe(one.members.length);
    }
    // Newest first, as the service lists them; the first is shown.
    await expect(rows(page)).toHaveText(list.map((one) => `${one.name}${reportsCount(one.reports)}`));
    await expect(note(page)).toHaveText(listNote(list.length));
    await expect(newButton(page)).toHaveCount(role === "operator" ? 1 : 0);
    await expect(shownRow(page)).toHaveText([`${list[0]!.name}${reportsCount(list[0]!.reports)}`]);
    await expectCluster(page, await clusterOf(page, list[0]!.id, role), role);

    for (const one of list.slice(1)) {
      await row(page, one.name).click();
      await expect(page).toHaveURL(new RegExp(`/app/clusters/${one.id}$`));
      const detail = await clusterOf(page, one.id, role);
      expect(detail.members.map((member) => member.id).sort()).toEqual(
        [...Object.values(clusters).find((each) => each.id === one.id)!.members].sort(),
      );
      await expectCluster(page, detail, role);
    }
    expect(sent).toEqual([]);
  });
}

test("the evidence side by side is the service's, every row of it, and each row opens its place in its report", async ({
  page,
}) => {
  const { clusters } = seeded();
  const id = clusters.blizzard.id;
  await openClusters(page, "reader", `/app/clusters/${id}`);
  const detail = await clusterOf(page, id, "reader");
  const all = evidenceRows(detail);
  expect(all.length).toBe(detail.behaviors.length + detail.technical_details.length);
  expect(all.length).toBeGreaterThan(FIRST);
  await moreButton(page).click();
  await expect(evidence(page)).toHaveText(all.map((one) => `${one.text}${one.source}`));
  expect(await evidence(page).evaluateAll((links) => links.map((link) => link.getAttribute("href")))).toEqual(
    all.map((one) => `/app${one.to}`),
  );
  // Every row names a report of the cluster.
  for (const one of detail.behaviors) expect(clusters.blizzard.members).toContain(one.report_id);
  // The first behavior opens on its report's evidence, with its panel.
  const first = detail.behaviors[0]!;
  await evidence(page).first().click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${first.report_id}\\?behavior=${first.id}$`));
  await expect(page.getByRole("dialog")).toContainText(first.statement);
  await page.goBack();
  await expect(clusterName(page)).toHaveText(detail.name);
  // A member's title opens the report.
  const member = detail.members[0]!;
  await members(page).first().getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${member.id}$`));
  await expect(page.locator("main h1")).toHaveText(reportTitle(member));
});

test("a cluster the service does not have: the service's words where the cluster would be, with the list beside it", async ({
  page,
}) => {
  await openClustersAt(page, "/app/clusters/987654");
  const missing = await answerOf(page, "reader", "GET", "/clusters/987654");
  expect(missing.status).toBe(404);
  await expect(cluster(page).locator("h2")).toHaveText("This cluster was not found");
  await expect(cluster(page).locator("h2 + p")).toHaveText(messageOf(missing.json));
  await expect(rows(page)).toHaveCount((await clustersOf(page, "reader")).length);
  await cluster(page).getByRole("link", { name: "All clusters" }).click();
  await expect(page).toHaveURL(/\/app\/clusters\/\d+$/);
  await expect(clusterName(page)).toBeVisible();
});

/** Opens Clusters at an address whose cluster may not exist. */
async function openClustersAt(page: Page, address: string): Promise<void> {
  await withKey(page, "reader");
  await page.goto(address);
  await expect(page.locator("main h1")).toHaveText("Clusters");
}

test("'Find' lists the service's reports for the text, the cluster's own left out, and says which would be moved", async ({
  page,
}) => {
  const sent = writesOf(page);
  const { clusters, reports } = seeded();
  const id = clusters.akira.id;
  await openClusters(page, "operator", `/app/clusters/${id}`);
  const detail = await clusterOf(page, id);
  const list = await clustersOf(page);
  // Nothing typed: the newest reports.
  await findButton(page).click();
  const newest = offered(await reportsOf(page, ""), detail);
  expect(newest.length).toBeGreaterThan(0);
  await expect(found(page)).toHaveText(
    newest.map((one) => {
      const words = foundWords(one, list);
      return `${reportTitle(one)}${words.meta}${words.label}`;
    }),
  );
  // A report of the other cluster is offered as a move, with that cluster's name.
  const moved = newest.find((one) => one.cluster_id === clusters.blizzard.id)!;
  expect(moved).toBeDefined();
  await expect(found(page).filter({ hasText: reportTitle(moved) })).toContainText(
    `now in "${clusters.blizzard.name}"; adding it here moves it`,
  );
  // A text: the service's reports whose title or publisher has it.
  const text = reports["phishing"]!.title.slice(0, 12);
  await findField(page).fill(text);
  await findField(page).press("Enter");
  const some = offered(await reportsOf(page, text), detail);
  expect(some.map((one) => one.id)).toContain(reports["phishing"]!.id);
  await expect(found(page)).toHaveText(
    some.map((one) => {
      const words = foundWords(one, list);
      return `${reportTitle(one)}${words.meta}${words.label}`;
    }),
  );
  // The title with markup in it is text.
  await expect(page.locator("main img")).toHaveCount(0);
  // The cluster's own report is not offered.
  await findField(page).fill(reportTitle(detail.members[0]!).slice(0, 10));
  await findButton(page).click();
  await expect(found(page).filter({ hasText: reportTitle(detail.members[0]!) })).toHaveCount(0);
  expect(sent).toEqual([]);
});

test("the links in: a report's cluster in its details panel, the picker's way to Clusters, a search hit's chip, and the navigation", async ({
  page,
}) => {
  const { clusters, reports } = seeded();
  const id = reports["rich"]!.id;
  await openReport(page, "operator", id, "?panel=details");
  const report = await ask<{ cluster: { id: number; name: string } }>(page, "operator", `/reports/${id}`);
  expect(report.cluster.id).toBe(clusters.blizzard.id);
  await details(page).getByRole("link", { name: report.cluster.name }).click();
  await expect(page).toHaveURL(new RegExp(`/app/clusters/${report.cluster.id}$`));
  await expect(page.locator("main h1")).toHaveText("Clusters");
  await expect(clusterName(page)).toHaveText(report.cluster.name);
  const detail = await clusterOf(page, report.cluster.id);
  await expect(members(page)).toHaveCount(detail.members.length);
  await expect(members(page).filter({ hasText: reports["rich"]!.title })).toHaveCount(1);

  // The picker's "Create a cluster on the Clusters page".
  await page.goBack();
  await details(page).getByRole("button", { name: "Change cluster" }).click();
  await details(page).getByRole("link", { name: "Create a cluster on the Clusters page" }).click();
  await expect(page).toHaveURL(/\/app\/clusters\/\d+$/);
  await expect(page.locator("main h1")).toHaveText("Clusters");
  await expect(newButton(page)).toBeVisible();

  // A search hit's chip opens that cluster.
  await page.goto(`/app/search?cluster=${clusters.akira.id}`);
  const chip = page.getByRole("link", { name: `cluster · ${clusters.akira.name}` }).first();
  await expect(chip).toHaveAttribute("href", `/app/clusters/${clusters.akira.id}`);
  await chip.click();
  await expect(page).toHaveURL(new RegExp(`/app/clusters/${clusters.akira.id}$`));
  await expect(clusterName(page)).toHaveText(clusters.akira.name);
  await expect(shownRow(page)).toContainText(clusters.akira.name);

  // The navigation, from another page.
  await page.goto("/app/campaigns");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Clusters" }).click();
  await expect(page).toHaveURL(/\/app\/clusters\/\d+$/);
  await expect(page.getByRole("navigation", { name: "Main" }).locator('[aria-current="page"]')).toHaveText([
    "Clusters",
  ]);
});
