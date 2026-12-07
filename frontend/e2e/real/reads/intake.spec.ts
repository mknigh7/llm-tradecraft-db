// Add a report and the review queue against the service itself, on the
// seeded test database: what each page shows is compared with what was
// seeded and with the service's own answers, with a key of each role.
// Nothing is written here; the writes are in e2e/real/writes/add-*.spec.ts
// and queue-*.spec.ts.
import { formatSpan } from "../../../src/components/formats";
import { recentMeta } from "../../../src/intake/intake";
import {
  answerOf as modelSaid,
  DECIDED_NOTE,
  hintWords,
  NAMES_NOTE,
  oldestFirst,
  reportMeta,
  stateWords,
  whereWords,
} from "../../../src/review/queue";
import { expect, test } from "../../fixtures";
import {
  add,
  answerOf,
  chips,
  failedRows,
  heading,
  lead,
  nameRow,
  nameRows,
  others,
  openAdd,
  openQueue,
  readsOf,
  recent,
  recentRows,
  section,
  SEED_TIME,
  seeded,
  STATE_LABEL,
  waitingRows,
  writesOf,
  type Counts,
  type Mention,
  type Row,
} from "../intake";
import { ask, withKey } from "../stack";

const NOW = SEED_TIME.getTime();

for (const role of ["operator", "submitter"] as const) {
  test(`a ${role} opens Add a report: the form, and the newest reports as the service lists them`, async ({
    page,
  }) => {
    await page.clock.setFixedTime(SEED_TIME);
    const sent = writesOf(page);
    await openAdd(page, role);
    const newest = await ask<Row[]>(page, role, "/reports?limit=5");
    expect(newest).toHaveLength(5);
    await expect(recentRows(page)).toHaveCount(5);
    // Each row: the title, the publisher and how it was given, the state; and for an
    // operator the way into the review of a report whose text waits.
    await expect(recentRows(page)).toHaveText(
      newest.map(
        (row) =>
          `${row.title ?? `Report ${row.id}`}${recentMeta(row, NOW)}${STATE_LABEL[row.state]}${
            role === "operator" && row.state === "awaiting_review" ? "Review text" : ""
          }`,
      ),
    );
    // The seed's five newest include a report awaiting review. All five came from a
    // link; one from a file is seen after an upload (writes/add-upload.spec.ts).
    const { reports } = seeded();
    expect(newest.map((row) => row.id)).toContain(reports["duplicate"]!.id);
    expect(newest.every((row) => row.source_url !== null)).toBe(true);
    await expect(recentRows(page).first()).toContainText("from a link");
    const review = recent(page).getByRole("link", { name: "Review text" });
    if (role === "operator") {
      const waiting = newest.filter((row) => row.state === "awaiting_review");
      await expect(review).toHaveCount(waiting.length);
      await expect(review.first()).toHaveAttribute("href", `/app/review/${waiting[0]!.id}/text`);
    } else {
      await expect(review).toHaveCount(0);
    }
    await expect(add(page)).toBeVisible();
    // The navigation: the queue is the operator's.
    const queue = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Review queue" });
    await expect(queue).toHaveCount(role === "operator" ? 1 : 0);
    expect(sent).toEqual([]);
  });
}

test("a submitter cannot open the review queue, and a reader neither it nor Add a report; the service refuses a reader's report", async ({
  page,
}) => {
  await withKey(page, "submitter");
  await page.goto("/app/review");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This key cannot open the review queue");
  await expect(page.getByRole("main")).toContainText(
    "The review queue is for operator keys. The key in use is a submitter key.",
  );
  await expect(page.locator("main section")).toHaveCount(0);

  const other = await page.context().newPage();
  await withKey(other, "reader");
  for (const [address, head, why] of [
    ["review", "This key cannot open the review queue", "The review queue is for operator keys. The key in use is a reader key."],
    ["reports/new", "This key cannot open Add a report", "Adding a report is for submitter and operator keys. The key in use is a reader key."],
  ] as const) {
    await other.goto(`/app/${address}`);
    await expect(other.getByRole("heading", { level: 1 })).toHaveText(head);
    await expect(other.getByRole("main")).toContainText(why);
    await expect(other.locator("main form, main section")).toHaveCount(0);
  }
  // The pages hide what the service would refuse: a reader may add nothing, and
  // neither a reader nor a submitter may decide a name or retry a job.
  const { mentions, jobs } = seeded();
  const refused = { code: "forbidden", message: "This API key's role does not allow the request." };
  const report = await answerOf(page, "reader", "POST", "/reports/url", { url: "https://example.invalid/never" });
  expect(report.status).toBe(403);
  expect(report.json).toEqual({ error: refused });
  for (const role of ["reader", "submitter"] as const) {
    const name = await answerOf(page, role, "POST", `/mentions/${mentions.unresolved[0]!.id}/resolve`, { action: "reject" });
    expect(name.status).toBe(403);
    const retry = await answerOf(page, role, "POST", `/jobs/${jobs.failed_retryable}/retry`);
    expect(retry.status).toBe(403);
  }
  // Nothing came of any of it.
  const still = await ask<Mention[]>(page, "operator", "/mentions?status=unresolved");
  expect(still.map((one) => one.id).sort()).toEqual(mentions.unresolved.map((one) => one.id).sort());
});

test("an operator opens the review queue: the numbers and the four sections are the service's", async ({
  page,
}) => {
  await page.clock.setFixedTime(SEED_TIME);
  const sent = writesOf(page);
  await openQueue(page, "operator");
  const { reports, mentions, jobs, markup } = seeded();
  const counts = await ask<Counts>(page, "operator", "/counts");
  const drafts = await ask<Row[]>(page, "operator", "/reports?state=awaiting_review&limit=200");
  const figures = await ask<Row[]>(page, "operator", "/reports?state=awaiting_figure_selection&limit=200");
  const failed = await ask<Row[]>(page, "operator", "/reports?state=failed&limit=200");
  const names = await ask<Mention[]>(page, "operator", "/mentions?status=unresolved&limit=11");

  // The numbers.
  const numbers = [
    counts.reports["awaiting_review"]!,
    counts.reports["awaiting_figure_selection"]!,
    counts.unresolved_mentions,
    counts.reports["failed"]!,
  ];
  const total = numbers.reduce((sum, one) => sum + one, 0);
  expect(numbers).toEqual([drafts.length, figures.length, names.length, failed.length]);
  await expect(lead(page)).toHaveText(
    `${total} items are waiting on you. Nothing here moves until you act. Oldest first.`,
  );
  await expect(chips(page)).toHaveText([
    `All ${total}`,
    `Text to confirm ${numbers[0]}`,
    `Figures to select ${numbers[1]}`,
    `Names to resolve ${numbers[2]}`,
    `Failed ${numbers[3]}`,
    // What a model decided waits for nobody, and has no number.
    "Decided by a model",
  ]);
  await expect(heading(page, "drafts")).toHaveText(`Text to confirm · ${numbers[0]}`);
  await expect(heading(page, "names")).toHaveText(`Names to resolve · ${numbers[2]}`);

  // The reports that wait, the longest wait first.
  const waits = (row: Row) => `waiting ${formatSpan(row.updated_at, NOW)}`;
  await expect(waitingRows(page, "drafts")).toHaveText(
    oldestFirst(drafts).map((row) => `${row.title}${reportMeta(row)}${waits(row)}Review text`),
  );
  expect(oldestFirst(drafts).map((row) => row.id)).toEqual([reports["review"]!.id, reports["duplicate"]!.id]);
  // One was a file and has a publisher; the other has neither a publisher nor a file.
  await expect(waitingRows(page, "drafts").first()).toContainText("Proseware Threat Research · PDF");
  await expect(waitingRows(page, "drafts").nth(1)).toContainText("Midnight Blizzard returns (mirror)web pagewaiting 1 d");
  expect(
    await section(page, "drafts")
      .getByRole("link")
      .evaluateAll((links) => links.map((link) => link.getAttribute("href"))),
  ).toEqual(oldestFirst(drafts).map((row) => `/app/review/${row.id}/text`));
  await expect(waitingRows(page, "figures")).toHaveText(
    figures.map((row) => `${row.title}${reportMeta(row)}${waits(row)}Select figures`),
  );
  await expect(section(page, "figures").getByRole("link")).toHaveAttribute(
    "href",
    `/app/review/${reports["selection"]!.id}/figures`,
  );

  // The names, newest first, each with where it is written and its candidates.
  expect(names.map((one) => one.id)).toEqual(mentions.unresolved.map((one) => one.id).sort((a, b) => b - a));
  const where = (one: Mention) =>
    stateWords(one) === "" ? whereWords(one) : `${whereWords(one)} · ${stateWords(one)}`;
  await expect(nameRows(page).locator("div[tabindex]")).toHaveText(
    names.map((one) => `${one.surface_text}${one.entity_kind}${where(one)}`),
  );
  await expect(page.locator("#queue-names + span")).toHaveText(NAMES_NOTE);
  // A report's title with markup in it is text here too.
  await expect(nameRows(page).first()).toContainText(markup.html);
  await expect(page.locator("main img")).toHaveCount(0);
  // A candidate of the name's kind is a choice; one of another kind is only named.
  const cobalt = names.find((one) => one.surface_text === "Cobalt-Strike")!;
  expect(cobalt.candidates[0]).toMatchObject({ kind: "malware", name: "Cobalt Strike", reason: "similar_name" });
  // No model answered about it: its candidate is the choice on the row,
  // and the others open under it.
  expect(cobalt.suggestion).toBeNull();
  await expect(nameRow(page, "Cobalt-Strike").locator("button")).toHaveText(["Is Cobalt Strike", "Other…"]);
  await expect(nameRow(page, "Cobalt-Strike")).toContainText(
    "Candidate: Cobalt Strike, the same name but for punctuation.",
  );
  await others(nameRow(page, "Cobalt-Strike"));
  await expect(nameRow(page, "Cobalt-Strike").locator("button")).toHaveText([
    "Is Cobalt Strike",
    "Close",
    "New malware",
    "Pick existing…",
    "Reject",
    "Never malware",
  ]);
  await expect(nameRow(page, "Cobalt-Strike").getByRole("checkbox")).not.toBeChecked();
  await nameRow(page, "Cobalt-Strike").locator("button", { hasText: /^Close$/ }).click();
  await expect(nameRow(page, "Cobalt-Strike").locator("button")).toHaveCount(2);
  const mimikatz = names.find((one) => one.surface_text === "Mimikatz")!;
  expect(mimikatz.candidates[0]).toMatchObject({ kind: "tool", reason: "other_kind" });
  // It is cited to a figure.
  // It was put back by an operator, which its line says.
  expect(mimikatz.reopened_at).not.toBeNull();
  expect(stateWords(mimikatz)).toMatch(/^reopened \d{4}-\d{2}-\d{2}$/);
  await expect(nameRow(page, "Mimikatz")).toContainText(
    `${mimikatz.report.title} · F${mimikatz.figure_ordinal} · ${stateWords(mimikatz)}Candidate: Mimikatz, a tool with the same name.`,
  );
  // A tool can be what a name taken as malware is.
  await expect(nameRow(page, "Mimikatz").locator("button")).toHaveText(["Is Mimikatz, a tool", "Other…"]);
  await expect(nameRow(page, "SilentMoon")).toContainText("No candidates.");
  await expect(nameRow(page, "SilentMoon").locator("button")).toHaveText(["Choose…"]);
  // Where no model answered, the middle of the row is the candidates.
  for (const one of names.filter((each) => each.suggestion === null)) {
    await expect(nameRow(page, one.surface_text).locator("> div").nth(1)).toHaveText(hintWords(one));
  }
  // A name a model answered about: its answer, how sure it was, and its
  // reason are the service's; what it suggests is the choice on the row.
  const dll = names.find((one) => one.surface_text === "comsvcs.dll")!;
  expect(dll.suggestion).toMatchObject({
    decision: "not_an_entity",
    confidence: "low",
    applied: false,
    held: null,
    current: true,
  });
  const said = modelSaid(dll)!;
  expect(said).toMatchObject({ said: "Model: not an entity", sure: "not sure", warn: true });
  await expect(nameRow(page, "comsvcs.dll").locator("> div").nth(1)).toHaveText(
    `Model: not an entitynot sure"${dll.suggestion!.reason}"`,
  );
  await expect(nameRow(page, "comsvcs.dll").locator("button")).toHaveText(["Reject", "Other…"]);

  // The failed report: the stage that stopped, in the service's words, and its job.
  expect(failed).toHaveLength(1);
  const job = failed[0]!.latest_job!;
  expect(job.id).toBe(jobs.failed_retryable);
  await expect(failedRows(page)).toHaveText([
    `${failed[0]!.title}Ingestion stopped: ${job.error}A retry reruns only this stage.failed ${formatSpan(failed[0]!.updated_at, NOW)} agoRetryOpen job`,
  ]);
  await expect(failedRows(page).getByRole("link", { name: "Open job" })).toHaveAttribute(
    "href",
    `/app/jobs?job=${job.id}`,
  );
  expect(sent).toEqual([]);
});

test("the queue's filter is in its address, and its links lead to the review pages and the job", async ({
  page,
}) => {
  const { reports, jobs } = seeded();
  await openQueue(page, "operator", "?show=failed");
  await expect(page.locator("main section:visible h2")).toHaveText(["Failed · 1"]);
  await chips(page).nth(1).click();
  await expect(page).toHaveURL(/\/app\/review\?show=drafts$/);
  await expect(page.locator("main section:visible h2")).toHaveText(["Text to confirm · 2"]);
  // "Review text": the address of the page that confirms the text.
  await waitingRows(page, "drafts").first().getByRole("link", { name: "Review text" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/review/${reports["review"]!.id}/text$`));
  await page.goBack();
  await chips(page).nth(2).click();
  await section(page, "figures").getByRole("link", { name: "Select figures" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/review/${reports["selection"]!.id}/figures$`));
  await page.goBack();
  await chips(page).nth(4).click();
  await failedRows(page).getByRole("link", { name: "Open job" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/jobs\\?job=${jobs.failed_retryable}$`));
});

test("the queue is read again every 30 seconds: nothing in it is being worked on", async ({ page }) => {
  await page.clock.install({ time: SEED_TIME });
  await page.clock.pauseAt(new Date(SEED_TIME.getTime() + 1000));
  const lists = readsOf(page, "/reports");
  const names = readsOf(page, "/mentions");
  const counts = readsOf(page, "/counts");
  await openQueue(page, "operator");
  await expect(nameRows(page)).toHaveCount(4);
  expect(lists).toHaveLength(3);
  expect([...lists].sort()).toEqual([
    "?state=awaiting_figure_selection&limit=200",
    "?state=awaiting_review&limit=200",
    "?state=failed&limit=200",
  ]);
  expect(names).toEqual(["?status=unresolved&limit=11"]);
  // Not at the fast rate: none of the reports listed has a job under way.
  await page.clock.runFor(20_000);
  expect(lists).toHaveLength(3);
  expect(names).toHaveLength(1);
  await expect(async () => {
    await page.clock.runFor(1000);
    expect(lists.length).toBeGreaterThanOrEqual(6);
    expect(names.length).toBeGreaterThanOrEqual(2);
    expect(counts.length).toBeGreaterThanOrEqual(2);
  }).toPass({ intervals: [20] });
  await expect(nameRows(page)).toHaveCount(4);
});

test("Add a report follows its list every 5 seconds while a report shown is being worked on", async ({
  page,
}) => {
  await page.clock.install({ time: SEED_TIME });
  await page.clock.pauseAt(new Date(SEED_TIME.getTime() + 1000));
  const lists = readsOf(page, "/reports");
  await openAdd(page, "submitter");
  // Two of the five newest have a queued or a running job that no worker will take.
  const newest = await ask<Row[]>(page, "submitter", "/reports?limit=5");
  expect(newest.filter((row) => ["queued", "running"].includes(row.latest_job?.state ?? "")).length).toBeGreaterThan(0);
  expect(lists).toEqual(["?limit=5"]);
  await expect(async () => {
    await page.clock.runFor(1000);
    expect(lists.length).toBeGreaterThanOrEqual(3);
  }).toPass({ intervals: [20] });
  // In about ten seconds, not thirty.
  expect(lists.length).toBeLessThanOrEqual(4);
  await expect(recentRows(page)).toHaveCount(5);
});

test("the names a model decided, for an operator: what the service lists, what became of each and why, and 'Reopen'", async ({
  page,
}) => {
  const reads = readsOf(page, "/mentions");
  await openQueue(page, "operator", "?show=decided");
  const decided = await ask<Mention[]>(page, "operator", "/mentions?decided_by=model");
  expect(decided.map((one) => one.surface_text)).toEqual(["PSEXESVC"]);
  const one = decided[0]!;
  expect(one).toMatchObject({
    status: "rejected",
    decided_by: "model",
    entity: null,
    reopened_at: null,
    suggestion: { decision: "not_an_entity", confidence: "high", applied: true, current: true },
  });
  expect(one.resolved_at).not.toBeNull();

  // The filter: after the four of what waits, with no number, and pressed.
  await expect(chips(page)).toHaveCount(6);
  await expect(chips(page).last()).toHaveText("Decided by a model");
  await expect(chips(page).last()).toHaveAttribute("aria-pressed", "true");
  await expect(heading(page, "decided")).toHaveText("Decided by a model");
  await expect(page.locator("#queue-decided + span")).toHaveText(DECIDED_NOTE);
  await expect(section(page, "names")).toBeHidden();
  await expect(section(page, "failed")).toBeHidden();

  // The name: where and when, what the model decided, how sure, and why.
  await expect(nameRows(page, "decided")).toHaveCount(1);
  const row = nameRow(page, "PSEXESVC", "decided");
  expect(stateWords(one)).toMatch(/^decided \d{4}-\d{2}-\d{2}$/);
  await expect(row.locator("div[tabindex]")).toHaveText(
    `PSEXESVCtool${whereWords(one)} · ${stateWords(one)}`,
  );
  await expect(row.locator("> div").nth(1)).toHaveText(
    `Model: rejectedsure"${one.suggestion!.reason}"`,
  );
  await expect(row.locator("button")).toHaveText(["Reopen"]);
  // They were asked for by who decided them, and not by their state.
  expect(reads).toContain("?decided_by=model&limit=11");
  expect(reads.every((query) => query.includes("status=unresolved") || query.includes("decided_by=model"))).toBe(true);

  // "All" is of what waits: the names a model decided are not in it.
  await chips(page).first().click();
  await expect(section(page, "decided")).toBeHidden();
  await expect(section(page, "names")).toBeVisible();
  await expect(nameRow(page, "PSEXESVC")).toHaveCount(0);
});
