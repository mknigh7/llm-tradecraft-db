// What the tests of Entities share: opening the page with its reads
// answered, its parts, and the answers of a service that refuses.
import type { Locator, Page } from "@playwright/test";
import { NOW } from "../data/campaigns";
import { answerEntities, Service, type EntityKind } from "../data/entities";
import { OPERATOR, type CurrentKey } from "../data/keys";
import { expect, refuse, signIn } from "../fixtures";
import type { Api } from "./api";

export { closes, enterKey, expectBusy, keyAsked } from "./reportPage";
export { until } from "./queuePage";

export const LIST = "/app/entities";
export const address = (kind: EntityKind, id: number, q = "", source = "") => {
  const params = new URLSearchParams();
  if (source !== "") params.set("source", source);
  if (q !== "") params.set("q", q);
  const written = params.toString();
  return `/app/entities/${kind}/${id}${written === "" ? "" : `?${written}`}`;
};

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

/** What the page says of a write refused for want of the role. */
export const NOT_ALLOWED = "This key is not allowed to do that. An operator key is needed.";
/** Markup that must show as text wherever the service's words are shown. */
export const MARKUP = '<img src=x onerror=alert(1)> **bold** [link](javascript:alert(1))';

export type Given = {
  who?: CurrentKey;
  timed?: boolean;
  address?: string;
  service?: Service;
  waiting?: number;
};

export async function clock(page: Page, timed: boolean | undefined): Promise<void> {
  if (timed === true) {
    await page.clock.install({ time: NOW });
    await page.clock.pauseAt(new Date(NOW.getTime() + 1000));
  } else {
    await page.clock.setFixedTime(NOW);
  }
}

/** Opens Entities with everything it reads and writes answered from a
    `Service`, which is given back. With `timed` the page's clock is
    stopped, and the test moves it. */
export async function open(page: Page, api: Api, given: Given = {}): Promise<Service> {
  await clock(page, given.timed);
  await signIn(page, api, given.who ?? OPERATOR);
  const service = answerEntities(api, given.service ?? new Service(), { waiting: given.waiting });
  await page.goto(given.address ?? LIST);
  await expect(page.locator("main h1")).toHaveText("Entities");
  return service;
}

// The parts, by their markup: an open dialog hides the page from roles.
export const title = (page: Page) => page.locator("main h1");
/** The notice of the names that wait. */
export const waitingNotice = (page: Page) =>
  page.locator("main > [role=status]", { hasText: "waiting to be resolved" });
/** The notices at the top of the page, but for the one above. */
export const notices = (page: Page) =>
  page
    .locator("main > [role=status], main > [data-notices] > [role=status]")
    .filter({ hasNotText: "waiting to be resolved" });
export const kinds = (page: Page) => page.locator('main [role=group][aria-label="Kind"] button');
export const kind = (page: Page, name: string) =>
  page.locator('main [role=group][aria-label="Kind"] button', { hasText: new RegExp(`^${name}\\d`) });
/** Whose entities are listed: "All", "ATT&CK", "Operator", "Model". */
export const sources = (page: Page) => page.locator('main [role=group][aria-label="Source"] button');
export const source = (page: Page, name: string) =>
  page.locator('main [role=group][aria-label="Source"] button', { hasText: new RegExp(`^${escape(name)}$`) });
/** "Delete", in the entity's head. */
export const deleteButton = (page: Page) => head(page).locator("button", { hasText: /^Delete$/ });
export const searchField = (page: Page) =>
  page.locator('main input[type=search][aria-label="Find by name or alias"]');
export const findButton = (page: Page) =>
  page.locator('main form:has(input[type=search][aria-label="Find by name or alias"]) button');
export const list = (page: Page) => page.locator('main section[aria-labelledby="en-list"]');
export const listLabel = (page: Page) => page.locator("#en-list");
export const rows = (page: Page) => list(page).locator("a");
/** A row, by the entity's name. */
export const row = (page: Page, name: string) =>
  list(page).locator("a").filter({ has: page.locator("span > span:first-child", { hasText: new RegExp(`^${escape(name)}$`) }) });
export const shownRow = (page: Page) => list(page).locator('a[aria-current="true"]');
/** The entity shown. */
export const entity = (page: Page) => page.locator("main article");
export const entityName = (page: Page) => page.locator("main article h2");
export const head = (page: Page) => page.locator("main article > div").first();
export const aliasSection = (page: Page) => page.locator('main article section[aria-labelledby="en-al"]');
export const aliases = (page: Page) => aliasSection(page).locator("li");
export const aliasField = (page: Page) => page.locator('main article input[aria-label="New alias"]');
export const addButton = (page: Page) => aliasSection(page).locator("button", { hasText: /^Add alias$/ });
export const aliasAlert = (page: Page) => aliasSection(page).locator("[role=alert]");
export const notesSection = (page: Page) => page.locator('main article section[aria-labelledby="en-tool"]');
export const editButton = (page: Page) => notesSection(page).locator("button", { hasText: /^Edit$/ });
export const reportsSection = (page: Page) => page.locator('main article section[aria-labelledby="en-rep"]');
export const reports = (page: Page) => reportsSection(page).locator("li");
export const dialog = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
/** A dialog by its title and markup: found also while the key dialog is
    open over it and hides it from roles. */
export const under = (page: Page, heading: string | RegExp) =>
  page.locator("[role=dialog]").filter({ has: page.locator("h2", { hasText: heading }) });
/** A button, by its words alone. */
export const button = (within: Locator | Page, name: string) =>
  within.locator("button", { hasText: new RegExp(`^${escape(name)}$`) });

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const countReads = (api: Api) => api.calls("get", "/counts");
export const listReads = (api: Api) => api.calls("get", "/entities");
/** The searches among the list's reads. */
export const searches = (api: Api) => listReads(api).filter((call) => call.query["q"] !== undefined);
export const entityReads = (api: Api) => api.calls("get", "/entities/{kind}/{entity_id}");
export const aliasAdds = (api: Api) => api.calls("post", "/entities/{kind}/{entity_id}/aliases");
export const updates = (api: Api) => api.calls("patch", "/entities/{kind}/{entity_id}");
export const deletes = (api: Api) => api.calls("delete", "/entities/{kind}/{entity_id}");
/** Every request that was not a read, as "METHOD /path". */
export const writes = (api: Api) => api.log().filter((line) => !line.startsWith("GET "));
