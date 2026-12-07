// What the tests of the review queue share: opening the page with its reads
// answered, the page's parts, and the answers of a service that refuses.
import type { Locator, Page } from "@playwright/test";
import { OPERATOR, type CurrentKey } from "../data/keys";
import { answerQueue, NOW, type Queue } from "../data/queue";
import { expect, refuse, signIn } from "../fixtures";
import type { Api } from "./api";

export const ADDRESS = "/app/review";

export const down = () => refuse(503, "unavailable", "The service is temporarily unavailable.");
export const broken = () => refuse(500, "internal", "Internal error.");
export const limited = (seconds: number) =>
  refuse(429, "rate_limited", "Too many requests.", undefined, { "Retry-After": String(seconds) });
export const unauthenticated = () => refuse(401, "unauthenticated", "A valid API key is required.");
export const forbidden = () =>
  refuse(403, "forbidden", "This API key's role does not allow the request.");
export const conflict = (message: string, field?: string) =>
  refuse(409, "conflict", message, field === undefined ? undefined : [{ field, message }]);
export const invalid = (message: string, fields?: { field: string; message: string }[]) =>
  refuse(422, "invalid_request", message, fields);

/** Markup that must show as text wherever the service's words are shown. */
export const MARKUP = '<img src=x onerror=alert(1)> **bold** [link](javascript:alert(1))';

export type Given = Queue & { who?: CurrentKey; address?: string; timed?: boolean };

/** Opens the queue with its reads answered. The time is the fixtures',
    so that "waiting 4 d" is what the rows say; with `timed` the page's
    clock is stopped as well, and the test moves it. */
export async function open(page: Page, api: Api, given: Given = {}): Promise<void> {
  if (given.timed === true) {
    await page.clock.install({ time: NOW });
    await page.clock.pauseAt(new Date(NOW.getTime() + 1000));
  } else {
    await page.clock.setFixedTime(NOW);
  }
  await signIn(page, api, given.who ?? OPERATOR);
  answerQueue(api, given);
  await page.goto(given.address ?? ADDRESS);
  await expect(page.locator("main h1")).toHaveText("Review queue");
}

/** Moves a stopped clock on, a second at a time, until `check` holds:
    the read before may have been answered a moment after the clock was
    set, so one move is not always enough. */
export async function until(page: Page, check: () => void | Promise<void>): Promise<void> {
  await expect(async () => {
    await page.clock.runFor(1000);
    await check();
  }).toPass({ intervals: [20] });
}

// By their markup: a picker's open list, and the key dialog, hide the page from roles.
export const lead = (page: Page) => page.locator("main h1 + p");
export const chips = (page: Page) => page.locator('main [role=group][aria-label="Show"] button');
export const chip = (page: Page, name: string) =>
  page.locator('main [role=group][aria-label="Show"] button', { hasText: name });
type SectionId = "drafts" | "figures" | "names" | "decided" | "failed";
export const section = (page: Page, id: SectionId) =>
  page.locator(`main section[aria-labelledby="queue-${id}"]`);
export const heading = (page: Page, id: SectionId) => page.locator(`#queue-${id}`);
/** The rows of "Text to confirm" or "Figures to select". */
export const waitingRows = (page: Page, id: "drafts" | "figures") =>
  section(page, id).locator("> div > div");
/** The rows of "Names to resolve". */
export const nameRows = (page: Page) =>
  section(page, "names").locator("div[tabindex]").locator("xpath=..");
/** One name's row, by the name as written. */
export const nameRow = (page: Page, written: string) =>
  nameRows(page).filter({ has: page.locator("div[tabindex] span", { hasText: new RegExp(`^${escape(written)}$`) }) });
/** The rows of "Decided by a model". */
export const decidedRows = (page: Page) =>
  section(page, "decided").locator("div[tabindex]").locator("xpath=..");
/** One of them, by the name as written. */
export const decidedRow = (page: Page, written: string) =>
  decidedRows(page).filter({ has: page.locator("div[tabindex] span", { hasText: new RegExp(`^${escape(written)}$`) }) });

// A name's row has three parts, and a fourth while it is open.
/** The name as written, its kind, and the line that says where it is. */
export const nameText = (row: Locator) => row.locator("> div[tabindex]");
/** What a model answered about the name or, with no answer to show, its candidates. */
export const answerPart = (row: Locator) => row.locator("> div").nth(1);
/** The row's own buttons, the chip of a decision, and a refusal beside them. */
export const acts = (row: Locator) => row.locator("> div").nth(2);
/** The other choices, or a form, opened under the row. */
export const others = (row: Locator) => row.locator("> div").nth(3);
/** The button that opens a row's other choices, and closes them. */
export const toggle = (row: Locator) => acts(row).locator("button[aria-expanded]");
/** One of the two groups of the other choices. */
export const group = (row: Locator, name: "It is an entity" | "It is not an entity") =>
  others(row).locator(`[role=group][aria-label="${name}"]`);
/** The chip of a name that was decided on the page. */
export const decidedChip = (row: Locator) => acts(row).locator("> span:not([role])");

/** Opens a row's other choices with its button, which then reads "Close". */
export async function openChoices(row: Locator): Promise<void> {
  await expect(toggle(row)).toHaveAttribute("aria-expanded", "false");
  await toggle(row).click();
  await expect(toggle(row)).toHaveAttribute("aria-expanded", "true");
  await expect(toggle(row)).toHaveText("Close");
}

/** A choice of a row, by its words. One that is not on the row itself is
    among the other choices, which are opened for it. */
export async function choice(row: Locator, name: string): Promise<Locator> {
  const wanted = button(row, name);
  if ((await wanted.count()) === 0) await openChoices(row);
  await expect(wanted).toHaveCount(1);
  return wanted;
}
/** The failed reports' rows. */
export const failedRows = (page: Page) =>
  section(page, "failed").locator("> div").filter({ has: page.locator("span") });
export const more = (page: Page) => section(page, "names").locator("button", { hasText: /^Show .*more name/ });
/** The notices at the top of the page. */
export const notices = (page: Page) => page.locator("main > [role=status]");
/** A row's button, by its words. */
export const button = (row: Locator, name: string) =>
  row.locator("button", { hasText: new RegExp(`^${escape(name)}$`) });

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const countReads = (api: Api) => api.calls("get", "/counts");
export const listReads = (api: Api) => api.calls("get", "/reports");
/** The reads of the names that wait. */
export const nameReads = (api: Api) =>
  api.calls("get", "/mentions").filter((call) => call.query["decided_by"] === undefined);
/** The reads of the names a model decided. */
export const decidedReads = (api: Api) =>
  api.calls("get", "/mentions").filter((call) => call.query["decided_by"] !== undefined);
export const resolves = (api: Api) => api.calls("post", "/mentions/{mention_id}/resolve");
export const reopens = (api: Api) => api.calls("post", "/mentions/{mention_id}/reopen");
export const retries = (api: Api) => api.calls("post", "/jobs/{job_id}/retry");
/** Every request that was not a read, as "METHOD /path". */
export const writes = (api: Api) => api.log().filter((line) => !line.startsWith("GET "));

/** A button that cannot be pressed now: its write is under way. */
export async function expectBusy(control: Locator, busy = true): Promise<void> {
  await expect(control).toHaveAttribute("aria-disabled", busy ? "true" : "false");
}
