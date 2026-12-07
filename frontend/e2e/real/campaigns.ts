// What the real-API tests of the two campaign pages share: the pages opened
// with a role's key, their parts (those of the answered tests), and the
// service's own answers to compare the pages with.
import type { Page } from "@playwright/test";
import type { components } from "../../src/api/schema";
import { expect } from "../fixtures";
import { title } from "../support/campaignPage";
import { ask, manifest, send, withKey, type Role } from "./stack";

type Schemas = components["schemas"];
export type Campaign = Schemas["CampaignOut"];
export type CampaignDetail = Schemas["CampaignDetail"];
export type BriefListed = Schemas["BriefListed"];
export type Evidence = Schemas["EvidenceOut"];
export type Row = Schemas["ReportSummary"];
export type Job = Schemas["JobOut"];

export { writesOf } from "./report";
export { messageOf } from "./reviewText";

/** What the service answers to a request made with a role's key,
    whatever its status: a request made beside the page, as another
    client makes it, and a refusal to compare the page's words with. */
export async function tell(
  page: Page,
  role: Role,
  method: "POST" | "PATCH" | "PUT",
  path: string,
  data?: unknown,
): Promise<{ status: number; json: unknown }> {
  const response = await send(page, role, method, path, data);
  const type = response.headers()["content-type"] ?? "";
  return { status: response.status(), json: type.includes("json") ? await response.json() : null };
}

export const ROLES: Role[] = ["reader", "submitter", "operator"];

export type SeededCampaign = {
  id: number;
  name: string;
  status: string;
  reports?: number[];
  superseded_behavior_id?: number;
  latest_draft_job?: { id: number; state: string; code: string };
  briefs?: number[];
};
export type Seeded = {
  reports: Record<string, { id: number; title: string; state: string }>;
  campaigns: Record<"spring" | "empty" | "tabletop", SeededCampaign>;
  briefs: Record<string, { id: number; version: number }>;
};
export const seeded = () => manifest<Seeded>();

const LIST = "/campaigns?limit=200";
export const listOf = (page: Page, role: Role = "operator") => ask<Campaign[]>(page, role, LIST);
export const campaignOf = (page: Page, id: number, role: Role = "operator") =>
  ask<CampaignDetail>(page, role, `/campaigns/${id}`);
export const briefsOf = (page: Page, id: number, role: Role = "operator") =>
  ask<BriefListed[]>(page, role, `/campaigns/${id}/briefs`);
export const evidenceOf = (page: Page, reportId: number) =>
  ask<Evidence>(page, "operator", `/reports/${reportId}/evidence`);

/** Opens Campaigns with the key of a role, and waits for its list. */
export async function openCampaigns(page: Page, role: Role): Promise<void> {
  await withKey(page, role);
  await page.goto("/app/campaigns");
  await expect(page.locator("main h1")).toHaveText("Campaigns");
  await expect(page.locator("main table tbody tr").first()).toBeVisible();
}

/** Opens a campaign's page with the key of a role, and waits for the
    campaign and for its versions to have been read. */
export async function openCampaign(page: Page, role: Role, id: number): Promise<CampaignDetail> {
  await withKey(page, role);
  await page.goto(`/app/campaigns/${id}`);
  const campaign = await campaignOf(page, id, role);
  await expect(title(page)).toHaveText(campaign.name);
  await expect(
    page.locator('main aside[aria-labelledby="campaign-briefs"]').getByText("Loading the briefs…"),
  ).toHaveCount(0);
  return campaign;
}
