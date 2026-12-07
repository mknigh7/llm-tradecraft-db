// What the real-API tests of a report's writes share: the page of a seeded
// report opened with a role's key, its parts, and the requests it makes, as
// seen by the browser.
import type { Page, Request } from "@playwright/test";
import type { components } from "../../src/api/schema";
import { expect } from "../fixtures";
import { manifest, send, withKey, type Role } from "./stack";

type Schemas = components["schemas"];
export type Report = Schemas["ReportDetail"];
export type Evidence = Schemas["EvidenceOut"];
export type Procedure = Schemas["ProcedureOut"];
export type Campaign = Schemas["CampaignOut"];
export type Cluster = Schemas["ClusterOut"];

export type Seeded = {
  attack: { current: string; older: string };
  reports: Record<string, { id: number; title: string; state: string }>;
  behaviors: Record<string, Record<string, number>>;
  mappings: { flagged: Record<string, { id: number; attack_id: string; behavior_id: number }> };
  clusters: Record<string, { id: number; name: string; members: number[] }>;
  campaigns: Record<string, { id: number; name: string; status: string; reports?: number[] }>;
  tags: Record<string, { id: number; key: string; value: string | null }>;
  procedures: Record<string, { id: number; name: string; technique: string }>;
  markup: { html: string };
};
export const seeded = () => manifest<Seeded>();

export const main = (page: Page) => page.locator("main");
export const title = (page: Page) => page.locator("main h1");
export const cards = (page: Page) => page.locator('section[aria-label="Behaviors"] > button');
export const panel = (page: Page) => page.getByRole("dialog", { name: /^Behavior B\d+ · / });
export const details = (page: Page) => page.getByRole("dialog", { name: "Report details" });
export const jobNotice = (page: Page) =>
  page.locator("main [role=status]").filter({ hasText: "as job #" });
export const menuButton = (page: Page) => page.locator('main button[aria-label="More actions"]');

/** Opens a report's page with the key of a role, and waits for its title. */
export async function openReport(page: Page, role: Role, id: number, query = ""): Promise<void> {
  await withKey(page, role);
  await page.goto(`/app/reports/${id}${query}`);
  await expect(title(page)).toBeVisible();
}

/** Opens the "⋯" menu and chooses an item. */
export async function choose(page: Page, name: string): Promise<void> {
  await menuButton(page).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

/** The requests of the page that change something, as "METHOD /path" with the body sent. */
export function writesOf(page: Page): { method: string; path: string; body: unknown }[] {
  const seen: { method: string; path: string; body: unknown }[] = [];
  page.on("request", (request: Request) => {
    if (request.method() === "GET") return;
    const url = new URL(request.url());
    if (url.pathname.startsWith("/app")) return;
    seen.push({ method: request.method(), path: url.pathname, body: request.postDataJSON() as unknown });
  });
  return seen;
}

/** What the service answers to a request made with a role's key, whatever its status. */
export async function answerOf(
  page: Page,
  role: Role,
  method: "GET" | "POST",
  path: string,
): Promise<{ status: number; json: unknown }> {
  const response = await send(page, role, method, path);
  const type = response.headers()["content-type"] ?? "";
  return { status: response.status(), json: type.includes("json") ? await response.json() : null };
}
