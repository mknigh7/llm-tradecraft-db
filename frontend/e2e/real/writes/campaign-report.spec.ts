// An operator links reports to a campaign, and unlinks one that has no
// behavior links, on the campaign's page, against the service itself.
import { linkedLine, reportTitle } from "../../../src/campaigns/words";
import { expect, test } from "../../fixtures";
import {
  button,
  card,
  cards,
  dialog,
  linkedSection,
  picks,
  stats,
} from "../../support/campaignPage";
import { campaignOf, openCampaign, seeded, writesOf } from "../campaigns";

test("an operator links two reports to a campaign that has none, one of them not ready yet", async ({
  page,
}) => {
  const { campaigns, reports } = seeded();
  const empty = campaigns.empty;
  const sent = writesOf(page);
  await openCampaign(page, "operator", empty.id);
  await expect(cards(page)).toHaveCount(0);

  await button(linkedSection(page), "Link a report").click();
  const box = dialog(page, "Link a report");
  const phishing = reports["phishing"]!;
  const enriching = reports["enriching"]!;
  await picks(box).filter({ hasText: enriching.title }).click();
  // A title with markup is shown as text, and found by a search.
  await box.locator("input[type=search]").fill("spearphishing");
  await box.locator("input[type=search]").press("Enter");
  await expect(picks(box)).toHaveCount(1);
  await expect(picks(box)).toContainText(phishing.title);
  await expect(box.locator("img")).toHaveCount(0);
  await picks(box).first().click();
  await button(box, "Link 2 reports").click();
  await expect(box).toBeHidden();
  expect(sent).toEqual([
    { method: "PUT", path: `/campaigns/${empty.id}/reports/${enriching.id}`, body: { linked: true } },
    { method: "PUT", path: `/campaigns/${empty.id}/reports/${phishing.id}`, body: { linked: true } },
  ]);
  const after = await campaignOf(page, empty.id);
  expect(after.linked.map((entry) => entry.report.id)).toEqual([enriching.id, phishing.id]);
  expect(after.linked.every((entry) => entry.behaviors.length === 0)).toBe(true);
  expect(after.reports).toBe(2);
  // The cards are the service's, newest report first, each with no behaviors yet.
  await expect(cards(page).locator("a")).toHaveText(after.linked.map((entry) => reportTitle(entry.report)));
  for (const entry of after.linked) {
    const one = card(page, reportTitle(entry.report));
    await expect(one.locator("a ~ div").last()).toHaveText(linkedLine(entry));
    await expect(one.locator("p")).toHaveText("No behaviors linked from this report yet.");
    await expect(button(one, "Link behaviors")).toBeVisible();
  }
  await expect(card(page, enriching.title).locator("a ~ div").last()).toHaveText(
    "0 behaviors linked · still enriching, no behaviors yet",
  );
  await expect(stats(page).nth(0)).toHaveText("Linked reports2");

  // The report that is not ready has no behaviors to link, and is not asked for its evidence.
  await button(card(page, enriching.title), "Link behaviors").click();
  await expect(dialog(page, "Link behaviors").locator("[role=group] > p")).toHaveText(
    "This report is still enriching. Its behaviors can be linked once extraction finishes.",
  );
  await page.keyboard.press("Escape");

  // Unlinked again, with no behavior links to lose.
  await button(card(page, enriching.title), "Unlink report and its behaviors").click();
  const ask = dialog(page, "Unlink this report?");
  await expect(ask.locator("p").first()).toHaveText(
    `${enriching.title} will be removed from this campaign. It has no behavior links.`,
  );
  await button(ask, "Unlink report").click();
  await expect(ask).toBeHidden();
  expect(sent[2]).toEqual({
    method: "PUT",
    path: `/campaigns/${empty.id}/reports/${enriching.id}`,
    body: { linked: false },
  });
  expect((await campaignOf(page, empty.id)).linked.map((entry) => entry.report.id)).toEqual([
    phishing.id,
  ]);
  await expect(cards(page)).toHaveCount(1);
});
