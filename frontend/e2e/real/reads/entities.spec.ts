// Entities against the service itself, on the seeded test database: what
// the page shows is compared with the service's own answers and with what
// was seeded, with a key of each role. Nothing is written here; the writes
// are in e2e/real/writes/entity-*.spec.ts.
import {
  aliasSource,
  alsoLine,
  attackLine,
  behaviorsLine,
  byName,
  kindCount,
  kindPlural,
  kindWord,
  listLabel,
  mentionLine,
  moreReports,
  notesHead,
  notesWords,
  reportMeta,
  reportsCount,
  reportTitle,
  rowMark,
  sourceChip,
  sourceNote,
  toolKindWord,
  waiting,
} from "../../../src/entities/words";
import { expect, test } from "../../fixtures";
import {
  addButton,
  aliases,
  aliasField,
  aliasSection,
  editButton,
  entity,
  entityName,
  findButton,
  head,
  kind as kindButton,
  kinds,
  list,
  listLabel as label,
  notesSection,
  reports,
  reportsSection,
  row,
  rows,
  searchField,
  shownRow,
  waitingNotice,
} from "../../support/entitiesPage";
import {
  countsOf,
  entitiesOf,
  entityOf,
  KINDS,
  messageOf,
  openEntities,
  ROLES,
  seeded,
  writesOf,
  type EntityDetail,
  type EntityListed,
} from "../entities";
import { answerOf } from "../report";
import { ask, withKey } from "../stack";
import type { Page } from "@playwright/test";

const rowText = (one: EntityListed) =>
  `${one.name}${alsoLine(one)}${rowMark(one)}${reportsCount(one.reports)}`;

/** The entity shown is the service's, part by part. */
async function expectEntity(page: Page, detail: EntityDetail): Promise<void> {
  await expect(entityName(page)).toHaveText(detail.name);
  await expect(head(page)).toHaveText(
    `${detail.name}${kindWord(detail.kind)}${sourceChip(detail.source)}${attackLine(detail)}${detail.description ?? ""}${sourceNote(detail.source)}`,
  );
  await expect(aliasSection(page).locator("h3")).toHaveText(`Names and aliases · ${detail.aliases.length}`);
  await expect(aliases(page)).toHaveText(detail.aliases.map((one) => `${one.alias}${aliasSource(one.source)}`));
  await expect(notesSection(page).locator("h3")).toHaveText(notesHead(detail.kind));
  if (detail.kind === "tool") {
    await expect(notesSection(page).locator("div > span").nth(1)).toHaveText(toolKindWord(detail.tool_kind));
  }
  await expect(notesSection(page).locator("p")).toHaveText(`Reproducibility notes · ${notesWords(detail)}`);
  await expect(reportsSection(page).locator("h3")).toHaveText(`Linked reports · ${detail.reports}`);
  await expect(reports(page)).toHaveText(
    detail.linked_reports.map(
      (report) => `${reportTitle(report)}${reportMeta(report)}${behaviorsLine(report, detail.kind)}${report.mentions.map(mentionLine).join("")}`,
    ),
  );
  const more = moreReports(detail.linked_reports.length, detail.reports);
  if (detail.reports === 0) {
    await expect(reportsSection(page).locator("> p").last()).toHaveText("No report is linked to this entity yet.");
  } else if (more !== "") {
    await expect(reportsSection(page).locator("> p").last()).toHaveText(more);
  }
}

for (const role of ROLES) {
  test(`a ${role} sees the entities of each kind as the service lists them, by name, with the first shown as the service has it`, async ({
    page,
  }) => {
    const sent = writesOf(page);
    await openEntities(page, role);
    const { entities } = seeded();
    const lists = {
      actor: await entitiesOf(page, "actor", "", role),
      tool: await entitiesOf(page, "tool", "", role),
      malware: await entitiesOf(page, "malware", "", role),
    };
    // What the service lists is what was seeded.
    expect(
      KINDS.flatMap((kind) => lists[kind].map((one) => one.name)).sort(),
    ).toEqual(Object.values(entities).map((one) => one.name).sort());
    await expect(kinds(page)).toHaveText(KINDS.map((kind) => `${kindPlural(kind)}${kindCount(lists[kind].length)}`));

    // The names that wait, as the service counts them; the way to the queue for an operator.
    const counts = await countsOf(page, role);
    const notice = waiting(counts.unresolved_mentions)!;
    await expect(waitingNotice(page).locator("strong")).toHaveText(notice.head);
    await expect(waitingNotice(page).locator("a")).toHaveCount(role === "operator" ? 1 : 0);

    for (const kind of KINDS) {
      await kindButton(page, kindPlural(kind)).click();
      await expect(label(page)).toHaveText(listLabel(kind, ""));
      const shown = byName(lists[kind]);
      await expect(rows(page)).toHaveText(shown.map(rowText));
      const first = shown[0]!;
      await expect(shownRow(page)).toHaveText([rowText(first)]);
      await expectEntity(page, await entityOf(page, kind, first.id, role));
      // What writes is offered to an operator alone.
      const offered = role === "operator" ? 1 : 0;
      await expect(aliasField(page)).toHaveCount(offered);
      await expect(addButton(page)).toHaveCount(offered);
      await expect(editButton(page)).toHaveCount(offered);
    }
    await expect(page).toHaveURL(new RegExp(`/app/entities/malware/${byName(lists.malware)[0]!.id}$`));
    expect(sent).toEqual([]);
  });
}

test("a search finds an entity by an alias and says which matched; the list is the service's for that text, and the address carries it", async ({
  page,
}) => {
  const { entity_notes, entities } = seeded();
  await openEntities(page, "reader");
  // An operator's alias of APT29, which its name does not contain.
  const alias = entity_notes.operator_alias.alias;
  const text = alias.slice(0, 5).toLowerCase();
  await searchField(page).fill(text);
  await findButton(page).click();
  const found = await entitiesOf(page, "actor", text, "reader");
  // The search's address leads on to the first entity found, with the search beside it.
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${found[0]!.id}\\?q=${text}$`));
  expect(found.map((one) => [one.id, one.matched_alias])).toEqual([[entity_notes.operator_alias.entity_id, alias]]);
  await expect(label(page)).toHaveText(listLabel("actor", text));
  await expect(rows(page)).toHaveText(byName(found).map(rowText));
  await expect(rows(page).first()).toContainText(`also ${alias}`);
  await expect(entityName(page)).toHaveText(entities["apt29"]!.name);

  // The same text among the tools finds nothing; another finds two, by their names.
  await kindButton(page, "Tools").click();
  expect(await entitiesOf(page, "tool", text, "reader")).toEqual([]);
  await expect(rows(page)).toHaveCount(0);
  await expect(list(page).locator("div > p")).toHaveText(
    "No tool has a name matching that. If a report uses it, it will be waiting in the review queue.",
  );
  await expect(entity(page)).toHaveCount(0);
  await searchField(page).fill("RCLONE");
  await searchField(page).press("Enter");
  const tools = await entitiesOf(page, "tool", "RCLONE", "reader");
  expect(tools.length).toBe(2);
  await expect(rows(page)).toHaveText(byName(tools).map(rowText));
  // A name that matched by itself has no line under it.
  await expect(rows(page).locator("> span:first-child > span:nth-child(2)")).toHaveCount(0);
  // The seeded name with markup in it is text, in the list and as the entity.
  const hostile = entities["markup_tool"]!;
  await row(page, hostile.name).click();
  await expect(page).toHaveURL(new RegExp(`/app/entities/tool/${hostile.id}\\?q=RCLONE$`));
  await expect(entityName(page)).toHaveText(hostile.name);
  await expect(page.locator("main img")).toHaveCount(0);
  await expect(page.locator('main a[href^="javascript"]')).toHaveCount(0);

  // Back restores the search before, and the page that is reloaded shows the same.
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/app/entities/tool/${byName(tools)[0]!.id}\\?q=RCLONE$`));
  await page.reload();
  await expect(searchField(page)).toHaveValue("RCLONE");
  await expect(rows(page)).toHaveText(byName(tools).map(rowText));
});

test("an entity's address shows the entity as the service has it: names linked by an alias and by an operator's choice, an operator's alias, an entity of ours", async ({
  page,
}) => {
  const { entities, entity_notes } = seeded();
  // A tool with a name an operator chose in one report and an alias matched in another.
  const psexec = entities["psexec"]!;
  await openEntities(page, "submitter", `/app/entities/tool/${psexec.id}`);
  const tool = await entityOf(page, "tool", psexec.id, "submitter");
  expect(tool.linked_reports.flatMap((report) => report.mentions.map((one) => one.resolved_by)).sort()).toEqual([
    "alias",
    "operator",
  ]);
  await expectEntity(page, tool);
  await expect(reportsSection(page)).toContainText("exact alias match");
  await expect(reportsSection(page)).toContainText(/chosen by an operator on \d{4}-\d{2}-\d{2}/);
  await expect(shownRow(page)).toContainText(psexec.name);

  // An actor with an alias of ATT&CK's and one of an operator's.
  const apt = entities["apt29"]!;
  await page.goto(`/app/entities/actor/${apt.id}`);
  const actor = await entityOf(page, "actor", apt.id, "submitter");
  await expectEntity(page, actor);
  await expect(aliases(page).filter({ hasText: entity_notes.operator_alias.alias })).toHaveText(
    `${entity_notes.operator_alias.alias}operator`,
  );
  await expect(aliases(page).filter({ hasText: entity_notes.attack_alias.alias })).toHaveText(
    `${entity_notes.attack_alias.alias}ATT&CK`,
  );

  // An actor of ours, with no ATT&CK ID.
  const storm = entities["storm_1567"]!;
  await page.goto(`/app/entities/actor/${storm.id}`);
  const ours = await entityOf(page, "actor", storm.id, "submitter");
  expect(ours.source).toBe("operator");
  await expectEntity(page, ours);
  await expect(head(page)).toContainText("operator-madeNo ATT&CK ID");
});

test("an entity the service does not have, and a number under the wrong kind: the service's words where the entity would be", async ({
  page,
}) => {
  const { entities } = seeded();
  await openEntities(page, "reader", "/app/entities/actor/987654");
  await expect(entity(page).locator("h2")).toHaveText("This actor was not found");
  const missing = await answerOf(page, "reader", "GET", "/entities/actor/987654");
  expect(missing.status).toBe(404);
  await expect(entity(page).locator("h2 + p")).toHaveText(messageOf(missing.json));
  await expect(rows(page)).toHaveCount((await entitiesOf(page, "actor", "", "reader")).length);
  // A tool's number under "malware".
  await page.goto(`/app/entities/malware/${entities["psexec"]!.id}`);
  await expect(entity(page).locator("h2")).toHaveText("This malware family was not found");
  await entity(page).getByRole("link", { name: "All malware" }).click();
  await expect(page).toHaveURL(/\/app\/entities\/malware\/\d+$/);
  await expect(entityName(page)).toBeVisible();
});

test("the links in and out: the navigation, a linked report's title, and the way to the review queue", async ({
  page,
}) => {
  const { entities } = seeded();
  await withKey(page, "operator");
  await page.goto("/app/reports");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Entities" }).click();
  await expect(page).toHaveURL(/\/app\/entities\/actor\/\d+$/);
  await expect(page.locator("main h1")).toHaveText("Entities");
  await expect(page.getByRole("navigation", { name: "Main" }).locator('[aria-current="page"]')).toHaveText([
    "Entities",
  ]);
  const apt = entities["apt29"]!;
  await row(page, apt.name).click();
  await expect(page).toHaveURL(new RegExp(`/app/entities/actor/${apt.id}$`));
  const detail = await entityOf(page, "actor", apt.id);
  const linked = detail.linked_reports[0]!;
  await reports(page).first().getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${linked.id}$`));
  const report = await ask<{ title: string }>(page, "operator", `/reports/${linked.id}`);
  await expect(page.locator("main h1")).toHaveText(report.title);
  await page.goBack();
  await expect(entityName(page)).toHaveText(apt.name);
  await waitingNotice(page).getByRole("link", { name: "Resolve in the review queue" }).click();
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect(page.locator("main h1")).toHaveText("Review queue");
});
