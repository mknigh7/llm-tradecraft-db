// An operator links an existing procedure to a behavior, unlinks it, and
// creates one and links it, on the report's page, against the service
// itself.
import { expect, test } from "../../fixtures";
import { openReport, panel, seeded, writesOf, type Evidence, type Procedure } from "../report";
import { ask } from "../stack";

test("an operator links, unlinks and creates a procedure for a behavior", async ({ page }) => {
  const { reports, behaviors, procedures } = seeded();
  const id = reports["rich"]!.id;
  const behaviorId = behaviors["rich"]!["task"]!;
  const existing = procedures["task"]!;
  const sent = writesOf(page);
  const read = async () =>
    (await ask<Evidence>(page, "operator", `/reports/${id}/evidence`)).behaviors.find(
      (one) => one.id === behaviorId,
    )!;
  const before = await read();
  expect(before.procedures).toEqual([]);
  expect(before.mappings.map((mapping) => mapping.attack_id)).toEqual([existing.technique]);

  await openReport(page, "operator", id, `?behavior=${behaviorId}`);
  const drawer = panel(page);
  await expect(drawer).toContainText("No procedure linked.");
  await drawer.getByRole("button", { name: "Link procedure" }).click();
  const box = page.getByRole("dialog", { name: `Procedures for behavior B${before.ordinal}` });
  const row = (name: string) => box.getByRole("listitem").filter({ hasText: name });

  // The existing one, linked and unlinked.
  await row(existing.name).getByRole("button", { name: "Link" }).click();
  await expect(row(existing.name).getByRole("button")).toHaveText("Unlink");
  expect(sent[0]).toEqual({
    method: "PATCH",
    path: `/behaviors/${behaviorId}`,
    body: { add_procedures: [existing.id] },
  });
  expect((await read()).procedures.map((one) => one.id)).toEqual([existing.id]);
  await row(existing.name).getByRole("button", { name: "Unlink" }).click();
  await expect(row(existing.name).getByRole("button")).toHaveText("Link");
  expect(sent[1]).toEqual({
    method: "PATCH",
    path: `/behaviors/${behaviorId}`,
    body: { remove_procedures: [existing.id] },
  });
  expect((await read()).procedures).toEqual([]);

  // A name the technique already has: the service's message under the field.
  const form = box.locator("form");
  await expect(form.getByRole("heading", { level: 3 })).toHaveText(`New procedure for ${existing.technique}`);
  await form.getByRole("textbox", { name: "Name" }).fill(existing.name.toUpperCase());
  await form.getByRole("button", { name: "Create and link" }).click();
  await expect(form.getByRole("textbox", { name: "Name" })).toHaveAccessibleDescription(
    "That technique already has a procedure with that name.",
  );
  expect(sent[2]).toEqual({
    method: "POST",
    path: "/procedures",
    body: { name: existing.name.toUpperCase(), technique_attack_id: existing.technique },
  });
  expect(sent).toHaveLength(3);

  // A new one, created and linked.
  await form.getByRole("textbox", { name: "Name" }).fill("Task registered from an XML file");
  await form.getByRole("textbox", { name: "Platform, optional" }).fill("windows");
  await form.getByRole("button", { name: "Create and link" }).click();
  await expect(row("Task registered from an XML file").getByRole("button")).toHaveText("Unlink");
  expect(sent[3]).toEqual({
    method: "POST",
    path: "/procedures",
    body: {
      name: "Task registered from an XML file",
      technique_attack_id: existing.technique,
      platform: "windows",
    },
  });
  const listed = await ask<Procedure[]>(page, "operator", `/procedures?technique=${existing.technique}&limit=200`);
  const made = listed.find((one) => one.name === "Task registered from an XML file")!;
  expect(made).toMatchObject({ technique_attack_id: existing.technique, platform: "windows" });
  expect(sent[4]).toEqual({
    method: "PATCH",
    path: `/behaviors/${behaviorId}`,
    body: { add_procedures: [made.id] },
  });
  expect((await read()).procedures.map((one) => one.id)).toEqual([made.id]);
  // The list is the service's, the new one first; the panel names it.
  await expect(box.getByRole("listitem").locator("> span > span:first-child")).toHaveText(
    listed.map((one) => one.name),
  );
  await box.getByRole("button", { name: "Done" }).click();
  await expect(drawer).toContainText("Procedures: Task registered from an XML file");
});
