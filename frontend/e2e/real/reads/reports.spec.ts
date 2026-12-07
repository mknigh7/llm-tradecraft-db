// Reports against the service itself, on the seeded test database: what the
// page shows is compared with what was seeded and with the service's own
// answers, with a key of each role. The page writes nothing. Two of the
// seeded reports have a queued or a running job that no worker will ever
// take, so the list is followed at the fast rate and never changes.
import type { Page } from "@playwright/test";
import type { components } from "../../../src/api/schema";
import { readSearch, searchBody } from "../../../src/search/address";
import { expect, test } from "../../fixtures";
import { ask, fromPage, manifest, withKey } from "../stack";

type Schemas = components["schemas"];
type Row = Schemas["ReportSummary"];
type Counts = Schemas["CountsOut"];
type Values = Schemas["FilterValuesOut"];
type Entity = Schemas["EntityListed"];
type Hit = Schemas["SearchOut"];

type Seeded = {
  attack: { current: string; deprecated: Record<string, string[]>; technique_with_subtechniques: string };
  reports: Record<string, { id: number; title: string; state: string; latest_job: { state: string } }>;
  report_notes: Record<string, { publisher?: string; cluster_id?: number; actors?: string[]; tags?: string[] }>;
  entities: Record<string, { id: number; kind: string; name: string }>;
  entity_notes: { attack_alias: { entity_id: number; alias: string } };
  clusters: Record<string, { id: number; name: string }>;
  markup: { html: string };
};
/** What the seed wrote. The report it deleted on purpose (it has no
    state in the manifest) is left out: no list has it. */
function seeded(): Seeded {
  const all = manifest<Seeded>();
  const reports = Object.fromEntries(
    Object.entries(all.reports).filter(([, one]) => one.state !== undefined),
  );
  return { ...all, reports };
}

const inventory = (page: Page) => page.getByRole("region", { name: "Reports" });
const body = (page: Page) => inventory(page).getByRole("table").locator("tbody tr");
const titles = (page: Page) => inventory(page).locator("tbody tr td:first-child a");
const waiting = (page: Page) => page.getByRole("region", { name: "Waiting on an operator" });
const chip = (page: Page, name: string) =>
  page.getByRole("group", { name: "Search filters" }).getByRole("button", { name, exact: true });
const values = (page: Page, title: string) =>
  page.locator(`section[aria-label="${title}"] [role="group"] button`);

const LABEL: Record<Row["state"], string> = {
  ingesting: "ingesting",
  awaiting_review: "awaiting review",
  capturing_figures: "capturing figures",
  awaiting_figure_selection: "figure selection",
  enriching: "enriching",
  ready: "ready",
  failed: "failed",
};

for (const role of ["reader", "submitter", "operator"] as const) {
  test(`a ${role} sees the seeded reports, the numbers and the release`, async ({ page }) => {
    const { reports, attack, markup } = seeded();
    await withKey(page, role);
    await page.goto("/app/reports");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Report inventory · newest first");

    // The rows are the service's list, newest first.
    const listed = await ask<Row[]>(page, role, "/reports?limit=51");
    expect(listed.map((row) => row.id)).toEqual(
      Object.values(reports)
        .map((one) => one.id)
        .sort((a, b) => b - a),
    );
    await expect(body(page)).toHaveCount(listed.length);
    await expect(titles(page)).toHaveText(listed.map((row) => row.title ?? `Report ${row.id}`));
    await expect(body(page).locator("td:last-child")).toHaveText(listed.map((row) => LABEL[row.state]));
    for (const [index, row] of listed.entries()) {
      const cells = body(page).nth(index).getByRole("cell");
      await expect(cells.nth(1)).toHaveText(row.published_on ?? "—");
      await expect(cells.nth(2)).toHaveText(row.actors.length ? row.actors.join(", ") : "—");
      await expect(cells.nth(3)).toHaveText(row.quality === null ? "—" : row.quality.toFixed(2));
      await expect(titles(page).nth(index)).toHaveAttribute("href", `/app/reports/${row.id}`);
    }
    // Every state of a report is among them.
    expect(new Set(listed.map((row) => row.state)).size).toBe(7);
    // The seeded title with markup is text.
    const marked = reports["phishing"]!;
    expect(marked.title).toContain(markup.html);
    await expect(inventory(page).getByRole("link", { name: marked.title, exact: true })).toBeVisible();
    await expect(inventory(page).locator("img")).toHaveCount(0);

    // The numbers are the service's counts.
    const counts = await ask<Counts>(page, role, "/counts");
    const ready = counts.reports["ready"]!;
    await expect(
      page.getByRole("searchbox", {
        name: `Search the text, behaviors, technical details and figures of ${ready} ready reports`,
      }),
    ).toBeVisible();
    await expect(waiting(page).locator("> * > span:first-child")).toHaveText([
      String(counts.reports["awaiting_review"]),
      String(counts.reports["awaiting_figure_selection"]),
      String(counts.unresolved_mentions),
      String(counts.reports["failed"]),
    ]);
    const total = Object.values(counts.reports).reduce((sum, count) => sum + count, 0);
    expect(total).toBe(listed.length);
    await expect(inventory(page).getByText(/^Showing /)).toHaveText(
      `Showing ${listed.length} of ${total} reports · ATT&CK Enterprise ${attack.current} (current)`,
    );

    // What the role may use.
    await expect(page.getByRole("banner").getByRole("link", { name: "Add report" })).toHaveCount(
      role === "reader" ? 0 : 1,
    );
    await expect(waiting(page).getByRole("link")).toHaveCount(role === "operator" ? 4 : 0);
  });
}

test("an operator filters by state: each choice lists the reports the service has in its states", async ({
  page,
}) => {
  const { reports } = seeded();
  await withKey(page, "operator");
  await page.goto("/app/reports");
  await expect(body(page)).toHaveCount(Object.keys(reports).length);
  const by = (...states: string[]) =>
    Object.values(reports)
      .filter((one) => states.includes(one.state))
      .sort((a, b) => b.id - a.id)
      .map((one) => one.title);
  const counts = await ask<Counts>(page, "operator", "/counts");
  const group = page.getByRole("group", { name: "State" });
  const showing = inventory(page).getByText(/^Showing /);

  await group.getByRole("button", { name: "Ready" }).click();
  await expect(titles(page)).toHaveText(by("ready"));
  await expect(showing).toContainText(`Showing 4 of ${counts.reports["ready"]} ready reports`);

  await group.getByRole("button", { name: "Waiting on you" }).click();
  await expect(titles(page)).toHaveText(by("awaiting_review", "awaiting_figure_selection"));
  await expect(showing).toContainText("Showing 3 of 3 reports waiting on you");

  await group.getByRole("button", { name: "In progress" }).click();
  await expect(titles(page)).toHaveText(by("ingesting", "capturing_figures", "enriching"));
  await expect(showing).toContainText("Showing 3 of 3 reports in progress");

  await group.getByRole("button", { name: "Failed" }).click();
  await expect(titles(page)).toHaveText(by("failed"));
  await expect(showing).toContainText("Showing 1 of 1 failed report");
  await expect(page).toHaveURL(/\/app\/reports\?state=failed$/);
});

test("a reader finds reports by a part of the title or of the publisher", async ({ page }) => {
  const { reports, report_notes } = seeded();
  await withKey(page, "reader");
  await page.goto("/app/reports");
  await expect(body(page)).toHaveCount(Object.keys(reports).length);
  const find = page.getByRole("searchbox", { name: "Find reports by title or publisher" });

  // A part of two titles, in another case.
  await find.fill("MIDNIGHT blizzard");
  const byTitle = await ask<Row[]>(page, "reader", "/reports?q=MIDNIGHT%20blizzard");
  expect(byTitle.map((row) => row.id)).toEqual([reports["duplicate"]!.id, reports["rich"]!.id]);
  await expect(titles(page)).toHaveText(byTitle.map((row) => row.title!));

  // The publisher of the first report.
  const publisher = report_notes["rich"]!.publisher!;
  await find.fill(publisher.slice(0, 9).toLowerCase());
  const byPublisher = await ask<Row[]>(
    page,
    "reader",
    `/reports?q=${encodeURIComponent(publisher.slice(0, 9).toLowerCase())}`,
  );
  expect(byPublisher.length).toBeGreaterThan(0);
  expect(byPublisher.every((row) => row.publisher === publisher)).toBe(true);
  await expect(titles(page)).toHaveText(byPublisher.map((row) => row.title!));
  await expect(inventory(page).getByText(/^Showing /)).toContainText(
    `Showing ${byPublisher.length} with "${publisher.slice(0, 9).toLowerCase()}" in the title or publisher`,
  );

  // The markup of a seeded title is found as text, and nothing by a
  // text no report has.
  await find.fill("<img src=x");
  await expect(titles(page)).toHaveText([reports["phishing"]!.title]);
  await find.fill("no report has this");
  await expect(body(page)).toHaveText(['No report has "no report has this" in its title or publisher.']);
});

test("a submitter's pickers list what the service has", async ({ page }) => {
  const { attack, clusters, entities, entity_notes, markup } = seeded();
  await withKey(page, "submitter");
  await page.goto("/app/reports");
  await expect(body(page).first()).toBeVisible();
  const lists = await ask<Values>(page, "submitter", "/search/values");

  await chip(page, "Platform").click();
  await expect(values(page, "Platform")).toHaveText(lists.platforms);
  expect(lists.platforms.length).toBeGreaterThan(0);

  await chip(page, "Publisher").click();
  await expect(values(page, "Publisher")).toHaveText(lists.publishers);
  await values(page, "Publisher").first().click();
  await expect(chip(page, `Publisher: ${lists.publishers[0]}`)).toBeVisible();

  // The clusters, newest first, by name; the chosen one by its ID.
  await chip(page, "Cluster").click();
  const byId = Object.values(clusters).sort((a, b) => b.id - a.id);
  await expect(values(page, "Cluster")).toHaveText(byId.map((one) => one.name));
  await values(page, "Cluster").last().click();
  await expect(page).toHaveURL(new RegExp(`[?&]cluster=${byId.at(-1)!.id}$`));
  await expect(chip(page, `Cluster: ${byId.at(-1)!.name}`)).toBeVisible();

  // The tags in use on reports; the seeded tag that only a brief carries
  // and the one nothing carries are not offered.
  await chip(page, "Tag").click();
  await expect(values(page, "Tag")).toHaveText([
    "priority · any value",
    "priority:high",
    "reviewed · any value",
    "sector · any value",
    "sector:finance",
    "sector:government",
  ]);
  await page.getByRole("combobox", { name: "Show the tags of one key (the whole key)" }).fill("sector");
  await expect(page.getByRole("option")).toHaveText([
    /sector · any value$/,
    /sector:finance$/,
    /sector:government$/,
  ]);
  await page.keyboard.press("Escape");

  // Actors, newest first, and one found by an ATT&CK alias.
  await chip(page, "Actor").click();
  const actors = await ask<Entity[]>(page, "submitter", "/entities?kind=actor&limit=20");
  await expect(values(page, "Actor")).toHaveText(actors.map((one) => one.name));
  const alias = entity_notes.attack_alias.alias;
  const holder = Object.values(entities).find((one) => one.id === entity_notes.attack_alias.entity_id)!;
  await page.getByRole("combobox", { name: "Find an actor by name or alias" }).fill(alias.slice(0, 8));
  await expect(page.getByRole("option", { name: `${holder.name} · alias ${alias}`, exact: true })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(chip(page, `Actor: ${holder.name}`)).toBeVisible();

  // Tools and malware as one list; the seeded name with markup is text.
  await chip(page, "Tool").click();
  const both = [
    ...(await ask<Entity[]>(page, "submitter", "/entities?kind=tool&limit=20")),
    ...(await ask<Entity[]>(page, "submitter", "/entities?kind=malware&limit=20")),
  ].sort((a, b) => b.id - a.id);
  await expect(values(page, "Tool")).toHaveText(both.map((one) => one.name));
  expect(new Set(both.map((one) => one.kind))).toEqual(new Set(["tool", "malware"]));
  expect(both.some((one) => one.name.includes(markup.html))).toBe(true);
  await expect(page.locator('section[aria-label="Tool"] img, section[aria-label="Tool"] a')).toHaveCount(0);

  // A technique found by its ID, with its sub-techniques; a deprecated
  // one is marked with the current release.
  await chip(page, "Technique").click();
  const parent = attack.technique_with_subtechniques;
  const field = page.getByRole("combobox", { name: "Find a technique by ID or name" });
  await field.fill(parent.toLowerCase());
  await expect(page.getByRole("option").first()).toHaveText(new RegExp(`${parent} `));
  await expect(page.getByRole("option").nth(1)).toHaveText(new RegExp(`${parent}\\.\\d{3} .* · under `));
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const deprecated = attack.deprecated[attack.current]!.at(-1)!;
  await field.fill(deprecated);
  await expect(page.getByRole("option").first()).toHaveText(
    new RegExp(`${deprecated} .* · deprecated in ${attack.current.replace(".", "\\.")}$`),
  );
  await page.keyboard.press("Escape");
  await expect(chip(page, `Technique: ${parent} and sub-techniques`)).toBeVisible();
  await expect(page.locator('section[aria-label="Technique"] p').first()).toContainText(
    `Techniques of the current ATT&CK release, ${attack.current}.`,
  );
});

test("the filters chosen on Reports make a search the service accepts and answers", async ({ page }) => {
  const { reports, report_notes, clusters } = seeded();
  const rich = reports["rich"]!;
  const notes = report_notes["rich"]!;
  await withKey(page, "reader");
  // Every filter, with what the seed gave the first report.
  const chosen = new URLSearchParams();
  chosen.append("platform", "Windows");
  chosen.append("technique", "T1003");
  chosen.set("from", "2020-01-01");
  chosen.set("to", "2030-12-31");
  for (const actor of notes.actors!) chosen.append("actor", actor);
  chosen.append("tool", "PsExec");
  chosen.set("publisher", notes.publisher!);
  for (const tag of notes.tags!) chosen.append("tag", tag);
  chosen.set("cluster", String(notes.cluster_id));
  chosen.set("quality", "0.5");
  chosen.set("verified", "true");
  await page.goto(`/app/reports?${chosen}`);
  await expect(body(page).first()).toBeVisible();
  // Each is on its chip, the cluster by its name.
  const cluster = Object.values(clusters).find((one) => one.id === notes.cluster_id)!;
  await expect(page.getByRole("group", { name: "Search filters" }).locator("button:not([aria-label])")).toHaveText([
    "Platform: Windows",
    "Technique: T1003 and sub-techniques",
    "Published: 2020-01-01 to 2030-12-31",
    `Actor: ${notes.actors!.join(" and ")}`,
    "Tool: PsExec",
    `Publisher: ${notes.publisher}`,
    `Tag: ${notes.tags!.join(" and ")}`,
    `Cluster: ${cluster.name}`,
    "Quality ≥ 0.50",
    "Verified: with a verified behavior",
  ]);

  // Search goes on to the page after a search, with all of them.
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/search\?/);
  const search = readSearch(new URL(page.url()).searchParams);
  expect(new URL(page.url()).search).toBe(`?${chosen}`);
  // The page after a search makes that search and shows the report.
  const found = page.getByRole("region", { name: "Matching reports" });
  await expect(found.getByRole("heading", { level: 1 })).toHaveText(
    "1 report · newest first · quality 0.50 and above",
  );
  await expect(found.getByRole("article").locator("> div:first-child a")).toHaveText([rich.title]);
  await expect(found.getByRole("article").locator("> div:first-child a")).toHaveAttribute(
    "href",
    `/app/reports/${rich.id}`,
  );
  // The request its address stands for is one the service accepts, and
  // it finds the report.
  const answer = await fromPage(page, "POST", "/search", searchBody(search));
  expect(answer.status).toBe(200);
  expect((answer.json as Hit).results.map((hit) => hit.id)).toEqual([rich.id]);
  // One filter that the report does not meet leaves nothing.
  const none = await fromPage(page, "POST", "/search", searchBody({ ...search, filters: { ...search.filters, verified: false } }));
  expect(none.status).toBe(200);
  expect((none.json as Hit).results).toEqual([]);
});

test("the list is followed at the fast rate while a seeded job is queued, and it stays queued", async ({
  page,
}) => {
  const { reports } = seeded();
  expect(reports["ingesting"]!.latest_job.state).toBe("queued");
  await page.clock.install({ time: new Date("2026-11-13T10:00:00Z") });
  await page.clock.pauseAt(new Date("2026-11-13T10:00:01Z"));
  const asked: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/reports") asked.push(url.search);
  });
  await withKey(page, "operator");
  await page.goto("/app/reports");
  await expect(body(page)).toHaveCount(Object.keys(reports).length);
  await expect(inventory(page)).toHaveAttribute("aria-busy", "false");
  expect(asked).toEqual(["?limit=51"]);
  await page.clock.runFor(4999);
  expect(asked).toHaveLength(1);
  await page.clock.runFor(1);
  await expect.poll(() => asked.length).toBe(2);
  await expect(inventory(page)).toHaveAttribute("aria-busy", "false");
  // No worker takes the job: the report is as it was.
  const row = body(page).filter({ hasText: reports["ingesting"]!.title });
  await expect(row.locator("td:last-child")).toHaveText("ingesting");
  const again = await ask<Row[]>(page, "operator", "/reports?state=ingesting");
  expect(again.map((one) => one.latest_job?.state)).toEqual(["queued"]);
});
