// After a search against the service itself, on the seeded test database:
// what the page shows is compared with what was seeded and with the
// service's own answer to the same request, with a key of each role. The
// page writes nothing. The embedding model is the test stack's stand-in,
// which a test makes fail to see a search by words only.
import type { Page } from "@playwright/test";
import type { components } from "../../../src/api/schema";
import { readSearch, searchBody } from "../../../src/search/address";
import { expect, test } from "../../fixtures";
import { ask, fromPage, manifest, standInFails, withKey } from "../stack";

type Schemas = components["schemas"];
type Result = Schemas["SearchOut"];
type Counts = Schemas["CountsOut"];
type Text = Schemas["TextOut"];

type Seeded = {
  reports: Record<string, { id: number; title: string; state: string }>;
  report_notes: Record<string, { publisher?: string; cluster_id?: number; actors?: string[] }>;
  clusters: Record<string, { id: number; name: string; members: number[] }>;
  behaviors: Record<string, Record<string, number>>;
  extractions: Record<string, number>;
  search: {
    default_min_quality: number;
    queries: Record<string, { report_id: number; words: string; meaning: string }>;
  };
  markup: { html: string };
};
const seeded = () => manifest<Seeded>();

const results = (page: Page) => page.getByRole("region", { name: "Matching reports" });
const headline = (page: Page) => results(page).getByRole("heading", { level: 1 });
const cards = (page: Page) => results(page).getByRole("article");
const titles = (page: Page) => cards(page).locator("> div:first-child a");
const footer = (page: Page) => results(page).locator("> p");
const strip = (page: Page) => page.getByRole("navigation", { name: "Waiting on an operator" });
const address = (query: Record<string, string>) => `/app/search?${new URLSearchParams(query)}`;

/** The service's own answer to the search the page's address stands for. */
async function service(page: Page): Promise<Result> {
  const body = searchBody(readSearch(new URL(page.url()).searchParams));
  const answer = await fromPage(page, "POST", "/search", body);
  expect(answer.status).toBe(200);
  return answer.json as Result;
}

const line = (start: number, end: number) => (start === end ? `L${start}` : `L${start}–${end}`);

for (const role of ["reader", "submitter", "operator"] as const) {
  test(`a ${role} searches by words and reads the hits the service gives`, async ({ page }) => {
    const { reports, report_notes, clusters, behaviors, search } = seeded();
    const query = search.queries["rich"]!;
    const rich = reports["rich"]!;
    await withKey(page, role);
    await page.goto(address({ q: query.words }));
    await expect(headline(page)).toHaveText(/^Top \d+ reports? · matched by words and by meaning · quality 0\.30 and above$/);
    await expect(page.getByRole("searchbox", { name: /^Search the text/ })).toHaveValue(query.words);

    // The hits are the service's, in its order.
    const answer = await service(page);
    expect(answer.semantic).toBe(true);
    expect(answer.results[0]!.id).toBe(query.report_id);
    await expect(titles(page)).toHaveText(answer.results.map((hit) => hit.title ?? `Report ${hit.id}`));
    await expect(headline(page)).toHaveText(
      `Top ${answer.results.length} reports · matched by words and by meaning · quality 0.30 and above`,
    );
    for (const [index, hit] of answer.results.entries()) {
      await expect(titles(page).nth(index)).toHaveAttribute("href", `/app/reports/${hit.id}`);
      await expect(cards(page).nth(index).locator("> div:first-child > span")).toHaveText(
        `${hit.publisher} · ${hit.published_on} · quality ${hit.quality.toFixed(2)}`,
      );
      await expect(cards(page).nth(index).getByRole("listitem")).toHaveCount(hit.snippets.length);
      await expect(cards(page).nth(index).locator("> div").nth(1).locator("> span").last()).toHaveText(
        `${hit.summary.behaviors} behaviors · ${hit.summary.commands} commands and scripts · ${hit.summary.figures} ${hit.summary.figures === 1 ? "figure" : "figures"}`,
      );
    }

    // The first is the seeded report the words were written for.
    const first = cards(page).first();
    const notes = report_notes["rich"]!;
    const cluster = Object.values(clusters).find((one) => one.id === notes.cluster_id)!;
    await expect(titles(page).first()).toHaveText(rich.title);
    await expect(first).toContainText(notes.publisher!);
    for (const actor of notes.actors!) await expect(first.getByText(actor, { exact: true })).toBeVisible();
    await expect(first.getByRole("link", { name: `cluster · ${cluster.name}` })).toHaveAttribute(
      "href",
      `/app/clusters/${cluster.id}`,
    );
    // Its passages, each with its citation, as the service placed them.
    const hit = answer.results[0]!;
    for (const [index, snippet] of hit.snippets.entries()) {
      const passage = first.getByRole("listitem").nth(index);
      const links = passage.getByRole("link");
      if (snippet.kind === "behavior") {
        await expect(passage.locator("> span").first()).toHaveText("behavior");
        await expect(links).toHaveText([`B${snippet.behavior_ordinal}`, line(snippet.start_line!, snippet.end_line!)]);
        await expect(links.first()).toHaveAttribute("href", `/app/reports/${hit.id}?behavior=${snippet.id}`);
        await expect(links.last()).toHaveAttribute(
          "href",
          `/app/reports/${hit.id}/text?lines=${snippet.start_line}-${snippet.end_line}`,
        );
      } else if (snippet.kind === "section") {
        await expect(passage.locator("> span").first()).toHaveText(`report text${snippet.heading ?? ""}`);
        await expect(links).toHaveText([line(snippet.start_line!, snippet.end_line!)]);
      } else if (snippet.kind === "figure") {
        await expect(passage.locator("> span").first()).toHaveText(`figure${snippet.heading ?? ""}`);
        await expect(links).toHaveText([`F${snippet.figure_ordinal}`]);
        await expect(links.first()).toHaveAttribute(
          "href",
          `/app/reports/${hit.id}/figures?figure=${snippet.figure_ordinal}`,
        );
      }
    }
    // The seeded behavior that dumps LSASS is among them, by its ID.
    await expect(first.locator(`a[href="/app/reports/${rich.id}?behavior=${behaviors["rich"]!["lsass"]}"]`)).toHaveCount(1);
    await expect(footer(page)).toHaveText(
      `A search returns the 10 best-matching reports; this one found ${answer.results.length}. 1 more report matches below quality 0.30; lower "Quality ≥" to include it.`,
    );

    // The numbers, and what the role is given.
    const counts = await ask<Counts>(page, role, "/counts");
    await expect(
      page.getByRole("searchbox", { name: new RegExp(` of ${counts.reports["ready"]} ready reports$`) }),
    ).toBeVisible();
    await expect(strip(page)).toContainText(`${counts.unresolved_mentions} unresolved mention`);
    const add = page.getByRole("banner").getByRole("link", { name: "Add report" });
    await expect(add).toHaveCount(role === "reader" ? 0 : 1);
    await expect(strip(page).getByRole("link")).toHaveCount(role === "operator" ? 4 : 0);
    await expect(strip(page).locator("span").first()).toHaveText(
      role === "operator" ? "Waiting on you" : "Waiting on an operator",
    );
  });
}

test("a line citation is a range the service has, and its link carries it", async ({ page }) => {
  const { search } = seeded();
  const query = search.queries["rich"]!;
  await withKey(page, "reader");
  await page.goto(address({ q: query.words }));
  await expect(cards(page).first()).toBeVisible();
  const answer = await service(page);
  const hit = answer.results[0]!;
  const cited = hit.snippets.find((one) => one.kind === "section")!;
  const label = line(cited.start_line!, cited.end_line!);
  const range = `${cited.start_line}-${cited.end_line}`;
  // The service returns exactly those lines for that range.
  const text = await ask<Text>(page, "reader", `/reports/${hit.id}/source?lines=${range}`);
  expect(text.start_line).toBe(cited.start_line);
  expect(text.end_line).toBe(cited.end_line);
  await cards(page).first().getByRole("link", { name: label, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${hit.id}/text\\?lines=${range}$`));
});

test("a search by meaning finds a report none of whose words match", async ({ page }) => {
  const { search, reports } = seeded();
  const query = search.queries["ransomware"]!;
  await withKey(page, "reader");
  await page.goto(address({ q: query.meaning }));
  await expect(headline(page)).toHaveText(/matched by words and by meaning/);
  await expect(titles(page).first()).toHaveText(reports["ransomware"]!.title);
  await expect(results(page).getByRole("status")).toHaveCount(0);
});

test("filters without a query: the cluster's reports, and the one below the default quality", async ({
  page,
}) => {
  const { clusters, reports, search } = seeded();
  const cluster = clusters["blizzard"]!;
  const byId = new Map(Object.values(reports).map((one) => [one.id, one.title]));
  await withKey(page, "submitter");
  // At the service's own threshold the advisory is left out, and counted.
  await page.goto(address({ cluster: String(cluster.id) }));
  expect(search.default_min_quality).toBe(0.3);
  await expect(headline(page)).toHaveText("1 report · newest first · quality 0.30 and above");
  await expect(titles(page)).toHaveText([reports["rich"]!.title]);
  await expect(results(page).getByRole("list")).toHaveCount(0);
  await expect(footer(page)).toHaveText(
    "Every report that meets the filters. Without a query there are no matched passages. 1 more report meets the filters below quality 0.30.",
  );
  await expect(
    page.getByRole("group", { name: "Search filters" }).getByRole("button", { name: `Cluster: ${cluster.name}`, exact: true }),
  ).toBeVisible();

  // "Quality ≥ 0" from its picker includes it: every member, newest first.
  await page.getByRole("group", { name: "Search filters" }).getByRole("button", { name: "Quality ≥", exact: true }).click();
  await page.getByRole("region", { name: "Quality" }).getByRole("button", { name: "0 · every report" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/search\\?cluster=${cluster.id}&quality=0$`));
  await expect(headline(page)).toHaveText(`${cluster.members.length} reports · newest first · quality 0 and above`);
  const answer = await service(page);
  expect(answer.results.map((hit) => hit.id).sort()).toEqual([...cluster.members].sort());
  await expect(titles(page)).toHaveText(answer.results.map((hit) => byId.get(hit.id)!));
  await expect(footer(page)).toHaveText(
    "Every report that meets the filters. Without a query there are no matched passages.",
  );
});

test("a search nothing meets shows the empty state, and its link goes back to Reports", async ({ page }) => {
  await withKey(page, "reader");
  await page.goto(address({ q: "lsass", publisher: "No Such Publisher" }));
  await expect(headline(page)).toHaveText("No reports · quality 0.30 and above");
  await expect(results(page).getByText("No report meets these filters.")).toBeVisible();
  expect((await service(page)).results).toEqual([]);
  await expect(footer(page)).toHaveCount(0);
  await results(page).getByRole("link", { name: "Clear the search and filters" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Report inventory · newest first");
});

test("at the limit: one report asked for, more to come, and 'Show up to 50' shows them", async ({ page }) => {
  const { search } = seeded();
  await withKey(page, "operator");
  await page.goto(address({ q: search.queries["rich"]!.meaning, limit: "1" }));
  await expect(cards(page)).toHaveCount(1);
  const one = await service(page);
  expect(one.has_more).toBe(true);
  await expect(footer(page)).toContainText(
    "This is the best-matching report, and more reports match. Narrow the search with a filter, or show up to 50.",
  );
  await page.getByRole("button", { name: "Show up to 50" }).click();
  await expect(page).toHaveURL(/&limit=50$/);
  await expect(headline(page)).toHaveText(/^Top \d+ reports/);
  const all = await service(page);
  expect(all.has_more).toBe(false);
  expect(all.results.length).toBeGreaterThan(1);
  await expect(cards(page)).toHaveCount(all.results.length);
  await expect(page.getByRole("button", { name: "Show up to 50" })).toHaveCount(0);
  await expect(footer(page)).toContainText(
    `A search returns the 50 best-matching reports; this one found ${all.results.length}.`,
  );
});

test("a seeded title with markup is a hit's title as text", async ({ page }) => {
  const { reports, markup, search } = seeded();
  const phishing = reports["phishing"]!;
  expect(phishing.title).toContain(markup.html);
  await withKey(page, "reader");
  await page.goto(address({ q: search.queries["phishing"]!.words }));
  await expect(titles(page).first()).toHaveText(phishing.title);
  await expect(results(page).locator("img")).toHaveCount(0);
  // The report's first line is Markdown, and a passage shows it as written.
  const answer = await service(page);
  const emphasised = answer.results[0]!.snippets.find((one) => one.text.startsWith("*"));
  if (emphasised) {
    await expect(cards(page).first()).toContainText(emphasised.text);
    await expect(cards(page).first().locator("em")).toHaveCount(0);
  }
});

test("while the model cannot be reached a search is by words only, and 'Search again' asks again", async ({
  page,
}) => {
  const { search, reports } = seeded();
  const query = search.queries["rich"]!;
  await withKey(page, "reader");
  await standInFails(page, true);
  try {
    await page.goto(address({ q: query.words }));
    await expect(headline(page)).toHaveText("Top 1 report · matched by words only · quality 0.30 and above");
    await expect(titles(page)).toHaveText([reports["rich"]!.title]);
    const notice = results(page).getByRole("status").first();
    await expect(notice).toContainText("Matched by words only.");
    expect((await service(page)).semantic).toBe(false);
    // Still unreachable: the line says so.
    await notice.getByRole("button", { name: "Search again" }).click();
    await expect(notice.getByRole("status")).toHaveText("Searched again. Still matched by words only.");
    await expect(titles(page)).toHaveText([reports["rich"]!.title]);
    // Reachable again: the same search is matched by meaning too.
    await standInFails(page, false);
    await notice.getByRole("button", { name: "Search again" }).click();
    await expect(headline(page)).toHaveText(/matched by words and by meaning/);
    await expect(results(page).getByRole("status")).toHaveCount(0);
  } finally {
    await standInFails(page, false);
  }
});

test("a search opened from its address is made once", async ({ page }) => {
  const { search } = seeded();
  await withKey(page, "reader");
  const made: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/search") {
      made.push(request.postData() ?? "");
    }
  });
  await page.goto(address({ q: search.queries["rich"]!.words, platform: "Windows" }));
  await expect(cards(page).first()).toBeVisible();
  await expect(results(page)).toHaveAttribute("aria-busy", "false");
  await page.waitForLoadState("networkidle");
  expect(made.map((body) => JSON.parse(body))).toEqual([
    { query: search.queries["rich"]!.words, filters: { platforms: ["Windows"] } },
  ]);
});
