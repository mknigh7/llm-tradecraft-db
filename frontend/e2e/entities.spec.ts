// Entities (the canvas's Entities artboard): the list by kind with its
// search, the entity shown beside it, the links, the roles and untrusted
// text. The writes are in entities.writes.spec.ts, the look in
// entities.look.spec.ts.
import { answerCampaigns } from "./data/campaigns";
import {
  answerEntities,
  E,
  entity as made,
  ENTITIES,
  KINDS,
  linked,
  mention,
  namesOf,
  R,
  Service,
  type EntityDetail,
  type EntityKind,
} from "./data/entities";
import { OPERATOR, READER, SUBMITTER } from "./data/keys";
import { answerQueue } from "./data/queue";
import { answerReport } from "./data/report";
import { answerReports } from "./data/reports";
import { expect, held, keyDialog, setVisible, signIn, test } from "./fixtures";
import {
  addButton,
  address,
  aliasField,
  aliases,
  aliasSection,
  broken,
  countReads,
  down,
  editButton,
  enterKey,
  entity,
  entityName,
  entityReads,
  findButton,
  head,
  keyAsked,
  kind,
  kinds,
  limited,
  LIST,
  list,
  listLabel,
  listReads,
  MARKUP,
  notesSection,
  notices,
  open,
  reports,
  reportsSection,
  row,
  rows,
  searches,
  searchField,
  shownRow,
  title,
  unauthenticated,
  until,
  waitingNotice,
  writes,
} from "./support/entitiesPage";

const NOTE_ATTACK =
  "Name and description follow ATT&CK and are updated when a newer release is imported.";
const NOTE_OURS = "Name and description are ours and are kept across ATT&CK imports.";
const CREATED =
  "New entities are created from a name in a report: by an operator in the review queue, or from a model's answer about the name.";

test("the address opens the list: its regions in the order drawn, actors by name with the first shown, and what it asks for", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  await expect(title(page)).toHaveText("Entities");
  // The list's address leads on to its first entity's, in the list's place in the history.
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${E.apt29}$`));
  await expect(page.locator("main h1 + p")).toHaveText(
    "The canonical actors, tools and malware families that report names resolve to. Each one keeps every name it is known by, so a search for one alias finds them all.",
  );
  await expect(waitingNotice(page)).toHaveText(
    "11 names are waiting to be resolved. A name that is not an exact alias match stays unlinked until you resolve it to an entity, create a new entity from it, or reject it.Resolve in the review queue",
  );
  await expect(waitingNotice(page).locator("a")).toHaveAttribute("href", "/app/review");
  await expect(kinds(page)).toHaveText(["Actors5", "Tools5", "Malware4"]);
  await expect(kind(page, "Actors")).toHaveAttribute("aria-pressed", "true");
  await expect(kind(page, "Tools")).toHaveAttribute("aria-pressed", "false");
  await expect(searchField(page)).toHaveAttribute("placeholder", "Find by name or alias");
  await expect(searchField(page)).toHaveValue("");
  await expect(findButton(page)).toHaveText("Find");

  // The service lists by creation; the page by name.
  await expect(listLabel(page)).toHaveText("Actors, by name");
  await expect(rows(page)).toHaveText([
    "APT29G00167 reports",
    "Cluster Amberoperator-made2 reports",
    "FIN7G00460 reports",
    "Scattered SpiderG10154 reports",
    "Volt TyphoonG10173 reports",
  ]);
  await expect(rows(page).nth(1)).toHaveAttribute("href", `/app/entities/actor/${E.amber}`);
  await expect(shownRow(page)).toHaveText(["APT29G00167 reports"]);
  await expect(list(page).locator("> p")).toHaveText([CREATED]);

  // The first of the list is shown.
  await expect(entityName(page)).toHaveText("APT29");
  await expect(head(page)).toHaveText(
    `APT29actorfrom ATT&CKATT&CK G0016Threat group attributed to a foreign intelligence service, active against government, diplomatic and technology targets.${NOTE_ATTACK}`,
  );
  await expect(aliasSection(page).locator("h3")).toHaveText("Names and aliases · 7");
  await expect(aliases(page)).toHaveText([
    "APT29ATT&CK",
    "Blue Kitsuneoperator",
    "Cozy BearATT&CK",
    "Midnight BlizzardATT&CK",
    "NOBELIUMATT&CK",
    "The DukesATT&CK",
    "UNC2452ATT&CK",
  ]);
  await expect(aliasField(page)).toHaveAttribute("placeholder", "Add a name this is also known by");
  await expect(addButton(page)).toBeVisible();
  await expect(aliasSection(page).locator("> p")).toHaveText(
    "A name can belong to only one actor, ignoring case. Names in reports that match an alias exactly are linked without review.",
  );
  await expect(notesSection(page)).toHaveText("NotesEditReproducibility notes · None written yet.");
  await expect(reportsSection(page).locator("h3")).toHaveText("Linked reports · 7");
  await expect(reportsSection(page).locator("> p").first()).toHaveText(
    "Under each report: the names in it that were linked to this actor, and whether a name matched an alias exactly or an operator chose. Up to 20 names for a report.",
  );
  await expect(reports(page)).toHaveText([
    'Supply chain implant in build pipelinesSample Publisher Three · published 2026-10-02written as "Midnight Blizzard" · line 14 · exact alias matchwritten as "APT29" · line 52 · exact alias match',
    'OAuth application abuse in mail tenantsSample Publisher One · published 2026-10-21written as "Blue Kitsune" · line 9 · chosen by an operator on 2026-10-22',
  ]);
  await expect(reports(page).first().locator("a")).toHaveAttribute("href", `/app/reports/${R.supply.id}`);
  await expect(reportsSection(page).locator("> p").last()).toHaveText("Showing 2 of 7 linked reports.");

  // The regions in the order drawn (the first holds the entity's notices).
  expect(
    await page
      .locator("main > *")
      .evaluateAll((parts) =>
        parts.map((part) => part.getAttribute("aria-label") ?? part.getAttribute("role") ?? part.tagName),
      ),
  ).toEqual(["DIV", "Entities", "status", "DIV", "DIV"]);
  expect(
    await page
      .locator("main article > *")
      .evaluateAll((parts) => parts.map((part) => part.getAttribute("aria-labelledby") ?? part.tagName)),
  ).toEqual(["DIV", "en-al", "en-tool", "en-rep"]);
  await expect(entity(page)).toHaveAttribute("aria-labelledby", "en-name");

  // One request for the names that wait, one for each kind's list, one
  // for the entity shown; and the page does not poll.
  expect(countReads(api)).toHaveLength(1);
  expect(listReads(api).map((call) => call.query)).toEqual([
    { kind: ["actor"], limit: ["200"] },
    { kind: ["tool"], limit: ["200"] },
    { kind: ["malware"], limit: ["200"] },
  ]);
  expect(entityReads(api).map((call) => call.path)).toEqual([`/entities/actor/${E.apt29}`]);
  await page.clock.runFor(120_000);
  expect(listReads(api)).toHaveLength(3);
  expect(entityReads(api)).toHaveLength(1);

  // The tab seen again: everything is read again.
  await setVisible(page, false);
  await setVisible(page, true);
  await expect.poll(() => listReads(api).length).toBe(6);
  await expect.poll(() => entityReads(api).length).toBe(2);
  await expect.poll(() => countReads(api).length).toBe(2);
  expect(writes(api)).toEqual([]);
});

const FIRST: Record<EntityKind, { address: string; label: string; pressed: string; head: string; notes: string; help: string }> = {
  actor: {
    address: LIST,
    label: "Actors, by name",
    pressed: "Actors",
    head: `APT29actorfrom ATT&CKATT&CK G0016Threat group attributed to a foreign intelligence service, active against government, diplomatic and technology targets.${NOTE_ATTACK}`,
    notes: "NotesEditReproducibility notes · None written yet.",
    help: "only one actor,",
  },
  tool: {
    address: `${LIST}?kind=tool`,
    label: "Tools, by name",
    pressed: "Tools",
    head: `certutiltoolfrom ATT&CKATT&CK S0160Built-in Windows utility for certificate services, used to download and decode files.${NOTE_ATTACK}`,
    notes:
      "Can we use itEditTool kindLOLBinReproducibility notes · Usable. Present on every Windows host; nothing to install.",
    help: "only one tool,",
  },
  malware: {
    address: `${LIST}?kind=malware`,
    label: "Malware, by name",
    pressed: "Malware",
    head: `AmberLoadermalware familyoperator-madeDeleteNo ATT&CK ID${"Our name for the script loader described in the mail tenant reports. Not tracked publicly under one name."}${NOTE_OURS}`,
    notes: "NotesEditReproducibility notes · None written yet.",
    help: "only one malware family,",
  },
};

for (const one of KINDS) {
  test(`each kind of the address: '${one}' opens its list, by name, and its first entity`, async ({
    page,
    api,
  }) => {
    const expected = FIRST[one];
    await open(page, api, { address: expected.address });
    await expect(listLabel(page)).toHaveText(expected.label);
    await expect(list(page).locator("a > span:first-child > span:first-child")).toHaveText(namesOf(one));
    await expect(page.locator('main [role=group][aria-label="Kind"] button[aria-pressed="true"]')).toHaveText([
      /^\D+\d$/,
    ]);
    await expect(kind(page, expected.pressed)).toHaveAttribute("aria-pressed", "true");
    await expect(entityName(page)).toHaveText(namesOf(one)[0]!);
    await expect(head(page)).toHaveText(expected.head);
    await expect(notesSection(page)).toHaveText(expected.notes);
    await expect(aliasSection(page).locator("> p")).toContainText(expected.help);
    await expect(shownRow(page)).toHaveCount(1);
    // The three lists are read whatever the kind; the search is not made.
    expect(listReads(api).map((call) => call.query["kind"])).toEqual([["actor"], ["tool"], ["malware"]]);
    const first = ENTITIES.filter((each) => each.kind === one).find((each) => each.name === namesOf(one)[0])!;
    expect(entityReads(api).map((call) => call.path)).toEqual([`/entities/${one}/${first.id}`]);
    // The address is the first entity's now; it is read once all the same.
    await expect(page).toHaveURL(new RegExp(`/app/entities/${one}/${first.id}$`));
    expect(entityReads(api)).toHaveLength(1);
  });
}

test("a kind's button lists its kind, by mouse and by keyboard; it is in the address, asks for the entity alone, and Back restores", async ({
  page,
  api,
}) => {
  await open(page, api);
  // The list's address led on to its first entity's.
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${E.apt29}$`));
  await kind(page, "Tools").click();
  await expect(page).toHaveURL(new RegExp(`/app/entities/tool/${E.certutil}$`));
  await expect(listLabel(page)).toHaveText("Tools, by name");
  await expect(kind(page, "Tools")).toHaveAttribute("aria-pressed", "true");
  await expect(kind(page, "Actors")).toHaveAttribute("aria-pressed", "false");
  await expect(entityName(page)).toHaveText("certutil");
  // By keyboard: Tab goes on to the next kind; Enter and Space press it.
  await kind(page, "Tools").focus();
  await page.keyboard.press("Tab");
  await expect(kind(page, "Malware")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/app/entities/malware/${E.amberloader}$`));
  await expect(entityName(page)).toHaveText("AmberLoader");
  await kind(page, "Actors").focus();
  await page.keyboard.press("Space");
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${E.apt29}$`));
  await expect(entityName(page)).toHaveText("APT29");
  // The lists were read once; each kind's first entity was asked for.
  expect(listReads(api)).toHaveLength(3);
  expect(entityReads(api).map((call) => call.path)).toEqual([
    `/entities/actor/${E.apt29}`,
    `/entities/tool/${E.certutil}`,
    `/entities/malware/${E.amberloader}`,
    `/entities/actor/${E.apt29}`,
  ]);

  // Back: one step for each kind, the list's own address not among them.
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/app/entities/malware/${E.amberloader}$`));
  await expect(listLabel(page)).toHaveText("Malware, by name");
  await expect(entityName(page)).toHaveText("AmberLoader");
  await page.goForward();
  await expect(listLabel(page)).toHaveText("Actors, by name");

  // From an entity's address a kind's button leads to that kind's list.
  await row(page, "Volt Typhoon").click();
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${E.volt}$`));
  await kind(page, "Tools").click();
  await expect(page).toHaveURL(new RegExp(`/app/entities/tool/${E.certutil}$`));
  await expect(entityName(page)).toHaveText("certutil");
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${E.volt}$`));
  await expect(entityName(page)).toHaveText("Volt Typhoon");
  expect(writes(api)).toEqual([]);
});

test("'Find' and Enter search by name or alias: the request, the alias that matched, the label and the address; the kind keeps the search, and Back restores it", async ({
  page,
  api,
}) => {
  await open(page, api);
  await searchField(page).fill("  bear ");
  await findButton(page).click();
  // The search's address leads on to the first entity found, with the search beside it.
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${E.apt29}\\?q=bear$`));
  await expect(listLabel(page)).toHaveText('Actors with a name matching "bear"');
  // The alias that matched stands under the name it is not.
  await expect(rows(page)).toHaveText(["APT29also Cozy BearG00167 reports"]);
  await expect(searchField(page)).toHaveValue("bear");
  expect(searches(api).map((call) => call.query)).toEqual([
    { kind: ["actor"], q: ["bear"], limit: ["200"] },
  ]);
  await expect(rows(page).first()).toHaveAttribute("href", `/app/entities/actor/${E.apt29}?q=bear`);

  // Enter in the field; a name that matches by itself has no line under it.
  await searchField(page).fill("spider");
  await searchField(page).press("Enter");
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${E.fin7}\\?q=spider$`));
  await expect(rows(page)).toHaveText([
    "FIN7also Carbon SpiderG00460 reports",
    "Scattered SpiderG10154 reports",
  ]);
  // The first of what was found is shown.
  await expect(entityName(page)).toHaveText("FIN7");
  expect(searches(api)[1]!.query).toEqual({ kind: ["actor"], q: ["spider"], limit: ["200"] });

  // Another kind keeps the text. Nothing found: the list's address stays.
  await kind(page, "Malware").click();
  await expect(page).toHaveURL(/\/app\/entities\?kind=malware&q=spider$/);
  await expect(listLabel(page)).toHaveText('Malware with a name matching "spider"');
  await expect(rows(page)).toHaveCount(0);
  await expect(list(page).locator("div > p")).toHaveText(
    "No malware family has a name matching that. If a report uses it, it will be waiting in the review queue.",
  );
  await expect(entity(page)).toHaveCount(0);
  expect(searches(api)[2]!.query).toEqual({ kind: ["malware"], q: ["spider"], limit: ["200"] });
  // The numbers on the kinds are those of the whole lists.
  await expect(kinds(page)).toHaveText(["Actors5", "Tools5", "Malware4"]);

  // Back, step by step: the text, the list and the field are the address's.
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${E.fin7}\\?q=spider$`));
  await expect(searchField(page)).toHaveValue("spider");
  await expect(rows(page)).toHaveCount(2);
  await expect(entityName(page)).toHaveText("FIN7");
  await page.goBack();
  await expect(searchField(page)).toHaveValue("bear");
  await expect(rows(page)).toHaveText(["APT29also Cozy BearG00167 reports"]);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${E.apt29}$`));
  await expect(searchField(page)).toHaveValue("");
  await expect(rows(page)).toHaveCount(5);

  // An emptied field searches for nothing: the whole list, no request.
  const before = searches(api).length;
  await page.goForward();
  await expect(rows(page)).toHaveCount(1);
  // The answer the page had for this text shows at once, while it is
  // asked for again: the request is waited for, not the row.
  await expect.poll(() => searches(api).length).toBe(before + 1);
  const asked = before + 1;
  await searchField(page).fill("");
  await findButton(page).click();
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${E.apt29}$`));
  await expect(rows(page)).toHaveCount(5);
  expect(searches(api)).toHaveLength(asked);
  // The same search again on the list asks again.
  await searchField(page).fill("bear");
  await findButton(page).click();
  await expect(rows(page)).toHaveCount(1);
  // As above: the request is waited for, not the row.
  await expect.poll(() => searches(api).length).toBe(asked + 1);
  await findButton(page).click();
  await expect.poll(() => searches(api).length).toBe(asked + 2);
  // And no more than that.
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${E.apt29}\\?q=bear$`));
  expect(searches(api)).toHaveLength(asked + 2);
  expect(writes(api)).toEqual([]);
});

test("a search from an entity's address goes to the list; a row found opens with the search kept beside it", async ({
  page,
  api,
}) => {
  await open(page, api, { address: address("actor", E.volt) });
  await expect(entityName(page)).toHaveText("Volt Typhoon");
  await searchField(page).fill("unc");
  await searchField(page).press("Enter");
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${E.apt29}\\?q=unc$`));
  await expect(rows(page)).toHaveText([
    "APT29also UNC2452G00167 reports",
    "Scattered Spideralso UNC3944G10154 reports",
  ]);
  await expect(entityName(page)).toHaveText("APT29");
  await row(page, "Scattered Spider").click();
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${E.spider}\\?q=unc$`));
  await expect(entityName(page)).toHaveText("Scattered Spider");
  await expect(rows(page)).toHaveCount(2);
  await expect(shownRow(page)).toHaveText(["Scattered Spideralso UNC3944G10154 reports"]);
  await expect(searchField(page)).toHaveValue("unc");
  // The search was made once: opening a row does not ask again.
  expect(searches(api)).toHaveLength(1);
  await page.goBack();
  await expect(entityName(page)).toHaveText("APT29");
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${E.volt}$`));
  await expect(entityName(page)).toHaveText("Volt Typhoon");
  await expect(searchField(page)).toHaveValue("");
});

test("a search: loading, a failure in the list's place that is tried again, and the wait the service asks for is kept", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true });
  const gate = held<void>();
  let answer: "down" | "ok" | "limited" = "down";
  api.answer("get", "/entities", async (call) => {
    const q = call.query["q"]?.[0];
    if (q === undefined) return service.list(call.query["kind"]![0]!, "", 200);
    await gate.promise;
    return answer === "down" ? down() : answer === "limited" ? limited(120) : service.list("actor", q, 200);
  });
  await searchField(page).fill("typhoon");
  await findButton(page).click();
  await expect(list(page).locator("[role=status]")).toHaveText("Loading the entities…");
  await expect(rows(page)).toHaveCount(0);
  // Nothing of the list before is shown as the search's result.
  await expect(entity(page)).toHaveCount(0);
  await expect.poll(() => searches(api).length).toBe(1);
  gate.release();
  await expect(list(page).locator("[role=status]")).toContainText("The page tries again in 5 seconds.");
  answer = "ok";
  await until(page, () => expect(searches(api)).toHaveLength(2));
  await expect(rows(page)).toHaveText(["Volt TyphoonG10173 reports"]);
  await expect(entityName(page)).toHaveText("Volt Typhoon");

  // The tab seen again: too many requests. The notice, over what is shown.
  answer = "limited";
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notices(page)).toHaveText([
    /^Too many requests\. .*The page tries again in 1\d\d seconds\. What you see may be out of date\.Try again now$/,
  ]);
  await expect(rows(page)).toHaveCount(1);
  const asked = searches(api).length;
  // Nothing cuts the wait short: not time short of it, not "Find" again.
  await page.clock.runFor(60_000);
  await findButton(page).click();
  await page.clock.runFor(30_000);
  expect(searches(api)).toHaveLength(asked);
  answer = "ok";
  await notices(page).getByRole("button", { name: "Try again now" }).click();
  await expect(notices(page)).toHaveCount(0);
});

test("an earlier search answered late does not replace a later one, and is given up", async ({ page, api }) => {
  const service = await open(page, api);
  const slow = held<void>();
  api.answer("get", "/entities", async (call) => {
    const q = call.query["q"]?.[0] ?? "";
    if (q === "spider") await slow.promise;
    return service.list(call.query["kind"]![0]!, q, 200);
  });
  await searchField(page).fill("spider");
  await findButton(page).click();
  await expect.poll(() => searches(api).length).toBe(1);
  await searchField(page).fill("volt");
  await findButton(page).click();
  await expect(rows(page)).toHaveText(["Volt TyphoonG10173 reports"]);
  await expect.poll(() => searches(api)[0]!.aborted).toBe(true);
  slow.release();
  await expect(listLabel(page)).toHaveText('Actors with a name matching "volt"');
  await expect(rows(page)).toHaveText(["Volt TyphoonG10173 reports"]);
  await expect(entityName(page)).toHaveText("Volt Typhoon");
  await expect(searchField(page)).toHaveValue("volt");
});

test("a row opens its entity at its own address, by mouse and by keyboard; the list stays and is not read again; an entity answered late is not shown under another", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  await row(page, "Cluster Amber").click();
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${E.amber}$`));
  await expect(entityName(page)).toHaveText("Cluster Amber");
  await expect(head(page)).toHaveText(
    `Cluster Amberactoroperator-madeDeleteNo ATT&CK IDOur working name for the operators behind the mail tenant consent phishing reports. No public attribution.${NOTE_OURS}`,
  );
  await expect(aliases(page)).toHaveText(["Cluster Amberoperator", "TA-Amberoperator"]);
  await expect(shownRow(page)).toHaveText(["Cluster Amberoperator-made2 reports"]);
  await expect(rows(page)).toHaveCount(5);
  // By keyboard: Tab from one row to the next, Enter opens it.
  await row(page, "Cluster Amber").focus();
  await page.keyboard.press("Tab");
  await expect(row(page, "FIN7")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${E.fin7}$`));
  await expect(entityName(page)).toHaveText("FIN7");
  // No report: the count and the sentence.
  await expect(reportsSection(page).locator("h3")).toHaveText("Linked reports · 0");
  await expect(reports(page)).toHaveCount(0);
  await expect(reportsSection(page).locator("> p").last()).toHaveText("No report is linked to this entity yet.");
  expect(listReads(api)).toHaveLength(3);

  // One entity's answer held, the next opened: the late answer shows nowhere.
  const slow = held<void>();
  api.answer("get", "/entities/{kind}/{entity_id}", async (call) => {
    const id = Number(call.params["entity_id"]);
    if (id === E.spider) await slow.promise;
    return structuredClone(service.get("actor", id)!);
  });
  await row(page, "Scattered Spider").click();
  await expect(entity(page).locator("[role=status]")).toHaveText("Loading the entity…");
  await row(page, "Volt Typhoon").click();
  await expect(entityName(page)).toHaveText("Volt Typhoon");
  const asked = entityReads(api).find((call) => call.path.endsWith(`/${E.spider}`))!;
  await expect.poll(() => asked.aborted).toBe(true);
  slow.release();
  await expect(entityName(page)).toHaveText("Volt Typhoon");
  await expect(aliases(page).first()).toHaveText("BRONZE SILHOUETTEATT&CK");

  // Back and Forward: the entity is the address's.
  await page.goBack();
  await expect(entityName(page)).toHaveText("Scattered Spider");
  await page.goBack();
  await expect(entityName(page)).toHaveText("FIN7");
  await page.goForward();
  await page.goForward();
  await expect(entityName(page)).toHaveText("Volt Typhoon");
  expect(listReads(api)).toHaveLength(3);
});

test("an entity's address opens directly: the entity, its kind's list beside it with its row marked", async ({
  page,
  api,
}) => {
  await open(page, api, { address: address("tool", E.screenconnect) });
  await expect(entityName(page)).toHaveText("ScreenConnect");
  await expect(listLabel(page)).toHaveText("Tools, by name");
  await expect(kind(page, "Tools")).toHaveAttribute("aria-pressed", "true");
  await expect(rows(page)).toHaveText([
    "certutilS01605 reports",
    "Cobalt StrikeS01549 reports",
    "Evilginxoperator-made2 reports",
    "MimikatzS00026 reports",
    "ScreenConnectoperator-made3 reports",
  ]);
  await expect(shownRow(page)).toHaveText(["ScreenConnectoperator-made3 reports"]);
  await expect(notesSection(page)).toHaveText(
    "Can we use itEditTool kindcommercialReproducibility notes · Usable with our own licence only. Trial instances must not be used for emulation.",
  );
  await expect(aliasSection(page).locator("> p")).toContainText("only one tool, ignoring case.");
  await expect(reportsSection(page).locator("> p").first()).toContainText("linked to this tool,");
  expect(entityReads(api).map((call) => call.path)).toEqual([`/entities/tool/${E.screenconnect}`]);
});

test("an entity that does not exist, one of another kind, and an address that is no number: said where the entity would be, with the list beside it", async ({
  page,
  api,
}) => {
  await open(page, api, { address: address("actor", 999) });
  await expect(entity(page).locator("h2")).toHaveText("This actor was not found");
  await expect(entity(page).locator("h2 + p")).toHaveText("Entity not found.");
  await expect(rows(page)).toHaveCount(5);
  await expect(shownRow(page)).toHaveCount(0);
  // A tool's number under "actor": the service has no such actor.
  await page.goto(address("actor", E.mimikatz));
  await expect(entity(page).locator("h2")).toHaveText("This actor was not found");
  await page.goto(address("malware", E.apt29));
  await expect(entity(page).locator("h2")).toHaveText("This malware family was not found");
  await expect(listLabel(page)).toHaveText("Malware, by name");
  await entity(page).getByRole("link", { name: "All malware" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/entities/malware/${E.amberloader}$`));
  await expect(entityName(page)).toHaveText("AmberLoader");

  // A number no row can have: nothing is asked for it.
  const asked = entityReads(api).length;
  await page.goto("/app/entities/tool/9007199254740993");
  await expect(entity(page).locator("h2")).toHaveText("This tool was not found");
  await expect(entity(page).locator("h2 + p")).toHaveText("No tool has that number.");
  await expect(rows(page)).toHaveCount(5);
  await entity(page).getByRole("link", { name: "All tools" }).click();
  await expect(entityName(page)).toHaveText("certutil");
  expect(entityReads(api).filter((call) => call.path.includes("9007199254740993"))).toHaveLength(0);
  expect(entityReads(api).length).toBeGreaterThan(asked);
});

test("an entity's parts as the service gives them: no description, a figure, a range of lines, a choice with no date, a report with no title or publisher, a tool with no kind", async ({
  page,
  api,
}) => {
  const bare: EntityDetail = made(31, "tool", "comsvcs.dll", {
    reports: 61,
    aliases: [{ id: 3100, alias: "comsvcs.dll", source: "operator" }],
    linked_reports: [
      linked(
        { id: 77, title: "", publisher: "", published_on: "" },
        mention("comsvcs", 4, "alias", { start_line: 4, end_line: 9 }),
        mention("the DLL", 0, "operator", {
          start_line: null,
          end_line: null,
          figure_id: 8,
          figure_ordinal: 3,
          resolved_at: null,
        }),
      ),
      { ...linked(R.edge), title: null, publisher: null, published_on: null, id: 78 },
    ],
  });
  await open(page, api, {
    service: new Service([...ENTITIES, bare]),
    address: address("tool", 31),
  });
  await expect(head(page)).toHaveText(`comsvcs.dlltooloperator-madeDeleteNo ATT&CK ID${NOTE_OURS}`);
  await expect(head(page).locator("p")).toHaveCount(1);
  await expect(aliasSection(page).locator("h3")).toHaveText("Names and aliases · 1");
  await expect(notesSection(page)).toHaveText(
    "Can we use itEditTool kindnot setReproducibility notes · None written yet.",
  );
  await expect(reportsSection(page).locator("h3")).toHaveText("Linked reports · 61");
  await expect(reports(page)).toHaveText([
    'Report 77written as "comsvcs" · lines 4–9 · exact alias matchwritten as "the DLL" · figure F3 · chosen by an operator',
    "Report 78",
  ]);
  await expect(reportsSection(page).locator("> p").last()).toHaveText("Showing 2 of 61 linked reports.");
  // The row of an entity that is newest stands where its name puts it.
  await expect(rows(page).nth(2)).toHaveText("comsvcs.dlloperator-made61 reports");
  await expect(kinds(page)).toHaveText(["Actors5", "Tools6", "Malware4"]);
});

test("an entity a model made: its head says so, and a name a model decided is told from one an alias matched", async ({
  page,
  api,
}) => {
  const byModel: EntityDetail = made(32, "malware", "MgBot", {
    source: "model",
    reports: 1,
    aliases: [{ id: 3200, alias: "MgBot", source: "model" }],
    linked_reports: [linked(R.edge, mention("MgBot", 12, "model"), mention("mgbot", 40))],
  });
  await open(page, api, {
    service: new Service([...ENTITIES, byModel]),
    address: address("malware", 32),
  });
  await expect(head(page)).toHaveText(
    `MgBotmalware familymodel-madeDeleteNo ATT&CK IDA model's answer about a name made this entity. ${NOTE_OURS}`,
  );
  // The note names the model only where a name shown was decided by one.
  await expect(reportsSection(page).locator("> p").first()).toHaveText(
    "Under each report: the names in it that were linked to this malware family, and whether a name matched an alias exactly, an operator chose, or a model decided. Up to 20 names for a report.",
  );
  await expect(reports(page)).toHaveText([
    'Edge device access to utility networksSample Publisher Four · published 2026-08-27written as "MgBot" · line 12 · decided by a model on 2026-10-22written as "mgbot" · line 40 · exact alias match',
  ]);
});

test("the names that wait: their number, one name, none; the way to the queue for an operator, which opens it", async ({
  page,
  api,
}) => {
  await open(page, api, { waiting: 1 });
  await expect(waitingNotice(page).locator("strong")).toHaveText("1 name is waiting to be resolved.");
  answerQueue(api);
  await waitingNotice(page).getByRole("link", { name: "Resolve in the review queue" }).click();
  await expect(page.locator("main h1")).toHaveText("Review queue");
  await expect(page).toHaveURL(/\/app\/review$/);
});

test("no name waits: no notice; no entity of a kind: its list says so and nothing is shown beside it", async ({
  page,
  api,
}) => {
  await open(page, api, {
    waiting: 0,
    service: new Service(ENTITIES.filter((one) => one.kind !== "malware")),
    address: `${LIST}?kind=malware`,
  });
  await expect(kinds(page)).toHaveText(["Actors5", "Tools5", "Malware0"]);
  await expect(waitingNotice(page)).toHaveCount(0);
  await expect(list(page).locator("div > p")).toHaveText("No malware family is stored yet.");
  await expect(entity(page)).toHaveCount(0);
  await expect(list(page).locator("> p")).toHaveText([CREATED]);
  expect(entityReads(api)).toHaveLength(0);
});

test("a list as long as one request can be says so, and its kind's number is '200+'", async ({ page, api }) => {
  const many = Array.from({ length: 205 }, (_, index) =>
    made(1000 + index, "malware", `Family ${String(index).padStart(3, "0")}`),
  );
  await open(page, api, { service: new Service([...ENTITIES, ...many]), address: `${LIST}?kind=malware` });
  await expect(kinds(page)).toHaveText(["Actors5", "Tools5", "Malware200+"]);
  await expect(rows(page)).toHaveCount(200);
  // The newest 200 of them, by name.
  await expect(rows(page).first()).toContainText("Family 005");
  await expect(list(page).locator("> p")).toHaveText([
    "The newest 200 are listed. Find one that is not here by its name or an alias.",
    CREATED,
  ]);
  // A search reaches the others.
  await searchField(page).fill("Family 003");
  await searchField(page).press("Enter");
  await expect(rows(page)).toHaveText(["Family 003operator-made0 reports"]);
  await expect(list(page).locator("> p")).toHaveText([CREATED]);
});

test("loading; lists that cannot be read are the whole page and are tried again on the waits; a later failure is the notice, and the wait the service asks for is kept", async ({
  page,
  api,
}) => {
  await page.clock.install({ time: new Date("2026-11-14T10:00:00Z") });
  await page.clock.pauseAt(new Date("2026-11-14T10:00:01Z"));
  await signIn(page, api);
  const service = answerEntities(api);
  const gate = held<void>();
  let answer: "down" | "ok" | "limited" = "down";
  api.answer("get", "/entities", async (call) => {
    await gate.promise;
    return answer === "down"
      ? down()
      : answer === "limited"
        ? limited(120)
        : service.list(call.query["kind"]![0]!, call.query["q"]?.[0] ?? "", 200);
  });
  await page.goto(LIST);
  await expect(page.locator("main [role=status]")).toHaveText("Loading…");
  await expect(page.locator("main h1")).toHaveCount(0);
  await expect.poll(() => listReads(api).length).toBe(3);
  // The entity waits for the list: it says which is first.
  expect(entityReads(api)).toHaveLength(0);
  gate.release();
  await expect(page.locator("main h1")).toHaveText("The page could not be loaded");
  await expect(page.locator("main h1 + p")).toHaveText(
    "The service is not available. Nothing was changed. The page tries again in 5 seconds.",
  );
  answer = "ok";
  await until(page, () => expect(listReads(api).length).toBeGreaterThanOrEqual(6));
  await expect(title(page)).toHaveText("Entities");
  await expect(rows(page)).toHaveCount(5);
  await expect(entityName(page)).toHaveText("APT29");

  // The tab seen again: too many requests. The notice, over what is shown.
  answer = "limited";
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notices(page)).toHaveText([
    /^Too many requests\. .*The page tries again in 1\d\d seconds\. What you see may be out of date\.Try again now$/,
  ]);
  await expect(rows(page)).toHaveCount(5);
  const asked = listReads(api).length;
  await page.clock.runFor(60_000);
  await setVisible(page, false);
  await setVisible(page, true);
  await page.clock.runFor(30_000);
  expect(listReads(api)).toHaveLength(asked);
  answer = "ok";
  await notices(page).getByRole("button", { name: "Try again now" }).click();
  await expect(notices(page)).toHaveCount(0);
  expect(writes(api)).toEqual([]);
});

test("the entity's read: a failure in its place that is tried again; a later one is the notice at the top; the names that wait failing is a notice too", async ({
  page,
  api,
}) => {
  await page.clock.install({ time: new Date("2026-11-14T10:00:00Z") });
  await page.clock.pauseAt(new Date("2026-11-14T10:00:01Z"));
  await signIn(page, api);
  const service = answerEntities(api);
  let answer: "broken" | "ok" = "broken";
  api.answer("get", "/entities/{kind}/{entity_id}", () =>
    answer === "broken" ? broken() : structuredClone(service.get("actor", E.apt29)!),
  );
  api.answer("get", "/counts", down);
  await page.goto(LIST);
  await expect(title(page)).toHaveText("Entities");
  await expect(entity(page).locator("[role=status]")).toContainText("The page tries again in 5 seconds.");
  await expect(rows(page)).toHaveCount(5);
  // The names that wait could not be read: a notice, and no number.
  await expect(notices(page)).toHaveCount(1);
  await expect(waitingNotice(page)).toHaveCount(0);
  answer = "ok";
  await entity(page).getByRole("button", { name: "Try again now" }).click();
  await expect(entityName(page)).toHaveText("APT29");

  // The tab seen again and the entity fails: the notice, over the entity.
  answer = "broken";
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notices(page)).toHaveCount(2);
  await expect(entityName(page)).toHaveText("APT29");
  await expect(aliases(page)).toHaveCount(7);
});

for (const who of [READER, SUBMITTER]) {
  test(`a ${who.role} reads everything and is offered nothing that writes`, async ({ page, api }) => {
    await open(page, api, { who, address: address("tool", E.evilginx) });
    await expect(entityName(page)).toHaveText("Evilginx");
    await expect(aliases(page)).toHaveCount(3);
    await expect(aliasField(page)).toHaveCount(0);
    await expect(addButton(page)).toHaveCount(0);
    await expect(editButton(page)).toHaveCount(0);
    await expect(notesSection(page)).toHaveText(
      "Can we use itTool kindopen sourceReproducibility notes · Usable. Open source, runs on our own infrastructure. Needs a registered domain and certificate set up before the campaign starts.",
    );
    // The help of the aliases is for every key; the way to the queue is not.
    await expect(aliasSection(page).locator("> p")).toContainText("only one tool, ignoring case.");
    await expect(waitingNotice(page)).toContainText("11 names are waiting to be resolved.");
    await expect(waitingNotice(page).locator("a")).toHaveCount(0);
    await expect(reports(page)).toHaveCount(1);
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText(
      who.role === "reader"
        ? ["Reports", "Entities", "Campaigns", "Clusters", "Feeds"]
        : ["Reports", "Entities", "Campaigns", "Clusters", "Feeds"],
    );
    expect(writes(api)).toEqual([]);
  });
}

test("untrusted text shows as text: a name, an alias, a description, notes, a title, a publisher and a name as written", async ({
  page,
  api,
}) => {
  const hostile = made(41, "tool", `Tool ${MARKUP}`, {
    description: `Described ${MARKUP}`,
    reproducibility_notes: `Notes ${MARKUP}\n# not a heading`,
    aliases: [
      { id: 4101, alias: `Alias ${MARKUP}`, source: "attack" },
      { id: 4100, alias: `Tool ${MARKUP}`, source: "operator" },
    ],
    reports: 1,
    linked_reports: [
      linked(
        { id: 79, title: `Title ${MARKUP}`, publisher: `Publisher ${MARKUP}`, published_on: "2026-10-02" },
        mention(`Written ${MARKUP}`, 3),
      ),
    ],
  });
  await open(page, api, { service: new Service([...ENTITIES, hostile]), address: address("tool", 41) });
  await expect(entityName(page)).toHaveText(`Tool ${MARKUP}`);
  await expect(row(page, `Tool ${MARKUP}`)).toHaveCount(1);
  await expect(head(page).locator("p").first()).toHaveText(`Described ${MARKUP}`);
  await expect(aliases(page)).toHaveText([`Alias ${MARKUP}ATT&CK`, `Tool ${MARKUP}operator`]);
  await expect(notesSection(page).locator("p")).toHaveText(
    `Reproducibility notes · Notes ${MARKUP}\n# not a heading`,
  );
  await expect(reports(page)).toHaveText([
    `Title ${MARKUP}Publisher ${MARKUP} · published 2026-10-02written as "Written ${MARKUP}" · line 3 · exact alias match`,
  ]);
  // Nothing of it became an element.
  await expect(page.locator("main img, main article strong, main article em, main h1 ~ * h1")).toHaveCount(0);
  await expect(page.locator('main a[href^="javascript"]')).toHaveCount(0);
  // A search's text is in the label as text, and a matched alias in its row.
  await searchField(page).fill("<img");
  await searchField(page).press("Enter");
  await expect(listLabel(page)).toHaveText('Tools with a name matching "<img"');
  await expect(rows(page)).toHaveCount(1);
  await expect(page.locator("main img")).toHaveCount(0);
});

test("the links out: a linked report's title opens the report; the navigation leads here and on", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api);
  answerEntities(api);
  await page.goto("/app/reports");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Entities" }).click();
  await expect(title(page)).toHaveText("Entities");
  await expect(page.getByRole("navigation", { name: "Main" }).locator('[aria-current="page"]')).toHaveText([
    "Entities",
  ]);
  await expect(entityName(page)).toHaveText("APT29");
  answerReport(api);
  const link = reports(page).first().getByRole("link", { name: "Supply chain implant in build pipelines" });
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/app/reports/${R.supply.id}$`));
  await expect(page.locator("main h1")).toBeVisible();
  await page.goBack();
  await expect(entityName(page)).toHaveText("APT29");
  answerCampaigns(api);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Campaigns" }).click();
  await expect(page.locator("main h1")).toHaveText("Campaigns");
});

test("leaving the page gives up what it was reading", async ({ page, api }) => {
  await signIn(page, api);
  answerEntities(api);
  answerCampaigns(api);
  const never = held<void>();
  api.answer("get", "/entities", async () => {
    await never.promise;
    return [];
  });
  api.answer("get", "/counts", async () => {
    await never.promise;
    return down();
  });
  await page.goto(LIST);
  await expect.poll(() => listReads(api).length).toBe(3);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Campaigns" }).click();
  await expect(page.locator("main h1")).toHaveText("Campaigns");
  await expect.poll(() => listReads(api).every((call) => call.aborted)).toBe(true);
  await expect.poll(() => countReads(api).every((call) => call.aborted)).toBe(true);
  never.release();
  await expect(page.locator("main h1")).toHaveText("Campaigns");
});

test("the key lost while the page is shown: the key dialog over the page, and a new key reads everything again", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true });
  await expect(entityName(page)).toHaveText("APT29");
  api.answer("get", "/entities/{kind}/{entity_id}", unauthenticated);
  await setVisible(page, false);
  await setVisible(page, true);
  await keyAsked(page);
  await expect(keyDialog(page)).toBeVisible();
  // What was read stays under it; nothing that writes is offered.
  await expect(page.locator("main article h2")).toHaveText("APT29");
  await expect(page.locator('main article section[aria-labelledby="en-al"] button')).toHaveCount(0);
  await expect(page.locator('main article section[aria-labelledby="en-tool"] button')).toHaveCount(0);
  answerEntities(api, service);
  api.answer("get", "/keys/current", READER);
  const lists = listReads(api).length;
  await enterKey(page, "a-reader-key", READER);
  await expect.poll(() => listReads(api).length).toBe(lists + 3);
  await expect(entityName(page)).toHaveText("APT29");
  await expect(addButton(page)).toHaveCount(0);
  expect(writes(api)).toEqual([]);
});

test("the header's key and the three roles' navigation are the shell's on this page", async ({ page, api }) => {
  await open(page, api, { who: OPERATOR });
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText([
    "Reports",
    "Review queue",
    "Entities",
    "Campaigns",
    "Clusters",
    "Feeds",
    "Jobs",
    "ATT&CK releases",
  ]);
});
