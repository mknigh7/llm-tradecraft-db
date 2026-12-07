// An operator creates a campaign on Campaigns, against the service
// itself, and is refused a name that is in use.
import { briefsWords, newestPeriodFirst } from "../../../src/campaigns/words";
import { expect, test } from "../../fixtures";
import {
  button,
  dialog,
  field,
  filter,
  names,
  newButton,
  rows,
  stats,
  title,
} from "../../support/campaignPage";
import { listOf, messageOf, openCampaigns, seeded, tell, writesOf } from "../campaigns";

test("an operator creates a campaign, which the service then lists; a name in use, in another case, is the service's conflict under the name field", async ({
  page,
}) => {
  const { campaigns } = seeded();
  const sent = writesOf(page);
  await openCampaigns(page, "operator");
  const before = await listOf(page);
  await filter(page, "Completed").click();

  await newButton(page).click();
  const form = dialog(page, "New campaign");
  await field(form, "Name").fill("  Autumn 2026 ransomware rehearsal ");
  await field(form, "Period start").fill("2026-10-05");
  await field(form, "Period end").fill("2026-10-16");
  await form.locator("textarea").fill("Rehearse the hand-over between detection and recovery.");
  await form.locator("select").selectOption("active");
  await button(form, "Create campaign").click();
  await expect(form).toBeHidden();
  expect(sent).toEqual([
    {
      method: "POST",
      path: "/campaigns",
      body: {
        name: "Autumn 2026 ransomware rehearsal",
        period_start: "2026-10-05",
        period_end: "2026-10-16",
        objective: "Rehearse the hand-over between detection and recovery.",
        status: "active",
      },
    },
  ]);
  // The service has it, with nothing linked; the page lists what the service lists, by period.
  const after = await listOf(page);
  expect(after).toHaveLength(before.length + 1);
  const made = after.find((one) => one.name === "Autumn 2026 ransomware rehearsal")!;
  expect(made).toMatchObject({
    period_start: "2026-10-05",
    period_end: "2026-10-16",
    objective: "Rehearse the hand-over between detection and recovery.",
    status: "active",
    reports: 0,
    behaviors: 0,
    briefs: 0,
  });
  await expect(filter(page, "All")).toHaveAttribute("aria-pressed", "true");
  await expect(names(page)).toHaveText(newestPeriodFirst(after).map((one) => one.name));
  const row = rows(page).filter({ hasText: made.name });
  await expect(row.locator("td")).toHaveText([
    `${made.name}${made.objective}`,
    "2026-10-05to 2026-10-16",
    "active",
    "0",
    "0",
    briefsWords(0),
  ]);

  // A name in use is refused whatever its case: the service's words, under the name.
  const taken = campaigns.spring.name.toUpperCase();
  const refused = await tell(page, "operator", "POST", "/campaigns", {
    name: taken,
    period_start: "2026-11-02",
    period_end: "2026-11-06",
  });
  expect(refused.status).toBe(409);
  expect(refused.json).toMatchObject({ error: { code: "conflict", fields: [{ field: "body.name" }] } });
  await newButton(page).click();
  await field(form, "Name").fill(taken);
  await field(form, "Period start").fill("2026-11-02");
  await field(form, "Period end").fill("2026-11-06");
  await button(form, "Create campaign").click();
  const alert = form.locator("label:has(input[type=text]) + [role=alert]");
  await expect(alert).toHaveText(messageOf(refused.json));
  await expect(form.locator("[role=alert]")).toHaveCount(1);
  expect(sent[1]).toEqual({
    method: "POST",
    path: "/campaigns",
    body: { name: taken, period_start: "2026-11-02", period_end: "2026-11-06", status: "planned" },
  });
  expect(await listOf(page)).toHaveLength(before.length + 1);

  // With another name the form is sent again, and the campaign opens from its row.
  await field(form, "Name").fill("November 2026 follow-up");
  await button(form, "Create campaign").click();
  await expect(form).toBeHidden();
  expect(sent).toHaveLength(3);
  const last = (await listOf(page)).find((one) => one.name === "November 2026 follow-up")!;
  expect(last).toMatchObject({ objective: null, status: "planned" });
  await names(page).filter({ hasText: "November 2026 follow-up" }).click();
  await expect.poll(() => page.url()).toMatch(new RegExp(`/app/campaigns/${last.id}$`));
  await expect(title(page)).toHaveText("November 2026 follow-up");
  await expect(stats(page).nth(0)).toHaveText("Linked reports0");

  // The service refuses a reader and a submitter the same request.
  for (const role of ["reader", "submitter"] as const) {
    const answer = await tell(page, role, "POST", "/campaigns", {
      name: `A ${role}'s campaign`,
      period_start: "2026-11-02",
      period_end: "2026-11-06",
    });
    expect(answer.status).toBe(403);
  }
  expect(await listOf(page)).toHaveLength(before.length + 2);
});
