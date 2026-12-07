// What the tests of Confirm text share: opening the page with its reads
// answered, the page's parts, and what it sent.
import type { Locator, Page } from "@playwright/test";
import { OPERATOR, type CurrentKey } from "../data/keys";
import { answerReviewText, ID, NOW, TITLE, type Given as Answers } from "../data/reviewText";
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

export const address = (id: number = ID) => `/app/review/${id}/text`;

export type Given = Answers & {
  who?: CurrentKey;
  id?: number;
  timed?: boolean;
  title?: string;
  /** Leaves the page as it opens, on the Preview alone. */
  reading?: boolean;
};

/** Opens the page with its reads answered, waits for the draft and opens
    the editor ("Edit text"); with `reading` the page is left as it opens.
    With `timed` the page's clock is stopped, and the test moves it. */
export async function open(page: Page, api: Api, given: Given = {}): Promise<void> {
  if (given.timed === true) {
    await page.clock.install({ time: NOW });
    await page.clock.pauseAt(new Date(NOW.getTime() + 1000));
  } else {
    await page.clock.setFixedTime(NOW);
  }
  await signIn(page, api, given.who ?? OPERATOR);
  answerReviewText(api, given);
  await page.goto(address(given.id));
  await expect(title(page)).toHaveText(given.title ?? TITLE);
  await expect(preview(page)).toBeVisible();
  if (given.reading !== true) await openEditor(page);
}

// By their markup: a dialog hides the page from roles.
export const top = (page: Page) => page.locator("main > div:has(> a)").first();
export const back = (page: Page) => page.locator("main a", { hasText: "← Review queue" });
export const place = (page: Page) => top(page).locator("span");
export const skip = (page: Page) => page.locator("main a", { hasText: "Skip to next draft →" });
export const title = (page: Page) => page.locator("main > div > h1");
export const chip = (page: Page) => page.locator("main > div > h1 + span");
export const meta = (page: Page) => page.locator("main > div > h1 ~ span").nth(1);
export const pane = (page: Page, name: "Converter output" | "Draft Markdown" | "Preview") =>
  page.locator(`main section[aria-label="${name}"]`);
export const converted = (page: Page) => pane(page, "Converter output").locator("pre");
export const area = (page: Page) => page.locator("#rt-draft");
export const gutter = (page: Page, name: "Converter output" | "Draft Markdown") =>
  pane(page, name).locator('[aria-hidden="true"]');
export const preview = (page: Page) => page.getByTestId("preview");
export const download = (page: Page) =>
  page.locator("main section button", { hasText: /^Download original/ });
/** "Edit text", or "Show Markdown" once the text can no longer be changed. */
export const editText = (page: Page) =>
  pane(page, "Preview").locator("button", { hasText: /^(Edit text|Show Markdown)$/ });
export const closeEditor = (page: Page) =>
  pane(page, "Draft Markdown").locator("button", { hasText: /^Close editor$/ });
/** One of the two buttons that choose what stands beside the editor. */
export const side = (page: Page, name: "Preview" | "Converter output") =>
  page.locator('main [role=group][aria-label="Beside the draft"] button', {
    hasText: new RegExp(`^${name}$`),
  });
/** Opens the editor on a page that was reached by its address or a link. */
export async function openEditor(page: Page): Promise<void> {
  await editText(page).click();
  await expect(area(page)).toBeVisible();
}
/** Puts the converter's output beside the editor. */
export async function showConverted(page: Page): Promise<void> {
  await side(page, "Converter output").click();
  await expect(pane(page, "Converter output")).toBeVisible();
}
export const find = (page: Page) => pane(page, "Draft Markdown").locator("button", { hasText: /^Find$/ });
export const restore = (page: Page) =>
  pane(page, "Draft Markdown").locator("button", { hasText: /^Restore conversion$/ });
export const findRow = (page: Page) => pane(page, "Draft Markdown").locator("[role=search]");
export const findField = (page: Page) => findRow(page).locator("input");
export const findCount = (page: Page) => findRow(page).locator("[role=status]");
export const findButton = (page: Page, name: "Previous" | "Next" | "Close") =>
  findRow(page).locator("button", { hasText: new RegExp(`^${name}$`) });

/** The bar at the foot of the window. */
export const bar = (page: Page) => page.locator("main ~ div").first();
export const barState = (page: Page) => bar(page).locator("span[role=status]");
export const alert = (page: Page) => bar(page).locator("[role=alert]");
export const reject = (page: Page) => bar(page).locator("button", { hasText: /^Reject report…$/ });
export const save = (page: Page) => bar(page).locator("button", { hasText: /^Save draft$/ });
export const confirmText = (page: Page) => bar(page).locator("button", { hasText: /^Confirm text…$/ });
export const loadSaved = (page: Page) =>
  bar(page).locator("button", { hasText: /^Load the saved draft$/ });
export const cannot = (page: Page) => bar(page).locator("p[role=status]");
export const enterKey = (page: Page) => bar(page).locator("button", { hasText: /^Enter a key$/ });
export const notices = (page: Page) => page.locator("main > [role=status]");

export const freeze = (page: Page) => page.getByRole("dialog", { name: "Confirm and freeze this text?" });
export const rejecting = (page: Page) => page.getByRole("dialog", { name: "Reject this report?" });
export const replace = (page: Page) => page.getByRole("dialog", { name: "Replace your text?" });
export const leave = (page: Page) => page.getByRole("dialog", { name: "Leave this page?" });

/** A button of a dialog, by its words. */
export const button = (within: Locator, name: string) => within.getByRole("button", { name, exact: true });

export const reportReads = (api: Api) => api.calls("get", "/reports/{report_id}");
export const listReads = (api: Api) => api.calls("get", "/reports");
export const draftReads = (api: Api) => api.calls("get", "/reports/{report_id}/draft");
export const convertedReads = (api: Api) => api.calls("get", "/reports/{report_id}/converted");
export const saves = (api: Api) => api.calls("put", "/reports/{report_id}/draft");
export const confirms = (api: Api) => api.calls("post", "/reports/{report_id}/confirm");
export const deletes = (api: Api) => api.calls("delete", "/reports/{report_id}");
export const originals = (api: Api) => api.calls("get", "/reports/{report_id}/original");
/** Every request that was not a read, as "METHOD /path". */
export const writes = (api: Api) => api.log().filter((line) => !line.startsWith("GET "));

/** Types at the end of the draft, as an operator does. */
export async function type(page: Page, text: string): Promise<void> {
  await area(page).focus();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(text);
}

/** The text selected in the text area. */
export function selected(page: Page): Promise<string> {
  return area(page).evaluate((field: HTMLTextAreaElement) =>
    field.value.slice(field.selectionStart, field.selectionEnd),
  );
}
