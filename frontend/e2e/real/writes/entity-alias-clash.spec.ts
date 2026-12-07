// The alias clash against the service itself: a name another entity of the
// kind holds is the service's conflict, shown in its words under the alias
// field; the same name is free for another kind.
import { expect, test } from "../../fixtures";
import { addButton, aliases, aliasField, aliasSection } from "../../support/entitiesPage";
import { entityOf, messageOf, openEntities, seeded, tell, writesOf } from "../entities";

test("a name another actor holds is refused under the alias field in the service's words, whatever its case; the same name is accepted for a tool", async ({
  page,
}) => {
  const { entities, entity_notes } = seeded();
  const storm = entities["storm_1567"]!;
  const path = `/entities/actor/${storm.id}/aliases`;
  // An alias of APT29, in another case.
  const taken = entity_notes.attack_alias.alias.toLowerCase();
  const refused = await tell(page, "operator", "POST", path, { alias: taken });
  expect(refused.status).toBe(409);
  expect(refused.json).toMatchObject({ error: { code: "conflict", fields: [{ field: "body.alias" }] } });

  const sent = writesOf(page);
  await openEntities(page, "operator", `/app/entities/actor/${storm.id}`);
  const before = await entityOf(page, "actor", storm.id);
  await aliasField(page).fill(taken);
  await addButton(page).click();
  const alert = aliasSection(page).locator("[role=alert]");
  await expect(alert).toHaveText(messageOf(refused.json));
  await expect(alert).toHaveAttribute("id", "en-alias-error");
  await expect(aliasField(page)).toHaveAttribute("aria-invalid", "true");
  await expect(aliasField(page)).toHaveValue(taken);
  expect(sent).toEqual([{ method: "POST", path, body: { alias: taken } }]);
  // Nothing was stored, and the page shows what the service has.
  expect((await entityOf(page, "actor", storm.id)).aliases).toEqual(before.aliases);
  await expect(aliases(page)).toHaveCount(before.aliases.length);

  // The name of another actor itself is refused the same way.
  await aliasField(page).fill(entities["scattered_spider"]!.name);
  await expect(alert).toHaveCount(0);
  await addButton(page).click();
  await expect(alert).toHaveText(messageOf(refused.json));
  expect(sent).toHaveLength(2);

  // A name is held within a kind: a tool may take the actor's alias.
  const tool = entities["rclone"]!;
  await page.goto(`/app/entities/tool/${tool.id}`);
  await expect(aliases(page).first()).toBeVisible();
  await aliasField(page).fill(taken);
  await addButton(page).click();
  await expect(aliasField(page)).toHaveValue("");
  await expect(aliasSection(page).locator("[role=alert]")).toHaveCount(0);
  expect(sent[2]).toEqual({ method: "POST", path: `/entities/tool/${tool.id}/aliases`, body: { alias: taken } });
  const now = await entityOf(page, "tool", tool.id);
  expect(now.aliases.map((one) => one.alias)).toContain(taken);
  await expect(aliases(page)).toHaveCount(now.aliases.length);
});
