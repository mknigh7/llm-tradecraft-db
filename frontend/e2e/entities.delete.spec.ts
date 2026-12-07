// Entities by source, and deleting an entity (design 6.13, "The
// pages"; the canvas's artboards
// EntitiesSource and EntitiesDelete): the "Source" filter in the address
// and in every list request, and "Delete" with its dialog, whose request
// is asserted whole.
import {
  E,
  entity as made,
  ENTITIES,
  linked,
  mention,
  R,
  Service,
  type EntityDetail,
} from "./data/entities";
import { READER } from "./data/keys";
import { expect, held, test } from "./fixtures";
import {
  address,
  aliasField,
  broken,
  button,
  conflict,
  countReads,
  deleteButton,
  deletes,
  dialog,
  down,
  entity,
  entityName,
  entityReads,
  head,
  kind,
  kinds,
  list,
  listLabel,
  listReads,
  MARKUP,
  notices,
  open,
  row,
  rows,
  searchField,
  findButton,
  source,
  sources,
  writes,
} from "./support/entitiesPage";

const RATEL = 31;
const RUSTDESK = 32;
const JADE = 33;

/** The sample, and three entities a model's answer made. */
function withModel(): EntityDetail[] {
  return [
    ...ENTITIES,
    made(RATEL, "malware", "Ratel Loader", {
      source: "model",
      reports: 3,
      aliases: [
        { id: 3100, alias: "Ratel Loader", source: "model" },
        { id: 3101, alias: "RatelLoader", source: "operator" },
      ],
      linked_reports: [
        linked(R.supply, mention("Ratel Loader", 18, "model")),
        linked(R.oauth, mention("Ratel Loader", 9)),
        linked(R.kit, mention("RatelLoader", 31, "operator")),
      ],
    }),
    made(RUSTDESK, "tool", "RustDesk", {
      source: "model",
      reports: 1,
      aliases: [{ id: 3200, alias: "RustDesk", source: "model" }],
      linked_reports: [linked(R.helpdesk, mention("RustDesk", 44, "model"))],
    }),
    made(JADE, "actor", "TA-Jade", {
      source: "model",
      reports: 0,
      aliases: [{ id: 3300, alias: "TA-Jade", source: "model" }],
    }),
  ];
}

const AGAIN = "Decide its names again";
const NOT_ONE = "It is not a malware family: reject its names";
const BY_HAND =
  "An operator linked this entity to a report or a behavior by hand. It cannot be deleted.";

const box = (page: Parameters<typeof dialog>[0]) => dialog(page, "Delete this malware family?");

test("'Source' lists the entities of one source: its buttons, the address, every list request, and the numbers on the kinds", async ({
  page,
  api,
}) => {
  await open(page, api, { service: new Service(withModel()) });
  await expect(sources(page)).toHaveText(["All", "ATT&CK", "Operator", "Model"]);
  await expect(source(page, "All")).toHaveAttribute("aria-pressed", "true");
  await expect(kinds(page)).toHaveText(["Actors6", "Tools6", "Malware5"]);
  // All: nothing of the source is asked.
  expect(listReads(api).every((call) => call.query["source"] === undefined)).toBe(true);

  await source(page, "Model").click();
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${JADE}\\?source=model$`));
  await expect(source(page, "Model")).toHaveAttribute("aria-pressed", "true");
  await expect(source(page, "All")).toHaveAttribute("aria-pressed", "false");
  await expect(kinds(page)).toHaveText(["Actors1", "Tools1", "Malware1"]);
  await expect(rows(page)).toHaveText(["TA-Jademodel-made0 reports"]);
  await expect(listLabel(page)).toHaveText("Actors, by name");
  await expect(entityName(page)).toHaveText("TA-Jade");
  // The three kinds were asked for again, each of that source.
  expect(
    listReads(api)
      .slice(3)
      .map((call) => [call.query["kind"]?.[0], call.query["source"]?.[0]]),
  ).toEqual([
    ["actor", "model"],
    ["tool", "model"],
    ["malware", "model"],
  ]);

  // A kind keeps the source, and so does a row's address.
  await kind(page, "Malware").click();
  await expect(page).toHaveURL(new RegExp(`/app/entities/malware/${RATEL}\\?source=model$`));
  await expect(row(page, "Ratel Loader")).toHaveAttribute(
    "href",
    `/app/entities/malware/${RATEL}?source=model`,
  );
  expect(listReads(api)).toHaveLength(6);

  // A search is of the source too, and keeps it in the address.
  await searchField(page).fill("ratel");
  await findButton(page).click();
  await expect(page).toHaveURL(new RegExp(`/app/entities/malware/${RATEL}\\?source=model&q=ratel$`));
  const search = listReads(api).at(-1)!;
  expect(search.query).toMatchObject({ kind: ["malware"], q: ["ratel"], source: ["model"] });

  // Another source, by keyboard; a source with nothing of a kind says whose.
  await source(page, "Operator").focus();
  await page.keyboard.press("Enter");
  await expect(source(page, "Operator")).toHaveAttribute("aria-pressed", "true");
  // Under a source the list does not send the operator to the queue: an
  // entity of another source may have the name.
  await expect(list(page).locator("p").first()).toHaveText(
    "No malware family made by an operator has a name matching that.",
  );
  await source(page, "ATT&CK").click();
  await searchField(page).fill("");
  await findButton(page).click();
  await expect(kinds(page)).toHaveText(["Actors4", "Tools3", "Malware3"]);
  await expect(page).toHaveURL(new RegExp(`/app/entities/malware/${E.blackcat}\\?source=attack$`));

  // Back restores the source before.
  await page.goBack();
  await page.goBack();
  await expect(source(page, "Operator")).toHaveAttribute("aria-pressed", "true");
  // All: the search stays, and now finds the entity a model made.
  await source(page, "All").click();
  await expect(page).toHaveURL(new RegExp(`/app/entities/malware/${RATEL}\\?q=ratel$`));
  await expect(kinds(page)).toHaveText(["Actors6", "Tools6", "Malware5"]);
  expect(writes(api)).toEqual([]);
});

test("a source in the address opens its list; one the page does not know is all; a kind with nothing of it says so", async ({
  page,
  api,
}) => {
  await open(page, api, {
    service: new Service(withModel()),
    address: "/app/entities?kind=tool&source=model",
  });
  await expect(source(page, "Model")).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(new RegExp(`/app/entities/tool/${RUSTDESK}\\?source=model$`));
  await expect(entityName(page)).toHaveText("RustDesk");

  await page.goto("/app/entities?source=Everything");
  await expect(source(page, "All")).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${E.apt29}$`));

  // The sample has nothing a model made.
  const plain = await open(page, api, { address: "/app/entities?source=model" });
  expect(plain.entities.size).toBe(ENTITIES.length);
  await expect(kinds(page)).toHaveText(["Actors0", "Tools0", "Malware0"]);
  await expect(list(page).locator("p").first()).toHaveText("No actor made by a model is stored.");
  await expect(entity(page)).toHaveCount(0);
});

test("'Delete' is offered to an operator on an entity made here, and not on one from ATT&CK or to a reader", async ({
  page,
  api,
}) => {
  await open(page, api, { service: new Service(withModel()), address: address("malware", RATEL) });
  await expect(entityName(page)).toHaveText("Ratel Loader");
  await expect(head(page).locator("button")).toHaveText(["Delete"]);
  // An operator's own entity.
  await row(page, "AmberLoader").click();
  await expect(entityName(page)).toHaveText("AmberLoader");
  await expect(deleteButton(page)).toBeVisible();
  // One ATT&CK lists.
  await row(page, "QakBot").click();
  await expect(entityName(page)).toHaveText("QakBot");
  await expect(deleteButton(page)).toHaveCount(0);

  await open(page, api, {
    who: READER,
    service: new Service(withModel()),
    address: address("malware", RATEL),
  });
  await expect(entityName(page)).toHaveText("Ratel Loader");
  await expect(deleteButton(page)).toHaveCount(0);
});

test("the dialog asks what becomes of the names, with neither answer chosen; 'Delete' with none says to choose and sends nothing; it closes by its button and by Escape", async ({
  page,
  api,
}) => {
  await open(page, api, { service: new Service(withModel()), address: address("malware", RATEL) });
  await deleteButton(page).click();
  await expect(box(page)).toBeVisible();
  await expect(box(page).locator("p").first()).toHaveText(
    '"Ratel Loader" is removed with its aliases and its links to 3 reports. This cannot be undone.',
  );
  await expect(box(page).locator("legend")).toHaveText("What becomes of the names that were resolved to it");
  const choices = box(page).getByRole("radio");
  await expect(choices).toHaveCount(2);
  await expect(box(page).locator("label")).toHaveText([
    `${AGAIN}Each is decided as a new name is: one that another entity has as an alias goes to that entity, one on the list of names that are never an entity is rejected, and the rest wait in the review queue. A model may be asked about those, and may make this entity again.`,
    `${NOT_ONE}The names are rejected. Its own names, and each name a report wrote for it, are remembered as never an entity: it is not made again from the next report, and the same names are rejected where they wait in other reports. A name that another entity has is not remembered.`,
  ]);
  for (const index of [0, 1]) await expect(choices.nth(index)).not.toBeChecked();
  await expect(box(page).locator("button")).toHaveText(["Keep the entity", "Delete"]);

  await button(box(page), "Delete").click();
  await expect(box(page).locator("span[role=alert]")).toHaveText("Choose what becomes of its names first.");
  expect(deletes(api)).toHaveLength(0);
  // Choosing takes the message off; by keyboard the other is chosen.
  await box(page).getByRole("radio", { name: AGAIN }).check();
  await expect(box(page).locator("span[role=alert]")).toHaveCount(0);
  await page.keyboard.press("ArrowDown");
  await expect(box(page).getByRole("radio", { name: NOT_ONE })).toBeChecked();

  await button(box(page), "Keep the entity").click();
  await expect(box(page)).toHaveCount(0);
  await expect(deleteButton(page)).toBeFocused();
  // Opened again, nothing is chosen.
  await deleteButton(page).click();
  for (const index of [0, 1]) await expect(choices.nth(index)).not.toBeChecked();
  await page.keyboard.press("Escape");
  await expect(box(page)).toHaveCount(0);
  await expect(entityName(page)).toHaveText("Ratel Loader");
  expect(writes(api)).toEqual([]);
});

test("'Decide its names again' deletes once with the names put back: the request, the list without the entity, and what the service answered", async ({
  page,
  api,
}) => {
  const service = await open(page, api, {
    service: new Service(withModel()),
    address: address("malware", RATEL, "", "model"),
  });
  await expect(kinds(page)).toHaveText(["Actors1", "Tools1", "Malware1"]);
  const counted = countReads(api).length;
  await deleteButton(page).click();
  await box(page).getByRole("radio", { name: AGAIN }).check();
  const waiting = held<void>();
  api.answer("delete", "/entities/{kind}/{entity_id}", async () => {
    await waiting.promise;
    return service.remove("malware", RATEL, false);
  });
  const remove = button(box(page), "Delete");
  await remove.click();
  // Under way: a second press and a change of mind send and change nothing.
  await expect(remove).toHaveAttribute("aria-disabled", "true");
  await remove.click({ force: true });
  await box(page).getByRole("radio", { name: NOT_ONE }).click({ force: true });
  await expect(box(page).getByRole("radio", { name: AGAIN })).toBeChecked();
  await button(box(page), "Keep the entity").click({ force: true });
  await expect(box(page)).toBeVisible();
  waiting.release();

  await expect(box(page)).toHaveCount(0);
  await expect(notices(page)).toHaveText([
    'Deleted "Ratel Loader". The 3 names that were resolved to it are decided again; what nothing settles waits in the review queue.',
  ]);
  expect(deletes(api)).toHaveLength(1);
  const sent = deletes(api)[0]!;
  expect(sent.path).toBe(`/entities/malware/${RATEL}`);
  expect(sent.query).toEqual({ mentions: ["reopen"] });
  // The list of the kind and the source, without the entity; nothing is shown beside it.
  await expect(page).toHaveURL(/\/app\/entities\?kind=malware&source=model$/);
  await expect(kinds(page)).toHaveText(["Actors1", "Tools1", "Malware0"]);
  await expect(list(page).locator("p").first()).toHaveText("No malware family made by a model is stored.");
  await expect(entity(page)).toHaveCount(0);
  // The deleted entity was not asked for again.
  expect(entityReads(api).filter((call) => call.path === `/entities/malware/${RATEL}`)).toHaveLength(1);
  expect(writes(api)).toEqual([`DELETE /entities/malware/${RATEL}?mentions=reopen`]);
  // Its names may wait now: the names that wait are counted again.
  await expect.poll(() => countReads(api).length).toBe(counted + 1);
});

test("'It is not a …' deletes with the names rejected and remembered; the page goes on to the list's first entity, with what was said", async ({
  page,
  api,
}) => {
  await open(page, api, { service: new Service(withModel()), address: address("malware", RATEL) });
  await deleteButton(page).click();
  await box(page).getByRole("radio", { name: NOT_ONE }).check();
  await button(box(page), "Delete").click();
  await expect(notices(page)).toHaveText([
    'Deleted "Ratel Loader". The 3 names that were resolved to it are rejected, and 2 names are remembered as never an entity.',
  ]);
  expect(deletes(api)).toHaveLength(1);
  expect(deletes(api)[0]!.query).toEqual({ mentions: ["reject"], remember: ["true"] });
  // The kind's list without it, its first entity shown.
  await expect(page).toHaveURL(new RegExp(`/app/entities/malware/${E.amberloader}$`));
  await expect(entityName(page)).toHaveText("AmberLoader");
  await expect(row(page, "Ratel Loader")).toHaveCount(0);
  await expect(kinds(page)).toHaveText(["Actors6", "Tools6", "Malware4"]);
  // Another entity opened: what was said of the deletion is not kept.
  await row(page, "QakBot").click();
  await expect(entityName(page)).toHaveText("QakBot");
  await expect(notices(page)).toHaveCount(0);
});

test("a deletion the service refuses: its words in the dialog, as text, and the entity stays; a failure that may pass is the dialog's notice", async ({
  page,
  api,
}) => {
  await open(page, api, { service: new Service(withModel()), address: address("malware", RATEL) });
  const route = "/entities/{kind}/{entity_id}";
  await deleteButton(page).click();
  await box(page).getByRole("radio", { name: AGAIN }).check();
  const remove = button(box(page), "Delete");

  api.answer("delete", route, () => conflict(BY_HAND));
  await remove.click();
  await expect(box(page).locator("span[role=alert]")).toHaveText(BY_HAND);
  await expect(box(page).getByRole("radio", { name: AGAIN })).toBeChecked();

  api.answer("delete", route, () => conflict(`It is kept. ${MARKUP}`));
  await remove.click();
  await expect(box(page).locator("span[role=alert]")).toHaveText(`It is kept. ${MARKUP}`);
  await expect(box(page).locator("img, strong")).toHaveCount(0);

  for (const [answer, words] of [
    [down, /^The service is not available\./],
    [broken, /^The service could not answer\./],
  ] as const) {
    api.answer("delete", route, answer);
    await remove.click();
    await expect(box(page).locator("[role=status]")).toHaveText(words);
    await expect(box(page).locator("span[role=alert]")).toHaveCount(0);
  }
  expect(deletes(api)).toHaveLength(4);
  expect(deletes(api).every((call) => call.query["mentions"]?.[0] === "reopen")).toBe(true);

  // Closed: the entity is as it was, and nothing of the refusals is on the page.
  await button(box(page), "Keep the entity").click();
  await expect(box(page)).toHaveCount(0);
  await expect(entityName(page)).toHaveText("Ratel Loader");
  await expect(row(page, "Ratel Loader")).toBeVisible();
  await expect(notices(page)).toHaveCount(0);
  // Opened again, the dialog says nothing of them.
  await deleteButton(page).click();
  await expect(box(page).locator("span[role=alert], [role=status]")).toHaveCount(0);
});

test("a deletion refused after its dialog was closed is said on the page, and the entity stays", async ({
  page,
  api,
}) => {
  await open(page, api, { service: new Service(withModel()), address: address("malware", RATEL) });
  await deleteButton(page).click();
  await box(page).getByRole("radio", { name: AGAIN }).check();
  const waiting = held<void>();
  api.answer("delete", "/entities/{kind}/{entity_id}", async () => {
    await waiting.promise;
    return conflict(BY_HAND);
  });
  await button(box(page), "Delete").click();
  await expect(button(box(page), "Delete")).toHaveAttribute("aria-disabled", "true");
  // Escape closes the dialog while the request is under way.
  await page.keyboard.press("Escape");
  await expect(box(page)).toHaveCount(0);
  waiting.release();
  const said = page.locator("main [data-notices] [role=alert]");
  await expect(said).toHaveText(`The entity was not deleted. ${BY_HAND}`);
  await expect(entityName(page)).toHaveText("Ratel Loader");
  await expect(row(page, "Ratel Loader")).toBeVisible();
  expect(deletes(api)).toHaveLength(1);
  // "Delete" again takes the message off, and its dialog says nothing of it.
  await deleteButton(page).click();
  await expect(said).toHaveCount(0);
  await expect(box(page).locator("span[role=alert], [role=status]")).toHaveCount(0);
});

test("a deletion answered after the page went on to another entity leaves that entity shown, and says what was deleted", async ({
  page,
  api,
}) => {
  const service = await open(page, api, {
    service: new Service(withModel()),
    address: address("malware", RATEL),
  });
  await deleteButton(page).click();
  await box(page).getByRole("radio", { name: NOT_ONE }).check();
  const waiting = held<void>();
  api.answer("delete", "/entities/{kind}/{entity_id}", async () => {
    await waiting.promise;
    return service.remove("malware", RATEL, true);
  });
  await button(box(page), "Delete").click();
  await page.keyboard.press("Escape");
  await expect(box(page)).toHaveCount(0);
  await row(page, "QakBot").click();
  await expect(entityName(page)).toHaveText("QakBot");
  waiting.release();

  await expect(notices(page)).toHaveText([
    'Deleted "Ratel Loader". The 3 names that were resolved to it are rejected, and 2 names are remembered as never an entity.',
  ]);
  // The operator's entity stays; the list has lost the deleted one.
  await expect(page).toHaveURL(new RegExp(`/app/entities/malware/${E.qakbot}$`));
  await expect(entityName(page)).toHaveText("QakBot");
  await expect(row(page, "Ratel Loader")).toHaveCount(0);
  await expect(kinds(page)).toHaveText(["Actors6", "Tools6", "Malware4"]);
  expect(deletes(api)).toHaveLength(1);
  // It is said until the page goes on.
  await row(page, "BlackCat").click();
  await expect(entityName(page)).toHaveText("BlackCat");
  await expect(notices(page)).toHaveCount(0);
});

test("an alias typed for an entity that is then deleted is not asked about: the page goes on to the list", async ({
  page,
  api,
}) => {
  await open(page, api, { service: new Service(withModel()), address: address("malware", RATEL) });
  await aliasField(page).fill("Ratel");
  await deleteButton(page).click();
  await box(page).getByRole("radio", { name: AGAIN }).check();
  await button(box(page), "Delete").click();
  await expect(page).toHaveURL(new RegExp(`/app/entities/malware/${E.amberloader}$`));
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(entityName(page)).toHaveText("AmberLoader");
  await expect(aliasField(page)).toHaveValue("");
  await expect(notices(page)).toHaveText([/^Deleted "Ratel Loader"\. /]);
  expect(writes(api)).toEqual([`DELETE /entities/malware/${RATEL}?mentions=reopen`]);
});
