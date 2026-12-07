// An operator edits a tool's kind and notes, and an actor's notes, on
// Entities, against the service itself.
import { toolKindWord } from "../../../src/entities/words";
import { expect, test } from "../../fixtures";
import { button, dialog, editButton, entityName, notesSection } from "../../support/entitiesPage";
import { entityOf, messageOf, openEntities, seeded, tell, writesOf } from "../entities";

test("an operator sets a tool's kind and notes, changes and clears them, and writes an actor's notes; the service has each as sent", async ({
  page,
}) => {
  const { entities } = seeded();
  const tool = entities["psexec"]!;
  const path = `/entities/tool/${tool.id}`;
  const sent = writesOf(page);
  await openEntities(page, "operator", `/app/entities/tool/${tool.id}`);
  const before = await entityOf(page, "tool", tool.id);
  await expect(notesSection(page).locator("div > span").nth(1)).toHaveText(toolKindWord(before.tool_kind));

  await editButton(page).click();
  const box = dialog(page, "Edit tool kind and notes");
  await expect(box.locator("select")).toHaveValue(before.tool_kind ?? "");
  await expect(box.locator("textarea")).toHaveValue(before.reproducibility_notes ?? "");
  await box.locator("select").selectOption("commercial");
  await box.locator("textarea").fill("Free to use inside our own network.\nNot to be copied to a client's hosts.");
  await button(box, "Save").click();
  await expect(box).toBeHidden();
  expect(sent).toEqual([
    {
      method: "PATCH",
      path,
      body: {
        tool_kind: "commercial",
        reproducibility_notes: "Free to use inside our own network.\nNot to be copied to a client's hosts.",
      },
    },
  ]);
  let now = await entityOf(page, "tool", tool.id);
  expect(now.tool_kind).toBe("commercial");
  expect(now.reproducibility_notes).toBe(
    "Free to use inside our own network.\nNot to be copied to a client's hosts.",
  );
  // Nothing else of the entity changed.
  expect({ ...now, tool_kind: null, reproducibility_notes: null }).toEqual({
    ...before,
    tool_kind: null,
    reproducibility_notes: null,
  });
  await expect(notesSection(page).locator("div > span").nth(1)).toHaveText("commercial");
  await expect(notesSection(page).locator("p")).toHaveText(
    "Reproducibility notes · Free to use inside our own network.\nNot to be copied to a client's hosts.",
  );

  // The page reloaded has it; then both are cleared.
  await page.reload();
  await expect(entityName(page)).toHaveText(tool.name);
  await editButton(page).click();
  await expect(box.locator("select")).toHaveValue("commercial");
  await box.locator("select").selectOption("");
  await box.locator("textarea").fill("");
  await button(box, "Save").click();
  await expect(box).toBeHidden();
  expect(sent[1]).toEqual({ method: "PATCH", path, body: { tool_kind: null, reproducibility_notes: null } });
  now = await entityOf(page, "tool", tool.id);
  expect(now.tool_kind).toBeNull();
  expect(now.reproducibility_notes).toBeNull();
  await expect(notesSection(page).locator("div > span").nth(1)).toHaveText("not set");
  await expect(notesSection(page).locator("p")).toHaveText("Reproducibility notes · None written yet.");

  // An actor: the notes alone, since the service refuses a kind on one.
  const actor = entities["storm_1567"]!;
  const refused = await tell(page, "operator", "PATCH", `/entities/actor/${actor.id}`, { tool_kind: "custom" });
  expect(refused.status).toBe(422);
  expect(messageOf(refused.json)).toBe("Only a tool has a tool kind.");
  await page.goto(`/app/entities/actor/${actor.id}`);
  await editButton(page).click();
  const notes = dialog(page, "Edit notes");
  await expect(notes.locator("select")).toHaveCount(0);
  await notes.locator("textarea").fill("Our own name for the group. Emulate with care.");
  await button(notes, "Save").click();
  await expect(notes).toBeHidden();
  expect(sent[2]).toEqual({
    method: "PATCH",
    path: `/entities/actor/${actor.id}`,
    body: { reproducibility_notes: "Our own name for the group. Emulate with care." },
  });
  const ours = await entityOf(page, "actor", actor.id);
  expect(ours.reproducibility_notes).toBe("Our own name for the group. Emulate with care.");
  expect(ours.tool_kind).toBeNull();
  await expect(notesSection(page)).toHaveText(
    "NotesEditReproducibility notes · Our own name for the group. Emulate with care.",
  );

  // The service refuses a reader and a submitter the same request.
  for (const role of ["reader", "submitter"] as const) {
    const answer = await tell(page, role, "PATCH", path, { reproducibility_notes: `A ${role}'s notes` });
    expect(answer.status).toBe(403);
  }
  expect((await entityOf(page, "tool", tool.id)).reproducibility_notes).toBeNull();
  expect(sent).toHaveLength(3);
});
