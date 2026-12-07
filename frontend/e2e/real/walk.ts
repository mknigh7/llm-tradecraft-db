// What the three walk-throughs share: the sign-in through the key page, the
// way through every page a reader may see, by the pages' own links, and the
// pages a role may not open. The service is the test stack's; nothing here
// writes.
import type { Page } from "@playwright/test";
import { evidenceRows } from "../../src/clusters/words";
import { expect, test } from "../fixtures";
import { action, addTag, citeButton, meta, stepCard, steps, title as briefTitle } from "../support/briefPage";
import {
  briefsSection,
  button,
  cards as linkedCards,
  head as campaignHead,
  linkedSection,
  names as campaignNames,
  newButton as newCampaign,
  rows as campaignRows,
  title as campaignTitle,
  versions,
} from "../support/campaignPage";
import {
  clusterName,
  evidence,
  findField,
  members,
  moreButton,
  newButton as newCluster,
  notes as clusterNotes,
  renameButton,
  row as clusterRow,
  rows as clusterRows,
  saveButton,
} from "../support/clustersPage";
import {
  aliases,
  aliasField,
  editButton,
  entityName,
  kind as kindButton,
  rows as entityRows,
} from "../support/entitiesPage";
import {
  addLink as addFeed,
  articleRows as feedArticles,
  back as backToFeeds,
  bars as feedBars,
  changeEvery,
  head as feedHead,
  row as feedRow,
  rows as feedRows,
  tiles as feedTiles,
  title as feedTitle,
} from "../support/feedsPage";
import { card as citationCard, line, marked, text as confirmedText, viewer } from "../support/tabsPage";
import { briefOf, type Brief } from "./briefs";
import { briefsOf, campaignOf, listOf } from "./campaigns";
import { clusterOf, clustersOf, entitiesOf, entityOf, KINDS } from "./entities";
import { feedOf, feedsOf, seeded as seededFeeds } from "./feeds";
import { cards, details, main, panel, type Evidence, type Report } from "./report";
import { ask, manifest, typeKey, type Role } from "./stack";

export type Seeded = {
  keys: Record<Role, { name: string; prefix: string }>;
  reports: Record<string, { id: number; title: string; state: string }>;
  clusters: Record<"blizzard" | "akira", { id: number; name: string; members: number[] }>;
  campaigns: Record<"spring" | "empty" | "tabletop", { id: number; name: string }>;
  briefs: { first: { id: number; version: number }; latest: { id: number; version: number } };
  search: { queries: Record<string, { report_id: number; words: string }> };
};
export const seeded = () => manifest<Seeded>();

const ALL = ["Reports", "Review queue", "Entities", "Campaigns", "Clusters", "Feeds", "Jobs", "ATT&CK releases"];
const READERS = ["Reports", "Entities", "Campaigns", "Clusters", "Feeds"];
const SEES: Record<Role, string[]> = { operator: ALL, submitter: READERS, reader: READERS };

const nav = (page: Page) => page.getByRole("navigation", { name: "Main" });

/** Goes to another page by the navigation in the header. */
export async function go(page: Page, name: string): Promise<void> {
  await nav(page).getByRole("link", { name, exact: true }).click();
  await expect(nav(page).locator('[aria-current="page"]')).toHaveText([name]);
}

/** Every request of the page that is not a read, as "METHOD /path". */
export function written(page: Page): string[] {
  const seen: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (request.method() !== "GET" && !url.pathname.startsWith("/app")) {
      seen.push(`${request.method()} ${url.pathname}`);
    }
  });
  return seen;
}

/** Signs in as a person does: an address is asked for with no key in the
    tab, the key page asks for the key, the role's key is typed into it,
    and "Continue" leads on to the address first asked for. */
export async function signIn(page: Page, role: Role, address: string): Promise<void> {
  const mine = seeded().keys[role];
  await page.goto(address);
  await expect(page).toHaveURL(/\/app\/key$/);
  await typeKey(page.getByRole("textbox", { name: "API key" }), role);
  await page.getByRole("button", { name: "Continue" }).click();
  const accepted = page.getByRole("region", { name: "Key accepted" });
  await expect(accepted.getByRole("definition")).toHaveText([mine.name, mine.prefix, role, "no expiry"]);
  await accepted.getByRole("link", { name: "Continue", exact: true }).click();
  await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).search).toBe(address);
  await expect(nav(page).getByRole("link")).toHaveText(SEES[role]);
  await expect(
    page.getByRole("link", { name: `Key in use: ${mine.name}, ${role} key. Open the key page` }),
  ).toBeVisible();
}

/** The pages a role may not open, each by its address: the refusal says
    which page, whom it is for and what key is in use. */
export async function closedPages(page: Page, role: Role): Promise<void> {
  const { reports } = seeded();
  const review = ["This key cannot open the review queue", "The review queue is for operator keys."];
  const closed: [string, string, string, Role[]][] = [
    ["reports/new", "This key cannot open Add a report", "Adding a report is for submitter and operator keys.", ["reader"]],
    ["review", review[0]!, review[1]!, ["reader", "submitter"]],
    [`review/${reports["review"]!.id}/text`, review[0]!, review[1]!, ["reader", "submitter"]],
    [`review/${reports["selection"]!.id}/figures`, review[0]!, review[1]!, ["reader", "submitter"]],
    ["feeds/new", "This key cannot open Add a feed", "Adding a feed is for operator keys.", ["reader", "submitter"]],
    ["jobs", "This key cannot open Jobs", "Jobs are for operator keys.", ["reader", "submitter"]],
    ["attack", "This key cannot open ATT&CK releases", "ATT&CK releases are for operator keys.", ["reader", "submitter"]],
    ["_trial/errors", "This key cannot open the trial of errors", "It is for operator keys.", ["reader", "submitter"]],
  ];
  for (const [address, heading, whom, roles] of closed) {
    if (!roles.includes(role)) continue;
    await test.step(`closed to a ${role}: ${address}`, async () => {
      await page.goto(`/app/${address}`);
      await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText(heading);
      await expect(page.getByRole("main").getByRole("paragraph")).toHaveText(
        `${whom} The key in use is a ${role} key.`,
      );
      await expect(nav(page).getByRole("link")).toHaveText(SEES[role]);
      await expect(page.getByRole("main").getByRole("link")).toHaveText(["All reports", "Use a different key"]);
    });
  }
  if (role === "operator") return;
  await test.step("'All reports' on a closed page leads to Reports", async () => {
    await page.getByRole("main").getByRole("link", { name: "All reports" }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/app/reports");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Report inventory · newest first");
  });
}

const range = (start: number, end: number | null) =>
  end === null || end === start ? String(start) : `${start}-${end}`;

/** The way through every page a reader may see, by the pages' own links,
    reading on each what the service has. It starts anywhere inside the
    shell, and writes nothing. `role` decides which controls must be there:
    those that write are an operator's, "Add report" a submitter's too. */
export async function readingTour(page: Page, role: Role): Promise<void> {
  const { reports, clusters, campaigns, briefs, search } = seeded();
  const operator = role === "operator";
  const only = operator ? 1 : 0;
  const rich = reports["rich"]!;
  const ransomware = reports["ransomware"]!;
  const query = search.queries["rich"]!;

  await test.step("Reports: the service's list, and what the role is offered", async () => {
    // By the name in the header.
    await page.getByRole("banner").getByRole("link", { name: "tradecraft_db", exact: true }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/app/reports");
    await expect(nav(page).locator('[aria-current="page"]')).toHaveText(["Reports"]);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Report inventory · newest first");
    const listed = await ask<{ id: number; title: string | null }[]>(page, role, "/reports?limit=51");
    const inventory = page.getByRole("region", { name: "Reports" });
    await expect(inventory.locator("tbody tr td:first-child a")).toHaveText(
      listed.map((row) => row.title ?? `Report ${row.id}`),
    );
    await expect(page.getByRole("banner").getByRole("link", { name: "Add report" })).toHaveCount(
      role === "reader" ? 0 : 1,
    );
    await expect(page.getByRole("region", { name: "Waiting on an operator" }).getByRole("link")).toHaveCount(
      operator ? 4 : 0,
    );
    // A row's title opens its report, whose way back is Reports.
    await inventory.getByRole("link", { name: ransomware.title, exact: true }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/app/reports/${ransomware.id}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(ransomware.title);
    await main(page).getByRole("link", { name: "← Reports" }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/app/reports");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Report inventory · newest first");
  });

  await test.step("After a search: Enter in the search box, the hits, and the cluster chip", async () => {
    const box = page.getByRole("searchbox", { name: /^Search the text/ });
    await box.fill(query.words);
    await box.press("Enter");
    await expect.poll(() => new URL(page.url()).pathname).toBe("/app/search");
    expect(new URL(page.url()).searchParams.get("q")).toBe(query.words);
    const hit = page.getByRole("region", { name: "Matching reports" }).getByRole("article").first();
    await expect(hit.locator("> div:first-child a")).toHaveText(rich.title);
    await expect(page.getByRole("banner").getByRole("link", { name: "Add report" })).toHaveCount(
      role === "reader" ? 0 : 1,
    );
    // The chip of the hit's cluster opens that cluster.
    const cluster = clusters.blizzard;
    await hit.getByRole("link", { name: `cluster · ${cluster.name}` }).click();
    await expect(page).toHaveURL(new RegExp(`/app/clusters/${cluster.id}$`));
    await expect(clusterName(page)).toHaveText(cluster.name);
    await page.goBack();
    await expect(hit.locator("> div:first-child a")).toHaveText(rich.title);
  });

  await test.step("Report, evidence: a passage's behavior, and the way back to the search", async () => {
    const hit = page.getByRole("region", { name: "Matching reports" }).getByRole("article").first();
    const number = hit.getByRole("listitem").getByRole("link", { name: /^B\d+$/ }).first();
    const behaviorId = Number(new URL((await number.getAttribute("href"))!, "http://x").searchParams.get("behavior"));
    await number.click();
    await expect(page).toHaveURL(new RegExp(`/app/reports/${rich.id}\\?behavior=${behaviorId}$`));
    const found = await ask<Evidence>(page, role, `/reports/${rich.id}/evidence`);
    const behavior = found.behaviors.find((one) => one.id === behaviorId)!;
    await expect(panel(page).locator("p").first()).toHaveText(behavior.statement);
    await expect(panel(page).getByRole("button", { name: "Mark verified" })).toHaveCount(
      operator && !behavior.verified ? 1 : 0,
    );
    await page.keyboard.press("Escape");
    await expect(panel(page)).toBeHidden();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(rich.title);
    await expect(cards(page)).toHaveCount(found.behaviors.length);
    // What changes the report is an operator's.
    await expect(main(page).getByRole("button", { name: /^Campaigns · \d+$/ })).toHaveCount(only);
    await expect(main(page).getByRole("button", { name: "Re-run technique mapping" })).toHaveCount(only);
    // The way back is that search, and the hit's title the report again.
    await main(page).getByRole("link", { name: "← Back to results" }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/app/search");
    await hit.locator("> div:first-child a").click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/app/reports/${rich.id}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(rich.title);
  });

  await test.step("Report: the technique panel of a mapping, and another report that is mapped to the technique", async () => {
    const found = await ask<Evidence>(page, role, `/reports/${rich.id}/evidence`);
    type Mapped = { id: number; title: string | null };
    let chosen: { ordinal: number; attackId: string; name: string; other: Mapped } | undefined;
    for (const behavior of found.behaviors) {
      for (const mapping of behavior.mappings) {
        const mapped = await ask<Mapped[]>(page, role, `/techniques/${mapping.attack_id}/reports?limit=11`);
        const other = mapped.find((one) => one.id !== rich.id && one.title !== null);
        if (other !== undefined && chosen === undefined) {
          chosen = { ordinal: behavior.ordinal, attackId: mapping.attack_id, name: mapping.name, other };
        }
      }
    }
    expect(chosen, "the seed has a technique that two reports are mapped to").toBeDefined();
    const { ordinal, attackId, name, other } = chosen!;
    await cards(page).nth(ordinal - 1).click();
    await panel(page).getByRole("button", { name: `About ${attackId} ${name}` }).click();
    const technique = page.getByRole("dialog", { name, exact: true });
    await technique.getByRole("link").filter({ hasText: other.title! }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/app/reports/${other.id}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(other.title!);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // Back: the behavior's panel again, on the report it is of.
    // (The open panel hides the page from roles: the title is found by its markup.)
    await page.goBack();
    await expect(page.locator("main h1")).toHaveText(rich.title);
    await expect(panel(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel(page)).toBeHidden();
  });

  await test.step("Report, full text and figures: a behavior's lines and their card, a figure in the text, the behavior that cites it", async () => {
    const found = await ask<Evidence>(page, role, `/reports/${rich.id}/evidence`);
    const citing = found.behaviors.find(
      (one) =>
        one.sources.some((source) => source.figure_ordinal !== null) &&
        one.sources.some((source) => source.start_line !== null),
    )!;
    expect(citing, "the seed has a behavior that cites lines and a figure").toBeDefined();
    const ordinal = citing.sources.find((source) => source.figure_ordinal !== null)!.figure_ordinal!;
    const toBehavior = `/app/reports/${rich.id}?behavior=${citing.id}`;
    // "Open in full text" in the behavior's panel: its lines, and the card of the behavior that cites them.
    await cards(page).nth(citing.ordinal - 1).click();
    await expect(panel(page).locator("p").first()).toHaveText(citing.statement);
    await panel(page).getByRole("link", { name: /^Open (L[\d–]+ )?in full text$/ }).first().click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/app/reports/${rich.id}/text`);
    await expect(marked(page).first()).toBeVisible();
    await expect(citationCard(page)).toContainText(`B${citing.ordinal} · `);
    // "Open evidence →" on the card: that behavior on the evidence again.
    await citationCard(page).getByRole("link", { name: "Open evidence →" }).click();
    await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).search).toBe(toBehavior);
    await expect(panel(page).locator("p").first()).toHaveText(citing.statement);
    await page.keyboard.press("Escape");
    await expect(panel(page)).toBeHidden();
    // The Full text tab: the figure's box in the text opens the viewer on it.
    const tabs = page.getByRole("navigation", { name: "Report sections" });
    await tabs.getByRole("link", { name: "Full text" }).click();
    await expect(confirmedText(page)).toBeVisible();
    const inText = page.getByRole("link", { name: `Open figure F${ordinal}`, exact: true });
    await inText.scrollIntoViewIfNeeded();
    await inText.click();
    await expect
      .poll(() => new URL(page.url()).pathname + new URL(page.url()).search)
      .toBe(`/app/reports/${rich.id}/figures?figure=${ordinal}`);
    await expect(viewer(page)).toHaveAccessibleName(new RegExp(`^Figure F${ordinal} · `));
    await expect(viewer(page).locator("img")).toBeVisible();
    // "Cited by" in the viewer: the behavior on the evidence.
    await viewer(page).getByRole("link", { name: new RegExp(`^B${citing.ordinal} `) }).click();
    await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).search).toBe(toBehavior);
    await expect(panel(page).locator("p").first()).toHaveText(citing.statement);
    await page.keyboard.press("Escape");
    await expect(panel(page)).toBeHidden();
  });

  await test.step("Report, details panel: the cluster, and what the role is offered", async () => {
    await page.getByRole("button", { name: "Report details" }).click();
    const drawer = details(page);
    const report = await ask<Report>(page, role, `/reports/${rich.id}`);
    await expect(drawer.getByText(/^Cluster:/)).toContainText(report.cluster!.name);
    if (!operator) await expect(drawer.getByRole("button")).toHaveText([""]);
    else await expect(drawer.getByRole("button", { name: "Add tag" })).toBeVisible();
    await expect(drawer.getByRole("link", { name: /unresolved/ })).toHaveCount(only);
  });

  await test.step("Campaign: from the report's details panel; its reports and versions", async () => {
    const spring = campaigns.spring;
    await details(page).getByRole("link", { name: spring.name }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/app/campaigns/${spring.id}`);
    await expect(campaignTitle(page)).toHaveText(spring.name);
    const campaign = await campaignOf(page, spring.id, role);
    await expect(linkedCards(page)).toHaveCount(campaign.linked.length);
    await expect(button(campaignHead(page), "Edit campaign")).toHaveCount(only);
    await expect(button(linkedSection(page), "Link a report")).toHaveCount(only);
    await expect(button(briefsSection(page), "Draft a brief")).toHaveCount(only);
    await expect(linkedSection(page).locator("button", { hasText: /^Unlink/ })).toHaveCount(
      operator ? campaign.linked.length + campaign.behaviors : 0,
    );
    await expect(briefsSection(page).getByRole("link", { name: "Open the job" })).toHaveCount(only);
  });

  let brief!: Brief;
  await test.step("Brief: 'Open brief' on the newest version; its steps and what the role is offered", async () => {
    const listed = await briefsOf(page, campaigns.spring.id, role);
    expect(listed[0]!.id).toBe(briefs.latest.id);
    await versions(page).locator(`a[href="/app/briefs/${briefs.latest.id}"]`).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/app/briefs/${briefs.latest.id}`);
    brief = await briefOf(page, briefs.latest.id, role);
    await expect(briefTitle(page)).toHaveText(`Emulation brief · version ${brief.version}`);
    await expect(steps(page)).toHaveCount(brief.content.steps.length);
    await expect(addTag(page)).toHaveCount(only);
    await expect(meta(page).locator("a")).toHaveCount(only);
    await expect(action(page, "Copy as Markdown")).toBeVisible();
  });

  await test.step("Report, figures: 'Open figure' under a brief's cited lines opens the viewer on it", async () => {
    const cited = brief.referenced_behaviors.find(
      (one) =>
        one.behavior !== null &&
        !one.superseded &&
        one.behavior.sources.some((source) => source.figure_ordinal !== null),
    )!;
    expect(cited, "the seed has a brief behavior that cites a figure").toBeDefined();
    const figure = cited.behavior!.sources.find((source) => source.figure_ordinal !== null)!;
    const index = brief.content.steps.findIndex((step) => step.behavior_ids.includes(cited.behavior_id));
    const card = stepCard(page, index + 1);
    const at = brief.content.steps[index]!.behavior_ids
      .filter((id) => {
        const reference = brief.referenced_behaviors.find((one) => one.behavior_id === id);
        return reference?.behavior != null && reference.behavior.sources.length > 0;
      })
      .indexOf(cited.behavior_id);
    await citeButton(card).nth(at).click();
    await card.locator("a", { hasText: `Open figure F${figure.figure_ordinal}` }).click();
    await expect
      .poll(() => new URL(page.url()).pathname + new URL(page.url()).search)
      .toBe(`/app/reports/${cited.report_id}/figures?figure=${figure.figure_ordinal}`);
    expect(cited.report_id).toBe(ransomware.id);
    await expect(viewer(page)).toHaveAccessibleName(new RegExp(`^Figure F${figure.figure_ordinal} · `));
    await expect(viewer(page).locator("img")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(viewer(page)).toBeHidden();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(ransomware.title);
    const figures = await ask<{ figures: unknown[] }>(page, role, `/reports/${ransomware.id}/figures`);
    await expect(page.locator("main button[data-figure]")).toHaveCount(figures.figures.length);
  });

  await test.step("Report, full text and back to the evidence, by the tabs", async () => {
    const tabs = page.getByRole("navigation", { name: "Report sections" });
    await tabs.getByRole("link", { name: "Full text" }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/app/reports/${ransomware.id}/text`);
    const source = await ask<{ line_count: number; text: string }>(page, role, `/reports/${ransomware.id}/source`);
    await expect(confirmedText(page)).toBeVisible();
    await expect(line(page, 1)).toContainText(source.text.split("\n")[0]!.replace(/^L\d+: ?/, ""));
    await tabs.getByRole("link", { name: "Behaviors" }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/app/reports/${ransomware.id}`);
    const found = await ask<Evidence>(page, role, `/reports/${ransomware.id}/evidence`);
    await expect(cards(page)).toHaveCount(found.behaviors.length);
  });

  await test.step("Campaigns: the service's list, and a row's campaign", async () => {
    await go(page, "Campaigns");
    const listed = await listOf(page, role);
    await expect(campaignRows(page)).toHaveCount(listed.length);
    await expect(newCampaign(page)).toHaveCount(only);
    const empty = campaigns.empty;
    await campaignNames(page).filter({ hasText: empty.name }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/app/campaigns/${empty.id}`);
    await expect(campaignTitle(page)).toHaveText(empty.name);
    await expect(linkedCards(page)).toHaveCount(0);
    await page.locator("main > a", { hasText: "← Campaigns" }).click();
    await expect(page.locator("main h1")).toHaveText("Campaigns");
  });

  await test.step("Entities: each kind's list and its first entity", async () => {
    await go(page, "Entities");
    await expect(page).toHaveURL(/\/app\/entities\/actor\/\d+$/);
    for (const kind of KINDS) {
      const label = { actor: "Actors", tool: "Tools", malware: "Malware" }[kind];
      await kindButton(page, label).click();
      const listed = await entitiesOf(page, kind, "", role);
      await expect(entityRows(page)).toHaveCount(listed.length);
      await expect(page).toHaveURL(new RegExp(`/app/entities/${kind}/\\d+`));
      const shown = Number(new URL(page.url()).pathname.split("/").pop());
      const detail = await entityOf(page, kind, shown, role);
      await expect(entityName(page)).toHaveText(detail.name);
      await expect(aliases(page)).toHaveCount(detail.aliases.length);
      await expect(aliasField(page)).toHaveCount(only);
      await expect(editButton(page)).toHaveCount(only);
    }
  });

  await test.step("Clusters: the list, a cluster, and a technical detail's lines and figure in its report", async () => {
    await go(page, "Clusters");
    await expect(page).toHaveURL(/\/app\/clusters\/\d+$/);
    const listed = await clustersOf(page, role);
    await expect(clusterRows(page)).toHaveCount(listed.length);
    const one = clusters.blizzard;
    await clusterRow(page, one.name).click();
    await expect(page).toHaveURL(new RegExp(`/app/clusters/${one.id}$`));
    const detail = await clusterOf(page, one.id, role);
    await expect(clusterName(page)).toHaveText(detail.name);
    await expect(members(page)).toHaveCount(detail.members.length);
    await expect(newCluster(page)).toHaveCount(only);
    await expect(renameButton(page)).toHaveCount(only);
    await expect(saveButton(page)).toHaveCount(only);
    await expect(findField(page)).toHaveCount(only);
    await expect(clusterNotes(page)).toHaveValue(detail.notes ?? "");
    if (!operator) await expect(clusterNotes(page)).toHaveAttribute("readonly", "");

    // A technical detail of no behavior, cited to lines: its report's
    // full text, at those lines.
    const all = evidenceRows(detail);
    const lines = detail.technical_details.find((row) => row.behavior_id === null && row.start_line !== null)!;
    const figure = detail.technical_details.find((row) => row.behavior_id === null && row.figure_ordinal !== null)!;
    expect(lines, "the seed has a technical detail of no behavior, cited to lines").toBeDefined();
    expect(figure, "the seed has a technical detail of no behavior, cited to a figure").toBeDefined();
    const toLines = `/reports/${lines.report_id}/text?lines=${range(lines.start_line!, lines.end_line)}`;
    const toFigure = `/reports/${figure.report_id}/figures?figure=${figure.figure_ordinal}`;
    expect(all.map((row) => row.to)).toEqual(expect.arrayContaining([toLines, toFigure]));
    await moreButton(page).click();
    await expect(evidence(page)).toHaveCount(all.length);
    await evidence(page).and(page.locator(`a[href="/app${toLines}"]`)).first().click();
    await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).search).toBe(`/app${toLines}`);
    await expect(line(page, lines.start_line!)).toHaveAttribute("data-marked", "");
    await expect(marked(page)).toHaveCount((lines.end_line ?? lines.start_line!) - lines.start_line! + 1);
    await page.goBack();
    await expect(clusterName(page)).toHaveText(detail.name);
    // One cited to a figure: the viewer of its report's Figures tab.
    await moreButton(page).click();
    await evidence(page).and(page.locator(`a[href="/app${toFigure}"]`)).first().click();
    await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).search).toBe(`/app${toFigure}`);
    await expect(viewer(page)).toHaveAccessibleName(new RegExp(`^Figure F${figure.figure_ordinal} · `));
    await expect(viewer(page).locator("img")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(viewer(page)).toBeHidden();
  });

  await test.step("Feeds: the service's feeds, a feed's page, and what the role is given of it", async () => {
    await go(page, "Feeds");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Feeds");
    const listed = await feedsOf(page, role);
    await expect(feedRows(page)).toHaveCount(listed.feeds.length);
    await expect(page.getByRole("switch")).toHaveCount(operator ? listed.feeds.length : 0);
    await expect(addFeed(page)).toHaveCount(only);
    const one = seededFeeds().feeds.vendor;
    await feedRow(page, one.name).getByRole("link").click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/app/feeds/${one.id}`);
    const feed = await feedOf(page, one.id, role);
    await expect(feedTitle(page)).toHaveText(feed.name);
    // The whole address is an operator's; the others get the host.
    expect(feed.url === null).toBe(!operator);
    await expect(feedHead(page).locator("div > div").nth(1)).toHaveText(feed.url ?? feed.host);
    await expect(feedTiles(page)).toHaveCount(4);
    await expect(feedBars(page)).toHaveCount(13);
    await expect(page.getByRole("main").getByRole("switch")).toHaveCount(operator ? 2 : 0);
    await expect(changeEvery(page)).toHaveCount(only);
    await expect(feedArticles(page)).toHaveCount(operator ? feed.items : 0);
    await backToFeeds(page).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/app/feeds");
  });

  await test.step("The key page, from the header: the key in use", async () => {
    const mine = seeded().keys[role];
    await page.getByRole("link", { name: `Key in use: ${mine.name}, ${role} key. Open the key page` }).click();
    await expect(page).toHaveURL(/\/app\/key$/);
    await expect(page.getByRole("region", { name: "Key accepted" }).getByRole("definition")).toHaveText([
      mine.name,
      mine.prefix,
      role,
      "no expiry",
    ]);
    await page.getByRole("link", { name: "Continue to reports" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Report inventory · newest first");
  });

  await test.step("The trial pages, the address with no page and an entity that is not there, which nothing links to", async () => {
    await page.goto("/app/_trial/pickers");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pickers");
    await page.getByRole("button", { name: "Filter by technique" }).click();
    await page.keyboard.type("scheduled task");
    await expect(page.getByRole("option").first()).toContainText("T1053");
    await page.keyboard.press("Escape");
    await page.goto("/app/_trial/editor");
    await expect(page.getByRole("heading", { level: 1 }).first()).toHaveText("Editor");
    await page.goto("/app/_trial/unbuilt");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Trial: a page not built");
    await expect(page.getByRole("main")).toContainText("This page is not built yet.");
    if (operator) {
      await page.goto("/app/_trial/errors");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Errors");
    }
    // An entity the service does not have: "All actors" leads back to the list, and on to its first entity.
    await page.goto("/app/entities/actor/987654");
    await expect(page.locator("main article h2")).toHaveText("This actor was not found");
    await page.locator("main article").getByRole("link", { name: "All actors" }).click();
    await expect(page).toHaveURL(/\/app\/entities\/actor\/\d+$/);
    expect(page.url()).not.toContain("987654");
    await expect(entityRows(page)).toHaveCount((await entitiesOf(page, "actor", "", role)).length);
  });
}
