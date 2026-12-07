// The browser check (design 8.6): the production build, behind the real
// reverse proxy and its headers. It is run in Playwright's container by
// `scripts/e2e.sh`, which builds, starts the test stack and sets what this
// file reads:
//
//   LTDB_APP   where the proxy listens (the test stack's, port 8081)
//   LTDB_REAL  "1" runs the tests of e2e/real against the service itself,
//              one at a time; otherwise the tests answer the API's
//              requests themselves and run in parallel
//   LTDB_SEEDER       where the test database is seeded again before each
//                     write scenario of e2e/real (support/seeder.ts)
//   LTDB_E2E_RESULTS  a file that gets a line for each test of a real-API
//                     run, for the script's summary (support/results.ts)
import { defineConfig, devices } from "@playwright/test";

const real = process.env.LTDB_REAL === "1";
const results = process.env.LTDB_E2E_RESULTS;
// The canvas is drawn 1440 wide, and so are the baselines.
const viewport = { width: 1440, height: 900 };

export default defineConfig({
  testDir: real ? "e2e/real" : "e2e",
  testIgnore: real ? [] : ["real/**"],
  // The real-API tests share one database.
  fullyParallel: !real,
  workers: real ? 1 : undefined,
  forbidOnly: true,
  // A real-API test that fails is tried once more, and the run goes on. It
  // is not hidden: one that passes only then is listed as flaky, here and
  // in the script's summary, and one that fails twice fails the run. A
  // write scenario is seeded again before the second try (fixtures.ts).
  retries: real ? 1 : 0,
  reporter: real && results ? [["list"], ["./e2e/support/results.ts"]] : "list",
  outputDir: process.env.LTDB_E2E_OUT ?? "test-results",
  // One baseline for each page state, Chromium only (support/look.ts).
  snapshotPathTemplate: "e2e/baselines/{arg}{ext}",
  // A handful of pixels, not a share of the picture: a tenth of a percent
  // of 1440 by 900 let the name in the header move 24px unnoticed.
  expect: { toHaveScreenshot: { animations: "disabled", maxDiffPixels: 40 } },
  use: { baseURL: process.env.LTDB_APP ?? "http://127.0.0.1:8081" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], viewport } },
    { name: "firefox", use: { ...devices["Desktop Firefox"], viewport } },
    { name: "edge", use: { ...devices["Desktop Edge"], channel: "msedge", viewport } },
  ],
});
