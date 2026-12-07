// An operator links behaviors of a linked report to a campaign and
// unlinks one, on the campaign's page, against the service itself.
import { available, linesWords, reportTitle } from "../../../src/campaigns/words";
import { expect, test } from "../../fixtures";
import { behaviors, button, card, dialog, picks, stats } from "../../support/campaignPage";
import { campaignOf, evidenceOf, openCampaign, seeded, writesOf } from "../campaigns";

test("an operator links two more behaviors of a report, in report order, and unlinks one that was linked", async ({
  page,
}) => {
  const { campaigns, reports } = seeded();
  const spring = campaigns.spring;
  const sent = writesOf(page);
  const before = await openCampaign(page, "operator", spring.id);
  const entry = before.linked.find((one) => one.report.id === reports["ransomware"]!.id)!;
  const evidence = await evidenceOf(page, entry.report.id);
  const offered = available(evidence.behaviors, entry);
  expect(offered.length).toBeGreaterThanOrEqual(2);
  const one = card(page, reportTitle(entry.report));

  await button(one, "Link more behaviors").click();
  const box = dialog(page, "Link behaviors");
  await expect(picks(box)).toHaveCount(offered.length);
  // Chosen last first: they are sent in the report's order.
  const first = offered[0]!;
  const last = offered[offered.length - 1]!;
  await picks(box).nth(offered.length - 1).click();
  await picks(box).nth(0).click();
  await button(box, "Link 2 behaviors").click();
  await expect(box).toBeHidden();
  expect(sent).toEqual([
    { method: "PUT", path: `/campaigns/${spring.id}/behaviors/${first.id}`, body: { linked: true } },
    { method: "PUT", path: `/campaigns/${spring.id}/behaviors/${last.id}`, body: { linked: true } },
  ]);
  let now = await campaignOf(page, spring.id);
  let linked = now.linked.find((some) => some.report.id === entry.report.id)!.behaviors;
  expect(linked.map((behavior) => behavior.id).sort()).toEqual(
    [...entry.behaviors.map((behavior) => behavior.id), first.id, last.id].sort(),
  );
  expect(linked.every((behavior) => !behavior.superseded)).toBe(true);
  // The rows are the service's, in its order, each with its lines.
  await expect(behaviors(one)).toHaveCount(linked.length);
  for (const [index, behavior] of linked.entries()) {
    await expect(behaviors(one).nth(index)).toContainText(behavior.statement);
    await expect(behaviors(one).nth(index)).toContainText(linesWords(behavior.sources));
  }
  await expect(stats(page).nth(1)).toHaveText(`Linked behaviors${now.behaviors}`);
  expect(now.behaviors).toBe(before.behaviors + 2);

  // One that was linked from the start is unlinked at once.
  const gone = entry.behaviors[0]!;
  await button(behaviors(one).filter({ hasText: gone.statement }), "Unlink").click();
  await expect(behaviors(one).filter({ hasText: gone.statement })).toHaveCount(0);
  expect(sent[2]).toEqual({
    method: "PUT",
    path: `/campaigns/${spring.id}/behaviors/${gone.id}`,
    body: { linked: false },
  });
  now = await campaignOf(page, spring.id);
  linked = now.linked.find((some) => some.report.id === entry.report.id)!.behaviors;
  expect(linked.map((behavior) => behavior.id)).not.toContain(gone.id);
  expect(now.behaviors).toBe(before.behaviors + 1);
  await expect(behaviors(one)).toHaveCount(linked.length);
  // The report itself stays linked, and the behavior is offered again.
  await button(one, "Link more behaviors").click();
  await expect(picks(box).filter({ hasText: gone.statement })).toHaveCount(1);
  expect(sent).toHaveLength(3);
});
