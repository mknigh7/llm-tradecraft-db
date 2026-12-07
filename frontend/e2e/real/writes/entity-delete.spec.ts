// An operator deletes an entity that was made here, on Entities, against
// the service itself (design 6.13, "Undo"): the request
// with what becomes of its names, what the service has afterwards, and
// that an entity ATT&CK lists is not offered for it and is refused.
// The entity deleted is made in the test, from a waiting name: the seed
// has none that a model made.
import { deletedWords, deleteTitle } from "../../../src/entities/words";
import { expect, test } from "../../fixtures";
import {
  button,
  deleteButton,
  entityName,
  notices,
  rows,
  source,
} from "../../support/entitiesPage";
import { entitiesOf, entityOf, KINDS, openEntities, seeded, type EntityListed } from "../entities";
import { answerOf, seeded as queued, writesOf, type Counts, type Mention } from "../intake";
import { ask, send } from "../stack";

type Decided = Mention & { entity: { id: number; name: string } };

/** Makes an entity of a waiting name, as the review queue does. */
async function make(page: Parameters<typeof send>[0], mentionId: number): Promise<Decided> {
  const answer = await send(page, "operator", "POST", `/mentions/${mentionId}/resolve`, { action: "create" });
  expect(answer.status()).toBe(200);
  return (await answer.json()) as Decided;
}

test("an operator deletes an entity made here, twice: its name decided again, which then waits; and its name rejected and remembered", async ({
  page,
}) => {
  const moon = queued().mentions.unresolved.find((one) => one.text === "SilentMoon")!;
  const before = await ask<Counts>(page, "operator", "/counts");
  // The seed has no entity a model made; an operator's is deleted the same way.
  for (const kind of KINDS) {
    expect(await ask<EntityListed[]>(page, "operator", `/entities?kind=${kind}&source=model`)).toEqual([]);
  }
  const made = await make(page, moon.id);
  const path = `/entities/actor/${made.entity.id}`;
  const listed = await ask<EntityListed[]>(page, "operator", "/entities?kind=actor&source=operator&limit=200");
  expect(listed.map((one) => one.id)).toContain(made.entity.id);
  expect(listed.every((one) => one.source === "operator")).toBe(true);

  const sent = writesOf(page);
  await openEntities(page, "operator", `/app${path}?source=operator`);
  // The list beside it is the service's, of that source alone.
  await expect(source(page, "Operator")).toHaveAttribute("aria-pressed", "true");
  await expect(rows(page)).toHaveCount(listed.length);
  await expect(entityName(page)).toHaveText("SilentMoon");

  await deleteButton(page).click();
  const box = page.getByRole("dialog", { name: deleteTitle("actor") });
  await expect(box.getByRole("radio")).toHaveCount(2);
  await button(box, "Delete").click();
  await expect(box.locator("span[role=alert]")).toHaveText("Choose what becomes of its names first.");
  expect(sent).toEqual([]);
  await box.getByRole("radio", { name: "Decide its names again" }).check();
  await button(box, "Delete").click();
  await expect(box).toHaveCount(0);
  expect(sent).toEqual([
    { method: "DELETE", path, query: { mentions: "reopen" }, body: null, type: null },
  ]);

  // The service no longer has it, and the page says what the service answered.
  expect((await answerOf(page, "operator", "GET", path)).status).toBe(404);
  await expect(notices(page)).toHaveText([deletedWords("SilentMoon", "again", { mentions: 1, remembered: 0 })]);
  const after = await ask<EntityListed[]>(page, "operator", "/entities?kind=actor&source=operator&limit=200");
  expect(after.map((one) => one.id)).not.toContain(made.entity.id);
  await expect(rows(page)).toHaveCount(after.length);
  expect(await entitiesOf(page, "actor", "SilentMoon")).toEqual([]);
  // Its name waits again, as a new name does: not as one an operator reopened.
  let waiting = await ask<Mention[]>(page, "operator", "/mentions?status=unresolved&limit=200");
  expect(waiting.find((one) => one.id === moon.id)).toMatchObject({
    status: "unresolved",
    entity: null,
    decided_by: null,
    reopened_at: null,
  });
  expect((await ask<Counts>(page, "operator", "/counts")).unresolved_mentions).toBe(before.unresolved_mentions);
  expect(await ask<unknown[]>(page, "operator", "/rejected-names")).toEqual([]);

  // Made again, and deleted as no actor at all: the name is rejected and remembered.
  const again = await make(page, moon.id);
  expect(again.entity.id).not.toBe(made.entity.id);
  const second = `/entities/actor/${again.entity.id}`;
  await page.goto(`/app${second}`);
  await expect(entityName(page)).toHaveText("SilentMoon");
  await deleteButton(page).click();
  await box.getByRole("radio", { name: "It is not an actor: reject its names" }).check();
  await button(box, "Delete").click();
  await expect(box).toHaveCount(0);
  expect(sent[1]).toEqual({
    method: "DELETE",
    path: second,
    query: { mentions: "reject", remember: "true" },
    body: null,
    type: null,
  });
  await expect(notices(page)).toHaveText([deletedWords("SilentMoon", "reject", { mentions: 1, remembered: 1 })]);
  expect((await answerOf(page, "operator", "GET", second)).status).toBe(404);
  const rejected = await ask<Mention[]>(page, "operator", `/mentions?status=rejected&report_id=${moon.report_id}`);
  expect(rejected.find((one) => one.id === moon.id)).toMatchObject({ status: "rejected", entity: null });
  const remembered = await ask<{ kind: string; name: string }[]>(page, "operator", "/rejected-names");
  expect(remembered.map((one) => [one.kind, one.name])).toEqual([["actor", "SilentMoon"]]);
  waiting = await ask<Mention[]>(page, "operator", "/mentions?status=unresolved&limit=200");
  expect(waiting.map((one) => one.id)).not.toContain(moon.id);
  expect((await ask<Counts>(page, "operator", "/counts")).unresolved_mentions).toBe(before.unresolved_mentions - 1);
  expect(sent).toHaveLength(2);
});

test("an entity ATT&CK lists has no 'Delete', and the service refuses to delete it; so it does for a reader", async ({
  page,
}) => {
  const { entities } = seeded();
  const apt = entities["apt29"]!;
  await openEntities(page, "operator", `/app/entities/actor/${apt.id}`);
  await expect(entityName(page)).toHaveText(apt.name);
  await expect(deleteButton(page)).toHaveCount(0);
  const refused = await send(page, "operator", "DELETE", `/entities/actor/${apt.id}?mentions=reopen`);
  expect(refused.status()).toBe(409);
  expect(((await refused.json()) as { error: { message: string } }).error.message).toBe(
    "ATT&CK lists this entity. It cannot be deleted.",
  );

  const ours = Object.values(entities).find((one) => one.source !== "attack")!;
  for (const role of ["reader", "submitter"] as const) {
    const answer = await send(page, role, "DELETE", `/entities/${ours.kind}/${ours.id}?mentions=reopen`);
    expect(answer.status()).toBe(403);
  }
  expect((await entityOf(page, ours.kind, ours.id)).id).toBe(ours.id);
  // A reader sees the entity and no "Delete".
  await openEntities(page, "reader", `/app/entities/${ours.kind}/${ours.id}`);
  await expect(entityName(page)).toHaveText(ours.name);
  await expect(deleteButton(page)).toHaveCount(0);
});
