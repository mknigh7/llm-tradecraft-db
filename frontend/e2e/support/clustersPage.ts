// What the tests of Clusters share: opening the page with its reads
// answered, its parts, and the answers of a service that refuses.
import type { Locator, Page } from "@playwright/test";
import { answerClusters, Service } from "../data/clusters";
import { OPERATOR, type CurrentKey } from "../data/keys";
import { expect, signIn } from "../fixtures";
import type { Api } from "./api";
import { clock } from "./entitiesPage";

export {
  broken,
  button,
  closes,
  conflict,
  dialog,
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

export const LIST = "/app/clusters";
export const address = (id: number) => `/app/clusters/${id}`;

export type Given = { who?: CurrentKey; timed?: boolean; address?: string; service?: Service };

/** Opens Clusters with everything it reads and writes answered from a
    `Service`, which is given back. With `timed` the page's clock is
    stopped, and the test moves it. */
export async function open(page: Page, api: Api, given: Given = {}): Promise<Service> {
  await clock(page, given.timed);
  await signIn(page, api, given.who ?? OPERATOR);
  const service = answerClusters(api, given.service ?? new Service());
  await page.goto(given.address ?? LIST);
  await expect(page.locator("main h1")).toHaveText("Clusters");
  return service;
}

// The parts, by their markup: an open dialog hides the page from roles.
export const title = (page: Page) => page.locator("main h1");
export const notices = (page: Page) =>
  page.locator("main > [role=status], main > [data-notices] > [role=status]");
/** The line under the header: what a write came to whose form is closed. */
export const said = (page: Page) => page.locator("main > div > [role=alert]");
export const newButton = (page: Page) => page.locator("main > div > button", { hasText: /^New cluster$/ });
export const newForm = (page: Page) => page.locator("main > form");
export const newField = (page: Page) => page.locator("#cl-new");
export const newAlert = (page: Page) => page.locator("#cl-new-error");
export const list = (page: Page) => page.locator('main nav[aria-label="Clusters"]');
export const rows = (page: Page) => list(page).locator("a");
/** A row, by the cluster's name. */
export const row = (page: Page, name: string) =>
  list(page).locator("a").filter({ has: page.locator("span:first-child", { hasText: new RegExp(`^${escape(name)}$`) }) });
export const shownRow = (page: Page) => list(page).locator('a[aria-current="true"]');
export const listNote = (page: Page) => list(page).locator("> span");
/** The cluster shown. */
export const cluster = (page: Page) => page.locator("main section");
export const clusterName = (page: Page) => page.locator("main section h2");
export const panel = (page: Page) => page.locator("main section > form");
export const renameButton = (page: Page) => panel(page).locator("button", { hasText: /^Rename$/ });
export const notes = (page: Page) => page.locator("#cl-notes");
export const saveButton = (page: Page) => panel(page).locator("button", { hasText: /^Save notes$/ });
/** "Reports in this cluster" and "Evidence side by side". */
export const blocks = (page: Page) => page.locator("main section > div");
export const membersBlock = (page: Page) => blocks(page).nth(0);
export const members = (page: Page) =>
  membersBlock(page).locator("> div > div").filter({ has: page.locator("a") });
/** A member's row, by the report's title. */
export const member = (page: Page, heading: string) =>
  members(page).filter({ has: page.locator("a", { hasText: new RegExp(`^${escape(heading)}$`) }) });
export const findField = (page: Page) => page.locator("#cl-find");
export const findButton = (page: Page) => page.locator("main section form:has(#cl-find) button");
/** The reports "Find" listed. */
export const found = (page: Page) =>
  membersBlock(page).locator("> div > div").filter({ has: page.locator("#cl-find") }).locator("> div");
export const foundRow = (page: Page, heading: string) =>
  found(page).filter({ has: page.locator("span > span:first-child", { hasText: new RegExp(`^${escape(heading)}$`) }) });
export const evidenceBlock = (page: Page) => blocks(page).nth(1);
export const evidence = (page: Page) => evidenceBlock(page).locator("a");
export const moreButton = (page: Page) => evidenceBlock(page).locator("button");

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const listReads = (api: Api) => api.calls("get", "/clusters");
export const clusterReads = (api: Api) => api.calls("get", "/clusters/{cluster_id}");
export const finds = (api: Api) => api.calls("get", "/reports");
export const creates = (api: Api) => api.calls("post", "/clusters");
export const updates = (api: Api) => api.calls("patch", "/clusters/{cluster_id}");
export const assigns = (api: Api) => api.calls("put", "/reports/{report_id}/cluster");
/** Every request that was not a read, as "METHOD /path". */
export const writes = (api: Api) => api.log().filter((line) => !line.startsWith("GET "));

/** A member's "Remove", by its label. */
export const removeButton = (page: Page, heading: string): Locator =>
  page.locator(`main section button[aria-label="Remove ${heading} from the cluster"]`);
