// What every browser test starts from: the policy check, and the helper
// that answers and records the API's requests (support/api.ts).
import { test as base, expect, type Page } from "@playwright/test";
import { OPERATOR, type CurrentKey } from "./data/keys";
import { Api } from "./support/api";
import { isWriteScenario, seedAgain } from "./support/seeder";

export { empty, held, noAnswer, raw, refuse, reply } from "./support/api";
export type { Call } from "./support/api";

/** The key the answered tests put in the tab. It is not a key of any service. */
export const TEST_KEY = "a-key-for-the-test";

/** Puts a key in the tab and answers `GET /keys/current` for it. */
export async function signIn(page: Page, api: Api, who: CurrentKey = OPERATOR): Promise<void> {
  await page.addInitScript((key) => sessionStorage.setItem("ltdb.key", key), TEST_KEY);
  api.answer("get", "/keys/current", who);
}

/** The key in use, in the header: the link to the key page. */
export function keyInUse(page: Page, who: CurrentKey = OPERATOR) {
  return page.getByRole("link", {
    name: `Key in use: ${who.name}, ${who.role} key. Open the key page`,
    exact: true,
  });
}

/** What the header shows in its place once the key was refused. Found by
    its label and not its role: an open dialog hides the page from roles. */
export function noKey(page: Page) {
  return page.locator('button[aria-label="No key in use. Enter a key"]');
}

/** The key dialog that opens over a page on a 401. */
export function keyDialog(page: Page) {
  return page.getByRole("dialog", { name: "Enter your API key again" });
}

/** The key the tab holds, or null. */
export function storedKey(page: Page): Promise<string | null> {
  return page.evaluate(() => sessionStorage.getItem("ltdb.key"));
}

/** Puts a key in the tab that the service will refuse, once: a reload
    does not put it back. */
export async function staleKey(page: Page, key = "a-refused-key"): Promise<void> {
  await page.addInitScript((value) => {
    if (!sessionStorage.getItem("seen")) sessionStorage.setItem("ltdb.key", value);
    sessionStorage.setItem("seen", "1");
  }, key);
}

/** Hides the tab from the page, or shows it again, as a switch of tabs does. */
export async function setVisible(page: Page, visible: boolean): Promise<void> {
  await page.evaluate((state) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => state === "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }, visible ? "visible" : "hidden");
}

type Violation = { directive: string; blocked: string; source: string };

export const test = base.extend<{ fresh: void; violations: string[]; api: Api }>({
  // A write scenario of e2e/real starts from the seed, whichever ran
  // before it and each time it is tried: the test database is seeded
  // again first (support/seeder.ts). No other test asks for it. The
  // seeding has a time of its own, outside the test's.
  fresh: [
    // Playwright reads the pattern for what a fixture asks for: this one, nothing.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use, testInfo) => {
      if (isWriteScenario(testInfo.file)) await seedAgain();
      await use();
    },
    { auto: true, timeout: 60_000 },
  ],
  // Every test fails when the page breaks the Content Security Policy, or
  // when the browser's console says so (design 8.6: a violation is a fault).
  violations: [
    async ({ page }, use) => {
      const found: string[] = [];
      await page.addInitScript(() => {
        const store: Violation[] = [];
        (window as unknown as { __violations: Violation[] }).__violations = store;
        document.addEventListener("securitypolicyviolation", (event) => {
          store.push({
            directive: event.violatedDirective,
            blocked: event.blockedURI,
            source: `${event.sourceFile}:${event.lineNumber}`,
          });
        });
      });
      page.on("console", (message) => {
        if (/content[- ]security[- ]policy/i.test(message.text())) found.push(message.text());
      });
      page.on("pageerror", (error) => found.push(`page error: ${error.message}`));
      await use(found);
      const reported = await page
        .evaluate(() => (window as unknown as { __violations: Violation[] }).__violations)
        .catch(() => []);
      for (const violation of reported ?? []) found.push(JSON.stringify(violation));
      expect(found, "Content Security Policy violations and page errors").toEqual([]);
    },
    { auto: true },
  ],
  // The API's requests are answered by the test, and one that the test
  // did not expect fails it. The real-API tests do not use this.
  api: async ({ page }, provide) => {
    const api = new Api(page);
    await api.start();
    await provide(api);
    expect(api.unanswered(), "requests the test registered no answer for").toEqual([]);
  },
});

export { expect };
