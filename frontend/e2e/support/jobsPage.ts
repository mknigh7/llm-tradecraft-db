// What the tests of Jobs share: opening the page with its reads answered,
// its parts, and the answers of a service that refuses.
import type { Locator, Page } from "@playwright/test";
import { answerJobs, NOW, Service } from "../data/jobList";
import { OPERATOR, type CurrentKey } from "../data/keys";
import { expect, signIn } from "../fixtures";
import type { Api } from "./api";

export {
  broken,
  button,
  closes,
  conflict,
  down,
  enterKey,
  expectBusy,
  forbidden,
  keyAsked,
  limited,
  MARKUP,
  NOT_ALLOWED,
  unauthenticated,
  until,
} from "./entitiesPage";

export const LIST = "/app/jobs";
export const address = (id: number, more = "") => `/app/jobs?${more === "" ? "" : `${more}&`}job=${id}`;

export type Given = { who?: CurrentKey; timed?: boolean; address?: string; service?: Service };

/** Fixes the page's time at the fixtures', or with `timed` stops its
    clock there, for the test to move. */
export async function clock(page: Page, timed: boolean | undefined): Promise<void> {
  if (timed === true) {
    await page.clock.install({ time: NOW });
    await page.clock.pauseAt(new Date(NOW.getTime() + 1000));
  } else {
    await page.clock.setFixedTime(NOW);
  }
}

/** Opens Jobs with everything it reads and writes answered from a
    `Service`, which is given back. */
export async function open(page: Page, api: Api, given: Given = {}): Promise<Service> {
  await clock(page, given.timed);
  await signIn(page, api, given.who ?? OPERATOR);
  const service = answerJobs(api, given.service ?? new Service());
  await page.goto(given.address ?? LIST);
  await expect(page.locator("main h1")).toHaveText("Jobs");
  return service;
}

// The parts, by their markup: an open dialog hides the page from roles.
export const title = (page: Page) => page.locator("main h1");
export const notices = (page: Page) =>
  page.locator("main > [role=status], main > [data-notices] > [role=status]");
export const filters = (page: Page) => page.locator('main [role=group][aria-label="State"] button');
export const filter = (page: Page, name: string) =>
  page.locator('main [role=group][aria-label="State"] button', { hasText: new RegExp(`^${name}`) });
/** The Kind filter: its select, and what it offers. */
export const kind = (page: Page) => page.locator("main label", { hasText: /^Kind/ }).locator("select");
export const kindOptions = (page: Page) => kind(page).locator("option");
export const list = (page: Page) => page.locator('main section[aria-labelledby="jb-list"]');
export const listLabel = (page: Page) => page.locator("#jb-list");
export const rows = (page: Page) => list(page).locator("> div > a");
/** A row, by the job's number. */
export const row = (page: Page, id: number) =>
  rows(page).filter({ has: page.locator("span > span:first-child", { hasText: new RegExp(`^#${id}$`) }) });
export const shownRow = (page: Page) => list(page).locator('a[aria-current="true"]');
export const listNote = (page: Page) => list(page).locator("> p");
/** What each row says: number and kind, about, chip, when. */
export async function drawn(page: Page): Promise<string[][]> {
  return rows(page).evaluateAll((all) =>
    all.map((one) => {
      const [names, state] = [...one.children] as HTMLElement[];
      const [id, kind, about] = [...names!.children].map((part) => part.textContent ?? "");
      const [chip, when] = [...state!.children].map((part) => part.textContent ?? "");
      return [id!, kind!, about!, chip!, when!];
    }),
  );
}
/** The job shown. */
export const job = (page: Page) => page.locator("main article");
export const jobName = (page: Page) => page.locator("main article h2");
export const head = (page: Page) => page.locator("main article > div").first();
export const part = (page: Page, id: "jb-err" | "jb-rep" | "jb-time" | "jb-sum") =>
  page.locator(`main article section[aria-labelledby="${id}"]`);
export const facts = (page: Page, id: "jb-time" | "jb-sum") => part(page, id).locator("dl > div");
/** The rows of a list of facts, each "key|value|note". */
export async function factsOf(page: Page, id: "jb-time" | "jb-sum"): Promise<string[]> {
  return facts(page, id).evaluateAll((all) =>
    all.map((one) => {
      const key = one.querySelector("dt")?.textContent ?? "";
      const [value, note] = [...(one.querySelector("dd")?.children ?? [])].map(
        (item) => item.textContent ?? "",
      );
      return [key, value ?? "", (note ?? "").trim()].join("|");
    }),
  );
}
export const actions = (page: Page) => page.locator('main article section[aria-label="Actions"]');
export const actionNote = (page: Page) => actions(page).locator("> p");
export const cancelButton = (page: Page) => actions(page).locator("button", { hasText: /^Cancel job$/ });
export const retryButton = (page: Page) =>
  actions(page).locator("button", { hasText: /^Retry as a new job$/ });
export const dialog = (page: Page, name: string | RegExp = /^Cancel job #\d+\?$/) =>
  page.getByRole("dialog", { name });
export const dialogs = (page: Page) => page.locator("[role=dialog]");

export const listReads = (api: Api) => api.calls("get", "/jobs");
export const jobReads = (api: Api) => api.calls("get", "/jobs/{job_id}");
export const reportReads = (api: Api) => api.calls("get", "/reports/{report_id}");
export const titleReads = (api: Api) => api.calls("get", "/reports");
export const campaignReads = (api: Api) => api.calls("get", "/campaigns");
export const cancels = (api: Api) => api.calls("post", "/jobs/{job_id}/cancel");
export const retries = (api: Api) => api.calls("post", "/jobs/{job_id}/retry");
/** Every request that was not a read, as "METHOD /path". */
export const writes = (api: Api) => api.log().filter((line) => !line.startsWith("GET "));

export type { Locator };
