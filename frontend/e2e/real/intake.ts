// What the real-API tests of Add a report and of the review queue share:
// the two pages opened with a role's key, their parts, the requests they
// make as the browser sees them, and the service's own answers to compare
// the pages with.
import type { Locator, Page, Request } from "@playwright/test";
import type { components } from "../../src/api/schema";
import { expect } from "../fixtures";
import { manifest, send, withKey, type Role } from "./stack";

type Schemas = components["schemas"];
export type Row = Schemas["ReportSummary"];
export type Report = Schemas["ReportDetail"];
export type Counts = Schemas["CountsOut"];
export type Mention = Schemas["QueuedMention"];
export type Job = Schemas["JobOut"];
export type Entity = Schemas["EntityListed"];
export type EntityDetail = Schemas["EntityDetail"];

export type Seeded = {
  reports: Record<string, { id: number; title: string; state: string; latest_job: { id: number; kind: string; state: string } }>;
  entities: Record<string, { id: number; kind: string; name: string; source: string }>;
  entity_notes: { attack_alias: { entity_id: number; alias: string } };
  mentions: {
    unresolved: { id: number; text: string; kind: string; status: string; report_id: number }[];
    unresolved_with_candidates: number[];
  };
  jobs: { failed_retryable: number };
  markup: { html: string };
};
export const seeded = () => manifest<Seeded>();

/** The time the page's clock is set to where a test reads "waiting 3 d":
    two days after the newest seeded report. The service's own clock is
    the machine's. */
export const SEED_TIME = new Date("2026-04-10T12:00:00Z");

export const STATE_LABEL: Record<Row["state"], string> = {
  ingesting: "ingesting",
  awaiting_review: "awaiting review",
  capturing_figures: "capturing figures",
  awaiting_figure_selection: "figure selection",
  enriching: "enriching",
  ready: "ready",
  failed: "failed",
};

// Add a report.
export const form = (page: Page) => page.locator('form[aria-label="New report"]');
export const link = (page: Page) => form(page).locator('input[type="url"]');
export const file = (page: Page) => form(page).locator('input[type="file"]');
export const title = (page: Page) => form(page).locator('input[type="text"]').first();
export const publisher = (page: Page) => form(page).locator('input[type="text"]').nth(1);
export const published = (page: Page) => form(page).locator('input[type="date"]');
export const add = (page: Page) => form(page).locator('button[type="submit"]');
export const added = (page: Page) => page.locator('section[aria-label="Report added"]');
export const recent = (page: Page) => page.getByRole("region", { name: "Added recently" });
export const recentRows = (page: Page) => recent(page).locator("div[aria-busy] > div");

/** Opens Add a report with the key of a role, and waits for its list. */
export async function openAdd(page: Page, role: Role): Promise<void> {
  await withKey(page, role);
  await page.goto("/app/reports/new");
  await expect(page.locator("main h1")).toHaveText("Add a report");
  await expect(recentRows(page).first()).toBeVisible();
}

// The review queue.
type Part = "drafts" | "figures" | "names" | "failed" | "decided";
export const section = (page: Page, id: Part) =>
  page.locator(`main section[aria-labelledby="queue-${id}"]`);
export const heading = (page: Page, id: Part) => page.locator(`#queue-${id}`);
export const waitingRows = (page: Page, id: "drafts" | "figures") =>
  section(page, id).locator("> div > div");
export const nameRows = (page: Page, of: "names" | "decided" = "names") =>
  section(page, of).locator("div[tabindex]").locator("xpath=..");
/** One name's row, by the name as the report writes it. */
export const nameRow = (page: Page, written: string, of: "names" | "decided" = "names") =>
  nameRows(page, of).filter({
    has: page.locator("div[tabindex] span", { hasText: new RegExp(`^${escape(written)}$`) }),
  });
/** Opens a row's other choices: "Other…" beside a choice on the row,
    "Choose…" where the row has none. */
export async function others(row: Locator): Promise<void> {
  await row.locator("button", { hasText: /^(Other…|Choose…)$/ }).click();
  await expect(row.locator("button", { hasText: /^Close$/ })).toBeVisible();
}
export const failedRows = (page: Page) =>
  section(page, "failed").locator("> div").filter({ has: page.locator("span") });
export const chips = (page: Page) => page.locator('main [role=group][aria-label="Show"] button');
export const lead = (page: Page) => page.locator("main h1 + p");
/** A row's button, by its words. */
export const button = (row: Locator, name: string) =>
  row.locator("button", { hasText: new RegExp(`^${escape(name)}$`) });
/** A decided name's chip: beside its "Reopen". */
export const chipOf = (row: Locator) => row.locator("> div > span:not([role])");

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Opens the review queue with the key of a role, and waits for it. */
export async function openQueue(page: Page, role: Role, query = ""): Promise<void> {
  await withKey(page, role);
  await page.goto(`/app/review${query}`);
  await expect(page.locator("main h1")).toHaveText("Review queue");
}

export type Sent = {
  method: string;
  path: string;
  query: Record<string, string>;
  /** The JSON body, the bytes of another body, or null. */
  body: unknown;
  type: string | null;
};

/** The requests of the page that change something, as the browser sends them. */
export function writesOf(page: Page): Sent[] {
  const seen: Sent[] = [];
  page.on("request", (request: Request) => {
    if (request.method() === "GET") return;
    const url = new URL(request.url());
    if (url.pathname.startsWith("/app")) return;
    const type = request.headers()["content-type"] ?? null;
    const bytes = request.postDataBuffer();
    seen.push({
      method: request.method(),
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      body: bytes === null ? null : type?.includes("json") ? (JSON.parse(bytes.toString("utf8")) as unknown) : bytes,
      type,
    });
  });
  return seen;
}

/** The page's reads of one path, counted as they are made. */
export function readsOf(page: Page, path: string): string[] {
  const seen: string[] = [];
  page.on("request", (request: Request) => {
    const url = new URL(request.url());
    if (request.method() === "GET" && url.pathname === path) seen.push(url.search);
  });
  return seen;
}

/** What the service answers to a request made with a role's key, whatever its status. */
export async function answerOf(
  page: Page,
  role: Role,
  method: "GET" | "POST",
  path: string,
  data?: unknown,
): Promise<{ status: number; json: unknown; body: Buffer }> {
  const response = await send(page, role, method, path, data);
  const type = response.headers()["content-type"] ?? "";
  const body = await response.body();
  return {
    status: response.status(),
    json: type.includes("json") ? (JSON.parse(body.toString("utf8")) as unknown) : null,
    body,
  };
}
