// What undoes and what remembers on the review queue, against the
// service itself (design 6.13, "The pages"): "Never a …",
// "Reopen" on a name decided on the page, and "Reopen" on a name a model
// decided, which then waits in its place and is decided there.
import { DECIDED_NOTE } from "../../../src/review/queue";
import { expect, test } from "../../fixtures";
import {
  answerOf,
  button,
  chipOf,
  chips,
  heading,
  nameRow,
  nameRows,
  openQueue,
  others,
  seeded,
  writesOf,
  type Counts,
  type Mention,
} from "../intake";
import { ask } from "../stack";

type Listed = { id: number; kind: string; name: string };

test("'Never a tool' rejects a name and remembers it; 'Reopen' puts the name back to waiting, for an operator alone to decide", async ({
  page,
}) => {
  const { mentions } = seeded();
  const dll = mentions.unresolved.find((one) => one.text === "comsvcs.dll")!;
  const sent = writesOf(page);
  await openQueue(page, "operator");
  const before = await ask<Counts>(page, "operator", "/counts");
  expect(await ask<Listed[]>(page, "operator", "/rejected-names")).toEqual([]);

  // A model suggested rejecting it; "Never a tool" is with the other choices.
  const row = nameRow(page, "comsvcs.dll");
  await expect(row.locator("button")).toHaveText(["Reject", "Other…"]);
  await others(row);
  await expect(row.getByRole("group", { name: "It is not an entity" }).locator("button")).toHaveText([
    "Never a tool",
  ]);
  await button(row, "Never a tool").click();
  await expect(chipOf(row)).toHaveText("rejected, and remembered");
  expect(sent).toEqual([
    {
      method: "POST",
      path: `/mentions/${dll.id}/resolve`,
      query: {},
      body: { action: "reject", remember: true },
      type: "application/json",
    },
  ]);
  // The service has the name rejected, and on its list under the kind.
  let rejected = await ask<Mention[]>(page, "operator", `/mentions?status=rejected&report_id=${dll.report_id}`);
  expect(rejected.find((one) => one.id === dll.id)).toMatchObject({
    status: "rejected",
    decided_by: "operator",
    entity: null,
  });
  const listed = await ask<Listed[]>(page, "operator", "/rejected-names");
  expect(listed.map((one) => [one.kind, one.name])).toEqual([["tool", "comsvcs.dll"]]);
  let counts = await ask<Counts>(page, "operator", "/counts");
  expect(counts.unresolved_mentions).toBe(before.unresolved_mentions - 1);
  await expect(heading(page, "names")).toHaveText(`Names to resolve · ${counts.unresolved_mentions}`);

  // "Reopen": the name waits again, in its place, and says so.
  await expect(row.locator("button")).toHaveText(["Reopen"]);
  await button(row, "Reopen").click();
  await expect(chipOf(row)).toHaveCount(0);
  await expect(row.locator("div[tabindex]")).toContainText(/ · reopened \d{4}-\d{2}-\d{2}$/);
  expect(sent[1]).toEqual({
    method: "POST",
    path: `/mentions/${dll.id}/reopen`,
    query: {},
    body: null,
    type: null,
  });
  const waiting = await ask<Mention[]>(page, "operator", "/mentions?status=unresolved");
  const again = waiting.find((one) => one.id === dll.id)!;
  expect(again).toMatchObject({ status: "unresolved", decided_by: null, entity: null });
  expect(again.reopened_at).not.toBeNull();
  // The list still has the name, and the name waits all the same: what an
  // operator reopened, no rule decides.
  expect(await ask<Listed[]>(page, "operator", "/rejected-names")).toHaveLength(1);
  counts = await ask<Counts>(page, "operator", "/counts");
  expect(counts.unresolved_mentions).toBe(before.unresolved_mentions);
  await expect(heading(page, "names")).toHaveText(`Names to resolve · ${counts.unresolved_mentions}`);
  // The model's answer was not applied, so it is still what the row suggests.
  await expect(row.locator("button")).toHaveText(["Reject", "Other…"]);

  // Decided again, by an operator.
  await button(row, "Reject").click();
  await expect(chipOf(row)).toHaveText("rejected");
  expect(sent[2]!.body).toEqual({ action: "reject" });
  rejected = await ask<Mention[]>(page, "operator", `/mentions?status=rejected&report_id=${dll.report_id}`);
  expect(rejected.find((one) => one.id === dll.id)).toMatchObject({ status: "rejected", decided_by: "operator" });
  expect(sent).toHaveLength(3);

  // The service refuses a reader and a submitter the reopening.
  for (const role of ["reader", "submitter"] as const) {
    const answer = await answerOf(page, role, "POST", `/mentions/${dll.id}/reopen`);
    expect(answer.status).toBe(403);
  }
});

test("a name a model rejected is reopened under 'Decided by a model': it waits there in its place, and an operator decides it", async ({
  page,
}) => {
  const sent = writesOf(page);
  await openQueue(page, "operator");
  const before = await ask<Counts>(page, "operator", "/counts");
  const decided = await ask<Mention[]>(page, "operator", "/mentions?decided_by=model");
  expect(decided.map((one) => one.surface_text)).toEqual(["PSEXESVC"]);
  const one = decided[0]!;

  await chips(page).last().click();
  await expect(page).toHaveURL(/\/app\/review\?show=decided$/);
  await expect(page.locator("#queue-decided + span")).toHaveText(DECIDED_NOTE);
  const row = nameRow(page, "PSEXESVC", "decided");
  await expect(row).toContainText("Model: rejected");
  await button(row, "Reopen").click();

  // It waits, where it was: what the model had decided, and every choice
  // to open, none of them put forward.
  await expect(row.locator("button")).toHaveText(["Choose…"]);
  await expect(row).toContainText("A model had decided: not an entity");
  await expect(row.locator("div[tabindex]")).toContainText(/ · reopened \d{4}-\d{2}-\d{2}$/);
  expect(sent).toEqual([
    { method: "POST", path: `/mentions/${one.id}/reopen`, query: {}, body: null, type: null },
  ]);
  const waiting = await ask<Mention[]>(page, "operator", "/mentions?status=unresolved");
  const again = waiting.find((each) => each.id === one.id)!;
  expect(again).toMatchObject({
    status: "unresolved",
    decided_by: null,
    suggestion: { decision: "not_an_entity", applied: true },
  });
  expect(again.reopened_at).not.toBeNull();
  // The service no longer lists it as a model's decision; the page keeps its row.
  expect(await ask<Mention[]>(page, "operator", "/mentions?decided_by=model")).toEqual([]);
  await expect(nameRows(page, "decided")).toHaveCount(1);
  let counts = await ask<Counts>(page, "operator", "/counts");
  expect(counts.unresolved_mentions).toBe(before.unresolved_mentions + 1);
  await expect(chips(page).nth(3)).toHaveText(`Names to resolve ${counts.unresolved_mentions}`);

  // Decided there, as a tool this time.
  await others(row);
  await button(row, "New tool").click();
  await button(row, "Create tool").click();
  await expect(chipOf(row)).toHaveText("new tool created");
  expect(sent[1]).toEqual({
    method: "POST",
    path: `/mentions/${one.id}/resolve`,
    query: {},
    body: { action: "create" },
    type: "application/json",
  });
  const resolved = await ask<Mention[]>(page, "operator", `/mentions?status=resolved&report_id=${one.report.id}`);
  expect(resolved.find((each) => each.id === one.id)).toMatchObject({
    status: "resolved",
    decided_by: "operator",
    entity: { name: "PSEXESVC", kind: "tool" },
  });
  counts = await ask<Counts>(page, "operator", "/counts");
  expect(counts.unresolved_mentions).toBe(before.unresolved_mentions);
  expect(sent).toHaveLength(2);

  // Among the names to resolve it is not listed any more; a reload of the
  // decided names shows none.
  await page.reload();
  await expect(nameRows(page, "decided")).toHaveCount(0);
  await expect(page.locator('main section[aria-labelledby="queue-decided"]')).toContainText(
    "No name was decided by a model.",
  );
});
