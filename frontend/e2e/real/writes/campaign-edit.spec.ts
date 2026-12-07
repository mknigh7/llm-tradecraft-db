// An operator edits a campaign on its page, against the service itself.
import { periodOf } from "../../../src/campaigns/words";
import { expect, test } from "../../fixtures";
import { button, dialog, field, head, main, title } from "../../support/campaignPage";
import {
  campaignOf,
  listOf,
  messageOf,
  openCampaign,
  seeded,
  tell,
  writesOf,
} from "../campaigns";

test("an operator renames a campaign, moves its end, clears its objective and completes it; a name in use is the service's conflict under the name field", async ({
  page,
}) => {
  const { campaigns } = seeded();
  const spring = campaigns.spring;
  const sent = writesOf(page);
  const before = await openCampaign(page, "operator", spring.id);
  expect(before.objective).not.toBeNull();
  expect(before.status).toBe("active");

  await button(head(page), "Edit campaign").click();
  const form = dialog(page, "Edit campaign");
  await expect(field(form, "Name")).toHaveValue(before.name);
  await expect(field(form, "Period start")).toHaveValue(before.period_start);
  await expect(field(form, "Period end")).toHaveValue(before.period_end);
  await expect(form.locator("textarea")).toHaveValue(before.objective!);
  await field(form, "Name").fill("Spring 2026 purple team: tier 0, second pass");
  await field(form, "Period end").fill("2026-05-08");
  await form.locator("textarea").fill("");
  await form.locator("[role=group] button", { hasText: "completed" }).click();
  await button(form, "Save campaign").click();
  await expect(form).toBeHidden();
  // Only what changed is sent; the start was not touched.
  expect(sent).toEqual([
    {
      method: "PATCH",
      path: `/campaigns/${spring.id}`,
      body: {
        name: "Spring 2026 purple team: tier 0, second pass",
        period_end: "2026-05-08",
        objective: null,
        status: "completed",
      },
    },
  ]);
  const after = await campaignOf(page, spring.id);
  expect(after).toMatchObject({
    name: "Spring 2026 purple team: tier 0, second pass",
    period_start: before.period_start,
    period_end: "2026-05-08",
    objective: null,
    status: "completed",
  });
  // What was linked and drafted is as it was.
  expect(after.linked).toEqual(before.linked);
  expect(after.briefs).toBe(before.briefs);
  await expect(title(page)).toHaveText(after.name);
  await expect(head(page).locator("h1 + span")).toHaveText("completed");
  await expect(head(page)).toContainText(periodOf(after));
  await expect(head(page).locator("p")).toHaveText("No objective written yet.");
  await expect(main(page).locator("> [role=status]")).toHaveText(["Campaign saved."]);

  // Another campaign's name is refused by the service, under the name field; nothing changes.
  const refused = await tell(page, "operator", "PATCH", `/campaigns/${spring.id}`, {
    name: campaigns.empty.name,
  });
  expect(refused.status).toBe(409);
  await button(head(page), "Edit campaign").click();
  await expect(field(form, "Name")).toHaveValue(after.name);
  await field(form, "Name").fill(campaigns.empty.name);
  await button(form, "Save campaign").click();
  await expect(form.locator("label:has(input[type=text]) + [role=alert]")).toHaveText(
    messageOf(refused.json),
  );
  expect(sent[1]).toEqual({
    method: "PATCH",
    path: `/campaigns/${spring.id}`,
    body: { name: campaigns.empty.name },
  });
  await button(form, "Discard changes").click();
  await expect(title(page)).toHaveText(after.name);
  expect((await campaignOf(page, spring.id)).name).toBe(after.name);
  // The list has the new name and status.
  expect((await listOf(page)).find((one) => one.id === spring.id)).toMatchObject({
    name: after.name,
    status: "completed",
  });
  expect(sent).toHaveLength(2);
});
