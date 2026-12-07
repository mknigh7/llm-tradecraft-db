// What the real-API tests of Entities and Clusters share: the pages opened
// with a role's key, and the service's own answers to compare the pages
// with.
import type { Page } from "@playwright/test";
import type { components } from "../../src/api/schema";
import { expect } from "../fixtures";
import { ask, manifest, withKey, type Role } from "./stack";

type Schemas = components["schemas"];
export type EntityKind = Schemas["EntityKind"];
export type EntityListed = Schemas["EntityListed"];
export type EntityDetail = Schemas["EntityDetail"];
export type Counts = Schemas["CountsOut"];
export type Cluster = Schemas["ClusterOut"];
export type ClusterDetail = Schemas["ClusterDetail"];
export type Row = Schemas["ReportSummary"];
export type Report = Schemas["ReportDetail"];

export { ROLES, tell, writesOf, messageOf } from "./campaigns";

export const KINDS: EntityKind[] = ["actor", "tool", "malware"];

export type Seeded = {
  reports: Record<string, { id: number; title: string; state: string }>;
  entities: Record<string, { id: number; kind: EntityKind; name: string; source: string }>;
  entity_notes: {
    name_has_markup: number;
    operator_alias: { entity_id: number; alias: string };
    attack_alias: { entity_id: number; alias: string };
  };
  clusters: Record<"blizzard" | "akira", { id: number; name: string; members: number[] }>;
};
export const seeded = () => manifest<Seeded>();

export const entitiesOf = (page: Page, kind: EntityKind, q = "", role: Role = "operator") =>
  ask<EntityListed[]>(
    page,
    role,
    `/entities?kind=${kind}${q === "" ? "" : `&q=${encodeURIComponent(q)}`}&limit=200`,
  );
export const entityOf = (page: Page, kind: EntityKind, id: number, role: Role = "operator") =>
  ask<EntityDetail>(page, role, `/entities/${kind}/${id}`);
export const countsOf = (page: Page, role: Role = "operator") => ask<Counts>(page, role, "/counts");
export const clustersOf = (page: Page, role: Role = "operator") =>
  ask<Cluster[]>(page, role, "/clusters?limit=200");
export const clusterOf = (page: Page, id: number, role: Role = "operator") =>
  ask<ClusterDetail>(page, role, `/clusters/${id}`);
export const reportsOf = (page: Page, q: string, role: Role = "operator") =>
  ask<Row[]>(page, role, `/reports?${q === "" ? "" : `q=${encodeURIComponent(q)}&`}limit=20`);

/** Opens Entities with the key of a role, and waits for its list and
    for the entity shown, when one is. */
export async function openEntities(page: Page, role: Role, address = "/app/entities"): Promise<void> {
  await withKey(page, role);
  await page.goto(address);
  await expect(page.locator("main h1")).toHaveText("Entities");
  await expect(page.locator("#en-list")).toBeVisible();
  await expect(page.locator("main article [role=status]")).toHaveCount(0);
}

/** Opens Clusters with the key of a role, and waits for its list and
    for the cluster shown. */
export async function openClusters(page: Page, role: Role, address = "/app/clusters"): Promise<void> {
  await withKey(page, role);
  await page.goto(address);
  await expect(page.locator("main h1")).toHaveText("Clusters");
  await expect(page.locator('main nav[aria-label="Clusters"]')).toBeVisible();
  await expect(page.locator("main section h2")).toBeVisible();
}
