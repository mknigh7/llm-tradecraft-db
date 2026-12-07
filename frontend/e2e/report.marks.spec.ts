// What an operator sets on a behavior (the canvas's ReportDetail artboard):
// the verified mark (`PATCH /behaviors/{id}`), the check of a flagged
// mapping (`PATCH /mappings/{id}`), and the procedures linked to it (`PATCH
// /behaviors/{id}`, `POST /procedures`).
import type { Page } from "@playwright/test";
import { READER, SUBMITTER } from "./data/keys";
import {
  answerReport,
  B,
  behavior,
  evidence,
  mapping,
  procedure,
  PROCEDURES,
  type Behavior,
  type Evidence,
  type Mapping,
  type Procedure,
} from "./data/report";
import { expect, held, reply, setVisible, signIn, test } from "./fixtures";
import type { Api } from "./support/api";
import {
  ADDRESS,
  cards,
  closes,
  conflict,
  dialog,
  down,
  evidenceReads,
  expectBusy,
  forbidden,
  invalid,
  keyAsked,
  limited,
  main,
  MARKUP,
  NOT_ALLOWED,
  open,
  panel,
  reads,
  said,
  stopClock,
  unauthenticated,
  writes,
} from "./support/reportPage";

const at = (id: number) => `${ADDRESS}?behavior=${id}`;
const behaviorPatches = (api: Api) => api.calls("patch", "/behaviors/{behavior_id}");
const mappingPatches = (api: Api) => api.calls("patch", "/mappings/{mapping_id}");
const procedures = (page: Page) => dialog(page, /^Procedures for behavior B\d+$/);
const GONE = "The behavior belongs to evidence that is no longer published.";

/** Serves the evidence and the writes on a behavior as the service does. */
function serve(api: Api, start: Evidence) {
  let now = start;
  const find = (id: string) => now.behaviors.find((one) => String(one.id) === id)!;
  api.answer("get", "/reports/{report_id}/evidence", () => now);
  api.answer("patch", "/behaviors/{behavior_id}", (call) => {
    const body = call.body as { verified?: boolean; add_procedures?: number[]; remove_procedures?: number[] };
    const before = find(call.params["behavior_id"]!);
    const known = [...PROCEDURES, ...before.procedures];
    const after: Behavior = {
      ...before,
      verified: body.verified ?? before.verified,
      verified_at: body.verified === true ? "2026-11-13T10:00:05Z" : body.verified === false ? null : before.verified_at,
      procedures: [
        ...before.procedures.filter((one) => !(body.remove_procedures ?? []).includes(one.id)),
        ...(body.add_procedures ?? []).map(
          (id) => known.find((one) => one.id === id) ?? procedure(id, `Procedure ${id}`),
        ),
      ],
    };
    now = { ...now, behaviors: now.behaviors.map((one) => (one.id === after.id ? after : one)) };
    return after;
  });
  api.answer("patch", "/mappings/{mapping_id}", (call) => {
    let cleared!: Mapping;
    now = {
      ...now,
      behaviors: now.behaviors.map((one) => ({
        ...one,
        mappings: one.mappings.map((m) => {
          if (String(m.id) !== call.params["mapping_id"]) return m;
          cleared = { ...m, needs_review: false, review_reason: null };
          return cleared;
        }),
      })),
    };
    return cleared;
  });
}

// The verified mark.

test("'Mark verified' sets the mark and 'Remove verified mark' takes it back; the evidence is read again", async ({
  page,
  api,
}) => {
  await open(page, api, { address: at(B.thread) });
  serve(api, evidence());
  const drawer = panel(page);
  const mark = drawer.getByRole("button", { name: "Mark verified" });
  // The foot, as drawn: the mark first, then the procedures, then the two arrows.
  await expect(drawer.locator("> div").last().getByRole("button")).toHaveText([
    "Mark verified",
    "Link procedure",
    "↑",
    "↓",
  ]);
  await expect(cards(page).nth(2)).toContainText("not verified");
  await mark.click();
  const taken = drawer.getByRole("button", { name: "Remove verified mark" });
  await expect(taken).toBeFocused();
  await expect(mark).toHaveCount(0);
  // The request, whole: the mark and nothing else.
  expect(behaviorPatches(api)).toHaveLength(1);
  expect(behaviorPatches(api)[0]).toMatchObject({ params: { behavior_id: String(B.thread) }, query: {} });
  expect(behaviorPatches(api)[0]!.body).toEqual({ verified: true });
  // The evidence was read again, the report was not.
  await expect.poll(() => evidenceReads(api).length).toBe(2);
  expect(reads(api)).toHaveLength(1);

  // By keyboard: Enter takes it back.
  await page.keyboard.press("Enter");
  await expect(mark).toBeFocused();
  expect(behaviorPatches(api)[1]!.body).toEqual({ verified: false });
  await expect.poll(() => evidenceReads(api).length).toBe(3);
  // Set again and closed: the card says so, in green.
  await page.keyboard.press("Space");
  await expect(taken).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(cards(page).nth(2).getByText("verified", { exact: true })).toHaveCSS("color", "rgb(127, 214, 168)");
  expect(behaviorPatches(api).map((call) => call.body)).toEqual([
    { verified: true },
    { verified: false },
    { verified: true },
  ]);
});

test("a mark the service refuses: its words in the panel's foot; a failure is the notice; one request for two presses", async ({
  page,
  api,
}) => {
  await open(page, api, { address: at(B.thread) });
  const answer = held();
  api.answer("patch", "/behaviors/{behavior_id}", async () => {
    await answer.promise;
    return conflict(`${GONE} ${MARKUP}`);
  });
  const drawer = panel(page);
  const mark = drawer.getByRole("button", { name: "Mark verified" });
  await expectBusy(mark, false);
  await mark.dblclick({ force: true });
  await expectBusy(mark);
  await mark.press("Enter");
  expect(behaviorPatches(api)).toHaveLength(1);
  answer.release();
  await expect(drawer.getByRole("alert")).toHaveText([`${GONE} ${MARKUP}`]);
  await expect(drawer.locator("img")).toHaveCount(0);
  await expect(mark).toBeVisible();
  // The page was not what the service has: the report and the evidence are read again.
  await expect.poll(() => reads(api).length).toBe(2);
  await expect.poll(() => evidenceReads(api).length).toBe(2);

  api.answer("patch", "/behaviors/{behavior_id}", forbidden);
  await mark.click();
  await expect(drawer.getByRole("alert")).toHaveText([NOT_ALLOWED]);
  api.answer("patch", "/behaviors/{behavior_id}", down);
  await mark.click();
  await expect(drawer.getByRole("status").filter({ hasText: "Nothing was changed." })).toHaveText(
    "The service is not available. Nothing was changed. Try again in a while.",
  );
  await expect(drawer.getByRole("alert")).toHaveCount(0);
  expect(behaviorPatches(api)).toHaveLength(3);
  await expect(cards(page).nth(2)).toContainText("not verified");
});

test("a mark answered after the panel went on to the next behavior is not shown under that one", async ({
  page,
  api,
}) => {
  await open(page, api, { address: at(B.thread) });
  let answer = held<boolean>();
  const some = evidence();
  api.answer("patch", "/behaviors/{behavior_id}", async (call) => {
    if (!(await answer.promise)) return conflict(GONE);
    const marked = { ...some.behaviors[2]!, verified: true, verified_at: "2026-11-13T10:00:05Z" };
    api.answer("get", "/reports/{report_id}/evidence", {
      ...some,
      behaviors: some.behaviors.map((one) => (one.id === marked.id ? marked : one)),
    });
    expect(call.params["behavior_id"]).toBe(String(B.thread));
    return marked;
  });
  const drawer = panel(page);
  // Refused, after "↓".
  await drawer.getByRole("button", { name: "Mark verified" }).click();
  await drawer.getByRole("button", { name: "Next behavior" }).click();
  await expect(drawer).toHaveAccessibleName("Behavior B18 · inferred");
  // The next behavior's own button is not held by the first one's request.
  await expectBusy(drawer.getByRole("button", { name: "Mark verified" }), false);
  answer.release(false);
  // Said on the page, for the write that was made; the panel of B18 says nothing of it.
  await expect(said(page)).toHaveText([`The verified mark was not changed. ${GONE}`]);
  await expect(drawer.getByRole("alert")).toHaveCount(0);
  await expect(drawer.getByRole("button", { name: "Mark verified" })).toBeVisible();

  // Stored, after "↑" and "↓": B17's mark is on its card; B18 is as it was.
  answer = held();
  await drawer.getByRole("button", { name: "Previous behavior" }).click();
  await drawer.getByRole("button", { name: "Mark verified" }).click();
  await drawer.getByRole("button", { name: "Next behavior" }).click();
  answer.release(true);
  await expect(cards(page).nth(2).getByText("verified", { exact: true })).toBeAttached();
  await expect(drawer).toHaveAccessibleName("Behavior B18 · inferred");
  await expect(drawer.getByRole("button", { name: "Mark verified" })).toBeVisible();
  expect(behaviorPatches(api).map((call) => call.params["behavior_id"])).toEqual([
    String(B.thread),
    String(B.thread),
  ]);
});

test("a mark does not cut short the wait of the evidence's read: it is read again when the wait is over", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let answer: "up" | "limited" = "up";
  let now = evidence();
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}/evidence", () => (answer === "limited" ? limited(60) : now));
  api.answer("patch", "/behaviors/{behavior_id}", () => {
    const marked = { ...now.behaviors[2]!, verified: true, verified_at: "2026-11-13T10:00:05Z" };
    now = { ...now, behaviors: now.behaviors.map((one) => (one.id === marked.id ? marked : one)) };
    return marked;
  });
  await page.goto(at(B.thread));
  const drawer = panel(page);
  await expect(drawer.getByRole("button", { name: "Mark verified" })).toBeVisible();
  // The tab is seen again and the evidence is refused: the service asks for a minute.
  answer = "limited";
  await setVisible(page, false);
  await setVisible(page, true);
  await expect.poll(() => evidenceReads(api).length).toBe(2);
  await expect(page.locator("main > [role=status]").filter({ hasText: "Too many requests." })).toBeAttached();
  // The mark is set meanwhile: the panel shows the service's answer, and the evidence is not asked for yet.
  await drawer.getByRole("button", { name: "Mark verified" }).click();
  await expect(drawer.getByRole("button", { name: "Remove verified mark" })).toBeVisible();
  expect(behaviorPatches(api)).toHaveLength(1);
  await page.clock.runFor(55_000);
  expect(evidenceReads(api)).toHaveLength(2);
  // The wait over, it is read, and says what the service has.
  answer = "up";
  await page.clock.runFor(5000);
  await expect.poll(() => evidenceReads(api).length).toBe(3);
  await expect(drawer.getByRole("button", { name: "Remove verified mark" })).toBeVisible();
  await expect(page.locator("main > [role=status]").filter({ hasText: "Too many requests." })).toHaveCount(0);
});

// A mapping's check.

test("'Mark as checked' clears the flag of one mapping: its box goes, and the notice counts one fewer", async ({
  page,
  api,
}) => {
  await open(page, api, { evidence: evidence("remapped"), address: at(B.account) });
  serve(api, evidence("remapped"));
  const drawer = panel(page);
  const box = drawer.getByRole("note");
  // The box, as drawn: why, then the two buttons, the first on the accent.
  await expect(box.getByRole("button")).toHaveText(["Mark as checked", "Re-run technique mapping"]);
  await expect(box.getByRole("button", { name: "Mark as checked" })).toHaveCSS(
    "background-color",
    "rgb(242, 163, 58)",
  );
  await expect(drawer.getByText("revoked in 20.1 · check", { exact: true })).toBeVisible();
  await box.getByRole("button", { name: "Mark as checked" }).click();
  await expect(box).toHaveCount(0);
  expect(mappingPatches(api)).toHaveLength(1);
  expect(mappingPatches(api)[0]).toMatchObject({ params: { mapping_id: "601" }, query: {} });
  expect(mappingPatches(api)[0]!.body).toEqual({ needs_review: false });
  // The note beside the technique is gone, and the technique has the focus.
  await expect(drawer.getByText(/· check$/)).toHaveCount(0);
  await expect(drawer.getByRole("button", { name: "About T1078 Valid Accounts" })).toBeFocused();
  // The evidence was read again, the report was not.
  await expect.poll(() => evidenceReads(api).length).toBe(2);
  expect(reads(api)).toHaveLength(1);

  // Behind the panel: the card no longer says "check mapping", and three are left.
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(cards(page).nth(0).getByText("check mapping", { exact: true })).toHaveCount(0);
  await expect(main(page).getByRole("status").filter({ hasText: "need a check" })).toContainText(
    "3 mappings need a check.",
  );
  // The next one, by keyboard.
  await cards(page).nth(1).click();
  await drawer.getByRole("note").getByRole("button", { name: "Mark as checked" }).focus();
  await page.keyboard.press("Enter");
  await expect(drawer.getByRole("note")).toHaveCount(0);
  expect(mappingPatches(api)[1]).toMatchObject({ params: { mapping_id: "604" }, body: { needs_review: false } });
  await expect(drawer.getByRole("button", { name: "About T1059 Command and Scripting Interpreter" })).toBeFocused();
});

test("a behavior with two flagged mappings has a box and a button for each; a check the service refuses says so in its box", async ({
  page,
  api,
}) => {
  const some = evidence("remapped");
  some.behaviors[0]!.mappings = [
    some.behaviors[0]!.mappings[0]!,
    mapping(650, "T1072", "Software Deployment Tools", {
      attack_version: "20.1",
      needs_review: true,
      review_reason: "deprecated",
    }),
  ];
  await open(page, api, { evidence: some, address: at(B.account) });
  const answer = held();
  api.answer("patch", "/mappings/{mapping_id}", async () => {
    await answer.promise;
    return conflict(`The mapping is not part of the report's published evidence. ${MARKUP}`);
  });
  const drawer = panel(page);
  const boxes = drawer.getByRole("note");
  await expect(boxes).toHaveCount(2);
  const second = boxes.nth(1).getByRole("button", { name: "Mark as checked" });
  await second.dblclick({ force: true });
  await expectBusy(second);
  // The other box's button is its own.
  await expectBusy(boxes.nth(0).getByRole("button", { name: "Mark as checked" }), false);
  expect(mappingPatches(api)).toHaveLength(1);
  expect(mappingPatches(api)[0]!.params["mapping_id"]).toBe("650");
  answer.release();
  await expect(boxes.nth(1).getByRole("alert")).toHaveText([
    `The mapping is not part of the report's published evidence. ${MARKUP}`,
  ]);
  await expect(boxes.nth(0).getByRole("alert")).toHaveCount(0);
  await expect(drawer.locator("img")).toHaveCount(0);
  await expect(boxes).toHaveCount(2);
  await expect.poll(() => evidenceReads(api).length).toBe(2);
  // A failure that may pass: the notice over the box.
  api.answer("patch", "/mappings/{mapping_id}", down);
  await second.click();
  await expect(drawer.getByRole("status").filter({ hasText: "Nothing was changed." })).toBeVisible();
  await expect(boxes.nth(1).getByRole("alert")).toHaveCount(0);
  expect(mappingPatches(api)).toHaveLength(2);
});

// The procedures.

const row = (page: Page, name: string) => procedures(page).getByRole("listitem").filter({ hasText: name });

test("'Link procedure' opens the procedures with 'Link' on each; a link and an unlink are saved as they are pressed", async ({
  page,
  api,
}) => {
  await open(page, api, { address: at(B.thread) });
  serve(api, evidence());
  const drawer = panel(page);
  await expect(drawer).toContainText("No procedure linked.");
  const opener = drawer.getByRole("button", { name: "Link procedure" });
  await opener.click();
  const box = procedures(page);
  await expect(box).toHaveAccessibleName("Procedures for behavior B17");
  await expect(box.locator("p").first()).toHaveText(
    "A procedure is our own name for one specific way of carrying out a technique. It does not change when ATT&CK does. Each change is saved as you make it.",
  );
  await expect(box.getByRole("listitem")).toHaveText([
    "Sample procedure two for T1055.003T1055.003 · WindowsLink",
    "Sample procedure one for T1055.003T1055.003 · WindowsLink",
  ]);
  const two = row(page, "Sample procedure two");
  await expect(two.getByRole("button")).toHaveAttribute("aria-pressed", "false");

  // "Link": one request with the procedure's ID and nothing else.
  await two.getByRole("button", { name: "Link" }).click();
  await expect(two).toHaveText("Sample procedure two for T1055.003T1055.003 · Windows · linkedUnlink");
  await expect(two.getByRole("button")).toHaveAttribute("aria-pressed", "true");
  await expect(two.getByRole("button")).toBeFocused();
  expect(behaviorPatches(api)).toHaveLength(1);
  expect(behaviorPatches(api)[0]).toMatchObject({ params: { behavior_id: String(B.thread) }, query: {} });
  expect(behaviorPatches(api)[0]!.body).toEqual({ add_procedures: [72] });
  await expect.poll(() => evidenceReads(api).length).toBe(2);
  expect(reads(api)).toHaveLength(1);
  // The other, by keyboard; then the first unlinked.
  await row(page, "Sample procedure one").getByRole("button").focus();
  await page.keyboard.press("Enter");
  await expect(row(page, "Sample procedure one").getByRole("button")).toHaveText("Unlink");
  expect(behaviorPatches(api)[1]!.body).toEqual({ add_procedures: [71] });
  await two.getByRole("button", { name: "Unlink" }).click();
  await expect(two.getByRole("button")).toHaveText("Link");
  expect(behaviorPatches(api)[2]!.body).toEqual({ remove_procedures: [72] });

  // "Done": the panel names what is linked, and its button has the focus.
  await box.getByRole("button", { name: "Done" }).click();
  await expect(box).toBeHidden();
  await expect(drawer).toContainText("Procedures: Sample procedure one for T1055.003");
  await expect(opener).toBeFocused();
});

test("a link the service refuses says so on its row; each row's write is its own", async ({ page, api }) => {
  await open(page, api, { address: at(B.thread) });
  const answer = held();
  api.answer("patch", "/behaviors/{behavior_id}", async () => {
    await answer.promise;
    return { ...invalid([]), json: { error: { code: "invalid_request", message: `add_procedures names a procedure that does not exist. ${MARKUP}`, fields: null } } };
  });
  await panel(page).getByRole("button", { name: "Link procedure" }).click();
  const two = row(page, "Sample procedure two");
  const one = row(page, "Sample procedure one");
  await two.getByRole("button").dblclick({ force: true });
  await expectBusy(two.getByRole("button"));
  await expectBusy(one.getByRole("button"), false);
  expect(behaviorPatches(api)).toHaveLength(1);
  answer.release();
  await expect(two.getByRole("alert")).toHaveText([
    `add_procedures names a procedure that does not exist. ${MARKUP}`,
  ]);
  await expect(one.getByRole("alert")).toHaveCount(0);
  await expect(procedures(page).locator("img")).toHaveCount(0);
  await expect(two.getByRole("button")).toHaveText("Link");
  api.answer("patch", "/behaviors/{behavior_id}", down);
  await one.getByRole("button").click();
  await expect(one.getByRole("status")).toHaveText(
    "The service is not available. Nothing was changed. Try again in a while.",
  );
  expect(behaviorPatches(api)).toHaveLength(2);
  // Nothing was read again for a write that failed.
  expect(evidenceReads(api)).toHaveLength(1);
});

test("'Create and link' makes a procedure for the behavior's technique and links it", async ({ page, api }) => {
  await open(page, api, { address: at(B.thread) });
  serve(api, evidence());
  let listed: Procedure[] = PROCEDURES;
  api.answer("get", "/procedures", () => listed);
  let next = 80;
  api.answer("post", "/procedures", (call) => {
    const body = call.body as { name: string; technique_attack_id: string; platform?: string };
    const made = procedure((next += 1), body.name, body.technique_attack_id, body.platform ?? null);
    listed = [made, ...listed];
    return reply(made, 201);
  });
  await panel(page).getByRole("button", { name: "Link procedure" }).click();
  const box = procedures(page);
  const form = box.locator("form");
  // As drawn: the technique in the heading, a name, an optional platform, the button.
  await expect(form.getByRole("heading", { level: 3 })).toHaveText("New procedure for T1055.003");
  const name = form.getByRole("textbox", { name: "Name" });
  const platform = form.getByRole("textbox", { name: "Platform, optional" });
  const create = form.getByRole("button", { name: "Create and link" });

  // No name: the form says so under the field and sends nothing.
  await create.click();
  await expect(name).toHaveAccessibleDescription("Enter a name.");
  await expect(name).toHaveAttribute("aria-invalid", "true");
  expect(writes(api)).toEqual([]);

  // A name and a platform: created, then linked; the list has it, linked, and the form is empty.
  await name.fill("  Hijack a suspended thread  ");
  await platform.fill("Windows");
  await platform.press("Enter");
  await expect(box.getByRole("listitem").first()).toHaveText(
    "Hijack a suspended threadT1055.003 · Windows · linkedUnlink",
  );
  expect(api.calls("post", "/procedures")).toHaveLength(1);
  expect(api.calls("post", "/procedures")[0]).toMatchObject({ query: {} });
  expect(api.calls("post", "/procedures")[0]!.body).toEqual({
    name: "Hijack a suspended thread",
    technique_attack_id: "T1055.003",
    platform: "Windows",
  });
  expect(behaviorPatches(api)).toHaveLength(1);
  expect(behaviorPatches(api)[0]).toMatchObject({ params: { behavior_id: String(B.thread) } });
  expect(behaviorPatches(api)[0]!.body).toEqual({ add_procedures: [81] });
  await expect(name).toHaveValue("");
  await expect(platform).toHaveValue("");
  await expect(name).not.toHaveAttribute("aria-invalid", "true");
  // The procedures and the evidence were read again.
  await expect.poll(() => api.calls("get", "/procedures").length).toBe(2);
  await expect.poll(() => evidenceReads(api).length).toBe(2);

  // Without a platform none is sent.
  await name.fill("Another way");
  await create.click();
  await expect(box.getByRole("listitem").first()).toHaveText("Another wayT1055.003 · linkedUnlink");
  expect(api.calls("post", "/procedures")[1]!.body).toEqual({
    name: "Another way",
    technique_attack_id: "T1055.003",
  });
  expect(behaviorPatches(api)[1]!.body).toEqual({ add_procedures: [82] });
});

test("a procedure the service refuses: a name in use under the field, the rest beside the button; one that is made and not linked stays in the list", async ({
  page,
  api,
}) => {
  await open(page, api, { address: at(B.thread) });
  await panel(page).getByRole("button", { name: "Link procedure" }).click();
  const box = procedures(page);
  const form = box.locator("form");
  const name = form.getByRole("textbox", { name: "Name" });
  const create = form.getByRole("button", { name: "Create and link" });
  await name.fill("Sample procedure one for T1055.003");

  // A name the technique already has: the service names the field.
  const answer = held();
  api.answer("post", "/procedures", async () => {
    await answer.promise;
    return conflict(`That technique already has a procedure with that name. ${MARKUP}`, "body.name");
  });
  await create.dblclick({ force: true });
  await expectBusy(create);
  await name.press("Enter");
  expect(api.calls("post", "/procedures")).toHaveLength(1);
  answer.release();
  await expect(name).toHaveAccessibleDescription(
    `That technique already has a procedure with that name. ${MARKUP}`,
  );
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(form.locator("img")).toHaveCount(0);
  await expect(name).toHaveValue("Sample procedure one for T1055.003");
  // A technique the current release does not have: no field is named.
  api.answer("post", "/procedures", () => ({
    ...invalid([]),
    json: { error: { code: "invalid_request", message: "The current ATT&CK release has no technique with that ID.", fields: null } },
  }));
  await create.click();
  await expect(form.getByRole("alert")).toHaveText(["The current ATT&CK release has no technique with that ID."]);
  await expect(name).not.toHaveAttribute("aria-invalid", "true");
  api.answer("post", "/procedures", down);
  await create.click();
  await expect(form.getByRole("status")).toHaveText([
    "The service is not available. Nothing was changed. Try again in a while.",
  ]);
  expect(behaviorPatches(api)).toHaveLength(0);

  // Made, and then the link refused: the procedure is listed with "Link", the
  // form is empty (a second press would make it twice), and the refusal is said.
  const made = procedure(90, "Made and not linked");
  api.answer("post", "/procedures", () => {
    api.answer("get", "/procedures", [made, ...PROCEDURES]);
    return reply(made, 201);
  });
  api.answer("patch", "/behaviors/{behavior_id}", () => conflict(GONE));
  await name.fill("Made and not linked");
  await create.click();
  await expect(form.getByRole("alert")).toHaveText([GONE]);
  await expect(name).toHaveValue("");
  await expect(row(page, "Made and not linked")).toHaveText("Made and not linkedT1055.003 · WindowsLink");
  expect(behaviorPatches(api)).toHaveLength(1);
  expect(behaviorPatches(api)[0]!.body).toEqual({ add_procedures: [90] });
});

test("a behavior with several techniques chooses the technique of a new procedure; one with none has no form", async ({
  page,
  api,
}) => {
  const some = evidence();
  some.behaviors.push(behavior(4120, "A behavior that is mapped to nothing."));
  await open(page, api, { evidence: some, address: at(B.package) });
  api.answer("post", "/procedures", (call) => {
    const body = call.body as { name: string; technique_attack_id: string };
    return reply(procedure(95, body.name, body.technique_attack_id, null), 201);
  });
  api.answer("patch", "/behaviors/{behavior_id}", (call) => ({
    ...some.behaviors[1]!,
    procedures: [procedure((call.body as { add_procedures: number[] }).add_procedures[0]!, "Shell hook", "T1059.004", null)],
  }));
  await panel(page).getByRole("button", { name: "Link procedure" }).click();
  const form = procedures(page).locator("form");
  const technique = form.getByRole("combobox", { name: "Technique of the new procedure" });
  await expect(form.getByRole("heading", { level: 3 })).toContainText("New procedure for");
  await expect(technique.locator("option")).toHaveText(["T1195.002", "T1059.006", "T1059.004"]);
  await expect(technique).toHaveValue("T1195.002");
  await technique.selectOption("T1059.004");
  await form.getByRole("textbox", { name: "Name" }).fill("Shell hook");
  await form.getByRole("button", { name: "Create and link" }).click();
  await expect.poll(() => behaviorPatches(api).length).toBe(1);
  expect(api.calls("post", "/procedures")[0]!.body).toEqual({
    name: "Shell hook",
    technique_attack_id: "T1059.004",
  });
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  // Mapped to nothing: the list says so, and nothing can be made.
  await page.goto(at(4120));
  await panel(page).getByRole("button", { name: "Link procedure" }).click();
  await expect(procedures(page)).toContainText(
    "The behavior is mapped to no technique, so no procedure is listed for it.",
  );
  await expect(procedures(page).locator("form")).toHaveCount(0);
  await expect(procedures(page).getByRole("button")).toHaveText(["Done"]);
});

test("Escape closes the procedures, then the panel; a name typed is asked about before the page is left", async ({
  page,
  api,
}) => {
  await open(page, api, { address: at(B.thread) });
  const drawer = panel(page);
  await drawer.getByRole("button", { name: "Link procedure" }).click();
  const box = procedures(page);
  await box.getByRole("textbox", { name: "Name" }).fill("Typed and not created");
  expect(
    await page.evaluate(() => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Link procedure" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(cards(page).nth(2)).toBeFocused();
  expect(writes(api)).toEqual([]);
});

// The roles, and a key lost.

for (const who of [READER, SUBMITTER]) {
  test(`a ${who.role} reads a behavior and its procedures, and is offered nothing that changes them`, async ({
    page,
    api,
  }) => {
    await open(page, api, { who, evidence: evidence("remapped"), address: at(B.account) });
    const drawer = panel(page);
    // Why the mapping is flagged, without its two buttons.
    await expect(drawer.getByRole("note")).toContainText("T1078 is revoked in ATT&CK 20.1");
    await expect(drawer.getByRole("note").getByRole("button")).toHaveCount(0);
    // The foot: no mark; the procedures are listed, not linked.
    await expect(drawer.locator("> div").last().getByRole("button")).toHaveText(["Procedures", "↑", "↓"]);
    await drawer.getByRole("button", { name: "Procedures" }).click();
    const box = procedures(page);
    await expect(box.locator("p").first()).toHaveText(
      "A procedure is our own name for one specific way of carrying out a technique. It does not change when ATT&CK does.",
    );
    await expect(box.getByRole("button")).toHaveText(["Done"]);
    await expect(box.locator("form")).toHaveCount(0);
    expect(writes(api)).toEqual([]);
  });
}

test("a key lost in the procedures: what was typed stays, the buttons that write are gone, and nothing is sent", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await open(page, api, { address: at(B.thread) });
  api.answer("post", "/procedures", unauthenticated);
  await panel(page).getByRole("button", { name: "Link procedure" }).click();
  await page.clock.runFor(500);
  const box = procedures(page);
  const form = box.locator("form");
  await form.getByRole("textbox", { name: "Name" }).fill("Typed before the key was lost");
  await form.getByRole("button", { name: "Create and link" }).click();
  await keyAsked(page);
  await page.keyboard.press("Escape");
  await closes(page, page.getByRole("dialog", { name: "Enter your API key again" }));
  await expect(form.getByRole("textbox", { name: "Name" })).toHaveValue("Typed before the key was lost");
  await expect(form.getByRole("status")).toHaveText(["No key is in use, so nothing can be changed here."]);
  await expect(box.getByRole("button")).toHaveText(["Enter a key", "Done"]);
  // Enter in the field sends nothing.
  await form.getByRole("textbox", { name: "Name" }).press("Enter");
  await page.clock.runFor(60_000);
  expect(api.calls("post", "/procedures")).toHaveLength(1);
  // Behind it, the panel's foot has no mark either.
  await box.getByRole("button", { name: "Done" }).click();
  await closes(page, box);
  await expect(panel(page).locator("> div").last().getByRole("button")).toHaveText(["Procedures", "↑", "↓"]);
});
