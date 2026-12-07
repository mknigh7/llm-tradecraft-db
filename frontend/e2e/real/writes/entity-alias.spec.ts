// An operator adds a name to an entity on Entities, against the service
// itself: a new alias, and a name the entity has from ATT&CK, which becomes
// the operator's.
import { expect, test } from "../../fixtures";
import { addButton, aliases, aliasField, aliasSection, entityName } from "../../support/entitiesPage";
import { entitiesOf, entityOf, openEntities, seeded, tell, writesOf } from "../entities";

test("an operator adds an alias, which the service then has as the operator's; a name from ATT&CK becomes the operator's; a search finds the entity by the new name", async ({
  page,
}) => {
  const { entities, entity_notes } = seeded();
  const apt = entities["apt29"]!;
  const path = `/entities/actor/${apt.id}`;
  const sent = writesOf(page);
  await openEntities(page, "operator", `/app/entities/actor/${apt.id}`);
  const before = await entityOf(page, "actor", apt.id);
  await expect(aliases(page)).toHaveCount(before.aliases.length);

  await aliasField(page).fill("  Cozy Duke ");
  await addButton(page).click();
  await expect(aliasField(page)).toHaveValue("");
  expect(sent).toEqual([{ method: "POST", path: `${path}/aliases`, body: { alias: "Cozy Duke" } }]);
  let now = await entityOf(page, "actor", apt.id);
  expect(now.aliases).toHaveLength(before.aliases.length + 1);
  expect(now.aliases.find((one) => one.alias === "Cozy Duke")).toMatchObject({ source: "operator" });
  // The page shows the names as the service has them, in its order.
  await expect(aliases(page)).toHaveText(
    now.aliases.map((one) => `${one.alias}${one.source === "attack" ? "ATT&CK" : "operator"}`),
  );
  await expect(aliasSection(page).locator("h3")).toHaveText(`Names and aliases · ${now.aliases.length}`);
  await expect(aliasSection(page).locator("[role=alert]")).toHaveCount(0);

  // A name it has from ATT&CK, in another case: accepted without a
  // message, and the service makes it the operator's.
  const held = entity_notes.attack_alias.alias;
  expect(before.aliases.find((one) => one.alias === held)).toMatchObject({ source: "attack" });
  await aliasField(page).fill(held.toUpperCase());
  await aliasField(page).press("Enter");
  await expect(aliasField(page)).toHaveValue("");
  expect(sent[1]).toEqual({ method: "POST", path: `${path}/aliases`, body: { alias: held.toUpperCase() } });
  now = await entityOf(page, "actor", apt.id);
  expect(now.aliases).toHaveLength(before.aliases.length + 1);
  expect(now.aliases.find((one) => one.alias === held)).toMatchObject({ source: "operator" });
  await expect(aliases(page).filter({ hasText: held })).toHaveText(`${held}operator`);
  await expect(aliasSection(page).locator("[role=alert]")).toHaveCount(0);

  // The page reloaded shows the same, and a search finds the actor by the new name.
  await page.reload();
  await expect(entityName(page)).toHaveText(apt.name);
  await expect(aliases(page)).toHaveCount(now.aliases.length);
  const found = await entitiesOf(page, "actor", "cozy duke");
  expect(found.map((one) => [one.id, one.matched_alias])).toEqual([[apt.id, "Cozy Duke"]]);
  await page.goto("/app/entities?q=cozy+duke");
  await expect(page.locator('main section[aria-labelledby="en-list"] a')).toHaveText([/also Cozy Duke/]);

  // The service refuses a reader and a submitter the same request.
  for (const role of ["reader", "submitter"] as const) {
    const answer = await tell(page, role, "POST", `${path}/aliases`, { alias: `A ${role}'s name` });
    expect(answer.status).toBe(403);
  }
  expect((await entityOf(page, "actor", apt.id)).aliases).toHaveLength(now.aliases.length);
  expect(sent).toHaveLength(2);
});
