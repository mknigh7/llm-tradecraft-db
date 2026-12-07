// An operator renames a cluster and changes its notes on Clusters,
// against the service itself.
import { expect, test } from "../../fixtures";
import {
  button,
  clusterName,
  dialog,
  notes,
  panel,
  renameButton,
  row,
  saveButton,
  shownRow,
} from "../../support/clustersPage";
import { clusterOf, clustersOf, messageOf, openClusters, seeded, tell, writesOf } from "../entities";

test("an operator renames a cluster and is refused a name in use; saves its notes and clears them; the service has each as sent", async ({
  page,
}) => {
  const { clusters } = seeded();
  const id = clusters.blizzard.id;
  const path = `/clusters/${id}`;
  const sent = writesOf(page);
  await openClusters(page, "operator", `/app/clusters/${id}`);
  const before = await clusterOf(page, id);

  // A name another cluster has, in another case: the service's words under the field.
  const taken = clusters.akira.name.toLowerCase();
  await renameButton(page).click();
  const box = dialog(page, "Rename cluster");
  const name = box.getByLabel("Name", { exact: true });
  await expect(name).toHaveValue(before.name);
  await name.fill(taken);
  await button(box, "Rename").click();
  const refused = await tell(page, "operator", "PATCH", path, { name: taken });
  expect(refused.status).toBe(409);
  expect(refused.json).toMatchObject({ error: { code: "conflict", fields: [{ field: "body.name" }] } });
  await expect(box.locator("div[role=alert]")).toHaveText(messageOf(refused.json));
  expect(sent).toEqual([{ method: "PATCH", path, body: { name: taken } }]);
  expect((await clusterOf(page, id)).name).toBe(before.name);

  // Another name: stored, and shown in the heading and the list.
  await name.fill("Midnight Blizzard, the winter wave");
  await name.press("Enter");
  await expect(box).toBeHidden();
  expect(sent[1]).toEqual({ method: "PATCH", path, body: { name: "Midnight Blizzard, the winter wave" } });
  let now = await clusterOf(page, id);
  expect(now.name).toBe("Midnight Blizzard, the winter wave");
  // The notes and the reports are as they were: the name alone was sent.
  expect(now.notes).toBe(before.notes);
  expect(now.members.map((one) => one.id)).toEqual(before.members.map((one) => one.id));
  await expect(clusterName(page)).toHaveText(now.name);
  await expect(shownRow(page)).toContainText(now.name);
  await expect(notes(page)).toHaveValue(before.notes ?? "");

  // The notes.
  const text = "Northwind and the CSIRT describe one wave.\nThey disagree on the first sign-in.";
  await notes(page).fill(text);
  await saveButton(page).click();
  await expect(panel(page).locator("span[role=status]")).toHaveText("Notes saved.");
  expect(sent[2]).toEqual({ method: "PATCH", path, body: { notes: text } });
  now = await clusterOf(page, id);
  expect(now.notes).toBe(text);
  expect(now.name).toBe("Midnight Blizzard, the winter wave");
  await expect(notes(page)).toHaveValue(text);

  // The page reloaded shows what the service has; then the notes are cleared.
  await page.reload();
  await expect(clusterName(page)).toHaveText(now.name);
  await expect(notes(page)).toHaveValue(text);
  await notes(page).fill("");
  await saveButton(page).click();
  await expect(panel(page).locator("span[role=status]")).toHaveText("Notes saved.");
  expect(sent[3]).toEqual({ method: "PATCH", path, body: { notes: null } });
  expect((await clusterOf(page, id)).notes).toBeNull();
  // The other cluster is as it was, and the list has the new name.
  const list = await clustersOf(page);
  expect(list.find((one) => one.id === clusters.akira.id)!.name).toBe(clusters.akira.name);
  await expect(row(page, "Midnight Blizzard, the winter wave")).toHaveCount(1);

  // The service refuses a reader and a submitter the same request.
  for (const role of ["reader", "submitter"] as const) {
    const answer = await tell(page, role, "PATCH", path, { notes: `A ${role}'s notes` });
    expect(answer.status).toBe(403);
  }
  expect((await clusterOf(page, id)).notes).toBeNull();
  expect(sent).toHaveLength(4);
});
