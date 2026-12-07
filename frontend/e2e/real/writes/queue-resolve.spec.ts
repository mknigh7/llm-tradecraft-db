// An operator resolves names to entities that exist, and rejects one, on
// the review queue, against the service itself.
import { expect, test } from "../../fixtures";
import {
  button,
  chipOf,
  chips,
  heading,
  lead,
  nameRow,
  nameRows,
  openQueue,
  others,
  seeded,
  writesOf,
  type Counts,
  type EntityDetail,
  type Mention,
} from "../intake";
import { ask } from "../stack";

test("an operator resolves a name to its candidate, another to an entity found by an alias, and rejects a third", async ({
  page,
}) => {
  const { mentions, entities, entity_notes } = seeded();
  const byText = (text: string) => mentions.unresolved.find((one) => one.text === text)!;
  const cobalt = byText("Cobalt-Strike");
  const moon = byText("SilentMoon");
  const dll = byText("comsvcs.dll");
  const sent = writesOf(page);
  await openQueue(page, "operator");
  await expect(nameRows(page)).toHaveCount(4);
  const before = await ask<Counts>(page, "operator", "/counts");

  // "Is Cobalt Strike": the candidate the service found.
  const first = nameRow(page, "Cobalt-Strike");
  await button(first, "Is Cobalt Strike").click();
  await expect(chipOf(first)).toHaveText("resolved to Cobalt Strike");
  expect(sent).toEqual([
    {
      method: "POST",
      path: `/mentions/${cobalt.id}/resolve`,
      query: {},
      body: { action: "resolve", entity_id: entities["cobalt_strike"]!.id },
      type: "application/json",
    },
  ]);
  let resolved = await ask<Mention[]>(page, "operator", `/mentions?status=resolved&report_id=${cobalt.report_id}`);
  expect(resolved.find((one) => one.id === cobalt.id)).toMatchObject({
    status: "resolved",
    entity: { id: entities["cobalt_strike"]!.id, name: "Cobalt Strike" },
    candidates: [],
  });
  // The report is linked to the entity, by this name, chosen by an operator.
  const entity = await ask<EntityDetail>(page, "operator", `/entities/malware/${entities["cobalt_strike"]!.id}`);
  const linked = entity.linked_reports.find((one) => one.id === cobalt.report_id)!;
  expect(linked.mentions).toContainEqual(
    expect.objectContaining({ id: cobalt.id, surface_text: "Cobalt-Strike", resolved_by: "operator" }),
  );

  // "Pick existing…": an actor found by an alias ATT&CK gives it.
  // No model answered and nothing looks like it: its choices open under it.
  const second = nameRow(page, "SilentMoon");
  await others(second);
  await button(second, "Pick existing…").click();
  const find = second.locator("input[role=combobox]");
  await find.pressSequentially("blizzard");
  const option = page.getByRole("option");
  await expect(option).toHaveText([`APT29actor · G0016 · alias "${entity_notes.attack_alias.alias}"`]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(chipOf(second)).toHaveText("resolved to APT29");
  expect(sent[1]).toEqual({
    method: "POST",
    path: `/mentions/${moon.id}/resolve`,
    query: {},
    body: { action: "resolve", entity_id: entities["apt29"]!.id },
    type: "application/json",
  });
  resolved = await ask<Mention[]>(page, "operator", `/mentions?status=resolved&report_id=${moon.report_id}`);
  expect(resolved.find((one) => one.id === moon.id)).toMatchObject({
    status: "resolved",
    entity: { id: entities["apt29"]!.id, name: "APT29" },
  });

  // "Reject": the name is no entity. A model suggested it, so it is on the row.
  const third = nameRow(page, "comsvcs.dll");
  await button(third, "Reject").click();
  await expect(chipOf(third)).toHaveText("rejected");
  expect(sent[2]).toEqual({
    method: "POST",
    path: `/mentions/${dll.id}/resolve`,
    query: {},
    body: { action: "reject" },
    type: "application/json",
  });
  const rejected = await ask<Mention[]>(page, "operator", `/mentions?status=rejected&report_id=${dll.report_id}`);
  expect(rejected.find((one) => one.id === dll.id)).toMatchObject({ status: "rejected", entity: null });

  // The numbers are the service's: three fewer names. The decided names stay on the page with their chips.
  const after = await ask<Counts>(page, "operator", "/counts");
  expect(after.unresolved_mentions).toBe(before.unresolved_mentions - 3);
  await expect(heading(page, "names")).toHaveText(`Names to resolve · ${after.unresolved_mentions}`);
  await expect(chips(page).nth(3)).toHaveText(`Names to resolve ${after.unresolved_mentions}`);
  const total =
    after.reports["awaiting_review"]! +
    after.reports["awaiting_figure_selection"]! +
    after.reports["failed"]! +
    after.unresolved_mentions;
  await expect(lead(page)).toContainText(`${total} items are waiting on you.`);
  await expect(nameRows(page)).toHaveCount(4);
  // Each decided name can be reopened; the one that waits has its choices.
  for (const row of [first, second, third]) await expect(row.locator("button")).toHaveText(["Reopen"]);
  await expect(nameRow(page, "Mimikatz").locator("button")).toHaveText(["Is Mimikatz, a tool", "Other…"]);
  const left = await ask<Mention[]>(page, "operator", "/mentions?status=unresolved");
  expect(left.map((one) => one.surface_text)).toEqual(["Mimikatz"]);
  expect(sent).toHaveLength(3);

  // A reload shows what the service has: the one name that is left.
  await page.reload();
  await expect(nameRows(page)).toHaveCount(1);
  await expect(nameRows(page)).toContainText("Mimikatz");
});
