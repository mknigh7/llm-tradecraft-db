// An operator links a report to campaigns and unlinks it, on the
// report's page, against the service itself.
import { behaviorsLinked, periodOf } from "../../../src/report/words";
import { expect, test } from "../../fixtures";
import { main, openReport, seeded, writesOf, type Campaign, type Report } from "../report";
import { ask } from "../stack";

test("an operator links a report to a planned and a completed campaign, and unlinks it from two", async ({
  page,
}) => {
  const { reports, campaigns } = seeded();
  const id = reports["rich"]!.id;
  const path = `/reports/${id}`;
  const spring = campaigns["spring"]!;
  const summer = campaigns["empty"]!;
  const tabletop = campaigns["tabletop"]!;
  const sent = writesOf(page);
  const linkPath = (campaign: number) => `/campaigns/${campaign}/reports/${id}`;
  await openReport(page, "operator", id);
  const before = await ask<Report>(page, "operator", path);
  const all = await ask<Campaign[]>(page, "operator", "/campaigns?limit=200");
  expect(before.campaigns.map((one) => one.id)).toEqual([spring.id]);

  await main(page).getByRole("button", { name: "Campaigns · 1" }).click();
  const box = page.getByRole("dialog", { name: "Campaigns for this report" });
  const linked = box.locator("div").filter({ has: page.locator("> div > span > a") });
  const offered = box.locator("div").filter({ has: page.locator("> button[aria-label^='Link to ']") });
  const period = (campaign: number) => periodOf(all.find((one) => one.id === campaign)!);
  // What is linked, with the service's counts of the report's behaviors in it.
  const inSpring = before.campaigns[0]!;
  expect(inSpring.behaviors + inSpring.superseded_behaviors).toBeGreaterThan(0);
  await expect(linked).toHaveText([
    `${spring.name}${spring.status}${period(spring.id)}${behaviorsLinked(inSpring)}Unlink`,
  ]);
  // The planned campaign is offered; the completed one is behind its button.
  await expect(offered).toHaveText([`${summer.name}planned${period(summer.id)}Link`]);

  await box.getByRole("button", { name: `Link to ${summer.name}` }).click();
  await expect(box.getByRole("status")).toContainText(`Linked to ${summer.name}.`);
  expect(sent[0]).toEqual({ method: "PUT", path: linkPath(summer.id), body: { linked: true } });
  let now = await ask<Report>(page, "operator", path);
  expect(now.campaigns.map((one) => one.id)).toEqual([summer.id, spring.id]);
  await expect(linked.locator("a")).toHaveText(now.campaigns.map((one) => one.name));

  await box.getByRole("button", { name: "Show completed and cancelled campaigns (1)" }).click();
  await box.getByRole("button", { name: `Link to ${tabletop.name}` }).click();
  await expect(box.getByRole("status")).toContainText(`Linked to ${tabletop.name}.`);
  expect(sent[1]).toEqual({ method: "PUT", path: linkPath(tabletop.id), body: { linked: true } });
  now = await ask<Report>(page, "operator", path);
  expect(now.campaigns.map((one) => one.id)).toEqual([tabletop.id, summer.id, spring.id]);
  await expect(linked.locator("a")).toHaveText(now.campaigns.map((one) => one.name));
  await expect(box.getByText("This report is linked to every campaign.")).toBeVisible();

  // The one with no behavior linked is unlinked at once.
  await linked.filter({ hasText: summer.name }).getByRole("button", { name: "Unlink" }).click();
  await expect(box.getByRole("status")).toContainText(`Unlinked from ${summer.name}.`);
  expect(sent[2]).toEqual({ method: "PUT", path: linkPath(summer.id), body: { linked: false } });

  // The one with behaviors asks first, and takes their links with it.
  const row = linked.filter({ hasText: spring.name });
  await row.getByRole("button", { name: "Unlink" }).click();
  const links = inSpring.behaviors + inSpring.superseded_behaviors;
  await expect(row.getByRole("alert")).toContainText(
    `Unlinking also removes the ${links} behavior links this report has in the campaign.`,
  );
  expect(sent).toHaveLength(3);
  await row.getByRole("button", { name: "Unlink report" }).click();
  await expect(box.getByRole("status")).toContainText(`Unlinked from ${spring.name}.`);
  expect(sent[3]).toEqual({ method: "PUT", path: linkPath(spring.id), body: { linked: false } });
  now = await ask<Report>(page, "operator", path);
  expect(now.campaigns).toEqual([
    { id: tabletop.id, name: tabletop.name, status: "completed", behaviors: 0, superseded_behaviors: 0 },
  ]);
  await expect(linked.locator("a")).toHaveText([tabletop.name]);
  await box.getByRole("button", { name: "Done" }).click();
  await expect(main(page).getByRole("button", { name: "Campaigns · 1" })).toBeVisible();
  // Linked again, the campaign has none of the report's behaviors: they went with the link.
  await main(page).getByRole("button", { name: "Campaigns · 1" }).click();
  await box.getByRole("button", { name: `Link to ${spring.name}` }).click();
  await expect(box.getByRole("status")).toContainText(`Linked to ${spring.name}.`);
  now = await ask<Report>(page, "operator", path);
  expect(now.campaigns.find((one) => one.id === spring.id)).toMatchObject({ behaviors: 0, superseded_behaviors: 0 });
  await expect(linked.filter({ hasText: spring.name })).toContainText("no behaviors linked yet");
});
