// What changes an entity (the canvas's Entities artboard): "Add alias" with
// the clash under the field, and "Edit" on the notes and a tool's kind.
// Each write's request is asserted whole.
import { ALIAS_TAKEN, E, entity as made, notFound } from "./data/entities";
import { READER } from "./data/keys";
import { expect, held, keyDialog, setVisible, test } from "./fixtures";
import {
  addButton,
  address,
  aliasAdds,
  aliases,
  aliasField,
  aliasSection,
  broken,
  button,
  closes,
  conflict,
  dialog,
  down,
  editButton,
  enterKey,
  entity,
  entityName,
  entityReads,
  expectBusy,
  forbidden,
  invalid,
  keyAsked,
  kind,
  limited,
  MARKUP,
  NOT_ALLOWED,
  notesSection,
  notices,
  open,
  row,
  rows,
  searches,
  searchField,
  shownRow,
  unauthenticated,
  under,
  updates,
  writes,
} from "./support/entitiesPage";
import type { Page } from "@playwright/test";

const aliasAlert = (page: Page) => page.locator("#en-alias-error");
const aliasBeside = (page: Page) => aliasSection(page).locator("form span[role=alert]");
const NO_KEY = "No key is in use, so nothing can be changed here.";
const LESSER = "This key cannot change anything here: an operator key is needed.";

const warned = (page: Page) =>
  page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });

test("'Add alias' sends the name once, without the spaces around it: a second press, a double press and Enter send nothing more; the answer's names are shown, the field is emptied and the entity read again", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { address: address("actor", E.amber) });
  const gate = held<void>();
  api.answer("post", "/entities/{kind}/{entity_id}/aliases", async (call) => {
    await gate.promise;
    return service.addAlias("actor", E.amber, (call.body as { alias: string }).alias)!;
  });
  await aliasField(page).fill("  Amber Group ");
  await addButton(page).click();
  await expectBusy(addButton(page));
  // What a pending write holds cannot be changed.
  await expect(aliasField(page)).toHaveAttribute("readonly", "");
  await addButton(page).click({ force: true });
  await addButton(page).dblclick({ force: true });
  await aliasField(page).press("Enter");
  await expect.poll(() => aliasAdds(api).length).toBe(1);
  const sent = aliasAdds(api)[0]!;
  expect(sent.path).toBe(`/entities/actor/${E.amber}/aliases`);
  expect(sent.query).toEqual({});
  expect(sent.body).toEqual({ alias: "Amber Group" });
  await expect(aliases(page)).toHaveCount(2);

  gate.release();
  await expect(aliases(page)).toHaveText([
    "Amber Groupoperator",
    "Cluster Amberoperator",
    "TA-Amberoperator",
  ]);
  await expect(aliasSection(page).locator("h3")).toHaveText("Names and aliases · 3");
  await expect(aliasField(page)).toHaveValue("");
  await expect(aliasField(page)).not.toHaveAttribute("readonly", "");
  await expectBusy(addButton(page), false);
  await expect(aliasAlert(page)).toHaveCount(0);
  await expect.poll(() => entityReads(api).length).toBe(2);
  expect(aliasAdds(api)).toHaveLength(1);

  // By keyboard: Enter in the field.
  await aliasField(page).fill("Amber-2");
  await aliasField(page).press("Enter");
  await expect(aliases(page)).toHaveCount(4);
  expect(aliasAdds(api).map((call) => call.body)).toEqual([{ alias: "Amber Group" }, { alias: "Amber-2" }]);
  // The list beside it was not read again: a row carries no aliases.
  expect(writes(api)).toEqual([
    `POST /entities/actor/${E.amber}/aliases`,
    `POST /entities/actor/${E.amber}/aliases`,
  ]);
});

test("'Add alias' refuses an empty name itself, under the field, and sends nothing", async ({ page, api }) => {
  await open(page, api);
  await addButton(page).click();
  await expect(aliasAlert(page)).toHaveText("Type a name first.");
  await expect(aliasField(page)).toHaveAttribute("aria-invalid", "true");
  await expect(aliasField(page)).toHaveAttribute("aria-describedby", "en-alias-error");
  // The alert stands under the field, before the help.
  expect(
    await aliasSection(page)
      .locator("> *")
      .evaluateAll((parts) => parts.map((part) => part.getAttribute("role") ?? part.tagName)),
  ).toEqual(["H3", "UL", "FORM", "alert", "P"]);
  await aliasField(page).fill("   ");
  await aliasField(page).press("Enter");
  await expect(aliasAlert(page)).toHaveText("Type a name first.");
  // Typing takes it off.
  await aliasField(page).fill("x");
  await expect(aliasAlert(page)).toHaveCount(0);
  await expect(aliasField(page)).not.toHaveAttribute("aria-invalid", "true");
  expect(writes(api)).toEqual([]);
});

test("the alias clash shows under the alias field, in the service's words; the name stays, and typing takes the message off", async ({
  page,
  api,
}) => {
  await open(page, api, { address: address("actor", E.amber) });
  await aliasField(page).fill("cozy bear");
  await addButton(page).click();
  await expect(aliasAlert(page)).toHaveText(ALIAS_TAKEN);
  await expect(aliasField(page)).toHaveAttribute("aria-invalid", "true");
  await expect(aliasField(page)).toHaveAttribute("aria-describedby", "en-alias-error");
  await expect(aliasField(page)).toHaveValue("cozy bear");
  await expect(aliasBeside(page)).toHaveCount(0);
  await expect(notices(page)).toHaveCount(0);
  await expect(aliases(page)).toHaveText(["Cluster Amberoperator", "TA-Amberoperator"]);
  await expectBusy(addButton(page), false);
  expect(aliasAdds(api).map((call) => call.body)).toEqual([{ alias: "cozy bear" }]);
  // A clash is the form's to correct: the entity is not withdrawn.
  await aliasField(page).fill("cozy bea");
  await expect(aliasAlert(page)).toHaveCount(0);
  await expect(addButton(page)).toBeVisible();

  // Whatever the service says is shown as text.
  api.answer("post", "/entities/{kind}/{entity_id}/aliases", () => conflict(`Taken. ${MARKUP}`, "body.alias"));
  await addButton(page).click();
  await expect(aliasAlert(page)).toHaveText(`Taken. ${MARKUP}`);
  await expect(aliasSection(page).locator("img, strong, a")).toHaveCount(0);
  expect(aliasAdds(api)).toHaveLength(2);
});

test("a name the entity has already is accepted without a message: the field is emptied, and a name from ATT&CK becomes the operator's", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(aliases(page).nth(2)).toHaveText("Cozy BearATT&CK");
  await aliasField(page).fill("cozy bear");
  await aliasField(page).press("Enter");
  await expect(aliases(page).nth(2)).toHaveText("Cozy Bearoperator");
  await expect(aliases(page)).toHaveCount(7);
  await expect(aliasField(page)).toHaveValue("");
  await expect(aliasAlert(page)).toHaveCount(0);
  await expect(aliasBeside(page)).toHaveCount(0);
  expect(aliasAdds(api).map((call) => call.body)).toEqual([{ alias: "cozy bear" }]);
});

test("the service's other refusals of an alias: a field's message under the field, another beside the button, a failure that may pass as the notice at the top; nothing is sent again", async ({
  page,
  api,
}) => {
  await open(page, api);
  await aliasField(page).fill("Dukes");
  const route = "/entities/{kind}/{entity_id}/aliases";

  api.answer("post", route, () =>
    invalid("The request is not valid.", [{ field: "body.alias", message: `Not one line. ${MARKUP}` }]),
  );
  await addButton(page).click();
  await expect(aliasAlert(page)).toHaveText(`Not one line. ${MARKUP}`);
  await expect(aliasBeside(page)).toHaveCount(0);

  api.answer("post", route, () => invalid("The request is not valid."));
  await addButton(page).click();
  await expect(aliasBeside(page)).toHaveText("The request is not valid.");
  await expect(aliasAlert(page)).toHaveCount(0);

  api.answer("post", route, forbidden);
  await addButton(page).click();
  await expect(aliasBeside(page)).toHaveText(NOT_ALLOWED);

  for (const [answer, words] of [
    [down, /^The service is not available\./],
    [broken, /^The service could not answer\./],
    [() => limited(30), /^Too many requests\./],
  ] as const) {
    api.answer("post", route, answer);
    await addButton(page).click();
    await expect(notices(page)).toHaveText([words]);
    await expect(aliasBeside(page)).toHaveCount(0);
    await expectBusy(addButton(page), false);
  }
  expect(aliasAdds(api)).toHaveLength(6);
  await expect(aliasField(page)).toHaveValue("Dukes");
  await expect(aliases(page)).toHaveCount(7);
  // The entity was not asked for again: none of these says it is out of date.
  expect(entityReads(api)).toHaveLength(1);
});

test("an entity that is gone when an alias is added: the service's words, nothing more can be sent at once, and then the entity's place says so", async ({
  page,
  api,
}) => {
  await open(page, api, { address: address("actor", E.amber) });
  await aliasField(page).fill("Amber Group");
  const gate = held<void>();
  api.answer("post", "/entities/{kind}/{entity_id}/aliases", notFound);
  api.answer("get", "/entities/{kind}/{entity_id}", async () => {
    await gate.promise;
    return notFound();
  });
  await addButton(page).click();
  await expect(aliasBeside(page)).toHaveText("Entity not found.");
  // Recorded as the refusal arrives: the entity has not been read yet.
  await expect(addButton(page)).toHaveCount(0);
  await expect(editButton(page)).toHaveCount(0);
  await expect(aliasField(page)).toHaveValue("Amber Group");
  await aliasField(page).press("Enter");
  await expect.poll(() => entityReads(api).length).toBe(2);
  expect(aliasAdds(api)).toHaveLength(1);
  gate.release();
  await expect(entity(page).locator("h2")).toHaveText("This actor was not found");
  await expect(entity(page).locator("h2 + p")).toHaveText("Entity not found.");
  expect(aliasAdds(api)).toHaveLength(1);
});

test("a key refused on 'Add alias': the key dialog opens, the name stays, and nothing is sent again by itself; under a reader's key it stays to be read and cannot be sent", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true, address: address("actor", E.amber) });
  await aliasField(page).fill("Amber Group");
  api.answer("post", "/entities/{kind}/{entity_id}/aliases", unauthenticated);
  await addButton(page).click();
  await keyAsked(page);
  await expect(keyDialog(page)).toBeVisible();
  await expect(aliasSection(page)).toContainText(NO_KEY);
  await expect(aliasField(page)).toHaveValue("Amber Group");
  await expect(addButton(page)).toHaveCount(0);

  api.answer("get", "/keys/current", READER);
  await enterKey(page, "a-reader-key", READER);
  await expect(aliasSection(page)).toContainText(LESSER);
  await expect(addButton(page)).toHaveCount(0);
  await expect(editButton(page)).toHaveCount(0);
  await expect(aliasField(page)).toHaveValue("Amber Group");
  await expect(aliasField(page)).toHaveAttribute("readonly", "");
  await aliasField(page).press("Enter");
  await page.clock.runFor(1000);
  expect(aliasAdds(api)).toHaveLength(1);
  // The page read the entity again under the new key.
  await expect.poll(() => entityReads(api).length).toBe(2);
});

test("an alias answered after the page went on to another entity changes nothing there; a name typed is asked about before it is left", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { address: address("actor", E.amber) });
  await expect.poll(() => warned(page)).toBe(false);
  await aliasField(page).fill("Amber Group");
  await expect.poll(() => warned(page)).toBe(true);

  // Another entity: the application asks first.
  await row(page, "FIN7").click();
  const leave = page.getByRole("dialog", { name: "Leave this page?" });
  await expect(leave).toBeVisible();
  await leave.getByRole("button", { name: "Stay on the page" }).click();
  await expect(entityName(page)).toHaveText("Cluster Amber");
  await expect(aliasField(page)).toHaveValue("Amber Group");

  // The alias is sent and held; the page goes on to FIN7.
  const gate = held<void>();
  api.answer("post", "/entities/{kind}/{entity_id}/aliases", async (call) => {
    await gate.promise;
    return service.addAlias("actor", E.amber, (call.body as { alias: string }).alias)!;
  });
  await addButton(page).click();
  await expectBusy(addButton(page));
  await row(page, "FIN7").click();
  await leave.getByRole("button", { name: "Leave without saving" }).click();
  await expect(entityName(page)).toHaveText("FIN7");
  await expect(aliases(page)).toHaveCount(4);
  const reads = entityReads(api).length;
  gate.release();
  await expect.poll(() => aliasAdds(api).length).toBe(1);
  // Nothing of it under FIN7: its names, its field, no notice, no read.
  await expect(entityName(page)).toHaveText("FIN7");
  await expect(aliases(page)).toHaveText([
    "Carbon SpiderATT&CK",
    "FIN7ATT&CK",
    "GOLD NIAGARAATT&CK",
    "Sangria TempestATT&CK",
  ]);
  await expect(aliasField(page)).toHaveValue("");
  await expectBusy(addButton(page), false);
  await expect(notices(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${E.fin7}$`));
  expect(entityReads(api)).toHaveLength(reads);
  await expect.poll(() => warned(page)).toBe(false);
  // The alias is where it was sent to.
  await row(page, "Cluster Amber").click();
  await expect(aliases(page)).toHaveText([
    "Amber Groupoperator",
    "Cluster Amberoperator",
    "TA-Amberoperator",
  ]);
  expect(aliasAdds(api)).toHaveLength(1);
});

test("'Edit' on a tool opens its kind and notes, by mouse and by keyboard; 'Save' sends both whole, once, and the page shows the answer; Escape closes with the focus back", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true, address: address("tool", E.evilginx) });
  await editButton(page).focus();
  await page.keyboard.press("Enter");
  await page.clock.runFor(500);
  const box = dialog(page, "Edit tool kind and notes");
  await expect(box).toBeVisible();
  await expect(box).toContainText("Evilginx");
  await expect(box.locator("label")).toHaveText([/^Tool kind/, /^Reproducibility notes/]);
  await expect(box.locator("select option")).toHaveText([
    "not set",
    "open source",
    "commercial",
    "custom",
    "LOLBin",
  ]);
  await expect(box.locator("select")).toHaveValue("open_source");
  await expect(box.locator("textarea")).toHaveValue(
    "Usable. Open source, runs on our own infrastructure. Needs a registered domain and certificate set up before the campaign starts.",
  );
  // Escape closes it, sends nothing, and the focus is back on "Edit".
  await page.keyboard.press("Escape");
  await closes(page, box);
  await expect(editButton(page)).toBeFocused();
  expect(writes(api)).toEqual([]);

  await editButton(page).click();
  await page.clock.runFor(500);
  await box.locator("select").selectOption("commercial");
  await box.locator("textarea").fill("Usable with a licence.\nAsk first.");
  const gate = held<void>();
  api.answer("patch", "/entities/{kind}/{entity_id}", async (call) => {
    await gate.promise;
    return service.update("tool", E.evilginx, call.body as never);
  });
  const save = button(box, "Save");
  await save.click();
  await expectBusy(save);
  // What a pending write holds cannot be changed.
  await expect(box.locator("textarea")).toHaveAttribute("readonly", "");
  await box.locator("select").selectOption("custom");
  await expect(box.locator("select")).toHaveValue("commercial");
  await save.click({ force: true });
  await save.dblclick({ force: true });
  await expect.poll(() => updates(api).length).toBe(1);
  const sent = updates(api)[0]!;
  expect(sent.path).toBe(`/entities/tool/${E.evilginx}`);
  expect(sent.body).toEqual({
    tool_kind: "commercial",
    reproducibility_notes: "Usable with a licence.\nAsk first.",
  });
  gate.release();
  await closes(page, box);
  await expect(notesSection(page)).toHaveText(
    "Can we use itEditTool kindcommercialReproducibility notes · Usable with a licence.\nAsk first.",
  );
  await expect(editButton(page)).toBeFocused();
  await expect.poll(() => entityReads(api).length).toBe(2);
  expect(updates(api)).toHaveLength(1);
});

test("an actor's notes: the notes alone are sent, and notes emptied are sent as null; a tool's 'not set' is null; nothing changed sends nothing", async ({
  page,
  api,
}) => {
  await open(page, api);
  await editButton(page).click();
  const box = dialog(page, "Edit notes");
  await expect(box.locator("select")).toHaveCount(0);
  await expect(box.locator("textarea")).toHaveValue("");
  // Nothing changed: "Save" closes and sends nothing.
  await button(box, "Save").click();
  await expect(box).toBeHidden();
  expect(writes(api)).toEqual([]);

  await editButton(page).click();
  await box.locator("textarea").fill("Not to be emulated.");
  await button(box, "Save").click();
  await expect(box).toBeHidden();
  await expect(notesSection(page)).toHaveText("NotesEditReproducibility notes · Not to be emulated.");
  expect(updates(api).map((call) => call.body)).toEqual([{ reproducibility_notes: "Not to be emulated." }]);

  await editButton(page).click();
  await box.locator("textarea").fill("   ");
  await button(box, "Save").click();
  await expect(box).toBeHidden();
  await expect(notesSection(page)).toHaveText("NotesEditReproducibility notes · None written yet.");
  expect(updates(api)[1]!.body).toEqual({ reproducibility_notes: null });
  expect(updates(api)[1]!.path).toBe(`/entities/actor/${E.apt29}`);

  // A tool: "not set" and no text are both null.
  await page.goto(address("tool", E.certutil));
  await editButton(page).click();
  const tool = dialog(page, "Edit tool kind and notes");
  await tool.locator("select").selectOption("");
  await tool.locator("textarea").fill("");
  await button(tool, "Save").click();
  await expect(tool).toBeHidden();
  await expect(notesSection(page)).toHaveText(
    "Can we use itEditTool kindnot setReproducibility notes · None written yet.",
  );
  expect(updates(api)[2]!.body).toEqual({ tool_kind: null, reproducibility_notes: null });
  expect(updates(api)).toHaveLength(3);
});

test("notes that are under way when the dialog is closed and opened again cannot be sent a second time; the answer is on the page", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true });
  await editButton(page).click();
  await page.clock.runFor(500);
  const box = dialog(page, "Edit notes");
  await box.locator("textarea").fill("First.");
  const gate = held<void>();
  api.answer("patch", "/entities/{kind}/{entity_id}", async (call) => {
    await gate.promise;
    return service.update("actor", E.apt29, call.body as never);
  });
  await button(box, "Save").click();
  await expectBusy(button(box, "Save"));
  await button(box, "Cancel").click();
  await closes(page, box);
  await editButton(page).click();
  await page.clock.runFor(500);
  await expectBusy(button(box, "Save"));
  await box.locator("textarea").fill("Second.");
  await button(box, "Save").click({ force: true });
  await page.clock.runFor(1000);
  expect(updates(api)).toHaveLength(1);
  gate.release();
  await expect(notesSection(page).locator("p")).toHaveText("Reproducibility notes · First.");
  // The dialog opened meanwhile stays, with what was typed in it.
  await expect(box.locator("textarea")).toHaveValue("Second.");
  await expectBusy(button(box, "Save"), false);
  expect(updates(api)).toHaveLength(1);
});

test("the service's refusals of the notes: a field's message under its field, another beside the buttons, a failure that may pass as the notice in the dialog", async ({
  page,
  api,
}) => {
  await open(page, api, { address: address("tool", E.mimikatz) });
  await editButton(page).click();
  const box = dialog(page, "Edit tool kind and notes");
  await box.locator("textarea").fill("Changed.");
  const save = button(box, "Save");
  const route = "/entities/{kind}/{entity_id}";

  api.answer("patch", route, () =>
    invalid("The request is not valid.", [
      { field: "body.reproducibility_notes", message: `Too long. ${MARKUP}` },
    ]),
  );
  await save.click();
  await expect(box.locator("div[role=alert]")).toHaveText([`Too long. ${MARKUP}`]);
  await expect(box.locator("textarea")).toHaveAttribute("aria-invalid", "true");
  await expect(box.locator("select")).not.toHaveAttribute("aria-invalid", "true");
  await expect(box.locator("img, strong")).toHaveCount(0);

  api.answer("patch", route, () =>
    invalid("The request is not valid.", [{ field: "body.tool_kind", message: "Not a kind." }]),
  );
  await save.click();
  await expect(box.locator("div[role=alert]")).toHaveText(["Not a kind."]);
  await expect(box.locator("select")).toHaveAttribute("aria-invalid", "true");

  api.answer("patch", route, () => invalid("Only a tool has a tool kind."));
  await save.click();
  await expect(box.locator("span[role=alert]")).toHaveText("Only a tool has a tool kind.");
  await expect(box.locator("div[role=alert]")).toHaveCount(0);

  api.answer("patch", route, forbidden);
  await save.click();
  await expect(box.locator("span[role=alert]")).toHaveText(NOT_ALLOWED);

  for (const [answer, words] of [
    [down, /^The service is not available\./],
    [broken, /^The service could not answer\./],
  ] as const) {
    api.answer("patch", route, answer);
    await save.click();
    await expect(box.locator("[role=status]")).toHaveText(words);
    await expect(box.locator("span[role=alert]")).toHaveCount(0);
  }
  expect(updates(api)).toHaveLength(6);
  await expect(box.locator("textarea")).toHaveValue("Changed.");
  await expect(notices(page)).toHaveCount(0);
});

test("an entity that is gone when its notes are saved: the service's words, 'Save' is gone at once and the form sends nothing more, and then the entity's place says so", async ({
  page,
  api,
}) => {
  await open(page, api);
  await editButton(page).click();
  const box = dialog(page, "Edit notes");
  await box.locator("textarea").fill("Not to be emulated.");
  const gate = held<void>();
  api.answer("patch", "/entities/{kind}/{entity_id}", notFound);
  api.answer("get", "/entities/{kind}/{entity_id}", async () => {
    await gate.promise;
    return notFound();
  });
  await button(box, "Save").click();
  await expect(box).toContainText("Entity not found.");
  // Recorded as the refusal arrives: the entity has not been read yet.
  await expect(box.getByRole("button", { name: "Save" })).toHaveCount(0);
  await expect(box.locator("textarea")).toHaveValue("Not to be emulated.");
  // The form submitted all the same, as Enter would, sends nothing.
  await box.locator("form").evaluate((form) => (form as HTMLFormElement).requestSubmit());
  await expect.poll(() => entityReads(api).length).toBe(2);
  expect(updates(api)).toHaveLength(1);
  gate.release();
  await expect(entity(page).locator("h2")).toHaveText("This actor was not found");
  expect(updates(api)).toHaveLength(1);
});

test("a key refused on 'Save': the key dialog opens over the notes' dialog, the text stays, nothing is sent again; Escape closes the innermost first; typed notes are asked about before the page is left", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  // An entity opened from the list: Back leads to the list's address.
  await row(page, "Cluster Amber").click();
  await expect(entityName(page)).toHaveText("Cluster Amber");
  await editButton(page).click();
  await page.clock.runFor(500);
  const box = under(page, "Edit notes");
  await expect.poll(() => warned(page)).toBe(false);
  await box.locator("textarea").fill("Typed and not saved.");
  await expect.poll(() => warned(page)).toBe(true);

  api.answer("patch", "/entities/{kind}/{entity_id}", unauthenticated);
  await button(box, "Save").click();
  await keyAsked(page);
  await expect(keyDialog(page)).toBeVisible();
  await expect(box).toContainText(NO_KEY);
  await expect(box.locator("textarea")).toHaveValue("Typed and not saved.");

  api.answer("get", "/keys/current", READER);
  await enterKey(page, "a-reader-key", READER);
  await expect(box).toContainText(LESSER);
  await expect(button(box, "Save")).toHaveCount(0);
  await expect(box.locator("textarea")).toHaveValue("Typed and not saved.");
  await page.clock.runFor(1000);
  expect(updates(api)).toHaveLength(1);

  // Back: the application asks, over the dialog; Escape closes the question.
  await page.goBack();
  const leave = page.getByRole("dialog", { name: "Leave this page?" });
  await expect(async () => {
    await page.clock.runFor(200);
    await expect(leave).toBeVisible({ timeout: 500 });
  }).toPass();
  await page.keyboard.press("Escape");
  await closes(page, leave);
  await expect(box.locator("textarea")).toHaveValue("Typed and not saved.");
  // Escape again closes the dialog and drops what was typed.
  await page.keyboard.press("Escape");
  await closes(page, box);
  await expect.poll(() => warned(page)).toBe(false);
  expect(updates(api)).toHaveLength(1);
});

test("a list read again with an entity that sorts first does not put that entity under the name being typed", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  await aliasField(page).fill("Typed and not sent");
  // An entity is made from a name in the review queue; the tab is seen again.
  service.entities.set(99, made(99, "actor", "AAA, the newest"));
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(rows(page)).toHaveCount(6);
  await expect(rows(page).first()).toHaveText("AAA, the newestoperator-made0 reports");
  // The entity shown, its row and the name typed are as they were.
  await expect(entityName(page)).toHaveText("APT29");
  await expect(shownRow(page)).toHaveText(["APT29G00167 reports"]);
  await expect(aliasField(page)).toHaveValue("Typed and not sent");
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${E.apt29}$`));
  expect(writes(api)).toEqual([]);
});

test("a name typed is asked about before another kind is listed, before a search is made and before Back, and 'Stay' keeps it each time", async ({
  page,
  api,
}) => {
  await open(page, api);
  await row(page, "Cluster Amber").click();
  await expect(entityName(page)).toHaveText("Cluster Amber");
  await aliasField(page).fill("Typed and not sent");
  const leave = page.getByRole("dialog", { name: "Leave this page?" });
  const stays = async () => {
    await expect(leave).toBeVisible();
    await leave.getByRole("button", { name: "Stay on the page" }).click();
    await expect(leave).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${E.amber}$`));
    await expect(entityName(page)).toHaveText("Cluster Amber");
    await expect(aliasField(page)).toHaveValue("Typed and not sent");
  };
  await kind(page, "Tools").click();
  await stays();
  await searchField(page).fill("bear");
  await searchField(page).press("Enter");
  await stays();
  await page.goBack();
  await stays();
  // Nothing was searched for, and the list is as it was.
  expect(searches(api)).toHaveLength(0);
  await expect(rows(page)).toHaveCount(5);

  // "Leave without saving" goes on, and the name is gone.
  await kind(page, "Tools").click();
  await leave.getByRole("button", { name: "Leave without saving" }).click();
  await expect(entityName(page)).toHaveText("certutil");
  await expect(aliasField(page)).toHaveValue("");
  await page.goBack();
  await expect(entityName(page)).toHaveText("Cluster Amber");
  await expect(aliasField(page)).toHaveValue("");
  expect(writes(api)).toEqual([]);
});
