// What the real-API tests of Select figures share: the page opened with a
// role's key, its parts (those of the answered tests), and the service's
// own answers to compare the page with.
import type { Page } from "@playwright/test";
import type { components } from "../../src/api/schema";
import { expect } from "../fixtures";
import { bar, cards, title } from "../support/reviewFiguresPage";
import { ask, manifest, withKey, type Role } from "./stack";

type Schemas = components["schemas"];
export type FigureOut = Schemas["FigureOut"];
export type FigureList = Schemas["FigureList"];
export type Report = Schemas["ReportDetail"];
export type Row = Schemas["ReportSummary"];
export type Job = Schemas["JobOut"];

export { readsOf, seeded, writesOf } from "./intake";
export { messageOf, tell } from "./reviewText";

export const address = (id: number) => `/app/review/${id}/figures`;
export const WAITING = "/reports?state=awaiting_figure_selection&limit=200";

/** What the seed says of the figures of the report that awaits their selection. */
export type SeededFigure = { ordinal: number; id: number; width: number; height: number; relevance: string };
export const seededFigures = () =>
  manifest<{ report_notes: { selection: { figures: SeededFigure[] } } }>().report_notes.selection.figures;

/** The figures as the service lists them now. */
export const figuresOf = (page: Page, id: number, role: Role = "operator") =>
  ask<FigureList>(page, role, `/reports/${id}/figures`);

/** Opens Select figures with the key of a role and waits for the figures. */
export async function openSelection(page: Page, role: Role, id: number): Promise<void> {
  await withKey(page, role);
  await page.goto(address(id));
  await expect(bar(page)).toBeVisible();
  await expect(title(page)).not.toHaveText("");
  await expect(cards(page).first()).toBeVisible();
}

/** A picture on the page as the browser drew it: its own size. */
export function drawnSize(page: Page, ordinal: number): Promise<{ width: number; height: number; src: string }> {
  return page
    .locator(`main article[data-figure="${ordinal}"] img`)
    .evaluate((image: HTMLImageElement) => ({
      width: image.naturalWidth,
      height: image.naturalHeight,
      src: image.src,
    }));
}
