// What the tests of a report's writes share: opening the page with its
// reads answered, the page's parts, and the answers of a service that
// refuses.
import type { Locator, Page } from "@playwright/test";
import { OPERATOR, type CurrentKey } from "../data/keys";
import { answerReport, ID, type Given } from "../data/report";
import { expect, refuse, signIn } from "../fixtures";
import type { Api } from "./api";

export const START = new Date("2026-11-13T10:00:00Z");
export const ADDRESS = `/app/reports/${ID}`;

export const down = () => refuse(503, "unavailable", "The service is temporarily unavailable.");
export const broken = () => refuse(500, "internal", "Internal error.");
export const limited = (seconds: number) =>
  refuse(429, "rate_limited", "Too many requests.", undefined, { "Retry-After": String(seconds) });
export const unauthenticated = () => refuse(401, "unauthenticated", "A valid API key is required.");
export const forbidden = () =>
  refuse(403, "forbidden", "This API key's role does not allow the request.");
export const conflict = (message: string, field?: string) =>
  refuse(409, "conflict", message, field === undefined ? undefined : [{ field, message }]);
export const invalid = (fields: { field: string; message: string }[]) =>
  refuse(422, "invalid_request", "The request is not valid.", fields);
export const notFound = (what = "Report") => refuse(404, "not_found", `${what} not found.`);

/** What the page says of a write refused for want of the role. */
export const NOT_ALLOWED = "This key is not allowed to do that. An operator key is needed.";
/** Markup that must show as text wherever the service's words are shown. */
export const MARKUP = '<img src=x onerror=alert(1)> **bold** [link](javascript:alert(1))';

export async function open(
  page: Page,
  api: Api,
  given: Given & { who?: CurrentKey; address?: string } = {},
): Promise<void> {
  await signIn(page, api, given.who ?? OPERATOR);
  answerReport(api, given);
  await page.goto(given.address ?? ADDRESS);
  await expect(page.locator("main h1")).toBeVisible();
}

/** The page's clock stopped before it opens; the test moves it. */
export async function stopClock(page: Page): Promise<void> {
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
}

export const main = (page: Page) => page.locator("main");
export const title = (page: Page) => page.locator("main h1");
export const cards = (page: Page) => page.locator('section[aria-label="Behaviors"] > button');
export const details = (page: Page) => page.getByRole("dialog", { name: "Report details" });
export const panel = (page: Page) => page.getByRole("dialog", { name: /^Behavior B\d+ · / });
export const dialog = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
// By their markup: an open dialog hides the page from roles.
export const menuButton = (page: Page) => page.locator('main button[aria-label="More actions"]');
export const item = (page: Page, name: string) => page.getByRole("menuitem", { name, exact: true });
export const jobNotice = (page: Page) =>
  page.locator("main [role=status]").filter({ hasText: "as job #" });
/** The line under the header's buttons: what a write came to whose place is gone. */
export const said = (page: Page) => page.locator("main h1 ~ div [role=alert]");
/** The notices at the top of the page. */
export const topNotices = (page: Page) => page.locator("main > [role=status]");

export const reads = (api: Api) => api.calls("get", "/reports/{report_id}");
export const evidenceReads = (api: Api) => api.calls("get", "/reports/{report_id}/evidence");
/** Every request that was not a read, as "METHOD /path". */
export const writes = (api: Api) => api.log().filter((line) => !line.startsWith("GET "));

/** Opens the "⋯" menu and chooses an item. `paused` is for a page whose
    clock is stopped: the menu opens only as the clock moves. */
export async function choose(page: Page, name: string, paused = false): Promise<void> {
  await menuButton(page).click();
  if (paused) await page.clock.runFor(500);
  await item(page, name).click();
}

/** A button that cannot be pressed now: its write is under way. */
export async function expectBusy(button: Locator, busy = true): Promise<void> {
  await expect(button).toHaveAttribute("aria-disabled", busy ? "true" : "false");
}

/** Waits for a dialog to have closed on a page whose clock is stopped:
    it finishes closing only as the clock moves, and the press that
    closes it may be taken up a moment after the clock was moved. */
export async function closes(page: Page, closing: Locator): Promise<void> {
  await expect(async () => {
    await page.clock.runFor(500);
    await expect(closing).toBeHidden({ timeout: 500 });
  }).toPass();
}

/** The key in use, in the header, by its markup: found also while a
    dialog is open over the page and hides it from roles. */
export function keyShown(page: Page, who: CurrentKey): Locator {
  return page.locator(
    `header a[aria-label="Key in use: ${who.name}, ${who.role} key. Open the key page"]`,
  );
}

/** Enters a key in the key dialog and waits until it is the key in use
    and the dialog is closed, on a page whose clock is stopped. */
export async function enterKey(page: Page, key: string, who: CurrentKey): Promise<void> {
  const asking = page.getByRole("dialog", { name: "Enter your API key again" });
  await asking.getByRole("textbox", { name: "API key" }).fill(key);
  await page.keyboard.press("Enter");
  await expect(keyShown(page, who)).toBeAttached();
  await closes(page, asking);
}

/** A dialog by its title and markup: found also while the key dialog is
    open over it and hides it from roles. */
export function under(page: Page, heading: string): Locator {
  return page.locator("[role=dialog]").filter({ has: page.locator("h2", { hasText: heading }) });
}

/** Waits for the key dialog to be open and to hold the focus, on a page
    whose clock is stopped: the focus goes into it only as the clock
    moves, and until then a key pressed goes to what is under it. */
export async function keyAsked(page: Page): Promise<void> {
  const asking = page.getByRole("dialog", { name: "Enter your API key again" });
  await expect(async () => {
    await page.clock.runFor(200);
    await expect(asking.getByRole("textbox", { name: "API key" })).toBeFocused({ timeout: 500 });
  }).toPass();
}

/** Escape as it arrives when the focus is still in `where`: in the moment
    after another dialog has opened over it and before the focus has gone
    into that one. */
export async function escapeIn(where: Locator): Promise<void> {
  await where.evaluate((element) =>
    element.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })),
  );
}
