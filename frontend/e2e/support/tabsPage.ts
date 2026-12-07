// What the tests of a report's Full text and Figures tabs share: the tabs'
// parts, and the count of the object URLs the page makes and revokes.
import type { Locator, Page } from "@playwright/test";
import { ID } from "../data/report";
import { expect } from "../fixtures";
import type { Api } from "./api";

export const TEXT = `/app/reports/${ID}/text`;
export const FIGURES = `/app/reports/${ID}/figures`;

export const text = (page: Page) => page.getByRole("region", { name: "Confirmed text" });
/** The lines of the text that are drawn, in order. */
export const lines = (page: Page) => page.locator('section[aria-label="Confirmed text"] [id^="L"]');
export const line = (page: Page, n: number) => page.locator(`#L${n}`);
export const marked = (page: Page) => page.locator("[data-marked]");
export const card = (page: Page) =>
  page.getByRole("complementary", { name: "Behavior citing these lines" });
export const outline = (page: Page) => page.getByRole("navigation", { name: "Outline" });
export const toggle = (page: Page) => page.getByRole("button", { name: /^Citations (shown|hidden)$/ });
/** The block of the figure that stands after line `n`. */
export const inText = (page: Page, n: number) => page.locator(`#L${n} ~ div`);

/** The notices at the top of the page for a read that fails under what is shown. */
export const notices = (page: Page) => page.locator("main > [role=status]:has(strong)");
/** The line that says the address names lines, or a figure, that are not there. */
export const outside = (page: Page) => page.locator("main > p[role=status]");

// The groups by their markup: found also under the viewer or the key
// dialog, which hide the page from roles.
export const group = (page: Page, name: string) => page.locator(`main section[aria-label="${name}"]`);
export const relevant = (page: Page) => group(page, "Relevant figures");
export const skipped = (page: Page) => group(page, "Figures marked not relevant");
/** A figure's card or row, by its markup: found also under the viewer. */
export const figureCard = (page: Page, ordinal: number) =>
  page.locator(`main button[data-figure="${ordinal}"]`);
export const viewer = (page: Page) => page.getByRole("dialog", { name: /^Figure F\d+ · / });
/** The pictures that are shown, waiting, loading or failed. */
export const pictures = (where: Page | Locator, state: string) =>
  where.locator(`[data-picture=${state}]`);

export const sourceReads = (api: Api) => api.calls("get", "/reports/{report_id}/source");
export const listReads = (api: Api) => api.calls("get", "/reports/{report_id}/figures");
export const detailReads = (api: Api) => api.calls("get", "/reports/{report_id}/figures/{ordinal}");
export const imageReads = (api: Api) =>
  api.calls("get", "/reports/{report_id}/figures/{ordinal}/image");
export const ordinals = (calls: { params: Record<string, string> }[]) =>
  calls.map((call) => Number(call.params["ordinal"]));

/** True when the element is inside the window. */
export async function inWindow(target: Locator): Promise<boolean> {
  return target.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= window.innerHeight;
  });
}

/** Counts every object URL the page makes and revokes, from before it loads. */
export async function countUrls(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const made: string[] = [];
    const revoked: string[] = [];
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (blob: Blob | MediaSource) => {
      const url = create(blob);
      made.push(url);
      return url;
    };
    URL.revokeObjectURL = (url: string) => {
      revoked.push(url);
      revoke(url);
    };
    (window as unknown as { __urls: unknown }).__urls = { made, revoked };
  });
}

export function urls(page: Page): Promise<{ made: string[]; revoked: string[] }> {
  return page.evaluate(
    () => (window as unknown as { __urls: { made: string[]; revoked: string[] } }).__urls,
  );
}

/** The addresses of the pictures now on the page. */
export function sources(page: Page): Promise<string[]> {
  return page.locator("img").evaluateAll((images) => images.map((image) => (image as HTMLImageElement).src));
}

/** Every picture on the page has loaded: it is a picture the browser could draw. */
export async function expectDrawn(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page
        .locator("img")
        .evaluateAll(
          (images) =>
            images.length > 0 &&
            images.every((image) => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0),
        ),
    )
    .toBe(true);
}
