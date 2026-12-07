// A report's Full text and Figures tabs against the service itself, on the
// seeded test database: the lines, the citations and the figures the page
// shows are compared with the service's own answers, with a key of each
// role, and a real picture is loaded through the figure loader under the
// page's Content Security Policy as deployed (a violation fails every
// test). The tabs write nothing.
import type { Page } from "@playwright/test";
import type { components } from "../../../src/api/schema";
import { citedLines, outline, rangesOf } from "../../../src/report/tabs";
import { numberedLines } from "../../../src/report/text";
import { expect, test } from "../../fixtures";
import { answerOf } from "../report";
import { ask, manifest, send, tabKey, withKey } from "../stack";

type Schemas = components["schemas"];
type Report = Schemas["ReportDetail"];
type Evidence = Schemas["EvidenceOut"];
type Text = Schemas["TextOut"];
type FigureList = Schemas["FigureList"];
type FigureDetail = Schemas["FigureDetail"];
type Search = Schemas["SearchOut"];

type Seeded = {
  reports: Record<string, { id: number; title: string; state: string }>;
  behaviors: Record<string, Record<string, number>> & { with_figure_citation: number };
  search: { queries: Record<string, { report_id: number; words: string }> };
};
const seeded = () => manifest<Seeded>();

const main = (page: Page) => page.locator("main");
const lines = (page: Page) => page.locator('section[aria-label="Confirmed text"] [id^="L"]');
const line = (page: Page, n: number) => page.locator(`#L${n}`);
const marked = (page: Page) => page.locator("[data-marked]");
const card = (page: Page) => page.getByRole("complementary", { name: "Behavior citing these lines" });
const viewer = (page: Page) => page.getByRole("dialog", { name: /^Figure F\d+ · / });
const group = (page: Page, name: string) => page.locator(`main section[aria-label="${name}"]`);
const figureCard = (page: Page, ordinal: number) => page.locator(`main button[data-figure="${ordinal}"]`);

/** The pictures on the page are real ones: drawn by the browser from a
    blob address, in the size the figure's metadata gives. */
async function expectPictures(page: Page, figures: Schemas["FigureOut"][]) {
  const where = page.locator("main");
  for (const figure of figures) {
    const image = where.locator(`[data-figure="${figure.ordinal}"] img, a[aria-label="Open figure F${figure.ordinal}"] img`).first();
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((one) => (one as HTMLImageElement).complete)).toBe(true);
    const drawn = await image.evaluate((one) => {
      const picture = one as HTMLImageElement;
      return { src: picture.src, width: picture.naturalWidth, height: picture.naturalHeight };
    });
    expect(drawn.src).toMatch(/^blob:http/);
    expect(drawn.width).toBeGreaterThan(0);
    if (figure.width !== null) expect(drawn.width).toBe(figure.width);
    if (figure.height !== null) expect(drawn.height).toBe(figure.height);
  }
}

for (const role of ["reader", "submitter", "operator"] as const) {
  test(`a ${role} reads the seeded report's full text: its lines, outline, citations and figures are the service's`, async ({
    page,
  }) => {
    const rich = seeded().reports["rich"]!;
    await withKey(page, role);
    await page.goto(`/app/reports/${rich.id}/text`);
    const report = await ask<Report>(page, role, `/reports/${rich.id}`);
    const source = await ask<Text>(page, role, `/reports/${rich.id}/source`);
    const evidence = await ask<Evidence>(page, role, `/reports/${rich.id}/evidence`);
    const list = await ask<FigureList>(page, role, `/reports/${rich.id}/figures`);
    const numbered = numberedLines(source.text);
    expect(numbered).toHaveLength(source.line_count);
    expect(source.line_count).toBe(report.line_count);

    // Every line of the service's text, in order, with its number.
    await expect(lines(page)).toHaveCount(Math.min(300, numbered.length));
    const shown = await lines(page).evaluateAll((rows) =>
      rows.map((row) => {
        const spans = row.querySelectorAll("span");
        return { n: Number(spans[0]!.textContent), text: spans[1]!.textContent ?? "" };
      }),
    );
    expect(shown).toEqual(numbered.slice(0, 300).map((one) => ({ n: one.n, text: one.text === "" ? " " : one.text })));
    await expect(main(page).getByText(new RegExp(`^confirmed text · ${source.line_count} lines · frozen \\d{4}-\\d{2}-\\d{2}$`))).toBeVisible();
    // The outline is the text's headings.
    const headings = outline(numbered);
    expect(headings.length).toBeGreaterThan(0);
    await expect(page.getByRole("navigation", { name: "Outline" }).getByRole("link")).toHaveText(
      headings.map((heading) => `${heading.label}L${heading.line}`),
    );
    // The cited lines are the lines the published behaviors cite.
    const cited = citedLines(evidence.behaviors, source.line_count);
    expect(cited.size).toBeGreaterThan(0);
    // The page reads the evidence beside the text, so the lines can be
    // drawn before their citations: the read is made again until they are.
    await expect
      .poll(() =>
        page
          .locator('section[aria-label="Confirmed text"] button[id^="L"]')
          .evaluateAll((rows) => rows.map((row) => Number(row.id.slice(1)))),
      )
      .toEqual([...cited.keys()].filter((n) => n <= 300).sort((a, b) => a - b));
    // The relevant figures stand in the text, with their pictures.
    const relevant = list.figures.filter((figure) => figure.relevance === "relevant");
    expect(relevant.length).toBeGreaterThan(0);
    await expect(page.getByRole("link", { name: /^Open figure F\d+$/ })).toHaveCount(relevant.length);
    for (const figure of relevant) {
      const link = page.getByRole("link", { name: `Open figure F${figure.ordinal}`, exact: true });
      await link.scrollIntoViewIfNeeded();
      await expect(link).toHaveAttribute("href", `/app/reports/${rich.id}/figures?figure=${figure.ordinal}`);
      const detail = await ask<FigureDetail>(page, role, `/reports/${rich.id}/figures/${figure.ordinal}`);
      await expect(link.locator("xpath=..")).toContainText(detail.description ?? detail.caption ?? "The figure has no description.");
    }
    await expectPictures(page, relevant);
  });

  test(`a ${role} sees the seeded report's figures: the groups, the viewer and a real picture are the service's`, async ({
    page,
  }) => {
    const rich = seeded().reports["rich"]!;
    await withKey(page, role);
    await page.goto(`/app/reports/${rich.id}/figures`);
    const list = await ask<FigureList>(page, role, `/reports/${rich.id}/figures`);
    const evidence = await ask<Evidence>(page, role, `/reports/${rich.id}/evidence`);
    expect(list.figures.length).toBeGreaterThan(0);
    for (const [relevance, name] of [
      ["relevant", "Relevant figures"],
      ["undecided", "Figures not decided yet"],
      ["irrelevant", "Figures marked not relevant"],
    ] as const) {
      const figures = list.figures.filter((figure) => figure.relevance === relevance);
      await expect(group(page, name).locator("button")).toHaveCount(figures.length);
      for (const figure of figures) {
        const one = figureCard(page, figure.ordinal);
        await expect(one).toContainText(figure.caption ?? "No caption");
        await expect(one).toContainText(figure.anchor_line === null ? "no line" : `L${figure.anchor_line}`);
      }
    }
    await expectPictures(page, list.figures);

    // The viewer on a figure that a behavior cites.
    const citing = evidence.behaviors.find((behavior) => behavior.id === seeded().behaviors.with_figure_citation)!;
    const ordinal = citing.sources.find((source) => source.figure_ordinal !== null)!.figure_ordinal!;
    const detail = await ask<FigureDetail>(page, role, `/reports/${rich.id}/figures/${ordinal}`);
    await expect(figureCard(page, ordinal)).toContainText(`cited by`);
    await expect(figureCard(page, ordinal)).toContainText(`B${citing.ordinal}`);
    await figureCard(page, ordinal).click();
    await expect(page).toHaveURL(new RegExp(`/app/reports/${rich.id}/figures\\?figure=${ordinal}$`));
    await expect(viewer(page)).toContainText(detail.caption ?? "No caption");
    await expect(viewer(page)).toContainText(detail.description!);
    if (detail.ocr_text) await expect(viewer(page).locator("code")).toHaveText(detail.ocr_text);
    await expect(viewer(page).getByRole("link", { name: new RegExp(`^B${citing.ordinal} `) })).toHaveAttribute(
      "href",
      `/app/reports/${rich.id}?behavior=${citing.id}`,
    );
    const picture = viewer(page).locator("img");
    await expect(picture).toBeVisible();
    await expect.poll(() => picture.evaluate((one) => (one as HTMLImageElement).naturalWidth)).toBe(detail.width);
    expect(await picture.getAttribute("src")).toMatch(/^blob:http/);
    // The service's own answer for the picture is a PNG that is not to be kept.
    const image = await send(
      page,
      { key: await tabKey(page) },
      "GET",
      `/reports/${rich.id}/figures/${ordinal}/image`,
    );
    expect(image.headers()["content-type"]).toBe("image/png");
    expect(image.headers()["cache-control"]).toBe("no-store");
    // To its line in the full text.
    if (detail.anchor_line !== null) {
      await viewer(page).getByRole("link", { name: "Show in full text" }).click();
      await expect(page).toHaveURL(new RegExp(`/app/reports/${rich.id}/text\\?lines=${detail.anchor_line}$`));
      await expect(line(page, detail.anchor_line)).toHaveAttribute("data-marked", "");
      await expect(marked(page)).toHaveCount(1);
    }
  });
}

test("a citation's address opens at its lines, with the card of the behavior that cites them; the lines are the service's", async ({
  page,
}) => {
  const { reports, behaviors } = seeded();
  const rich = reports["rich"]!;
  await withKey(page, "reader");
  const evidence = await ask<Evidence>(page, "reader", `/reports/${rich.id}/evidence`);
  const behavior = evidence.behaviors.find((one) => one.id === behaviors.with_figure_citation)!;
  const range = rangesOf(behavior)[0]!;
  const asked = range.end === range.start ? String(range.start) : `${range.start}-${range.end}`;
  // The service returns exactly those lines for the range of the address.
  const text = await ask<Text>(page, "reader", `/reports/${rich.id}/source?lines=${asked}`);
  expect([text.start_line, text.end_line]).toEqual([range.start, range.end]);
  const cited = numberedLines(text.text);

  // From the behavior's panel on the evidence: "Open in full text".
  await page.goto(`/app/reports/${rich.id}?behavior=${behavior.id}`);
  const panel = page.getByRole("dialog", { name: /^Behavior B\d+ · / });
  await panel.getByRole("link", { name: /^Open (L[\d–]+ )?in full text$/ }).first().click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${rich.id}/text\\?lines=${asked}$`));
  await expect(marked(page)).toHaveCount(cited.length);
  const shown = await marked(page).evaluateAll((rows) =>
    rows.map((row) => ({ n: Number(row.id.slice(1)), text: row.querySelectorAll("span")[1]!.textContent ?? "" })),
  );
  expect(shown).toEqual(cited.map((one) => ({ n: one.n, text: one.text === "" ? " " : one.text })));
  expect(
    await line(page, range.start).evaluate((row) => {
      const box = row.getBoundingClientRect();
      return box.top >= 0 && box.bottom <= window.innerHeight;
    }),
  ).toBe(true);
  await expect(card(page)).toContainText(`B${behavior.ordinal} · `);
  await expect(card(page).locator("p")).toHaveText(behavior.statement);
  await expect(card(page).getByRole("link", { name: "Open evidence →" })).toHaveAttribute(
    "href",
    `/app/reports/${rich.id}?behavior=${behavior.id}`,
  );
  // Opened directly, the same.
  await page.goto(`/app/reports/${rich.id}/text?lines=${asked}`);
  await expect(marked(page)).toHaveCount(cited.length);
  await expect(card(page)).toContainText(`B${behavior.ordinal} · `);
  // And the figure the behavior cites, from its box in the panel.
  await page.goto(`/app/reports/${rich.id}?behavior=${behavior.id}`);
  const ordinal = behavior.sources.find((source) => source.figure_ordinal !== null)!.figure_ordinal!;
  const box = panel.getByRole("link", { name: `Open figure F${ordinal}` });
  // Its picture is fetched when the box comes into view in the panel.
  await box.scrollIntoViewIfNeeded();
  await expect(box.locator("img")).toBeVisible();
  await box.click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${rich.id}/figures\\?figure=${ordinal}$`));
  await expect(viewer(page)).toBeVisible();
});

test("from a search: a passage's lines open the full text at them, and a figure's number opens its viewer", async ({
  page,
}) => {
  const { search } = seeded();
  const query = search.queries["rich"]!;
  await withKey(page, "submitter");
  const address = `/app/search?q=${encodeURIComponent(query.words)}`;
  await page.goto(address);
  const first = page.locator("main article, main li").filter({ has: page.locator('a[href*="/text?lines="]') }).first();
  const answer = (await (
    await send(page, { key: await tabKey(page) }, "POST", "/search", { query: query.words })
  ).json()) as Search;
  const hit = answer.results[0]!;
  const section = hit.snippets.find((one) => one.start_line !== null && one.kind !== "figure")!;
  const range =
    section.end_line === null || section.end_line === section.start_line
      ? String(section.start_line)
      : `${section.start_line}-${section.end_line}`;
  await expect(first).toBeVisible();
  await page.locator(`main a[href="/app/reports/${hit.id}/text?lines=${range}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${hit.id}/text\\?lines=${range}$`));
  const text = await ask<Text>(page, "submitter", `/reports/${hit.id}/source?lines=${range}`);
  await expect(marked(page)).toHaveCount(text.end_line - text.start_line + 1);
  await expect(line(page, text.start_line)).toHaveAttribute("data-marked", "");
  await expect(line(page, text.start_line).locator("span").nth(1)).toHaveText(
    numberedLines(text.text)[0]!.text === "" ? " " : numberedLines(text.text)[0]!.text,
  );
  // "← Back to results" is the search again.
  await main(page).getByRole("link", { name: "← Back to results" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/search\\?q=`));
  const figure = hit.snippets.find((one) => one.kind === "figure");
  expect(figure, "the seeded query has a figure among its passages").toBeDefined();
  await page.locator(`main a[href="/app/reports/${hit.id}/figures?figure=${figure!.figure_ordinal}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${hit.id}/figures\\?figure=${figure!.figure_ordinal}$`));
  await expect(viewer(page)).toHaveAccessibleName(new RegExp(`^Figure F${figure!.figure_ordinal} · `));
  await expect(viewer(page).locator("img")).toBeVisible();
});

test("a report whose text is not confirmed has no full text, as the service says; one that waits for its figures shows them undecided", async ({
  page,
}) => {
  const { reports } = seeded();
  const review = reports["review"]!;
  await withKey(page, "operator");
  // The service refuses the text; the page does not ask for it.
  const refused = await answerOf(page, "operator", "GET", `/reports/${review.id}/source`);
  expect(refused.status).toBe(409);
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  await page.goto(`/app/reports/${review.id}/text`);
  await expect(main(page).getByText("No confirmed text yet", { exact: true })).toBeVisible();
  await expect(main(page).getByText("The converted text waits to be confirmed.", { exact: true })).toBeVisible();
  await expect(main(page).getByRole("link", { name: "Confirm the text" })).toHaveAttribute(
    "href",
    `/app/review/${review.id}/text`,
  );
  expect(asked.filter((path) => path.endsWith("/source"))).toEqual([]);

  const selection = reports["selection"]!;
  const list = await ask<FigureList>(page, "operator", `/reports/${selection.id}/figures`);
  await page.goto(`/app/reports/${selection.id}/figures`);
  for (const [relevance, name] of [
    ["relevant", "Relevant figures"],
    ["undecided", "Figures not decided yet"],
    ["irrelevant", "Figures marked not relevant"],
  ] as const)
    await expect(group(page, name).locator("button")).toHaveCount(
      list.figures.filter((figure) => figure.relevance === relevance).length,
    );
  expect(list.figures.some((figure) => figure.relevance === "undecided")).toBe(true);
  await expectPictures(page, list.figures);
  // Its text is confirmed: the full text is there, without citations.
  const source = await ask<Text>(page, "operator", `/reports/${selection.id}/source`);
  await page.goto(`/app/reports/${selection.id}/text`);
  await expect(lines(page)).toHaveCount(Math.min(300, source.line_count));
  await expect(page.locator('section[aria-label="Confirmed text"] button[id^="L"]')).toHaveCount(0);
});

test("a range outside the seeded text is refused by the service and said by the page", async ({ page }) => {
  const rich = seeded().reports["rich"]!;
  await withKey(page, "reader");
  const source = await ask<Text>(page, "reader", `/reports/${rich.id}/source`);
  const beyond = source.line_count + 5;
  const refused = await answerOf(page, "reader", "GET", `/reports/${rich.id}/source?lines=${beyond}`);
  expect(refused.status).toBe(422);
  await page.goto(`/app/reports/${rich.id}/text?lines=${beyond}`);
  await expect(page.locator("main > p[role=status]")).toHaveText(
    `Line ${beyond} is not in this text, which has ${source.line_count} lines.`,
  );
  await expect(marked(page)).toHaveCount(0);
  // An end past the last line is the last line, for the service and for the page.
  const clipped = await ask<Text>(page, "reader", `/reports/${rich.id}/source?lines=${source.line_count - 1}-${beyond}`);
  expect(clipped.end_line).toBe(source.line_count);
  await page.goto(`/app/reports/${rich.id}/text?lines=${source.line_count - 1}-${beyond}`);
  await expect(marked(page)).toHaveCount(2);
});
