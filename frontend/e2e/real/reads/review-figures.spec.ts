// Select figures against the service itself, on the seeded test database:
// what the page shows is compared with the service's own answers and with
// what was seeded, with a key of each role. Nothing is written here; the
// writes are in e2e/real/writes/review-figures-*.spec.ts.
import { captionOf } from "../../../src/report/tabs";
import { blockedWords, countsOf, metaLine, metaWords, placeWords } from "../../../src/review/figures";
import { placeOf } from "../../../src/review/place";
import { expect, test } from "../../fixtures";
import {
  back,
  blocked,
  box,
  card,
  cards,
  chip,
  confirm,
  counts,
  decision,
  drop,
  keep,
  meta,
  note,
  place,
  pressed,
  skip,
  title,
  viewer,
  viewerButton,
  viewerDecision,
  words,
} from "../../support/reviewFiguresPage";
import { openQueue, section } from "../intake";
import {
  address,
  drawnSize,
  figuresOf,
  messageOf,
  openSelection,
  readsOf,
  seeded,
  seededFigures,
  tell,
  WAITING,
  writesOf,
  type Report,
  type Row,
} from "../reviewFigures";
import { ask, withKey } from "../stack";

test("an operator opens the selection of a report that awaits it: the report, its place, the capture's counts and the figures as the service has them", async ({
  page,
}) => {
  const { reports } = seeded();
  const id = reports["selection"]!.id;
  const sent = writesOf(page);
  const lists = readsOf(page, `/reports/${id}/figures`);
  await openSelection(page, "operator", id);

  const report = await ask<Report>(page, "operator", `/reports/${id}`);
  const list = await figuresOf(page, id);
  const waiting = await ask<Row[]>(page, "operator", WAITING);
  expect(report.state).toBe("awaiting_figure_selection");
  expect(waiting.map((row) => row.id)).toContain(id);
  // The seed: four figures, three undecided and one set aside by the capture job's heuristic.
  expect(list.figures.map((one) => [one.ordinal, one.id, one.width, one.height, one.relevance])).toEqual(
    seededFigures().map((one) => [one.ordinal, one.id, one.width, one.height, one.relevance]),
  );
  expect(list.figures.map((one) => one.relevance_source)).toEqual([null, null, null, "heuristic"]);

  await expect(title(page)).toHaveText(report.title!);
  await expect(chip(page)).toHaveText("figure selection");
  await expect(meta(page)).toHaveText(metaWords(report.publisher, list.capture));
  await expect(meta(page)).toContainText(report.publisher!);
  await expect(place(page)).toHaveText(placeWords(placeOf(waiting, id)));
  const next = placeOf(waiting, id).next;
  if (next === null) await expect(skip(page)).toHaveCount(0);
  else await expect(skip(page)).toHaveAttribute("href", `/app/review/${next.id}/figures`);

  // A card for each figure, in the order of their numbers, with the service's values.
  await expect(cards(page)).toHaveCount(list.figures.length);
  for (const one of list.figures) {
    await expect(words(page, one.ordinal)).toHaveText([
      captionOf(one),
      metaLine(one),
      one.relevance === "undecided" ? "No suggestion" : "Suggested drop · smaller than 64 pixels on one side",
    ]);
    expect(await pressed(decision(page, one.ordinal))).toBe(one.relevance === "irrelevant" ? "drop" : null);
    await expect(card(page, one.ordinal)).toHaveAttribute("data-decision", one.relevance);
  }
  // The figure the seed gives the capture job's heuristic mark is its fourth, 120 by 120.
  expect(metaLine(list.figures[3]!)).toMatch(/^F4 · anchors at L\d+ · 120×120$/);

  const tally = countsOf(list.figures);
  expect(tally).toEqual({ kept: 0, dropped: 1, undecided: 3 });
  await expect(counts(page)).toHaveText("0 kept · 1 dropped · 3 undecided");
  await expect(blocked(page)).toHaveText(blockedWords(3));
  await expect(confirm(page)).toHaveCount(0);

  // The viewer on a figure: its caption, its line, and both buttons.
  await box(page, 2).click();
  await expect(viewer(page)).toHaveAccessibleName(`Figure 2 of ${list.figures.length}`);
  await expect(viewer(page)).toContainText(captionOf(list.figures[1]!));
  await expect(viewer(page)).toContainText(`anchors at L${list.figures[1]!.anchor_line}`);
  await expect(keep(viewerDecision(page))).toBeVisible();
  await expect(drop(viewerDecision(page))).toBeVisible();
  await viewerButton(page, "Close").click();

  // The figures were read once, and nothing was written.
  expect(lists).toHaveLength(1);
  expect(sent).toEqual([]);
  expect((await figuresOf(page, id)).figures).toEqual(list.figures);
});

test("a real picture loads through the loader under the policy as deployed: fetched with the key, shown from an object URL, at the size that was seeded", async ({
  page,
}) => {
  const { reports } = seeded();
  const id = reports["selection"]!.id;
  const fetched: { path: string; key: boolean; referer: string | undefined }[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith("/image")) {
      fetched.push({
        path: url.pathname + url.search,
        key: (request.headers()["authorization"] ?? "").startsWith("Bearer "),
        referer: request.headers()["referer"],
      });
    }
  });
  const policy = page.waitForResponse((response) => new URL(response.url()).pathname === address(id));
  await openSelection(page, "operator", id);
  // The page was served with the policy of deploy/Caddyfile, unchanged.
  expect((await policy).headers()["content-security-policy"]).toBe(
    "default-src 'none'; script-src 'self'; script-src-attr 'none'; style-src 'self'; style-src-attr 'none'; font-src 'self'; connect-src 'self'; img-src 'self' blob:; worker-src 'none'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  );
  const seededAs = seededFigures();
  for (const one of seededAs) {
    await card(page, one.ordinal).scrollIntoViewIfNeeded();
    await expect(card(page, one.ordinal).locator("img")).toHaveCount(1);
    await expect
      .poll(async () => (await drawnSize(page, one.ordinal)).width)
      .toBe(one.width);
    const drawn = await drawnSize(page, one.ordinal);
    // The picture the browser drew is the seeded PNG: its own size, from an address of the page's own.
    expect(drawn.height).toBe(one.height);
    expect(drawn.src).toMatch(/^blob:/);
  }
  // One request for each figure, each with the key in its header and never in its address.
  expect(fetched.map((one) => one.path).sort()).toEqual(
    seededAs.map((one) => `/reports/${id}/figures/${one.ordinal}/image`).sort(),
  );
  expect(fetched.every((one) => one.key)).toBe(true);
  // The service's answer for one of them: a PNG that the browser is told not to keep.
  const answer = await tell(page, "operator", "GET", `/reports/${id}/figures/1/image`);
  expect(answer.status).toBe(200);
  expect(answer.headers["content-type"]).toBe("image/png");
  expect(answer.headers["cache-control"]).toBe("no-store");
  expect(answer.body.subarray(0, 8).toString("latin1")).toBe("\u0089PNG\r\n\u001a\n");

  // The viewer shows the same picture without another request.
  await box(page, 3).click();
  await expect(viewer(page).locator("img")).toHaveCount(1);
  // A picture has no size of its own until the browser has loaded it: the read is made again until then.
  await expect
    .poll(() =>
      viewer(page)
        .locator("img")
        .evaluate((image: HTMLImageElement) => ({ width: image.naturalWidth, height: image.naturalHeight })),
    )
    .toEqual({ width: seededAs[2]!.width, height: seededAs[2]!.height });
  expect(fetched).toHaveLength(seededAs.length);
  // No violation of the policy was reported: the fixture fails the test on any.
});

for (const role of ["reader", "submitter"] as const) {
  test(`a ${role} cannot open the selection of figures: the page says why and asks for none of it; the service lets the key read the figures and refuses its decisions`, async ({
    page,
  }) => {
    const { reports } = seeded();
    const id = reports["selection"]!.id;
    const asked: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (!url.pathname.startsWith("/app")) asked.push(`${request.method()} ${url.pathname}`);
    });
    await withKey(page, role);
    await page.goto(address(id));
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toHaveText("This key cannot open the review queue");
    await expect(main).toContainText(`The key in use is a ${role} key.`);
    await expect(cards(page)).toHaveCount(0);
    expect(asked).toEqual(["GET /keys/current"]);
    // The reads are open to every key; the two writes are the operator's.
    const before = await figuresOf(page, id, role);
    expect(before.figures).toHaveLength(seededFigures().length);
    expect((await tell(page, role, "GET", `/reports/${id}/figures/1/image`)).status).toBe(200);
    expect((await tell(page, role, "PUT", `/reports/${id}/figures/1`, { relevance: "relevant" })).status).toBe(403);
    expect((await tell(page, role, "POST", `/reports/${id}/figures/confirm`)).status).toBe(403);
    // Nothing was changed by the refused requests.
    expect(await figuresOf(page, id, role)).toEqual(before);
    expect((await ask<Report>(page, role, `/reports/${id}`)).state).toBe("awaiting_figure_selection");
  });
}

test("reports that are not awaiting figure selection, and one that does not exist: the page says so and asks for no figures", async ({
  page,
}) => {
  const { reports } = seeded();
  await withKey(page, "operator");
  const main = page.getByRole("main");
  for (const name of ["ingesting", "review", "capturing", "enriching", "rich", "failed"]) {
    const id = reports[name]!.id;
    const report = await ask<Report>(page, "operator", `/reports/${id}`);
    expect(report.state).not.toBe("awaiting_figure_selection");
    const lists = readsOf(page, `/reports/${id}/figures`);
    await page.goto(address(id));
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(
      "This report's figures are not waiting to be selected",
    );
    await expect(main.getByRole("link", { name: "Back to queue" })).toHaveAttribute("href", "/app/review");
    await expect(main.getByRole("link", { name: "Open the report" })).toHaveAttribute(
      "href",
      report.state === "enriching" || report.state === "ready"
        ? `/app/reports/${id}/figures`
        : `/app/reports/${id}`,
    );
    await expect(cards(page)).toHaveCount(0);
    expect(lists).toEqual([]);
    // The service would refuse a decision on it, in these words.
    if (name === "rich") {
      const refusal = await tell(page, "operator", "PUT", `/reports/${id}/figures/1`, { relevance: "relevant" });
      expect(refusal.status).toBe(409);
      expect(messageOf(refusal.json)).toBe("The report is not awaiting figure selection.");
    }
  }

  // The report the seed deleted: the service's 404, in its words.
  const gone = reports["deleted"]!.id;
  const answer = await tell(page, "operator", "GET", `/reports/${gone}`);
  expect(answer.status).toBe(404);
  await page.goto(address(gone));
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(`Report ${gone} was not found`);
  await expect(main).toContainText(messageOf(answer.json));
  await expect(cards(page)).toHaveCount(0);
});

test("the links to the page and from it: the queue's 'Select figures', a report's 'Select the figures', and '← Review queue'", async ({
  page,
}) => {
  const { reports } = seeded();
  const id = reports["selection"]!.id;
  const report = await ask<Report>(page, "operator", `/reports/${id}`);
  const list = await figuresOf(page, id);
  const waiting = await ask<Row[]>(page, "operator", WAITING);

  // The queue: the row of the report that waits for its figures.
  await openQueue(page, "operator", "?show=figures");
  await section(page, "figures").getByRole("link", { name: "Select figures" }).first().click();
  const first = waiting.find((row) => placeOf(waiting, row.id).at === 1)!.id;
  await expect(page).toHaveURL(new RegExp(`${address(first)}$`));
  await expect(title(page)).toHaveText((await ask<Report>(page, "operator", `/reports/${first}`)).title!);
  await expect(cards(page)).toHaveCount((await figuresOf(page, first)).figures.length);
  await expect(place(page)).toHaveText(`Figures to select · 1 of ${waiting.length}`);
  await expect(page.getByRole("navigation", { name: "Main" }).locator('[aria-current="page"]')).toHaveText(
    "Review queue",
  );

  // "← Review queue".
  await back(page).click();
  await expect(page).toHaveURL(/\/app\/review$/);
  await expect(page.getByRole("heading", { level: 1, name: "Review queue" })).toBeVisible();

  // The report's own page: "Select the figures" on its evidence tab.
  await page.goto(`/app/reports/${id}`);
  await page.getByRole("main").getByRole("link", { name: "Select the figures" }).click();
  await expect(page).toHaveURL(new RegExp(`${address(id)}$`));
  await expect(title(page)).toHaveText(report.title!);
  await expect(cards(page)).toHaveCount(list.figures.length);
  await expect(keep(decision(page, 1))).toBeVisible();
  await expect(note(page, 4)).toHaveText("Suggested drop · smaller than 64 pixels on one side");
});

test("the report is read again every 30 seconds while it awaits figure selection; the figures are not polled", async ({
  page,
}) => {
  const { reports } = seeded();
  const id = reports["selection"]!.id;
  const start = new Date();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
  const followed = readsOf(page, `/reports/${id}`);
  const lists = readsOf(page, `/reports/${id}/figures`);
  await openSelection(page, "operator", id);
  expect(followed).toHaveLength(1);
  await page.clock.runFor(28_000);
  expect(followed).toHaveLength(1);
  await expect(async () => {
    await page.clock.runFor(1000);
    expect(followed.length).toBe(2);
  }).toPass({ intervals: [20] });
  await expect(async () => {
    await page.clock.runFor(5000);
    expect(followed.length).toBe(3);
  }).toPass({ intervals: [20] });
  expect(lists).toHaveLength(1);
  await expect(chip(page)).toHaveText("figure selection");
});
