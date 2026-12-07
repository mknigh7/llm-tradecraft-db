// The trial's picker against the real API, through the proxy, with a real
// reader key of the test stack.
import { expect, test } from "../../fixtures";
import { typeKey } from "../stack";

test("a real key finds real techniques through the proxy", async ({ page }) => {
  // No key yet: the key page asks for it and remembers the address.
  await page.goto("/app/_trial/pickers");
  await typeKey(page.getByRole("textbox", { name: "API key" }), "reader");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Key accepted" })).toContainText("reader");
  await page.getByRole("link", { name: "Continue", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/_trial\/pickers$/);
  await expect(page.getByRole("link", { name: /^Key in use: .*, reader key\./ })).toBeVisible();

  await page.getByRole("button", { name: "Filter by technique" }).click();
  await page.keyboard.type("scheduled task");
  await expect(page.getByRole("option").first()).toContainText("T1053");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("combobox", { name: "Technique" })).toHaveValue(/^T1053/);
});
