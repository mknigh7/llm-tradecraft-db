// What the real-API tests of Confirm text share: the page opened with a
// role's key, its parts (those of the answered tests), and the service's
// own answers to compare the page with.
import type { Page } from "@playwright/test";
import type { components } from "../../src/api/schema";
import { expect } from "../fixtures";
import { area, editText, preview, title } from "../support/reviewTextPage";
import { send, withKey, type Role } from "./stack";

type Schemas = components["schemas"];
export type Draft = Schemas["DraftOut"];
export type Converted = Schemas["ConvertedOut"];
export type Report = Schemas["ReportDetail"];
export type Row = Schemas["ReportSummary"];
export type Job = Schemas["JobOut"];
export type TextOut = Schemas["TextOut"];
export type ErrorBody = Schemas["ErrorResponse"];

export { readsOf, seeded, writesOf } from "./intake";

export const address = (id: number) => `/app/review/${id}/text`;

/** Opens Confirm text with the key of a role, waits for the draft and
    opens the editor ("Edit text"); with `reading` the page is left as it
    opens, on the Preview alone. */
export async function openReview(
  page: Page,
  role: Role,
  id: number,
  reading = false,
): Promise<void> {
  await withKey(page, role);
  await page.goto(address(id));
  await expect(preview(page)).toBeVisible();
  if (!reading) {
    await editText(page).click();
    await expect(area(page)).toBeVisible();
  }
  await expect(title(page)).not.toHaveText("");
}

/** What the service answers to a request made with a role's key,
    whatever its status: for a write made beside the page, as another
    client makes it, and for a refusal to compare the page's words with. */
export async function tell(
  page: Page,
  role: Role,
  method: "GET" | "PUT" | "POST",
  path: string,
  data?: unknown,
): Promise<{ status: number; json: unknown; body: Buffer; headers: Record<string, string> }> {
  const response = await send(page, role, method, path, data);
  const headers = response.headers();
  const body = await response.body();
  return {
    status: response.status(),
    json: (headers["content-type"] ?? "").includes("json")
      ? (JSON.parse(body.toString("utf8")) as unknown)
      : null,
    body,
    headers,
  };
}

/** The message of an error answer. */
export const messageOf = (json: unknown) => (json as ErrorBody).error.message;
