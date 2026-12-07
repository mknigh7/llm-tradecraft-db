// The look of the shell and of the error places against the canvas: the
// header every artboard shares, the whole-page state and the other places
// of the Errors sheet, and the key dialog over a page.
import { job } from "./data/jobs";
import { OPERATOR, READER } from "./data/keys";
import { expect, keyDialog, keyInUse, refuse, signIn, test } from "./fixtures";
import { baseline, expectCanvasBasics, expectPrimary } from "./support/look";

test("the header, on a page that is not built yet", async ({ page, api }, info) => {
  await signIn(page, api, OPERATOR);
  // Every page is built; `_trial/unbuilt` is the address that
  // has none, and shows the placeholder.
  await page.goto("/app/_trial/unbuilt");
  await expectCanvasBasics(page);
  const header = page.getByRole("banner");
  await expect(header).toHaveCSS("background-color", "rgb(18, 22, 28)");
  await expect(header).toHaveCSS("border-bottom", "1px solid rgb(38, 45, 56)");
  // The artboards' measures at 1440 wide: the content is 1280, from 80,
  // and the header is 68 high with an item marked.
  expect((await header.boundingBox())!.height).toBe(68);
  const name = page.getByRole("link", { name: "tradecraft_db" });
  expect((await name.boundingBox())!.x).toBe(80);
  await expect(name).toHaveCSS("font-size", "15px");
  await expect(name).toHaveCSS("font-weight", "700");
  await expect(name.locator("span")).toHaveCSS("color", "rgb(242, 163, 58)");
  const key = (await keyInUse(page).boundingBox())!;
  expect(key.x + key.width).toBe(1360);
  expect(key.height).toBe(44);
  // The page under it keeps the same edges.
  const heading = page.getByRole("heading", { level: 1 });
  expect((await heading.boundingBox())!.x).toBe(80);
  await expect(heading).toHaveCSS("font-size", "24px");
  await baseline(page, info, "shell-not-built");
});

test("a page closed to the key: the whole-page state", async ({ page, api }, info) => {
  await signIn(page, api, READER);
  await page.goto("/app/jobs");
  const main = page.getByRole("main");
  const state = main.locator("div").first();
  await expect(state).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(state).toHaveCSS("border", "1px solid rgb(38, 45, 56)");
  await expect(state).toHaveCSS("border-radius", "8px");
  await expect(state).toHaveCSS("padding", "40px 24px");
  await expect(state).toHaveCSS("text-align", "center");
  const heading = main.getByRole("heading", { level: 1 });
  await expect(heading).toHaveCSS("font-size", "20px");
  await expect(heading).toHaveCSS("font-weight", "600");
  await expectPrimary(main.getByRole("link", { name: "All reports" }));
  const second = main.getByRole("link", { name: "Use a different key" });
  await expect(second).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
  await expect(second).toHaveCSS("color", "rgb(230, 233, 238)");
  expect((await second.boundingBox())!.height).toBe(44);
  await baseline(page, info, "shell-closed-page");
});

test("an address that is nothing", async ({ page, api }, info) => {
  await signIn(page, api, OPERATOR);
  await page.goto("/app/no/such/page");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page not found");
  await baseline(page, info, "shell-not-found");
});

test("the notice, the message beside a control and the messages under fields", async ({
  page,
  api,
}, info) => {
  await page.clock.install({ time: new Date("2026-11-13T10:00:00Z") });
  await page.clock.pauseAt(new Date("2026-11-13T10:00:01Z"));
  await signIn(page, api, OPERATOR);
  let limited = false;
  api.answer("get", "/jobs", () =>
    limited
      ? refuse(429, "rate_limited", "Too many requests. Try again later.", undefined, {
          "Retry-After": "20",
        })
      : [job(7, "running"), job(6, "queued", { error: "The model declined." }), job(5, "failed")],
  );
  api.answer("post", "/jobs/{job_id}/retry", () =>
    refuse(409, "conflict", "Job #431 is the newer job for this report. Only the newest job can be retried."),
  );
  api.answer("patch", "/campaigns/{campaign_id}", () =>
    refuse(422, "invalid_request", "The request is not valid.", [
      { field: "body.name", message: "Another campaign has that name." },
      { field: "body.period_end", message: "The period end is before the period start." },
    ]),
  );
  await page.goto("/app/_trial/errors");
  await expect(page.getByTestId("jobs").getByRole("listitem")).toHaveCount(3);
  limited = true;
  await page.clock.runFor(5000);

  // 1. The notice, as the Errors sheet draws it.
  const notice = page.getByRole("main").getByRole("status").first();
  await expect(notice).toContainText("The page tries again in 20 seconds.");
  await expect(notice).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(notice).toHaveCSS("border", "1px solid rgb(90, 69, 32)");
  await expect(notice).toHaveCSS("border-radius", "8px");
  await expect(notice).toHaveCSS("padding", "8px 16px");
  // The notice's text; the sentence that counts is a span of its own inside it.
  await expect(notice.locator("span").first()).toHaveCSS("color", "rgb(246, 189, 107)");
  await expect(notice.locator("strong")).toHaveCSS("color", "rgb(255, 255, 255)");
  const again = notice.getByRole("button", { name: "Try again now" });
  await expect(again).toHaveCSS("border", "1px solid rgb(246, 189, 107)");
  await expect(again).toHaveCSS("color", "rgb(246, 189, 107)");
  expect((await again.boundingBox())!.height).toBe(44);

  // 2 and 3.
  await page.getByRole("button", { name: "Retry job 0" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("November 2026 · Mail tenant takeover");
  await page.getByRole("textbox", { name: "Period end" }).fill("2026-10-27");
  await page.getByRole("button", { name: "Rename campaign 0" }).click();
  await expect(page.getByRole("alert")).toHaveCount(3);
  for (const alert of await page.getByRole("alert").all()) {
    await expect(alert).toHaveCSS("color", "rgb(255, 154, 143)");
  }
  // The chips of the three job states shown.
  const chips = page.getByTestId("jobs").locator("span");
  await expect(chips).toHaveText(["running", "waiting to retry", "failed"]);
  await expect(chips.nth(0)).toHaveCSS("background-color", "rgb(22, 38, 63)");
  await expect(chips.nth(1)).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(chips.nth(2)).toHaveCSS("background-color", "rgb(45, 22, 20)");
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await baseline(page, info, "errors-places");
});

test("the key dialog over a page", async ({ page, api }, info) => {
  await signIn(page, api, OPERATOR);
  api.answer("put", "/reports/{report_id}/draft", () =>
    refuse(401, "unauthenticated", "A valid API key is required."),
  );
  await page.goto("/app/_trial/editor");
  await page.getByRole("textbox", { name: "Report text" }).fill("# Unsaved\n\nStill here.");
  await page.getByRole("button", { name: "Save" }).click();
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  // The artboards' dialog: 520 wide, in the middle, on the dark backdrop.
  const box = (await dialog.boundingBox())!;
  expect(box.width).toBe(520);
  expect(Math.round(box.x)).toBe(460);
  await expect(dialog).toHaveCSS("background-color", "rgb(22, 27, 34)");
  await expect(dialog).toHaveCSS("border", "1px solid rgb(58, 67, 82)");
  await expect(dialog).toHaveCSS("border-radius", "10px");
  await expect(dialog).toHaveCSS("padding", "24px");
  await expect(dialog.getByRole("heading")).toHaveCSS("font-size", "18px");
  await expectPrimary(dialog.getByRole("button", { name: "Continue" }));
  await expect(dialog.getByRole("textbox", { name: "API key" })).toBeFocused();
  await baseline(page, info, "key-dialog");
});
