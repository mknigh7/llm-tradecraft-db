// "Decided by a model" on the review queue, /app/review?show=decided (the
// canvas's draft artboard ReviewQueueDecided): the filter and its address,
// what it reads, the rows as the service lists them, "Show older
// decisions", and "Reopen", after which the row waits in its place and can
// be decided there.
import { READER } from "./data/keys";
import {
  byModel,
  candidate,
  COBALT,
  COUNTS,
  decided,
  decisions,
  NAMES,
  ofDecided,
  pageOfNames,
  reopened,
  type Mention,
} from "./data/queue";
import { expect, held, keyDialog, setVisible, test, TEST_KEY } from "./fixtures";
import type { Api } from "./support/api";
import {
  acts,
  answerPart,
  button,
  chip,
  chips,
  choice,
  conflict,
  countReads,
  decidedChip,
  decidedReads,
  decidedRow,
  decidedRows,
  expectBusy,
  heading,
  lead,
  listReads,
  MARKUP,
  nameReads,
  nameRow,
  nameRows,
  nameText,
  notices,
  open,
  openChoices,
  others,
  reopens,
  resolves,
  section,
  toggle,
  unauthenticated,
  writes,
} from "./support/queuePage";

const SHOWN = "/app/review?show=decided";

/** Resolved to an entity the model chose. */
const RESOLVED = byModel(
  712,
  "CobaltStrike.exe",
  { id: COBALT, name: "Cobalt Strike", kind: "tool" },
  {
    entity_kind: "tool",
    start_line: 21,
    end_line: 21,
    report: { id: 231, title: "Hypervisor ransomware, a year on" },
    reason: `The beacon the report describes. ${MARKUP}`,
  },
);
/** Rejected. */
const REJECTED = byModel(711, "the affiliate", null, { start_line: 31, end_line: 31, reason: "A role, not a name." });
/** Resolved to an entity the answer made, of the other software kind than the report gave the name. */
const MADE = byModel(
  710,
  "Ratel-Loader",
  { id: 66, name: "Ratel-Loader", kind: "malware" },
  { entity_kind: "tool", start_line: 60, end_line: 60, made: true, reason: "Described as a custom loader." },
);
const LISTED: Mention[] = [RESOLVED, REJECTED, MADE];

const older = (page: Parameters<typeof section>[0]) =>
  section(page, "decided").locator("button", { hasText: /^Show older decisions$/ });
const buttons = (row: ReturnType<typeof decidedRow>) => row.locator("button");

/** Answers both lists of names with what the test changes, and the count of those that wait. */
function serve(api: Api, state: { names: Mention[]; decided: Mention[] }) {
  api.answer("get", "/mentions", (call) => pageOfNames(ofDecided(call) ? state.decided : state.names, call));
  api.answer("get", "/counts", () => ({ ...COUNTS, unresolved_mentions: state.names.length }));
}

test("the filter 'Decided by a model': not part of 'All', its chip and its address, what it asks for, and the rows as the service lists them", async ({
  page,
  api,
}) => {
  await open(page, api, { decided: LISTED });
  // "All" shows nothing of it, and nothing is asked for it.
  await expect(chip(page, "All")).toHaveAttribute("aria-pressed", "true");
  await expect(section(page, "decided")).toBeHidden();
  await expect(page.locator("main section:visible h2")).toHaveCount(4);
  expect(decidedReads(api)).toEqual([]);
  // The chip: the last one, with no number.
  const filter = chip(page, "Decided by a model");
  await expect(chips(page).last()).toHaveText("Decided by a model");
  await expect(filter.locator("span")).toHaveCount(0);
  await expect(filter).toHaveAttribute("aria-pressed", "false");

  await filter.click();
  await expect(page).toHaveURL(/\/app\/review\?show=decided$/);
  await expect(filter).toHaveAttribute("aria-pressed", "true");
  await expect(filter).toHaveCSS("color", "rgb(242, 163, 58)");
  await expect(chip(page, "All")).toHaveAttribute("aria-pressed", "false");
  // Its section alone, with no number in its heading.
  await expect(page.locator("main section:visible h2")).toHaveText(["Decided by a model"]);
  await expect(heading(page, "decided")).toHaveText("Decided by a model");
  for (const id of ["drafts", "figures", "names", "failed"] as const) await expect(section(page, id)).toBeHidden();
  await expect(page.locator("#queue-decided + span")).toHaveText(
    'Names in published reports that a model\'s answer resolved or rejected. "Reopen" puts a name back to waiting and removes the link its decision made. From then on only an operator decides it. Newest first.',
  );
  // What waits is counted as before.
  await expect(lead(page)).toHaveText("18 items are waiting on you. Nothing here moves until you act. Oldest first.");
  await expect(chip(page, "Names to resolve")).toHaveText("Names to resolve 11");

  // What was asked: the names a model decided, whatever became of them.
  expect(decidedReads(api).map((call) => call.query)).toEqual([{ decided_by: ["model"], limit: ["11"] }]);
  expect(decidedReads(api)[0]!.query["status"]).toBeUndefined();
  expect(decidedReads(api)[0]!.key).toBe(TEST_KEY);
  expect(api.log().filter((line) => line.includes("decided_by"))).toEqual(["GET /mentions?decided_by=model&limit=11"]);

  // The rows, newest first: the name, its kind, where, and when it was decided.
  await expect(decidedRows(page)).toHaveCount(3);
  await expect(decidedRows(page).locator("div[tabindex]")).toHaveText([
    "CobaltStrike.exetoolHypervisor ransomware, a year on · L21 · decided 2026-11-12",
    "the affiliateactorRansomware affiliate playbook: hypervisor targeting · L31 · decided 2026-11-12",
    "Ratel-LoadertoolRansomware affiliate playbook: hypervisor targeting · L60 · decided 2026-11-12",
  ]);
  // What became of each, how sure the model was, and its reason.
  await expect(decidedRows(page).locator("> div:nth-child(2)")).toHaveText([
    `Model: resolved to Cobalt Strikesure"The beacon the report describes. ${MARKUP}"`,
    'Model: rejectedsure"A role, not a name."',
    'Model: new malware created, Ratel-Loadersure"Described as a custom loader."',
  ]);
  await expect(answerPart(decidedRow(page, "CobaltStrike.exe")).locator("> div").last()).toHaveText(
    `"The beacon the report describes. ${MARKUP}"`,
  );
  await expect(page.locator("main img, main b, main i, main strong")).toHaveCount(0);
  await expect(decidedRows(page).locator("a")).toHaveCount(0);
  // One button each, and it is no primary one.
  await expect(section(page, "decided").locator("button")).toHaveText(["Reopen", "Reopen", "Reopen"]);
  for (const row of await decidedRows(page).all()) await expect(acts(row)).toHaveText("Reopen");
  await expect(button(decidedRow(page, "the affiliate"), "Reopen")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(older(page)).toHaveCount(0);

  // Back is "All" again: the section is out of sight.
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect(chip(page, "All")).toHaveAttribute("aria-pressed", "true");
  await expect(section(page, "decided")).toBeHidden();
  await expect(page.locator("main section:visible h2")).toHaveText([
    "Text to confirm · 4",
    "Figures to select · 2",
    "Names to resolve · 11",
    "Failed · 1",
  ]);
  // Tab goes from the last filter of what waits to this one; Enter presses it.
  await chip(page, "Failed").focus();
  await page.keyboard.press("Tab");
  await expect(filter).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?show=decided$/);
  await expect(decidedRows(page)).toHaveCount(3);
  await chip(page, "All").click();
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect(section(page, "decided")).toBeHidden();
  expect(writes(api)).toEqual([]);
});

test("an address with the filter opens on it, and reads what waits as well; a list with nothing in it says so", async ({
  page,
  api,
}) => {
  await open(page, api, { address: SHOWN });
  await expect(chip(page, "Decided by a model")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("main section:visible h2")).toHaveText(["Decided by a model"]);
  await expect(section(page, "decided").locator("p")).toHaveText(["No name was decided by a model."]);
  await expect(decidedRows(page)).toHaveCount(0);
  await expect(section(page, "decided").locator("button")).toHaveCount(0);
  // Everything is read all the same: a change of the filter to what waits asks for nothing.
  expect(decidedReads(api).map((call) => call.query)).toEqual([{ decided_by: ["model"], limit: ["11"] }]);
  expect(nameReads(api).map((call) => call.query)).toEqual([{ status: ["unresolved"], limit: ["11"] }]);
  expect(listReads(api)).toHaveLength(3);
  expect(countReads(api)).toHaveLength(1);
  const asked = api.log().length;
  await chip(page, "Names to resolve").click();
  await expect(nameRows(page)).toHaveCount(10);
  await expect(section(page, "decided")).toBeHidden();
  expect(api.log()).toHaveLength(asked);
});

test("'Show older decisions' asks for ten more, and is gone when there are no more", async ({ page, api }) => {
  const all = decisions(800, 25);
  await open(page, api, { address: SHOWN, decided: all });
  await expect(decidedRows(page)).toHaveCount(10);
  await expect(decidedRows(page).first()).toContainText("Decision 800");
  await expect(decidedRows(page).last()).toContainText("Decision 791");
  await expect(older(page)).toHaveText("Show older decisions");
  await expect(older(page)).toHaveCSS("color", "rgb(242, 163, 58)");
  expect(decidedReads(api).map((call) => call.query)).toEqual([{ decided_by: ["model"], limit: ["11"] }]);

  // The answer is held: the rows shown stay, and the button is not offered for a list still read.
  const gate = held();
  api.answer("get", "/mentions", async (call) => {
    if (ofDecided(call)) await gate.promise;
    return pageOfNames(ofDecided(call) ? all : NAMES, call);
  });
  await older(page).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => decidedReads(api).length).toBe(2);
  expect(decidedReads(api)[1]!.query).toEqual({ decided_by: ["model"], limit: ["21"] });
  await expect(decidedRows(page)).toHaveCount(10);
  await expect(older(page)).toHaveCount(0);
  await expect(section(page, "decided")).toHaveAttribute("aria-busy", "true");
  gate.release();
  await expect(decidedRows(page)).toHaveCount(20);
  await expect(older(page)).toHaveText("Show older decisions");
  await older(page).click();
  await expect(decidedRows(page)).toHaveCount(25);
  await expect(older(page)).toHaveCount(0);
  expect(decidedReads(api)[2]!.query).toEqual({ decided_by: ["model"], limit: ["31"] });
  await expect(decidedRows(page).last()).toContainText("Decision 776");
  // The names that wait were not read again for it.
  expect(nameReads(api)).toHaveLength(1);
});

test("more decisions than one request holds are asked for page by page, with the ID to go on from", async ({
  page,
  api,
}) => {
  // 205 decisions: the first request cannot hold 201.
  const all = decisions(900, 205);
  await open(page, api, { address: SHOWN, decided: all });
  await expect(decidedRows(page)).toHaveCount(10);
  for (let press = 0; press < 19; press++) {
    await older(page).click();
    await expect(decidedRows(page)).toHaveCount(20 + press * 10);
  }
  await expect(decidedRows(page)).toHaveCount(200);
  await expect(older(page)).toHaveText("Show older decisions");
  // The read before this one: 201 decisions, in two requests.
  expect(
    decidedReads(api)
      .slice(-2)
      .map((call) => call.query),
  ).toEqual([
    { decided_by: ["model"], limit: ["200"] },
    { decided_by: ["model"], limit: ["1"], before: ["701"] },
  ]);
  await older(page).click();
  await expect(decidedRows(page)).toHaveCount(205);
  await expect(older(page)).toHaveCount(0);
  expect(
    decidedReads(api)
      .slice(-2)
      .map((call) => call.query),
  ).toEqual([
    { decided_by: ["model"], limit: ["200"] },
    { decided_by: ["model"], limit: ["11"], before: ["701"] },
  ]);
});

test("'Reopen' there, once: the request, and the row stays in its place as a name that waits, also under 'Names to resolve'; decided there, the request goes to that name", async ({
  page,
  api,
}) => {
  await open(page, api, { address: SHOWN, decided: LISTED });
  const state = { names: NAMES, decided: LISTED };
  serve(api, state);
  const row = decidedRow(page, "CobaltStrike.exe");
  // The name as it waits again: the stored answer was applied, and the entity is a candidate.
  const back = reopened(RESOLVED, { candidates: [candidate(COBALT, "tool", "Cobalt Strike")] });
  const gate = held();
  api.answer("post", "/mentions/{mention_id}/reopen", async () => {
    await gate.promise;
    // The service lists it under what waits, and no more under what a model decided.
    state.decided = LISTED.filter((one) => one.id !== RESOLVED.id);
    state.names = [back, ...NAMES];
    return back;
  });
  const reopen = button(row, "Reopen");
  await reopen.click();
  // Under way: no second request, by mouse or by keyboard; the other rows are not held up.
  await expectBusy(reopen);
  await reopen.click({ force: true });
  await reopen.dblclick({ force: true });
  await reopen.press("Enter");
  await expectBusy(button(decidedRow(page, "the affiliate"), "Reopen"), false);
  expect(reopens(api)).toHaveLength(1);
  gate.release();

  // The row is where it was, the first of three, and waits: when it was reopened, what
  // the model had decided, and no choice highlighted.
  await expect(buttons(row)).toHaveText(["Choose…"]);
  await expect(decidedRows(page)).toHaveCount(3);
  await expect(nameText(decidedRows(page).first())).toHaveText(
    "CobaltStrike.exetoolHypervisor ransomware, a year on · L21 · reopened 2026-11-13",
  );
  await expect(answerPart(row)).toHaveText(
    `A model had decided: is Cobalt Strikesure"The beacon the report describes. ${MARKUP}"`,
  );
  await expect(row.locator("img, strong")).toHaveCount(0);
  await expect(toggle(row)).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(toggle(row)).toBeFocused();
  await expect(decidedChip(row)).toHaveCount(0);
  // The request, whole.
  const call = reopens(api)[0]!;
  expect(call.params).toEqual({ mention_id: String(RESOLVED.id) });
  expect(call.body).toBeNull();
  expect(call.query).toEqual({});
  expect(call.key).toBe(TEST_KEY);
  expect(writes(api)).toEqual([`POST /mentions/${RESOLVED.id}/reopen`]);
  // Both lists and the numbers were read again. The service lists the name here no
  // more; the page keeps its row. The other rows are as they were.
  await expect.poll(() => decidedReads(api).length).toBe(2);
  await expect.poll(() => nameReads(api).length).toBe(2);
  await expect(chip(page, "Names to resolve")).toHaveText("Names to resolve 12");
  await expect(lead(page)).toContainText("19 items are waiting on you.");
  await expect(decidedRows(page)).toHaveCount(3);
  await expect(decidedRows(page).locator("div[tabindex] span:first-child")).toHaveText([
    "CobaltStrike.exe",
    "the affiliate",
    "Ratel-Loader",
  ]);
  await expect(buttons(decidedRow(page, "the affiliate"))).toHaveText(["Reopen"]);
  await expect(buttons(decidedRow(page, "Ratel-Loader"))).toHaveText(["Reopen"]);

  // It is under "Names to resolve" as well, as the service now lists it.
  await chip(page, "Names to resolve").click();
  const waiting = nameRow(page, "CobaltStrike.exe");
  await expect(nameRows(page).first()).toContainText("CobaltStrike.exe");
  await expect(nameText(waiting)).toHaveText(
    "CobaltStrike.exetoolHypervisor ransomware, a year on · L21 · reopened 2026-11-13",
  );
  await expect(waiting.locator("button")).toHaveText(["Choose…"]);
  await chip(page, "Decided by a model").click();
  await expect(decidedRows(page)).toHaveCount(3);
  await expect(buttons(row)).toHaveText(["Choose…"]);

  // Opened: its candidates, and every choice among the others.
  await openChoices(row);
  await expect(others(row).locator("> div").first()).toHaveText("Candidate: Cobalt Strike, a similar name.");
  await expect(buttons(row)).toHaveText([
    "Close",
    "Is Cobalt Strike",
    "New tool",
    "Pick existing…",
    "Reject",
    "Never a tool",
  ]);
  await expect(row.getByRole("checkbox", { name: 'Keep "CobaltStrike.exe" as an alias, for every report' })).toHaveCount(1);

  // Decided there: the request goes to that name, and the row has its chip, in its place.
  api.answer("post", "/mentions/{mention_id}/resolve", () => {
    state.names = NAMES;
    return decided(back, "resolved", { id: COBALT, name: "Cobalt Strike" });
  });
  await button(row, "Is Cobalt Strike").click();
  await expect(decidedChip(row)).toHaveText("resolved to Cobalt Strike");
  await expect(buttons(row)).toHaveText(["Reopen"]);
  await expect(others(row)).toHaveCount(0);
  expect(resolves(api).map((one) => [one.params["mention_id"], one.body])).toEqual([
    [String(RESOLVED.id), { action: "resolve", entity_id: COBALT }],
  ]);
  expect(writes(api)).toEqual([`POST /mentions/${RESOLVED.id}/reopen`, `POST /mentions/${RESOLVED.id}/resolve`]);
  await expect(decidedRows(page)).toHaveCount(3);
  await expect(decidedRows(page).first()).toContainText("CobaltStrike.exe");
  await expect(chip(page, "Names to resolve")).toHaveText("Names to resolve 11");
});

test("a reopen the service refuses there: its words beside the button, as text, and the row stays as the model decided it", async ({
  page,
  api,
}) => {
  await open(page, api, { address: SHOWN, decided: LISTED });
  const row = decidedRow(page, "CobaltStrike.exe");
  const kept = "An operator asserted the link this decision made. It is kept.";
  api.answer("post", "/mentions/{mention_id}/reopen", () => conflict(`${kept} ${MARKUP}`));
  await button(row, "Reopen").click();
  await expect(row.locator("[role=alert]")).toHaveText([`${kept} ${MARKUP}`]);
  await expect(acts(row).locator("[role=alert]")).toHaveCount(1);
  await expect(row.locator("img, strong")).toHaveCount(0);
  await expect(notices(page)).toHaveCount(0);
  await expect(buttons(row)).toHaveText(["Reopen"]);
  await expectBusy(button(row, "Reopen"), false);
  await expect(nameText(row)).toHaveText(
    "CobaltStrike.exetoolHypervisor ransomware, a year on · L21 · decided 2026-11-12",
  );
  await expect(answerPart(row)).toContainText("Model: resolved to Cobalt Strike");
  // The other rows say nothing of it.
  await expect(section(page, "decided").locator("[role=alert]")).toHaveCount(1);
  expect(reopens(api).map((call) => call.params)).toEqual([{ mention_id: String(RESOLVED.id) }]);
});

test("a reader's key in the queue's tab: the names a model decided are listed, and 'Reopen' is not offered", async ({
  page,
  api,
}) => {
  await open(page, api, { address: SHOWN, decided: LISTED });
  await expect(section(page, "decided").locator("button")).toHaveText(["Reopen", "Reopen", "Reopen"]);
  // The key is refused by a read, and a reader's key is entered in its place.
  api.answer("get", "/counts", unauthenticated);
  await setVisible(page, false);
  await setVisible(page, true);
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  serve(api, { names: NAMES, decided: LISTED });
  api.answer("get", "/keys/current", READER);
  await dialog.getByRole("textbox", { name: "API key" }).fill("ltdb_reader");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page.locator("main h1")).toHaveText("Review queue");
  await expect(page.locator("main [role=status]", { hasText: "This key cannot" })).toHaveText(
    "This key cannot decide anything here: an operator key is needed.",
  );
  // The list was read again with the reader's key, and is shown as it was.
  await expect.poll(() => decidedReads(api).at(-1)!.key).toBe("ltdb_reader");
  await expect(chip(page, "Decided by a model")).toHaveAttribute("aria-pressed", "true");
  await expect(decidedRows(page)).toHaveCount(3);
  await expect(decidedRows(page).locator("> div:nth-child(2)")).toHaveText([
    `Model: resolved to Cobalt Strikesure"The beacon the report describes. ${MARKUP}"`,
    'Model: rejectedsure"A role, not a name."',
    'Model: new malware created, Ratel-Loadersure"Described as a custom loader."',
  ]);
  for (const row of await decidedRows(page).all()) await expect(acts(row)).toHaveText("");
  await expect(section(page, "decided").locator("button")).toHaveCount(0);
  // Nothing that decides is a button in the sections out of sight either: "Show more" only shows.
  await expect(page.locator("main section button")).toHaveText(["Show 1 more name"]);
  expect(reopens(api)).toEqual([]);
  expect(writes(api)).toEqual([]);
});

test("the names a model decided are read under their own heading: the queue stays as it is meanwhile, and a name typed under 'Names to resolve' is kept", async ({
  page,
  api,
}) => {
  await open(page, api, { decided: LISTED });
  const row = nameRow(page, "Volt-Typhoon");
  await (await choice(row, "New actor")).click();
  const field = row.locator('form[aria-label="Confirm"] input[type="text"]');
  await field.fill("Volt Typhoon two");
  // The names a model decided are slow to come, the first time they are asked for.
  const gate = held();
  api.answer("get", "/mentions", async (call) => {
    if (!ofDecided(call)) return pageOfNames(NAMES, call);
    await gate.promise;
    return pageOfNames(LISTED, call);
  });
  await chip(page, "Decided by a model").click();
  await expect.poll(() => decidedReads(api).length).toBe(1);
  // Meanwhile: the page with its filters, and the section with no row yet.
  await expect(page.locator("main h1")).toHaveText("Review queue");
  await expect(chips(page)).toHaveCount(6);
  await expect(heading(page, "decided")).toHaveText("Decided by a model");
  await expect(decidedRows(page)).toHaveCount(0);
  await expect(section(page, "decided")).not.toContainText("No name was decided by a model.");
  gate.release();
  await expect(decidedRows(page)).toHaveCount(3);
  // The form under the other filter is as it was left.
  await chip(page, "Names to resolve").click();
  await expect(field).toHaveValue("Volt Typhoon two");
  expect(writes(api)).toEqual([]);
});

test("a name reopened there and decided under 'Names to resolve' is decided in both lists: its chip there too, and no choice left to send it again", async ({
  page,
  api,
}) => {
  await open(page, api, { address: SHOWN, decided: LISTED });
  const state = { names: NAMES, decided: LISTED };
  serve(api, state);
  const back = reopened(RESOLVED);
  api.answer("post", "/mentions/{mention_id}/reopen", () => {
    state.decided = LISTED.filter((one) => one.id !== RESOLVED.id);
    state.names = [back, ...NAMES];
    return back;
  });
  const there = decidedRow(page, "CobaltStrike.exe");
  await button(there, "Reopen").click();
  await expect(buttons(there)).toHaveText(["Choose…"]);

  // Decided among the names that wait.
  await chip(page, "Names to resolve").click();
  const waiting = nameRow(page, "CobaltStrike.exe");
  api.answer("post", "/mentions/{mention_id}/resolve", () => {
    state.names = NAMES;
    return decided(back, "rejected");
  });
  await (await choice(waiting, "Reject")).click();
  await expect(waiting.locator("button")).toHaveText(["Reopen"]);
  await expect(waiting).toContainText("rejected");

  // Under "Decided by a model" it is decided as well.
  await chip(page, "Decided by a model").click();
  await expect(decidedChip(there)).toHaveText("rejected");
  await expect(buttons(there)).toHaveText(["Reopen"]);
  await expect(decidedRows(page)).toHaveCount(3);
  expect(resolves(api)).toHaveLength(1);

  // Reopened there again, it waits in both.
  await button(there, "Reopen").click();
  await expect(buttons(there)).toHaveText(["Choose…"]);
  await chip(page, "Names to resolve").click();
  await expect(waiting.locator("button")).toHaveText(["Choose…"]);
  expect(writes(api)).toEqual([
    `POST /mentions/${RESOLVED.id}/reopen`,
    `POST /mentions/${RESOLVED.id}/resolve`,
    `POST /mentions/${RESOLVED.id}/reopen`,
  ]);
});

test("a name reopened there whose new entity's name is taken: the service's words under the field, and the form stays to send another name", async ({
  page,
  api,
}) => {
  await open(page, api, { address: SHOWN, decided: LISTED });
  const state = { names: NAMES, decided: LISTED };
  serve(api, state);
  const back = reopened(RESOLVED);
  api.answer("post", "/mentions/{mention_id}/reopen", () => {
    state.decided = LISTED.filter((one) => one.id !== RESOLVED.id);
    state.names = [back, ...NAMES];
    return back;
  });
  const row = decidedRow(page, "CobaltStrike.exe");
  await button(row, "Reopen").click();
  await (await choice(row, "New tool")).click();
  const field = row.locator('form[aria-label="Confirm"] input[type="text"]');
  const clash = "A tool with that name or alias exists. Resolve the mention to it instead.";
  api.answer("post", "/mentions/{mention_id}/resolve", () => conflict(clash, "body.name"));
  await field.fill("Cobalt Strike");
  await button(row, "Create tool").click();
  await expect(row.locator('form[aria-label="Confirm"]').getByRole("alert")).toHaveText([clash]);
  // Both lists are read again after a conflict; the name still waits, and can be sent.
  await expect.poll(() => nameReads(api).length).toBeGreaterThanOrEqual(3);
  await expect(button(row, "Create tool")).toBeVisible();
  await expect(field).toHaveValue("Cobalt Strike");
  api.answer("post", "/mentions/{mention_id}/resolve", () => {
    state.names = NAMES;
    return decided(back, "resolved", { id: 67, name: "Cobalt Strike beacon", kind: "tool" });
  });
  await field.fill("Cobalt Strike beacon");
  await button(row, "Create tool").click();
  await expect(decidedChip(row)).toHaveText("new tool created");
  expect(resolves(api).map((one) => one.body)).toEqual([
    { action: "create", name: "Cobalt Strike" },
    { action: "create", name: "Cobalt Strike beacon" },
  ]);
});

test("a name reopened there and decided there is decided among the names that wait as well, also while their read is under way", async ({
  page,
  api,
}) => {
  await open(page, api, { address: SHOWN, decided: LISTED });
  const state = { names: NAMES, decided: LISTED };
  serve(api, state);
  const back = reopened(RESOLVED);
  api.answer("post", "/mentions/{mention_id}/reopen", () => {
    state.decided = LISTED.filter((one) => one.id !== RESOLVED.id);
    state.names = [back, ...NAMES];
    return back;
  });
  const there = decidedRow(page, "CobaltStrike.exe");
  await button(there, "Reopen").click();
  await expect(buttons(there)).toHaveText(["Choose…"]);
  await expect.poll(() => nameReads(api).length).toBe(2);

  // The names that wait are slow to be read again after the decision.
  const gate = held();
  api.answer("get", "/mentions", async (call) => {
    if (ofDecided(call)) return pageOfNames(state.decided, call);
    await gate.promise;
    return pageOfNames(state.names, call);
  });
  api.answer("post", "/mentions/{mention_id}/resolve", () => {
    state.names = NAMES;
    return decided(back, "rejected");
  });
  await (await choice(there, "Reject")).click();
  await expect(decidedChip(there)).toHaveText("rejected");
  await chip(page, "Names to resolve").click();
  const waiting = nameRow(page, "CobaltStrike.exe");
  await expect(waiting.locator("button")).toHaveText(["Reopen"]);
  gate.release();
  await expect.poll(() => nameReads(api).length).toBe(3);
  await expect(waiting.locator("button")).toHaveText(["Reopen"]);
  await expect(waiting).toContainText("rejected");
  expect(resolves(api)).toHaveLength(1);
});
