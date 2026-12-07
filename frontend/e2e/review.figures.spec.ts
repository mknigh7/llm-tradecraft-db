// Select figures: the page's reads, its regions and each of its controls.
// What must not happen is in review.figures.guard.spec.ts.
import { answerQueue } from "./data/queue";
import { answerReport, report as fullReport, TITLE as REPORT_TITLE, unready } from "./data/report";
import {
  afterConfirmation,
  allDecided,
  answerReviewFigures,
  Board,
  confirmedAs,
  decided,
  figure,
  figureList,
  figures,
  ID,
  META,
  NEXT_ID,
  NEXT_ROW,
  NEXT_TITLE,
  REPORT,
  selecting,
  WAITING,
} from "./data/reviewFigures";
import { expect, held, noAnswer, refuse, reply, setVisible, signIn, test } from "./fixtures";
import { expectPrimary } from "./support/look";
import {
  address,
  alert,
  back,
  bar,
  blocked,
  box,
  broken,
  card,
  cards,
  chip,
  confirm,
  confirms,
  counts,
  decision,
  decisions,
  down,
  drop,
  expectBusy,
  forbidden,
  imageReads,
  invalid,
  keep,
  listReads,
  MARKUP,
  meta,
  movedOn,
  note,
  notices,
  open,
  pictures,
  place,
  pressed,
  refusedOn,
  reportReads,
  settled,
  skip,
  title,
  until,
  viewer,
  viewerButton,
  viewerDecision,
  viewerRefused,
  waitingReads,
  words,
  writes,
} from "./support/reviewFiguresPage";

test("the address opens the page: its regions in the order drawn, and what it asks for", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(page).toHaveURL(new RegExp(`${address()}$`));
  await expect(back(page)).toHaveAttribute("href", "/app/review");
  await expect(place(page)).toHaveText("Figures to select · 1 of 2");
  await expect(skip(page)).toHaveAttribute("href", `/app/review/${NEXT_ID}/figures`);
  await expect(chip(page)).toHaveText("figure selection");
  await expect(meta(page)).toHaveText(META);

  // The seven cards in the order of their numbers, each with its box, its three lines and its decision.
  await expect(cards(page)).toHaveCount(7);
  expect(
    await page.locator("main article > button").evaluateAll((all) => all.map((one) => one.getAttribute("aria-label"))),
  ).toEqual([1, 2, 3, 4, 5, 6, 7].map((n) => `View F${n} larger`));
  await expect(words(page, 1)).toHaveText([
    "Consent prompt shown for the malicious application",
    "F1 · anchors at L18 · 1280×720",
    "No suggestion",
  ]);
  await expect(words(page, 5)).toHaveText([
    "Publisher logo",
    "F5 · anchors at L1 · 180×48",
    "Suggested drop · smaller than 64 pixels on one side",
  ]);
  await expect(words(page, 7)).toHaveText([
    "Report cover artwork",
    "F7 · anchors at L1 · 2400×1350",
    "No suggestion",
  ]);
  expect(
    await page.locator("main article > [role=group]").evaluateAll((all) => all.map((one) => one.getAttribute("aria-label"))),
  ).toEqual([1, 2, 3, 4, 5, 6, 7].map((n) => `Decision for F${n}`));
  await expect(page.getByRole("group", { name: "Decision for F1" }).getByRole("button")).toHaveText([
    "Keep",
    "Drop",
  ]);
  for (const n of [1, 2, 3, 4, 6, 7]) expect(await pressed(decision(page, n))).toBeNull();
  expect(await pressed(decision(page, 5))).toBe("drop");
  await expect(card(page, 1)).toHaveAttribute("data-decision", "undecided");
  await expect(card(page, 5)).toHaveAttribute("data-decision", "irrelevant");

  // The bar: the counts, and what is still to do. No confirmation is offered.
  await expect(counts(page)).toHaveText("0 kept · 1 dropped · 6 undecided");
  await expect(blocked(page)).toHaveText("Decide the remaining 6 figures to continue.");
  await expect(confirm(page)).toHaveCount(0);
  await expect(bar(page).locator("button")).toHaveCount(0);
  await expect(viewer(page)).toHaveCount(0);

  // The pictures near the window are shown, each from an address of the page's own.
  await expect(pictures(card(page, 1), "shown")).toHaveCount(1);
  await expect(card(page, 1).locator("img")).toHaveAttribute("alt", "Figure F1: Consent prompt shown for the malicious application");
  await expect(card(page, 1).locator("img")).toHaveAttribute("src", /^blob:/);
  await expect(card(page, 1).locator("img")).toHaveAttribute("width", "1280");
  await expect(card(page, 1).locator("img")).toHaveAttribute("height", "720");

  // One request each, and nothing written.
  expect(
    api
      .log()
      .filter((line) => line !== "GET /keys/current" && !line.endsWith("/image"))
      .sort(),
  ).toEqual(
    [
      `GET /reports/${ID}`,
      "GET /reports?state=awaiting_figure_selection&limit=200",
      `GET /reports/${ID}/figures`,
    ].sort(),
  );
  expect(reportReads(api)[0]!.params).toEqual({ report_id: String(ID) });
  expect(reportReads(api)[0]!.query).toEqual({});
  expect(waitingReads(api)[0]!.query).toEqual({ state: ["awaiting_figure_selection"], limit: ["200"] });
  expect(listReads(api)[0]!.params).toEqual({ report_id: String(ID) });
  expect(listReads(api)[0]!.query).toEqual({});
  for (const call of imageReads(api)) {
    expect(call.params["report_id"]).toBe(String(ID));
    expect(call.query).toEqual({});
  }
  // A picture is asked for once.
  const asked = imageReads(api).map((call) => call.params["ordinal"]);
  expect(new Set(asked).size).toBe(asked.length);
  expect(writes(api)).toEqual([]);
});

test("a report that does not exist is the whole page, in the service's words, and its figures are not asked for", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  api.answer("get", "/reports/{report_id}", () => refuse(404, "not_found", "Report not found."));
  api.answer("get", "/reports", WAITING);
  await page.goto(address(999));
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Report 999 was not found");
  await expect(main).toContainText("Report not found.");
  await expect(main.getByRole("link", { name: "Back to queue" })).toHaveAttribute("href", "/app/review");
  expect(listReads(api)).toHaveLength(0);
  await expect(cards(page)).toHaveCount(0);

  // A number no number holds exactly is not asked for at all.
  const before = api.log().length;
  await page.goto("/app/review/900719925474099300/figures");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("This report was not found");
  expect(api.log().slice(before).filter((line) => line !== "GET /keys/current")).toEqual([]);
});

for (const [name, report, text, to] of [
  [
    "awaiting review",
    selecting({ state: "awaiting_review", confirmed_at: null, line_count: null }),
    "Its text has to be confirmed first. The figures are captured after that.",
    `/app/reports/${ID}`,
  ],
  [
    "capturing its figures",
    selecting({
      state: "capturing_figures",
      latest_job: { id: 7, kind: "figure_capture", state: "running", error: null },
    }),
    "Its figures are still being captured. The report comes back to the queue when that is done.",
    `/app/reports/${ID}`,
  ],
  [
    "enriching",
    selecting({ state: "enriching" }),
    "Its figures were selected, and the selection cannot be changed.",
    `/app/reports/${ID}/figures`,
  ],
  [
    "failed",
    selecting({ state: "failed", latest_job: { id: 7, kind: "figure_capture", state: "failed", error: "timeout" } }),
    "The report failed, so there is nothing to select.",
    `/app/reports/${ID}`,
  ],
] as const) {
  test(`a report that is ${name} says so in place of the figures, and they are not asked for`, async ({
    page,
    api,
  }) => {
    await page.clock.install({ time: new Date("2026-11-13T10:00:00Z") });
    await signIn(page, api);
    answerReviewFigures(api, { report });
    await page.goto(address());
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(
      "This report's figures are not waiting to be selected",
    );
    await expect(main.locator("h1 + p")).toHaveText(text);
    await expect(main.getByRole("link", { name: "Back to queue" })).toHaveAttribute("href", "/app/review");
    await expect(main.getByRole("link", { name: "Open the report" })).toHaveAttribute("href", to);
    await expect(cards(page)).toHaveCount(0);
    expect(listReads(api)).toHaveLength(0);
    expect(imageReads(api)).toHaveLength(0);
    expect(writes(api)).toEqual([]);
  });
}

test("'Open the report' and 'Back to queue' on a report whose figures are not waiting lead where they say", async ({
  page,
  api,
}) => {
  await page.clock.setFixedTime(new Date("2026-11-13T10:00:00Z"));
  await signIn(page, api);
  const selected = selecting({ state: "ready" });
  answerReviewFigures(api, { report: selected });
  await page.goto(address());
  const main = page.getByRole("main");
  // The report's own page, on its Figures tab.
  answerReport(api, { report: fullReport({ id: ID }) });
  await main.getByRole("link", { name: "Open the report" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}/figures$`));
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(REPORT_TITLE);
  await expect(main.getByRole("link", { name: "Figures" })).toHaveAttribute("aria-current", "page");

  answerReviewFigures(api, { report: selected });
  await page.goBack();
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(
    "This report's figures are not waiting to be selected",
  );
  answerQueue(api);
  await main.getByRole("link", { name: "Back to queue" }).click();
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect(page.getByRole("heading", { level: 1, name: "Review queue" })).toBeVisible();
});

test("loading, a report that cannot be read yet, and figures the service refuses or cannot give yet", async ({
  page,
  api,
}) => {
  await page.clock.install({ time: new Date("2026-11-13T10:00:00Z") });
  await signIn(page, api);
  answerReviewFigures(api);
  const gate = held();
  let tries = 0;
  api.answer("get", "/reports/{report_id}", async () => {
    tries += 1;
    if (tries === 1) {
      await gate.promise;
      return down();
    }
    return REPORT;
  });
  let lists = 0;
  api.answer("get", "/reports/{report_id}/figures", () => {
    lists += 1;
    return lists === 1 ? broken() : figureList();
  });
  await page.goto(address());
  const main = page.getByRole("main");
  await expect(main.getByRole("status")).toHaveText("Loading…");
  gate.release();
  // A failure that may pass, with nothing to show yet: the whole page, tried again by itself.
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("The page could not be loaded");
  await expect(main).toContainText("The page tries again in 5 seconds.");
  await until(page, () => expect(tries).toBe(2));
  // The report is there; its figures cannot be read: the same, for the figures, tried again.
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("The page could not be loaded");
  await expect(main).toContainText("The service could not answer.");
  await expect(cards(page)).toHaveCount(0);
  await until(page, () => expect(lists).toBe(2));
  await expect(cards(page)).toHaveCount(7);
  await expect(title(page)).toBeVisible();

  // Figures the service refuses for good: its words, and nothing is tried again.
  api.answer("get", "/reports/{report_id}/figures", () => refuse(404, "not_found", "Report not found."));
  await page.goto(address());
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(`The figure list of report ${ID} was not found`);
  await expect(main).toContainText("Report not found.");
  await expect(main.getByRole("link", { name: "Back to queue" })).toHaveAttribute("href", "/app/review");
});

test("the figures fail under what is shown: the notice at the top, the wait kept, and the figures stay", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  await expect(cards(page)).toHaveCount(7);
  api.answer("get", "/reports/{report_id}/figures", down);
  // The tab is seen again: the list is read again, and fails.
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notices(page)).toContainText(["The service is not available."]);
  await expect(notices(page).first()).toContainText("The page tries again in 5 seconds.");
  await expect(cards(page)).toHaveCount(7);
  await expect(keep(decision(page, 1))).toBeVisible();
  api.answer("get", "/reports/{report_id}/figures", figureList());
  const before = listReads(api).length;
  await until(page, () => expect(listReads(api).length).toBe(before + 1));
  await expect(notices(page)).toHaveCount(0);
});

test("the place in the queue: a report the list does not have, the last report, and a list that cannot be read", async ({
  page,
  api,
}) => {
  await open(page, api, { waiting: [NEXT_ROW] });
  await expect(place(page)).toHaveText("Figures to select");
  await expect(skip(page)).toHaveCount(0);

  // The last of the two: nothing to skip to.
  api.answer("get", "/reports/{report_id}", selecting({}, NEXT_ROW));
  api.answer("get", "/reports", WAITING);
  await page.goto(address(NEXT_ID));
  await expect(title(page)).toHaveText(NEXT_TITLE);
  await expect(place(page)).toHaveText("Figures to select · 2 of 2");
  await expect(skip(page)).toHaveCount(0);

  // The list fails: a notice, and the page works without its place.
  api.answer("get", "/reports", down);
  await page.goto(address(NEXT_ID));
  await expect(title(page)).toHaveText(NEXT_TITLE);
  await expect(notices(page)).toContainText(["The service is not available."]);
  await expect(place(page)).toHaveText("Figures to select");
  await expect(cards(page)).toHaveCount(7);
});

test("the line under the title follows the capture job's counts; a figure without a caption, a line or a size", async ({
  page,
  api,
}) => {
  const odd = [
    figure(1, { caption: null, anchor_line: null, width: null, height: null }),
    figure(2, { caption: "   ", anchor_line: 4 }),
  ];
  await open(page, api, {
    figures: odd,
    capture: {
      references: 1,
      captured: 2,
      duplicates: 0,
      skipped: { too_large: 2, not_an_image: 1, a_reason_of_tomorrow: 1, unreachable: 0 },
    },
  });
  await expect(meta(page)).toHaveText(
    "Sample Publisher One · 1 image reference found · 2 captured · 4 skipped (1 a reason of tomorrow, 1 not an image, 2 too large). Kept figures get a description and a text transcription and become searchable. Dropped figures are stored but not described.",
  );
  await expect(words(page, 1)).toHaveText(["No caption", "F1 · no line", "No suggestion"]);
  await expect(words(page, 2)).toHaveText(["No caption", "F2 · anchors at L4 · 1200×800", "No suggestion"]);
  // In the viewer: the same, and the label of a picture with no size.
  api.answer("get", "/reports/{report_id}/figures/{ordinal}/image", () => refuse(404, "not_found", "Figure not found."));
  await box(page, 1).click();
  await expect(viewer(page)).toContainText("No caption");
  await expect(viewer(page)).toContainText("no line");

  // Counts that are not known yet, and a report with no publisher.
  answerReviewFigures(api, { report: selecting({ publisher: null }), capture: null });
  await page.goto(address());
  await expect(cards(page)).toHaveCount(7);
  await expect(meta(page)).toHaveText(
    "Kept figures get a description and a text transcription and become searchable. Dropped figures are stored but not described.",
  );
  answerReviewFigures(api, { report: selecting({ publisher: null }) });
  await page.goto(address());
  await expect(meta(page)).toContainText(/^9 image references found · 7 captured · 1 repeated image · 1 skipped \(too large\)\. Kept/);
});

test("a report without a title; a title, a publisher, a caption and a refusal with markup show as text", async ({
  page,
  api,
}) => {
  await open(page, api, {
    report: selecting({ title: MARKUP, publisher: MARKUP }),
    figures: [figure(1, { caption: MARKUP, anchor_line: 3 }), figure(2)],
    title: MARKUP,
  });
  await expect(meta(page)).toContainText(MARKUP);
  await expect(words(page, 1).first()).toHaveText(MARKUP);
  await expect(card(page, 1).locator("img")).toHaveAttribute("alt", `Figure F1: ${MARKUP}`);
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", () => invalid(MARKUP));
  await keep(decision(page, 1)).click();
  await expect(refusedOn(page, 1)).toHaveText(MARKUP);
  await box(page, 1).click();
  await expect(viewer(page)).toContainText(MARKUP);
  await expect(viewerRefused(page)).toHaveText(MARKUP);
  // Nothing of it became an element: the only pictures are the figures' own.
  await expect(page.locator("img:not([src^='blob:'])")).toHaveCount(0);
  await expect(page.locator("main b, main strong, main a[href^='javascript']")).toHaveCount(0);
  await page.keyboard.press("Escape");

  answerReviewFigures(api, { report: selecting({ title: null }) });
  await page.goto(address());
  await expect(title(page)).toHaveText(`Report ${ID}`);
});

test("'Keep' and 'Drop' each send their request, once, and the card shows what the service stored", async ({
  page,
  api,
}) => {
  await open(page, api);
  const board = new Board().answer(api);
  // Keep, by mouse.
  await keep(decision(page, 1)).click();
  await expect(keep(decision(page, 1))).toHaveAttribute("aria-pressed", "true");
  await expect(drop(decision(page, 1))).toHaveAttribute("aria-pressed", "false");
  await expect(card(page, 1)).toHaveAttribute("data-decision", "relevant");
  await expect(note(page, 1)).toHaveText("Your decision · there was no suggestion");
  await expect(counts(page)).toHaveText("1 kept · 1 dropped · 5 undecided");
  await expect(blocked(page)).toHaveText("Decide the remaining 5 figures to continue.");
  expect(decisions(api)).toHaveLength(1);
  expect(decisions(api)[0]!.params).toEqual({ report_id: String(ID), ordinal: "1" });
  expect(decisions(api)[0]!.query).toEqual({});
  expect(decisions(api)[0]!.body).toEqual({ relevance: "relevant" });
  // The figures are read again after the decision, and say the same.
  await expect.poll(() => listReads(api).length).toBe(2);
  expect(await pressed(decision(page, 1))).toBe("keep");

  // Drop, by keyboard: Enter.
  await drop(decision(page, 2)).focus();
  await page.keyboard.press("Enter");
  await expect(drop(decision(page, 2))).toHaveAttribute("aria-pressed", "true");
  await expect(card(page, 2)).toHaveAttribute("data-decision", "irrelevant");
  await expect(note(page, 2)).toHaveText("Your decision · there was no suggestion");
  expect(decisions(api)[1]!.params).toEqual({ report_id: String(ID), ordinal: "2" });
  expect(decisions(api)[1]!.body).toEqual({ relevance: "irrelevant" });
  // The focus stays on the button that was pressed.
  await expect(drop(decision(page, 2))).toBeFocused();
  // Keep, by keyboard: Space.
  await keep(decision(page, 3)).focus();
  await page.keyboard.press("Space");
  await expect(keep(decision(page, 3))).toHaveAttribute("aria-pressed", "true");
  expect(decisions(api)[2]!.body).toEqual({ relevance: "relevant" });
  await expect(counts(page)).toHaveText("2 kept · 2 dropped · 3 undecided");

  // A press, a double press, Enter and Space while the request is under way send one.
  const gate = held();
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", async (call) => {
    await gate.promise;
    return board.decide(call);
  });
  await keep(decision(page, 4)).dblclick();
  await expectBusy(keep(decision(page, 4)));
  await expectBusy(drop(decision(page, 4)));
  await expect(decision(page, 4)).toHaveAttribute("aria-busy", "true");
  await keep(decision(page, 4)).click({ force: true });
  await drop(decision(page, 4)).click({ force: true });
  await keep(decision(page, 4)).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  // Nothing is shown as decided before the service has stored it.
  expect(await pressed(decision(page, 4))).toBeNull();
  await expect(counts(page)).toHaveText("2 kept · 2 dropped · 3 undecided");
  gate.release();
  await expectBusy(keep(decision(page, 4)), false);
  await expect(keep(decision(page, 4))).toHaveAttribute("aria-pressed", "true");
  expect(decisions(api)).toHaveLength(4);

  // A press on what the figure is already sends nothing.
  await keep(decision(page, 4)).click();
  await drop(decision(page, 5)).click();
  await page.waitForTimeout(200);
  expect(decisions(api)).toHaveLength(4);
  expect(writes(api)).toEqual([1, 2, 3, 4].map((n) => `PUT /reports/${ID}/figures/${n}`));
  // What the service holds is what was decided.
  expect(board.figures.map((one) => one.relevance)).toEqual([
    "relevant",
    "irrelevant",
    "relevant",
    "relevant",
    "irrelevant",
    "undecided",
    "undecided",
  ]);
});

test("the page's requests are made past the browser's cache: its reads, a decision, and the list read again after it", async ({
  page,
  api,
}) => {
  // The service's answers name no lifetime, so a browser may answer a
  // read from a copy it kept: the list read again after a decision would
  // then be the list from before it. What the page asks `fetch` for is
  // written down here as it is asked: the cache is left out of each one.
  await page.addInitScript(() => {
    const made: string[] = [];
    (window as unknown as { __asked: string[] }).__asked = made;
    const send = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const request = input instanceof Request ? input : null;
      const method = init?.method ?? request?.method ?? "GET";
      const path = new URL(request?.url ?? String(input), location.href).pathname;
      made.push(`${method} ${path} ${init?.cache ?? request?.cache ?? "default"}`);
      return send(input, init);
    };
  });
  await open(page, api);
  new Board().answer(api);
  await keep(decision(page, 1)).click();
  await expect(keep(decision(page, 1))).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => listReads(api).length).toBe(2);
  const asked = await page.evaluate(() => (window as unknown as { __asked: string[] }).__asked);
  const service = asked.filter((line) => !line.includes(" /app/"));
  // The reads of the page, the pictures, the decision, and the list again.
  expect(service).toEqual(expect.arrayContaining([`GET /reports/${ID} no-store`, `PUT /reports/${ID}/figures/1 no-store`]));
  expect(service.filter((line) => line === `GET /reports/${ID}/figures no-store`)).toHaveLength(2);
  expect(service.length).toBe(api.log().length);
  expect(service.filter((line) => !line.endsWith(" no-store"))).toEqual([]);
});

test("a decision is changed, and the note says how it stands to the suggestion", async ({ page, api }) => {
  await open(page, api);
  new Board().answer(api);
  // The figure the capture job set aside: kept against the suggestion, then dropped as suggested.
  await expect(note(page, 5)).toHaveText("Suggested drop · smaller than 64 pixels on one side");
  await keep(decision(page, 5)).click();
  await expect(keep(decision(page, 5))).toHaveAttribute("aria-pressed", "true");
  await expect(note(page, 5)).toHaveText("Your decision · suggestion was drop");
  await expect(card(page, 5)).toHaveAttribute("data-decision", "relevant");
  await expect(counts(page)).toHaveText("1 kept · 0 dropped · 6 undecided");
  await drop(decision(page, 5)).click();
  await expect(drop(decision(page, 5))).toHaveAttribute("aria-pressed", "true");
  await expect(note(page, 5)).toHaveText("Suggested drop · smaller than 64 pixels on one side");
  // A figure with no suggestion: dropped, then kept.
  await drop(decision(page, 1)).click();
  await expect(drop(decision(page, 1))).toHaveAttribute("aria-pressed", "true");
  await keep(decision(page, 1)).click();
  await expect(keep(decision(page, 1))).toHaveAttribute("aria-pressed", "true");
  await expect(drop(decision(page, 1))).toHaveAttribute("aria-pressed", "false");
  await expect(note(page, 1)).toHaveText("Your decision · there was no suggestion");
  await expect(counts(page)).toHaveText("1 kept · 1 dropped · 5 undecided");
  expect(decisions(api).map((call) => [call.params["ordinal"], call.body])).toEqual([
    ["5", { relevance: "relevant" }],
    ["5", { relevance: "irrelevant" }],
    ["1", { relevance: "irrelevant" }],
    ["1", { relevance: "relevant" }],
  ]);
});

test("a decision survives a re-read: the tab seen again, and the page opened again", async ({ page, api }) => {
  await open(page, api);
  new Board().answer(api);
  await keep(decision(page, 1)).click();
  await drop(decision(page, 2)).click();
  await expect(drop(decision(page, 2))).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => listReads(api).length).toBe(3);
  // The tab hidden and seen again: the list is read again.
  await setVisible(page, false);
  await setVisible(page, true);
  await expect.poll(() => listReads(api).length).toBe(4);
  expect(await pressed(decision(page, 1))).toBe("keep");
  expect(await pressed(decision(page, 2))).toBe("drop");
  await expect(counts(page)).toHaveText("1 kept · 2 dropped · 4 undecided");
  await expect(note(page, 1)).toHaveText("Your decision · there was no suggestion");

  // Opened again: what the service holds. Whose decision it was is all the service says.
  await page.reload();
  await expect(cards(page)).toHaveCount(7);
  expect(await pressed(decision(page, 1))).toBe("keep");
  expect(await pressed(decision(page, 2))).toBe("drop");
  expect(await pressed(decision(page, 3))).toBeNull();
  await expect(note(page, 1)).toHaveText("Decided by an operator");
  await expect(note(page, 5)).toHaveText("Suggested drop · smaller than 64 pixels on one side");
  await expect(counts(page)).toHaveText("1 kept · 2 dropped · 4 undecided");
  // Changed now, it is this page's decision; what was suggested before is not known.
  await drop(decision(page, 1)).click();
  await expect(note(page, 1)).toHaveText("Your decision");
  expect(decisions(api)).toHaveLength(3);
});

test("a decision that is refused shows under its buttons, the figure stays as the service holds it, and the others stay as they were", async ({
  page,
  api,
}) => {
  await open(page, api);
  const board = new Board().answer(api);
  await keep(decision(page, 2)).click();
  await expect(keep(decision(page, 2))).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => listReads(api).length).toBe(2);
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", (call) =>
    call.params["ordinal"] === "1" ? invalid("The figure cannot be marked.") : board.decide(call),
  );
  await keep(decision(page, 1)).click();
  // Beside its own control, in the service's words, and nowhere else.
  await expect(refusedOn(page, 1)).toHaveText("The figure cannot be marked.");
  await expect(page.locator("main article [role=alert]")).toHaveCount(1);
  await expect(alert(page)).toHaveCount(0);
  await expect(notices(page)).toHaveCount(0);
  // The figure is what the service holds: not decided; the others as they were.
  expect(await pressed(decision(page, 1))).toBeNull();
  await expect(note(page, 1)).toHaveText("No suggestion");
  expect(await pressed(decision(page, 2))).toBe("keep");
  expect(await pressed(decision(page, 5))).toBe("drop");
  for (const n of [3, 4, 6, 7]) expect(await pressed(decision(page, n))).toBeNull();
  await expect(counts(page)).toHaveText("1 kept · 1 dropped · 5 undecided");
  // Its buttons can be pressed again, and the others still decide.
  await expectBusy(keep(decision(page, 1)), false);
  await drop(decision(page, 3)).click();
  await expect(drop(decision(page, 3))).toHaveAttribute("aria-pressed", "true");
  await expect(refusedOn(page, 1)).toHaveText("The figure cannot be marked.");
  // Sent again by the operator, and stored: the refusal goes.
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", (call) => board.decide(call));
  await keep(decision(page, 1)).click();
  await expect(keep(decision(page, 1))).toHaveAttribute("aria-pressed", "true");
  await expect(refusedOn(page, 1)).toHaveCount(0);
  expect(decisions(api).map((call) => call.params["ordinal"])).toEqual(["2", "1", "3", "1"]);

  // A key the service takes for less than the page does: the page's own words, beside the control.
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", forbidden);
  await keep(decision(page, 6)).click();
  await expect(refusedOn(page, 6)).toHaveText("This key is not allowed to do that. An operator key is needed.");
  expect(await pressed(decision(page, 6))).toBeNull();
});

test("a decision that fails for a reason that may pass: the notice at the top, nothing changed, and nothing sent again by the page", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  const board = new Board().answer(api);
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", down);
  await keep(decision(page, 1)).click();
  await expect(notices(page)).toHaveText(["The service is not available. Nothing was changed. Try again in a while."]);
  await expect(refusedOn(page, 1)).toHaveCount(0);
  expect(await pressed(decision(page, 1))).toBeNull();
  // Two figures failing the same way are one notice.
  await drop(decision(page, 2)).click();
  await expect(notices(page)).toHaveCount(1);
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", () => noAnswer());
  await drop(decision(page, 3)).click();
  await expect(notices(page)).toHaveText([
    "The service is not available. Nothing was changed. Try again in a while.",
    "No connection to the service. It is not known whether the change was stored. Read the page again before trying once more.",
  ]);
  // A write is never sent again by the page.
  await page.clock.runFor(120_000);
  expect(decisions(api)).toHaveLength(3);
  // The operator presses again: one request, and the figure's notice goes.
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", (call) => board.decide(call));
  await keep(decision(page, 1)).click();
  await expect(keep(decision(page, 1))).toHaveAttribute("aria-pressed", "true");
  await drop(decision(page, 2)).click();
  await expect(drop(decision(page, 2))).toHaveAttribute("aria-pressed", "true");
  await expect(notices(page)).toHaveText([
    "No connection to the service. It is not known whether the change was stored. Read the page again before trying once more.",
  ]);
  expect(decisions(api)).toHaveLength(5);
});

test("a figure's box opens the viewer on it; '←' and '→' go round the ends; Escape, 'Close' and a press beside it close it, and the box has the focus again", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(box(page, 3)).toHaveAttribute("aria-haspopup", "dialog");
  await box(page, 3).click();
  const dialog = viewer(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAccessibleName("Figure 3 of 7");
  await expect(dialog.getByRole("button")).toHaveText(["←", "→", "Close", "Keep", "Drop"]);
  await expect(viewerButton(page, "Previous figure")).toHaveText("←");
  await expect(viewerButton(page, "Next figure")).toHaveText("→");
  await expect(dialog).toContainText("PowerShell adding a credential to the service principal");
  await expect(dialog).toContainText("anchors at L71");
  await expect(dialog).toContainText("No suggestion");
  await expect(viewerDecision(page)).toHaveAttribute("aria-label", "Decision for F3");
  await expect(dialog.locator("img")).toHaveAttribute("alt", "Figure F3: PowerShell adding a credential to the service principal");
  await expect(dialog.locator("img")).toHaveAttribute("src", /^blob:/);
  // One fetch for the figure: the viewer shares the card's.
  expect(imageReads(api).filter((call) => call.params["ordinal"] === "3")).toHaveLength(1);

  // "→" to the last and round to the first; "←" back round to the last.
  await viewerButton(page, "Next figure").click();
  await expect(dialog).toHaveAccessibleName("Figure 4 of 7");
  await expect(dialog).toContainText("Sign-in log entries from the actor infrastructure");
  for (const n of [5, 6, 7]) {
    await viewerButton(page, "Next figure").click();
    await expect(dialog).toHaveAccessibleName(`Figure ${n} of 7`);
  }
  await expect(viewerDecision(page)).toHaveAttribute("aria-label", "Decision for F7");
  await viewerButton(page, "Next figure").click();
  await expect(dialog).toHaveAccessibleName("Figure 1 of 7");
  await expect(dialog).toContainText("Consent prompt shown for the malicious application");
  // By keyboard: Enter and Space on "←".
  await viewerButton(page, "Previous figure").focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveAccessibleName("Figure 7 of 7");
  await page.keyboard.press("Space");
  await expect(dialog).toHaveAccessibleName("Figure 6 of 7");
  // The figure the capture job set aside: its note and its pressed button.
  await viewerButton(page, "Previous figure").click();
  await expect(dialog).toContainText("Suggested drop · smaller than 64 pixels on one side");
  expect(await pressed(viewerDecision(page))).toBe("drop");

  // Escape closes it; the focus is on the box of the figure last shown.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(box(page, 5)).toBeFocused();
  // Opened by keyboard, closed by "Close".
  await box(page, 2).focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveAccessibleName("Figure 2 of 7");
  await viewerButton(page, "Close").click();
  await expect(dialog).toBeHidden();
  await expect(box(page, 2)).toBeFocused();
  // Closed by a press beside it.
  await page.keyboard.press("Space");
  await expect(dialog).toBeVisible();
  await page.mouse.click(8, 300);
  await expect(dialog).toBeHidden();
  await expect(box(page, 2)).toBeFocused();
  expect(writes(api)).toEqual([]);

  // One figure: nowhere to step to.
  answerReviewFigures(api, { figures: [figure(1, { caption: "The only figure" })] });
  await page.goto(address());
  await box(page, 1).click();
  await expect(dialog).toHaveAccessibleName("Figure 1 of 1");
  await expect(viewerButton(page, "Next figure")).toHaveAttribute("aria-disabled", "true");
  await viewerButton(page, "Next figure").click({ force: true });
  await expect(dialog).toHaveAccessibleName("Figure 1 of 1");
});

test("the viewer decides the figure it shows and goes on to the next: one request, the card behind shows the same, and a refusal is said in the viewer", async ({
  page,
  api,
}) => {
  await open(page, api);
  const board = new Board().answer(api);
  await box(page, 3).click();
  const group = viewerDecision(page);
  await keep(group).click();
  // Stored: the viewer is on the next figure, and the card and the bar behind it say what was decided.
  await expect(viewer(page)).toHaveAccessibleName("Figure 4 of 7");
  await expect(group).toHaveAttribute("aria-label", "Decision for F4");
  expect(await pressed(group)).toBeNull();
  expect(await pressed(decision(page, 3))).toBe("keep");
  await expect(note(page, 3)).toHaveText("Your decision · there was no suggestion");
  expect(decisions(api)).toHaveLength(1);
  expect(decisions(api)[0]!.params).toEqual({ report_id: String(ID), ordinal: "3" });
  expect(decisions(api)[0]!.body).toEqual({ relevance: "relevant" });
  await expect(counts(page)).toHaveText("1 kept · 1 dropped · 5 undecided");
  // The focus went with it, to the same choice of the next figure.
  await expect(keep(group)).toBeFocused();
  // Back with "←": the viewer shows the decision too.
  await viewerButton(page, "Previous figure").click();
  await expect(viewer(page)).toHaveAccessibleName("Figure 3 of 7");
  await expect(keep(group)).toHaveAttribute("aria-pressed", "true");
  await expect(viewer(page)).toContainText("Your decision · there was no suggestion");
  await viewerButton(page, "Next figure").click();
  await expect(viewer(page)).toHaveAccessibleName("Figure 4 of 7");
  // The next figure, dropped by keyboard.
  await movedOn(page);
  await drop(group).focus();
  await page.keyboard.down("Enter");
  await expect(viewer(page)).toHaveAccessibleName("Figure 5 of 7");
  await expect(drop(group)).toBeFocused();
  expect(await pressed(decision(page, 4))).toBe("drop");
  expect(decisions(api)[1]!.params).toEqual({ report_id: String(ID), ordinal: "4" });
  expect(decisions(api)[1]!.body).toEqual({ relevance: "irrelevant" });
  // Enter still held down repeats on the next figure's button: a held key is one press.
  await movedOn(page);
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(viewer(page)).toHaveAccessibleName("Figure 5 of 7");
  // The choice a figure already has (the capture job's suggestion): nothing is sent, and the
  // viewer goes on. The second press of a double click, on the next figure's button, is not taken.
  expect(await pressed(group)).toBe("drop");
  await movedOn(page);
  await drop(group).dblclick();
  await expect(viewer(page)).toHaveAccessibleName("Figure 6 of 7");
  await movedOn(page);
  await expect(viewer(page)).toHaveAccessibleName("Figure 6 of 7");
  expect(await pressed(group)).toBeNull();
  expect(await pressed(decision(page, 6))).toBeNull();
  await expect(note(page, 5)).toHaveText("Suggested drop · smaller than 64 pixels on one side");
  expect(decisions(api)).toHaveLength(2);

  // Under way: neither button of the viewer or of the card sends another.
  const gate = held();
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", async (call) => {
    await gate.promise;
    return call.params["ordinal"] === "6" ? invalid("The figure cannot be marked.") : board.decide(call);
  });
  await keep(group).dblclick();
  await expectBusy(keep(group));
  await drop(group).click({ force: true });
  await expectBusy(keep(decision(page, 6)));
  gate.release();
  // Refused: said in the viewer, beside its buttons, and on the card. The viewer stays on the figure.
  await expect(viewerRefused(page)).toHaveText("The figure cannot be marked.");
  await expect(viewer(page)).toHaveAccessibleName("Figure 6 of 7");
  expect(await pressed(group)).toBeNull();
  expect(decisions(api)).toHaveLength(3);
  // Another figure in the viewer does not show it.
  await viewerButton(page, "Next figure").click();
  await expect(viewerRefused(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(refusedOn(page, 6)).toHaveText("The figure cannot be marked.");
  await expect(page.locator("main article [role=alert]")).toHaveCount(1);

  // A failure that may pass is a notice in the viewer too: the page behind cannot be seen.
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", down);
  await box(page, 7).click();
  await keep(group).click();
  await expect(viewer(page).getByRole("status")).toHaveText(
    "The service is not available. Nothing was changed. Try again in a while.",
  );
  await expect(viewer(page)).toHaveAccessibleName("Figure 7 of 7");
  await expect(notices(page)).toHaveCount(1);
});

test("the viewer goes on only from the figure it still shows, and not from the last; a decision on a card moves nothing", async ({
  page,
  api,
}) => {
  await open(page, api);
  const board = new Board().answer(api);
  const group = viewerDecision(page);
  // Another figure is shown by the time the decision is stored: the viewer stays on that one.
  let gate = held();
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", async (call) => {
    await gate.promise;
    return board.decide(call);
  });
  await box(page, 2).click();
  await keep(group).click();
  await expectBusy(keep(group));
  await viewerButton(page, "Previous figure").click();
  await expect(viewer(page)).toHaveAccessibleName("Figure 1 of 7");
  gate.release();
  await expect(keep(decision(page, 2))).toHaveAttribute("aria-pressed", "true");
  await expect(viewer(page)).toHaveAccessibleName("Figure 1 of 7");
  expect(await pressed(group)).toBeNull();
  // Closed by then: it does not open again.
  gate = held();
  await drop(group).click();
  await expectBusy(drop(group));
  await page.keyboard.press("Escape");
  await expect(viewer(page)).toBeHidden();
  gate.release();
  await expect(drop(decision(page, 1))).toHaveAttribute("aria-pressed", "true");
  await expect(viewer(page)).toBeHidden();
  await expect(box(page, 1)).toBeFocused();
  // On a card: the decision, and no viewer.
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", (call) => board.decide(call));
  await keep(decision(page, 3)).click();
  await expect(keep(decision(page, 3))).toHaveAttribute("aria-pressed", "true");
  await expect(viewer(page)).toBeHidden();
  // The last figure: decided, and the viewer stays on it with the decision shown.
  await box(page, 6).click();
  await keep(group).click();
  await expect(viewer(page)).toHaveAccessibleName("Figure 7 of 7");
  await movedOn(page);
  await drop(group).click();
  await expect(drop(group)).toHaveAttribute("aria-pressed", "true");
  await expect(viewer(page)).toHaveAccessibleName("Figure 7 of 7");
  await expect(viewer(page)).toContainText("Your decision · there was no suggestion");
  await expect(drop(group)).toBeFocused();
  // Pressed again there: nothing is sent and nothing moves.
  await drop(group).click();
  await expect(viewer(page)).toHaveAccessibleName("Figure 7 of 7");
  expect(decisions(api).map((call) => call.params["ordinal"])).toEqual(["2", "1", "3", "6", "7"]);
  await expect(counts(page)).toHaveText("3 kept · 3 dropped · 1 undecided");
});

test("'Confirm selection' is offered only when no figure is undecided, and says how many are described", async ({
  page,
  api,
}) => {
  await open(page, api, { figures: decided(figures(), { 1: "relevant", 2: "relevant", 3: "irrelevant", 4: "relevant" }) });
  const board = new Board(decided(figures(), { 1: "relevant", 2: "relevant", 3: "irrelevant", 4: "relevant" })).answer(api);
  await expect(counts(page)).toHaveText("3 kept · 2 dropped · 2 undecided");
  await expect(blocked(page)).toHaveText("Decide the remaining 2 figures to continue.");
  await expect(confirm(page)).toHaveCount(0);
  await keep(decision(page, 6)).click();
  await expect(blocked(page)).toHaveText("Decide the remaining figure to continue.");
  await expect(counts(page).locator("span")).toHaveText("1 undecided");
  await expect(counts(page).locator("span")).toHaveCSS("color", "rgb(246, 189, 107)");
  await expect(confirm(page)).toHaveCount(0);
  // The last one decided: the sentence goes and the button comes.
  await drop(decision(page, 7)).click();
  await expect(confirm(page)).toHaveText("Confirm selection · describe 4 figures");
  await expect(blocked(page)).toHaveCount(0);
  await expect(counts(page)).toHaveText("4 kept · 3 dropped · 0 undecided");
  await expect(counts(page).locator("span")).toHaveCSS("color", "rgb(201, 209, 219)");
  await expectPrimary(confirm(page));
  // The count follows the decisions.
  await drop(decision(page, 6)).click();
  await expect(confirm(page)).toHaveText("Confirm selection · describe 3 figures");
  for (const n of [1, 2]) await drop(decision(page, n)).click();
  await expect(confirm(page)).toHaveText("Confirm selection · describe 1 figure");
  await drop(decision(page, 4)).click();
  await expect(confirm(page)).toHaveText("Confirm selection · describe no figures");
  expect(board.figures.every((one) => one.relevance === "irrelevant")).toBe(true);
  expect(confirms(api)).toHaveLength(0);
});

test("'Confirm selection' sends its request, once: the green bar, the chip, and the decisions withdrawn", async ({
  page,
  api,
}) => {
  await open(page, api, { figures: allDecided() });
  await expect(confirm(page)).toHaveText("Confirm selection · describe 6 figures");
  const gate = held();
  api.answer("post", "/reports/{report_id}/figures/confirm", async () => {
    await gate.promise;
    return reply(confirmedAs(), 202);
  });
  api.answer("get", "/reports/{report_id}", afterConfirmation());
  await confirm(page).dblclick();
  await expectBusy(confirm(page));
  await confirm(page).click({ force: true });
  await confirm(page).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  await expect(bar(page)).not.toContainText("Selection confirmed.");
  gate.release();
  await expect(bar(page)).toHaveText(
    "Selection confirmed. 6 figures are being described, then extraction runs. Nothing more is needed from you on this report.Back to queueNext report · 2 of 2",
  );
  await expect(bar(page)).toHaveAttribute("role", "status");
  expect(confirms(api)).toHaveLength(1);
  expect(confirms(api)[0]!.params).toEqual({ report_id: String(ID) });
  expect(confirms(api)[0]!.query).toEqual({});
  expect(confirms(api)[0]!.body).toBeNull();
  expect(writes(api)).toEqual([`POST /reports/${ID}/figures/confirm`]);
  await expect(chip(page)).toHaveText("enriching");
  // The figures and their decisions stay; the buttons that decide are gone.
  await expect(cards(page)).toHaveCount(7);
  await expect(page.locator("main article button", { hasText: /^(Keep|Drop)$/ })).toHaveCount(0);
  await expect(settled(page, 1)).toHaveText("Kept");
  await expect(settled(page, 5)).toHaveText("Dropped");
  await expect(card(page, 1)).toHaveAttribute("data-decision", "relevant");
  // The focus is on the way back to the queue.
  await expect(bar(page).getByRole("link", { name: "Back to queue" })).toBeFocused();
  // The report and the figures were read again.
  await expect.poll(() => reportReads(api).length).toBeGreaterThanOrEqual(2);
  await expect.poll(() => listReads(api).length).toBe(2);
  // The viewer still shows a figure, with what was decided and nothing to press.
  await box(page, 5).click();
  await expect(viewerDecision(page)).toHaveText("Dropped");
  await expect(viewer(page).getByRole("button")).toHaveText(["←", "→", "Close"]);
});

test("a selection with one figure kept, and with none: the sentence, and the job that follows", async ({
  page,
  api,
}) => {
  const one = decided(figures(), { 1: "relevant", 2: "irrelevant", 3: "irrelevant", 4: "irrelevant", 6: "irrelevant", 7: "irrelevant" });
  await open(page, api, { figures: one });
  api.answer("post", "/reports/{report_id}/figures/confirm", () => reply(confirmedAs(), 202));
  await confirm(page).click();
  await expect(bar(page)).toContainText(
    "Selection confirmed. 1 figure is being described, then extraction runs. Nothing more is needed from you on this report.",
  );

  // A report with no figure: it says so, and the confirmation goes on to extraction.
  answerReviewFigures(api, { figures: [], capture: { references: 2, captured: 0, duplicates: 0, skipped: { unreachable: 2 } } });
  api.answer("post", "/reports/{report_id}/figures/confirm", () => reply(confirmedAs("extraction"), 202));
  await page.goto(address());
  await expect(page.locator("main")).toContainText(
    "No figuresNo figure was captured from this report. Confirm the selection to go on to extraction.",
  );
  await expect(meta(page)).toContainText("2 image references found · 0 captured · 2 skipped (could not be reached).");
  await expect(counts(page)).toHaveText("0 kept · 0 dropped · 0 undecided");
  await expect(confirm(page)).toHaveText("Confirm selection · describe no figures");
  await confirm(page).focus();
  await page.keyboard.press("Enter");
  await expect(bar(page)).toContainText(
    "Selection confirmed. No figure was kept, so extraction runs next. Nothing more is needed from you on this report.",
  );
  expect(confirms(api)).toHaveLength(2);
});

test("a confirmation that is refused or fails says so in the bar or in the notice at the top, and is not sent again", async ({
  page,
  api,
}) => {
  await open(page, api, { figures: allDecided(), timed: true });
  // A key the service takes for less: the page's words, in the bar.
  api.answer("post", "/reports/{report_id}/figures/confirm", forbidden);
  await confirm(page).click();
  await expect(alert(page)).toHaveText("Not confirmed. This key is not allowed to do that. An operator key is needed.");
  await expect(confirm(page)).toBeVisible();
  await expectBusy(confirm(page), false);
  // A failure that may pass: the notice at the top; the alert of the try before is gone.
  api.answer("post", "/reports/{report_id}/figures/confirm", broken);
  await confirm(page).click();
  await expect(notices(page)).toHaveText([
    "The service could not answer. This is a fault in the service, not in what you did. If it happens again, tell whoever runs it and give the time.",
  ]);
  await expect(alert(page)).toHaveCount(0);
  await expect(bar(page)).not.toContainText("Selection confirmed.");
  await page.clock.runFor(120_000);
  expect(confirms(api)).toHaveLength(2);
  await expect(chip(page)).toHaveText("figure selection");
});

test("after the confirmation: 'Back to queue' and 'Next report' lead on, and the last report offers the queue alone", async ({
  page,
  api,
}) => {
  await open(page, api, { figures: allDecided() });
  api.answer("post", "/reports/{report_id}/figures/confirm", () => reply(confirmedAs(), 202));
  // The list as it is read after the confirmation no longer has the report.
  await confirm(page).click();
  await expect(bar(page)).toContainText("Selection confirmed.");
  api.answer("get", "/reports", [NEXT_ROW]);
  const next = bar(page).getByRole("link", { name: "Next report · 2 of 2" });
  await expect(next).toHaveAttribute("href", `/app/review/${NEXT_ID}/figures`);
  // The top row keeps the place the report had.
  await expect(place(page)).toHaveText("Figures to select · 1 of 2");
  api.answer("get", "/reports/{report_id}", selecting({}, NEXT_ROW));
  await next.click();
  await expect(page).toHaveURL(new RegExp(`${address(NEXT_ID)}$`));
  await expect(title(page)).toHaveText(NEXT_TITLE);
  await expect(place(page)).toHaveText("Figures to select · 1 of 1");
  await expect(cards(page)).toHaveCount(7);
  await expect(confirm(page)).toBeVisible();

  // The last one: the queue alone.
  api.answer("post", "/reports/{report_id}/figures/confirm", () => reply(confirmedAs("figure_enrichment", 962, NEXT_ROW), 202));
  await confirm(page).click();
  await expect(bar(page)).toContainText("Selection confirmed.");
  await expect(bar(page).getByRole("link")).toHaveText(["Back to queue"]);
  answerQueue(api, { figures: [] });
  await bar(page).getByRole("link", { name: "Back to queue" }).click();
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect(page.getByRole("heading", { level: 1, name: "Review queue" })).toBeVisible();
});

test("'Skip to next report' and '← Review queue' lead where they say, by keyboard", async ({ page, api }) => {
  await open(page, api);
  api.answer("get", "/reports/{report_id}", (call) =>
    call.params["report_id"] === String(NEXT_ID) ? selecting({}, NEXT_ROW) : REPORT,
  );
  await skip(page).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`${address(NEXT_ID)}$`));
  await expect(title(page)).toHaveText(NEXT_TITLE);
  await expect(place(page)).toHaveText("Figures to select · 2 of 2");
  await expect(page.getByRole("navigation").locator('[aria-current="page"]')).toHaveText("Review queue");
  answerQueue(api);
  await back(page).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect(page.getByRole("heading", { level: 1, name: "Review queue" })).toBeVisible();
});

test("the ways to the page: the queue's 'Select figures', and a waiting report's 'Select the figures'", async ({
  page,
  api,
}) => {
  await page.clock.setFixedTime(new Date("2026-11-13T10:00:00Z"));
  await signIn(page, api);
  // The queue's row for the report that has waited longest for its figures.
  answerQueue(api);
  answerReviewFigures(api);
  answerQueue(api);
  await page.goto("/app/review");
  await page.locator("main").getByRole("link", { name: "Select figures" }).first().click();
  await expect(page).toHaveURL(new RegExp(`${address()}$`));
  await expect(title(page)).toHaveText("OAuth application abuse in mail tenants");
  await expect(cards(page)).toHaveCount(7);
  await expect(page.getByRole("navigation").locator('[aria-current="page"]')).toHaveText("Review queue");

  // A report's page, on its evidence tab: the way to the review a waiting report needs.
  const waiting = unready("awaiting_figure_selection");
  answerReport(api, { report: waiting });
  await page.goto(`/app/reports/${waiting.id}`);
  api.answer("get", "/reports", WAITING);
  api.answer("get", "/reports/{report_id}/figures", figureList());
  await page.getByRole("main").getByRole("link", { name: "Select the figures" }).click();
  await expect(page).toHaveURL(new RegExp(`${address(waiting.id)}$`));
  await expect(cards(page)).toHaveCount(7);
  await expect(keep(decision(page, 1))).toBeVisible();
});

test("the report is read every 30 seconds while it awaits figure selection, and every 5 once its job is queued; the figures are not polled", async ({
  page,
  api,
}) => {
  await open(page, api, { figures: allDecided(), timed: true });
  await page.clock.runFor(29_000);
  expect(reportReads(api)).toHaveLength(1);
  await until(page, () => expect(reportReads(api).length).toBe(2));
  await page.clock.runFor(25_000);
  expect(reportReads(api)).toHaveLength(2);
  await until(page, () => expect(reportReads(api).length).toBe(3));
  expect(listReads(api)).toHaveLength(1);
  expect(waitingReads(api)).toHaveLength(1);

  // Confirmed: the report is followed while its job is queued.
  api.answer("post", "/reports/{report_id}/figures/confirm", () => reply(confirmedAs(), 202));
  api.answer("get", "/reports/{report_id}", afterConfirmation());
  await confirm(page).click();
  await expect(bar(page)).toContainText("Selection confirmed.");
  await expect.poll(() => reportReads(api).length).toBe(4);
  await expect(chip(page)).toHaveText("enriching");
  await until(page, () => expect(reportReads(api).length).toBe(5));
  await page.clock.runFor(4_000);
  await until(page, () => expect(reportReads(api).length).toBeGreaterThanOrEqual(6));
  // The job has ended: the report is ready, and is asked for no more.
  api.answer("get", "/reports/{report_id}", selecting({ state: "ready", latest_job: { id: 961, kind: "quality_scoring", state: "succeeded", error: null } }));
  await until(page, () => expect(chip(page)).toHaveText("ready"));
  const after = reportReads(api).length;
  await page.clock.runFor(120_000);
  expect(reportReads(api)).toHaveLength(after);
  await expect(bar(page)).toContainText("Selection confirmed.");
});

test("the page by keyboard: Tab goes through its controls in the order drawn", async ({ page, api }) => {
  await open(page, api, { figures: allDecided().slice(0, 2) });
  await back(page).focus();
  const order: string[] = [];
  for (let step = 0; step < 8; step += 1) {
    await page.keyboard.press("Tab");
    order.push(
      await page.evaluate(() => {
        const element = document.activeElement as HTMLElement;
        return element.getAttribute("aria-label") ?? (element.textContent ?? "").trim();
      }),
    );
  }
  expect(order).toEqual([
    "Skip to next report →",
    "View F1 larger",
    "Keep",
    "Drop",
    "View F2 larger",
    "Keep",
    "Drop",
    "Confirm selection · describe 2 figures",
  ]);
  // In the viewer: its three buttons, its body (which scrolls in a low window), the decision.
  await box(page, 1).focus();
  await page.keyboard.press("Enter");
  await expect(viewer(page)).toBeVisible();
  await expect(viewerButton(page, "Previous figure")).toBeFocused();
  const inside: string[] = [];
  for (let step = 0; step < 5; step += 1) {
    await page.keyboard.press("Tab");
    inside.push(
      await page.evaluate(() => {
        const element = document.activeElement as HTMLElement;
        return element.tagName === "DIV"
          ? "the viewer's body"
          : (element.getAttribute("aria-label") ?? (element.textContent ?? "").trim());
      }),
    );
  }
  expect(inside).toEqual(["Next figure", "Close", "the viewer's body", "Keep", "Drop"]);
});
