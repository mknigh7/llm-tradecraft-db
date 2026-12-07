// The look of the key page against the canvas's KeyEntry artboard: a
// baseline for each of its seven states, and the computed values that must
// hold. These baselines replaced the trial dialog's.
import type { Page } from "@playwright/test";
import { OPERATOR, READER, SUBMITTER } from "./data/keys";
import { expect, refuse, staleKey, test } from "./fixtures";
import { baseline, expectCanvasBasics, expectPrimary } from "./support/look";

const unauthenticated = () => refuse(401, "unauthenticated", "A valid API key is required.");

async function type(page: Page, key = "ltdb_typed") {
  await page.getByRole("textbox", { name: "API key" }).fill(key);
  await page.keyboard.press("Enter");
}

/** The focus ring is not part of a state's picture. */
async function rest(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

async function expectPanel(page: Page, name: string) {
  const panel = page.getByRole("region", { name });
  // The artboard's column: 520 wide, in the middle, 72 under the header.
  const box = (await panel.boundingBox())!;
  expect(box.width).toBe(520);
  expect(box.x).toBe(460);
  const header = (await page.getByRole("banner").boundingBox())!;
  expect(header.height).toBe(65);
  expect(box.y).toBe(header.height + 72);
  await expect(panel).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(panel).toHaveCSS("border", "1px solid rgb(38, 45, 56)");
  await expect(panel).toHaveCSS("border-radius", "10px");
  await expect(panel).toHaveCSS("padding", "28px");
  const heading = panel.getByRole("heading", { level: 1 });
  await expect(heading).toHaveCSS("font-size", "22px");
  await expect(heading).toHaveCSS("font-weight", "600");
  await expect(heading).toHaveCSS("color", "rgb(255, 255, 255)");
  return panel;
}

test("first visit", async ({ page }, info) => {
  await page.goto("/app/key");
  await expectCanvasBasics(page);
  const panel = await expectPanel(page, "Enter your API key");
  const submit = panel.getByRole("button", { name: "Continue" });
  await expectPrimary(submit);
  // As wide as the panel's content, 44 high, as drawn.
  const button = (await submit.boundingBox())!;
  expect(button.width).toBe(462);
  expect(button.height).toBe(44);
  const input = page.getByRole("textbox", { name: "API key" });
  await expect(input).toHaveCSS("font-family", /^"?JetBrains Mono"?,/);
  await expect(input).toHaveCSS("background-color", "rgb(14, 17, 22)");
  await expect(input).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
  expect((await input.boundingBox())!.height).toBe(44);
  // The focus ring of the canvas.
  await expect(input).toBeFocused();
  await expect(input).toHaveCSS("outline", "rgb(111, 182, 255) solid 2px");
  await expect(input).toHaveCSS("outline-offset", "2px");
  const roles = page.getByRole("region", { name: "What each role sees" });
  await expect(roles.getByRole("heading")).toHaveCSS("text-transform", "uppercase");
  await expect(roles.getByRole("heading")).toHaveCSS("font-size", "12px");
  await expect(roles).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await rest(page);
  await baseline(page, info, "key-first-visit");
});

test("key refused", async ({ page, api }, info) => {
  api.answer("get", "/keys/current", unauthenticated);
  await page.goto("/app/key");
  await type(page);
  const problem = page.getByRole("alert");
  await expect(problem).toBeVisible();
  await expect(problem).toHaveCSS("color", "rgb(255, 154, 143)");
  await expect(problem).toHaveCSS("background-color", "rgb(42, 21, 23)");
  await expect(problem).toHaveCSS("border", "1px solid rgb(107, 43, 43)");
  await expectPanel(page, "Enter your API key");
  await page.getByRole("textbox", { name: "API key" }).fill("");
  await rest(page);
  await baseline(page, info, "key-refused");
});

test("too many attempts", async ({ page, api }, info) => {
  api.answer("get", "/keys/current", () =>
    refuse(429, "rate_limited", "Too many requests. Try again later.", undefined, {
      "Retry-After": "300",
    }),
  );
  await page.goto("/app/key");
  await type(page);
  await expect(page.getByRole("alert")).toContainText("Wait five minutes");
  await expectPanel(page, "Enter your API key");
  await page.getByRole("textbox", { name: "API key" }).fill("");
  await rest(page);
  await baseline(page, info, "key-too-many-attempts");
});

test("key stopped working", async ({ page, api }, info) => {
  await staleKey(page);
  api.answer("get", "/keys/current", unauthenticated);
  await page.goto("/app/key");
  await expectPanel(page, "Enter your API key again");
  await rest(page);
  await baseline(page, info, "key-stopped-working");
});

for (const who of [OPERATOR, SUBMITTER, READER]) {
  test(`accepted: ${who.role}`, async ({ page, api }, info) => {
    api.answer("get", "/keys/current", who);
    await page.goto("/app/key");
    await type(page);
    const panel = await expectPanel(page, "Key accepted");
    const on = panel.getByRole("link", { name: "Continue to reports" });
    await expectPrimary(on);
    await expect(on).toHaveCSS("color", "rgb(20, 16, 10)");
    await expect(on).toHaveCSS("font-weight", "600");
    expect((await on.boundingBox())!.height).toBe(44);
    const other = panel.getByRole("button", { name: "Use a different key" });
    await expect(other).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
    await expect(other).toHaveCSS("font-weight", "500");
    expect((await other.boundingBox())!.height).toBe(44);
    const chip = panel.getByRole("definition").nth(2).locator("span");
    await expect(chip).toHaveCSS("font-size", "12px");
    await expect(chip).toHaveCSS("border-radius", "4px");
    await expect(chip).toHaveCSS("padding", "3px 10px");
    // The pointer over the link does not change its colour: none is drawn.
    await on.hover();
    await expect(on).toHaveCSS("color", "rgb(20, 16, 10)");
    await page.mouse.move(0, 0);
    await rest(page);
    await baseline(page, info, `key-accepted-${who.role}`);
  });
}
