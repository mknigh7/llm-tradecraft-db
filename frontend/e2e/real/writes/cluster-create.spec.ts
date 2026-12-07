// An operator creates a cluster on Clusters, against the service itself,
// and is refused a name that is in use.
import { listNote, reportsCount } from "../../../src/clusters/words";
import { expect, test } from "../../fixtures";
import {
  button,
  clusterName,
  listNote as note,
  members,
  membersBlock,
  newAlert,
  newButton,
  newField,
  newForm,
  notes,
  rows,
  shownRow,
} from "../../support/clustersPage";
import { clusterOf, clustersOf, messageOf, openClusters, seeded, tell, writesOf } from "../entities";

test("an operator creates a cluster, which the service then lists and the page opens; a name in use, in another case, is the service's conflict under the name field", async ({
  page,
}) => {
  const { clusters } = seeded();
  const sent = writesOf(page);
  await openClusters(page, "operator");
  const before = await clustersOf(page);

  await newButton(page).click();
  await newField(page).fill("  Storm-1567 intrusions ");
  await button(newForm(page), "Create cluster").click();
  await expect(newForm(page)).toHaveCount(0);
  expect(sent).toEqual([{ method: "POST", path: "/clusters", body: { name: "Storm-1567 intrusions" } }]);
  // The service has it, empty and without notes; the page lists what the service lists.
  const after = await clustersOf(page);
  expect(after).toHaveLength(before.length + 1);
  const made = after.find((one) => one.name === "Storm-1567 intrusions")!;
  expect(made).toMatchObject({ notes: null, reports: 0 });
  await expect(rows(page)).toHaveText(after.map((one) => `${one.name}${reportsCount(one.reports)}`));
  await expect(note(page)).toHaveText(listNote(after.length));
  // It is opened: its address, its row, and the cluster as the service has it.
  await expect(page).toHaveURL(new RegExp(`/app/clusters/${made.id}$`));
  await expect(shownRow(page)).toHaveText([`${made.name}0 reports`]);
  await expect(clusterName(page)).toHaveText(made.name);
  const detail = await clusterOf(page, made.id);
  expect(detail.members).toEqual([]);
  await expect(notes(page)).toHaveValue("");
  await expect(members(page)).toHaveCount(0);
  await expect(membersBlock(page).locator("p")).toHaveText("No reports yet. Find one below to add it.");

  // A name in use is refused whatever its case: the service's words, under the name.
  const taken = clusters.akira.name.toUpperCase();
  const refused = await tell(page, "operator", "POST", "/clusters", { name: taken });
  expect(refused.status).toBe(409);
  expect(refused.json).toMatchObject({ error: { code: "conflict", fields: [{ field: "body.name" }] } });
  await newButton(page).click();
  await newField(page).fill(taken);
  await newField(page).press("Enter");
  await expect(newAlert(page)).toHaveText(messageOf(refused.json));
  await expect(newForm(page).locator("[role=alert]")).toHaveCount(1);
  await expect(newField(page)).toHaveAttribute("aria-invalid", "true");
  expect(sent[1]).toEqual({ method: "POST", path: "/clusters", body: { name: taken } });
  expect(await clustersOf(page)).toHaveLength(before.length + 1);
  await expect(page).toHaveURL(new RegExp(`/app/clusters/${made.id}$`));

  // With another name the form is sent again, and that cluster is opened.
  await newField(page).fill("Akira affiliates, 2027");
  await button(newForm(page), "Create cluster").click();
  await expect(newForm(page)).toHaveCount(0);
  expect(sent).toHaveLength(3);
  const last = (await clustersOf(page)).find((one) => one.name === "Akira affiliates, 2027")!;
  await expect(page).toHaveURL(new RegExp(`/app/clusters/${last.id}$`));
  await expect(clusterName(page)).toHaveText("Akira affiliates, 2027");
  // The page reloaded shows the same.
  await page.reload();
  await expect(clusterName(page)).toHaveText("Akira affiliates, 2027");
  await expect(rows(page)).toHaveCount(before.length + 2);

  // The service refuses a reader and a submitter the same request.
  for (const role of ["reader", "submitter"] as const) {
    const answer = await tell(page, role, "POST", "/clusters", { name: `A ${role}'s cluster` });
    expect(answer.status).toBe(403);
  }
  expect(await clustersOf(page)).toHaveLength(before.length + 2);
});
