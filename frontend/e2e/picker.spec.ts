// The picker's keys beyond what the trial of design 8.6 asks
// (trial.spec.ts): what Escape does once something is chosen.
import { technique } from "./data/techniques";
import { expect, signIn, test } from "./fixtures";

const SCHEDULED = [technique("T1053", "Scheduled Task/Job"), technique("T1053.005", "Scheduled Task")];

test("Escape with a technique chosen and the list closed closes the dialog, and keeps the choice", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  api.answer("get", "/techniques", SCHEDULED);
  await page.goto("/app/_trial/pickers");
  const trigger = page.getByRole("button", { name: "Filter by technique" });
  await trigger.click();
  const input = page.getByRole("combobox", { name: "Technique" });
  await input.fill("sched");
  await expect(page.getByRole("option")).toHaveCount(2);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(input).toHaveValue("T1053 Scheduled Task/Job");
  await expect(page.getByRole("option")).toHaveCount(0);
  // The list is closed: one Escape closes the dialog. The library would
  // have emptied the field first and kept the key to itself.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(trigger).toBeFocused();

  // With the list open, Escape closes the list and keeps the choice.
  await trigger.click();
  await input.fill("sched");
  await expect(page.getByRole("option")).toHaveCount(2);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(input).toHaveValue("T1053 Scheduled Task/Job");
  await input.fill("task");
  await expect(page.getByRole("option")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("option")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(input).toHaveValue("T1053 Scheduled Task/Job");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByTestId("filter")).toHaveText("Filtering by T1053 Scheduled Task/Job");
});
