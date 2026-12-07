// An operator puts a report in a cluster, moves one from another cluster
// and takes one out, on Clusters, against the service itself. The report's
// own page writes the same request; here it is made from the cluster's
// side.
import { evidenceRows, reportsCount, reportTitle } from "../../../src/clusters/words";
import { expect, test } from "../../fixtures";
import {
  button,
  clusterName,
  evidence,
  findButton,
  findField,
  found,
  members,
  membersBlock,
  moreButton,
  removeButton,
  row,
  rows,
} from "../../support/clustersPage";
import { clusterOf, clustersOf, openClusters, seeded, tell, writesOf, type Report } from "../entities";
import { ask } from "../stack";

test("an operator adds a report to a cluster, moves one from the other cluster, and removes one; the service has each, and the report's own page says the same", async ({
  page,
}) => {
  const { clusters, reports } = seeded();
  const here = clusters.akira;
  const other = clusters.blizzard;
  const free = reports["phishing"]!;
  const theirs = reports["advisory"]!;
  expect(other.members).toContain(theirs.id);
  const sent = writesOf(page);
  await openClusters(page, "operator", `/app/clusters/${here.id}`);
  const before = await clusterOf(page, here.id);
  await expect(members(page)).toHaveCount(before.members.length);

  // "Add": a report that is in no cluster.
  await findField(page).fill(free.title.slice(0, 12));
  await findButton(page).click();
  const offered = found(page).filter({ hasText: "in no cluster" }).first();
  await button(offered, "Add").click();
  await expect(members(page)).toHaveCount(before.members.length + 1);
  expect(sent).toEqual([
    { method: "PUT", path: `/reports/${free.id}/cluster`, body: { cluster_id: here.id } },
  ]);
  let now = await clusterOf(page, here.id);
  expect(now.members.map((one) => one.id).sort()).toEqual([...here.members, free.id].sort());
  expect((await ask<Report>(page, "operator", `/reports/${free.id}`)).cluster).toEqual({
    id: here.id,
    name: here.name,
  });
  // The page shows the cluster's reports as the service lists them, and their evidence.
  await expect(members(page)).toHaveText(now.members.map((one) => new RegExp(`^${escape(reportTitle(one))}`)));
  await expect(membersBlock(page).locator("h3")).toHaveText(`Reports in this cluster · ${now.members.length}`);
  await expect(row(page, here.name)).toHaveText(`${here.name}${reportsCount(now.members.length)}`);

  // "Move here": a report of the other cluster, which then has one fewer.
  await findField(page).fill(theirs.title.slice(0, 12));
  await findField(page).press("Enter");
  const moving = found(page).filter({ hasText: `now in "${other.name}"; adding it here moves it` });
  await expect(moving).toHaveCount(1);
  await button(moving, "Move here").click();
  await expect(members(page)).toHaveCount(before.members.length + 2);
  expect(sent[1]).toEqual({ method: "PUT", path: `/reports/${theirs.id}/cluster`, body: { cluster_id: here.id } });
  now = await clusterOf(page, here.id);
  expect(now.members.map((one) => one.id).sort()).toEqual([...here.members, free.id, theirs.id].sort());
  const left = await clusterOf(page, other.id);
  expect(left.members.map((one) => one.id)).toEqual(other.members.filter((id) => id !== theirs.id));
  const list = await clustersOf(page);
  await expect(rows(page)).toHaveText(list.map((one) => `${one.name}${reportsCount(one.reports)}`));
  // The evidence side by side is the service's for the reports now in the cluster.
  const all = evidenceRows(now);
  if (all.length > 3) await moreButton(page).click();
  await expect(evidence(page)).toHaveText(all.map((one) => `${one.text}${one.source}`));

  // "Remove": the report is in no cluster afterwards.
  await removeButton(page, free.title).click();
  await expect(members(page)).toHaveCount(before.members.length + 1);
  expect(sent[2]).toEqual({ method: "PUT", path: `/reports/${free.id}/cluster`, body: { cluster_id: null } });
  now = await clusterOf(page, here.id);
  expect(now.members.map((one) => one.id).sort()).toEqual([...here.members, theirs.id].sort());
  const freed = await ask<Report>(page, "operator", `/reports/${free.id}`);
  expect(freed.cluster).toBeNull();
  expect(freed.cluster_id).toBeNull();
  await expect(row(page, here.name)).toHaveText(`${here.name}${reportsCount(now.members.length)}`);

  // The page reloaded, and the other cluster's page, show what the service has.
  await page.reload();
  await expect(clusterName(page)).toHaveText(here.name);
  await expect(members(page)).toHaveCount(now.members.length);
  await row(page, other.name).click();
  await expect(clusterName(page)).toHaveText(other.name);
  await expect(members(page)).toHaveText(left.members.map((one) => new RegExp(`^${escape(reportTitle(one))}`)));

  // The service refuses a reader and a submitter the same request.
  for (const role of ["reader", "submitter"] as const) {
    const answer = await tell(page, role, "PUT", `/reports/${free.id}/cluster`, { cluster_id: here.id });
    expect(answer.status).toBe(403);
  }
  expect((await ask<Report>(page, "operator", `/reports/${free.id}`)).cluster_id).toBeNull();
  expect(sent).toHaveLength(3);
});

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
