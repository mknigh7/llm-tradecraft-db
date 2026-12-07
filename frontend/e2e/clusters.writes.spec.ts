// What changes a cluster (the canvas's Clusters artboard): "New cluster"
// with the name clash under the field, "Rename", "Save notes", and a report
// put in, moved and taken out. Each write's request is asserted whole.
import type { Page } from "@playwright/test";
import { answerCampaigns } from "./data/campaigns";
import { BUILD_NOTES, K, NAME_TAKEN, notFound, R } from "./data/clusters";
import { READER } from "./data/keys";
import { expect, held, keyDialog, setVisible, test } from "./fixtures";
import {
  assigns,
  broken,
  button,
  closes,
  cluster,
  clusterName,
  clusterReads,
  conflict,
  creates,
  dialog,
  down,
  enterKey,
  evidence,
  expectBusy,
  findButton,
  findField,
  finds,
  forbidden,
  found,
  foundRow,
  invalid,
  keyAsked,
  limited,
  listNote,
  listReads,
  MARKUP,
  member,
  members,
  membersBlock,
  newAlert,
  newButton,
  newField,
  newForm,
  NOT_ALLOWED,
  notes,
  notices,
  open,
  panel,
  removeButton,
  renameButton,
  row,
  rows,
  said,
  saveButton,
  shownRow,
  unauthenticated,
  under,
  until,
  updates,
  writes,
} from "./support/clustersPage";

const NO_KEY = "No key is in use, so nothing can be changed here.";
const LESSER = "This key cannot change anything here: an operator key is needed.";
const SUPPLY = "Supply chain implant in build pipelines";
const MIRROR = "Build pipeline compromise (mirror copy)";
const SIGNED = "Signed update abused after maintainer account takeover";

const warned = (page: Page) =>
  page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
const leaveDialog = (page: Page) => page.getByRole("dialog", { name: "Leave this page?" });

test("'New cluster' opens the form, by mouse and by keyboard; 'Cancel', the button again and Escape close it with the focus back; it refuses an empty name itself", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(newForm(page)).toHaveCount(0);
  await newButton(page).click();
  await expect(newButton(page)).toHaveAttribute("aria-expanded", "true");
  await expect(newForm(page).locator("label")).toHaveText("Name of the new cluster");
  await expect(newForm(page).locator("button")).toHaveText(["Create cluster", "Cancel"]);
  await expect(newField(page)).toBeFocused();
  // The form stands between the header and the two columns.
  expect(
    await page.locator("main > *").evaluateAll((parts) => parts.map((part) => part.tagName)),
  ).toEqual(["DIV", "DIV", "FORM", "DIV"]);

  // An empty name, and one of spaces: the form's own words, under the field.
  await button(newForm(page), "Create cluster").click();
  await expect(newAlert(page)).toHaveText("Give the cluster a name.");
  await expect(newField(page)).toHaveAttribute("aria-invalid", "true");
  await expect(newField(page)).toHaveAttribute("aria-describedby", "cl-new-error");
  await newField(page).fill("   ");
  await expect(newAlert(page)).toHaveCount(0);
  await newField(page).press("Enter");
  await expect(newAlert(page)).toHaveText("Give the cluster a name.");

  await button(newForm(page), "Cancel").click();
  await expect(newForm(page)).toHaveCount(0);
  await expect(newButton(page)).toBeFocused();
  // By keyboard; what was typed before is gone.
  await page.keyboard.press("Enter");
  await expect(newField(page)).toBeFocused();
  await expect(newField(page)).toHaveValue("");
  await expect(newAlert(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(newForm(page)).toHaveCount(0);
  await expect(newButton(page)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(newForm(page)).toBeVisible();
  await newButton(page).click();
  await expect(newForm(page)).toHaveCount(0);
  expect(writes(api)).toEqual([]);
});

test("'Create cluster' sends the name once, without the spaces around it: a second press, a double press and Enter send nothing more; the new cluster is in the list and opened", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  await newButton(page).click();
  await newField(page).fill("  Token theft from pipelines ");
  const gate = held<void>();
  api.answer("post", "/clusters", async (call) => {
    await gate.promise;
    return service.create((call.body as { name: string }).name)!;
  });
  const create = button(newForm(page), "Create cluster");
  await create.click();
  await expectBusy(create);
  await expect(newField(page)).toHaveAttribute("readonly", "");
  await create.click({ force: true });
  await create.dblclick({ force: true });
  await newField(page).press("Enter");
  await expect.poll(() => creates(api).length).toBe(1);
  expect(creates(api)[0]!.body).toEqual({ name: "Token theft from pipelines" });
  expect(creates(api)[0]!.query).toEqual({});
  await expect(rows(page)).toHaveCount(3);

  gate.release();
  await expect(page).toHaveURL(/\/app\/clusters\/10$/);
  await expect(newForm(page)).toHaveCount(0);
  await expect(newButton(page)).toBeFocused();
  await expect(rows(page)).toHaveText([
    "Token theft from pipelines0 reports",
    "Build pipeline intrusions3 reports",
    "Mail tenant consent phishing2 reports",
    "Hypervisor ransomware, autumn 20260 reports",
  ]);
  await expect(listNote(page)).toHaveText("4 clusters");
  await expect(shownRow(page)).toHaveText(["Token theft from pipelines0 reports"]);
  await expect(clusterName(page)).toHaveText("Token theft from pipelines");
  await expect(notes(page)).toHaveValue("");
  await expect(membersBlock(page).locator("p")).toHaveText("No reports yet. Find one below to add it.");
  await expect.poll(() => listReads(api).length).toBe(2);
  expect(creates(api)).toHaveLength(1);
  expect(writes(api)).toEqual(["POST /clusters"]);
  // Back leads to the cluster the new one was made from.
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/app/clusters/${K.build}$`));
  await expect(clusterName(page)).toHaveText("Build pipeline intrusions");
});

test("a name in use shows under the field, in the service's words; the name stays, and typing takes the message off; the service's other refusals", async ({
  page,
  api,
}) => {
  await open(page, api);
  await newButton(page).click();
  await newField(page).fill("mail tenant consent PHISHING");
  const create = button(newForm(page), "Create cluster");
  await create.click();
  await expect(newAlert(page)).toHaveText(NAME_TAKEN);
  await expect(newField(page)).toHaveAttribute("aria-invalid", "true");
  await expect(newField(page)).toHaveAttribute("aria-describedby", "cl-new-error");
  await expect(newField(page)).toHaveValue("mail tenant consent PHISHING");
  await expect(newForm(page).locator("span[role=alert]")).toHaveCount(0);
  await expect(notices(page)).toHaveCount(0);
  await expect(rows(page)).toHaveCount(3);
  await expect(page).toHaveURL(new RegExp(`/app/clusters/${K.build}$`));
  await expectBusy(create, false);
  expect(creates(api).map((call) => call.body)).toEqual([{ name: "mail tenant consent PHISHING" }]);
  await newField(page).fill("mail tenant consent");
  await expect(newAlert(page)).toHaveCount(0);

  api.answer("post", "/clusters", () => conflict(`Taken. ${MARKUP}`, "body.name"));
  await create.click();
  await expect(newAlert(page)).toHaveText(`Taken. ${MARKUP}`);
  await expect(newForm(page).locator("img, strong, a")).toHaveCount(0);

  api.answer("post", "/clusters", () =>
    invalid("The request is not valid.", [{ field: "body.name", message: "Not one line." }]),
  );
  await create.click();
  await expect(newAlert(page)).toHaveText("Not one line.");

  api.answer("post", "/clusters", forbidden);
  await create.click();
  await expect(newForm(page).locator("span[role=alert]")).toHaveText(NOT_ALLOWED);
  await expect(newAlert(page)).toHaveCount(0);

  for (const [answer, words] of [
    [down, /^The service is not available\./],
    [broken, /^The service could not answer\./],
    [() => limited(30), /^Too many requests\./],
  ] as const) {
    api.answer("post", "/clusters", answer);
    await create.click();
    await expect(newForm(page).locator("[role=status]")).toHaveText(words);
    await expect(newForm(page).locator("span[role=alert]")).toHaveCount(0);
    await expectBusy(create, false);
  }
  expect(creates(api)).toHaveLength(7);
  await expect(newField(page)).toHaveValue("mail tenant consent");
  await expect(rows(page)).toHaveCount(3);
  // Nothing was read again: none of these changed anything.
  expect(listReads(api)).toHaveLength(1);
});

test("a cluster created after another cluster was opened is listed and not opened; one created after the page was left changes nothing on the page that is shown", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  answerCampaigns(api);
  const gate = { now: held<void>() };
  api.answer("post", "/clusters", async (call) => {
    await gate.now.promise;
    return service.create((call.body as { name: string }).name)!;
  });
  await newButton(page).click();
  await newField(page).fill("First");
  await button(newForm(page), "Create cluster").click();
  await expect.poll(() => creates(api).length).toBe(1);
  // Another cluster is opened meanwhile: the name typed is asked about.
  await row(page, "Mail tenant consent phishing").click();
  await leaveDialog(page).getByRole("button", { name: "Leave without saving" }).click();
  await expect(clusterName(page)).toHaveText("Mail tenant consent phishing");
  gate.now.release();
  await expect(rows(page)).toHaveCount(4);
  await expect(rows(page).first()).toHaveText("First0 reports");
  await expect(newForm(page)).toHaveCount(0);
  // The cluster shown and the address are as they were.
  await expect(page).toHaveURL(new RegExp(`/app/clusters/${K.mail}$`));
  await expect(clusterName(page)).toHaveText("Mail tenant consent phishing");
  await expect(shownRow(page)).toHaveText(["Mail tenant consent phishing2 reports"]);

  // The page is left while a second one is under way.
  gate.now = held<void>();
  await newButton(page).click();
  await newField(page).fill("Second");
  await button(newForm(page), "Create cluster").click();
  await expect.poll(() => creates(api).length).toBe(2);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Campaigns" }).click();
  await leaveDialog(page).getByRole("button", { name: "Leave without saving" }).click();
  await expect(page.locator("main h1")).toHaveText("Campaigns");
  const lists = listReads(api).length;
  const before = api.log().length;
  gate.now.release();
  await expect.poll(() => service.clusters.size).toBe(5);
  await expect(page).toHaveURL(/\/app\/campaigns$/);
  await expect(page.locator("main h1")).toHaveText("Campaigns");
  await expect(page.locator("main [role=alert]")).toHaveCount(0);
  expect(listReads(api)).toHaveLength(lists);
  expect(api.log()).toHaveLength(before);
});

test("a cluster answered after its form was closed: it is listed, a refusal is said under the header, and a form opened meanwhile cannot send", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  let gate = held<void>();
  let refuse = false;
  api.answer("post", "/clusters", async (call) => {
    await gate.promise;
    return refuse ? conflict(NAME_TAKEN, "body.name") : service.create((call.body as { name: string }).name)!;
  });
  await newButton(page).click();
  await newField(page).fill("First");
  await button(newForm(page), "Create cluster").click();
  await button(newForm(page), "Cancel").click();
  await expect(newForm(page)).toHaveCount(0);
  // Opened again while the request is under way: it cannot send.
  await newButton(page).click();
  await expectBusy(button(newForm(page), "Create cluster"));
  await newField(page).fill("Meanwhile");
  await button(newForm(page), "Create cluster").click({ force: true });
  await newField(page).press("Enter");
  expect(creates(api)).toHaveLength(1);
  gate.release();
  await expect(rows(page).first()).toHaveText("First0 reports");
  // The form opened meanwhile stays, with its text; the cluster shown too.
  await expect(newField(page)).toHaveValue("Meanwhile");
  await expectBusy(button(newForm(page), "Create cluster"), false);
  await expect(page).toHaveURL(new RegExp(`/app/clusters/${K.build}$`));
  await expect(clusterName(page)).toHaveText("Build pipeline intrusions");

  // A refusal that arrives after "Cancel" is said under the header.
  gate = held<void>();
  refuse = true;
  await button(newForm(page), "Create cluster").click();
  await button(newForm(page), "Cancel").click();
  gate.release();
  await expect(said(page)).toHaveText(`The cluster was not created. ${NAME_TAKEN}`);
  expect(creates(api)).toHaveLength(2);
  // Opening the form again takes the line off.
  await newButton(page).click();
  await expect(said(page)).toHaveCount(0);
});

test("a key refused on 'Create cluster': the key dialog opens, the name stays, and nothing is sent again by itself; under a reader's key it stays to be read and cannot be sent", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  await newButton(page).click();
  await newField(page).fill("Typed and not sent");
  api.answer("post", "/clusters", unauthenticated);
  await button(newForm(page), "Create cluster").click();
  await keyAsked(page);
  await expect(keyDialog(page)).toBeVisible();
  await expect(newForm(page)).toContainText(NO_KEY);
  await expect(newField(page)).toHaveValue("Typed and not sent");

  api.answer("get", "/keys/current", READER);
  await enterKey(page, "a-reader-key", READER);
  await expect(newForm(page)).toContainText(LESSER);
  await expect(button(newForm(page), "Create cluster")).toHaveCount(0);
  await expect(newField(page)).toHaveValue("Typed and not sent");
  await newField(page).press("Enter");
  await page.clock.runFor(1000);
  expect(creates(api)).toHaveLength(1);
  // The page read its list again under the new key.
  await expect.poll(() => listReads(api).length).toBe(2);
});

test("'Rename' opens the name in a dialog, by mouse and by keyboard; it is saved once and shown in the heading and the list; an empty name, the same name and a name in use", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true });
  await renameButton(page).focus();
  await page.keyboard.press("Enter");
  await page.clock.runFor(500);
  const box = dialog(page, "Rename cluster");
  await expect(box).toBeVisible();
  const name = box.getByLabel("Name", { exact: true });
  await expect(name).toHaveValue("Build pipeline intrusions");
  // Escape closes it, sends nothing, and the focus is back on "Rename".
  await page.keyboard.press("Escape");
  await closes(page, box);
  await expect(renameButton(page)).toBeFocused();

  await renameButton(page).click();
  await page.clock.runFor(500);
  const save = button(box, "Rename");
  // The same name: closed, nothing sent.
  await save.click();
  await closes(page, box);
  expect(writes(api)).toEqual([]);

  await renameButton(page).click();
  await page.clock.runFor(500);
  await name.fill("  ");
  await name.press("Enter");
  await expect(box.locator("div[role=alert]")).toHaveText("Give the cluster a name.");
  await expect(name).toHaveAttribute("aria-invalid", "true");
  // A name another cluster has, ignoring case: the service's words under the field.
  await name.fill("MAIL TENANT consent phishing");
  await name.press("Enter");
  await expect(box.locator("div[role=alert]")).toHaveText(NAME_TAKEN);
  await expect(name).toHaveValue("MAIL TENANT consent phishing");
  expect(updates(api).map((call) => call.body)).toEqual([{ name: "MAIL TENANT consent phishing" }]);
  await expect(clusterName(page)).toHaveText("Build pipeline intrusions");
  // A clash is the form's to correct: the cluster is not read again for it.
  expect(clusterReads(api)).toHaveLength(1);

  const gate = held<void>();
  api.answer("patch", "/clusters/{cluster_id}", async (call) => {
    await gate.promise;
    return service.update(K.build, call.body as { name: string })!;
  });
  await name.fill(" Build and release intrusions ");
  await expect(box.locator("div[role=alert]")).toHaveCount(0);
  await save.click();
  await expectBusy(save);
  await expect(name).toHaveAttribute("readonly", "");
  await save.click({ force: true });
  await save.dblclick({ force: true });
  await name.press("Enter");
  await expect.poll(() => updates(api).length).toBe(2);
  expect(updates(api)[1]!.path).toBe(`/clusters/${K.build}`);
  expect(updates(api)[1]!.body).toEqual({ name: "Build and release intrusions" });
  gate.release();
  await closes(page, box);
  await expect(clusterName(page)).toHaveText("Build and release intrusions");
  await expect(cluster(page)).toHaveAttribute("aria-label", "Build and release intrusions");
  await expect(rows(page).first()).toHaveText("Build and release intrusions3 reports");
  await expect(renameButton(page)).toBeFocused();
  // The notes are as they were, and both reads were made again.
  await expect(notes(page)).toHaveValue(BUILD_NOTES);
  await expect.poll(() => clusterReads(api).length).toBe(2);
  await expect.poll(() => listReads(api).length).toBe(2);
  expect(updates(api)).toHaveLength(2);
});

test("the service's refusals of a name: beside the buttons, the notice in the dialog; a key refused keeps the name; a name typed is asked about before the page is left", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  await row(page, "Mail tenant consent phishing").click();
  await expect(clusterName(page)).toHaveText("Mail tenant consent phishing");
  await renameButton(page).click();
  await page.clock.runFor(500);
  const box = under(page, "Rename cluster");
  const name = box.locator("input");
  const save = button(box, "Rename");
  await expect.poll(() => warned(page)).toBe(false);
  await name.fill("Consent phishing");
  await expect.poll(() => warned(page)).toBe(true);

  api.answer("patch", "/clusters/{cluster_id}", () => invalid(`A cluster has a name. ${MARKUP}`));
  await save.click();
  await expect(box.locator("span[role=alert]")).toHaveText(`A cluster has a name. ${MARKUP}`);
  await expect(box.locator("img, strong")).toHaveCount(0);
  api.answer("patch", "/clusters/{cluster_id}", forbidden);
  await save.click();
  await expect(box.locator("span[role=alert]")).toHaveText(NOT_ALLOWED);
  api.answer("patch", "/clusters/{cluster_id}", down);
  await save.click();
  await expect(box.locator("[role=status]")).toHaveText(/^The service is not available\./);
  await expect(box.locator("span[role=alert]")).toHaveCount(0);

  // Back: the application asks, over the dialog; Escape closes the question first.
  await page.goBack();
  await expect(async () => {
    await page.clock.runFor(200);
    await expect(leaveDialog(page)).toBeVisible({ timeout: 500 });
  }).toPass();
  await page.keyboard.press("Escape");
  await closes(page, leaveDialog(page));
  await expect(name).toHaveValue("Consent phishing");

  api.answer("patch", "/clusters/{cluster_id}", unauthenticated);
  await save.click();
  await keyAsked(page);
  await expect(box).toContainText(NO_KEY);
  await expect(name).toHaveValue("Consent phishing");
  api.answer("get", "/keys/current", READER);
  await enterKey(page, "a-reader-key", READER);
  await expect(box).toContainText(LESSER);
  await expect(save).toHaveCount(0);
  await name.press("Enter");
  await page.clock.runFor(1000);
  expect(updates(api)).toHaveLength(4);
  await expect(page.locator("main section h2")).toHaveText("Mail tenant consent phishing");
});

test("'Save notes' sends the notes once and says so; emptied notes are sent as null; unchanged notes send nothing; a read made meanwhile does not replace what is typed", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  // Unchanged: nothing is sent.
  await saveButton(page).click();
  expect(writes(api)).toEqual([]);
  await expect.poll(() => warned(page)).toBe(false);

  await notes(page).fill("Two reports, one intrusion.\nThe third is a mirror.");
  await expect.poll(() => warned(page)).toBe(true);
  // The tab seen again: the cluster is read again, and the text typed stays.
  await setVisible(page, false);
  await setVisible(page, true);
  await expect.poll(() => clusterReads(api).length).toBe(2);
  await expect(notes(page)).toHaveValue("Two reports, one intrusion.\nThe third is a mirror.");

  const gate = held<void>();
  api.answer("patch", "/clusters/{cluster_id}", async (call) => {
    await gate.promise;
    return service.update(K.build, call.body as { notes: string | null })!;
  });
  await saveButton(page).click();
  await expectBusy(saveButton(page));
  await expect(notes(page)).toHaveAttribute("readonly", "");
  await saveButton(page).click({ force: true });
  await saveButton(page).dblclick({ force: true });
  await expect.poll(() => updates(api).length).toBe(1);
  expect(updates(api)[0]!.path).toBe(`/clusters/${K.build}`);
  expect(updates(api)[0]!.body).toEqual({ notes: "Two reports, one intrusion.\nThe third is a mirror." });
  await expect(panel(page).locator("span[role=status]")).toHaveCount(0);
  gate.release();
  await expect(panel(page).locator("span[role=status]")).toHaveText("Notes saved.");
  await expectBusy(saveButton(page), false);
  await expect(notes(page)).toHaveValue("Two reports, one intrusion.\nThe third is a mirror.");
  await expect.poll(() => warned(page)).toBe(false);
  await expect.poll(() => clusterReads(api).length).toBe(3);
  expect(updates(api)).toHaveLength(1);

  // Changed again: "Notes saved." goes; emptied notes are null.
  await notes(page).fill("   ");
  await expect(panel(page).locator("span[role=status]")).toHaveCount(0);
  await saveButton(page).click();
  await expect(panel(page).locator("span[role=status]")).toHaveText("Notes saved.");
  await expect(notes(page)).toHaveValue("");
  expect(updates(api)[1]!.body).toEqual({ notes: null });
  // The name was not sent with either.
  await expect(clusterName(page)).toHaveText("Build pipeline intrusions");
  expect(writes(api)).toEqual([`PATCH /clusters/${K.build}`, `PATCH /clusters/${K.build}`]);
});

test("the service's refusals of the notes: under the field, beside the button, the notice at the top; a key refused keeps the text, which a reader's key cannot save; notes typed are asked about before another cluster is opened", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  await notes(page).fill("Typed and not saved.");
  const route = "/clusters/{cluster_id}";

  api.answer("patch", route, () =>
    invalid("The request is not valid.", [{ field: "body.notes", message: `Too long. ${MARKUP}` }]),
  );
  await saveButton(page).click();
  await expect(page.locator("#cl-notes-error")).toHaveText(`Too long. ${MARKUP}`);
  await expect(notes(page)).toHaveAttribute("aria-invalid", "true");
  await expect(panel(page).locator("img, strong")).toHaveCount(0);
  api.answer("patch", route, forbidden);
  await saveButton(page).click();
  await expect(panel(page).locator("span[role=alert]")).toHaveText(NOT_ALLOWED);
  await expect(page.locator("#cl-notes-error")).toHaveCount(0);
  api.answer("patch", route, () => limited(30));
  await saveButton(page).click();
  await expect(notices(page)).toHaveText([/^Too many requests\./]);
  await expect(panel(page).locator("span[role=alert]")).toHaveCount(0);
  expect(updates(api)).toHaveLength(3);
  await expect(notes(page)).toHaveValue("Typed and not saved.");

  // Another cluster: the application asks first, and "Stay" keeps the text.
  await row(page, "Mail tenant consent phishing").click();
  await expect(async () => {
    await page.clock.runFor(200);
    await expect(leaveDialog(page)).toBeVisible({ timeout: 500 });
  }).toPass();
  await leaveDialog(page).getByRole("button", { name: "Stay on the page" }).click();
  await closes(page, leaveDialog(page));
  await expect(clusterName(page)).toHaveText("Build pipeline intrusions");
  await expect(notes(page)).toHaveValue("Typed and not saved.");

  api.answer("patch", route, unauthenticated);
  await saveButton(page).click();
  await keyAsked(page);
  await expect(page.locator("main section > form")).toContainText(NO_KEY);
  await expect(page.locator("#cl-notes")).toHaveValue("Typed and not saved.");
  api.answer("get", "/keys/current", READER);
  await enterKey(page, "a-reader-key", READER);
  await expect(panel(page)).toContainText(LESSER);
  await expect(saveButton(page)).toHaveCount(0);
  await expect(renameButton(page)).toHaveCount(0);
  await expect(notes(page)).toHaveValue("Typed and not saved.");
  await expect(notes(page)).toHaveAttribute("readonly", "");
  await page.clock.runFor(1000);
  expect(updates(api)).toHaveLength(4);
});

test("'Remove' takes a report out of the cluster at once: one request, the row, the numbers and its evidence gone, the focus on the next row; by keyboard too", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const gate = held<void>();
  api.answer("put", "/reports/{report_id}/cluster", async (call) => {
    await gate.promise;
    return service.assign(Number(call.params["report_id"]), (call.body as { cluster_id: null }).cluster_id);
  });
  const remove = removeButton(page, MIRROR);
  await remove.click();
  await expectBusy(remove);
  await remove.click({ force: true });
  await remove.dblclick({ force: true });
  await expect.poll(() => assigns(api).length).toBe(1);
  expect(assigns(api)[0]!.path).toBe(`/reports/${R.mirror}/cluster`);
  expect(assigns(api)[0]!.body).toEqual({ cluster_id: null });
  await expect(members(page)).toHaveCount(3);
  // The other rows can be pressed meanwhile: each is a place of its own.
  await expectBusy(removeButton(page, SUPPLY), false);

  gate.release();
  await expect(members(page)).toHaveText([
    `${SUPPLY}Sample Publisher Five · 2026-10-22Remove`,
    `${SIGNED}Sample Publisher Two · 2026-10-18Remove`,
  ]);
  await expect(membersBlock(page).locator("h3")).toHaveText("Reports in this cluster · 2");
  await expect(rows(page).first()).toHaveText("Build pipeline intrusions2 reports");
  await expect(removeButton(page, SIGNED)).toBeFocused();
  await expect(page.locator("main section h3 + span")).toHaveText(
    "The active behaviors and technical details of the 2 reports, each with the report it is from. Nothing is merged or stored.",
  );
  await expect(evidence(page)).toHaveText([/Supply chain implant/, /Supply chain implant/, /Signed update abused/]);
  await expect.poll(() => clusterReads(api).length).toBe(2);
  await expect.poll(() => listReads(api).length).toBe(2);

  // By keyboard, to the last report: the focus goes to the row before, then the field.
  await page.keyboard.press("Enter");
  await expect(members(page)).toHaveCount(1);
  await expect(removeButton(page, SUPPLY)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(members(page)).toHaveCount(0);
  await expect(membersBlock(page).locator("p")).toHaveText("No reports yet. Find one below to add it.");
  await expect(findField(page)).toBeFocused();
  await expect(rows(page).first()).toHaveText("Build pipeline intrusions0 reports");
  await expect(page.locator("main section h3 + span")).toHaveText("Empty until the cluster has a report.");
  expect(assigns(api).map((call) => [call.path, call.body])).toEqual([
    [`/reports/${R.mirror}/cluster`, { cluster_id: null }],
    [`/reports/${R.signed}/cluster`, { cluster_id: null }],
    [`/reports/${R.supply}/cluster`, { cluster_id: null }],
  ]);
});

test("'Find' lists the reports whose title matches, by the button and by Enter: the request, the cluster's own reports left out, 'Add' for a report in no cluster and 'Move here' for one of another; nothing found", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(found(page)).toHaveCount(0);
  await findField(page).fill(" pipeline ");
  await findButton(page).click();
  // "Supply chain implant in build pipelines" and the mirror are members.
  await expect(found(page)).toHaveText([
    "CI runner tokens harvested from pipeline logsSample Publisher Four · 2026-09-21 · in no clusterAdd",
  ]);
  expect(finds(api).map((call) => call.query)).toEqual([{ q: ["pipeline"], limit: ["20"] }]);

  // Enter; a publisher matches too, and a report of another cluster is moved.
  await findField(page).fill("Publisher Five");
  await findField(page).press("Enter");
  await expect(found(page)).toHaveText([
    'Phishing kit targets identity provider sign-in pagesSample Publisher Five · 2026-10-12 · now in "Mail tenant consent phishing"; adding it here moves itMove here',
  ]);
  expect(finds(api)[1]!.query).toEqual({ q: ["Publisher Five"], limit: ["20"] });
  // The line of a report that would be moved is in the amber of a warning.
  await expect(foundRow(page, "Phishing kit targets identity provider sign-in pages").locator("span > span").nth(1)).toHaveCSS(
    "color",
    "rgb(246, 189, 107)",
  );

  // Nothing typed: the newest reports, with no `q`.
  await findField(page).fill("");
  await findButton(page).click();
  await expect(found(page)).toHaveCount(4);
  expect(finds(api)[2]!.query).toEqual({ limit: ["20"] });

  await findField(page).fill("no such title");
  await findButton(page).click();
  await expect(membersBlock(page).locator("p")).toHaveText(
    "No other report has a title or publisher matching that.",
  );
  await expect(found(page)).toHaveCount(0);
  // The same text again asks again.
  await findButton(page).click();
  await expect.poll(() => finds(api).length).toBe(5);
  expect(writes(api)).toEqual([]);
});

test("'Add' puts a report in the cluster and 'Move here' moves one from another: one request each, the report among the cluster's, the numbers of both clusters, and its evidence with the next read", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  await findField(page).fill("");
  await findButton(page).click();
  await expect(found(page)).toHaveCount(4);
  const gate = held<void>();
  api.answer("put", "/reports/{report_id}/cluster", async (call) => {
    await gate.promise;
    return service.assign(Number(call.params["report_id"]), (call.body as { cluster_id: number }).cluster_id);
  });
  const add = button(foundRow(page, "Dependency confusion in internal package feeds"), "Add");
  await add.click();
  await expectBusy(add);
  await add.click({ force: true });
  await add.dblclick({ force: true });
  await expect.poll(() => assigns(api).length).toBe(1);
  expect(assigns(api)[0]!.path).toBe(`/reports/${R.feeds}/cluster`);
  expect(assigns(api)[0]!.body).toEqual({ cluster_id: K.build });
  gate.release();
  await expect(members(page)).toHaveCount(4);
  // Newest first, as the service lists them.
  await expect(members(page).nth(3)).toHaveText(
    "Dependency confusion in internal package feedsSample Publisher Three · 2026-09-29Remove",
  );
  await expect(found(page)).toHaveCount(3);
  await expect(rows(page).first()).toHaveText("Build pipeline intrusions4 reports");
  await expect(findField(page)).toBeFocused();
  await expect.poll(() => clusterReads(api).length).toBe(2);

  // "Move here": the report leaves the cluster it was in.
  const move = button(foundRow(page, "OAuth application abuse in mail tenants"), "Move here");
  await move.focus();
  await page.keyboard.press("Enter");
  await expect(members(page)).toHaveCount(5);
  expect(assigns(api)[1]!.path).toBe(`/reports/${R.oauth}/cluster`);
  expect(assigns(api)[1]!.body).toEqual({ cluster_id: K.build });
  await expect(rows(page)).toHaveText([
    "Build pipeline intrusions5 reports",
    "Mail tenant consent phishing1 report",
    "Hypervisor ransomware, autumn 20260 reports",
  ]);
  await expect(page.locator("main section h3").first()).toHaveText("Reports in this cluster · 5");
  // Its behavior is among the evidence once the cluster was read again.
  await page.locator("main section button", { hasText: /^Show all/ }).click();
  await expect(evidence(page).filter({ hasText: "A consent prompt for a look-alike application" })).toHaveCount(1);
  expect(assigns(api)).toHaveLength(2);
});

test("'Find': loading, a failure in its place that is tried again; an earlier search answered late does not replace a later one", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true });
  const gate = held<void>();
  let answer: "down" | "ok" = "down";
  api.answer("get", "/reports", async (call) => {
    const q = call.query["q"]?.[0] ?? "";
    if (q === "pipeline") await gate.promise;
    return answer === "down" && q === "tokens" ? down() : service.find(q, 20);
  });
  await findField(page).fill("tokens");
  await findButton(page).click();
  await expect(membersBlock(page).locator("[role=status]")).toContainText("The page tries again in 5 seconds.");
  answer = "ok";
  await until(page, () => expect(finds(api)).toHaveLength(2));
  await expect(found(page)).toHaveText([/^CI runner tokens harvested from pipeline logs/]);

  await findField(page).fill("pipeline");
  await findButton(page).click();
  await expect(membersBlock(page).locator("[role=status]")).toHaveText("Loading the reports…");
  // What the search before found is not shown as this one's.
  await expect(found(page)).toHaveCount(0);
  await findField(page).fill("dependency");
  await findButton(page).click();
  await expect(found(page)).toHaveText([/^Dependency confusion in internal package feeds/]);
  const slow = finds(api).find((call) => call.query["q"]?.[0] === "pipeline")!;
  await expect.poll(() => slow.aborted).toBe(true);
  gate.release();
  await page.clock.runFor(1000);
  await expect(found(page)).toHaveText([/^Dependency confusion in internal package feeds/]);
});

test("what was found belongs to its cluster: another cluster shows none of it, and a report added after the page went on changes nothing there", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  await findField(page).fill("tokens");
  await findButton(page).click();
  await expect(found(page)).toHaveCount(1);
  const gate = held<void>();
  api.answer("put", "/reports/{report_id}/cluster", async (call) => {
    await gate.promise;
    return service.assign(Number(call.params["report_id"]), (call.body as { cluster_id: number }).cluster_id);
  });
  await button(foundRow(page, "CI runner tokens harvested from pipeline logs"), "Add").click();
  await expect.poll(() => assigns(api).length).toBe(1);
  await row(page, "Hypervisor ransomware, autumn 2026").click();
  await expect(clusterName(page)).toHaveText("Hypervisor ransomware, autumn 2026");
  // Nothing found, nothing typed, under the cluster now shown.
  await expect(found(page)).toHaveCount(0);
  await expect(findField(page)).toHaveValue("");
  const reads = clusterReads(api).length;
  gate.release();
  await expect.poll(() => service.reports.get(R.runner)!.cluster_id).toBe(K.build);
  // The report went where it was sent: not into the cluster shown.
  await expect(members(page)).toHaveCount(0);
  await expect(membersBlock(page).locator("h3")).toHaveText("Reports in this cluster · 0");
  await expect(notices(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/app/clusters/${K.hypervisor}$`));
  expect(clusterReads(api)).toHaveLength(reads);
  expect(assigns(api)).toHaveLength(1);
  expect(assigns(api)[0]!.body).toEqual({ cluster_id: K.build });
  // The list is the page's and was read again: the number is the service's.
  await expect(rows(page).first()).toHaveText("Build pipeline intrusions4 reports");
});

test("a report or a cluster that is gone: the service's words beside the button, nothing more can be sent at once, and what sends comes back with the cluster read again, or the cluster's place says it is gone", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  // The cluster is on the page before its next read is held back: under
  // load the page's first read of it could come after the answer below
  // was put in its place, and was then held too.
  await expect(removeButton(page, MIRROR)).toBeVisible();
  const gate = held<void>();
  api.answer("put", "/reports/{report_id}/cluster", () => notFound("Report"));
  api.answer("get", "/clusters/{cluster_id}", async () => {
    await gate.promise;
    return service.detail(K.build)!;
  });
  await removeButton(page, MIRROR).click();
  await expect(member(page, MIRROR).locator("span[role=alert]")).toHaveText("Report not found.");
  // Recorded as the refusal arrives: the cluster has not been read yet.
  await expect(page.locator("main section button")).toHaveText(["Show all 4 behaviors and 3 technical details"]);
  await expect(findField(page)).toHaveCount(0);
  await expect(members(page)).toHaveCount(3);
  await expect(notes(page)).toHaveValue(BUILD_NOTES);
  expect(assigns(api)).toHaveLength(1);
  gate.release();
  await expect(removeButton(page, MIRROR)).toBeVisible();
  await expect(renameButton(page)).toBeVisible();
  await expect(saveButton(page)).toBeVisible();
  await expect(findField(page)).toBeVisible();

  // The cluster itself is gone.
  api.answer("put", "/reports/{report_id}/cluster", () => notFound());
  api.answer("get", "/clusters/{cluster_id}", () => notFound());
  await removeButton(page, SUPPLY).click();
  await expect(cluster(page).locator("h2")).toHaveText("This cluster was not found");
  await expect(cluster(page).locator("h2 + p")).toHaveText("Cluster not found.");
  expect(assigns(api)).toHaveLength(2);
});

test("a removal or an addition refused or failing: beside the button in the page's words, the notice at the top, and the reports stay; a key refused opens the key dialog", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  api.answer("put", "/reports/{report_id}/cluster", forbidden);
  await removeButton(page, SUPPLY).click();
  await expect(member(page, SUPPLY).locator("span[role=alert]")).toHaveText(NOT_ALLOWED);
  api.answer("put", "/reports/{report_id}/cluster", down);
  await removeButton(page, SUPPLY).click();
  await expect(notices(page)).toHaveText([/^The service is not available\./]);
  await expect(member(page, SUPPLY).locator("span[role=alert]")).toHaveCount(0);
  await expect(members(page)).toHaveCount(3);

  await findField(page).fill("tokens");
  await findButton(page).click();
  const offered = foundRow(page, "CI runner tokens harvested from pipeline logs");
  api.answer("put", "/reports/{report_id}/cluster", () => invalid(`Not now. ${MARKUP}`));
  await button(offered, "Add").click();
  await expect(offered.locator("span[role=alert]")).toHaveText(`Not now. ${MARKUP}`);
  await expect(offered.locator("img, strong")).toHaveCount(0);
  await expect(members(page)).toHaveCount(3);
  expect(clusterReads(api)).toHaveLength(1);

  api.answer("put", "/reports/{report_id}/cluster", unauthenticated);
  await button(offered, "Add").click();
  await keyAsked(page);
  await expect(keyDialog(page)).toBeVisible();
  // Nothing that sends is offered without a key, and nothing was sent again.
  await expect(page.locator("main section button")).toHaveText(["Show all 4 behaviors and 3 technical details"]);
  await page.clock.runFor(1000);
  expect(assigns(api)).toHaveLength(4);
});

test("a list read again with a newer cluster in it does not put that cluster under the notes being typed", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  await notes(page).fill("Typed and not saved.");
  // Another client makes a cluster; the tab is seen again.
  service.create("Made elsewhere");
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(rows(page)).toHaveText([
    "Made elsewhere0 reports",
    "Build pipeline intrusions3 reports",
    "Mail tenant consent phishing2 reports",
    "Hypervisor ransomware, autumn 20260 reports",
  ]);
  // The cluster shown, its row and the text typed are as they were.
  await expect(clusterName(page)).toHaveText("Build pipeline intrusions");
  await expect(shownRow(page)).toHaveText(["Build pipeline intrusions3 reports"]);
  await expect(notes(page)).toHaveValue("Typed and not saved.");
  await expect(page).toHaveURL(new RegExp(`/app/clusters/${K.build}$`));
  expect(writes(api)).toEqual([]);
});
