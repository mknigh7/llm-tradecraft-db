// Select figures: what must not happen. A decision the service stored is
// never taken away by a list that was asked before it; decisions under way
// end each on their own figure; nothing can be decided while the selection
// is being confirmed, and what is confirmed is what is shown; when the
// report no longer awaits figure selection the figures stay and the
// controls that send go; one report's figures are never shown or decided
// under another; a write is sent once; a wait a read is in is kept; the key
// lost and lessened.
import { OPERATOR, READER, SUBMITTER } from "./data/keys";
import { PNG } from "./data/png";
import { answerQueue } from "./data/queue";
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
  hundred,
  ID,
  NEXT_ID,
  NEXT_ROW,
  NEXT_TITLE,
  REPORT,
  selecting,
  TITLE,
} from "./data/reviewFigures";
import {
  expect,
  held,
  keyDialog,
  keyInUse,
  noKey,
  raw,
  refuse,
  reply,
  setVisible,
  signIn,
  storedKey,
  test,
} from "./fixtures";
import {
  address,
  alert,
  back,
  bar,
  blocked,
  box,
  broken,
  cannot,
  card,
  cards,
  chip,
  confirm,
  confirms,
  conflict,
  counts,
  countUrls,
  decision,
  decisions,
  drop,
  enterKey,
  expectBusy,
  imageReads,
  invalid,
  keep,
  limited,
  listReads,
  note,
  notices,
  open,
  pictures,
  pressed,
  refusedOn,
  reportReads,
  settled,
  skip,
  sources,
  title,
  unauthenticated,
  until,
  urls,
  viewer,
  viewerButton,
  viewerDecision,
  words,
  writes,
} from "./support/reviewFiguresPage";

const GONE = "The report is not awaiting figure selection.";
const MOVED =
  "This report is no longer awaiting figure selection, so its figures cannot be decided or confirmed here. They stay as they were last read.";
const REFUSED =
  "The service refused the last request, so nothing more is sent until the report has been read again.";
/** The buttons that decide, on the cards and in the viewer. */
const deciders = (page: import("@playwright/test").Page) =>
  page.locator("[role=group] button", { hasText: /^(Keep|Drop)$/ });

test("a stored decision shows at once and is not taken away: a list asked before it is given up, a list that fails leaves it, and the list asked after it is the service's word", async ({
  page,
  api,
}) => {
  await open(page, api);
  const board = new Board();
  const early = held();
  const late = held();
  let lists = 0;
  api.answer("get", "/reports/{report_id}/figures", async () => {
    lists += 1;
    if (lists === 1) {
      // Asked before the decision: it says that nothing is decided.
      const before = figureList();
      await early.promise;
      return before;
    }
    if (lists === 2) {
      await late.promise;
      return board.list();
    }
    return broken();
  });
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", (call) => board.decide(call));
  // The tab is seen again: the list is asked for, and its answer is held.
  await setVisible(page, false);
  await setVisible(page, true);
  await expect.poll(() => listReads(api).length).toBe(2);
  await keep(decision(page, 1)).click();
  // The decision's own answer is on the page while both lists are still out.
  await expect(keep(decision(page, 1))).toHaveAttribute("aria-pressed", "true");
  await expect(counts(page)).toHaveText("1 kept · 1 dropped · 5 undecided");
  await expect.poll(() => listReads(api).length).toBe(3);
  // The list asked before the decision was stored is given up; what it says arrives nowhere.
  await expect.poll(() => listReads(api)[1]!.aborted).toBe(true);
  early.release();
  await page.waitForTimeout(300);
  expect(await pressed(decision(page, 1))).toBe("keep");
  // The list asked after it is not given up, and says the same.
  late.release();
  await expect.poll(() => listReads(api)[2]!.aborted).toBe(false);
  await page.waitForTimeout(200);
  expect(await pressed(decision(page, 1))).toBe("keep");
  await expect(note(page, 1)).toHaveText("Your decision · there was no suggestion");

  // The list read after the next decision fails: the decision stays on the page,
  // over the list that was read before it.
  await drop(decision(page, 2)).click();
  await expect(drop(decision(page, 2))).toHaveAttribute("aria-pressed", "true");
  await expect(notices(page)).toContainText(["The service could not answer."]);
  expect(await pressed(decision(page, 2))).toBe("drop");
  expect(await pressed(decision(page, 1))).toBe("keep");
  await expect(counts(page)).toHaveText("1 kept · 2 dropped · 4 undecided");
  expect(decisions(api)).toHaveLength(2);
});

test("decisions under way for several figures at once end each on its own figure, in whatever order they are answered", async ({
  page,
  api,
}) => {
  await open(page, api);
  const board = new Board().answer(api);
  const gates: Record<number, { promise: Promise<void>; release: () => void }> = {
    1: held(),
    2: held(),
    3: held(),
  };
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", async (call) => {
    const ordinal = Number(call.params["ordinal"]);
    await gates[ordinal]?.promise;
    return ordinal === 3 ? invalid("The third figure cannot be marked.") : board.decide(call);
  });
  await keep(decision(page, 1)).click();
  await drop(decision(page, 2)).click();
  await keep(decision(page, 3)).click();
  for (const n of [1, 2, 3]) await expectBusy(keep(decision(page, n)));
  // A figure whose decision is not under way can be decided meanwhile.
  await expectBusy(keep(decision(page, 4)), false);
  expect(decisions(api)).toHaveLength(3);
  // Answered last to first.
  gates[3]!.release();
  await expect(refusedOn(page, 3)).toHaveText("The third figure cannot be marked.");
  await expectBusy(keep(decision(page, 1)));
  await expectBusy(keep(decision(page, 2)));
  expect(await pressed(decision(page, 1))).toBeNull();
  gates[2]!.release();
  await expect(drop(decision(page, 2))).toHaveAttribute("aria-pressed", "true");
  await expectBusy(keep(decision(page, 1)));
  expect(await pressed(decision(page, 1))).toBeNull();
  gates[1]!.release();
  await expect(keep(decision(page, 1))).toHaveAttribute("aria-pressed", "true");
  // Each on its own figure: one kept, one dropped, one refused and undecided.
  expect(await pressed(decision(page, 2))).toBe("drop");
  expect(await pressed(decision(page, 3))).toBeNull();
  await expect(page.locator("main article [role=alert]")).toHaveCount(1);
  await expect(counts(page)).toHaveText("1 kept · 2 dropped · 4 undecided");
  expect(decisions(api).map((call) => [call.params["ordinal"], call.body])).toEqual([
    ["1", { relevance: "relevant" }],
    ["2", { relevance: "irrelevant" }],
    ["3", { relevance: "relevant" }],
  ]);
});

test("while the confirmation is under way no figure can be decided, on a card or in the viewer; what is confirmed is what is shown", async ({
  page,
  api,
}) => {
  await open(page, api, { figures: allDecided() });
  new Board(allDecided()).answer(api);
  const gate = held();
  api.answer("post", "/reports/{report_id}/figures/confirm", async () => {
    await gate.promise;
    return reply(confirmedAs(), 202);
  });
  await confirm(page).click();
  await expectBusy(confirm(page));
  // On the cards: by mouse and by keyboard.
  await expectBusy(drop(decision(page, 1)));
  await expectBusy(keep(decision(page, 5)));
  await drop(decision(page, 1)).click({ force: true });
  await keep(decision(page, 5)).click({ force: true });
  await drop(decision(page, 2)).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  // In the viewer.
  await box(page, 5).click();
  await expect(viewer(page)).toBeVisible();
  await expectBusy(keep(viewerDecision(page)));
  await keep(viewerDecision(page)).click({ force: true });
  await keep(viewerDecision(page)).focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  expect(decisions(api)).toHaveLength(0);
  expect(await pressed(decision(page, 5))).toBe("drop");
  expect(await pressed(decision(page, 1))).toBe("keep");
  await page.keyboard.press("Escape");
  await expect(viewer(page)).toBeHidden();
  gate.release();
  // Confirmed: the six figures the page showed as kept, and the one dropped.
  await expect(bar(page)).toContainText("Selection confirmed. 6 figures are being described, then extraction runs.");
  await expect(settled(page, 1)).toHaveText("Kept");
  await expect(settled(page, 5)).toHaveText("Dropped");
  expect(writes(api)).toEqual([`POST /reports/${ID}/figures/confirm`]);
});

test("a confirmation that fails gives the controls back; one that cannot be sent while a decision is under way is not sent", async ({
  page,
  api,
}) => {
  await open(page, api, { figures: allDecided() });
  const board = new Board(allDecided()).answer(api);
  api.answer("post", "/reports/{report_id}/figures/confirm", broken);
  await confirm(page).click();
  await expect(notices(page)).toContainText(["The service could not answer."]);
  await expect(bar(page)).not.toContainText("Selection confirmed.");
  // The controls are back: a decision can be changed, and is sent.
  await expectBusy(keep(decision(page, 5)), false);
  await expectBusy(confirm(page), false);
  await keep(decision(page, 5)).click();
  await expect(keep(decision(page, 5))).toHaveAttribute("aria-pressed", "true");
  await expect(confirm(page)).toHaveText("Confirm selection · describe 7 figures");
  expect(decisions(api)).toHaveLength(1);
  expect(confirms(api)).toHaveLength(1);

  // A decision under way: the confirmation waits for it.
  const gate = held();
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", async (call) => {
    await gate.promise;
    return board.decide(call);
  });
  api.answer("post", "/reports/{report_id}/figures/confirm", () => reply(confirmedAs(), 202));
  await drop(decision(page, 1)).click();
  await expectBusy(drop(decision(page, 1)));
  await expectBusy(confirm(page));
  await confirm(page).click({ force: true });
  await confirm(page).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  await page.waitForTimeout(200);
  expect(confirms(api)).toHaveLength(1);
  gate.release();
  await expectBusy(confirm(page), false);
  await expect(confirm(page)).toHaveText("Confirm selection · describe 6 figures");
  // Now it is sent, once, and says what the service has: six kept.
  await confirm(page).click();
  await expect(bar(page)).toContainText("Selection confirmed. 6 figures are being described, then extraction runs.");
  expect(confirms(api)).toHaveLength(2);
  expect(board.figures.filter((one) => one.relevance === "relevant")).toHaveLength(6);
});

test("a report confirmed elsewhere while its figures are shown: the figures and decisions stay, and the controls that send go, in the viewer too", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  new Board().answer(api);
  await keep(decision(page, 1)).click();
  await expect(keep(decision(page, 1))).toHaveAttribute("aria-pressed", "true");
  // The viewer is open when the page learns of it.
  await box(page, 2).click();
  await page.clock.runFor(500);
  await expect(viewer(page)).toBeVisible();
  await expect(deciders(page)).toHaveCount(16);
  api.answer("get", "/reports/{report_id}", afterConfirmation());
  await until(page, () => expect(reportReads(api).length).toBe(2));
  await expect(chip(page)).toHaveText("enriching");
  await expect(deciders(page)).toHaveCount(0);
  await expect(cannot(page)).toHaveText(MOVED);
  await expect(confirm(page)).toHaveCount(0);
  await expect(enterKey(page)).toHaveCount(0);
  // The figures and what was decided stay, on the cards and in the viewer.
  await expect(cards(page)).toHaveCount(7);
  await expect(settled(page, 1)).toHaveText("Kept");
  await expect(settled(page, 2)).toHaveText("Not decided");
  await expect(settled(page, 5)).toHaveText("Dropped");
  await expect(viewer(page)).toBeVisible();
  await expect(viewerDecision(page)).toHaveText("Not decided");
  await expect(counts(page)).toHaveText("1 kept · 1 dropped · 5 undecided");
  // It is not the page's own confirmation: no green bar.
  await expect(bar(page)).not.toContainText("Selection confirmed.");
  expect(writes(api)).toEqual([`PUT /reports/${ID}/figures/1`]);
});

test("a state conflict is recorded at once: the service's words, and the controls withdrawn before the report has been read again", async ({
  page,
  api,
}) => {
  await open(page, api);
  const gate = held();
  api.answer("get", "/reports/{report_id}", async () => {
    await gate.promise;
    return afterConfirmation();
  });
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", () => conflict(GONE));
  await keep(decision(page, 1)).click();
  // Before the report is read again: the service's words, under the figure's
  // place and in the bar, and nothing left to send with.
  await expect(alert(page)).toHaveText(`Not stored. ${GONE}`);
  await expect(refusedOn(page, 1)).toHaveText(GONE);
  await expect(deciders(page)).toHaveCount(0);
  await expect(cannot(page)).toHaveText(REFUSED);
  await expect(settled(page, 1)).toHaveText("Not decided");
  await expect(settled(page, 5)).toHaveText("Dropped");
  await expect.poll(() => reportReads(api).length).toBe(2);
  await expect(chip(page)).toHaveText("figure selection");
  gate.release();
  // The report is enriching: the words stay, and so do the figures.
  await expect(chip(page)).toHaveText("enriching");
  await expect(cannot(page)).toHaveText(MOVED);
  await expect(alert(page)).toHaveText(`Not stored. ${GONE}`);
  await expect(cards(page)).toHaveCount(7);
  await expect(deciders(page)).toHaveCount(0);
  await expect(bar(page)).not.toContainText("Selection confirmed.");
  expect(decisions(api)).toHaveLength(1);
});

test("a conflict on the confirmation while the report still awaits its figures: the controls come back once the report was read again, with the figures as the service has them", async ({
  page,
  api,
}) => {
  await open(page, api, { figures: allDecided() });
  // The service has one figure undecided that the page shows as kept.
  const service = decided(figures(), { 1: "relevant", 2: "relevant", 3: "relevant", 4: "relevant", 7: "relevant" });
  const board = new Board(service).answer(api);
  const UNDECIDED = "1 of the report's figures are still undecided.";
  api.answer("post", "/reports/{report_id}/figures/confirm", () => conflict(UNDECIDED));
  const gate = held();
  api.answer("get", "/reports/{report_id}", async () => {
    await gate.promise;
    return REPORT;
  });
  await confirm(page).click();
  await expect(alert(page)).toHaveText(`Not confirmed. ${UNDECIDED}`);
  await expect(deciders(page)).toHaveCount(0);
  await expect(confirm(page)).toHaveCount(0);
  await expect(cannot(page)).toHaveText(REFUSED);
  await expect(bar(page)).not.toContainText("Selection confirmed.");
  // The figures were read again at once: the sixth is not decided.
  await expect(settled(page, 6)).toHaveText("Not decided");
  gate.release();
  // The report still awaits its figures: the controls are back, and the bar says what is left.
  await expect(keep(decision(page, 6))).toBeVisible();
  await expect(deciders(page)).toHaveCount(14);
  await expect(cannot(page)).toHaveCount(0);
  await expect(blocked(page)).toHaveText("Decide the remaining figure to continue.");
  await expect(alert(page)).toHaveText(`Not confirmed. ${UNDECIDED}`);
  // Decided, the refusal goes and the confirmation is sent again by the operator, once.
  await keep(decision(page, 6)).click();
  await expect(alert(page)).toHaveCount(0);
  api.answer("post", "/reports/{report_id}/figures/confirm", () => reply(confirmedAs(), 202));
  await confirm(page).click();
  await expect(bar(page)).toContainText("Selection confirmed. 6 figures are being described");
  expect(confirms(api)).toHaveLength(2);
  expect(board.figures.filter((one) => one.relevance === "undecided")).toHaveLength(0);
});

test("a report deleted elsewhere: the service's words, the figures kept, and nothing more to send", async ({
  page,
  api,
}) => {
  await open(page, api);
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", () => refuse(404, "not_found", "Figure not found."));
  api.answer("get", "/reports/{report_id}", () => refuse(404, "not_found", "Report not found."));
  api.answer("get", "/reports/{report_id}/figures", () => refuse(404, "not_found", "Report not found."));
  await drop(decision(page, 3)).click();
  await expect(alert(page)).toHaveText("Not stored. Figure not found.");
  await expect(refusedOn(page, 3)).toHaveText("Figure not found.");
  await expect(cannot(page)).toHaveText(
    "This report no longer exists, so its figures cannot be decided or confirmed. They stay as they were last read.",
  );
  // The page is not replaced by "not found": the figures stay to be read.
  await expect(title(page)).toHaveText(TITLE);
  await expect(cards(page)).toHaveCount(7);
  await expect(deciders(page)).toHaveCount(0);
  await expect(enterKey(page)).toHaveCount(0);
  await expect(settled(page, 3)).toHaveText("Not decided");
  expect(decisions(api)).toHaveLength(1);
});

test("a re-read never cuts short a wait a read is in: not after a refused decision, not after a stored one", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  const board = new Board().answer(api);
  // The report's next read is told to wait two minutes.
  api.answer("get", "/reports/{report_id}", () => limited(120));
  await until(page, () => expect(reportReads(api).length).toBe(2));
  await expect(notices(page)).toContainText(["Too many requests."]);
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", () => conflict(GONE));
  await keep(decision(page, 1)).click();
  await expect(alert(page)).toHaveText(`Not stored. ${GONE}`);
  await expect(cannot(page)).toHaveText(REFUSED);
  // The conflict asks for the report to be read again; the wait is kept.
  await page.clock.runFor(60_000);
  expect(reportReads(api)).toHaveLength(2);
  await expect(cannot(page)).toHaveText(REFUSED);
  api.answer("get", "/reports/{report_id}", REPORT);
  await until(page, () => expect(reportReads(api).length).toBe(3));
  await expect(notices(page)).toHaveCount(0);
  // The report still awaits its figures: the controls are back.
  await expect(keep(decision(page, 1))).toBeVisible();

  // The list's read is told to wait; a decision is stored meanwhile.
  api.answer("get", "/reports/{report_id}/figures", () => limited(120));
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notices(page)).toContainText(["Too many requests."]);
  const lists = listReads(api).length;
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", (call) => board.decide(call));
  await drop(decision(page, 2)).click();
  await expect(drop(decision(page, 2))).toHaveAttribute("aria-pressed", "true");
  // The decision is on the page; the list is not asked for before its wait is over.
  await page.clock.runFor(60_000);
  expect(listReads(api)).toHaveLength(lists);
  expect(await pressed(decision(page, 2))).toBe("drop");
  api.answer("get", "/reports/{report_id}/figures", () => board.list());
  await until(page, () => expect(listReads(api).length).toBe(lists + 1));
  await expect(notices(page)).toHaveCount(0);
  expect(await pressed(decision(page, 2))).toBe("drop");
});

test("from one report's figures to the next: a decision answered after the page moved on shows nothing there, and each report has its own figures", async ({
  page,
  api,
}) => {
  await open(page, api);
  // The second report's figures have the same numbers and other rows.
  const second = [
    figure(1, { id: 901, caption: "The second report's first figure" }),
    figure(2, { id: 902, caption: "The second report's second figure" }),
  ];
  const board = new Board(second);
  api.answer("get", "/reports/{report_id}", (call) =>
    call.params["report_id"] === String(NEXT_ID) ? selecting({}, NEXT_ROW) : REPORT,
  );
  api.answer("get", "/reports/{report_id}/figures", (call) =>
    call.params["report_id"] === String(NEXT_ID) ? board.list() : figureList(),
  );
  const gate = held();
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", async (call) => {
    if (call.params["report_id"] === String(NEXT_ID)) return board.decide(call);
    await gate.promise;
    return { ...figures()[0]!, relevance: "relevant" as const, relevance_source: "operator" as const };
  });
  await keep(decision(page, 1)).click();
  await expectBusy(keep(decision(page, 1)));
  await skip(page).click();
  await expect(title(page)).toHaveText(NEXT_TITLE);
  await expect(cards(page)).toHaveCount(2);
  await expect(words(page, 1).first()).toHaveText("The second report's first figure");
  await expectBusy(keep(decision(page, 1)), false);
  gate.release();
  // The answer really arrived, to a request that was not given up.
  await expect.poll(() => decisions(api)[0]!.aborted).toBe(false);
  await page.waitForTimeout(300);
  // Nothing of the first report's decision is on the second's page.
  expect(await pressed(decision(page, 1))).toBeNull();
  await expect(counts(page)).toHaveText("0 kept · 0 dropped · 2 undecided");
  await expect(alert(page)).toHaveCount(0);
  await expect(notices(page)).toHaveCount(0);
  // A decision here is the second report's.
  await drop(decision(page, 1)).click();
  await expect(drop(decision(page, 1))).toHaveAttribute("aria-pressed", "true");
  expect(decisions(api)[1]!.params).toEqual({ report_id: String(NEXT_ID), ordinal: "1" });
  expect(decisions(api)[1]!.body).toEqual({ relevance: "irrelevant" });

  // Back and Forward: each report with the figures the service holds for it.
  await page.goBack();
  await expect(title(page)).toHaveText(TITLE);
  await expect(cards(page)).toHaveCount(7);
  expect(await pressed(decision(page, 1))).toBeNull();
  await page.goForward();
  await expect(title(page)).toHaveText(NEXT_TITLE);
  await expect(cards(page)).toHaveCount(2);
  expect(await pressed(decision(page, 1))).toBe("drop");
  expect(decisions(api)).toHaveLength(2);
});

test("the viewer opened on a figure never decides another: when the list comes to mean another picture by that number, the viewer closes", async ({
  page,
  api,
}) => {
  await open(page, api);
  const board = new Board().answer(api);
  await keep(decision(page, 3)).click();
  await expect(keep(decision(page, 3))).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => listReads(api).length).toBe(2);
  await box(page, 3).click();
  await expect(viewer(page)).toHaveAccessibleName("Figure 3 of 7");
  await expect(viewer(page)).toContainText("PowerShell adding a credential to the service principal");
  const images = imageReads(api).filter((call) => call.params["ordinal"] === "3").length;
  // The figures were captured again: the same numbers, other rows, nothing decided.
  const again = figures().map((one) => ({
    ...one,
    id: one.id + 200,
    caption: one.ordinal === 3 ? "Another picture under the same number" : one.caption,
  }));
  const gate = held();
  api.answer("get", "/reports/{report_id}/figures", async () => {
    await gate.promise;
    return figureList(again);
  });
  await setVisible(page, false);
  await setVisible(page, true);
  await expect.poll(() => listReads(api).length).toBe(3);
  await expect(viewer(page)).toBeVisible();
  gate.release();
  // The figure the viewer showed is gone: it closes, and nothing was sent for the new one.
  await expect(viewer(page)).toBeHidden();
  await expect(words(page, 3).first()).toHaveText("Another picture under the same number");
  // The decision stored for the old row is not the new row's.
  expect(await pressed(decision(page, 3))).toBeNull();
  await expect(note(page, 3)).toHaveText("No suggestion");
  expect(decisions(api)).toHaveLength(1);
  // The new row is another picture: fetched anew, and decided only when it is the one shown.
  await expect.poll(() => imageReads(api).filter((call) => call.params["ordinal"] === "3").length).toBe(images + 1);
  board.figures = again;
  board.answer(api);
  await box(page, 3).click();
  await expect(viewer(page)).toContainText("Another picture under the same number");
  await drop(viewerDecision(page)).click();
  // Stored, and the viewer went on to the next figure.
  await expect(drop(decision(page, 3))).toHaveAttribute("aria-pressed", "true");
  await expect(viewer(page)).toHaveAccessibleName("Figure 4 of 7");
  expect(decisions(api)[1]!.params).toEqual({ report_id: String(ID), ordinal: "3" });
  expect(board.figures.find((one) => one.ordinal === 3)!.id).toBe(903);
});

test("a hundred figures: four pictures at a time, only those near the window, each once, and the page can be used meanwhile", async ({
  page,
  api,
}) => {
  await countUrls(page);
  await signIn(page, api);
  const board = new Board(hundred());
  answerReviewFigures(api, { figures: hundred() });
  board.answer(api);
  let under = 0;
  let most = 0;
  let gate = held();
  api.answer("get", "/reports/{report_id}/figures/{ordinal}/image", async () => {
    under += 1;
    most = Math.max(most, under);
    await gate.promise;
    under -= 1;
    return raw(PNG, "image/png");
  });
  const release = () => {
    const before = gate;
    gate = held();
    before.release();
  };
  await page.goto(address());
  await expect(cards(page)).toHaveCount(100);
  await expect(counts(page)).toHaveText("0 kept · 0 dropped · 100 undecided");
  // Four requests, and no fifth while they are held.
  await expect.poll(() => imageReads(api).length).toBe(4);
  await page.waitForTimeout(300);
  expect(imageReads(api)).toHaveLength(4);
  expect(imageReads(api).map((call) => call.params["ordinal"])).toEqual(["1", "2", "3", "4"]);
  const wanted = await pictures(page, "loading").count();
  expect(wanted).toBeGreaterThanOrEqual(8);
  expect(wanted).toBeLessThanOrEqual(32);
  await expect(pictures(page, "waiting")).toHaveCount(100 - wanted);

  // The page is usable while pictures wait: a figure is decided, and the viewer opens.
  await keep(decision(page, 2)).click();
  await expect(keep(decision(page, 2))).toHaveAttribute("aria-pressed", "true");
  await expect(counts(page)).toHaveText("1 kept · 0 dropped · 99 undecided");
  await box(page, 1).click();
  await expect(viewer(page)).toHaveAccessibleName("Figure 1 of 100");
  await page.keyboard.press("Escape");
  await expect(viewer(page)).toBeHidden();

  // As they are answered the next are asked for, never more than four at once.
  for (let round = 0; round < 3; round += 1) {
    const before = imageReads(api).length;
    release();
    await expect.poll(() => imageReads(api).length).toBeGreaterThan(before);
  }
  gate.release();
  gate = { promise: Promise.resolve(), release: () => {} };
  await expect(pictures(page, "loading")).toHaveCount(0);
  expect(most).toBe(4);
  const near = imageReads(api).length;
  expect(near).toBeLessThan(60);

  // Down the page, the rest come near and are fetched: each figure exactly once.
  for (let step = 0; step < 16; step += 1) {
    await page.mouse.wheel(0, 700);
    await page.waitForTimeout(100);
  }
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(pictures(page, "shown")).toHaveCount(100);
  expect(most).toBe(4);
  const asked = imageReads(api).map((call) => call.params["ordinal"]);
  expect(asked).toHaveLength(100);
  expect(new Set(asked).size).toBe(100);
  // The last figure is decided where it stands.
  await drop(decision(page, 100)).click();
  await expect(drop(decision(page, 100))).toHaveAttribute("aria-pressed", "true");
  await expect(counts(page)).toHaveText("1 kept · 1 dropped · 98 undecided");
  expect(decisions(api).map((call) => call.params["ordinal"])).toEqual(["2", "100"]);
  // The viewer goes round the ends of a hundred, and fetches nothing again.
  await box(page, 100).click();
  await expect(viewer(page)).toHaveAccessibleName("Figure 100 of 100");
  await viewerButton(page, "Next figure").click();
  await expect(viewer(page)).toHaveAccessibleName("Figure 1 of 100");
  await expect(viewer(page).locator("img")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(viewer(page)).toBeHidden();
  expect(imageReads(api)).toHaveLength(100);

  // Left, every object URL the page made is revoked.
  answerQueue(api);
  await back(page).click();
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect.poll(async () => (await urls(page)).revoked.length).toBe((await urls(page)).made.length);
  expect((await urls(page)).made.length).toBeGreaterThanOrEqual(100);
});

test("a key refused on a decision: one key dialog, the pictures taken off the page, nothing sent again, and a new key decides it once", async ({
  page,
  api,
}) => {
  await countUrls(page);
  await open(page, api);
  const board = new Board().answer(api);
  await expect(card(page, 1).locator("img")).toHaveCount(1);
  const first = await sources(page);
  expect(first.length).toBeGreaterThan(0);
  const fetched = imageReads(api).length;
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", unauthenticated);
  await keep(decision(page, 1)).click();
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  expect(await storedKey(page)).toBeNull();
  await expect(page).toHaveURL(new RegExp(`${address()}$`));
  // Nothing fetched with the key that was refused stays shown: every picture is gone,
  // and its object URL revoked.
  await expect(page.locator("main img")).toHaveCount(0);
  expect((await urls(page)).revoked.sort()).toEqual((await urls(page)).made.sort());
  // Nothing of the refusal is said on the page: the dialog says it.
  await expect(alert(page)).toHaveCount(0);
  await expect(page.locator("main [role=alert]")).toHaveCount(0);

  // Closed, the figures can be read; nothing can be sent.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(cards(page)).toHaveCount(7);
  await expect(deciders(page)).toHaveCount(0);
  await expect(settled(page, 1)).toHaveText("Not decided");
  await expect(cannot(page)).toHaveText(
    "No key is in use, so no figure can be decided and the selection cannot be confirmed.",
  );
  await expect(noKey(page)).toHaveText("No keyenter a key");
  // Nothing is read while there is no key: no list, no report, no picture.
  const before = api.log().length;
  await setVisible(page, false);
  await setVisible(page, true);
  await page.waitForTimeout(300);
  expect(api.log().slice(before)).toEqual([]);
  // A figure opened in the viewer wants its picture, which needs a key: the key
  // dialog opens again over the viewer, and still nothing is sent.
  await box(page, 1).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(viewer(page)).toHaveAccessibleName("Figure 1 of 7");
  await expect(viewerDecision(page)).toHaveText("Not decided");
  await page.keyboard.press("Escape");
  await expect(viewer(page)).toBeHidden();
  expect(api.log().slice(before)).toEqual([]);

  // "Enter a key" opens the dialog; an operator's key is accepted.
  await enterKey(page).click();
  await expect(dialog).toBeVisible();
  api.answer("get", "/keys/current", OPERATOR);
  await dialog.getByRole("textbox", { name: "API key" }).fill("ltdb_new_operator");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(keyInUse(page, OPERATOR)).toBeVisible();
  // The page reads its state again with the new key, and fetches the pictures again with it.
  await expect.poll(() => listReads(api).at(-1)!.key).toBe("ltdb_new_operator");
  await expect.poll(() => reportReads(api).at(-1)!.key).toBe("ltdb_new_operator");
  await expect(card(page, 1).locator("img")).toHaveCount(1);
  const anew = imageReads(api).slice(fetched);
  expect(anew.length).toBeGreaterThan(0);
  expect(anew.every((call) => call.key === "ltdb_new_operator")).toBe(true);
  // No picture now shown has an address made under the old key.
  const now = await sources(page);
  expect(now.filter((source) => first.includes(source))).toEqual([]);
  // The write is never sent again by the page.
  await page.waitForTimeout(500);
  expect(decisions(api)).toHaveLength(1);
  expect(await pressed(decision(page, 1))).toBeNull();

  // The operator decides: one new write, with the new key.
  api.answer("put", "/reports/{report_id}/figures/{ordinal}", (call) => board.decide(call));
  await keep(decision(page, 1)).click();
  await expect(keep(decision(page, 1))).toHaveAttribute("aria-pressed", "true");
  expect(decisions(api)).toHaveLength(2);
  expect(decisions(api)[1]!.key).toBe("ltdb_new_operator");
  expect(decisions(api)[1]!.body).toEqual({ relevance: "relevant" });
});

for (const who of [READER, SUBMITTER]) {
  test(`after a key is refused and a ${who.role}'s accepted, the figures stay with a line saying why nothing can be decided`, async ({
    page,
    api,
  }) => {
    await open(page, api, { figures: allDecided() });
    api.answer("post", "/reports/{report_id}/figures/confirm", unauthenticated);
    await confirm(page).click();
    const dialog = keyDialog(page);
    await expect(dialog).toBeVisible();
    api.answer("get", "/keys/current", who);
    await dialog.getByRole("textbox", { name: "API key" }).fill("ltdb_lesser");
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(keyInUse(page, who)).toBeVisible();
    // The page stays, with the figures and what was decided; the controls that send are gone.
    await expect(title(page)).toHaveText(TITLE);
    await expect(cards(page)).toHaveCount(7);
    await expect(deciders(page)).toHaveCount(0);
    await expect(settled(page, 1)).toHaveText("Kept");
    await expect(settled(page, 5)).toHaveText("Dropped");
    await expect(confirm(page)).toHaveCount(0);
    await expect(enterKey(page)).toHaveCount(0);
    await expect(cannot(page)).toHaveText(
      "This key cannot decide figures or confirm the selection: an operator key is needed.",
    );
    // The figures are read with the lesser key (a reader may read them), and their pictures too.
    await expect.poll(() => listReads(api).at(-1)!.key).toBe("ltdb_lesser");
    await expect(card(page, 1).locator("img")).toHaveCount(1);
    // The viewer still opens, with nothing to press.
    await box(page, 1).click();
    await expect(viewerDecision(page)).toHaveText("Kept");
    await page.waitForTimeout(300);
    expect(writes(api)).toEqual([`POST /reports/${ID}/figures/confirm`]);
    await expect(bar(page)).not.toContainText("Selection confirmed.");
  });
}

for (const who of [READER, SUBMITTER]) {
  test(`a ${who.role} who opens the address is shown why the review is closed, and nothing is asked for`, async ({
    page,
    api,
  }) => {
    await signIn(page, api, who);
    await page.goto(address());
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toHaveText("This key cannot open the review queue");
    await expect(main).toContainText(
      `The review queue is for operator keys. The key in use is a ${who.role} key.`,
    );
    await expect(cards(page)).toHaveCount(0);
    expect(api.log()).toEqual(["GET /keys/current"]);
  });
}

test("without a key in the tab the address leads to the key page, and nothing of the report is asked for", async ({
  page,
  api,
}) => {
  await page.goto(address());
  await expect(page).toHaveURL(/\/app\/key$/);
  expect(api.log()).toEqual([]);
});

test("leaving the page gives up its reads and its pictures; a decision is stored nowhere but in the service", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReviewFigures(api);
  const board = new Board().answer(api);
  const gate = held();
  api.answer("get", "/reports/{report_id}/figures/{ordinal}/image", async () => {
    await gate.promise;
    return raw(PNG, "image/png");
  });
  await page.goto(address());
  await expect(cards(page)).toHaveCount(7);
  await expect.poll(() => imageReads(api).length).toBe(4);
  await keep(decision(page, 1)).click();
  await expect(keep(decision(page, 1))).toHaveAttribute("aria-pressed", "true");
  const kept = await page.evaluate(() => ({
    session: Object.keys(sessionStorage),
    local: Object.keys(localStorage),
    cookies: document.cookie,
  }));
  expect(kept).toEqual({ session: ["ltdb.key"], local: [], cookies: "" });
  answerQueue(api);
  await back(page).click();
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect.poll(() => imageReads(api).every((call) => call.aborted)).toBe(true);
  gate.release();
  // Opened again: the decision is the service's.
  await page.goBack();
  await expect(cards(page)).toHaveCount(7);
  expect(await pressed(decision(page, 1))).toBe("keep");
  expect(board.figures[0]!.relevance).toBe("relevant");
});
