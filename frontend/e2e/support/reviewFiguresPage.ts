// What the tests of Select figures share: opening the page with its reads
// answered, the page's parts, and what it sent.
import type { Locator, Page } from "@playwright/test";
import { OPERATOR, type CurrentKey } from "../data/keys";
import { answerReviewFigures, ID, NOW, TITLE, type Given as Answers } from "../data/reviewFigures";
import { expect, signIn } from "../fixtures";
import type { Api } from "./api";

export {
  broken,
  conflict,
  down,
  expectBusy,
  forbidden,
  invalid,
  limited,
  MARKUP,
  unauthenticated,
  until,
} from "./queuePage";
export { countUrls, pictures, sources, urls } from "./tabsPage";

export const address = (id: number = ID) => `/app/review/${id}/figures`;

export type Given = Answers & { who?: CurrentKey; id?: number; timed?: boolean; title?: string };

/** Opens the page with its reads answered and waits for the figures.
    With `timed` the page's clock is stopped, and the test moves it. */
export async function open(page: Page, api: Api, given: Given = {}): Promise<void> {
  if (given.timed === true) {
    await page.clock.install({ time: NOW });
    await page.clock.pauseAt(new Date(NOW.getTime() + 1000));
  } else {
    await page.clock.setFixedTime(NOW);
  }
  await signIn(page, api, given.who ?? OPERATOR);
  answerReviewFigures(api, given);
  await page.goto(address(given.id));
  await expect(title(page)).toHaveText(given.title ?? TITLE);
  await expect(bar(page)).toBeVisible();
}

// By their markup: the viewer and the key dialog hide the page from roles.
export const top = (page: Page) => page.locator("main > div:has(> a)").first();
export const back = (page: Page) => page.locator("main a", { hasText: "← Review queue" });
export const place = (page: Page) => top(page).locator("span");
export const skip = (page: Page) => page.locator("main a", { hasText: "Skip to next report →" });
export const title = (page: Page) => page.locator("main > div > h1");
export const chip = (page: Page) => page.locator("main > div > h1 + span");
export const meta = (page: Page) => page.locator("main > div > h1 ~ span").nth(1);
/** The cards, in the order drawn. */
export const cards = (page: Page) => page.locator("main article");
export const card = (page: Page, ordinal: number) => page.locator(`main article[data-figure="${ordinal}"]`);
/** A card's box: the button that opens the viewer. */
export const box = (page: Page, ordinal: number) => card(page, ordinal).locator("button[aria-haspopup=dialog]");
/** The three lines under a card's box: caption, numbers, note. */
export const words = (page: Page, ordinal: number) => card(page, ordinal).locator("> div").first().locator("> span");
export const note = (page: Page, ordinal: number) => words(page, ordinal).nth(2);
/** "Decision for F1", on the card. */
export const decision = (page: Page, ordinal: number) => card(page, ordinal).locator("> [role=group]");
export const keep = (within: Locator) => within.locator("button", { hasText: /^Keep$/ });
export const drop = (within: Locator) => within.locator("button", { hasText: /^Drop$/ });
/** What a card says its decision was refused with. */
export const refusedOn = (page: Page, ordinal: number) => card(page, ordinal).locator("> span [role=alert]");
/** What stands for a card's buttons once nothing can be sent. */
export const settled = (page: Page, ordinal: number) => decision(page, ordinal).locator("span");

/** The bar at the foot of the window. */
export const bar = (page: Page) => page.locator("main ~ div").first();
export const counts = (page: Page) => bar(page).locator("span", { hasText: /kept · / }).first();
export const blocked = (page: Page) => bar(page).locator("span", { hasText: /^Decide the remaining/ });
export const confirm = (page: Page) => bar(page).locator("button", { hasText: /^Confirm selection · / });
export const alert = (page: Page) => bar(page).locator("> div > [role=alert]");
export const cannot = (page: Page) => bar(page).locator("p[role=status]");
export const enterKey = (page: Page) => bar(page).locator("button", { hasText: /^Enter a key$/ });
export const notices = (page: Page) => page.locator("main > [role=status]");

export const viewer = (page: Page) => page.getByRole("dialog", { name: /^Figure \d+ of \d+$/ });
/** "Decision for F3", in the viewer. */
export const viewerDecision = (page: Page) => viewer(page).locator("[role=group]");
export const viewerButton = (page: Page, name: "Previous figure" | "Next figure" | "Close") =>
  viewer(page).getByRole("button", { name, exact: true });
export const viewerRefused = (page: Page) => viewer(page).locator("[role=alert]");
/** Waits until the viewer takes a press again after it went on to the
    next figure by itself (src/review/figures.ts, `MOVED_ON_MS`). */
export const movedOn = (page: Page) => page.waitForTimeout(350);

export const reportReads = (api: Api) => api.calls("get", "/reports/{report_id}");
export const waitingReads = (api: Api) => api.calls("get", "/reports");
export const listReads = (api: Api) => api.calls("get", "/reports/{report_id}/figures");
export const imageReads = (api: Api) => api.calls("get", "/reports/{report_id}/figures/{ordinal}/image");
export const decisions = (api: Api) => api.calls("put", "/reports/{report_id}/figures/{ordinal}");
export const confirms = (api: Api) => api.calls("post", "/reports/{report_id}/figures/confirm");
/** Every request that was not a read, as "METHOD /path". */
export const writes = (api: Api) => api.log().filter((line) => !line.startsWith("GET "));

/** Which of a group's two buttons is pressed: "keep", "drop" or null. */
export async function pressed(group: Locator): Promise<"keep" | "drop" | null> {
  const kept = await keep(group).getAttribute("aria-pressed");
  const dropped = await drop(group).getAttribute("aria-pressed");
  return kept === "true" ? "keep" : dropped === "true" ? "drop" : null;
}
