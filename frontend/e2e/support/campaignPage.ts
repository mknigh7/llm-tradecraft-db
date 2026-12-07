// What the tests of the two campaign pages share: opening a page with its
// reads answered, the pages' parts, and the answers of a service that
// refuses.
import type { Locator, Page } from "@playwright/test";
import { OPERATOR, type CurrentKey } from "../data/keys";
import {
  answerCampaign,
  answerCampaigns,
  CAMPAIGNS,
  ID,
  NOW,
  Service,
  type Campaign,
} from "../data/campaigns";
import { expect, refuse, signIn } from "../fixtures";
import type { Api } from "./api";

export { expectBusy, keyShown } from "./reportPage";
export { until } from "./queuePage";

export const LIST = "/app/campaigns";
export const address = (id: number = ID) => `/app/campaigns/${id}`;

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
export const notFound = (what = "Campaign") => refuse(404, "not_found", `${what} not found.`);

/** The service's words for a name that is taken. */
export const NAME_TAKEN = "Another campaign has that name.";
/** What the page says of a write refused for want of the role. */
export const NOT_ALLOWED = "This key is not allowed to do that. An operator key is needed.";
/** Markup that must show as text wherever the service's words are shown. */
export const MARKUP = '<img src=x onerror=alert(1)> **bold** [link](javascript:alert(1))';

export type Given = { who?: CurrentKey; timed?: boolean; address?: string };

async function clock(page: Page, timed: boolean | undefined): Promise<void> {
  if (timed === true) {
    await page.clock.install({ time: NOW });
    await page.clock.pauseAt(new Date(NOW.getTime() + 1000));
  } else {
    await page.clock.setFixedTime(NOW);
  }
}

/** Opens Campaigns with its read answered. With `timed` the page's clock
    is stopped, and the test moves it. */
export async function openList(
  page: Page,
  api: Api,
  given: Given & { campaigns?: Campaign[] } = {},
): Promise<void> {
  await clock(page, given.timed);
  await signIn(page, api, given.who ?? OPERATOR);
  answerCampaigns(api, given.campaigns ?? CAMPAIGNS);
  await page.goto(given.address ?? LIST);
  await expect(page.locator("main h1")).toHaveText("Campaigns");
}

/** Opens a campaign's page with everything it reads and writes answered
    from a `Service`, which is given back. */
export async function open(
  page: Page,
  api: Api,
  given: Given & { service?: Service } = {},
): Promise<Service> {
  await clock(page, given.timed);
  await signIn(page, api, given.who ?? OPERATOR);
  const service = answerCampaign(api, given.service ?? new Service());
  await page.goto(given.address ?? address(service.campaign.id));
  await expect(page.locator("main h1")).toHaveText(service.campaign.name);
  return service;
}

// The parts, by their markup: an open dialog hides the page from roles.
export const main = (page: Page) => page.locator("main");
export const title = (page: Page) => page.locator("main h1");
export const notices = (page: Page) => page.locator("main > [role=status]");
/** The line under the header: what a write came to whose dialog is closed. */
export const said = (page: Page) => page.locator("main > div > [role=alert]");

// Campaigns.
export const newButton = (page: Page) =>
  page.locator('main section[aria-label="Campaigns"] button', { hasText: "New campaign" });
export const filters = (page: Page) =>
  page.locator('main [role=group][aria-label="Filter by status"] button');
export const filter = (page: Page, name: string) =>
  page.locator('main [role=group][aria-label="Filter by status"] button', {
    hasText: new RegExp(`^${name}\\d`),
  });
export const rows = (page: Page) => page.locator("main table tbody tr");
export const names = (page: Page) => page.locator("main table tbody tr td:first-child a");
export const dialog = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
/** A dialog by its title and markup: found also while the key dialog is
    open over it and hides it from roles. */
export const under = (page: Page, heading: string | RegExp) =>
  page.locator("[role=dialog]").filter({ has: page.locator("h2", { hasText: heading }) });
export const field = (box: Locator, label: string) => box.getByLabel(label, { exact: true });

// A campaign's page.
export const head = (page: Page) => page.locator('main section[aria-label="Campaign"]');
export const stats = (page: Page) => page.locator("main dl > div");
export const linkedSection = (page: Page) =>
  page.locator('main section[aria-labelledby="campaign-linked"]');
export const briefsSection = (page: Page) =>
  page.locator('main aside[aria-labelledby="campaign-briefs"]');
export const cards = (page: Page) => linkedSection(page).locator("article");
/** A linked report's card, by its title. */
export const card = (page: Page, heading: string) =>
  linkedSection(page)
    .locator("article")
    .filter({ has: page.locator("a", { hasText: heading }) });
export const behaviors = (within: Locator) => within.locator("ul > li");
/** A behavior's row, by the start of its statement. */
export const behavior = (page: Page, statement: string) =>
  linkedSection(page).locator("ul > li", { hasText: statement });
export const versions = (page: Page) => briefsSection(page).locator("> div:nth-of-type(2) > div");
export const supersededNotice = (page: Page) => linkedSection(page).locator("> [role=status]");
/** A button, by its words alone. */
export const button = (within: Locator | Page, name: string) =>
  within.locator("button", { hasText: new RegExp(`^${escape(name)}$`) });
export const picks = (box: Locator) => box.locator("[role=group] > button");

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const campaignReads = (api: Api) => api.calls("get", "/campaigns/{campaign_id}");
export const briefReads = (api: Api) => api.calls("get", "/campaigns/{campaign_id}/briefs");
export const listReads = (api: Api) => api.calls("get", "/campaigns");
/** Every request that was not a read, as "METHOD /path". */
export const writes = (api: Api) => api.log().filter((line) => !line.startsWith("GET "));
