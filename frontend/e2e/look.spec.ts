// The canvas's fonts and colours: the
// tokens of src/styles/global.css are applied, and the two typefaces come
// from this origin under the policy. The look of each page is in its own
// file (key.look.spec.ts, shell.look.spec.ts).
import { expect, signIn, test } from "./fixtures";
import { CANVAS, expectCanvasBasics, expectPrimary } from "./support/look";

test("the fonts are loaded from the origin and nowhere else", async ({ page, api, baseURL }) => {
  await signIn(page, api);
  const fonts: string[] = [];
  const elsewhere: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin !== new URL(baseURL!).origin) elsewhere.push(request.url());
    if (request.resourceType() === "font") fonts.push(url.pathname);
  });
  await page.goto("/app/_trial/editor");
  await expectCanvasBasics(page);
  // The monospace face is used by code: here, the code the preview shows.
  await page.getByRole("textbox", { name: "Report text" }).fill("some `code` here");
  const code = page.locator("code").first();
  await expect(code).toHaveText("code");
  await expect(code).toHaveCSS("font-family", /^"?JetBrains Mono"?,/);
  // And by the name in the header.
  await expect(page.getByRole("link", { name: "tradecraft_db" })).toHaveCSS(
    "font-family",
    /^"?JetBrains Mono"?,/,
  );
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('400 14px "JetBrains Mono"'))).toBe(true);
  expect(fonts.length).toBeGreaterThan(0);
  for (const path of fonts) expect(path).toMatch(/^\/app\/assets\/[^/]+\.woff2$/);
  expect(fonts.some((path) => path.includes("inter-latin-400"))).toBe(true);
  expect(fonts.some((path) => path.includes("jetbrains-mono-latin-400"))).toBe(true);
  expect(elsewhere).toEqual([]);
});

test("the canvas's colours are on the page and on a primary button", async ({ page }) => {
  // No key: the key page, with its primary button. Its baselines are in
  // key.look.spec.ts; they replaced the trial dialog's, which is gone.
  await page.goto("/app/");
  await expectCanvasBasics(page);
  await expect(page.locator("body")).toHaveCSS("color", CANVAS.text);
  await expectPrimary(page.getByRole("button", { name: "Continue" }));
});
