// "Names to resolve" on the review queue, /app/review (the canvas's
// ReviewQueue artboard and its draft ReviewQueueNames): the names as the
// service lists them, what a model answered about one, each way of
// deciding one with its request, "Reopen", the refusals in their places,
// the list read again under an open form, and "Show more". The names a
// model decided are in queue.decided.spec.ts.
import type { Page } from "@playwright/test";
import { READER } from "./data/keys";
import {
  answerQueue,
  candidate,
  COBALT,
  COUNTS,
  decided,
  DRAWN,
  FOUND,
  mention,
  MORE,
  NAMES,
  names,
  pageOfNames,
  RATEL_LOADER,
  reopened,
  suggestion,
  VOLT,
  type Mention,
} from "./data/queue";
import { answerReports, type Counts } from "./data/reports";
import { expect, held, keyDialog, noAnswer, setVisible, signIn, storedKey, test, TEST_KEY } from "./fixtures";
import type { Api } from "./support/api";
import {
  acts,
  ADDRESS,
  answerPart,
  broken,
  button,
  choice,
  conflict,
  countReads,
  decidedChip,
  down,
  expectBusy,
  forbidden,
  group,
  heading,
  invalid,
  lead,
  limited,
  MARKUP,
  more,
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
  toggle,
  unauthenticated,
  until,
  writes,
} from "./support/queuePage";

const [VOLT_TYPHOON, COBALTSTRIKE, CLUSTER_AMBER, AFFILIATE] = DRAWN as [Mention, Mention, Mention, Mention];

/** Answers the names with a list the test changes, and the count that goes with it. */
function serve(api: Api, state: { rows: Mention[]; counts?: Counts }) {
  api.answer("get", "/mentions", (call) => pageOfNames(state.rows, call));
  api.answer("get", "/counts", () => state.counts ?? { ...COUNTS, unresolved_mentions: state.rows.length });
}

/** Answers "Pick existing…" as the service does: by kind and by the text typed. */
function answerEntities(api: Api) {
  api.answer("get", "/entities", (call) => {
    const kind = call.query["kind"]?.[0];
    const q = (call.query["q"]?.[0] ?? "").toLowerCase();
    return FOUND.filter(
      (one) =>
        one.kind === kind &&
        (one.name.toLowerCase().includes(q) || (one.matched_alias ?? "").toLowerCase().includes(q)),
    );
  });
}

const chipOf = decidedChip;
const confirm = (row: ReturnType<typeof nameRow>) => row.locator('form[aria-label="Confirm"]');
const nameField = (row: ReturnType<typeof nameRow>) => confirm(row).locator('input[type="text"]');
const find = (row: ReturnType<typeof nameRow>) => row.locator("input[role=combobox]");
const options = (page: Page) => page.getByRole("option");
const buttons = (row: ReturnType<typeof nameRow>) => row.locator("button");
/** What a model said of a name, and the small pill that says how sure it was. */
const said = (row: ReturnType<typeof nameRow>) => answerPart(row).locator("> div:first-child > span").first();
const pill = (row: ReturnType<typeof nameRow>) => answerPart(row).locator("> div:first-child > span").nth(1);
/** The sentence under the two ways of saying a name is no entity. */
const neverNote = (row: ReturnType<typeof nameRow>) => group(row, "It is not an entity").locator("> div").last();

const ANYDESK = 53;
/** Names a model was asked about, one for each decision it can give, newest first. */
const ASKED_CANDIDATE = mention(614, "CobaltStrike", {
  entity_kind: "tool",
  start_line: 88,
  end_line: 88,
  candidates: [candidate(COBALT, "tool", "Cobalt Strike")],
  // The entity it chose is the name's candidate.
  suggestion: suggestion("existing", {
    kind: "tool",
    entity: { id: COBALT, name: "Cobalt Strike" },
    reason: `The report describes its beacon. ${MARKUP}`,
  }),
});
const ASKED_OTHER = mention(613, "AnyDesk.exe", {
  entity_kind: "tool",
  start_line: 52,
  end_line: 52,
  // The entity it chose is none the queue lists as a candidate.
  suggestion: suggestion("existing", {
    kind: "tool",
    entity: { id: ANYDESK, name: "AnyDesk" },
    confidence: "low",
    reason: "The file name of the remote access tool.",
  }),
});
const ASKED_MALWARE = mention(612, "Ratel-Loader", {
  entity_kind: "tool",
  start_line: 60,
  end_line: 60,
  // A name the report took as a tool's, and the model takes for malware.
  suggestion: suggestion("new", { kind: "malware", confidence: "low", reason: "Described as a custom loader." }),
});
const ASKED_NONE = mention(611, "the affiliate", {
  start_line: 31,
  end_line: 31,
  suggestion: suggestion("not_an_entity", { kind: "actor", reason: "A role, not a name." }),
});
const ASKED = { names: [ASKED_CANDIDATE, ASKED_OTHER, ASKED_MALWARE, ASKED_NONE], counts: { ...COUNTS, unresolved_mentions: 4 } };

test("the names as the service lists them: the name as written, its kind, where, its candidates, and the choices in order", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(heading(page, "names")).toHaveText("Names to resolve · 11");
  await expect(page.locator("#queue-names + span")).toHaveText(
    "Names that no alias settled and no model's answer decided. Take a suggestion with its button, or open the other choices. A decision can be reopened on its row. Newest first.",
  );
  // Ten at first, newest first.
  await expect(nameRows(page)).toHaveCount(10);
  await expect(nameRows(page).locator("div[tabindex]")).toHaveText([
    "Volt-TyphoonactorEdge device persistence in telecom networks · L14",
    "CobaltStriketoolRansomware affiliate playbook: hypervisor targeting · L88",
    "Cluster AmberactorRansomware affiliate playbook: hypervisor targeting · L9",
    "the affiliateactorRansomware affiliate playbook: hypervisor targeting · L31",
    "Storm 0501actorRansomware affiliate playbook: hypervisor targeting · L40–41",
    "BruteRateltoolRansomware affiliate playbook: hypervisor targeting · L52",
    "AnyDesktoolRansomware affiliate playbook: hypervisor targeting · F3",
    "Black BastamalwareRansomware affiliate playbook: hypervisor targeting · L60",
    "UNC3944actorRansomware affiliate playbook: hypervisor targeting · L61",
    "the operatorsactorRansomware affiliate playbook: hypervisor targeting · L70",
  ]);
  // No model was asked about these names: the middle of each row has its candidates.
  await expect(nameRows(page).locator("> div:nth-child(2)")).toHaveText([
    "Candidate: Volt Typhoon, the same name but for punctuation.",
    "Candidate: Cobalt Strike, the same name but for spacing.",
    "No candidates.",
    "No candidates.",
    "No candidates.",
    "No candidates.",
    "No candidates.",
    "No candidates.",
    "No candidates.",
    "No candidates.",
  ]);
  const volt = nameRow(page, "Volt-Typhoon");
  const cobalt = nameRow(page, "CobaltStrike");
  const amber = nameRow(page, "Cluster Amber");
  const basta = nameRow(page, "Black Basta");
  // On the row itself: the first candidate of the name's kind, and the button that opens
  // the other choices; with no candidate, that button alone.
  await expect(buttons(volt)).toHaveText(["Is Volt Typhoon", "Other…"]);
  await expect(buttons(cobalt)).toHaveText(["Is Cobalt Strike", "Other…"]);
  await expect(buttons(amber)).toHaveText(["Choose…"]);
  await expect(buttons(basta)).toHaveText(["Choose…"]);
  // The candidate is the primary one; the button beside it is not, and neither is one that stands alone.
  const first = button(volt, "Is Volt Typhoon");
  await expect(first).toHaveCSS("background-color", "rgb(242, 163, 58)");
  await expect(first).toHaveCSS("color", "rgb(20, 16, 10)");
  await expect(toggle(volt)).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(toggle(amber)).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  // Opened, the other choices in order: new, pick, reject, never.
  await openChoices(volt);
  await expect(buttons(volt)).toHaveText([
    "Is Volt Typhoon",
    "Close",
    "New actor",
    "Pick existing…",
    "Reject",
    "Never an actor",
  ]);
  await openChoices(cobalt);
  await expect(buttons(cobalt)).toHaveText([
    "Is Cobalt Strike",
    "Close",
    "New tool",
    "Pick existing…",
    "Reject",
    "Never a tool",
  ]);
  await openChoices(amber);
  await expect(buttons(amber)).toHaveText(["Close", "New actor", "Pick existing…", "Reject", "Never an actor"]);
  await openChoices(basta);
  await expect(buttons(basta)).toHaveText(["Close", "New malware", "Pick existing…", "Reject", "Never malware"]);
  // None of the other choices is a primary one, with a candidate on the row or without.
  await expect(button(volt, "New actor")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(button(amber, "New actor")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  // Nothing in a row is a link: a name is decided here.
  await expect(nameRows(page).getByRole("link")).toHaveCount(0);
  await expect(more(page)).toHaveText("Show 1 more name");
  expect(writes(api)).toEqual([]);
});

test("names with markup, a candidate under another kind, and one cited to nothing, are shown as text", async ({
  page,
  api,
}) => {
  await open(page, api, {
    counts: { ...COUNTS, unresolved_mentions: 3 },
    names: [
      mention(603, MARKUP, {
        report: { id: 4, title: "<b>Title</b> with markup" },
        candidates: [candidate(9, "actor", "<i>Actor</i>", { matched_alias: "[alias](javascript:alert(1))" })],
      }),
      mention(602, "Mimikatz", {
        entity_kind: "malware",
        report: { id: 1, title: null },
        start_line: null,
        end_line: null,
        candidates: [candidate(36, "tool", "Mimikatz", { reason: "other_kind" })],
      }),
      mention(601, "Cobalt-Strike", {
        entity_kind: "malware",
        candidates: [
          candidate(35, "malware", "Cobalt Strike"),
          candidate(52, "malware", "Cobalt Strike Beacon", { matched_alias: "CobaltStrike" }),
          // A tool that has the name but for its spacing: similar, and of another kind.
          candidate(50, "tool", "Cobalt Strike", { matched_alias: "CobaltStrike" }),
        ],
      }),
    ],
  });
  await expect(nameRows(page).locator("div[tabindex]")).toHaveText([
    `${MARKUP}actor<b>Title</b> with markup · L9`,
    "MimikatzmalwareReport 1",
    "Cobalt-StrikemalwareRansomware affiliate playbook: hypervisor targeting · L9",
  ]);
  await expect(nameRows(page).locator("> div:nth-child(2)")).toHaveText([
    'Candidate: <i>Actor</i> (alias "[alias](javascript:alert(1))"), a similar name.',
    "Candidate: Mimikatz, a tool with the same name.",
    'Candidates: Cobalt Strike, the same name but for punctuation; Cobalt Strike Beacon (alias "CobaltStrike"), the same name but for spacing and punctuation; Cobalt Strike (alias "CobaltStrike"), a tool with the same name but for spacing and punctuation.',
  ]);
  await expect(page.locator("main img, main b, main i, main strong")).toHaveCount(0);
  await expect(nameRows(page).locator("a")).toHaveCount(0);
  // A tool can be what a name taken as malware is, and "Is …" says that it
  // is a tool: a family and a tool may have the same name.
  await expect(buttons(nameRows(page).nth(1))).toHaveText(["Is Mimikatz, a tool", "Other…"]);
  await openChoices(nameRows(page).nth(1));
  await expect(buttons(nameRows(page).nth(1))).toHaveText([
    "Is Mimikatz, a tool",
    "Close",
    "New malware",
    "Pick existing…",
    "Reject",
    "Never malware",
  ]);
  // The first candidate is on the row; the others are the first of the other choices.
  await expect(buttons(nameRows(page).nth(2))).toHaveText(["Is Cobalt Strike", "Other…"]);
  await openChoices(nameRows(page).nth(2));
  await expect(buttons(nameRows(page).nth(2))).toHaveText([
    "Is Cobalt Strike",
    "Close",
    "Is Cobalt Strike Beacon",
    "Is Cobalt Strike, a tool",
    "New malware",
    "Pick existing…",
    "Reject",
    "Never malware",
  ]);
  await expect(buttons(nameRows(page).first())).toHaveText(["Is <i>Actor</i>", "Other…"]);
  await openChoices(nameRows(page).first());
  await expect(buttons(nameRows(page).first())).toHaveText([
    "Is <i>Actor</i>",
    "Close",
    "New actor",
    "Pick existing…",
    "Reject",
    "Never an actor",
  ]);
  await expect(page.locator("main img, main b, main i, main strong")).toHaveCount(0);
  await expect(more(page)).toHaveCount(0);
});

test("'Is …' resolves the name to its candidate, once: the request, the green chip, and the queue read again", async ({
  page,
  api,
}) => {
  await open(page, api);
  const row = nameRow(page, "Volt-Typhoon");
  const state = { rows: NAMES };
  serve(api, state);
  const gate = held();
  api.answer("post", "/mentions/{mention_id}/resolve", async () => {
    await gate.promise;
    state.rows = NAMES.filter((one) => one.id !== VOLT_TYPHOON.id);
    return decided(VOLT_TYPHOON, "resolved", { id: VOLT, name: "Volt Typhoon" });
  });
  // The other choices are open, so that every way of deciding the name is at hand.
  await openChoices(row);
  await button(row, "Is Volt Typhoon").click();
  // Under way: none of the row's buttons sends another, by mouse or by keyboard.
  await expectBusy(button(row, "Is Volt Typhoon"));
  await expectBusy(button(row, "Reject"));
  await button(row, "Is Volt Typhoon").click({ force: true });
  await button(row, "Is Volt Typhoon").dblclick({ force: true });
  await button(row, "Reject").click({ force: true });
  await button(row, "Is Volt Typhoon").press("Enter");
  // The other rows are not held up by it.
  await expectBusy(button(nameRow(page, "CobaltStrike"), "Is Cobalt Strike"), false);
  expect(resolves(api)).toHaveLength(1);
  gate.release();

  await expect(chipOf(row)).toHaveText("resolved to Volt Typhoon");
  await expect(chipOf(row)).toHaveCSS("background-color", "rgb(18, 48, 31)");
  await expect(chipOf(row)).toHaveCSS("color", "rgb(127, 214, 168)");
  // The choices are gone, with the other choices that were open; the decision can be reopened.
  await expect(buttons(row)).toHaveText(["Reopen"]);
  await expect(row.locator("[role=group]")).toHaveCount(0);
  // The request, whole.
  const call = resolves(api)[0]!;
  expect(call.params).toEqual({ mention_id: String(VOLT_TYPHOON.id) });
  expect(call.body).toEqual({ action: "resolve", entity_id: VOLT });
  expect(call.query).toEqual({});
  expect(call.key).toBe(TEST_KEY);
  expect(writes(api)).toEqual([`POST /mentions/${VOLT_TYPHOON.id}/resolve`]);
  // The names and the numbers were read again; the decided name stays in its place.
  await expect.poll(() => nameReads(api).length).toBe(2);
  await expect.poll(() => countReads(api).length).toBe(2);
  await expect(heading(page, "names")).toHaveText("Names to resolve · 10");
  await expect(lead(page)).toContainText("17 items are waiting on you.");
  await expect(nameRows(page)).toHaveCount(11);
  await expect(nameRows(page).first()).toContainText("Volt-Typhoon");
  await expect(nameRows(page).first()).toContainText("resolved to Volt Typhoon");
  await expect(more(page)).toHaveCount(0);
});

test("the tick box is off; ticked, 'Is …' also keeps the name as an alias, and the chip counts the same name elsewhere", async ({
  page,
  api,
}) => {
  await open(page, api);
  const row = nameRow(page, "Volt-Typhoon");
  const state = { rows: NAMES };
  serve(api, state);
  api.answer("post", "/mentions/{mention_id}/resolve", () => {
    state.rows = NAMES.filter((one) => one.id !== VOLT_TYPHOON.id);
    return decided(VOLT_TYPHOON, "resolved", { id: VOLT, name: "Volt Typhoon" }, 2);
  });
  // The tick box is among the other choices, with the ways of saying the name is an entity.
  await openChoices(row);
  const box = group(row, "It is an entity").getByRole("checkbox", {
    name: 'Keep "Volt-Typhoon" as an alias, for every report',
  });
  await expect(box).not.toBeChecked();
  // A name with no candidate of its kind has no entity to keep it for.
  const amber = nameRow(page, "Cluster Amber");
  await openChoices(amber);
  await expect(group(amber, "It is an entity")).toBeVisible();
  await expect(amber.getByRole("checkbox")).toHaveCount(0);
  await box.check();
  await button(row, "Is Volt Typhoon").click();

  await expect(chipOf(row)).toHaveText("resolved to Volt Typhoon, and 2 more of the same name");
  expect(resolves(api).map((call) => call.body)).toEqual([
    { action: "resolve", entity_id: VOLT, remember: true },
  ]);
  await expect(row.getByRole("checkbox")).toHaveCount(0);
});

test("'Reject' by keyboard, and a second name decided while the first is under way: one request each", async ({
  page,
  api,
}) => {
  await open(page, api);
  const affiliate = nameRow(page, "the affiliate");
  const cobalt = nameRow(page, "CobaltStrike");
  const gate = held();
  api.answer("post", "/mentions/{mention_id}/resolve", async (call) => {
    if (call.params["mention_id"] === String(AFFILIATE.id)) {
      await gate.promise;
      return decided(AFFILIATE, "rejected");
    }
    return decided(COBALTSTRIKE, "resolved", { id: COBALT, name: "Cobalt Strike" });
  });
  await openChoices(affiliate);
  await button(affiliate, "Reject").focus();
  await page.keyboard.press("Enter");
  await expectBusy(button(affiliate, "Reject"));
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  // Another name meanwhile, with Space.
  await button(cobalt, "Is Cobalt Strike").focus();
  await page.keyboard.press("Space");
  await expect(chipOf(cobalt)).toHaveText("resolved to Cobalt Strike");
  // The button that was pressed is gone: the focus is on "Reopen", which took its place.
  await expect(button(cobalt, "Reopen")).toBeFocused();
  await expect(chipOf(affiliate)).toHaveCount(0);
  gate.release();
  await expect(chipOf(affiliate)).toHaveText("rejected");
  expect(resolves(api).map((call) => [call.params["mention_id"], call.body])).toEqual([
    [String(AFFILIATE.id), { action: "reject" }],
    [String(COBALTSTRIKE.id), { action: "resolve", entity_id: COBALT }],
  ]);
});

test("'New actor' asks first: the name as written in its field, 'Back' and Escape leave it, and 'Create actor' sends the choice alone", async ({
  page,
  api,
}) => {
  await open(page, api);
  const row = nameRow(page, "Cluster Amber");
  await openChoices(row);
  const opener = button(row, "New actor");
  await opener.click();
  const form = confirm(row);
  await expect(form).toBeVisible();
  await expect(form).toHaveAttribute("role", "group");
  // The form is where the other choices were, under the row.
  await expect(others(row).locator("> form")).toHaveCount(1);
  await expect(row.locator('[role=group]:not(form)')).toHaveCount(0);
  await expect(form.locator("span").first()).toHaveText(
    'Create a new actor? Whatever name you give it, "Cluster Amber" is kept as an alias.',
  );
  await expect(form.locator("label")).toHaveText("Name");
  await expect(nameField(row)).toHaveValue("Cluster Amber");
  await expect(nameField(row)).toBeFocused();
  await expect(buttons(row)).toHaveText(["Close", "Create actor", "Back"]);
  await expect(button(row, "Create actor")).toHaveCSS("background-color", "rgb(242, 163, 58)");
  // The other names keep their choices.
  await expect(buttons(nameRow(page, "the affiliate"))).toHaveText(["Choose…"]);

  // "Back": the choices again, the focus on the button that opened the form, and nothing sent.
  await button(row, "Back").click();
  await expect(form).toHaveCount(0);
  await expect(buttons(row)).toHaveText(["Close", "New actor", "Pick existing…", "Reject", "Never an actor"]);
  await expect(opener).toBeFocused();
  // Escape does the same; what was typed is dropped.
  await page.keyboard.press("Enter");
  await nameField(row).fill("Something else");
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
  await expect(opener).toBeFocused();
  await opener.click();
  await expect(nameField(row)).toHaveValue("Cluster Amber");
  expect(writes(api)).toEqual([]);

  // "Create actor", by Enter in the field, twice in a row and a press: one request.
  const gate = held();
  api.answer("post", "/mentions/{mention_id}/resolve", async () => {
    await gate.promise;
    return decided(CLUSTER_AMBER, "resolved", { id: 61, name: "Cluster Amber" });
  });
  await nameField(row).press("Enter");
  await expectBusy(button(row, "Create actor"));
  await nameField(row).press("Enter");
  await button(row, "Create actor").click({ force: true });
  expect(resolves(api)).toHaveLength(1);
  gate.release();
  await expect(chipOf(row)).toHaveText("new actor created");
  await expect(form).toHaveCount(0);
  // The written form is the name: none is sent, and no entity either.
  expect(resolves(api)[0]!.params).toEqual({ mention_id: String(CLUSTER_AMBER.id) });
  expect(resolves(api)[0]!.body).toEqual({ action: "create" });
});

test("a new entity under another name: the name typed is sent; an empty one is refused under the field", async ({
  page,
  api,
}) => {
  await open(page, api);
  const row = nameRow(page, "CobaltStrike");
  await (await choice(row, "New tool")).click();
  const form = confirm(row);
  await expect(form.locator("span").first()).toHaveText(
    'Create a new tool? Whatever name you give it, "CobaltStrike" is kept as an alias.',
  );
  // The candidate's button is out of the way while the form is open.
  await expect(buttons(row)).toHaveText(["Close", "Create tool", "Back"]);

  await nameField(row).fill("   ");
  await button(row, "Create tool").click();
  const refusal = form.getByRole("alert");
  await expect(refusal).toHaveText("Give the new tool a name.");
  await expect(nameField(row)).toHaveAttribute("aria-invalid", "true");
  expect(await nameField(row).getAttribute("aria-describedby")).toBe(await refusal.getAttribute("id"));
  await nameField(row).fill("C");
  await expect(refusal).toHaveCount(0);
  expect(writes(api)).toEqual([]);

  api.answer("post", "/mentions/{mention_id}/resolve", () =>
    decided(COBALTSTRIKE, "resolved", { id: 62, name: "Cobalt Strike 4" }),
  );
  await nameField(row).fill("  Cobalt Strike 4 ");
  await button(row, "Create tool").click();
  await expect(chipOf(row)).toHaveText("new tool created");
  expect(resolves(api)[0]!.params).toEqual({ mention_id: String(COBALTSTRIKE.id) });
  expect(resolves(api)[0]!.body).toEqual({ action: "create", name: "Cobalt Strike 4" });
});

test("a name that is taken: the service's words under the Name field, as text, and the form stays for another name", async ({
  page,
  api,
}) => {
  await open(page, api);
  const row = nameRow(page, "Volt-Typhoon");
  await (await choice(row, "New actor")).click();
  const clash = `An actor with that name or alias exists. Resolve the mention to it instead. ${MARKUP}`;
  api.answer("post", "/mentions/{mention_id}/resolve", () => conflict(clash, "body.name"));
  await nameField(row).fill("Volt Typhoon");
  await button(row, "Create actor").click();
  const form = confirm(row);
  const refusal = form.getByRole("alert");
  await expect(refusal).toHaveText([clash]);
  await expect(row.locator("img, strong")).toHaveCount(0);
  await expect(nameField(row)).toHaveAttribute("aria-invalid", "true");
  await expect(nameField(row)).toHaveCSS("border-color", "rgb(255, 154, 143)");
  expect(await nameField(row).getAttribute("aria-describedby")).toBe(await refusal.getAttribute("id"));
  // The message stands under the field, on a line of its own, not beside the buttons.
  const field = (await nameField(row).boundingBox())!;
  const said = (await refusal.boundingBox())!;
  expect(said.y).toBeGreaterThanOrEqual(field.y + field.height);
  await expect(nameField(row)).toHaveValue("Volt Typhoon");
  await expectBusy(button(row, "Create actor"), false);
  expect(resolves(api)[0]!.body).toEqual({ action: "create", name: "Volt Typhoon" });
  // The page is read again after a conflict; the form and what was typed stay.
  await expect.poll(() => nameReads(api).length).toBe(2);
  await expect(nameField(row)).toHaveValue("Volt Typhoon");
  await expect(refusal).toHaveText([clash]);

  // Typing takes the refusal off, and another name is taken.
  await nameField(row).fill("Volt Typhoon East");
  await expect(refusal).toHaveCount(0);
  api.answer("post", "/mentions/{mention_id}/resolve", () =>
    decided(VOLT_TYPHOON, "resolved", { id: 63, name: "Volt Typhoon East" }),
  );
  await nameField(row).press("Enter");
  await expect(chipOf(row)).toHaveText("new actor created");
  expect(resolves(api).map((call) => call.body)).toEqual([
    { action: "create", name: "Volt Typhoon" },
    { action: "create", name: "Volt Typhoon East" },
  ]);
});

test("'Pick existing…' finds an entity of the name's kind as it is typed, and a choice resolves the name to it", async ({
  page,
  api,
}) => {
  await open(page, api);
  answerEntities(api);
  const row = nameRow(page, "the affiliate");
  await openChoices(row);
  const opener = button(row, "Pick existing…");
  await opener.focus();
  await page.keyboard.press("Enter");
  const field = find(row);
  await expect(field).toBeFocused();
  // The field is where the other choices were, under the row.
  await expect(others(row).locator("input[role=combobox]")).toHaveCount(1);
  await expect(row.locator("label[for]")).toHaveText("Find an existing actor by name or alias");
  await expect(buttons(row)).toHaveText(["Close", "Back"]);
  expect(api.calls("get", "/entities")).toHaveLength(0);

  // Found by an alias: the entity's name, its kind, its ATT&CK ID and the alias.
  await field.pressSequentially("octo");
  await expect(options(page)).toHaveText(['Scattered Spideractor · G1015 · alias "Octo Tempest"']);
  const asked = api.calls("get", "/entities").at(-1)!;
  expect(asked.query).toEqual({ kind: ["actor"], q: ["octo"], limit: ["20"] });
  // By a part of a name: an operator's entity too. Nothing of another kind.
  await field.fill("s");
  await expect(options(page)).toHaveText([
    'Scattered Spideractor · G1015 · alias "Octo Tempest"',
    "Storm-0501actor · operator entity",
  ]);
  expect(resolves(api)).toHaveLength(0);

  // Escape closes the list first, and the form second, with the focus back on its button
  // among the other choices.
  await page.keyboard.press("Escape");
  await expect(options(page)).toHaveCount(0);
  await expect(field).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(field).toHaveCount(0);
  await expect(buttons(row)).toHaveText(["Close", "New actor", "Pick existing…", "Reject", "Never an actor"]);
  await expect(opener).toBeFocused();

  // Chosen with the keyboard: the name is resolved to it, at once and once.
  api.answer("post", "/mentions/{mention_id}/resolve", () =>
    decided(AFFILIATE, "resolved", { id: 47, name: "Storm-0501" }),
  );
  await page.keyboard.press("Space");
  await find(row).pressSequentially("storm");
  await expect(options(page)).toHaveText(["Storm-0501actor · operator entity"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(chipOf(row)).toHaveText("resolved to Storm-0501");
  await expect(find(row)).toHaveCount(0);
  expect(resolves(api)).toHaveLength(1);
  expect(resolves(api)[0]!.params).toEqual({ mention_id: String(AFFILIATE.id) });
  expect(resolves(api)[0]!.body).toEqual({ action: "resolve", entity_id: 47 });
  for (const call of api.calls("get", "/entities")) {
    expect(call.query["kind"]).toEqual(["actor"]);
    expect(call.query["limit"]).toEqual(["20"]);
  }
});

test("'Pick existing…' with the mouse, for a tool; 'Back' leaves it; nothing found and a failed search say so", async ({
  page,
  api,
}) => {
  await open(page, api);
  answerEntities(api);
  const row = nameRow(page, "BruteRatel");
  await (await choice(row, "Pick existing…")).click();
  await expect(row.locator("label[for]")).toHaveText("Find an existing tool or malware by name or alias");
  await find(row).fill("zzz");
  await expect(page.getByRole("listbox").locator("..")).toContainText('Nothing found for "zzz".');
  api.answer("get", "/entities", down);
  await find(row).fill("brute");
  await expect(page.getByRole("listbox").locator("..")).toContainText("The tools and malware could not be read. Try again.");
  answerEntities(api);
  await find(row).fill("ratel");
  // The name's own kind first, then what the other software kind has.
  await expect(options(page)).toHaveText(["Brute Ratel C4tool · S1063", "Ratel Loadermalware · operator entity"]);
  expect(
    api
      .calls("get", "/entities")
      .slice(-2)
      .map((call) => call.query),
  ).toEqual([
    { kind: ["tool"], q: ["ratel"], limit: ["20"] },
    { kind: ["malware"], q: ["ratel"], limit: ["20"] },
  ]);

  // "Back" closes the form and sends nothing.
  await page.keyboard.press("Escape");
  await button(row, "Back").click();
  await expect(find(row)).toHaveCount(0);
  await expect(button(row, "Pick existing…")).toBeFocused();
  expect(writes(api)).toEqual([]);

  api.answer("post", "/mentions/{mention_id}/resolve", () =>
    decided(MORE[1]!, "resolved", { id: 51, name: "Brute Ratel C4" }),
  );
  await button(row, "Pick existing…").click();
  await find(row).fill("ratel");
  await options(page).first().click();
  await expect(chipOf(row)).toHaveText("resolved to Brute Ratel C4");
  expect(resolves(api).map((call) => call.body)).toEqual([{ action: "resolve", entity_id: 51 }]);
});

test("a tool's name can be malware: the picker's malware resolves it, and so does 'Is …' for a malware candidate", async ({
  page,
  api,
}) => {
  const loader = mention(512, "Ratel-Loader", {
    entity_kind: "tool",
    candidates: [candidate(RATEL_LOADER, "malware", "Ratel Loader")],
  });
  const brute = MORE[1]!;
  await open(page, api, { counts: { ...COUNTS, unresolved_mentions: 2 }, names: [loader, brute] });
  answerEntities(api);
  api.answer("post", "/mentions/{mention_id}/resolve", (call) =>
    decided(call.params["mention_id"] === String(loader.id) ? loader : brute, "resolved", {
      id: RATEL_LOADER,
      name: "Ratel Loader",
      kind: "malware",
    }),
  );

  const picked = nameRow(page, "BruteRatel");
  await (await choice(picked, "Pick existing…")).click();
  await find(picked).fill("loader");
  await expect(options(page)).toHaveText(["Ratel Loadermalware · operator entity"]);
  await options(page).first().click();
  await expect(chipOf(picked)).toHaveText("resolved to Ratel Loader");

  const offered = nameRow(page, "Ratel-Loader");
  await expect(answerPart(offered)).toHaveText(
    "Candidate: Ratel Loader, a malware with the same name but for punctuation.",
  );
  await expect(buttons(offered)).toHaveText(["Is Ratel Loader, a malware", "Other…"]);
  await button(offered, "Is Ratel Loader, a malware").click();
  await expect(chipOf(offered)).toHaveText("resolved to Ratel Loader");
  expect(resolves(api).map((call) => [call.params["mention_id"], call.body])).toEqual([
    [String(brute.id), { action: "resolve", entity_id: RATEL_LOADER }],
    [String(loader.id), { action: "resolve", entity_id: RATEL_LOADER }],
  ]);
});

test("a decision the service refuses: its words beside the choices, and the names read again; a failure that may pass is the notice", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  const row = nameRow(page, "Volt-Typhoon");
  // "Reject" is among the other choices, which stay open while the name waits.
  await openChoices(row);

  api.answer("post", "/mentions/{mention_id}/resolve", down);
  await button(row, "Reject").click();
  await expect(notices(page)).toHaveText(["The service is not available. Nothing was changed. Try again in a while."]);
  await expectBusy(button(row, "Reject"), false);
  api.answer("post", "/mentions/{mention_id}/resolve", () => limited(30));
  await button(row, "Reject").click();
  await expect(notices(page)).toHaveText([
    "Too many requests. This key has reached its request limit. Nothing was changed. Try again in 30 seconds.",
  ]);
  api.answer("post", "/mentions/{mention_id}/resolve", noAnswer);
  await button(row, "Reject").click();
  await expect(notices(page)).toHaveText([
    "No connection to the service. It is not known whether the change was stored. Read the page again before trying once more.",
  ]);
  api.answer("post", "/mentions/{mention_id}/resolve", broken);
  await button(row, "Reject").click();
  await expect(notices(page)).toContainText("The service could not answer.");
  // Each press was one request; the page sends none by itself.
  await page.clock.runFor(20_000);
  expect(resolves(api)).toHaveLength(4);
  expect(nameReads(api)).toHaveLength(1);
  await expect(row.locator("[role=alert]")).toHaveCount(0);

  // An entity of another kind: the service's words, beside the choices.
  api.answer("post", "/mentions/{mention_id}/resolve", () =>
    invalid(`The mention names a actor; that entity is a tool. ${MARKUP}`),
  );
  await button(row, "Is Volt Typhoon").click();
  await expect(row.locator("[role=alert]")).toHaveText(`The mention names a actor; that entity is a tool. ${MARKUP}`);
  // Beside the row's own buttons, not among the other choices.
  await expect(acts(row).locator("[role=alert]")).toHaveCount(1);
  await expect(row.locator("img, strong")).toHaveCount(0);
  await expect(notices(page)).toHaveCount(0);
  await expect(buttons(row)).toHaveText([
    "Is Volt Typhoon",
    "Close",
    "New actor",
    "Pick existing…",
    "Reject",
    "Never an actor",
  ]);
  // The role is not what the page believed: the page's own words.
  api.answer("post", "/mentions/{mention_id}/resolve", forbidden);
  await button(row, "Is Volt Typhoon").click();
  await expect(row.locator("[role=alert]")).toHaveText("This key is not allowed to do that. An operator key is needed.");
  expect(nameReads(api)).toHaveLength(1);

  // Decided elsewhere meanwhile: the conflict in the service's words; the names are read
  // again, and the row stays with those words and without choices.
  const state = { rows: NAMES.filter((one) => one.id !== VOLT_TYPHOON.id) };
  serve(api, state);
  api.answer("post", "/mentions/{mention_id}/resolve", () => conflict("The mention is already resolved."));
  await button(row, "Is Volt Typhoon").click();
  await expect(row.locator("[role=alert]")).toHaveText("The mention is already resolved.");
  await expect.poll(() => nameReads(api).length).toBe(2);
  await expect(buttons(row)).toHaveCount(0);
  await expect(chipOf(row)).toHaveCount(0);
  await expect(row.locator("[role=alert]")).toHaveText("The mention is already resolved.");
  await expect(heading(page, "names")).toHaveText("Names to resolve · 10");
  expect(resolves(api)).toHaveLength(7);
});

test("a new entity refused because the name was decided elsewhere: the text typed stays, and the form sends nothing more", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  const row = nameRow(page, "Volt-Typhoon");
  await (await choice(row, "New actor")).click();
  await nameField(row).fill("Volt Typhoon Group");
  // Decided in another tab meanwhile.
  const state = { rows: NAMES.filter((one) => one.id !== VOLT_TYPHOON.id) };
  serve(api, state);
  api.answer("post", "/mentions/{mention_id}/resolve", () => conflict("The mention is already resolved."));
  await button(row, "Create actor").click();
  await expect(row.locator("[role=alert]")).toHaveText("The mention is already resolved.");
  await expect.poll(() => nameReads(api).length).toBe(2);
  await expect(heading(page, "names")).toHaveText("Names to resolve · 10");
  // The row stays with the service's words and the text; nothing is left to send it with.
  await expect(nameField(row)).toHaveValue("Volt Typhoon Group");
  await expect(button(row, "Create actor")).toHaveCount(0);
  await nameField(row).focus();
  await page.keyboard.press("Enter");
  await page.clock.runFor(1000);
  expect(resolves(api)).toHaveLength(1);
  await expect(button(row, "Back")).toBeVisible();

  // Later, more new names than the page asks for arrive: the answer no longer says
  // anything of this name, and what the service said of it before still holds.
  state.rows = [...names(700, 11), ...state.rows];
  const before = nameReads(api).length;
  await page.clock.runFor(28_000);
  await until(page, () => {
    expect(nameReads(api).length).toBeGreaterThan(before);
  });
  await expect(nameRows(page).first()).toContainText("Name 700");
  await expect(nameField(row)).toHaveValue("Volt Typhoon Group");
  await expect(button(row, "Create actor")).toHaveCount(0);
  await nameField(row).press("Enter");
  await page.clock.runFor(1000);
  expect(resolves(api)).toHaveLength(1);
});

test("a name decided elsewhere while its form has text typed: the row stays with the text, and nothing is left to send it with", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  const state = { rows: NAMES };
  serve(api, state);
  const row = nameRow(page, "Volt-Typhoon");
  await (await choice(row, "New actor")).click();
  await nameField(row).fill("Volt Typhoon Group");
  // Decided in another tab: the next read of the names is without it.
  state.rows = NAMES.filter((one) => one.id !== VOLT_TYPHOON.id);
  await page.clock.runFor(28_000);
  await until(page, () => {
    expect(nameReads(api).length).toBeGreaterThanOrEqual(2);
  });
  await expect(heading(page, "names")).toHaveText("Names to resolve · 10");
  await expect(nameRows(page)).toHaveCount(11);
  await expect(nameField(row)).toHaveValue("Volt Typhoon Group");
  await expect(button(row, "Create actor")).toHaveCount(0);
  await expect(button(row, "Back")).toBeVisible();
  await nameField(row).press("Enter");
  await page.clock.runFor(1000);
  expect(resolves(api)).toHaveLength(0);
});

test("a name that is taken, then a newer name above: the form of the last row shown can still send another name", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  const state = { rows: NAMES };
  serve(api, state);
  await expect(nameRows(page)).toHaveCount(10);
  const written = (await nameRows(page).nth(9).locator("span").first().textContent())!;
  const tenth = NAMES.find((one) => one.surface_text === written)!;
  const row = nameRow(page, written);
  await openChoices(row);
  await row.getByRole("button", { name: /^New / }).click();
  // The name as written is taken: the service's words under the field.
  api.answer("post", "/mentions/{mention_id}/resolve", () =>
    conflict("An entity with that name or alias exists.", "body.name"),
  );
  await row.locator("button[type=submit]").click();
  await expect(confirm(row).getByRole("alert")).toHaveText(["An entity with that name or alias exists."]);
  await until(page, () => {
    expect(nameReads(api).length).toBeGreaterThanOrEqual(2);
  });

  // A newer name arrives: the service still lists this one, now past the ten asked for.
  state.rows = [mention(520, "Newer One", { start_line: 3, end_line: 3 }), ...NAMES];
  const before = nameReads(api).length;
  await page.clock.runFor(28_000);
  await until(page, () => {
    expect(nameReads(api).length).toBeGreaterThan(before);
  });
  await expect(nameRows(page).first()).toContainText("Newer One");
  await expect(nameRows(page)).toHaveCount(11);
  await expect(row.locator("button[type=submit]")).toBeVisible();

  // Another name is sent, for that mention.
  api.answer("post", "/mentions/{mention_id}/resolve", () =>
    decided(tenth, "resolved", { id: 71, name: "Another Name" }),
  );
  await nameField(row).fill("Another Name");
  await nameField(row).press("Enter");
  await expect(chipOf(row)).toContainText("created");
  expect(resolves(api).map((call) => [call.params["mention_id"], call.body])).toEqual([
    [String(tenth.id), { action: "create" }],
    [String(tenth.id), { action: "create", name: "Another Name" }],
  ]);
});

test("a form that is open on one name stays that name's when the list is read again, and its decision goes to that name", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  const state = { rows: NAMES };
  serve(api, state);
  const amber = nameRow(page, "Cluster Amber");
  await (await choice(amber, "New actor")).click();
  await nameField(amber).fill("Amber Cluster");
  const cobalt = nameRow(page, "CobaltStrike");
  answerEntities(api);
  await (await choice(cobalt, "Pick existing…")).click();

  // New names arrive above, and the first of the old ones was decided elsewhere.
  state.rows = [
    mention(520, "Newer One", { start_line: 3, end_line: 3 }),
    mention(519, "Newer Two", { start_line: 4, end_line: 4 }),
    ...NAMES.filter((one) => one.id !== VOLT_TYPHOON.id),
  ];
  await page.clock.runFor(28_000);
  await until(page, () => {
    expect(nameReads(api).length).toBeGreaterThanOrEqual(2);
  });
  await expect(nameRows(page).first()).toContainText("Newer One");
  await expect(nameRow(page, "Volt-Typhoon")).toHaveCount(0);
  await expect(nameRows(page)).toHaveCount(10);
  // The two forms are where they were, on their own names, with what was typed.
  await expect(nameField(amber)).toHaveValue("Amber Cluster");
  await expect(confirm(amber).locator("span").first()).toContainText('"Cluster Amber" is kept as an alias.');
  await expect(find(cobalt)).toBeVisible();
  await expect(cobalt.locator("label[for]")).toHaveText("Find an existing tool or malware by name or alias");
  await expect(page.locator('main form[aria-label="Confirm"]')).toHaveCount(1);

  api.answer("post", "/mentions/{mention_id}/resolve", (call) =>
    call.params["mention_id"] === String(CLUSTER_AMBER.id)
      ? decided(CLUSTER_AMBER, "resolved", { id: 64, name: "Amber Cluster" })
      : decided(COBALTSTRIKE, "resolved", { id: COBALT, name: "Cobalt Strike" }),
  );
  await button(amber, "Create actor").click();
  await expect(chipOf(amber)).toHaveText("new actor created");
  await find(cobalt).fill("cobalt");
  await expect(options(page)).toHaveText(["Cobalt Striketool · S0154"]);
  await options(page).first().click();
  await expect(chipOf(cobalt)).toHaveText("resolved to Cobalt Strike");
  expect(resolves(api).map((call) => [call.params["mention_id"], call.body])).toEqual([
    [String(CLUSTER_AMBER.id), { action: "create", name: "Amber Cluster" }],
    [String(COBALTSTRIKE.id), { action: "resolve", entity_id: COBALT }],
  ]);
  expect(
    api
      .calls("get", "/entities")
      .slice(-2)
      .map((call) => call.query),
  ).toEqual([
    { kind: ["tool"], q: ["cobalt"], limit: ["20"] },
    { kind: ["malware"], q: ["cobalt"], limit: ["20"] },
  ]);
});

test("a slow decision whose form was closed meanwhile: a success shows the chip, a refusal is said beside the choices, and no form reopens", async ({
  page,
  api,
}) => {
  await open(page, api);
  const amber = nameRow(page, "Cluster Amber");
  const affiliate = nameRow(page, "the affiliate");
  const first = held();
  const second = held();
  api.answer("post", "/mentions/{mention_id}/resolve", async (call) => {
    if (call.params["mention_id"] === String(CLUSTER_AMBER.id)) {
      await first.promise;
      return conflict("An actor with that name or alias exists. Resolve the mention to it instead.", "body.name");
    }
    await second.promise;
    return decided(AFFILIATE, "resolved", { id: 65, name: "the affiliate" });
  });
  await (await choice(amber, "New actor")).click();
  await button(amber, "Create actor").click();
  await expectBusy(button(amber, "Create actor"));
  await button(amber, "Back").click();
  await expect(confirm(amber)).toHaveCount(0);
  await (await choice(affiliate, "New actor")).click();
  await button(affiliate, "Create actor").click();
  await button(affiliate, "Back").click();
  await expect(confirm(affiliate)).toHaveCount(0);
  // "Back" left the other choices open. While its request is under way a row's choices cannot be pressed.
  await expectBusy(button(amber, "Reject"));
  await button(amber, "Reject").click({ force: true });
  expect(resolves(api)).toHaveLength(2);

  first.release();
  await expect(amber.locator("[role=alert]")).toHaveText(
    "An actor with that name or alias exists. Resolve the mention to it instead.",
  );
  // Beside the row's own button, and not among the other choices.
  await expect(acts(amber).locator("[role=alert]")).toHaveCount(1);
  await expect(confirm(amber)).toHaveCount(0);
  await expect(buttons(amber)).toHaveText(["Close", "New actor", "Pick existing…", "Reject", "Never an actor"]);
  await expect(affiliate.locator("[role=alert]")).toHaveCount(0);
  second.release();
  await expect(chipOf(affiliate)).toHaveText("new actor created");
  await expect(confirm(affiliate)).toHaveCount(0);
  await expect(amber.locator("[role=alert]")).toHaveCount(1);
  expect(resolves(api)).toHaveLength(2);
});

test("a key refused on 'Create actor': the key dialog opens over the form, the name typed stays, and nothing is sent until the operator sends it", async ({
  page,
  api,
}) => {
  await open(page, api);
  const row = nameRow(page, "Cluster Amber");
  await (await choice(row, "New actor")).click();
  await nameField(row).fill("Amber Cluster");
  api.answer("post", "/mentions/{mention_id}/resolve", unauthenticated);
  await button(row, "Create actor").click();
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  expect(await storedKey(page)).toBeNull();
  // The form stays with what was typed; it cannot be sent without a key.
  await expect(nameField(row)).toHaveValue("Amber Cluster");
  await expect(button(row, "Create actor")).toHaveCount(0);
  await expect(row.locator("[role=alert]")).toHaveCount(0);
  await expect(page.locator("main [role=status]", { hasText: "No key is in use" })).toHaveText(
    "No key is in use, so nothing can be decided here.",
  );

  // A reader's key: still nothing to send, and the page says why.
  api.answer("get", "/keys/current", READER);
  await dialog.getByRole("textbox", { name: "API key" }).fill("ltdb_reader");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page.locator("main [role=status]", { hasText: "This key cannot" })).toHaveText(
    "This key cannot decide anything here: an operator key is needed.",
  );
  await expect(nameField(row)).toHaveValue("Amber Cluster");
  await expect(button(row, "Create actor")).toHaveCount(0);
  await nameField(row).press("Enter");
  expect(resolves(api)).toHaveLength(1);
});

test("after a key is refused and an operator's key entered, the decision is not made again by the page; the operator's press makes it", async ({
  page,
  api,
}) => {
  await open(page, api);
  const row = nameRow(page, "Cluster Amber");
  await (await choice(row, "New actor")).click();
  await nameField(row).fill("Amber Cluster");
  api.answer("post", "/mentions/{mention_id}/resolve", unauthenticated);
  await nameField(row).press("Enter");
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  api.answer("post", "/mentions/{mention_id}/resolve", () =>
    decided(CLUSTER_AMBER, "resolved", { id: 64, name: "Amber Cluster" }),
  );
  await dialog.getByRole("textbox", { name: "API key" }).fill("ltdb_operator");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  // The names are read again with the new key; the form is as it was.
  await expect.poll(() => nameReads(api).length).toBe(2);
  expect(nameReads(api)[1]!.key).toBe("ltdb_operator");
  await expect(nameField(row)).toHaveValue("Amber Cluster");
  expect(resolves(api)).toHaveLength(1);
  await button(row, "Create actor").click();
  await expect(chipOf(row)).toHaveText("new actor created");
  expect(resolves(api)).toHaveLength(2);
  expect(resolves(api)[1]!.body).toEqual({ action: "create", name: "Amber Cluster" });
  expect(resolves(api)[1]!.key).toBe("ltdb_operator");
});

test("'Show more names' asks for ten more, names how many, and is of the names now asked for", async ({
  page,
  api,
}) => {
  const all = [...NAMES, ...names(500, 14)];
  await open(page, api, { names: all, counts: { ...COUNTS, unresolved_mentions: 25 } });
  await expect(nameRows(page)).toHaveCount(10);
  await expect(more(page)).toHaveText("Show 10 more names");
  expect(nameReads(api)[0]!.query).toEqual({ status: ["unresolved"], limit: ["11"] });

  // The answer is held: the names shown stay, and the button is not offered for a list still read.
  const gate = held();
  api.answer("get", "/mentions", async (call) => {
    await gate.promise;
    return pageOfNames(all, call);
  });
  await more(page).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => nameReads(api).length).toBe(2);
  expect(nameReads(api)[1]!.query).toEqual({ status: ["unresolved"], limit: ["21"] });
  await expect(nameRows(page)).toHaveCount(10);
  await expect(more(page)).toHaveCount(0);
  await expect(page.locator('main section[aria-labelledby="queue-names"]')).toHaveAttribute("aria-busy", "true");
  gate.release();
  await expect(nameRows(page)).toHaveCount(20);
  await expect(more(page)).toHaveText("Show 5 more names");
  await more(page).click();
  await expect(nameRows(page)).toHaveCount(25);
  await expect(more(page)).toHaveCount(0);
  expect(nameReads(api)[2]!.query).toEqual({ status: ["unresolved"], limit: ["31"] });
  await expect(nameRows(page).last()).toContainText("Name 487");
});

test("more names than one request holds are asked for page by page, with the ID to go on from", async ({
  page,
  api,
}) => {
  // 205 names: the first request cannot hold 201.
  const all = names(900, 205);
  await page.clock.setFixedTime(new Date("2026-11-13T10:00:00Z"));
  await signIn(page, api);
  answerQueue(api, { names: all, counts: { ...COUNTS, unresolved_mentions: 205 } });
  await page.goto(ADDRESS);
  await expect(nameRows(page)).toHaveCount(10);
  for (let press = 0; press < 19; press++) {
    await more(page).click();
    await expect(nameRows(page)).toHaveCount(20 + press * 10);
  }
  await expect(nameRows(page)).toHaveCount(200);
  await expect(more(page)).toHaveText("Show 5 more names");
  // The read before this one: 201 names, in two requests.
  const last = nameReads(api).slice(-2);
  expect(last.map((call) => call.query)).toEqual([
    { status: ["unresolved"], limit: ["200"] },
    { status: ["unresolved"], limit: ["1"], before: ["701"] },
  ]);
  await more(page).click();
  await expect(nameRows(page)).toHaveCount(205);
  await expect(more(page)).toHaveCount(0);
  expect(nameReads(api).slice(-2).map((call) => call.query)).toEqual([
    { status: ["unresolved"], limit: ["200"] },
    { status: ["unresolved"], limit: ["11"], before: ["701"] },
  ]);
});

test("a decision does not cut short a wait the names' read is in", async ({ page, api }) => {
  await open(page, api, { timed: true });
  api.answer("get", "/mentions", () => limited(60));
  await page.clock.runFor(28_000);
  await until(page, () => {
    expect(nameReads(api)).toHaveLength(2);
  });
  await expect(notices(page)).toContainText("Too many requests.");
  api.answer("post", "/mentions/{mention_id}/resolve", () => decided(AFFILIATE, "rejected"));
  const row = nameRow(page, "the affiliate");
  await (await choice(row, "Reject")).click();
  await expect(chipOf(row)).toHaveText("rejected");
  // Not before the minute the service asked for is over.
  await page.clock.runFor(50_000);
  expect(nameReads(api)).toHaveLength(2);
  const state = { rows: NAMES.filter((one) => one.id !== AFFILIATE.id) };
  serve(api, state);
  await until(page, () => {
    expect(nameReads(api)).toHaveLength(3);
  });
  await expect(notices(page)).toHaveCount(0);
  await expect(chipOf(row)).toHaveText("rejected");
  await expect(heading(page, "names")).toHaveText("Names to resolve · 10");
});

test("a name typed in the last row shown stays, with its form, when a newer name arrives above", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  const state = { rows: NAMES };
  serve(api, state);
  await expect(nameRows(page)).toHaveCount(10);
  const last = nameRows(page).nth(9);
  const written = (await last.locator("span").first().textContent())!;
  const row = nameRow(page, written);
  await openChoices(row);
  await row.getByRole("button", { name: /^New / }).click();
  await nameField(row).fill("A name being typed");

  // Another report's name arrives: the ten newest are now others.
  state.rows = [mention(520, "Newer One", { start_line: 3, end_line: 3 }), ...NAMES];
  await page.clock.runFor(28_000);
  await until(page, () => {
    expect(nameReads(api).length).toBeGreaterThanOrEqual(2);
  });
  await expect(nameRows(page).first()).toContainText("Newer One");
  // The row that was typed in is still there, after the ten, with its text.
  await expect(nameRows(page)).toHaveCount(11);
  await expect(nameField(row)).toHaveValue("A name being typed");
  await expect(page.locator('main form[aria-label="Confirm"]')).toHaveCount(1);
});

test("'Show more names' does not cut short a wait the names' read is in", async ({ page, api }) => {
  const all = [...NAMES, ...names(500, 14)];
  await open(page, api, { timed: true, names: all, counts: { ...COUNTS, unresolved_mentions: 25 } });
  await expect(more(page)).toHaveText("Show 10 more names");
  api.answer("get", "/mentions", () => limited(60));
  await page.clock.runFor(28_000);
  await until(page, () => {
    expect(nameReads(api)).toHaveLength(2);
  });
  await expect(notices(page)).toContainText("Too many requests.");
  await more(page).click();
  // Not before the minute the service asked for is over.
  await page.clock.runFor(50_000);
  expect(nameReads(api)).toHaveLength(2);
  api.answer("get", "/mentions", (call) => pageOfNames(all, call));
  await until(page, () => {
    expect(nameReads(api)).toHaveLength(3);
  });
  // The read made then is of the names now asked for.
  expect(nameReads(api)[2]!.query).toEqual({ status: ["unresolved"], limit: ["21"] });
  await expect(nameRows(page)).toHaveCount(20);
  await expect(notices(page)).toHaveCount(0);
  await expect(more(page)).toHaveText("Show 5 more names");
});

test("a decision answered after the queue was left shows nothing on the page that follows", async ({
  page,
  api,
}) => {
  await open(page, api);
  const gate = held();
  api.answer("post", "/mentions/{mention_id}/resolve", async () => {
    await gate.promise;
    return conflict("The mention is already resolved.");
  });
  await (await choice(nameRow(page, "the affiliate"), "Reject")).click();
  await expectBusy(button(nameRow(page, "the affiliate"), "Reject"));
  answerReports(api);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Reports" }).click();
  await expect(page.getByRole("region", { name: "Reports" })).toBeVisible();
  const asked = api.log().length;
  const answered = page.waitForResponse((response) => response.url().endsWith("/resolve"));
  gate.release();
  await answered;
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.locator("main > [role=status]")).toHaveCount(0);
  expect(api.log().slice(asked).filter((line) => line.startsWith("GET /mentions"))).toEqual([]);
});

test("a name typed and not sent is asked about before the queue is left; the filter hides its form and keeps it", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api);
  await page.goto("/app/reports");
  await expect(page.getByRole("region", { name: "Reports" })).toBeVisible();
  answerQueue(api);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Review queue" }).click();
  await expect(nameRows(page)).toHaveCount(10);
  const row = nameRow(page, "Cluster Amber");
  await (await choice(row, "New actor")).click();
  // The form with the name as written holds nothing of the operator's: nothing is asked.
  await page.goBack();
  await expect(page.getByRole("region", { name: "Reports" })).toBeVisible();
  await page.goForward();
  await expect(nameRows(page)).toHaveCount(10);
  // The page was left: the row is closed again.
  await expect(buttons(row)).toHaveText(["Choose…"]);
  await (await choice(row, "New actor")).click();
  await nameField(row).fill("Amber Cluster");

  // Another filter: the form is out of sight, and there again as it was.
  await page.locator('main [role=group][aria-label="Show"] button', { hasText: "Failed" }).click();
  await expect(page).toHaveURL(/\?show=failed$/);
  await expect(row).toBeHidden();
  await page.locator('main [role=group][aria-label="Show"] button', { hasText: "All" }).click();
  await expect(nameField(row)).toHaveValue("Amber Cluster");

  // Leaving the page: the application asks.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Reports" }).click();
  const leave = page.getByRole("dialog", { name: "Leave this page?" });
  await expect(leave).toBeVisible();
  await leave.getByRole("button", { name: "Stay on the page" }).click();
  await expect(leave).toBeHidden();
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect(nameField(row)).toHaveValue("Amber Cluster");
  expect(
    await page.evaluate(() => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }),
  ).toBe(true);
  // "Back" drops what was typed: nothing is asked any more.
  await button(row, "Back").click();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Reports" }).click();
  await expect(page.getByRole("region", { name: "Reports" })).toBeVisible();
  // Back in the queue, the form is closed and nothing typed came back with the address.
  answerQueue(api);
  await page.goBack();
  await expect(nameRows(page)).toHaveCount(10);
  await expect(confirm(nameRow(page, "Cluster Amber"))).toHaveCount(0);
  expect(await page.evaluate(() => Object.keys(sessionStorage))).toEqual(["ltdb.key"]);
  expect(writes(api)).toEqual([]);
});

test("a decision does not cut short a wait the numbers' read is in", async ({ page, api }) => {
  await open(page, api, { timed: true });
  api.answer("get", "/counts", () => limited(60));
  await page.clock.runFor(28_000);
  await until(page, () => {
    expect(countReads(api)).toHaveLength(2);
  });
  await expect(notices(page)).toContainText("Too many requests.");
  const state = { rows: NAMES.filter((one) => one.id !== AFFILIATE.id) };
  api.answer("get", "/mentions", (call) => pageOfNames(state.rows, call));
  api.answer("post", "/mentions/{mention_id}/resolve", () => decided(AFFILIATE, "rejected"));
  const row = nameRow(page, "the affiliate");
  await (await choice(row, "Reject")).click();
  await expect(chipOf(row)).toHaveText("rejected");
  // The names were read again, and are fewer; the numbers wait out their minute.
  await expect.poll(() => nameReads(api).length).toBeGreaterThanOrEqual(2);
  await expect(more(page)).toHaveCount(0);
  await page.clock.runFor(50_000);
  expect(countReads(api)).toHaveLength(2);
  await expect(heading(page, "names")).toHaveText("Names to resolve · 11");
  api.answer("get", "/counts", { ...COUNTS, unresolved_mentions: 10 });
  await until(page, () => {
    expect(countReads(api)).toHaveLength(3);
  });
  await expect(heading(page, "names")).toHaveText("Names to resolve · 10");
  await expect(notices(page)).toHaveCount(0);
});

test("a read of fewer names that is under way when more are asked for is given up, and its answer changes nothing", async ({
  page,
  api,
}) => {
  const all = [...NAMES, ...names(500, 14)];
  await open(page, api, { names: all, counts: { ...COUNTS, unresolved_mentions: 25 }, timed: true });
  await expect(nameRows(page)).toHaveCount(10);
  // The next read of the first ten is held back.
  const slow = held();
  api.answer("get", "/mentions", async (call) => {
    if (call.query["limit"]?.[0] === "11") {
      await slow.promise;
      // What it would say: one name only.
      return all.slice(0, 1);
    }
    return pageOfNames(all, call);
  });
  await page.clock.runFor(28_000);
  await until(page, () => {
    expect(nameReads(api)).toHaveLength(2);
  });
  // More are asked for while it is under way: it is given up.
  await more(page).click();
  await expect(nameRows(page)).toHaveCount(20);
  expect(nameReads(api)[2]!.query).toEqual({ status: ["unresolved"], limit: ["21"] });
  await expect.poll(() => nameReads(api)[1]!.aborted).toBe(true);
  slow.release();
  await page.clock.runFor(2000);
  await expect(nameRows(page)).toHaveCount(20);
  await expect(more(page)).toHaveText("Show 5 more names");
});

test("a model's answer on a name: what it said, how sure it was, its reason as text, and its choice as the row's one highlighted button", async ({
  page,
  api,
}) => {
  await open(page, api, ASKED);
  await expect(heading(page, "names")).toHaveText("Names to resolve · 4");
  const known = nameRow(page, "CobaltStrike");
  const other = nameRow(page, "AnyDesk.exe");
  const malware = nameRow(page, "Ratel-Loader");
  const none = nameRow(page, "the affiliate");
  await expect(nameRows(page).locator("div[tabindex]")).toHaveText([
    "CobaltStriketoolRansomware affiliate playbook: hypervisor targeting · L88",
    "AnyDesk.exetoolRansomware affiliate playbook: hypervisor targeting · L52",
    "Ratel-LoadertoolRansomware affiliate playbook: hypervisor targeting · L60",
    "the affiliateactorRansomware affiliate playbook: hypervisor targeting · L31",
  ]);
  // The middle of each row: the answer, the pill, and the model's sentence in quotes.
  await expect(nameRows(page).locator("> div:nth-child(2)")).toHaveText([
    `Model: is Cobalt Strikesure"The report describes its beacon. ${MARKUP}"`,
    'Model: is AnyDesknot sure"The file name of the remote access tool."',
    'Model: a new malware familynot sure"Described as a custom loader."',
    'Model: not an entitysure"A role, not a name."',
  ]);
  await expect(said(known)).toHaveText("Model: is Cobalt Strike");
  await expect(said(known)).toHaveCSS("color", "rgb(143, 192, 255)");
  await expect(pill(known)).toHaveText("sure");
  await expect(pill(known)).toHaveCSS("background-color", "rgb(30, 37, 48)");
  await expect(pill(known)).toHaveCSS("color", "rgb(201, 209, 219)");
  // An answer the model was not sure of is a caution.
  await expect(pill(other)).toHaveText("not sure");
  await expect(pill(other)).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(pill(other)).toHaveCSS("color", "rgb(246, 189, 107)");
  await expect(pill(malware)).toHaveText("not sure");
  await expect(pill(none)).toHaveText("sure");
  // The model's sentence is text, whatever it holds.
  await expect(answerPart(known).locator("> div").last()).toHaveText(
    `"The report describes its beacon. ${MARKUP}"`,
  );
  await expect(page.locator("main img, main b, main i, main strong")).toHaveCount(0);
  await expect(nameRows(page).locator("a")).toHaveCount(0);

  // On the row: the model's choice, highlighted, and "Other…".
  await expect(buttons(known)).toHaveText(["Is Cobalt Strike", "Other…"]);
  await expect(buttons(other)).toHaveText(["Is AnyDesk", "Other…"]);
  await expect(buttons(malware)).toHaveText(["New malware", "Other…"]);
  await expect(buttons(none)).toHaveText(["Reject", "Other…"]);
  for (const row of [known, other, malware, none]) {
    await expect(buttons(row).first()).toHaveCSS("background-color", "rgb(242, 163, 58)");
    await expect(toggle(row)).toHaveText("Other…");
    await expect(toggle(row)).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  }

  // Opened: the candidates, which the row itself has no room for, then the choices
  // that are left. The model's choice is not there a second time.
  await openChoices(known);
  await expect(others(known).locator("> div").first()).toHaveText(
    "Candidate: Cobalt Strike, the same name but for spacing.",
  );
  await expect(buttons(known)).toHaveText([
    "Is Cobalt Strike",
    "Close",
    "New tool",
    "Pick existing…",
    "Reject",
    "Never a tool",
  ]);
  await expect(known.getByRole("checkbox", { name: 'Keep "CobaltStrike" as an alias, for every report' })).toHaveCount(1);
  // An entity that is no candidate can be kept the name as an alias too.
  await openChoices(other);
  await expect(others(other).locator("> div").first()).toHaveText("No candidates.");
  await expect(buttons(other)).toHaveText(["Is AnyDesk", "Close", "New tool", "Pick existing…", "Reject", "Never a tool"]);
  await expect(other.getByRole("checkbox", { name: 'Keep "AnyDesk.exe" as an alias, for every report' })).toHaveCount(1);
  // A new entity of the name's own kind stays among the other choices.
  await openChoices(malware);
  await expect(buttons(malware)).toHaveText([
    "New malware",
    "Close",
    "New tool",
    "Pick existing…",
    "Reject",
    "Never a tool",
  ]);
  await expect(malware.getByRole("checkbox")).toHaveCount(0);
  // "Reject" is on the row: the other way of saying it is no entity is left, and its sentence.
  await openChoices(none);
  await expect(buttons(none)).toHaveText(["Reject", "Close", "New actor", "Pick existing…", "Never an actor"]);
  await expect(group(none, "It is not an entity").locator("button")).toHaveText(["Never an actor"]);
  await expect(neverNote(none)).toHaveText(
    '"Never an actor" rejects the name here, where it waits in other reports, and in later ones.',
  );
  expect(writes(api)).toEqual([]);
});

test("a model's choice is taken with one press: an entity that is no candidate, also kept as an alias, the candidate, and 'Reject'", async ({
  page,
  api,
}) => {
  await open(page, api, ASKED);
  const byId = new Map(ASKED.names.map((one) => [String(one.id), one] as const));
  api.answer("post", "/mentions/{mention_id}/resolve", (call) => {
    const row = byId.get(call.params["mention_id"]!)!;
    if (row.id === ASKED_NONE.id) return decided(row, "rejected");
    return row.id === ASKED_OTHER.id
      ? decided(row, "resolved", { id: ANYDESK, name: "AnyDesk" })
      : decided(row, "resolved", { id: COBALT, name: "Cobalt Strike" });
  });
  const other = nameRow(page, "AnyDesk.exe");
  await openChoices(other);
  await other.getByRole("checkbox", { name: 'Keep "AnyDesk.exe" as an alias, for every report' }).check();
  await button(other, "Is AnyDesk").click();
  await expect(chipOf(other)).toHaveText("resolved to AnyDesk");
  await expect(buttons(other)).toHaveText(["Reopen"]);
  const known = nameRow(page, "CobaltStrike");
  await button(known, "Is Cobalt Strike").click();
  await expect(chipOf(known)).toHaveText("resolved to Cobalt Strike");
  const none = nameRow(page, "the affiliate");
  await button(none, "Reject").focus();
  await page.keyboard.press("Enter");
  await expect(chipOf(none)).toHaveText("rejected");
  // What the model said stays beside what was decided.
  await expect(said(none)).toHaveText("Model: not an entity");
  expect(resolves(api).map((call) => [call.params["mention_id"], call.body])).toEqual([
    [String(ASKED_OTHER.id), { action: "resolve", entity_id: ANYDESK, remember: true }],
    [String(ASKED_CANDIDATE.id), { action: "resolve", entity_id: COBALT }],
    [String(ASKED_NONE.id), { action: "reject" }],
  ]);
  expect(writes(api)).toHaveLength(3);
});

test("a tool's name a model takes for malware: 'New malware' opens the form for malware, 'Back' and Escape close the row again, and 'Create malware' sends the kind", async ({
  page,
  api,
}) => {
  await open(page, api, ASKED);
  const row = nameRow(page, "Ratel-Loader");
  const main = button(row, "New malware");
  await main.click();
  const form = confirm(row);
  await expect(form.locator("span").first()).toHaveText(
    'Create a new malware? Whatever name you give it, "Ratel-Loader" is kept as an alias.',
  );
  await expect(nameField(row)).toHaveValue("Ratel-Loader");
  await expect(nameField(row)).toBeFocused();
  // The row's own choice is out of the way while its form is open.
  await expect(buttons(row)).toHaveText(["Close", "Create malware", "Back"]);
  await expect(toggle(row)).toHaveAttribute("aria-expanded", "true");

  // "Back": the form was opened from the row's own button, so nothing stays open.
  await button(row, "Back").click();
  await expect(form).toHaveCount(0);
  await expect(others(row)).toHaveCount(0);
  await expect(buttons(row)).toHaveText(["New malware", "Other…"]);
  await expect(main).toBeFocused();
  // Escape does the same, and drops what was typed.
  await page.keyboard.press("Enter");
  await nameField(row).fill("Something else");
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
  await expect(others(row)).toHaveCount(0);
  await expect(main).toBeFocused();

  // Among the other choices is a new entity of the name's own kind: its form says so,
  // and "Back" returns to the choices it was opened from.
  await openChoices(row);
  const own = button(row, "New tool");
  await own.click();
  await expect(form.locator("span").first()).toHaveText(
    'Create a new tool? Whatever name you give it, "Ratel-Loader" is kept as an alias.',
  );
  await expect(buttons(row)).toHaveText(["Close", "Create tool", "Back"]);
  await button(row, "Back").click();
  await expect(buttons(row)).toHaveText([
    "New malware",
    "Close",
    "New tool",
    "Pick existing…",
    "Reject",
    "Never a tool",
  ]);
  await expect(own).toBeFocused();
  // "Close" with a form open closes the form and the choices at once.
  await own.click();
  await expect(form).toBeVisible();
  await toggle(row).click();
  await expect(others(row)).toHaveCount(0);
  await expect(buttons(row)).toHaveText(["New malware", "Other…"]);
  await expect(toggle(row)).toBeFocused();
  expect(writes(api)).toEqual([]);

  // "Create malware": the kind is sent, because it is not the name's own.
  const gate = held();
  api.answer("post", "/mentions/{mention_id}/resolve", async () => {
    await gate.promise;
    return decided(ASKED_MALWARE, "resolved", { id: 66, name: "Ratel-Loader", kind: "malware" });
  });
  await main.click();
  await expect(nameField(row)).toHaveValue("Ratel-Loader");
  await expect(button(row, "Create malware")).toHaveCSS("background-color", "rgb(242, 163, 58)");
  await nameField(row).press("Enter");
  await expectBusy(button(row, "Create malware"));
  await nameField(row).press("Enter");
  await button(row, "Create malware").click({ force: true });
  expect(resolves(api)).toHaveLength(1);
  gate.release();
  await expect(chipOf(row)).toHaveText("new malware created");
  await expect(form).toHaveCount(0);
  await expect(buttons(row)).toHaveText(["Reopen"]);
  expect(resolves(api)[0]!.params).toEqual({ mention_id: String(ASKED_MALWARE.id) });
  expect(resolves(api)[0]!.body).toEqual({ action: "create", kind: "malware" });
  expect(resolves(api)).toHaveLength(1);
});

test("an answer that was not applied says why and has no choice on its row; one of an older policy, and one with no decision, show the candidates instead", async ({
  page,
  api,
}) => {
  await open(page, api, {
    counts: { ...COUNTS, unresolved_mentions: 4 },
    names: [
      // Sure, and held back: the entity it chose is gone.
      mention(624, "Storm 0501", {
        candidates: [candidate(47, "actor", "Storm-0501")],
        suggestion: suggestion("existing", {
          kind: "actor",
          entity: null,
          held: "entity_gone",
          reason: "The same group under its older name.",
        }),
      }),
      // Made under a policy that is no longer the active one.
      mention(623, "CobaltStrike", {
        entity_kind: "tool",
        candidates: [candidate(COBALT, "tool", "Cobalt Strike")],
        suggestion: suggestion("existing", {
          kind: "tool",
          entity: { id: 51, name: "Brute Ratel C4" },
          current: false,
          reason: "An answer nobody is shown.",
        }),
      }),
      // The model gave no decision.
      mention(622, "the operators", { suggestion: suggestion(null, { error: "refused" }) }),
      mention(621, "BruteRatel", {
        entity_kind: "tool",
        suggestion: suggestion("new", { kind: "tool", current: false, reason: "Another answer nobody is shown." }),
      }),
    ],
  });
  await expect(nameRows(page).locator("> div:nth-child(2)")).toHaveText([
    'Model: an entity that has been deleted sincesure, not appliedThe entity it chose has been deleted since."The same group under its older name."',
    "Candidate: Cobalt Strike, the same name but for spacing.",
    "No candidates.",
    "No candidates.",
  ]);
  const heldBack = nameRow(page, "Storm 0501");
  await expect(said(heldBack)).toHaveText("Model: an entity that has been deleted since");
  await expect(pill(heldBack)).toHaveText("sure, not applied");
  await expect(pill(heldBack)).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(pill(heldBack)).toHaveCSS("color", "rgb(246, 189, 107)");
  // Why, on a line of its own between the answer and the model's sentence.
  await expect(answerPart(heldBack).locator("> div")).toHaveText([
    "Model: an entity that has been deleted sincesure, not applied",
    "The entity it chose has been deleted since.",
    '"The same group under its older name."',
  ]);
  // No choice is highlighted for it, though the name has a candidate.
  await expect(buttons(heldBack)).toHaveText(["Choose…"]);
  await expect(toggle(heldBack)).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await openChoices(heldBack);
  await expect(others(heldBack).locator("> div").first()).toHaveText(
    "Candidate: Storm-0501, the same name but for punctuation.",
  );
  await expect(buttons(heldBack)).toHaveText([
    "Close",
    "Is Storm-0501",
    "New actor",
    "Pick existing…",
    "Reject",
    "Never an actor",
  ]);

  // With no answer to show the row is as it is with no model: its first candidate, or none.
  const old = nameRow(page, "CobaltStrike");
  await expect(buttons(old)).toHaveText(["Is Cobalt Strike", "Other…"]);
  await expect(old).not.toContainText("Model");
  await expect(old).not.toContainText("Brute Ratel C4");
  await expect(buttons(nameRow(page, "the operators"))).toHaveText(["Choose…"]);
  await expect(buttons(nameRow(page, "BruteRatel"))).toHaveText(["Choose…"]);
  await expect(page.locator("main")).not.toContainText("nobody is shown");
  // Opened, such a row does not say its candidates twice.
  await openChoices(old);
  await expect(others(old).locator("> div")).toHaveCount(1);
  await expect(old.getByText("Candidate: Cobalt Strike, the same name but for spacing.")).toHaveCount(1);
  expect(writes(api)).toEqual([]);
});

test("the other choices, opened: two groups with their buttons in order, the tick box, what 'Never …' does; 'Close' and Escape close them with the focus back on their button", async ({
  page,
  api,
}) => {
  await open(page, api);
  const row = nameRow(page, "Volt-Typhoon");
  await expect(toggle(row)).toHaveText("Other…");
  await expect(toggle(row)).toHaveAttribute("aria-expanded", "false");
  await expect(others(row)).toHaveCount(0);
  await expect(row.locator("[role=group]")).toHaveCount(0);

  await toggle(row).click();
  await expect(toggle(row)).toHaveText("Close");
  await expect(toggle(row)).toHaveAttribute("aria-expanded", "true");
  // The candidate's button stays on the row.
  await expect(acts(row).locator("button")).toHaveText(["Is Volt Typhoon", "Close"]);
  // Under the row, its whole width.
  const panel = (await others(row).boundingBox())!;
  const text = (await nameText(row).boundingBox())!;
  const beside = (await acts(row).boundingBox())!;
  expect(panel.y).toBeGreaterThanOrEqual(text.y + text.height);
  expect(panel.x).toBe(text.x);
  expect(panel.x + panel.width).toBe(beside.x + beside.width);
  // The two groups, by their names.
  await expect(others(row).getByRole("group")).toHaveCount(2);
  const entity = others(row).getByRole("group", { name: "It is an entity" });
  const not = others(row).getByRole("group", { name: "It is not an entity" });
  await expect(entity.locator("> div").first()).toHaveText("It is an entity");
  await expect(entity.locator("button")).toHaveText(["New actor", "Pick existing…"]);
  const box = entity.getByRole("checkbox", { name: 'Keep "Volt-Typhoon" as an alias, for every report' });
  await expect(box).not.toBeChecked();
  await expect(not.locator("> div").first()).toHaveText("It is not an entity");
  await expect(not.locator("button")).toHaveText(["Reject", "Never an actor"]);
  await expect(not.getByRole("checkbox")).toHaveCount(0);
  await expect(neverNote(row)).toHaveText(
    'Reject settles this name in this report only. "Never an actor" rejects the name here, where it waits in other reports, and in later ones.',
  );
  // The candidates are in the middle of the row, and not said again here.
  await expect(others(row).locator("> div")).toHaveCount(1);
  // The other rows stay closed.
  await expect(page.locator("main [role=group][aria-label^='It is']")).toHaveCount(2);
  await expect(toggle(nameRow(page, "CobaltStrike"))).toHaveAttribute("aria-expanded", "false");

  // "Close": the choices are gone, and the focus is on the button.
  await toggle(row).click();
  await expect(others(row)).toHaveCount(0);
  await expect(toggle(row)).toHaveText("Other…");
  await expect(toggle(row)).toHaveAttribute("aria-expanded", "false");
  await expect(toggle(row)).toBeFocused();
  // By keyboard; Escape from one of the choices closes them, with the focus back on the button.
  await page.keyboard.press("Enter");
  await expect(toggle(row)).toHaveText("Close");
  await page.keyboard.press("Tab");
  await expect(button(row, "New actor")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(button(row, "Pick existing…")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(box).toBeFocused();
  await page.keyboard.press("Space");
  await expect(box).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(button(row, "Reject")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(button(row, "Never an actor")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(others(row)).toHaveCount(0);
  await expect(toggle(row)).toHaveText("Other…");
  await expect(toggle(row)).toBeFocused();

  // Escape closes a form first, then the choices.
  await page.keyboard.press("Space");
  await button(row, "New actor").click();
  await expect(confirm(row)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(confirm(row)).toHaveCount(0);
  await expect(entity.locator("button")).toHaveText(["New actor", "Pick existing…"]);
  await expect(button(row, "New actor")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(others(row)).toHaveCount(0);
  await expect(toggle(row)).toBeFocused();
  // Escape on a row that is closed does nothing.
  await page.keyboard.press("Escape");
  await expect(toggle(row)).toHaveText("Other…");

  // A name with no candidate: "Choose…", no tick box, and the same two groups.
  const amber = nameRow(page, "Cluster Amber");
  await expect(toggle(amber)).toHaveText("Choose…");
  await toggle(amber).click();
  await expect(toggle(amber)).toHaveText("Close");
  await expect(group(amber, "It is an entity").locator("button")).toHaveText(["New actor", "Pick existing…"]);
  await expect(group(amber, "It is not an entity").locator("button")).toHaveText(["Reject", "Never an actor"]);
  await expect(amber.getByRole("checkbox")).toHaveCount(0);
  await toggle(amber).click();
  await expect(toggle(amber)).toHaveText("Choose…");
  await expect(toggle(amber)).toBeFocused();
  expect(writes(api)).toEqual([]);
});

test("'Never a tool' rejects the name and remembers it, once: the request, and the chip with how many more of the name went with it", async ({
  page,
  api,
}) => {
  await open(page, api);
  const cobalt = nameRow(page, "CobaltStrike");
  const brute = nameRow(page, "BruteRatel");
  const gate = held();
  api.answer("post", "/mentions/{mention_id}/resolve", async (call) => {
    if (call.params["mention_id"] === String(COBALTSTRIKE.id)) {
      await gate.promise;
      // No other name went with it.
      return decided(COBALTSTRIKE, "rejected");
    }
    return decided(MORE[1]!, "rejected", null, 3);
  });
  await openChoices(cobalt);
  const never = button(cobalt, "Never a tool");
  await expect(never).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await never.click();
  // Under way: none of the row's choices sends another, by mouse or by keyboard.
  await expectBusy(never);
  await expectBusy(button(cobalt, "Reject"));
  await expectBusy(button(cobalt, "Is Cobalt Strike"));
  await never.click({ force: true });
  await never.dblclick({ force: true });
  await button(cobalt, "Reject").click({ force: true });
  await never.press("Enter");
  expect(resolves(api)).toHaveLength(1);
  gate.release();
  await expect(chipOf(cobalt)).toHaveText("rejected, and remembered");
  await expect(chipOf(cobalt)).toHaveCSS("background-color", "rgb(18, 48, 31)");
  await expect(buttons(cobalt)).toHaveText(["Reopen"]);
  // The request, whole.
  const call = resolves(api)[0]!;
  expect(call.params).toEqual({ mention_id: String(COBALTSTRIKE.id) });
  expect(call.body).toEqual({ action: "reject", remember: true });
  expect(call.query).toEqual({});
  expect(call.key).toBe(TEST_KEY);

  // By keyboard, for a name that waits in three more places.
  await openChoices(brute);
  await button(brute, "Never a tool").focus();
  await page.keyboard.press("Enter");
  await expect(chipOf(brute)).toHaveText("rejected, and 3 more of the same name");
  expect(resolves(api).map((one) => [one.params["mention_id"], one.body])).toEqual([
    [String(COBALTSTRIKE.id), { action: "reject", remember: true }],
    [String(MORE[1]!.id), { action: "reject", remember: true }],
  ]);
  expect(writes(api)).toEqual([
    `POST /mentions/${COBALTSTRIKE.id}/resolve`,
    `POST /mentions/${MORE[1]!.id}/resolve`,
  ]);
  // The names were read again for each.
  await expect.poll(() => nameReads(api).length).toBe(3);
});

test("'Reopen' puts a name decided on the page back to waiting, once: the request, the row in its place with its choices, and the numbers read again", async ({
  page,
  api,
}) => {
  await open(page, api);
  const row = nameRow(page, "Volt-Typhoon");
  const state = { rows: NAMES };
  serve(api, state);
  api.answer("post", "/mentions/{mention_id}/resolve", () => {
    state.rows = NAMES.filter((one) => one.id !== VOLT_TYPHOON.id);
    return decided(VOLT_TYPHOON, "resolved", { id: VOLT, name: "Volt Typhoon" });
  });
  await button(row, "Is Volt Typhoon").click();
  await expect(chipOf(row)).toHaveText("resolved to Volt Typhoon");
  await expect(heading(page, "names")).toHaveText("Names to resolve · 10");
  await expect(nameRows(page)).toHaveCount(11);
  // "Reopen" stands where the choices were, after the chip, and is no primary button.
  await expect(buttons(row)).toHaveText(["Reopen"]);
  await expect(acts(row)).toHaveText("resolved to Volt TyphoonReopen");
  const reopen = button(row, "Reopen");
  await expect(reopen).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(nameText(row)).toHaveText("Volt-TyphoonactorEdge device persistence in telecom networks · L14");
  const before = { names: nameReads(api).length, counts: countReads(api).length };

  const back = reopened(VOLT_TYPHOON);
  const gate = held();
  api.answer("post", "/mentions/{mention_id}/reopen", async () => {
    await gate.promise;
    state.rows = NAMES.map((one) => (one.id === back.id ? back : one));
    return back;
  });
  await reopen.click();
  // Under way: no second request, by mouse or by keyboard.
  await expectBusy(reopen);
  await reopen.click({ force: true });
  await reopen.dblclick({ force: true });
  await reopen.press("Enter");
  expect(reopens(api)).toHaveLength(1);
  gate.release();

  // The name waits again, in its place: its choices, and when it was reopened.
  await expect(chipOf(row)).toHaveCount(0);
  await expect(buttons(row)).toHaveText(["Is Volt Typhoon", "Other…"]);
  await expect(nameText(row)).toHaveText(
    "Volt-TyphoonactorEdge device persistence in telecom networks · L14 · reopened 2026-11-13",
  );
  await expect(answerPart(row)).toHaveText("Candidate: Volt Typhoon, the same name but for punctuation.");
  await expect(button(row, "Is Volt Typhoon")).toBeFocused();
  await expect(nameRows(page).first()).toContainText("Volt-Typhoon");
  // The request, whole.
  const call = reopens(api)[0]!;
  expect(call.params).toEqual({ mention_id: String(VOLT_TYPHOON.id) });
  expect(call.body).toBeNull();
  expect(call.query).toEqual({});
  expect(call.key).toBe(TEST_KEY);
  expect(writes(api)).toEqual([
    `POST /mentions/${VOLT_TYPHOON.id}/resolve`,
    `POST /mentions/${VOLT_TYPHOON.id}/reopen`,
  ]);
  // The names and the numbers were read again.
  await expect.poll(() => nameReads(api).length).toBeGreaterThan(before.names);
  await expect.poll(() => countReads(api).length).toBeGreaterThan(before.counts);
  await expect(heading(page, "names")).toHaveText("Names to resolve · 11");
  await expect(lead(page)).toContainText("18 items are waiting on you.");
  await expect(nameRows(page)).toHaveCount(10);
  await expect(more(page)).toHaveText("Show 1 more name");
  await expect(nameText(row)).toContainText("· reopened 2026-11-13");

  // It is decided again as any name is, and the request goes to it.
  api.answer("post", "/mentions/{mention_id}/resolve", () => {
    state.rows = NAMES.filter((one) => one.id !== VOLT_TYPHOON.id);
    return decided(back, "rejected");
  });
  await (await choice(row, "Reject")).click();
  await expect(chipOf(row)).toHaveText("rejected");
  await expect(buttons(row)).toHaveText(["Reopen"]);
  expect(resolves(api).map((one) => [one.params["mention_id"], one.body])).toEqual([
    [String(VOLT_TYPHOON.id), { action: "resolve", entity_id: VOLT }],
    [String(VOLT_TYPHOON.id), { action: "reject" }],
  ]);
  expect(reopens(api)).toHaveLength(1);
});

test("a reopen the service refuses: its words beside the buttons and the row stays decided; a failure that may pass is the notice", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  const row = nameRow(page, "Volt-Typhoon");
  const state = { rows: NAMES };
  serve(api, state);
  api.answer("post", "/mentions/{mention_id}/resolve", () => {
    state.rows = NAMES.filter((one) => one.id !== VOLT_TYPHOON.id);
    return decided(VOLT_TYPHOON, "resolved", { id: VOLT, name: "Volt Typhoon" });
  });
  await button(row, "Is Volt Typhoon").click();
  await expect(chipOf(row)).toHaveText("resolved to Volt Typhoon");
  await expect.poll(() => nameReads(api).length).toBe(2);
  const reopen = button(row, "Reopen");

  const kept = "An operator asserted the link this decision made. It is kept.";
  api.answer("post", "/mentions/{mention_id}/reopen", () => conflict(kept));
  await reopen.click();
  await expect(row.locator("[role=alert]")).toHaveText([kept]);
  // Beside the buttons, in the row's own part for them.
  await expect(acts(row).locator("[role=alert]")).toHaveText(kept);
  await expect(acts(row).locator("[role=alert]")).toHaveCSS("color", "rgb(255, 154, 143)");
  await expect(notices(page)).toHaveCount(0);
  // The row is as it was: decided, with "Reopen", which can be pressed again.
  await expect(chipOf(row)).toHaveText("resolved to Volt Typhoon");
  await expect(buttons(row)).toHaveText(["Reopen"]);
  await expect(nameText(row)).toHaveText("Volt-TyphoonactorEdge device persistence in telecom networks · L14");
  await expectBusy(reopen, false);
  await expect(heading(page, "names")).toHaveText("Names to resolve · 10");
  // The service's words are text.
  api.answer("post", "/mentions/{mention_id}/reopen", () => conflict(`${kept} ${MARKUP}`));
  await reopen.click();
  await expect(acts(row).locator("[role=alert]")).toHaveText(`${kept} ${MARKUP}`);
  await expect(row.locator("img, strong")).toHaveCount(0);

  // A failure that may pass: the notice at the top, and nothing beside the buttons.
  api.answer("post", "/mentions/{mention_id}/reopen", down);
  await reopen.click();
  await expect(notices(page)).toHaveText(["The service is not available. Nothing was changed. Try again in a while."]);
  await expect(row.locator("[role=alert]")).toHaveCount(0);
  await expect(chipOf(row)).toHaveText("resolved to Volt Typhoon");
  // Each press was one request; the page sends none by itself.
  await page.clock.runFor(20_000);
  expect(reopens(api)).toHaveLength(3);
  expect(resolves(api)).toHaveLength(1);

  // Then the service takes it: the notice goes, and the name waits again.
  const back = reopened(VOLT_TYPHOON);
  api.answer("post", "/mentions/{mention_id}/reopen", () => {
    state.rows = NAMES.map((one) => (one.id === back.id ? back : one));
    return back;
  });
  await reopen.click();
  await expect(buttons(row)).toHaveText(["Is Volt Typhoon", "Other…"]);
  await expect(nameText(row)).toContainText("· reopened 2026-11-13");
  await expect(notices(page)).toHaveCount(0);
  await expect(row.locator("[role=alert]")).toHaveCount(0);
  expect(reopens(api)).toHaveLength(4);
});

test("a reader's key in the queue's tab: a name decided there keeps its chip, and 'Reopen' is not offered", async ({
  page,
  api,
}) => {
  await open(page, api);
  const row = nameRow(page, "Volt-Typhoon");
  const left = NAMES.filter((one) => one.id !== VOLT_TYPHOON.id);
  const state = { rows: NAMES };
  serve(api, state);
  api.answer("post", "/mentions/{mention_id}/resolve", () => {
    state.rows = left;
    return decided(VOLT_TYPHOON, "resolved", { id: VOLT, name: "Volt Typhoon" });
  });
  await button(row, "Is Volt Typhoon").click();
  await expect(chipOf(row)).toHaveText("resolved to Volt Typhoon");
  await expect(buttons(row)).toHaveText(["Reopen"]);
  await expect(heading(page, "names")).toHaveText("Names to resolve · 10");

  // The key is refused by a read, and a reader's key is entered in its place.
  api.answer("get", "/counts", unauthenticated);
  await setVisible(page, false);
  await setVisible(page, true);
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  // With no key nothing that writes is offered.
  await expect(buttons(row)).toHaveCount(0);
  serve(api, state);
  api.answer("get", "/keys/current", READER);
  await dialog.getByRole("textbox", { name: "API key" }).fill("ltdb_reader");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page.locator("main [role=status]", { hasText: "This key cannot" })).toHaveText(
    "This key cannot decide anything here: an operator key is needed.",
  );
  // The row stays with what was decided; nothing in the section is a button.
  await expect(chipOf(row)).toHaveText("resolved to Volt Typhoon");
  await expect(acts(row)).toHaveText("resolved to Volt Typhoon");
  await expect(nameRows(page)).toHaveCount(11);
  await expect(page.locator("main section button")).toHaveCount(0);
  expect(reopens(api)).toEqual([]);
  expect(writes(api)).toEqual([`POST /mentions/${VOLT_TYPHOON.id}/resolve`]);
});

test("a name reopened here and then decided elsewhere has no choices left once the names are read again", async ({
  page,
  api,
}) => {
  await open(page, api);
  const row = nameRow(page, "Volt-Typhoon");
  const state = { rows: NAMES };
  serve(api, state);
  api.answer("post", "/mentions/{mention_id}/resolve", () => {
    state.rows = NAMES.filter((one) => one.id !== VOLT_TYPHOON.id);
    return decided(VOLT_TYPHOON, "resolved", { id: VOLT, name: "Volt Typhoon" });
  });
  await button(row, "Is Volt Typhoon").click();
  await expect(chipOf(row)).toHaveText("resolved to Volt Typhoon");
  const back = reopened(VOLT_TYPHOON);
  api.answer("post", "/mentions/{mention_id}/reopen", () => {
    state.rows = NAMES.map((one) => (one.id === back.id ? back : one));
    return back;
  });
  await button(row, "Reopen").click();
  await expect(buttons(row)).toHaveText(["Is Volt Typhoon", "Other…"]);
  await expect.poll(() => nameReads(api).length).toBe(3);

  // Another operator decides it. The page learns of it when the names are
  // read again, here after another name is decided.
  state.rows = NAMES.filter((one) => one.id !== VOLT_TYPHOON.id);
  const other = nameRow(page, "CobaltStrike");
  api.answer("post", "/mentions/{mention_id}/resolve", () => {
    state.rows = state.rows.filter((one) => one.id !== COBALTSTRIKE.id);
    return decided(COBALTSTRIKE, "resolved", { id: COBALT, name: "Cobalt Strike" });
  });
  await button(other, "Is Cobalt Strike").click();
  await expect(chipOf(other)).toHaveText("resolved to Cobalt Strike");
  await expect.poll(() => nameReads(api).length).toBe(4);
  // The row stays, as the name was when it waited, with nothing to press.
  await expect(buttons(row)).toHaveCount(0);
  await expect(chipOf(row)).toHaveCount(0);
  expect(resolves(api)).toHaveLength(2);
});

test("the tick box counts while it is shown: ticked and the row closed again, 'Is …' on the row keeps no alias", async ({
  page,
  api,
}) => {
  await open(page, api);
  const row = nameRow(page, "Volt-Typhoon");
  await openChoices(row);
  await row.getByRole("checkbox").check();
  await toggle(row).click();
  await expect(row.getByRole("checkbox")).toHaveCount(0);
  api.answer("post", "/mentions/{mention_id}/resolve", () =>
    decided(VOLT_TYPHOON, "resolved", { id: VOLT, name: "Volt Typhoon" }),
  );
  await button(row, "Is Volt Typhoon").click();
  await expect(chipOf(row)).toHaveText("resolved to Volt Typhoon");
  expect(resolves(api).map((call) => call.body)).toEqual([{ action: "resolve", entity_id: VOLT }]);
});
