// An operator replaces a superseded behavior link with a behavior of the
// report's published evidence, against the service itself. The seed has one
// such link: the spring campaign's link to the first reading of a report
// that was extracted again.
import { available, reportTitle } from "../../../src/campaigns/words";
import { expect, test } from "../../fixtures";
import {
  behaviors,
  button,
  card,
  dialog,
  picks,
  stats,
  supersededNotice,
} from "../../support/campaignPage";
import { campaignOf, evidenceOf, openCampaign, seeded, writesOf } from "../campaigns";

test("an operator replaces the superseded link: the new behavior is linked, then the old one unlinked, and the campaign has no superseded link left", async ({
  page,
}) => {
  const { campaigns } = seeded();
  const spring = campaigns.spring;
  const sent = writesOf(page);
  const before = await openCampaign(page, "operator", spring.id);
  const entry = before.linked.find((one) => one.behaviors.some((behavior) => behavior.superseded))!;
  const old = entry.behaviors.find((behavior) => behavior.superseded)!;
  expect(old.id).toBe(spring.superseded_behavior_id);
  const evidence = await evidenceOf(page, entry.report.id);
  // The superseded behavior is not of the published evidence, so the service would not link it.
  expect(evidence.behaviors.map((behavior) => behavior.id)).not.toContain(old.id);
  const offered = available(evidence.behaviors, entry);
  expect(offered.length).toBeGreaterThan(0);
  const one = card(page, reportTitle(entry.report));
  const row = behaviors(one).filter({ hasText: "superseded" });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(old.statement);
  await expect(supersededNotice(page)).toContainText("1 linked behavior is superseded.");

  await button(row, "Choose replacement").click();
  const box = dialog(page, "Choose a replacement");
  await expect(box.locator("> div").nth(1)).toContainText(old.statement);
  await expect(picks(box)).toHaveCount(offered.length);
  const chosen = offered[0]!;
  await picks(box).first().click();
  await button(box, "Replace link").click();
  await expect(box).toBeHidden();
  expect(sent).toEqual([
    { method: "PUT", path: `/campaigns/${spring.id}/behaviors/${chosen.id}`, body: { linked: true } },
    { method: "PUT", path: `/campaigns/${spring.id}/behaviors/${old.id}`, body: { linked: false } },
  ]);
  const after = await campaignOf(page, spring.id);
  const linked = after.linked.find((some) => some.report.id === entry.report.id)!.behaviors;
  expect(linked.map((behavior) => behavior.id)).toContain(chosen.id);
  expect(linked.map((behavior) => behavior.id)).not.toContain(old.id);
  expect(linked.some((behavior) => behavior.superseded)).toBe(false);
  expect(after.behaviors).toBe(before.behaviors);
  await expect(behaviors(one)).toHaveCount(linked.length);
  await expect(behaviors(one).filter({ hasText: "superseded" })).toHaveCount(0);
  await expect(behaviors(one).filter({ hasText: chosen.statement })).toHaveCount(1);
  await expect(supersededNotice(page)).toHaveCount(0);
  await expect(stats(page).nth(2)).toHaveText("Superseded links0");
  // The briefs already drafted are as they were.
  expect(after.briefs).toBe(before.briefs);
});
