// What the tests of a brief's page share: opening the page with its reads
// answered, the page's parts, and the answers of a service that refuses.
import type { Locator, Page } from "@playwright/test";
import { answerBrief, ID, Service } from "../data/briefs";
import { NOW } from "../data/campaigns";
import { OPERATOR, type CurrentKey } from "../data/keys";
import { expect, signIn } from "../fixtures";
import type { Api } from "./api";

export { enterKey, expectBusy, keyAsked } from "./reportPage";
export { until } from "./queuePage";
export {
  broken,
  conflict,
  down,
  forbidden,
  invalid,
  limited,
  MARKUP,
  NOT_ALLOWED,
  notFound,
  unauthenticated,
} from "./campaignPage";

export const address = (id: number = ID, query = "") => `/app/briefs/${id}${query}`;

export type Given = { who?: CurrentKey; timed?: boolean; address?: string; service?: Service };

/** Opens a brief's page with everything it reads and writes answered
    from a `Service`, which is given back. With `timed` the page's clock
    is stopped, and the test moves it. */
export async function open(page: Page, api: Api, given: Given = {}): Promise<Service> {
  if (given.timed === true) {
    await page.clock.install({ time: NOW });
    await page.clock.pauseAt(new Date(NOW.getTime() + 1000));
  } else {
    await page.clock.setFixedTime(NOW);
  }
  await signIn(page, api, given.who ?? OPERATOR);
  const service = answerBrief(api, given.service ?? new Service());
  await page.goto(given.address ?? address());
  await expect(title(page)).toContainText("Emulation brief · version");
  return service;
}

// The parts, by their markup: the key dialog hides the page from roles.
export const main = (page: Page) => page.locator("main");
export const title = (page: Page) => page.locator("main h1");
export const head = (page: Page) => page.locator('main section[aria-label="Brief"]');
export const back = (page: Page) => page.locator("main > a").first();
/** The failing-read and failing-write notices at the top of the page. */
export const notices = (page: Page) => page.locator("main > [role=status]:not([aria-label])");
export const superseded = (page: Page) =>
  page.locator('main > [role=status][aria-label="Superseded references"]');
export const deleted = (page: Page) => page.locator('main > [role=status][aria-label="Deleted source"]');
export const note = (page: Page) => page.locator("main > p[role=note]");
/** The line under the header: what a write came to whose place is closed. */
export const said = (page: Page) => page.locator("main > div > [role=alert]");

// The tags.
export const tagButtons = (page: Page) => head(page).locator("button[aria-expanded]");
export const tagButton = (page: Page, text: string) =>
  head(page).locator(`button[aria-label="Briefs tagged ${text}"]`);
export const addTag = (page: Page) => head(page).locator("button", { hasText: /^Add tag$/ }).first();
/** The panel of the open tag. */
export const tagPanel = (page: Page) => head(page).locator("div").filter({ has: page.locator("> h2") });
export const tagRows = (page: Page) => tagPanel(page).locator("a");
export const removeTag = (page: Page) =>
  tagPanel(page).locator("button", { hasText: /^Remove this tag from the brief$/ });
export const tagForm = (page: Page) => head(page).locator("form");
export const field = (box: Locator, label: string) => box.getByLabel(label, { exact: true });

// The buttons at the right of the header.
export const actions = (page: Page) => head(page).locator("> div").nth(1);
export const action = (page: Page, name: string | RegExp) =>
  actions(page).locator("a, button", { hasText: name });
export const exportNote = (page: Page) => actions(page).locator("[role=status], [role=alert]");

// The article.
export const section = (page: Page, id: "obj" | "scope" | "beh" | "plat" | "unc" | "not") =>
  page.locator(`main article section[aria-labelledby="bf-${id}"]`);
export const steps = (page: Page) => section(page, "beh").locator("ol > li");
/** A step's card, by its number: 1 is the first. */
export const stepCard = (page: Page, number: number) => steps(page).nth(number - 1);
export const citeButton = (within: Locator) => within.locator("button[aria-expanded]");

// The aside.
export const outline = (page: Page) => page.locator('main nav[aria-label="On this page"] a');
export const sources = (page: Page) => page.locator('main section[aria-labelledby="bf-src"] > div');
export const meta = (page: Page) => page.locator('main section[aria-labelledby="bf-meta"]');

/** A button, by its words alone. */
export const button = (within: Locator | Page, name: string) =>
  within.locator("button", { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) });

export const briefReads = (api: Api) => api.calls("get", "/briefs/{brief_id}");
export const versionReads = (api: Api) => api.calls("get", "/campaigns/{campaign_id}/briefs");
export const taggedReads = (api: Api) => api.calls("get", "/tags/{tag_id}/briefs");
export const sourceReads = (api: Api) => api.calls("get", "/reports/{report_id}/source");
export const tagAdds = (api: Api) => api.calls("post", "/briefs/{brief_id}/tags");
export const tagRemovals = (api: Api) => api.calls("delete", "/briefs/{brief_id}/tags/{tag_id}");
/** Every request that was not a read, as "METHOD /path". */
export const writes = (api: Api) => api.log().filter((line) => !line.startsWith("GET "));
