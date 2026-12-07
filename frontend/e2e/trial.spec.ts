// The trial of design 8.6, against the production build behind the proxy.
// Its pages are at /app/_trial/, which the navigation does not link; they
// are kept as the check to run when a package is upgraded.
import { answerReports } from "./data/reports";
import { technique } from "./data/techniques";
import {
  expect,
  keyDialog,
  keyInUse,
  noKey,
  refuse,
  signIn,
  staleKey,
  storedKey,
  test,
  type Call,
} from "./fixtures";

// Reports is where several of these tests arrive, and it is built: what
// it reads when it opens is answered for all of them.
test.beforeEach(({ api }) => answerReports(api));

const searched = (call: Call) => call.query["q"]?.[0] ?? "";

const SCHEDULED = [
  technique("T1053", "Scheduled Task/Job"),
  technique("T1053.005", "Scheduled Task"),
  technique("T1053.003", "Cron"),
];

test("the page is served with the policy and its other headers", async ({ page, api }) => {
  await signIn(page, api);
  const response = await page.goto("/app/");
  const headers = response!.headers();
  expect(headers["content-security-policy"]).toBe(
    "default-src 'none'; script-src 'self'; script-src-attr 'none'; style-src 'self'; " +
      "style-src-attr 'none'; font-src 'self'; connect-src 'self'; img-src 'self' blob:; " +
      "worker-src 'none'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; " +
      "base-uri 'none'; form-action 'none'",
  );
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("no-referrer");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["cache-control"]).toBe("no-cache");
  // /app/ itself is Reports.
  await expect(page.getByRole("heading", { name: "Report inventory" })).toBeVisible();
  // The stylesheet was applied: the policy let it through.
  await expect(page.locator("body")).toHaveCSS("font-size", "14px");
});

test("the policy is enforced: an inline style element and an inline script do nothing", async ({
  page,
  api,
  violations,
}) => {
  // Without the fixture's check, since this test breaks the policy on purpose.
  await signIn(page, api);
  await page.goto("/app/");
  const blocked = await page.evaluate(async () => {
    const seen: string[] = [];
    document.addEventListener("securitypolicyviolation", (event) =>
      seen.push(event.violatedDirective),
    );
    const style = document.createElement("style");
    style.textContent = "body { font-size: 99px }";
    document.head.append(style);
    const script = document.createElement("script");
    script.textContent = "document.title = 'inline script ran'";
    document.head.append(script);
    await new Promise((resolve) => setTimeout(resolve, 200));
    style.remove();
    script.remove();
    // Emptied, so the fixture's check sees only what the application did.
    (window as unknown as { __violations: unknown[] }).__violations.length = 0;
    return seen;
  });
  expect(blocked.some((directive) => directive.startsWith("style-src"))).toBe(true);
  expect(blocked.some((directive) => directive.startsWith("script-src"))).toBe(true);
  await expect(page.locator("body")).toHaveCSS("font-size", "14px");
  await expect(page).toHaveTitle("llm-tradecraft-db");
  // What the console said of the two on purpose is not the application's.
  violations.length = 0;
});

test("a deeper page loads when its address is opened directly", async ({ page, api }) => {
  await signIn(page, api);
  await page.goto("/app/_trial/editor");
  await expect(page.getByRole("heading", { name: "Editor" })).toBeVisible();
  await page.goto("/app/no/such/page");
  await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
});

test("a technique is chosen by keyboard in a dialog, and focus goes back", async ({ page, api }) => {
  await signIn(page, api);
  api.answer("get", "/techniques", (call) => (searched(call).startsWith("sched") ? SCHEDULED : []));
  await page.goto("/app/_trial/pickers");

  const trigger = page.getByRole("button", { name: "Filter by technique" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Filter by technique" });
  await expect(dialog).toBeVisible();

  const input = page.getByRole("combobox", { name: "Technique" });
  await expect(input).toBeFocused();
  await page.keyboard.type("sched");
  await expect(page.getByRole("option")).toHaveCount(3);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(input).toHaveValue("T1053.005 Scheduled Task");
  await expect(page.getByRole("option")).toHaveCount(0);

  await page.getByRole("button", { name: "Apply" }).focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("filter")).toHaveText("Filtering by T1053.005 Scheduled Task");
  await expect(trigger).toBeFocused();

  // The chosen technique is still there when the dialog is opened again.
  await page.keyboard.press("Enter");
  await expect(input).toHaveValue("T1053.005 Scheduled Task");
});

test("Escape closes the list, then the dialog, and focus goes back", async ({ page, api }) => {
  await signIn(page, api);
  api.answer("get", "/techniques", SCHEDULED);
  await page.goto("/app/_trial/pickers");
  const trigger = page.getByRole("button", { name: "Filter by technique" });
  await trigger.click();
  await page.keyboard.type("sched");
  await expect(page.getByRole("option")).toHaveCount(3);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("option")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page.getByTestId("filter")).toHaveText("No technique filter.");
});

test("a slow answer never replaces a newer one, and is cancelled", async ({ page, api }) => {
  await signIn(page, api);
  const cancelled: string[] = [];
  page.on("requestfailed", (request) => {
    if (request.url().includes("/techniques?")) cancelled.push(request.url());
  });
  api.answer("get", "/techniques", async (call) => {
    if (searched(call) !== "s") return SCHEDULED;
    // The first search answers long after the second.
    await new Promise((resolve) => setTimeout(resolve, 1200));
    return [technique("T9999", "Stale answer")];
  });
  await page.goto("/app/_trial/pickers");
  await page.getByRole("button", { name: "Filter by technique" }).click();
  await page.keyboard.type("s");
  await expect(page.getByText("Searching…")).toBeVisible();
  await page.keyboard.type("ched");
  await expect(page.getByRole("option")).toHaveCount(3);
  await page.waitForTimeout(1500);
  await expect(page.getByRole("option")).toHaveCount(3);
  await expect(page.getByText("Stale answer")).toHaveCount(0);
  expect(cancelled.some((url) => url.includes("q=s&"))).toBe(true);
});

test("nothing found and a failure are both said", async ({ page, api }) => {
  await signIn(page, api);
  api.answer("get", "/techniques", (call) =>
    searched(call) === "boom" ? refuse(503, "unavailable", "The service is unavailable.") : [],
  );
  await page.goto("/app/_trial/pickers");
  await page.getByRole("button", { name: "Filter by technique" }).click();
  await page.keyboard.type("zzz");
  await expect(page.getByText('Nothing found for "zzz".')).toBeVisible();
  await page.getByRole("combobox", { name: "Technique" }).fill("boom");
  await expect(page.getByText("The techniques could not be read. Try again.")).toBeVisible();
});

test("the list stays inside a small window and scrolls", async ({ page, api }) => {
  await signIn(page, api);
  const many = Array.from({ length: 20 }, (_, index) =>
    technique(`T${1000 + index}`, `Technique number ${index}`),
  );
  api.answer("get", "/techniques", many);
  await page.setViewportSize({ width: 520, height: 420 });
  await page.goto("/app/_trial/pickers");
  await page.getByRole("button", { name: "Filter by technique" }).click();
  await page.keyboard.type("t");
  await expect(page.getByRole("option")).toHaveCount(20);
  const box = (await page.getByRole("listbox").boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(520);
  expect(box.y + box.height).toBeLessThanOrEqual(420);
  // The last one is reached by keyboard, which scrolls the list.
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("option", { name: /Technique number 19/ })).toBeInViewport();
});

test("the page does not scroll under an open dialog", async ({ page, api }) => {
  await signIn(page, api);
  await page.goto("/app/_trial/pickers");
  await page.getByRole("button", { name: "Filter by technique" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.mouse.move(40, 300);
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  // Tried until it takes: the lock is let go a moment after the dialog.
  await expect
    .poll(async () => {
      await page.mouse.wheel(0, 600);
      return page.evaluate(() => window.scrollY);
    })
    .toBeGreaterThan(0);
});

test("a menu works by keyboard", async ({ page, api }) => {
  await signIn(page, api);
  await page.goto("/app/_trial/pickers");
  const trigger = page.getByRole("button", { name: "Actions" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem")).toHaveCount(3);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("action")).toHaveText("Chosen: Map again");
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem")).toHaveCount(3);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("the preview shows a table, and HTML, a script link and an image as text", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  await page.goto("/app/_trial/editor");
  const preview = page.getByTestId("preview");
  await expect(preview.getByRole("heading", { name: "A report" })).toBeVisible();
  await expect(preview.getByRole("cell", { name: "12" })).toHaveCSS("text-align", "right");
  await expect(preview.getByRole("cell", { name: "T1053.005" })).toHaveCSS("text-align", "left");
  await expect(preview.locator("script, img, iframe, style, [style]")).toHaveCount(0);
  await expect(preview).toContainText('<script>document.title = "injected"</script>');
  await expect(preview).toContainText("![a figure](https://example.com/figure.png)");
  await expect(preview).toContainText("click me (javascript:document.title='injected')");
  await expect(preview.getByRole("link")).toHaveCount(2);
  const link = preview.getByRole("link", { name: "link", exact: true });
  await expect(link).toHaveAttribute("href", "https://example.com/report");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(page).toHaveTitle("llm-tradecraft-db");

  // The preview follows the text area.
  await page.getByRole("textbox", { name: "Report text" }).fill("| a |\n| :-: |\n| mid |");
  await expect(preview.getByRole("cell", { name: "mid" })).toHaveCSS("text-align", "center");
});

test("a key the service refuses opens the key dialog over the page", async ({ page, api }) => {
  await staleKey(page);
  api.answer("get", "/keys/current", () =>
    refuse(401, "unauthenticated", "A valid API key is required."),
  );
  await page.goto("/app/_trial/editor");
  await expect(keyDialog(page)).toBeVisible();
  await expect(noKey(page)).toHaveText(/^No key/);
  // The page underneath is still there, with its text.
  await expect(page.getByTestId("preview")).toContainText("A report");
  expect(await storedKey(page)).toBeNull();

  await page.getByRole("textbox", { name: "API key" }).fill("another-refused-key");
  await page.keyboard.press("Enter");
  await expect(keyDialog(page).getByRole("alert")).toHaveText(
    "That key was not accepted. The service gives no further reason, whether a key is mistyped, expired or revoked.",
  );
});

test("the key dialog can be closed to reach the page, and opened again", async ({ page, api }) => {
  // With no key at all the application opens the key page,
  // so the dialog is reached as it is in use: the tab's key is refused.
  await staleKey(page);
  api.answer("get", "/keys/current", () =>
    refuse(401, "unauthenticated", "A valid API key is required."),
  );
  await page.goto("/app/_trial/editor");
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  // The text underneath can be reached and changed without a key.
  const editor = page.getByRole("textbox", { name: "Report text" });
  await editor.fill("still **here**");
  await expect(page.getByTestId("preview")).toContainText("still here");
  await noKey(page).click();
  await expect(dialog).toBeVisible();
  // Found by its element: an open dialog hides the page from roles.
  await expect(page.locator("textarea")).toHaveValue("still **here**");
});

test("a key is stored only once the service has accepted it", async ({ page, api }) => {
  let answer: "unavailable" | "accepted" = "unavailable";
  const trial = { name: "trial", prefix: "p", role: "reader" as const, expires_at: null };
  api.answer("get", "/keys/current", async () => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    return answer === "accepted"
      ? trial
      : refuse(503, "unavailable", "The service is unavailable.");
  });
  // No key: the key page, with the form the dialog had.
  await page.goto("/app/");
  await expect(page).toHaveURL(/\/app\/key$/);
  const form = page.getByRole("region", { name: "Enter your API key" });
  await page.getByRole("textbox", { name: "API key" }).fill("a-new-key");
  await page.keyboard.press("Enter");
  // While the check is under way, and after it fails, the form stays
  // and nothing is stored.
  await expect(form).toBeVisible();
  expect(await storedKey(page)).toBeNull();
  await expect(page.getByRole("alert")).toHaveText(
    "The service is not available. The key could not be checked. Try again.",
  );
  await expect(form).toBeVisible();
  expect(await storedKey(page)).toBeNull();

  answer = "accepted";
  await page.keyboard.press("Enter");
  await expect(form).toBeHidden();
  await expect(page.getByRole("region", { name: "Key accepted" })).toContainText("trial");
  expect(await storedKey(page)).toBe("a-new-key");
  // And the header of every other page says whose key it is.
  await page.getByRole("link", { name: "Continue to reports" }).click();
  await expect(keyInUse(page, trial)).toHaveText("trial reader key");
});

test("a late refusal of an old key does not remove the key that replaced it", async ({ page, api }) => {
  await signIn(page, api);
  api.answer("get", "/techniques", async () => {
    // Refused, but only after the key has been replaced.
    await new Promise((resolve) => setTimeout(resolve, 800));
    return refuse(401, "unauthenticated", "A valid API key is required.");
  });
  await page.goto("/app/_trial/pickers");
  await page.getByRole("button", { name: "Filter by technique" }).click();
  await page.keyboard.type("sched");
  await expect(page.getByText("Searching…")).toBeVisible();
  // Another key takes its place while the request is on its way.
  await page.evaluate(() => sessionStorage.setItem("ltdb.key", "the-newer-key"));
  await expect(page.getByText("The techniques could not be read. Try again.")).toBeVisible();
  expect(await storedKey(page)).toBe("the-newer-key");
  await expect(keyDialog(page)).toBeHidden();
});

test("a search that fails for a passing reason is tried again by itself", async ({ page, api }) => {
  // The clock is the test's and stands still between the steps, so that
  // a slow machine cannot run a wait out by itself.
  const start = new Date("2026-11-13T10:00:00Z");
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
  await signIn(page, api);
  let down = true;
  api.answer("get", "/techniques", () =>
    down ? refuse(503, "unavailable", "The service is unavailable.") : SCHEDULED,
  );
  const failed = page.getByText("The techniques could not be read. Try again.");
  await page.goto("/app/_trial/pickers");
  await page.getByRole("button", { name: "Filter by technique" }).click();
  await page.getByRole("combobox", { name: "Technique" }).fill("sched");
  await expect(failed).toBeVisible();
  const asked = api.calls("get", "/techniques").length;
  // Still down after 5 seconds: asked once more, and then after 10.
  await page.clock.runFor(5000);
  await expect.poll(() => api.calls("get", "/techniques").length).toBe(asked + 1);
  // The second failure has been taken in before the clock moves on.
  await expect(page.getByText("Searching…")).toBeHidden();
  await expect(failed).toBeVisible();
  await page.clock.runFor(9000);
  expect(api.calls("get", "/techniques").length).toBe(asked + 1);
  down = false;
  await page.clock.runFor(1000);
  await expect(page.getByRole("option")).toHaveCount(3);
  expect(api.calls("get", "/techniques").length).toBe(asked + 2);
  // Answered: nothing more is asked.
  await page.clock.runFor(120_000);
  expect(api.calls("get", "/techniques").length).toBe(asked + 2);
});

test("after a search is refused for want of a key, the next key searches again", async ({ page, api }) => {
  await signIn(page, api);
  let refused = true;
  api.answer("get", "/techniques", () =>
    refused ? refuse(401, "unauthenticated", "A valid API key is required.") : SCHEDULED,
  );
  await page.goto("/app/_trial/pickers");
  await page.getByRole("button", { name: "Filter by technique" }).click();
  await page.getByRole("combobox", { name: "Technique" }).pressSequentially("sched");
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  expect(await storedKey(page)).toBeNull();
  const asked = api.calls("get", "/techniques").length;

  // Another key is accepted over the picker, which is still open under
  // the key dialog. The field was emptied when the key dialog took the
  // focus, so no failure of the old key is left showing.
  refused = false;
  await dialog.getByRole("textbox", { name: "API key" }).fill("the-next-key");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  const input = page.getByRole("combobox", { name: "Technique" });
  await expect(input).toBeVisible();
  await expect(page.getByText("The techniques could not be read. Try again.")).toHaveCount(0);
  await expect(page.getByText("The techniques cannot be read without a key.")).toHaveCount(0);
  expect(api.calls("get", "/techniques").length).toBe(asked);
  // The next search is made with the new key and is answered.
  await input.fill("sched");
  await expect(page.getByRole("option")).toHaveCount(3);
  const last = api.calls("get", "/techniques").at(-1)!;
  expect(last.key).toBe("the-next-key");
  expect(last.query["q"]).toEqual(["sched"]);
});

test("with no key in the tab a search asks the service nothing", async ({ page, api }) => {
  await signIn(page, api);
  api.answer("get", "/techniques", () =>
    refuse(401, "unauthenticated", "A valid API key is required."),
  );
  await page.goto("/app/_trial/pickers");
  await page.getByRole("button", { name: "Filter by technique" }).click();
  await page.getByRole("combobox", { name: "Technique" }).pressSequentially("sched");
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  // The key dialog is closed, once it has the focus, and the picker
  // opened again without a key.
  await expect(dialog.getByRole("textbox", { name: "API key" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  const asked = api.calls("get", "/techniques").length;
  const trigger = page.getByRole("button", { name: "Filter by technique" });
  if (!(await page.getByRole("combobox", { name: "Technique" }).isVisible())) await trigger.click();
  await page.getByRole("combobox", { name: "Technique" }).pressSequentially("cron");
  await expect(page.getByText("The techniques cannot be read without a key.")).toBeVisible();
  expect(api.calls("get", "/techniques").length).toBe(asked);
  await expect(dialog).toBeHidden();
});

test("closing the list ends its search: nothing is asked for a list that is not shown", async ({
  page,
  api,
}) => {
  const start = new Date("2026-11-13T10:00:00Z");
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
  await signIn(page, api);
  let down = false;
  api.answer("get", "/techniques", () =>
    down ? refuse(503, "unavailable", "The service is unavailable.") : SCHEDULED,
  );
  await page.goto("/app/_trial/pickers");
  // A technique is chosen and applied.
  const trigger = page.getByRole("button", { name: "Filter by technique" });
  await trigger.click();
  const input = page.getByRole("combobox", { name: "Technique" });
  await input.fill("sched");
  await expect(page.getByRole("option")).toHaveCount(3);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(input).toHaveValue("T1053 Scheduled Task/Job");
  await page.getByRole("button", { name: "Apply" }).click();
  // The clock is the test's: the dialog's leaving needs it moved.
  await page.clock.runFor(1000);
  await expect(page.getByRole("dialog")).toBeHidden();

  // Opened again, another search fails, and Escape closes the list. The
  // field goes back to the chosen technique; the dialog stays.
  await trigger.click();
  down = true;
  await input.fill("cron");
  await expect(page.getByText("The techniques could not be read. Try again.")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.clock.runFor(1000);
  await expect(page.getByText("The techniques could not be read. Try again.")).toBeHidden();
  await expect(page.getByRole("dialog", { name: "Filter by technique" })).toBeVisible();
  await expect(input).toHaveValue("T1053 Scheduled Task/Job");
  const asked = api.calls("get", "/techniques").length;
  await page.clock.runFor(200_000);
  expect(api.calls("get", "/techniques").length).toBe(asked);
});

test("the list opened again on a chosen technique shows it, and says nothing was not found", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  api.answer("get", "/techniques", SCHEDULED);
  await page.goto("/app/_trial/pickers");
  await page.getByRole("button", { name: "Filter by technique" }).click();
  const input = page.getByRole("combobox", { name: "Technique" });
  await input.fill("sched");
  await expect(page.getByRole("option")).toHaveCount(3);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(input).toHaveValue("T1053 Scheduled Task/Job");
  await expect(page.getByRole("option")).toHaveCount(0);
  const asked = api.calls("get", "/techniques").length;

  // Opened again by keyboard: the chosen technique is in the list, and
  // the label in the field is not taken for a search that found nothing.
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("option", { name: /T1053 Scheduled Task\/Job/ })).toBeVisible();
  await expect(page.getByText(/Nothing found/)).toHaveCount(0);
  expect(api.calls("get", "/techniques").length).toBe(asked);

  // Typing again searches again.
  await input.fill("cron");
  await expect(page.getByRole("option")).toHaveCount(3);
  expect(api.calls("get", "/techniques").at(-1)!.query["q"]).toEqual(["cron"]);
});

test("Escape closes an empty list first and the dialog second", async ({ page, api }) => {
  await signIn(page, api);
  let down = false;
  api.answer("get", "/techniques", () =>
    down ? refuse(503, "unavailable", "The service is unavailable.") : [],
  );
  await page.goto("/app/_trial/pickers");
  const trigger = page.getByRole("button", { name: "Filter by technique" });
  const dialog = page.getByRole("dialog", { name: "Filter by technique" });
  const input = page.getByRole("combobox", { name: "Technique" });

  // Nothing found.
  await trigger.click();
  await input.fill("zzz");
  const nothing = page.getByText('Nothing found for "zzz".');
  await expect(nothing).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(nothing).toBeHidden();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  // A search that failed.
  down = true;
  await trigger.click();
  await input.fill("boom");
  const failed = page.getByText("The techniques could not be read. Try again.");
  await expect(failed).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(failed).toBeHidden();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});
