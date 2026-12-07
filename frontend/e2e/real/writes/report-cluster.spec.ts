// An operator moves a report to another cluster, takes it out and puts
// it back, on the report's page, against the service itself.
import { clusterMeta } from "../../../src/report/words";
import { expect, test } from "../../fixtures";
import { details, openReport, seeded, writesOf, type Cluster, type Report } from "../report";
import { ask } from "../stack";

test("an operator sets a report's cluster, clears it and sets it again", async ({ page }) => {
  const { reports, clusters } = seeded();
  const id = reports["rich"]!.id;
  const path = `/reports/${id}`;
  const from = clusters["blizzard"]!;
  const to = clusters["akira"]!;
  const sent = writesOf(page);
  await openReport(page, "operator", id, "?panel=details");
  const drawer = details(page);
  const line = drawer.getByText(/^Cluster:/);
  const count = (reports: number) => `${reports} ${reports === 1 ? "report" : "reports"}`;
  await expect(line).toHaveText(`Cluster: ${from.name} (${count(from.members.length)})`);

  // The picker lists the service's clusters, with this report's marked.
  await drawer.getByRole("button", { name: "Change cluster" }).click();
  const group = drawer.getByRole("group", { name: "Cluster for this report" });
  const listed = await ask<Cluster[]>(page, "operator", "/clusters?limit=200");
  await expect(group.getByRole("button")).toHaveText([
    ...listed.map((one) => `${one.name}${clusterMeta(one.reports, one.id === from.id)}`),
    "No cluster",
  ]);

  // Another cluster.
  await group.getByRole("button", { name: new RegExp(`^${to.name}`) }).click();
  await expect(group).toHaveCount(0);
  expect(sent[sent.length - 1]).toEqual({ method: "PUT", path: `${path}/cluster`, body: { cluster_id: to.id } });
  let now = await ask<Report>(page, "operator", path);
  expect(now.cluster).toEqual({ id: to.id, name: to.name });
  let members = (await ask<Cluster[]>(page, "operator", "/clusters?limit=200")).find((one) => one.id === to.id)!.reports;
  expect(members).toBe(to.members.length + 1);
  await expect(line).toHaveText(`Cluster: ${to.name} (${count(members)})`);

  // None.
  await drawer.getByRole("button", { name: "Change cluster" }).click();
  await group.getByRole("button", { name: "No cluster" }).click();
  await expect(drawer.getByText("Not in a cluster", { exact: true })).toBeVisible();
  expect(sent[sent.length - 1]).toEqual({ method: "PUT", path: `${path}/cluster`, body: { cluster_id: null } });
  now = await ask<Report>(page, "operator", path);
  expect(now.cluster).toBeNull();
  expect(now.cluster_id).toBeNull();

  // And back where it was.
  await drawer.getByRole("button", { name: "Add to a cluster" }).click();
  await expect(group.getByRole("button", { pressed: true })).toHaveText(["No cluster"]);
  await group.getByRole("button", { name: new RegExp(`^${from.name}`) }).click();
  await expect(group).toHaveCount(0);
  expect(sent[sent.length - 1]).toEqual({ method: "PUT", path: `${path}/cluster`, body: { cluster_id: from.id } });
  now = await ask<Report>(page, "operator", path);
  expect(now.cluster).toEqual({ id: from.id, name: from.name });
  members = (await ask<Cluster[]>(page, "operator", "/clusters?limit=200")).find((one) => one.id === from.id)!.reports;
  expect(members).toBe(from.members.length);
  await expect(line).toHaveText(`Cluster: ${from.name} (${count(members)})`);
  await page.reload();
  await expect(details(page).getByText(/^Cluster:/)).toHaveText(`Cluster: ${from.name} (${count(members)})`);
});
