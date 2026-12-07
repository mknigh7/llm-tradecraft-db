// Reports, /app/reports: how its three reads fail beside each other, and
// paging while a list is read. The list and the numbers are in
// reports.spec.ts.
import type { Page } from "@playwright/test";
import { answerReports, COUNTS, RELEASES, report, rows, SAMPLE } from "./data/reports";
import { expect, held, refuse, signIn, test } from "./fixtures";

const START = new Date("2026-11-13T10:00:00Z");
const down = () => refuse(503, "unavailable", "The service is temporarily unavailable.");
const limited = (seconds: number) =>
  refuse(429, "rate_limited", "Too many requests.", undefined, { "Retry-After": String(seconds) });

const inventory = (page: Page) => page.getByRole("region", { name: "Reports" });
const body = (page: Page) => inventory(page).getByRole("table").locator("tbody tr");
const notice = (page: Page) => page.getByRole("main").getByRole("status").first();

test("the releases cannot be read when the page opens: a notice says so, and its retry reads them", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api);
  let up = false;
  api.answer("get", "/attack/versions", () => (up ? RELEASES : down()));
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await page.goto("/app/reports");

  // The list and the numbers are shown; the failure is said over them.
  await expect(body(page)).toHaveCount(7);
  await expect(notice(page)).toContainText("The service is not available.");
  await expect(notice(page)).toContainText("The page tries again in 5 seconds.");
  await expect(inventory(page).getByText(/^Showing /)).not.toContainText("ATT&CK");
  const made = api.calls("get", "/attack/versions").length;

  up = true;
  await notice(page).getByRole("button", { name: "Try again now" }).click();
  await expect(notice(page)).toHaveCount(0);
  expect(api.calls("get", "/attack/versions")).toHaveLength(made + 1);
  await expect(inventory(page).getByText(/^Showing /)).toContainText(
    "ATT&CK Enterprise 20.1 (current)",
  );
  await expect(body(page)).toHaveCount(7);
});

test("the numbers wait as long as the service asked, also when the rows change meanwhile", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api);
  const job = (state: "running" | "succeeded") => ({
    id: 886,
    kind: "extraction" as const,
    state,
    error: null,
  });
  let moved = false;
  let refused = false;
  api.answer("get", "/reports", () => [
    moved
      ? report(300, { state: "ready", latest_job: job("succeeded") })
      : report(300, { state: "enriching", latest_job: job("running") }),
    ...SAMPLE,
  ]);
  api.answer("get", "/counts", () => (refused ? limited(60) : COUNTS));
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await page.goto("/app/reports");
  await expect(body(page)).toHaveCount(8);
  await expect(body(page).first()).toContainText("enriching");
  const counted = () => api.calls("get", "/counts").length;
  expect(counted()).toBe(1);

  // The numbers are refused at their own time, with a wait of a minute.
  refused = true;
  await page.clock.runFor(30_000);
  await expect.poll(counted).toBe(2);
  await expect(notice(page)).toContainText("Too many requests.");

  // The list, read every five seconds, now shows the report further on.
  moved = true;
  await page.clock.runFor(5000);
  await expect(body(page).first()).toContainText("ready");
  await page.clock.runFor(1000);
  expect(counted()).toBe(2);

  // The minute over, the numbers are asked for again.
  refused = false;
  await page.clock.runFor(54_000);
  await expect.poll(counted).toBe(3);
  await expect(notice(page)).toHaveCount(0);
});

test("while another state is read, the rows of the last one are not paged from", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api);
  // Ready reports 300 down to 181, and two failed ones newer than those.
  const ready = rows(300, 120);
  const failed = [report(320, { state: "failed" }), report(310, { state: "failed" })];
  const slow = held();
  api.answer("get", "/reports", async (call) => {
    const state = call.query["state"]?.[0];
    if (state === "failed") await slow.promise;
    const before = Number(call.query["before"]?.[0] ?? Infinity);
    const limit = Number(call.query["limit"]![0]);
    return (state === "failed" ? failed : ready).filter((row) => row.id < before).slice(0, limit);
  });
  await page.goto("/app/reports?state=ready");
  await expect(body(page)).toHaveCount(50);
  const pages = inventory(page).getByRole("navigation", { name: "Pages of the inventory" });
  await expect(pages.getByRole("link", { name: "Older reports" })).toHaveAttribute(
    "href",
    "/app/reports?state=ready&before=251",
  );

  // "Failed" is chosen and its answer is slow: the ready rows stay, with
  // no way to page the failed ones from the last of them.
  await page.getByRole("group", { name: "State" }).getByRole("button", { name: "Failed" }).click();
  await expect(page).toHaveURL(/\/app\/reports\?state=failed$/);
  await expect(inventory(page)).toHaveAttribute("aria-busy", "true");
  await expect(body(page)).toHaveCount(50);
  await expect(page.getByRole("link", { name: "Older reports" })).toHaveCount(0);

  slow.release();
  await expect(body(page)).toHaveCount(2);
  await expect(body(page).first()).toContainText("Report number 320");
  await expect(page.getByRole("link", { name: "Older reports" })).toHaveCount(0);
});
