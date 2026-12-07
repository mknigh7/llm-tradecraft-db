// What the real-API tests of the feed pages share: the pages opened with a
// role's key, and the service's own answers to compare the pages with. No
// worker runs on the test stack: a report or a triage job that a test
// queues stays queued, and nothing is fetched.
import type { Page } from "@playwright/test";
import type { components } from "../../src/api/schema";
import { expect } from "../fixtures";
import { ask, manifest, withKey, type Role } from "./stack";

type Schemas = components["schemas"];
export type Feed = Schemas["FeedOut"];
export type FeedList = Schemas["FeedList"];
export type FeedStats = Schemas["FeedStats"];
export type Item = Schemas["FeedItemOut"];
export type ItemList = Schemas["FeedItemList"];
export type Report = Schemas["ReportDetail"];
export type Job = Schemas["JobOut"];

export { tell, writesOf } from "./campaigns";

export type SeededFeed = {
  id: number;
  name: string;
  kind: string;
  enabled: boolean;
  host: string;
  items: number;
};
export type SeededItem = {
  id: number;
  feed_id: number;
  title: string;
  state: string;
  decision: string | null;
  discovered_at: string;
  report_id: number | null;
};
export type Seeded = {
  feeds: Record<"vendor" | "wire" | "advisories" | "unread", SeededFeed>;
  feed_items: Record<string, SeededItem>;
  reports: Record<string, { id: number; title: string; state: string }>;
  markup: { html: string };
};
export const seeded = () => manifest<Seeded>();

export const feedsOf = (page: Page, role: Role = "operator") => ask<FeedList>(page, role, "/feeds");
export const feedOf = (page: Page, id: number, role: Role = "operator") =>
  ask<Feed>(page, role, `/feeds/${id}`);
export const statsOf = (page: Page, feedId?: number, role: Role = "operator") =>
  ask<FeedStats>(page, role, `/feeds/stats?weeks=13${feedId === undefined ? "" : `&feed_id=${feedId}`}`);
export const itemsOf = (page: Page, feedId: number) =>
  ask<ItemList>(page, "operator", `/feed-items?feed_id=${feedId}&limit=200`);
export const itemOf = async (page: Page, feedId: number, id: number) =>
  (await itemsOf(page, feedId)).items.find((one) => one.id === id)!;
export const reportOf = (page: Page, id: number) => ask<Report>(page, "operator", `/reports/${id}`);
export const jobOf = (page: Page, id: number) => ask<Job>(page, "operator", `/jobs/${id}`);

/** Opens Feeds with the key of a role, and waits for its list. */
export async function openFeeds(page: Page, role: Role, address = "/app/feeds"): Promise<void> {
  await withKey(page, role);
  await page.goto(address);
  await expect(page.locator("main h1")).toHaveText("Feeds");
  await expect(page.locator("main [role=table]")).toBeVisible();
}

/** Opens a feed's page with the key of a role, and waits for its counts. */
export async function openFeed(page: Page, role: Role, id: number, query = ""): Promise<void> {
  await withKey(page, role);
  await page.goto(`/app/feeds/${id}${query}`);
  await expect(page.locator('main section[aria-labelledby="feed-counts"] dl > div')).toHaveCount(4);
}

/** Opens Add a feed with an operator's key. */
export async function openAdd(page: Page): Promise<void> {
  await withKey(page, "operator");
  await page.goto("/app/feeds/new");
  await expect(page.locator("main h1")).toHaveText("Add a feed");
}

/** The requests the page makes for a feed's articles, recorded as they are made. */
export function itemRequests(page: Page): string[] {
  const made: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/feed-items") made.push(url.search);
  });
  return made;
}
