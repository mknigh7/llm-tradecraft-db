// An operator unlinks a report that has behaviors linked from a campaign,
// on the campaign's page, against the service itself: the behavior links go
// with the report.
import { reportTitle } from "../../../src/campaigns/words";
import { expect, test } from "../../fixtures";
import {
  behaviors,
  button,
  card,
  cards,
  dialog,
  linkedSection,
  picks,
  stats,
} from "../../support/campaignPage";
import { campaignOf, openCampaign, seeded, writesOf } from "../campaigns";

test("an operator unlinks a report from a campaign: the question says how many behavior links go, and the service drops them with it", async ({
  page,
}) => {
  const { campaigns, reports } = seeded();
  const spring = campaigns.spring;
  const sent = writesOf(page);
  const before = await openCampaign(page, "operator", spring.id);
  const ransomware = before.linked.find((entry) => entry.report.id === reports["ransomware"]!.id)!;
  expect(ransomware.behaviors.length).toBeGreaterThan(1);
  const one = card(page, reportTitle(ransomware.report));
  await expect(behaviors(one)).toHaveCount(ransomware.behaviors.length);

  await button(one, "Unlink report and its behaviors").click();
  const ask = dialog(page, "Unlink this report?");
  await expect(ask.locator("p")).toHaveText([
    `${reportTitle(ransomware.report)} and its ${ransomware.behaviors.length} behavior links will be removed from this campaign.`,
    "Brief versions already drafted keep their content.",
  ]);
  expect(sent).toEqual([]);
  await button(ask, "Unlink report").click();
  await expect(ask).toBeHidden();
  expect(sent).toEqual([
    {
      method: "PUT",
      path: `/campaigns/${spring.id}/reports/${ransomware.report.id}`,
      body: { linked: false },
    },
  ]);
  const after = await campaignOf(page, spring.id);
  expect(after.linked.map((entry) => entry.report.id)).toEqual(
    before.linked.map((entry) => entry.report.id).filter((id) => id !== ransomware.report.id),
  );
  expect(after.behaviors).toBe(before.behaviors - ransomware.behaviors.length);
  // The briefs drafted before keep their count.
  expect(after.briefs).toBe(before.briefs);
  await expect(cards(page)).toHaveCount(after.linked.length);
  await expect(one).toHaveCount(0);
  await expect(stats(page).nth(0)).toHaveText(`Linked reports${after.linked.length}`);
  await expect(stats(page).nth(1)).toHaveText(`Linked behaviors${after.behaviors}`);

  // Linked again, the report comes back without its behaviors: they went with the link.
  await button(linkedSection(page), "Link a report").click();
  const box = dialog(page, "Link a report");
  await picks(box).filter({ hasText: reportTitle(ransomware.report) }).click();
  await button(box, "Link 1 report").click();
  await expect(box).toBeHidden();
  const again = await campaignOf(page, spring.id);
  expect(again.linked.find((entry) => entry.report.id === ransomware.report.id)!.behaviors).toEqual([]);
  await expect(one.locator("p")).toHaveText("No behaviors linked from this report yet.");
});
