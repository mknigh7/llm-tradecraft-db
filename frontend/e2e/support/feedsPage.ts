// The three feed pages in tests: opening each with what it reads answered
// from a `Service`, and its parts by their markup.
import type { Locator, Page } from "@playwright/test";
import { answerFeeds, ID, NOW, Service } from "../data/feeds";
import { OPERATOR, type CurrentKey } from "../data/keys";
import { expect, signIn } from "../fixtures";
import type { Api } from "./api";

export { until } from "./queuePage";
/** For a wait inside `until`, which moves a stopped clock on a second at
    a time: each look is short, so that the clock is moved on soon and
    the test is not as long as its looks' own five seconds. */
export const QUICK = { timeout: 500 };
export { expectBusy, keyShown } from "./reportPage";

export const LIST = "/app/feeds";
export const ADD = "/app/feeds/new";
export const address = (id: number = ID) => `/app/feeds/${id}`;

export const MARKUP = '<img src=x onerror=alert(1)> **bold** [link](javascript:alert(1))';
export const NOT_ALLOWED = "This key is not allowed to do that. An operator key is needed.";

export type Given = {
  who?: CurrentKey;
  /** The page's clock is stopped, and the test moves it. */
  timed?: boolean;
  address?: string;
  service?: Service;
};

async function clock(page: Page, timed: boolean | undefined): Promise<void> {
  if (timed === true) {
    await page.clock.install({ time: NOW });
    await page.clock.pauseAt(new Date(NOW.getTime() + 1000));
  } else {
    await page.clock.setFixedTime(NOW);
  }
}

async function arrive(page: Page, api: Api, given: Given, to: string): Promise<Service> {
  await clock(page, given.timed);
  const who = given.who ?? OPERATOR;
  await signIn(page, api, who);
  const service = answerFeeds(api, given.service ?? new Service(), {
    operator: who.role === "operator",
  });
  await page.goto(given.address ?? to);
  return service;
}

/** Opens Feeds with its reads answered. */
export async function openList(page: Page, api: Api, given: Given = {}): Promise<Service> {
  const service = await arrive(page, api, given, LIST);
  await expect(page.locator("main h1")).toHaveText("Feeds");
  return service;
}

/** Opens a feed's page with its reads answered. */
export async function open(page: Page, api: Api, given: Given = {}): Promise<Service> {
  const service = await arrive(page, api, given, address());
  await expect(page.locator("main h1")).toBeVisible();
  return service;
}

/** Opens Add a feed. */
export async function openAdd(page: Page, api: Api, given: Given = {}): Promise<Service> {
  const service = await arrive(page, api, given, ADD);
  await expect(page.locator("main h1")).toHaveText("Add a feed");
  return service;
}

// The parts they share.
export const main = (page: Page) => page.locator("main");
export const title = (page: Page) => page.locator("main h1");
export const button = (within: Locator | Page, name: string | RegExp) =>
  within.getByRole("button", { name, exact: typeof name === "string" });
export const link = (within: Locator | Page, name: string | RegExp) =>
  within.getByRole("link", { name, exact: typeof name === "string" });
export const group = (within: Locator | Page, name: string) =>
  within.locator(`[role=group][aria-label="${name}"]`);
export const chip = (within: Locator | Page, groupName: string, label: string) =>
  group(within, groupName).locator("button").filter({ hasText: new RegExp(`^${label}\\d`) });
export const pressed = (within: Locator | Page, groupName: string) =>
  group(within, groupName).locator('button[aria-pressed="true"]');
export const period = (page: Page, weeks: 4 | 13) =>
  group(page, "Period counted").getByRole("button", { name: `Last ${weeks} weeks` });
export const notices = (page: Page) => page.locator("main > [role=status]");
export const dialog = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
export const field = (box: Locator | Page, label: string | RegExp) =>
  box.getByLabel(label, { exact: typeof label === "string" });

// Feeds.
export const table = (page: Page) => page.locator('main [role=table]');
export const rows = (page: Page) => table(page).locator("[role=row]:not(:first-child)");
export const row = (page: Page, name: string) =>
  rows(page).filter({ has: page.locator("a", { hasText: name }) });
export const names = (page: Page) => rows(page).locator("[role=cell]:first-child a");
export const cells = (line: Locator) => line.locator("[role=cell]");
export const header = (page: Page, label: string) =>
  table(page).locator("[role=columnheader]").filter({ hasText: label });
export const toggle = (line: Locator) => line.getByRole("switch");
export const addLink = (page: Page) => link(main(page), "Add feed");

// What was asked for.
export const listReads = (api: Api) => api.calls("get", "/feeds");
export const statsReads = (api: Api) => api.calls("get", "/feeds/stats");
export const feedReads = (api: Api) => api.calls("get", "/feeds/{feed_id}");
export const itemReads = (api: Api) => api.calls("get", "/feed-items");
export const patches = (api: Api) => api.calls("patch", "/feeds/{feed_id}");
export const writes = (api: Api) => api.log().filter((line) => !line.startsWith("GET "));

// A feed's page.
export const back = (page: Page) => link(main(page), "← Feeds");
export const head = (page: Page) => page.locator('main section[aria-labelledby="feed-name"]');
export const settings = (page: Page) =>
  page.locator('main section[aria-labelledby="feed-settings"]');
export const reading = (page: Page) => page.locator('main section[aria-labelledby="feed-reading"]');
export const counts = (page: Page) => page.locator('main section[aria-labelledby="feed-counts"]');
export const articles = (page: Page) =>
  page.locator('main section[aria-labelledby="feed-articles"]');
/** The lines of a list of facts, each "NameValue note". */
export const facts = (within: Locator) => within.locator("dl > div");
export const tiles = (page: Page) => counts(page).locator("dl > div");
export const bars = (page: Page) => counts(page).locator("figure [role=img]");
export const enabledSwitch = (page: Page) => head(page).getByRole("switch");
export const autoSwitch = (page: Page) => settings(page).getByRole("switch");
export const changeEvery = (page: Page) =>
  button(settings(page), "Change how often the feed is read");
export const everyField = (page: Page) => settings(page).locator("input[type=number]");
/** The articles listed, each a button; the filter's chips are not among them. */
export const articleRows = (page: Page) =>
  articles(page).locator("div:not([role=group]) > button[aria-pressed]");
export const articleRow = (page: Page, text: string) => articleRows(page).filter({ hasText: text });
/** The column of the list: its rows, and under them what is said of more. */
export const listColumn = (page: Page) => articles(page).locator("> div").last().locator("> div").first();
export const noArticlesLine = (page: Page) => listColumn(page).locator("> div > p");
export const mostLine = (page: Page) => listColumn(page).locator("> p");
export const article = (page: Page) => page.locator("main article");
export const articleParts = (page: Page) => article(page).locator("> section, > div");
export const deleteDialog = (page: Page) => dialog(page, "Delete this feed?");

export const submits = (api: Api) => api.calls("post", "/feed-items/{item_id}/submit");
export const retriages = (api: Api) => api.calls("post", "/feed-items/{item_id}/retriage");
export const deletes = (api: Api) => api.calls("delete", "/feeds/{feed_id}");
