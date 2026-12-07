// The figure loader in the browser (design 8.6, "Loading figures"), on a
// report's Figures tab with answered requests: a hundred figures, four at
// a time, each once; abort on removal; the key lost and changed; object
// URLs made and revoked; an answer that is no PNG. The loader's rules
// without a browser are src/figures/loader.test.ts.
import type { Page } from "@playwright/test";
import { READER } from "./data/keys";
import { answerReport } from "./data/report";
import { answerReports } from "./data/reports";
import { PNG } from "./data/png";
import { figure, hundred } from "./data/tabs";
import { expect, held, raw, setVisible, signIn, test } from "./fixtures";
import type { Api } from "./support/api";
import {
  broken,
  down,
  enterKey,
  keyAsked,
  limited,
  main,
  notFound,
  stopClock,
  unauthenticated,
} from "./support/reportPage";
import {
  countUrls,
  expectDrawn,
  figureCard,
  FIGURES,
  imageReads,
  ordinals,
  pictures,
  relevant,
  sources,
  urls,
  viewer,
} from "./support/tabsPage";

const image = () => raw(PNG, "image/png", { "Cache-Control": "no-store" });

/** Answers the pictures only when the test lets them go, and counts how
    many are under way at once. */
function gated(api: Api) {
  let open = 0;
  let most = 0;
  let gate = held();
  api.answer("get", "/reports/{report_id}/figures/{ordinal}/image", async () => {
    open += 1;
    most = Math.max(most, open);
    await gate.promise;
    open -= 1;
    return image();
  });
  return {
    most: () => most,
    open: () => open,
    /** Lets everything held go, and holds what comes after. */
    release: () => {
      const before = gate;
      gate = held();
      before.release();
    },
    /** Lets everything go from now on. */
    free: () => gate.release(),
  };
}

async function start(page: Page, api: Api, list = hundred()) {
  await countUrls(page);
  await signIn(page, api);
  answerReport(api, { figures: list });
}

test("a report with 100 figures: only those near the window are fetched, four at a time, and each exactly once", async ({
  page,
  api,
}) => {
  await start(page, api);
  const gate = gated(api);
  await page.goto(FIGURES);
  await expect(relevant(page).locator("button")).toHaveCount(100);
  // Four requests, and no fifth while they are held.
  await expect.poll(() => imageReads(api).length).toBe(4);
  await page.waitForTimeout(300);
  expect(imageReads(api)).toHaveLength(4);
  expect(ordinals(imageReads(api))).toEqual([1, 2, 3, 4]);
  await expect(pictures(page, "loading")).not.toHaveCount(0);
  // The window shows four to a row: the rows in it and near it are wanted, the rest wait.
  const wanted = await pictures(page, "loading").count();
  expect(wanted).toBeGreaterThanOrEqual(12);
  expect(wanted).toBeLessThanOrEqual(32);
  await expect(pictures(page, "waiting")).toHaveCount(100 - wanted);

  // As they are answered the next are asked for, in order, never more than four.
  for (let round = 0; round < 3; round += 1) {
    gate.release();
    await expect.poll(() => imageReads(api).length).toBe(4 * (round + 2));
  }
  expect(ordinals(imageReads(api))).toEqual(Array.from({ length: 16 }, (_, index) => index + 1));
  gate.free();
  await expect(pictures(page, "shown")).toHaveCount(wanted);
  expect(imageReads(api)).toHaveLength(wanted);
  await expect(pictures(page, "waiting")).toHaveCount(100 - wanted);

  // Down the page, the rest come near and are fetched.
  for (let step = 0; step < 12; step += 1) {
    await page.mouse.wheel(0, 700);
    await page.waitForTimeout(100);
  }
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(pictures(page, "shown")).toHaveCount(100);
  await expectDrawn(page);
  // Each figure once, and never more than four at once.
  expect(ordinals(imageReads(api)).sort((a, b) => a - b)).toEqual(Array.from({ length: 100 }, (_, index) => index + 1));
  expect(gate.most()).toBe(4);
  // Back at the top nothing is asked again: the pictures stay with their figures.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  expect(imageReads(api)).toHaveLength(100);

  // One object URL for each picture, each shown from its own; all revoked when the tab is left.
  const counted = await urls(page);
  expect(counted.made).toHaveLength(100);
  expect(new Set(counted.made).size).toBe(100);
  expect(counted.revoked).toEqual([]);
  expect((await sources(page)).sort()).toEqual([...counted.made].sort());
  expect(counted.made.every((url) => url.startsWith("blob:"))).toBe(true);
  await page.getByRole("navigation", { name: "Report sections" }).getByRole("link", { name: /^Behaviors/ }).click();
  await expect(page.locator('section[aria-label="Behaviors"]')).toBeVisible();
  const after = await urls(page);
  expect(after.made).toHaveLength(100);
  expect([...after.revoked].sort()).toEqual([...after.made].sort());
});

test("the viewer's figure goes before those waiting, and shares the card's request: one fetch for a figure", async ({
  page,
  api,
}) => {
  await start(page, api);
  const gate = gated(api);
  await page.goto(`${FIGURES}?figure=40`);
  await expect(viewer(page)).toBeVisible();
  await expect.poll(() => imageReads(api).length).toBe(4);
  gate.release();
  await expect.poll(() => imageReads(api).length).toBe(8);
  // The viewer's figure was put first, before the cards that had asked earlier.
  expect(ordinals(imageReads(api)).slice(0, 8)).toContain(40);
  gate.free();
  await expect(pictures(viewer(page), "shown")).toHaveCount(1);
  // Brought near, its card shows the same blob from an object URL of its own, with no second request.
  await figureCard(page, 40).evaluate((card) => card.scrollIntoView());
  await expect(pictures(figureCard(page, 40), "shown")).toHaveCount(1);
  expect(ordinals(imageReads(api)).filter((ordinal) => ordinal === 40)).toHaveLength(1);
  const card = await figureCard(page, 40).locator("img").getAttribute("src");
  const shown = await viewer(page).locator("img").getAttribute("src");
  expect(card).not.toBe(shown);
  // The viewer's is revoked when it closes; the card's stays.
  await viewer(page).getByRole("button", { name: "Close" }).click();
  await expect(viewer(page)).toBeHidden();
  expect((await urls(page)).revoked).toEqual([shown]);
});

test("figures that leave the page have their requests aborted, and what is answered afterwards makes no object URL", async ({
  page,
  api,
}) => {
  await start(page, api);
  const gate = gated(api);
  await page.goto(FIGURES);
  await expect.poll(() => imageReads(api).length).toBe(4);
  await page.getByRole("navigation", { name: "Report sections" }).getByRole("link", { name: /^Behaviors/ }).click();
  await expect(page.locator('section[aria-label="Behaviors"]')).toBeVisible();
  await expect.poll(() => imageReads(api).map((call) => call.aborted)).toEqual([true, true, true, true]);
  gate.free();
  await page.waitForTimeout(300);
  // None of those waiting was started, and nothing was made of the four.
  expect(imageReads(api)).toHaveLength(4);
  expect((await urls(page)).made).toEqual([]);
});

test("a key refused: pictures are taken off the page and their object URLs revoked, requests under way are aborted, and a late answer is thrown away; a new key fetches with that key", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await start(page, api, hundred().slice(0, 12));
  let hold = false;
  const gate = held();
  api.answer("get", "/reports/{report_id}/figures/{ordinal}/image", async (call) => {
    if (hold && call.key !== "ltdb_another") await gate.promise;
    return image();
  });
  await page.goto(FIGURES);
  await expect(pictures(page, "shown")).toHaveCount(12);
  expect((await urls(page)).made).toHaveLength(12);

  // Four more figures appear (the list is read again), and their pictures are held.
  hold = true;
  answerReport(api, { figures: hundred().slice(0, 16) });
  api.answer("get", "/reports/{report_id}/figures/{ordinal}/image", async (call) => {
    if (hold && call.key !== "ltdb_another") await gate.promise;
    return image();
  });
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(relevant(page).locator("button")).toHaveCount(16);
  await expect.poll(() => imageReads(api).length).toBe(16);
  await expect(pictures(page, "loading")).toHaveCount(4);

  // The key is refused.
  api.answer("get", "/reports/{report_id}", () => unauthenticated());
  await setVisible(page, false);
  await setVisible(page, true);
  await keyAsked(page);
  await expect(pictures(page, "shown")).toHaveCount(0);
  await expect(pictures(page, "waiting")).toHaveCount(16);
  await expect(page.locator("img")).toHaveCount(0);
  let counted = await urls(page);
  expect([...counted.revoked].sort()).toEqual([...counted.made].sort());
  expect(counted.made).toHaveLength(12);
  expect(imageReads(api).slice(12).map((call) => call.aborted)).toEqual([true, true, true, true]);
  // Without a key nothing is fetched.
  await page.clock.runFor(60_000);
  expect(imageReads(api)).toHaveLength(16);
  // The answers of the old key arrive now: nothing is made of them.
  gate.release();
  await page.waitForTimeout(300);
  expect((await urls(page)).made).toHaveLength(12);
  await expect(page.locator("img")).toHaveCount(0);

  // Another key: every picture is fetched again, with it, and none comes from memory.
  answerReport(api, { figures: hundred().slice(0, 16) });
  api.answer("get", "/keys/current", READER);
  await enterKey(page, "ltdb_another", READER);
  await expect(pictures(page, "shown")).toHaveCount(16);
  expect(imageReads(api)).toHaveLength(32);
  expect(imageReads(api).slice(16).map((call) => call.key)).toEqual(Array.from({ length: 16 }, () => "ltdb_another"));
  expect(ordinals(imageReads(api).slice(16)).sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, n) => n + 1));
  counted = await urls(page);
  expect(counted.made).toHaveLength(28);
  expect(counted.revoked).toHaveLength(12);
  await expectDrawn(page);
});

test("an answer that is not a PNG, or not a success, is refused: no picture and no object URL, in the service's words", async ({
  page,
  api,
}) => {
  await start(page, api, [1, 2, 3, 4, 5].map((ordinal) => figure(ordinal, { caption: `Figure ${ordinal}` })));
  api.answer("get", "/reports/{report_id}/figures/{ordinal}/image", (call) => {
    const ordinal = Number(call.params["ordinal"]);
    if (ordinal === 1) return raw("<html><script>window.__ran = 1</script></html>", "text/html");
    if (ordinal === 2) return raw(PNG, "image/jpeg");
    if (ordinal === 3) return notFound("Figure");
    if (ordinal === 4) return raw('<svg xmlns="http://www.w3.org/2000/svg"/>', "image/svg+xml");
    return image();
  });
  await page.goto(`${FIGURES}?figure=1`);
  await expect(pictures(main(page), "failed")).toHaveCount(4);
  await expect(pictures(main(page), "shown")).toHaveCount(1);
  for (const ordinal of [1, 2, 4])
    await expect(figureCard(page, ordinal).locator("[data-picture]")).toContainText(
      "The service did not answer with a picture.",
    );
  await expect(figureCard(page, 3).locator("[data-picture]")).toContainText("Figure not found.");
  // The viewer says the same, without a second request: a refusal is not asked for again by itself.
  await expect(viewer(page).getByRole("alert")).toHaveText("The service did not answer with a picture.");
  expect(ordinals(imageReads(api)).sort()).toEqual([1, 2, 3, 4, 5]);
  expect((await urls(page)).made).toHaveLength(1);
  await expect(page.locator("img")).toHaveCount(1);
  expect(await page.evaluate(() => (window as unknown as { __ran?: number }).__ran)).toBeUndefined();
  // "Try again now" in the viewer asks once more.
  api.answer("get", "/reports/{report_id}/figures/{ordinal}/image", () => image());
  await viewer(page).getByRole("button", { name: "Try again now" }).click();
  await expect(pictures(viewer(page), "shown")).toHaveCount(1);
  await expect(pictures(figureCard(page, 1), "shown")).toHaveCount(1);
  expect(ordinals(imageReads(api)).filter((ordinal) => ordinal === 1)).toHaveLength(2);
});

test("a picture that fails for a passing reason is tried again after the wait, and a wait the service asked for is kept", async ({
  page,
  api,
}) => {
  await stopClock(page);
  // One figure: a success of another would end the growing waits, as the rule has it.
  await start(page, api, [figure(2, { caption: "Figure 2" })]);
  let answer: "down" | "broken" | "limited" | "ok" = "down";
  api.answer("get", "/reports/{report_id}/figures/{ordinal}/image", () =>
    answer === "ok" ? image() : answer === "down" ? down() : answer === "broken" ? broken() : limited(60),
  );
  await page.goto(FIGURES);
  const second = figureCard(page, 2).locator("[data-picture]");
  await expect(second).toHaveAttribute("data-picture", "retrying");
  await expect(second).toContainText("The image could not be loaded. It is tried again.");
  const asked = () => ordinals(imageReads(api)).filter((ordinal) => ordinal === 2).length;
  expect(asked()).toBe(1);
  /** Moves the clock to the next try, and lets the page take its answer in
      before the clock is moved again: the next wait starts from it. */
  const next = async (ms: number, count: number) => {
    const answered = page.waitForResponse((response) => response.url().endsWith("/image"));
    await page.clock.runFor(ms);
    await answered;
    expect(asked()).toBe(count);
    await page.evaluate(async () => {
      for (let turn = 0; turn < 5; turn += 1)
        await new Promise((done) => {
          const channel = new MessageChannel();
          channel.port1.onmessage = () => done(null);
          channel.port2.postMessage(0);
        });
    });
  };
  // 5 seconds, then 10.
  answer = "broken";
  await page.clock.runFor(4900);
  expect(asked()).toBe(1);
  await next(100, 2);
  await page.clock.runFor(9000);
  expect(asked()).toBe(2);
  answer = "limited";
  await next(1000, 3);
  // The service asked for a minute: nothing before it is over.
  await expect(second).toHaveAttribute("data-picture", "retrying");
  await page.clock.runFor(59_000);
  expect(asked()).toBe(3);
  answer = "ok";
  await page.clock.runFor(1000);
  await expect(pictures(page, "shown")).toHaveCount(1);
  expect(asked()).toBe(4);
  expect((await urls(page)).made).toHaveLength(1);
});

test("the pictures are fetched with the key in a header, never in the address, and shown under the page's policy", async ({
  page,
  api,
}) => {
  await start(page, api, hundred().slice(0, 3));
  answerReports(api);
  await page.goto(FIGURES);
  await expect(pictures(page, "shown")).toHaveCount(3);
  await expectDrawn(page);
  for (const call of imageReads(api)) {
    expect(call.key).toBe("a-key-for-the-test");
    expect(call.query).toEqual({});
    expect(call.path).toMatch(/^\/reports\/206\/figures\/\d+\/image$/);
    expect(call.headers["cache-control"] ?? call.headers["pragma"] ?? "no-cache").toMatch(/no-/);
  }
  // Nothing was stored in the browser but the key.
  expect(await page.evaluate(() => [Object.keys(sessionStorage), Object.keys(localStorage)])).toEqual([["ltdb.key"], []]);
  expect(await page.evaluate(() => document.cookie)).toBe("");
});

test("the box of a cited figure in a behavior's panel shows its picture once it is in view, and gives it up when the panel closes", async ({
  page,
  api,
}) => {
  await countUrls(page);
  await signIn(page, api);
  answerReport(api);
  await page.goto(`/app/reports/206?behavior=4117`);
  const drawer = page.getByRole("dialog", { name: "Behavior B17 · report-supported" });
  const box = drawer.getByRole("link", { name: "Open figure F3" });
  await expect(box).toBeAttached();
  await box.scrollIntoViewIfNeeded();
  // The picture itself, not the box that stands for it until it is loaded.
  await expect(box.locator("img")).toBeVisible();
  await expect(box.locator("img")).toHaveAccessibleName("Figure F3: Section mapping and thread context write");
  await expectDrawn(page);
  expect(imageReads(api).map((call) => call.params)).toEqual([{ report_id: "206", ordinal: "3" }]);
  // The box is 150 by 104, as drawn, with the picture fitted into it.
  expect(await box.boundingBox()).toMatchObject({ width: 150, height: 104 });
  const made = (await urls(page)).made;
  expect(made).toHaveLength(1);
  await drawer.getByRole("button", { name: "Close" }).click();
  await expect(drawer).toBeHidden();
  await expect.poll(async () => (await urls(page)).revoked).toEqual(made);
  // Opened again, the picture comes from the tab's memory: no second request.
  await page.locator('section[aria-label="Behaviors"] > button').nth(2).click();
  await drawer.getByRole("link", { name: "Open figure F3" }).scrollIntoViewIfNeeded();
  await expect(drawer.locator("img")).toBeVisible();
  expect(imageReads(api)).toHaveLength(1);
  expect((await urls(page)).made).toHaveLength(2);
});
