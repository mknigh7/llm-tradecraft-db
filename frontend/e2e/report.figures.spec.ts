// A report's figures: the list in its groups, the viewer of the figure the
// address names, and what both read, with answered requests. The loading of
// the pictures themselves is figures.loader.spec.ts's.
import type { Page } from "@playwright/test";
import { READER, SUBMITTER } from "./data/keys";
import { answerReport, B, evidence, ID, latestJob, report, TITLE, unready } from "./data/report";
import { answerReports } from "./data/reports";
import { figure, figureDetail, figureList, figures } from "./data/tabs";
import { empty, expect, held, keyDialog, setVisible, signIn, storedKey, test } from "./fixtures";
import {
  choose,
  closes,
  details,
  dialog,
  down,
  enterKey,
  evidenceReads,
  keyAsked,
  limited,
  main,
  MARKUP,
  notFound,
  open,
  reads,
  stopClock,
  title,
  unauthenticated,
  writes,
} from "./support/reportPage";
import {
  detailReads,
  figureCard,
  FIGURES,
  group,
  imageReads,
  line,
  listReads,
  marked,
  notices,
  ordinals,
  outside,
  pictures,
  relevant,
  skipped,
  viewer,
} from "./support/tabsPage";

const tabs = (page: Page) => page.getByRole("navigation", { name: "Report sections" });
const step = (page: Page, name: "Previous figure" | "Next figure" | "Close") =>
  viewer(page).getByRole("button", { name });

test("opened from its address: the relevant figures and the others, as the service lists them, each with its picture", async ({
  page,
  api,
}) => {
  await open(page, api, { address: FIGURES });
  await expect(title(page)).toHaveText(TITLE);
  await expect(tabs(page).locator('[aria-current="page"]')).toHaveText("Figures 4");
  await expect(relevant(page).locator("h2")).toHaveText("Relevant · described and searchable");
  await expect(relevant(page).locator("button")).toHaveCount(4);
  // The caption, then the number, the line and who cites it.
  await expect(relevant(page).locator("button > span:nth-child(2)")).toHaveText([
    "Intrusion timeline",
    "Staging host directory listing",
    "Section mapping and thread context write",
    "Signature details of the modified release",
  ]);
  await expect(relevant(page).locator("button > span:nth-child(3)")).toHaveText([
    "F1 · L18 · not cited",
    "F2 · L42 · not cited",
    "F3 · L109 · cited by B17",
    "F4 · L133 · not cited",
  ]);
  await expect(skipped(page).locator("h2")).toHaveText("Not relevant · kept, not described");
  await expect(skipped(page).locator("button > span:nth-child(2)")).toHaveText([
    "Publisher logoL1 · heuristic",
    "Author portraitL3 · heuristic",
    "Product bannerL398 · model",
  ]);
  await expect(group(page, "Figures not decided yet")).toHaveCount(0);
  // Every figure has its picture, named for a screen reader.
  await expect(pictures(page, "shown")).toHaveCount(7);
  await expect(figureCard(page, 3).getByRole("img")).toHaveAccessibleName(
    "Figure F3: Section mapping and thread context write",
  );
  await expect(figureCard(page, 3).locator("img")).toHaveAttribute("width", "1200");
  await expect(figureCard(page, 3).locator("img")).toHaveAttribute("height", "800");
  // No viewer, and nothing in the address.
  await expect(viewer(page)).toHaveCount(0);

  // The list once, each picture once, no description: that is the viewer's.
  expect(listReads(api).map((call) => [call.params, call.query])).toEqual([[{ report_id: String(ID) }, {}]]);
  expect(ordinals(imageReads(api)).sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(imageReads(api).every((call) => call.params["report_id"] === String(ID) && Object.keys(call.query).length === 0)).toBe(true);
  expect(detailReads(api)).toHaveLength(0);
  expect(api.calls("get", "/reports/{report_id}/source")).toHaveLength(0);
  expect(reads(api)).toHaveLength(1);
  expect(evidenceReads(api)).toHaveLength(1);
  expect(writes(api)).toEqual([]);
});

test("a figure's address opens the viewer on it: the picture, what was made of it, who cites it, and the way to its line", async ({
  page,
  api,
}) => {
  await open(page, api, { address: `${FIGURES}?figure=3` });
  const shown = viewer(page);
  await expect(shown).toHaveAccessibleName("Figure F3 · anchored at L109");
  await expect(shown.locator("p").first()).toHaveText("Section mapping and thread context write");
  await expect(shown.getByRole("heading", { level: 2 })).toHaveText(["Description", "Transcribed text", "Cited by"]);
  await expect(shown).toContainText(
    "Decompiled routine showing the section mapping call followed by the thread context write.",
  );
  await expect(shown.locator("code")).toHaveText(
    "NtCreateSection(...)\nNtMapViewOfSection(hProc, ...)\nctx.Rip = view;\nSetThreadContext(hThread, &ctx);\nResumeThread(hThread);",
  );
  const citer = shown.getByRole("link", { name: /^B17 / });
  await expect(citer).toHaveText(
    "B17The implant maps a section into the target and redirects an existing thread to it by rewriting the thread context, without creating a remote thread.",
  );
  await expect(citer).toHaveAttribute("href", `/app/reports/${ID}?behavior=${B.thread}`);
  await expect(shown.getByText("L109 · relevant (operator)", { exact: true })).toBeVisible();
  await expect(shown.getByRole("link", { name: "Show in full text" })).toHaveAttribute(
    "href",
    `/app/reports/${ID}/text?lines=109`,
  );
  await expect(shown.getByRole("img", { name: "Figure F3: Section mapping and thread context write" })).toBeVisible();
  // Its card is marked behind it.
  await expect(figureCard(page, 3)).toHaveCSS("border-color", "rgb(242, 163, 58)");
  await expect(figureCard(page, 2)).toHaveCSS("border-color", "rgb(38, 45, 56)");
  // The description is asked for once, for that figure; the picture once for the card and the viewer.
  expect(detailReads(api).map((call) => [call.params, call.query])).toEqual([
    [{ report_id: String(ID), ordinal: "3" }, {}],
  ]);
  await expect(pictures(page, "shown")).toHaveCount(8);
  expect(ordinals(imageReads(api)).filter((ordinal) => ordinal === 3)).toHaveLength(1);
  expect(imageReads(api)).toHaveLength(7);

  // "Cited by" opens that behavior on the evidence.
  await citer.click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}\\?behavior=${B.thread}$`));
  await expect(page.getByRole("dialog", { name: "Behavior B17 · report-supported" })).toBeVisible();
});

test("'Show in full text' opens the full text at the figure's line", async ({ page, api }) => {
  await open(page, api, { address: `${FIGURES}?figure=4` });
  await viewer(page).getByRole("link", { name: "Show in full text" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}/text\\?lines=133$`));
  await expect(marked(page)).toHaveCount(1);
  await expect(line(page, 133)).toHaveAttribute("data-marked", "");
  await expect(viewer(page)).toHaveCount(0);
});

test("a card opens the viewer; '←' and '→' go through all the figures and stop at the ends; closing gives the focus to the card of the figure last shown", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await open(page, api, { address: FIGURES });
  await figureCard(page, 2).click();
  await page.clock.runFor(500);
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}/figures\\?figure=2$`));
  await expect(viewer(page)).toHaveAccessibleName("Figure F2 · anchored at L42");
  await expect(viewer(page)).toContainText("Directory listing from the staging host");
  await expect(viewer(page)).toContainText("No behavior cites this figure.");
  await expect(step(page, "Previous figure")).toHaveAttribute("aria-disabled", "false");

  await step(page, "Previous figure").click();
  await expect(viewer(page)).toHaveAccessibleName("Figure F1 · anchored at L18");
  await expect(page).toHaveURL(/figures\?figure=1$/);
  // The first: "←" is marked as unusable and does nothing.
  await expect(step(page, "Previous figure")).toHaveAttribute("aria-disabled", "true");
  await step(page, "Previous figure").click({ force: true });
  await expect(viewer(page)).toHaveAccessibleName("Figure F1 · anchored at L18");
  // On through the relevant ones into the others, by keyboard.
  await step(page, "Next figure").focus();
  for (const name of ["F2", "F3", "F4", "F5"]) {
    await page.keyboard.press("Enter");
    await expect(viewer(page)).toHaveAccessibleName(new RegExp(`^Figure ${name} · `));
  }
  await expect(viewer(page)).toContainText(
    "Marked not relevant, so it has no description or transcription and is left out of the enriched Markdown.",
  );
  await expect(viewer(page).getByRole("heading", { level: 2 })).toHaveCount(0);
  await expect(viewer(page).getByText("L1 · not relevant (heuristic)", { exact: true })).toBeVisible();
  await expect(viewer(page).locator("p").first()).toHaveText("Publisher logo");
  await page.keyboard.press("Space");
  await page.keyboard.press("Space");
  await expect(viewer(page)).toHaveAccessibleName("Figure F7 · anchored at L398");
  await expect(step(page, "Next figure")).toHaveAttribute("aria-disabled", "true");
  await expect(step(page, "Next figure")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(viewer(page)).toHaveAccessibleName("Figure F7 · anchored at L398");
  await expect(figureCard(page, 7)).toHaveCSS("border-color", "rgb(242, 163, 58)");
  // Each step replaced the history entry.
  expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(2);
  // One description for each figure shown, in order; no picture a second time.
  await expect.poll(() => ordinals(detailReads(api))).toEqual([2, 1, 2, 3, 4, 5, 6, 7]);
  expect(imageReads(api)).toHaveLength(7);

  // Escape closes it; the card of the figure last shown has the focus.
  await page.keyboard.press("Escape");
  await closes(page, viewer(page));
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}/figures$`));
  await expect(figureCard(page, 7)).toBeFocused();
  // Open by keyboard, closed by its button and by a press beside it.
  await page.keyboard.press("Enter");
  await page.clock.runFor(500);
  await expect(viewer(page)).toHaveAccessibleName("Figure F7 · anchored at L398");
  await step(page, "Close").click();
  await closes(page, viewer(page));
  await expect(figureCard(page, 7)).toBeFocused();
  await figureCard(page, 1).focus();
  await page.keyboard.press("Space");
  await page.clock.runFor(500);
  await expect(viewer(page)).toHaveAccessibleName("Figure F1 · anchored at L18");
  await page.mouse.click(20, 20);
  await closes(page, viewer(page));
  await expect(figureCard(page, 1)).toBeFocused();
});

test("Escape closes the viewer first and the details panel under it second", async ({ page, api }) => {
  await stopClock(page);
  await open(page, api, { address: `${FIGURES}?figure=3&panel=details` });
  await page.clock.runFor(500);
  await expect(viewer(page)).toBeVisible();
  // The panel is open under it (the viewer hides it from roles).
  await expect(page.locator("[role=dialog][data-open]")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await closes(page, viewer(page));
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}/figures\\?panel=details$`));
  await expect(details(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await closes(page, details(page));
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}/figures$`));
});

test("a figure of the address that the report does not have opens nothing and says so; one that is no number is dropped", async ({
  page,
  api,
}) => {
  await open(page, api, { address: `${FIGURES}?figure=9` });
  await expect(relevant(page).locator("button")).toHaveCount(4);
  await expect(outside(page)).toHaveText("Figure F9 is not among this report's figures.");
  await expect(viewer(page)).toHaveCount(0);
  expect(detailReads(api)).toHaveLength(0);
  for (const value of ["abc", "0", "-3", "3.5", "F3", "99999999999", "<b>3</b>"]) {
    await page.goto(`${FIGURES}?figure=${encodeURIComponent(value)}`);
    await expect(relevant(page).locator("button")).toHaveCount(4);
    await expect(outside(page)).toHaveCount(0);
    await expect(viewer(page)).toHaveCount(0);
  }
  expect(detailReads(api)).toHaveLength(0);
});

test("figures not decided yet are a group of their own; a figure without a caption, a line, a description or text says so", async ({
  page,
  api,
}) => {
  const list = [
    figure(1, { caption: null, anchor_line: null }),
    figure(2, { caption: "   ", anchor_line: 4 }),
    figure(3, { relevance: "undecided", relevance_source: null, caption: "Waiting", anchor_line: 7 }),
    figure(4, { relevance: "irrelevant", relevance_source: null, caption: "Dropped" }),
  ];
  await signIn(page, api);
  answerReport(api, { figures: list, report: unready("awaiting_figure_selection") });
  api.answer("get", "/reports/{report_id}/figures/{ordinal}", (call) => {
    const ordinal = Number(call.params["ordinal"]);
    return {
      ...figureDetail(ordinal, list),
      description: ordinal === 1 ? "Described, with no text in it." : null,
      ocr_text: ordinal === 1 ? "" : null,
    };
  });
  await page.goto(`${FIGURES}?figure=1`);
  // The report has no evidence yet: nothing says who cites a figure.
  await expect(relevant(page).locator("button > span:nth-child(3)")).toHaveText(["F1 · no line", "F2 · L4"]);
  await expect(relevant(page).locator("button > span:nth-child(2)")).toHaveText(["No caption", "No caption"]);
  const undecided = group(page, "Figures not decided yet");
  await expect(undecided.locator("h2")).toHaveText("Not decided yet · waiting for the selection");
  await expect(undecided.locator("button > span:nth-child(2)")).toHaveText(["WaitingL7 · not decided"]);
  await expect(skipped(page).locator("button > span:nth-child(2)")).toHaveText(["Droppedno line · not relevant"]);
  // The groups in the order: relevant, not decided, not relevant.
  await expect(main(page).locator("section h2")).toHaveText([
    "Relevant · described and searchable",
    "Not decided yet · waiting for the selection",
    "Not relevant · kept, not described",
  ]);
  expect(evidenceReads(api)).toHaveLength(0);

  // F1: described, nothing transcribed, no line to show it at, and no "Cited by".
  await expect(viewer(page)).toHaveAccessibleName("Figure F1 · not anchored to a line");
  await expect(viewer(page).locator("p").first()).toHaveText("No caption");
  await expect(viewer(page).getByRole("heading", { level: 2 })).toHaveText(["Description", "Transcribed text"]);
  await expect(viewer(page)).toContainText("No text was read from the figure.");
  await expect(viewer(page).getByRole("link", { name: "Show in full text" })).toHaveCount(0);
  await expect(viewer(page).getByText("no line · relevant (model)", { exact: true })).toBeVisible();
  // F2: relevant and not described yet. F3: not decided. F4: not relevant.
  await step(page, "Next figure").click();
  await expect(viewer(page)).toContainText("Not described yet, so it has no description or transcription");
  await step(page, "Next figure").click();
  await expect(viewer(page)).toContainText("Not decided yet, so it has no description or transcription");
  await expect(viewer(page).getByText("L7 · not decided", { exact: true })).toBeVisible();
  await step(page, "Next figure").click();
  await expect(viewer(page)).toContainText("Marked not relevant, so it has no description or transcription");
  await expect(viewer(page).getByText("no line · not relevant", { exact: true })).toBeVisible();
});

test("a report with no figure says so, by whether its figures were captured", async ({ page, api }) => {
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}/figures", { figures: [], capture: null });
  await page.goto(`${FIGURES}?figure=1`);
  await expect(main(page).getByText("No figures", { exact: true })).toBeVisible();
  await expect(main(page).getByText("The figures of this report have not been captured.")).toBeVisible();
  await expect(viewer(page)).toHaveCount(0);
  api.answer("get", "/reports/{report_id}/figures", figureList([]));
  await page.reload();
  await expect(main(page).getByText("No figure was captured from this report.")).toBeVisible();
  expect(imageReads(api)).toHaveLength(0);
});

test("the list is being read, cannot be read, is refused; and a later failure leaves the figures under the notice", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await signIn(page, api);
  answerReport(api);
  const gate = held();
  let answer: "hold" | "down" | "gone" | "list" | "limited" = "hold";
  api.answer("get", "/reports/{report_id}/figures", async () => {
    if (answer === "hold") await gate.promise;
    if (answer === "down") return down();
    if (answer === "gone") return notFound();
    if (answer === "limited") return limited(60);
    return figureList();
  });
  await page.goto(`${FIGURES}?figure=3`);
  await expect(title(page)).toHaveText(TITLE);
  await expect(main(page).getByRole("status").filter({ hasText: "Loading the figures…" })).toBeVisible();
  await expect(viewer(page)).toHaveCount(0);
  answer = "down";
  gate.release();
  const failing = main(page).getByRole("status").filter({ hasText: "tries again" });
  await expect(failing).toContainText("The page tries again in 5 seconds.");
  await expect(notices(page)).toHaveCount(0);
  await page.clock.runFor(4000);
  expect(listReads(api)).toHaveLength(1);
  answer = "gone";
  await page.clock.runFor(1000);
  await expect(main(page).getByRole("alert")).toHaveText("Report not found.");
  await page.clock.runFor(120_000);
  expect(listReads(api)).toHaveLength(2);

  // Read anew, the list is there, with the viewer of the address.
  answer = "list";
  await page.reload();
  await expect(relevant(page).locator("button")).toHaveCount(4);
  await page.clock.runFor(500);
  await expect(viewer(page)).toBeVisible();
  // A later read is told to wait: the figures stay under the notice, and the wait is kept.
  answer = "limited";
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notices(page)).toContainText("The page tries again in 60 seconds.");
  await expect(relevant(page).locator("button")).toHaveCount(4);
  const before = listReads(api).length;
  await page.clock.runFor(59_000);
  expect(listReads(api)).toHaveLength(before);
  answer = "list";
  await page.clock.runFor(1000);
  await expect(notices(page)).toHaveCount(0);
  expect(listReads(api)).toHaveLength(before + 1);
});

test("a description that cannot be read says so in the viewer, with its retry; the picture and the rest stay", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await signIn(page, api);
  answerReport(api);
  let answer: "down" | "gone" | "ok" = "down";
  api.answer("get", "/reports/{report_id}/figures/{ordinal}", (call) =>
    answer === "down" ? down() : answer === "gone" ? notFound("Figure") : figureDetail(Number(call.params["ordinal"])),
  );
  await page.goto(`${FIGURES}?figure=3`);
  await page.clock.runFor(500);
  const shown = viewer(page);
  await expect(shown.getByRole("status")).toContainText("The page tries again in 5 seconds.");
  await expect(shown.locator("p").first()).toHaveText("Section mapping and thread context write");
  await expect(shown.getByText("L109 · relevant (operator)", { exact: true })).toBeVisible();
  await expect(pictures(shown, "shown")).toHaveCount(1);
  await expect(notices(page)).toHaveCount(0);
  answer = "gone";
  await shown.getByRole("button", { name: "Try again now" }).click();
  await expect(shown.getByRole("alert")).toHaveText("Figure not found.");
  // The next figure has its own read.
  answer = "ok";
  await step(page, "Next figure").click();
  await expect(shown).toContainText("Signature properties of the release artifact");
  await expect(shown.getByRole("alert")).toHaveCount(0);
});

test("a description answered late for the figure before is not shown under the next one", async ({ page, api }) => {
  await signIn(page, api);
  answerReport(api);
  const gate = held();
  api.answer("get", "/reports/{report_id}/figures/{ordinal}", async (call) => {
    const ordinal = Number(call.params["ordinal"]);
    if (ordinal === 3) await gate.promise;
    return figureDetail(ordinal);
  });
  await page.goto(`${FIGURES}?figure=3`);
  await expect(viewer(page).getByRole("status").filter({ hasText: "Loading the figure's description…" })).toBeVisible();
  await step(page, "Next figure").click();
  await expect(viewer(page)).toContainText("Signature properties of the release artifact");
  // The request for the figure before was given up, and its answer changes nothing.
  expect(detailReads(api)[0]!.aborted).toBe(true);
  gate.release();
  await page.waitForTimeout(300);
  await expect(viewer(page)).toHaveAccessibleName("Figure F4 · anchored at L133");
  await expect(viewer(page)).toContainText("Signature properties of the release artifact");
  await expect(viewer(page)).not.toContainText("Decompiled routine");
});

test("when a followed job ends, the list is read again, and the viewer's description with it", async ({ page, api }) => {
  await stopClock(page);
  let done = false;
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}", () =>
    report({ latest_job: latestJob(435, "figure_enrichment", done ? "succeeded" : "running") }),
  );
  await page.goto(`${FIGURES}?figure=2`);
  await page.clock.runFor(500);
  await expect(viewer(page)).toContainText("Directory listing from the staging host");
  expect(listReads(api)).toHaveLength(1);
  done = true;
  const list = figures().map((one) => (one.ordinal === 2 ? { ...one, caption: "A new caption" } : one));
  api.answer("get", "/reports/{report_id}/figures", figureList(list));
  await expect(async () => {
    await page.clock.runFor(1000);
    expect(listReads(api).length).toBe(2);
  }).toPass();
  await expect(viewer(page).locator("p").first()).toHaveText("A new caption");
  await expect.poll(() => ordinals(detailReads(api))).toEqual([2, 2]);
  // The pictures were not fetched a second time: the figures are the same rows.
  expect(imageReads(api)).toHaveLength(7);
});

test("a job that ends while the list waits to be read again does not cut the wait short", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let done = false;
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}", () =>
    report({ latest_job: latestJob(435, "figure_enrichment", done ? "succeeded" : "running") }),
  );
  await page.goto(FIGURES);
  await page.clock.runFor(500);
  await expect(relevant(page)).toBeVisible();
  // A later read of the list is refused, with a wait of a minute.
  api.answer("get", "/reports/{report_id}/figures", () => limited(60));
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notices(page)).toContainText("Too many requests");
  const before = listReads(api).length;
  const evidenceBefore = evidenceReads(api).length;

  // The job ends: the evidence is read again, and the list keeps its wait.
  done = true;
  await expect(async () => {
    await page.clock.runFor(1000);
    expect(evidenceReads(api).length).toBe(evidenceBefore + 1);
  }).toPass();
  await page.clock.runFor(40_000);
  expect(listReads(api)).toHaveLength(before);
  await expect(notices(page)).toContainText("Too many requests");

  // The minute over, the list is asked for again.
  const list = figures().map((one) => (one.ordinal === 2 ? { ...one, caption: "A new caption" } : one));
  api.answer("get", "/reports/{report_id}/figures", figureList(list));
  await page.clock.runFor(20_000);
  await expect.poll(() => listReads(api).length).toBe(before + 1);
  await expect(main(page).getByText("A new caption")).toBeVisible();
  await expect(notices(page)).toHaveCount(0);
});

test("from a report to another: figures answered late for the first are never shown under the second; leaving gives up the read", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReport(api);
  answerReports(api);
  const gate = held();
  api.answer("get", "/reports/{report_id}", (call) =>
    call.params["report_id"] === "171" ? report({ id: 171, title: "The other report", duplicates: [] }) : report(),
  );
  api.answer("get", "/reports/{report_id}/figures", async (call) => {
    if (call.params["report_id"] === "171")
      return figureList([figure(1, { id: 900, caption: "The other report's figure" })]);
    await gate.promise;
    return figureList();
  });
  await page.goto(`${FIGURES}?panel=details`);
  await details(page).getByRole("link", { name: "report 171" }).click();
  await expect(title(page)).toHaveText("The other report");
  await tabs(page).getByRole("link", { name: /^Figures/ }).click();
  await expect(relevant(page).locator("button")).toHaveCount(1);
  expect(listReads(api)[0]!.aborted).toBe(true);
  gate.release();
  await page.waitForTimeout(300);
  await expect(relevant(page).locator("button > span:nth-child(2)")).toHaveText(["The other report's figure"]);
  await expect(skipped(page)).toHaveCount(0);
  // Its picture is asked for under the second report's number.
  expect(imageReads(api).map((call) => call.params)).toEqual([{ report_id: "171", ordinal: "1" }]);
});

test("a key refused while the figures are shown: the key dialog opens, the pictures go, and a new key reads and fetches again", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await open(page, api, { address: FIGURES });
  await expect(pictures(page, "shown")).toHaveCount(7);
  api.answer("get", "/reports/{report_id}/figures", () => unauthenticated());
  await setVisible(page, false);
  await setVisible(page, true);
  await keyAsked(page);
  expect(await storedKey(page)).toBeNull();
  // The list stays; what was fetched with the key that is gone is not shown.
  await expect(relevant(page).locator("button")).toHaveCount(4);
  await expect(pictures(page, "shown")).toHaveCount(0);
  await expect(pictures(page, "waiting")).toHaveCount(7);
  const before = api.log().length;
  await page.clock.runFor(60_000);
  expect(api.log().length).toBe(before);

  answerReport(api);
  api.answer("get", "/keys/current", READER);
  await enterKey(page, "ltdb_another", READER);
  await expect(pictures(page, "shown")).toHaveCount(7);
  expect(listReads(api).at(-1)!.key).toBe("ltdb_another");
  expect(imageReads(api).slice(7).map((call) => call.key)).toEqual(Array.from({ length: 7 }, () => "ltdb_another"));
  await expect(keyDialog(page)).toBeHidden();
});

for (const who of [READER, SUBMITTER]) {
  test(`a ${who.role} sees the figures and the viewer, and is offered nothing that changes the report`, async ({
    page,
    api,
  }) => {
    await open(page, api, { address: `${FIGURES}?figure=3`, who });
    await expect(viewer(page)).toContainText("Decompiled routine");
    await expect(pictures(page, "shown")).toHaveCount(8);
    await step(page, "Close").click();
    await expect(viewer(page)).toBeHidden();
    await expect(main(page).getByRole("button", { name: "Link to campaign" })).toHaveCount(0);
    await page.locator('main button[aria-label="More actions"]').click();
    await expect(page.getByRole("menuitem")).toHaveText(["Copy enriched Markdown"]);
    expect(writes(api)).toEqual([]);
  });
}

test("the menu's writes work from this tab: 'Delete report' asks first and goes to Reports", async ({ page, api }) => {
  await open(page, api, { address: FIGURES });
  answerReports(api);
  api.answer("delete", "/reports/{report_id}", () => empty(204));
  await choose(page, "Delete report");
  const asking = dialog(page, "Delete this report?");
  await expect(asking).toBeVisible();
  expect(writes(api)).toEqual([]);
  await asking.getByRole("button", { name: "Delete report" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  expect(api.calls("delete", "/reports/{report_id}").map((call) => [call.params, call.query, call.body])).toEqual([
    [{ report_id: String(ID) }, {}, null],
  ]);
});

test("a caption, a description, transcribed text and a statement with markup show as text", async ({ page, api }) => {
  await signIn(page, api);
  const given = evidence();
  given.behaviors[2]!.statement = `Statement ${MARKUP}`;
  const list = [figure(3, { anchor_line: 5, caption: `Caption ${MARKUP}` })];
  answerReport(api, { evidence: given, figures: list });
  api.answer("get", "/reports/{report_id}/figures/{ordinal}", {
    ...figureDetail(3, list),
    description: `Description ${MARKUP}`,
    ocr_text: `Text ${MARKUP}\n<script>window.__ran = 1</script>`,
  });
  await page.goto(`${FIGURES}?figure=3`);
  await expect(viewer(page).locator("p").first()).toHaveText(`Caption ${MARKUP}`);
  await expect(viewer(page)).toContainText(`Description ${MARKUP}`);
  await expect(viewer(page).locator("code")).toHaveText(`Text ${MARKUP}\n<script>window.__ran = 1</script>`);
  await expect(viewer(page).getByRole("link", { name: /^B17 / })).toContainText(`Statement ${MARKUP}`);
  await expect(figureCard(page, 3)).toContainText(`Caption ${MARKUP}`);
  await expect(page.locator('img:not([src^="blob:"])')).toHaveCount(0);
  await expect(page.locator("strong", { hasText: "bold" })).toHaveCount(0);
  await expect(page.locator('a[href^="javascript"]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __ran?: number }).__ran)).toBeUndefined();
});

test("the tab by keyboard: after the tabs, the cards in the order drawn", async ({ page, api }) => {
  await open(page, api, { address: FIGURES });
  await tabs(page).getByRole("link", { name: "Figures 4" }).focus();
  for (const ordinal of [1, 2, 3, 4, 5, 6, 7]) {
    await page.keyboard.press("Tab");
    await expect(figureCard(page, ordinal)).toBeFocused();
  }
});
