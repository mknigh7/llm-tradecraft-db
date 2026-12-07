// A name that is taken, and a name decided elsewhere, on the review
// queue against the service itself: the service's conflict under the Name
// field, and beside the choices.
import { expect, test } from "../../fixtures";
import {
  button,
  chipOf,
  nameRow,
  nameRows,
  openQueue,
  others,
  seeded,
  writesOf,
  type Entity,
  type Mention,
} from "../intake";
import { ask, withKey } from "../stack";

test("a new entity under a name that is taken is the service's conflict under the Name field; a name decided in another tab is its conflict beside the choices", async ({
  page,
  context,
}) => {
  const { mentions, entities } = seeded();
  const byText = (text: string) => mentions.unresolved.find((one) => one.text === text)!;
  const cobalt = byText("Cobalt-Strike");
  const dll = byText("comsvcs.dll");
  const malware = await ask<Entity[]>(page, "operator", "/entities?kind=malware&limit=200");

  // A second tab on the queue, which will not know what the first decides.
  const other = await context.newPage();
  await withKey(other, "operator");
  await other.goto("/app/review");
  await expect(nameRows(other)).toHaveCount(4);

  const sent = writesOf(page);
  await openQueue(page, "operator");
  const row = nameRow(page, "Cobalt-Strike");
  await others(row);
  await button(row, "New malware").click();
  const group = row.locator('form[aria-label="Confirm"]');
  const name = group.locator("input");
  // The name of an entity that exists.
  await name.fill(entities["cobalt_strike"]!.name);
  await button(row, "Create malware").click();
  const clash = "A malware with that name or alias exists. Resolve the mention to it instead.";
  await expect(group.getByRole("alert")).toHaveText([clash]);
  await expect(name).toHaveAttribute("aria-invalid", "true");
  expect(await name.getAttribute("aria-describedby")).toBe(await group.getByRole("alert").getAttribute("id"));
  await expect(name).toHaveValue(entities["cobalt_strike"]!.name);
  expect(sent).toEqual([
    {
      method: "POST",
      path: `/mentions/${cobalt.id}/resolve`,
      query: {},
      body: { action: "create", name: entities["cobalt_strike"]!.name },
      type: "application/json",
    },
  ]);
  // Nothing was made, and the name still waits.
  expect((await ask<Entity[]>(page, "operator", "/entities?kind=malware&limit=200")).map((one) => one.id)).toEqual(
    malware.map((one) => one.id),
  );
  let waiting = await ask<Mention[]>(page, "operator", "/mentions?status=unresolved");
  expect(waiting.map((one) => one.id)).toContain(cobalt.id);
  await expect(chipOf(row)).toHaveCount(0);

  // A name the service refuses for its form: its words under the field as well.
  // (Too long a name: a control character would do as well, but Firefox takes one
  // out of a field as it is typed.)
  await name.fill("Cobalt Strike kit ".repeat(12));
  await button(row, "Create malware").click();
  await expect(group.getByRole("alert")).toHaveText(["String should have at most 200 characters"]);
  // Another name is taken.
  await name.fill("Cobalt Strike kit");
  await button(row, "Create malware").click();
  await expect(chipOf(row)).toHaveText("new malware created");
  expect(sent[2]!.body).toEqual({ action: "create", name: "Cobalt Strike kit" });
  const made = await ask<Entity[]>(page, "operator", "/entities?kind=malware&q=Cobalt Strike kit");
  expect(made).toHaveLength(1);
  expect(made[0]).toMatchObject({ name: "Cobalt Strike kit", source: "operator" });

  // The other tab still offers the name that was decided: the service's conflict
  // beside its choices, and once the names are read again the row has none left.
  const otherSent = writesOf(other);
  const stale = nameRow(other, "Cobalt-Strike");
  await button(stale, "Is Cobalt Strike").click();
  await expect(stale.locator("[role=alert]")).toHaveText("The mention is already resolved.");
  expect(otherSent).toEqual([
    {
      method: "POST",
      path: `/mentions/${cobalt.id}/resolve`,
      query: {},
      body: { action: "resolve", entity_id: entities["cobalt_strike"]!.id },
      type: "application/json",
    },
  ]);
  await expect(stale.locator("button")).toHaveCount(0);
  await expect(chipOf(stale)).toHaveCount(0);
  // The name is still resolved to the entity the first tab made, not to the candidate.
  const resolved = await ask<Mention[]>(page, "operator", `/mentions?status=resolved&report_id=${cobalt.report_id}`);
  expect(resolved.find((one) => one.id === cobalt.id)!.entity).toEqual({
    id: made[0]!.id,
    name: "Cobalt Strike kit",
    kind: "malware",
  });
  // The other names of that tab are as they were, and can be decided.
  await button(nameRow(other, "comsvcs.dll"), "Reject").click();
  await expect(chipOf(nameRow(other, "comsvcs.dll"))).toHaveText("rejected");
  waiting = await ask<Mention[]>(page, "operator", "/mentions?status=unresolved");
  expect(waiting.map((one) => one.id)).not.toContain(dll.id);
  expect(otherSent).toHaveLength(2);
});
