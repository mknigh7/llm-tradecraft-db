// What the real-API tests of a brief's page share: the page opened with a
// role's key, its parts (those of the answered tests), and the service's
// own answers to compare the page with.
import type { Page } from "@playwright/test";
import type { components } from "../../src/api/schema";
import { expect } from "../fixtures";
import { title } from "../support/briefPage";
import { ask, manifest, send, withKey, type Role } from "./stack";

type Schemas = components["schemas"];
export type Brief = Schemas["BriefOut"];
export type BriefListed = Schemas["BriefListed"];
export type TaggedBrief = Schemas["TaggedBrief"];
export type TagListed = Schemas["TagListed"];
export type Text = Schemas["TextOut"];

export { writesOf } from "./report";
export { messageOf } from "./reviewText";

export const ROLES: Role[] = ["reader", "submitter", "operator"];

export type Seeded = {
  reports: Record<string, { id: number; title: string; state: string }>;
  campaigns: Record<"spring" | "empty" | "tabletop", { id: number; name: string; briefs?: number[] }>;
  briefs: {
    first: { id: number; version: number };
    latest: {
      id: number;
      version: number;
      tag: string;
      superseded_behavior_ids: number[];
      deleted_behavior_id: number;
      deleted_report_id: number;
    };
  };
  tags: Record<string, { id: number; key: string; value: string | null }>;
};

export const seeded = () => manifest<Seeded>();

export const briefOf = (page: Page, id: number, role: Role = "operator") =>
  ask<Brief>(page, role, `/briefs/${id}`);
export const taggedOf = (page: Page, tagId: number, role: Role = "operator") =>
  ask<TaggedBrief[]>(page, role, `/tags/${tagId}/briefs?limit=200`);
export const tagsOf = (page: Page) => ask<TagListed[]>(page, "operator", "/tags?limit=200");

/** What the service answers to a request made with a role's key,
    whatever its status: a request made beside the page, as another
    client makes it, and a refusal to compare the page's words with. */
export async function tell(
  page: Page,
  role: Role,
  method: "POST" | "DELETE",
  path: string,
  data?: unknown,
): Promise<{ status: number; json: unknown }> {
  const response = await send(page, role, method, path, data);
  const type = response.headers()["content-type"] ?? "";
  // A 204 has no body, whatever type it names.
  const body = type.includes("json") ? await response.text() : "";
  return { status: response.status(), json: body === "" ? null : (JSON.parse(body) as unknown) };
}

/** Opens a brief's page with the key of a role, and waits for the brief. */
export async function openBrief(page: Page, role: Role, id: number, query = ""): Promise<Brief> {
  await withKey(page, role);
  await page.goto(`/app/briefs/${id}${query}`);
  const brief = await briefOf(page, id, role);
  await expect(title(page)).toHaveText(`Emulation brief · version ${brief.version}`);
  return brief;
}

/** Stands in for the clipboard's `writeText`, in every browser alike, and
    records what the page wrote. */
export async function recordClipboard(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const texts: string[] = [];
    (window as unknown as { __copied: string[] }).__copied = texts;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText(text: string) {
          texts.push(text);
          return Promise.resolve();
        },
      },
    });
  });
}

export const copied = (page: Page) =>
  page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
