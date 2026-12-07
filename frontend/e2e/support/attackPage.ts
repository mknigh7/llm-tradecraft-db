// What the tests of ATT&CK releases share: opening the page with its reads
// answered, its parts, and the answers of a service that refuses.
import type { Locator, Page } from "@playwright/test";
import { answerAttack, NOW, Service } from "../data/attack";
import { OPERATOR, type CurrentKey } from "../data/keys";
import { expect, signIn } from "../fixtures";
import type { Api } from "./api";

export {
  broken,
  button,
  closes,
  conflict,
  down,
  enterKey,
  expectBusy,
  forbidden,
  invalid,
  keyAsked,
  limited,
  MARKUP,
  NOT_ALLOWED,
  unauthenticated,
  under,
  until,
} from "./entitiesPage";

export const ADDRESS = "/app/attack";

export type Given = { who?: CurrentKey; timed?: boolean; service?: Service };

/** Fixes the page's time at the fixtures', or with `timed` stops its
    clock there, for the test to move. */
export async function clock(page: Page, timed: boolean | undefined): Promise<void> {
  if (timed === true) {
    await page.clock.install({ time: NOW });
    await page.clock.pauseAt(new Date(NOW.getTime() + 1000));
  } else {
    await page.clock.setFixedTime(NOW);
  }
}

/** Opens the page with everything it reads and writes answered from a
    `Service`, which is given back. */
export async function open(page: Page, api: Api, given: Given = {}): Promise<Service> {
  await clock(page, given.timed);
  await signIn(page, api, given.who ?? OPERATOR);
  const service = answerAttack(api, given.service ?? new Service());
  await page.goto(ADDRESS);
  await expect(page.locator("main h1")).toHaveText("ATT&CK releases");
  return service;
}

/** For a check made again and again while a stopped clock is moved on. */
export const SOON = { timeout: 250 };

// The parts, by their markup: an open dialog hides the page from roles.
export const title = (page: Page) => page.locator("main h1");
export const top = (page: Page) => page.locator('main section[aria-label="ATT&CK releases"]');
export const importButton = (page: Page) => top(page).locator("button");
/** The notices of a read or a write that fails: amber, with their heading. */
export const notices = (page: Page) => page.locator("main > [role=status]:has(strong)");
/** The notices of what the page did: a release made current, imports queued. */
export const told = (page: Page) => page.locator("main > [role=status]:not(:has(strong))");
/** The line under the header: what a write came to whose dialog is closed. */
export const said = (page: Page) => page.locator("main > div > [role=alert]");
export const currentPart = (page: Page) => page.locator('main section[aria-labelledby="ar-cur"]');
export const mappings = (page: Page) => page.locator('main section[aria-labelledby="ar-remap"]');
/** The head and the text of "Mappings on other releases". */
export const behind = (page: Page) => mappings(page).locator("> div > div:not([role]) > div > p");
export const remapButton = (page: Page) => mappings(page).locator("button", { hasText: /^Remap to / });
export const remapNotice = (page: Page) => mappings(page).locator("[role=status]");
export const againButton = (page: Page) =>
  mappings(page).locator("button", { hasText: /^Queue the remap again$/ });
/** "Reports with mappings to check". */
export const toCheck = (page: Page) => mappings(page).locator("h3");
export const checkRows = (page: Page) => mappings(page).locator("h3 ~ div > div");
export const listPart = (page: Page) => page.locator('main section[aria-labelledby="ar-list"]');
export const listLabel = (page: Page) => page.locator("#ar-list");
export const rows = (page: Page) => listPart(page).locator("article");
/** A release's row, by its version. */
export const row = (page: Page, version: string) =>
  page.locator(`main article[aria-label="ATT&CK ${version}"]`);
/** What a row says, cell by cell: the seven values of its list. */
export async function cells(page: Page, version: string): Promise<string[]> {
  return row(page, version)
    .locator("dd")
    .evaluateAll((all) => all.map((one) => one.textContent ?? ""));
}
export const makeButton = (page: Page, version: string) =>
  row(page, version).locator("button", { hasText: /^Make current$/ });
export const how = (page: Page) => page.locator('main section[aria-labelledby="ar-how"] li');
export const dialog = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
export const dialogs = (page: Page) => page.locator("[role=dialog]");
export const importDialog = (page: Page) => dialog(page, "Import an ATT&CK release");
export const versionField = (page: Page) => page.locator("#ar-ver");
export const versionAlert = (page: Page) => page.locator("#ar-ver-error");
export const currentBox = (page: Page) => page.locator("#ar-cur-box");

export const versionReads = (api: Api) => api.calls("get", "/attack/versions");
export const jobReads = (api: Api) => api.calls("get", "/jobs/{job_id}");
/** The two requests that say whether a remap is under way. */
export const remapReads = (api: Api, state?: "queued" | "running") =>
  api
    .calls("get", "/jobs")
    .filter((call) => state === undefined || call.query["state"]?.[0] === state);
export const checkReads = (api: Api) => api.calls("get", "/reports");
export const imports = (api: Api) => api.calls("post", "/attack/imports");
export const makes = (api: Api) => api.calls("post", "/attack/versions/{version}/current");
export const remaps = (api: Api) => api.calls("post", "/attack/remaps");
/** Every request that was not a read, as "METHOD /path". */
export const writes = (api: Api) => api.log().filter((line) => !line.startsWith("GET "));

export type { Locator };
