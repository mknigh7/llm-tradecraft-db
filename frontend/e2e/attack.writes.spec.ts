// What ATT&CK releases writes (the canvas's AttackReleases artboard): the
// import of a release and how its job is followed, "Make current", and the
// remap with how it is followed. Each request is asserted whole, is sent
// once, and its answer, its refusals and its late arrival are shown where
// the artboard and design 8.6 say.
import { answerAttack, IMPORTED, NO_CURRENT, QUEUED, Service } from "./data/attack";
import { ERRORS, type Job } from "./data/jobList";
import { OPERATOR } from "./data/keys";
import { answerReports } from "./data/reports";
import { expect, held, keyDialog, refuse, reply, test } from "./fixtures";
import {
  againButton,
  behind,
  broken,
  button,
  cells,
  closes,
  conflict,
  currentBox,
  currentPart,
  dialog,
  dialogs,
  down,
  enterKey,
  expectBusy,
  forbidden,
  importButton,
  importDialog,
  imports,
  invalid,
  jobReads,
  keyAsked,
  listLabel,
  listPart,
  makeButton,
  makes,
  MARKUP,
  NOT_ALLOWED,
  notices,
  open,
  remapButton,
  remapNotice,
  remapReads,
  remaps,
  row,
  rows,
  said,
  SOON,
  told,
  unauthenticated,
  until,
  versionAlert,
  versionField,
  versionReads,
  writes,
} from "./support/attackPage";

type Page = Parameters<typeof importDialog>[0];
const queueImport = (page: Page) => button(importDialog(page), "Queue import");
const currentDialog = (page: Page, version = "19.1") =>
  dialog(page, `Make ATT&CK ${version} the current release?`);
const remapDialog = (page: Page) => dialog(page, "Remap reports to ATT&CK 20.1?");
const queueRemap = (page: Page) => button(remapDialog(page), "Queue remap");

const DOWN = "The service is not available. Nothing was changed. Try again in a while.";

test("'Import a release' opens the dialog, by mouse and by keyboard; 'Close' and Escape close it with the focus back; nothing is sent", async ({
  page,
  api,
}) => {
  await open(page, api);
  await importButton(page).click();
  const asking = importDialog(page);
  await expect(asking).toBeVisible();
  await expect(asking.getByRole("heading", { level: 2 })).toHaveText("Import an ATT&CK release");
  await expect(asking.locator("p")).toHaveText([
    "Queues a job that downloads one Enterprise ATT&CK release and stores its techniques. The release appears in the list when the job succeeds.",
    "Left unticked, ATT&CK 18.1 stays current.",
  ]);
  await expect(asking.locator("label")).toHaveText([
    "Version number",
    "Make it the current release when the import finishes",
  ]);
  await expect(versionField(page)).toHaveAttribute("placeholder", "for example 20.1");
  await expect(versionField(page)).toHaveAttribute("inputmode", "decimal");
  await expect(versionField(page)).toHaveValue("");
  await expect(currentBox(page)).not.toBeChecked();
  await expect(asking.locator("button")).toHaveText(["Close", "Queue import"]);
  // The Tab order: the field, the box, "Close", "Queue import".
  await versionField(page).focus();
  await page.keyboard.press("Tab");
  await expect(currentBox(page)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(currentBox(page)).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(button(asking, "Close")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(queueImport(page)).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(asking).toBeHidden();
  await expect(importButton(page)).toBeFocused();

  // By keyboard; what was typed and ticked is not kept from one opening to the next.
  await page.keyboard.press("Enter");
  await expect(asking).toBeVisible();
  await expect(currentBox(page)).not.toBeChecked();
  await versionField(page).fill("19.0");
  await page.keyboard.press("Escape");
  await expect(asking).toBeHidden();
  await expect(importButton(page)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(versionField(page)).toHaveValue("");
  expect(writes(api)).toEqual([]);
});

test("the import form refuses an empty version, one without both parts, a release that is imported and an import it has queued itself, under the field", async ({
  page,
  api,
}) => {
  await open(page, api);
  await importButton(page).click();
  const refused = async (typed: string, words: string) => {
    await versionField(page).fill(typed);
    await queueImport(page).click();
    await expect(versionAlert(page)).toHaveText(words);
    await expect(versionAlert(page)).toHaveAttribute("role", "alert");
    await expect(versionField(page)).toHaveAttribute("aria-describedby", "ar-ver-error");
    await expect(versionField(page)).toHaveAttribute("aria-invalid", "true");
    await expect(versionField(page)).toHaveCSS("border-top-color", "rgb(255, 154, 143)");
    // What was typed stays, to be corrected.
    await expect(versionField(page)).toHaveValue(typed);
  };
  await refused("", "Enter a version number.");
  await refused("   ", "Enter a version number.");
  for (const typed of ["20", "20.", ".1", "v20.1", "20.1.1", "20,1", "12345.1", "twenty"]) {
    await refused(typed, "Use a release number with both parts, such as 20.1.");
  }
  await refused("18.1", IMPORTED);
  await refused(" 20.1 ", IMPORTED);
  // Typing takes the refusal away.
  await versionField(page).fill("19.0");
  await expect(versionAlert(page)).toHaveCount(0);
  await expect(versionField(page)).not.toHaveAttribute("aria-invalid", "true");
  expect(writes(api)).toEqual([]);

  // An import this page queued and that has not ended.
  await page.keyboard.press("Enter");
  await expect(importDialog(page)).toBeHidden();
  await expect(told(page)).toHaveCount(1);
  await importButton(page).click();
  await refused("19.0", QUEUED);
  expect(imports(api)).toHaveLength(1);
});

test("'Queue import' sends the version once, and the job it queued is said on the page; the box sends 'make_current', and an unticked box sends nothing of it", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const gate = held<void>();
  api.answer("post", "/attack/imports", async (call) => {
    await gate.promise;
    return reply(service.import(call.body as { version: string }) as Job, 202);
  });
  await importButton(page).click();
  await versionField(page).fill("  19.0 ");
  await queueImport(page).click();
  await expectBusy(queueImport(page));
  await expect(versionField(page)).toHaveAttribute("readonly", "");
  // A second press, a double press and Enter in the field send nothing more.
  await queueImport(page).click({ force: true });
  await queueImport(page).dblclick({ force: true });
  await versionField(page).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => imports(api).length).toBe(1);
  const sent = imports(api)[0]!;
  expect(sent.method).toBe("post");
  expect(sent.path).toBe("/attack/imports");
  expect(sent.query).toEqual({});
  // The version without the spaces around it, and nothing else.
  expect(sent.body).toEqual({ version: "19.0" });
  await expect(told(page)).toHaveCount(0);

  gate.release();
  await expect(importDialog(page)).toBeHidden();
  await expect(importButton(page)).toBeFocused();
  await expect(told(page)).toHaveText([
    "Import of ATT&CK 19.0 is queued as job #432. It appears below when the job succeeds.Open the job",
  ]);
  await expect(told(page).locator("a")).toHaveAttribute("href", "/app/jobs?job=432");
  // The job is followed by itself; the release is not in the list yet.
  await expect.poll(() => jobReads(api).filter((call) => call.path === "/jobs/432").length).toBe(1);
  await expect(rows(page)).toHaveCount(4);

  // With the box ticked, by Enter in the field.
  await importButton(page).click();
  await versionField(page).fill("17.1");
  await currentBox(page).check();
  await versionField(page).press("Enter");
  await expect(importDialog(page)).toBeHidden();
  expect(imports(api)[1]!.body).toEqual({ version: "17.1", make_current: true });
  await expect(told(page)).toHaveText([
    "Import of ATT&CK 19.0 is queued as job #432. It appears below when the job succeeds.Open the job",
    "Import of ATT&CK 17.1 is queued as job #433. It appears below, as the current release, when the job succeeds.Open the job",
  ]);
  expect(writes(api)).toEqual(["POST /attack/imports", "POST /attack/imports"]);
});

test("with no release, the first import becomes current either way: the dialog and the notice say so, and the second does not", async ({
  page,
  api,
}) => {
  await open(page, api, { service: new Service({ releases: [], jobs: [] }) });
  // The empty state's own button opens the same dialog.
  await listPart(page).locator("> div button").click();
  await expect(importDialog(page).locator("p").last()).toHaveText(
    "No release is current yet, so this one becomes current either way.",
  );
  await versionField(page).fill("20.1");
  await queueImport(page).click();
  await expect(importDialog(page)).toBeHidden();
  await expect(listPart(page).locator("> div button")).toBeFocused();
  expect(imports(api)[0]!.body).toEqual({ version: "20.1" });
  await expect(told(page)).toHaveText([
    "Import of ATT&CK 20.1 is queued as job #432. It appears below, as the current release, when the job succeeds.Open the job",
  ]);
  await importButton(page).click();
  await versionField(page).fill("19.1");
  await queueImport(page).click();
  await expect(told(page).last()).toHaveText(
    "Import of ATT&CK 19.1 is queued as job #433. It appears below when the job succeeds.Open the job",
  );
});

test("an import is followed with its job every 5 seconds until it ends; when it succeeds its summary is said and the release is in the list", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true });
  await importButton(page).click();
  await page.clock.runFor(500);
  await versionField(page).fill("19.0");
  await queueImport(page).click();
  await closes(page, importDialog(page));
  const follows = () => jobReads(api).filter((call) => call.path === "/jobs/432");
  await expect.poll(() => follows().length).toBe(1);
  await until(page, () => expect(follows()).toHaveLength(2));
  await page.clock.runFor(3000);
  expect(follows()).toHaveLength(2);
  expect(versionReads(api)).toHaveLength(1);

  // A worker takes it.
  service.change(432, { state: "running", attempts: 1 });
  await until(page, () =>
    expect(told(page)).toHaveText(
      ["Import of ATT&CK 19.0 is running as job #432. It appears below when the job succeeds.Open the job"],
      SOON,
    ),
  );
  // It fails for a while and waits to be tried again.
  service.change(432, { state: "queued", error: ERRORS.network });
  await until(page, () =>
    expect(told(page)).toHaveText(
      [
        "Import of ATT&CK 19.0 is waiting to be tried again as job #432. It appears below when the job succeeds. A network request failed.Open the job",
      ],
      SOON,
    ),
  );
  await expect(told(page)).toHaveCSS("background-color", "rgb(22, 38, 63)");

  // It succeeds: the notice says what it stored, and the releases are read again.
  service.finishImport(432);
  await until(page, () =>
    expect(told(page)).toHaveText(
      [
        "ATT&CK 19.0 is imported, by job #432: 894 techniques stored, entities not seeded. The import succeeded with 1 warning.Open the job",
      ],
      SOON,
    ),
  );
  await expect(told(page)).toHaveCSS("background-color", "rgb(18, 48, 31)");
  await expect.poll(() => versionReads(api).length).toBe(2);
  await expect(listLabel(page)).toHaveText("Imported releases · 5");
  await expect(rows(page).locator("h3")).toHaveText(["20.1", "19.1", "19.0", "18.1", "16.1"]);
  expect(await cells(page, "19.0")).toEqual([
    "2026-07-14",
    "894",
    "0",
    "2026-11-11 14:40",
    "#432",
    "1 warning · entities not seeded",
    "Not loaded",
  ]);
  // It is no longer asked for as a job that is followed.
  const asked = follows().length;
  await page.clock.runFor(30_000);
  expect(follows().length).toBeLessThanOrEqual(asked + 1);
  // The release can now be refused by the form itself.
  await importButton(page).click();
  await page.clock.runFor(500);
  await versionField(page).fill("19.0");
  await queueImport(page).click();
  await expect(versionAlert(page)).toHaveText(IMPORTED);
  expect(imports(api)).toHaveLength(1);
});

test("an import whose job cannot be read for a while says so in a notice, beside how the import stood, and is read again", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true });
  await importButton(page).click();
  await page.clock.runFor(500);
  await versionField(page).fill("19.0");
  await queueImport(page).click();
  await closes(page, importDialog(page));
  const follows = () => jobReads(api).filter((call) => call.path === "/jobs/432");
  await expect.poll(() => follows().length).toBe(1);
  await expect(notices(page)).toHaveCount(0);

  // The service is down when the job is read again.
  api.answer("get", "/jobs/{job_id}", down);
  await until(page, () => expect(notices(page)).toHaveCount(1, SOON));
  await expect(notices(page).locator("strong")).toHaveText("The service is not available.");
  // How the import stood is still said.
  await expect(told(page)).toContainText(["Import of ATT&CK 19.0"]);

  // The service is back: the job is read again, and the notice goes.
  answerAttack(api, service);
  const before = follows().length;
  await until(page, () => expect(follows().length).toBeGreaterThan(before));
  await until(page, () => expect(notices(page)).toHaveCount(0, SOON));
});

test("an import that fails, one that is cancelled and one whose job is gone are said as they are, the failure in the job's own words as text", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true });
  const queue = async (version: string) => {
    await importButton(page).click();
    await page.clock.runFor(500);
    await versionField(page).fill(version);
    await queueImport(page).click();
    await closes(page, importDialog(page));
  };
  await queue("19.0");
  await queue("17.1");
  await queue("15.1");
  await expect(told(page)).toHaveCount(3);
  service.change(432, { state: "failed", error: `attack_release_not_found: ${MARKUP}` });
  service.change(433, { state: "cancelled" });
  service.jobs.delete(434);
  await until(page, () =>
    expect(told(page)).toHaveText(
      [
        `Import of ATT&CK 19.0 failed as job #432. ${MARKUP}Open the job`,
        "Import of ATT&CK 17.1 was cancelled as job #433.Open the job",
        "Job #434, the import of ATT&CK 15.1, was not found.Open the job",
      ],
      SOON,
    ),
  );
  await expect(told(page).first()).toHaveCSS("color", "rgb(255, 154, 143)");
  await expect(told(page).locator("img")).toHaveCount(0);
  await expect(told(page).first().locator("a")).toHaveAttribute("href", "/app/jobs?job=432");
  // None of them is asked for again.
  const asked = jobReads(api).length;
  await page.clock.runFor(30_000);
  expect(jobReads(api)).toHaveLength(asked);
  // A version whose import ended can be queued again.
  await queue("19.0");
  expect(imports(api).at(-1)!.body).toEqual({ version: "19.0" });
});

test("an import refused: the service's conflict beside the button, a field's error under the field, a failure that may pass as the notice in the dialog; what was typed stays", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  await importButton(page).click();
  await versionField(page).fill("19.0");
  await currentBox(page).check();
  const foot = importDialog(page).locator("form > div").last();
  // A conflict names no field: beside the button, in the service's words, as text.
  api.answer("post", "/attack/imports", () => conflict(`${QUEUED} ${MARKUP}`));
  // The releases are read again after it; until they have answered nothing can be sent.
  const gate = held<void>();
  api.answer("get", "/attack/versions", async () => {
    await gate.promise;
    return service.releases;
  });
  const reads = versionReads(api).length;
  await queueImport(page).click();
  await expect(foot.locator("[role=alert]")).toHaveText(`${QUEUED} ${MARKUP}`);
  await expect(importDialog(page).locator("button")).toHaveText(["Close"]);
  await expect.poll(() => versionReads(api).length).toBe(reads + 1);
  await versionField(page).press("Enter");
  expect(imports(api)).toHaveLength(1);
  gate.release();
  await expect(importDialog(page).locator("button")).toHaveText(["Close", "Queue import"]);
  await expect(importDialog(page).locator("img")).toHaveCount(0);
  await expect(versionAlert(page)).toHaveCount(0);
  await expect(versionField(page)).toHaveValue("19.0");
  await expect(currentBox(page)).toBeChecked();
  await expectBusy(queueImport(page), false);
  // An invalid version, as the service names its field: under the field.
  api.answer("post", "/attack/imports", () =>
    invalid("The request is not valid.", [{ field: "body.version", message: `Not a version. ${MARKUP}` }]),
  );
  await queueImport(page).click();
  await expect(versionAlert(page)).toHaveText(`Not a version. ${MARKUP}`);
  await expect(foot.locator("[role=alert]")).toHaveCount(0);
  // The service is down: the notice in the dialog, the page's own words.
  api.answer("post", "/attack/imports", down);
  await queueImport(page).click();
  await expect(importDialog(page).locator("[role=status]")).toHaveText(DOWN);
  await expect(versionAlert(page)).toHaveCount(0);
  api.answer("post", "/attack/imports", broken);
  await queueImport(page).click();
  await expect(importDialog(page).locator("[role=status]")).toHaveText(/^The service could not answer\./);
  // A key that may not.
  api.answer("post", "/attack/imports", forbidden);
  await queueImport(page).click();
  await expect(foot.locator("[role=alert]")).toHaveText(NOT_ALLOWED);
  // Each was the same request, sent once for its press.
  expect(imports(api)).toHaveLength(5);
  for (const call of imports(api)) expect(call.body).toEqual({ version: "19.0", make_current: true });
  await expect(told(page)).toHaveCount(0);
  await expect(versionField(page)).toHaveValue("19.0");
});

test("a key refused on an import opens the key dialog over the form, which keeps what was typed; nothing is sent again by itself", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true });
  await importButton(page).click();
  await page.clock.runFor(500);
  await versionField(page).fill("19.0");
  api.answer("post", "/attack/imports", unauthenticated);
  await queueImport(page).click();
  await keyAsked(page);
  // Escape closes the key dialog first; the form is as it was, with the way to a key.
  await page.keyboard.press("Escape");
  await closes(page, keyDialog(page));
  await expect(dialogs(page)).toHaveCount(1);
  await expect(page.locator("#ar-ver")).toHaveValue("19.0");
  await expect(page.locator("[role=dialog] button")).toHaveText(["Close", "Enter a key"]);
  await page.locator("[role=dialog] button", { hasText: "Enter a key" }).click();
  await keyAsked(page);
  answerAttack(api, service);
  await enterKey(page, "another-operator-key", OPERATOR);
  await expect(versionField(page)).toHaveValue("19.0");
  await page.clock.runFor(10_000);
  expect(imports(api)).toHaveLength(1);
  await queueImport(page).click();
  await closes(page, importDialog(page));
  expect(imports(api)).toHaveLength(2);
  expect(imports(api)[1]!.key).toBe("another-operator-key");
  await expect(told(page)).toHaveCount(1);
});

test("an import under way when its dialog is closed and opened again cannot be sent a second time; answered then, it is said on the page; a failure whose dialog is closed is said too", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  answerReports(api);
  let gate = held<void>();
  let fail = false;
  api.answer("post", "/attack/imports", async (call) => {
    await gate.promise;
    if (fail) return conflict(QUEUED);
    return reply(service.import(call.body as { version: string }) as Job, 202);
  });
  await importButton(page).click();
  await versionField(page).fill("19.0");
  await queueImport(page).click();
  await expect.poll(() => imports(api).length).toBe(1);
  await button(importDialog(page), "Close").click();
  await expect(importDialog(page)).toBeHidden();
  await importButton(page).click();
  await expectBusy(queueImport(page));
  await versionField(page).fill("17.1");
  await queueImport(page).click({ force: true });
  await versionField(page).press("Enter");
  expect(imports(api)).toHaveLength(1);
  gate.release();
  // The job is said; the dialog that is open now is another opening, and stays.
  await expect(told(page)).toHaveText([
    "Import of ATT&CK 19.0 is queued as job #432. It appears below when the job succeeds.Open the job",
  ]);
  await expect(importDialog(page)).toBeVisible();
  await expect(versionField(page)).toHaveValue("17.1");
  await expectBusy(queueImport(page), false);

  // A refusal that arrives after its dialog was closed: under the header.
  gate = held<void>();
  fail = true;
  await queueImport(page).click();
  await expect.poll(() => imports(api).length).toBe(2);
  await button(importDialog(page), "Close").click();
  gate.release();
  await expect(said(page)).toHaveText(`The import was not queued. ${QUEUED}`);
  await expect(told(page)).toHaveCount(1);

  // The page is left while an import is under way: nothing of it on the page shown.
  gate = held<void>();
  fail = false;
  await importButton(page).click();
  await versionField(page).fill("15.1");
  await queueImport(page).click();
  await expect.poll(() => imports(api).length).toBe(3);
  await page.keyboard.press("Escape");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Reports" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  gate.release();
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect(page.locator("main h1")).toHaveText("Report inventory · newest first");
  expect(jobReads(api).filter((call) => call.path === "/jobs/433")).toHaveLength(0);
});

test("'Make current' asks first, by mouse and by keyboard; 'Keep 18.1' and Escape close the dialog with the focus back; nothing is sent", async ({
  page,
  api,
}) => {
  await open(page, api);
  await makeButton(page, "19.1").click();
  const asking = currentDialog(page);
  await expect(asking).toBeVisible();
  await expect(asking.getByRole("heading", { level: 2 })).toHaveText("Make ATT&CK 19.1 the current release?");
  await expect(asking.locator("p")).toHaveText([
    "New technique mappings will be made against 19.1, and technique filters in search will be read against it. ATT&CK 18.1 stays imported.",
    "Mappings already made are not changed by this. Afterwards you can remap them to 19.1 from this page, or re-run technique mapping on a single report. You can switch back at any time.",
  ]);
  await expect(asking.locator("button")).toHaveText(["Keep 18.1", "Make 19.1 current"]);
  await button(asking, "Keep 18.1").click();
  await expect(asking).toBeHidden();
  await expect(makeButton(page, "19.1")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(asking).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(asking).toBeHidden();
  await expect(makeButton(page, "19.1")).toBeFocused();
  // Another row's button asks about its own release.
  await makeButton(page, "16.1").focus();
  await page.keyboard.press("Space");
  await expect(currentDialog(page, "16.1")).toBeVisible();
  expect(writes(api)).toEqual([]);
});

test("'Make 19.1 current' sends the request once; the release is current on the page at once, and the page says so", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const gate = held<void>();
  api.answer("post", "/attack/versions/{version}/current", async (call) => {
    await gate.promise;
    return service.makeCurrent(call.params["version"]!)!;
  });
  await makeButton(page, "19.1").click();
  const confirm = button(currentDialog(page), "Make 19.1 current");
  await confirm.click();
  await expectBusy(confirm);
  await confirm.click({ force: true });
  await confirm.dblclick({ force: true });
  await confirm.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => makes(api).length).toBe(1);
  const sent = makes(api)[0]!;
  expect(sent.method).toBe("post");
  expect(sent.path).toBe("/attack/versions/19.1/current");
  expect(sent.query).toEqual({});
  expect(sent.body).toBeNull();
  await expect(row(page, "18.1").locator("h3 + span")).toHaveText("current");

  const reads = versionReads(api).length;
  gate.release();
  await expect(currentDialog(page)).toBeHidden();
  await expect(told(page)).toHaveText(["ATT&CK 19.1 is now the current release."]);
  await expect(told(page)).toHaveCSS("background-color", "rgb(18, 48, 31)");
  await expect(currentPart(page).locator("p").first()).toHaveText("ATT&CK 19.1");
  await expect(row(page, "19.1").locator("h3 + span")).toHaveText("current");
  await expect(rows(page).locator("h3 + span")).toHaveCount(1);
  await expect(makeButton(page, "19.1")).toHaveCount(0);
  await expect(makeButton(page, "18.1")).toHaveCount(1);
  // The reports on 18.1 are now behind the current release.
  await expect(behind(page).first()).toHaveText("214 reports have mappings made against ATT&CK 18.1.");
  await expect(remapButton(page)).toHaveText("Remap to 19.1");
  await expect.poll(() => versionReads(api).length).toBe(reads + 1);
  expect(writes(api)).toEqual(["POST /attack/versions/19.1/current"]);

  // Opening a dialog takes the green line away, as the artboard does.
  await makeButton(page, "18.1").click();
  await expect(told(page)).toHaveCount(0);
  await expect(currentDialog(page, "18.1").locator("button")).toHaveText(["Keep 19.1", "Make 18.1 current"]);
});

test("'Make current' refused or failing: a release that is gone, the service down, a key that may not and a key refused, each in its place", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true });
  await makeButton(page, "19.1").click();
  await page.clock.runFor(500);
  const asking = currentDialog(page);
  const confirm = button(asking, "Make 19.1 current");
  api.answer("post", "/attack/versions/{version}/current", down);
  await confirm.click();
  await expect(asking.locator("[role=status]")).toHaveText(DOWN);
  api.answer("post", "/attack/versions/{version}/current", forbidden);
  await confirm.click();
  await expect(asking.locator("[role=alert]")).toHaveText(NOT_ALLOWED);
  await expect(asking.locator("[role=status]")).toHaveCount(0);

  // The key is refused: the key dialog over this one; nothing is sent again.
  api.answer("post", "/attack/versions/{version}/current", unauthenticated);
  await confirm.click();
  await keyAsked(page);
  answerAttack(api, service);
  await enterKey(page, "another-operator-key", OPERATOR);
  await expect(asking.locator("button")).toHaveText(["Keep 18.1", "Make 19.1 current"]);
  expect(makes(api)).toHaveLength(3);

  // The release is gone: the service's words beside the button, which is
  // withdrawn until the releases, read again, have answered.
  service.releases = service.releases.filter((one) => one.version !== "19.1");
  const gate = held<void>();
  api.answer("get", "/attack/versions", async () => {
    await gate.promise;
    return service.releases;
  });
  const reads = versionReads(api).length;
  await confirm.click();
  await expect(asking.locator("[role=alert]")).toHaveText("ATT&CK release not found.");
  await expect(asking.locator("button")).toHaveText(["Keep 18.1"]);
  await expect.poll(() => versionReads(api).length).toBe(reads + 1);
  await page.keyboard.press("Enter");
  expect(makes(api)).toHaveLength(4);
  gate.release();
  await expect(rows(page)).toHaveCount(3);
  await expect(asking.locator("[role=status]")).toHaveText("ATT&CK 19.1 is not among the imported releases.");
  await expect(asking.locator("button")).toHaveText(["Keep 18.1"]);
  await expect(row(page, "18.1").locator("h3 + span")).toHaveText("current");
  await expect(told(page)).toHaveCount(0);
});

test("'Make current' answered after its dialog was closed is on the page all the same; a dialog opened again meanwhile cannot send", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const gate = held<void>();
  api.answer("post", "/attack/versions/{version}/current", async (call) => {
    await gate.promise;
    return service.makeCurrent(call.params["version"]!)!;
  });
  await makeButton(page, "19.1").click();
  await button(currentDialog(page), "Make 19.1 current").click();
  await expect.poll(() => makes(api).length).toBe(1);
  await button(currentDialog(page), "Keep 18.1").click();
  await expect(currentDialog(page)).toBeHidden();
  await makeButton(page, "19.1").click();
  await expectBusy(button(currentDialog(page), "Make 19.1 current"));
  await button(currentDialog(page), "Make 19.1 current").click({ force: true });
  expect(makes(api)).toHaveLength(1);
  gate.release();
  await expect(row(page, "19.1").locator("h3 + span")).toHaveText("current");
  await expect(told(page)).toHaveText(["ATT&CK 19.1 is now the current release."]);
  // The dialog that is open says that there is nothing left to do.
  await expect(currentDialog(page).locator("[role=status]")).toHaveText(
    "ATT&CK 19.1 is the current release already.",
  );
  await expect(currentDialog(page).locator("button")).toHaveText(["Keep 19.1"]);
  expect(makes(api)).toHaveLength(1);
});

test("'Remap to 20.1' asks first, with the rules of the remap; 'Not now' and Escape close the dialog with the focus back; nothing is sent", async ({
  page,
  api,
}) => {
  await open(page, api, { service: new Service({ mode: "18.1 is behind 20.1" }) });
  await remapButton(page).click();
  const asking = remapDialog(page);
  await expect(asking).toBeVisible();
  await expect(asking.getByRole("heading", { level: 2 })).toHaveText("Remap reports to ATT&CK 20.1?");
  await expect(asking.locator("p")).toHaveText([
    "Carries the mappings made against 18.1 over to 20.1, following the changes ATT&CK itself records between releases. No model is used.",
    "To have the model map a report against 20.1 from scratch instead, re-run technique mapping on that report's page.",
  ]);
  await expect(asking.locator("li")).toHaveText([
    "A technique that is in use in 20.1 is carried over as it is.",
    "A revoked technique is replaced by the technique ATT&CK names as its replacement.",
    "A deprecated technique, or a revoked one with no usable replacement, is carried over under its own ID and marked for a check.",
    "A technique that is not in 20.1 at all keeps its 18.1 mapping, marked for a check.",
    "Two mappings of one behavior that end at the same technique become one, marked for a check.",
    "The replaced mappings are kept for the record. Behaviors, verified marks and campaign links are not touched.",
    "One job is queued for each report. A report that has a queued or running job is left out; queue the remap again later to pick it up. Reports already remapped are not queued twice.",
  ]);
  await expect(asking.locator("button")).toHaveText(["Not now", "Queue remap"]);
  await button(asking, "Not now").click();
  await expect(asking).toBeHidden();
  await expect(remapButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(asking).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(asking).toBeHidden();
  await expect(remapButton(page)).toBeFocused();
  expect(writes(api)).toEqual([]);
});

test("'Queue remap' sends the request once; the page says what was queued and what was left out, follows the remap, and 'Queue the remap again' asks again", async ({
  page,
  api,
}) => {
  const service = new Service({ mode: "18.1 is behind 20.1" });
  service.eligible = Array.from({ length: 211 }, (_, index) => index + 1);
  service.busy = [300, 301, 302];
  await open(page, api, { timed: true, service });
  const gate = held<void>();
  api.answer("post", "/attack/remaps", async () => {
    await gate.promise;
    return reply(service.remap() as ReturnType<Service["remap"]> & object, 202);
  });
  await remapButton(page).click();
  await page.clock.runFor(500);
  await queueRemap(page).click();
  await expectBusy(queueRemap(page));
  await queueRemap(page).click({ force: true });
  await queueRemap(page).dblclick({ force: true });
  await queueRemap(page).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => remaps(api).length).toBe(1);
  const sent = remaps(api)[0]!;
  expect(sent.method).toBe("post");
  expect(sent.path).toBe("/attack/remaps");
  expect(sent.query).toEqual({});
  expect(sent.body).toBeNull();
  await expect(remapNotice(page)).toHaveCount(0);

  const rounds = remapReads(api).length;
  gate.release();
  await closes(page, remapDialog(page));
  await expect(remapNotice(page)).toHaveText(
    "Remap to ATT&CK 20.1 is queued: one remap job for each of 211 reports. Each report moves to 20.1 when its job succeeds. 3 reports were left out because they had a job queued or running. Queue the remap again when those jobs have finished.Queue the remap againOpen Jobs",
  );
  await expect(remapNotice(page).locator("a")).toHaveAttribute("href", "/app/jobs");
  // The remap itself is not offered while this one is under way; its state is asked for at once.
  await expect(remapButton(page)).toHaveCount(0);
  await expect.poll(() => remapReads(api).length).toBe(rounds + 2);
  await until(page, () => expect(remapReads(api)).toHaveLength(rounds + 4));

  // Asked again while the three are still busy: no new jobs.
  await againButton(page).click();
  await expect(remapNotice(page)).toContainText("Asked again: no new jobs. The 3 reports are still busy.");
  await expect(againButton(page)).toHaveCount(1);
  expect(remaps(api)).toHaveLength(2);
  expect(remaps(api)[1]!.body).toBeNull();
  // Two of them are free now: asked again, they are queued, and one is left.
  service.eligible = [300, 301];
  service.busy = [302];
  await againButton(page).click();
  await expect(remapNotice(page)).toHaveText(
    "Remap to ATT&CK 20.1 is queued: one remap job for each of 213 reports. Each report moves to 20.1 when its job succeeds. 1 report was left out because it had a job queued or running. Queue the remap again when that job has finished.Queue the remap againOpen Jobs",
  );
  // The last one: nothing is left out, and nothing more to ask.
  service.eligible = [302];
  service.busy = [];
  await againButton(page).click();
  await expect(remapNotice(page)).toHaveText(
    "Remap to ATT&CK 20.1 is queued: one remap job for each of 214 reports. Each report moves to 20.1 when its job succeeds.Open Jobs",
  );
  await expect(againButton(page)).toHaveCount(0);
  expect(remaps(api)).toHaveLength(4);

  // The jobs end: after two rounds with none, the remap is over and the page is read again.
  service.finishRemap();
  const reads = versionReads(api).length;
  await until(page, () =>
    expect(remapNotice(page)).toHaveText("The remap is over: no remap job is queued or running.Open Jobs", SOON),
  );
  await expect.poll(() => versionReads(api).length).toBe(reads + 1);
  await expect(behind(page).first()).toHaveText("All 214 mapped reports are on ATT&CK 20.1.");
  await expect(remapButton(page)).toHaveCount(0);
  expect(writes(api)).toEqual(Array.from({ length: 4 }, () => "POST /attack/remaps"));
});

test("a remap that queues nothing, one report, and only reports that are busy: the page says which", async ({
  page,
  api,
}) => {
  const service = new Service({ mode: "18.1 is behind 20.1" });
  await open(page, api, { service });
  const queue = async () => {
    await remapButton(page).click();
    await queueRemap(page).click();
    await expect(remapDialog(page)).toBeHidden();
  };
  await queue();
  await expect(remapNotice(page)).toHaveText(
    "Nothing was queued: no report has mappings to carry over to ATT&CK 20.1.Open Jobs",
  );
  // Nothing is under way, so the remap can be asked for again.
  await expect(remapButton(page)).toHaveText("Remap to 20.1");
  service.busy = [7];
  await queue();
  await expect(remapNotice(page)).toHaveText(
    "No remap job was queued for ATT&CK 20.1. 1 report was left out because it had a job queued or running. Queue the remap again when that job has finished.Queue the remap againAsked again: no new jobs. The 1 report is still busy.Open Jobs",
  );
  service.eligible = [7];
  service.busy = [];
  await againButton(page).click();
  await expect(remapNotice(page)).toHaveText(
    "Remap to ATT&CK 20.1 is queued: one remap job for 1 report. The report moves to 20.1 when its job succeeds.Open Jobs",
  );
  await expect(remapButton(page)).toHaveCount(0);
  expect(remaps(api)).toHaveLength(3);
});

test("a remap refused or failing: no current release, the service down, a key that may not and a key refused, each in its place; 'Queue the remap again' the same", async ({
  page,
  api,
}) => {
  const service = new Service({ mode: "18.1 is behind 20.1" });
  service.busy = [7];
  await open(page, api, { timed: true, service });
  await remapButton(page).click();
  await page.clock.runFor(500);
  const asking = remapDialog(page);
  api.answer("post", "/attack/remaps", down);
  await queueRemap(page).click();
  await expect(asking.locator("[role=status]")).toHaveText(DOWN);
  api.answer("post", "/attack/remaps", forbidden);
  await queueRemap(page).click();
  await expect(asking.locator("[role=alert]")).toHaveText(NOT_ALLOWED);
  api.answer("post", "/attack/remaps", unauthenticated);
  await queueRemap(page).click();
  await keyAsked(page);
  answerAttack(api, service);
  await enterKey(page, "another-operator-key", OPERATOR);
  expect(remaps(api)).toHaveLength(3);
  await expect(asking.locator("button")).toHaveText(["Not now", "Queue remap"]);

  // The service says the page is out of date: its words beside the button,
  // which is withdrawn until the releases have been read again.
  api.answer("post", "/attack/remaps", () => conflict(`${NO_CURRENT} ${MARKUP}`));
  const gate = held<void>();
  api.answer("get", "/attack/versions", async () => {
    await gate.promise;
    return service.releases;
  });
  const reads = versionReads(api).length;
  await queueRemap(page).click();
  await expect(asking.locator("[role=alert]")).toHaveText(`${NO_CURRENT} ${MARKUP}`);
  await expect(asking.locator("img")).toHaveCount(0);
  await expect(asking.locator("button")).toHaveText(["Not now"]);
  await expect.poll(() => versionReads(api).length).toBe(reads + 1);
  gate.release();
  await expect(asking.locator("button")).toHaveText(["Not now", "Queue remap"]);

  // Queued with a report left out; then "Queue the remap again" fails.
  answerAttack(api, service);
  await queueRemap(page).click();
  await closes(page, asking);
  await expect(againButton(page)).toHaveCount(1);
  api.answer("post", "/attack/remaps", down);
  await againButton(page).click();
  await expect(notices(page)).toHaveText([DOWN]);
  await expectBusy(againButton(page), false);
  api.answer("post", "/attack/remaps", () => refuse(409, "conflict", NO_CURRENT));
  await againButton(page).click();
  await expect(remapNotice(page).locator("[role=alert]")).toHaveText(NO_CURRENT);
  await expect(notices(page)).toHaveCount(0);
  expect(remaps(api)).toHaveLength(7);
});

test("a remap answered after its dialog was closed is said on the page; a dialog opened again meanwhile cannot send; after the page was left nothing is followed", async ({
  page,
  api,
}) => {
  const service = new Service({ mode: "18.1 is behind 20.1" });
  service.eligible = [1, 2];
  await open(page, api, { service });
  answerReports(api);
  let gate = held<void>();
  api.answer("post", "/attack/remaps", async () => {
    await gate.promise;
    return reply(service.remap() as ReturnType<Service["remap"]> & object, 202);
  });
  await remapButton(page).click();
  await queueRemap(page).click();
  await expect.poll(() => remaps(api).length).toBe(1);
  await button(remapDialog(page), "Not now").click();
  await expect(remapDialog(page)).toBeHidden();
  await remapButton(page).click();
  await expectBusy(queueRemap(page));
  await queueRemap(page).click({ force: true });
  expect(remaps(api)).toHaveLength(1);
  gate.release();
  await expect(remapNotice(page)).toHaveText(
    "Remap to ATT&CK 20.1 is queued: one remap job for each of 2 reports. Each report moves to 20.1 when its job succeeds.Open Jobs",
  );
  await page.keyboard.press("Escape");
  await expect(remapDialog(page)).toBeHidden();

  // The page is left while "again" would be under way: nothing follows on the page shown.
  gate = held<void>();
  service.finishRemap();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Reports" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  const asked = remapReads(api).length;
  gate.release();
  await page.waitForTimeout(300);
  expect(remapReads(api)).toHaveLength(asked);
  await expect(page.locator("main h1")).toHaveText("Report inventory · newest first");
});
