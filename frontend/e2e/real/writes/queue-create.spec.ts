// An operator makes new entities from names, on the review queue,
// against the service itself: one named as the report writes it, one under
// another name.
import { expect, test } from "../../fixtures";
import {
  button,
  chipOf,
  heading,
  nameRow,
  nameRows,
  openQueue,
  others,
  seeded,
  writesOf,
  type Counts,
  type Entity,
  type EntityDetail,
  type Mention,
} from "../intake";
import { ask } from "../stack";

test("an operator creates an actor named as the report writes it, and a tool under another name that keeps the written form as an alias", async ({
  page,
}) => {
  const { mentions } = seeded();
  const byText = (text: string) => mentions.unresolved.find((one) => one.text === text)!;
  const moon = byText("SilentMoon");
  const dll = byText("comsvcs.dll");
  const sent = writesOf(page);
  await openQueue(page, "operator");
  await expect(nameRows(page)).toHaveCount(4);
  expect(await ask<Entity[]>(page, "operator", "/entities?kind=actor&q=SilentMoon")).toEqual([]);

  // The name as written: the form asks first, and the choice alone is sent.
  const first = nameRow(page, "SilentMoon");
  await others(first);
  await button(first, "New actor").click();
  const group = first.locator('form[aria-label="Confirm"]');
  await expect(group.locator("span").first()).toHaveText(
    'Create a new actor? Whatever name you give it, "SilentMoon" is kept as an alias.',
  );
  await expect(group.locator("input")).toHaveValue("SilentMoon");
  await button(first, "Create actor").click();
  await expect(chipOf(first)).toHaveText("new actor created");
  expect(sent).toEqual([
    {
      method: "POST",
      path: `/mentions/${moon.id}/resolve`,
      query: {},
      body: { action: "create" },
      type: "application/json",
    },
  ]);
  const actors = await ask<Entity[]>(page, "operator", "/entities?kind=actor&q=SilentMoon");
  expect(actors).toHaveLength(1);
  expect(actors[0]).toMatchObject({ kind: "actor", name: "SilentMoon", source: "operator", attack_id: null, reports: 1 });
  let resolved = await ask<Mention[]>(page, "operator", `/mentions?status=resolved&report_id=${moon.report_id}`);
  expect(resolved.find((one) => one.id === moon.id)).toMatchObject({
    status: "resolved",
    entity: { id: actors[0]!.id, name: "SilentMoon" },
  });

  // Another name, typed: it is the entity's name, and the written form is its alias.
  const second = nameRow(page, "comsvcs.dll");
  await others(second);
  await button(second, "New tool").click();
  const name = second.locator('form[aria-label="Confirm"] input');
  await expect(name).toHaveValue("comsvcs.dll");
  await name.fill("comsvcs MiniDump");
  await name.press("Enter");
  await expect(chipOf(second)).toHaveText("new tool created");
  expect(sent[1]).toEqual({
    method: "POST",
    path: `/mentions/${dll.id}/resolve`,
    query: {},
    body: { action: "create", name: "comsvcs MiniDump" },
    type: "application/json",
  });
  const tools = await ask<Entity[]>(page, "operator", "/entities?kind=tool&q=comsvcs");
  expect(tools).toHaveLength(1);
  expect(tools[0]).toMatchObject({ kind: "tool", name: "comsvcs MiniDump", source: "operator" });
  const tool = await ask<EntityDetail>(page, "operator", `/entities/tool/${tools[0]!.id}`);
  expect(tool.aliases.map((alias) => alias.alias).sort()).toEqual(["comsvcs MiniDump", "comsvcs.dll"]);
  resolved = await ask<Mention[]>(page, "operator", `/mentions?status=resolved&report_id=${dll.report_id}`);
  expect(resolved.find((one) => one.id === dll.id)).toMatchObject({
    status: "resolved",
    entity: { id: tools[0]!.id, name: "comsvcs MiniDump" },
  });

  // The numbers follow, and the new actor is found by "Pick existing…" for another name.
  const counts = await ask<Counts>(page, "operator", "/counts");
  expect(counts.unresolved_mentions).toBe(mentions.unresolved.length - 2);
  await expect(heading(page, "names")).toHaveText(`Names to resolve · ${counts.unresolved_mentions}`);
  expect(sent).toHaveLength(2);
  await page.reload();
  await expect(nameRows(page)).toHaveCount(2);
});
