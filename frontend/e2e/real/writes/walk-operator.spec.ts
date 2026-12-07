// An operator, start to end, against the service of the test stack: the key
// typed into the key page, every page of the application by the pages' own
// links, and one write of each kind an operator may make (the table "What
// writes, and where" of the README), in an order in which none is refused
// because of an earlier one. A write that queues a job is followed to the
// queued job and no further: no worker runs on the test stack, so every job
// queued here stays queued. The database is seeded again before this file.
import { createHash } from "node:crypto";
import { afterRemap, remapWords } from "../../../src/attack/words";
import { available, reportTitle } from "../../../src/campaigns/words";
import { expect, test } from "../../fixtures";
import {
  againButton,
  checkRows,
  importButton,
  importDialog,
  makeButton,
  remapButton,
  remapNotice,
  rows as releaseRows,
  told,
  versionField,
} from "../../support/attackPage";
import { addTag, field as tagField, removeTag, tagButton, tagButtons, tagForm } from "../../support/briefPage";
import {
  behaviors,
  briefsSection,
  button,
  card,
  cards as linkedCards,
  dialog,
  field,
  head as campaignHead,
  linkedSection,
  main as campaignMain,
  names as campaignNames,
  newButton as newCampaign,
  picks,
  supersededNotice,
  title as campaignTitle,
  versions,
} from "../../support/campaignPage";
import {
  clusterName,
  findButton,
  findField,
  found,
  members,
  newButton as newCluster,
  newField,
  newForm,
  notes as clusterNotes,
  panel as clusterPanel,
  removeButton,
  renameButton,
  saveButton,
} from "../../support/clustersPage";
import {
  addButton,
  aliasField,
  aliases,
  editButton,
  entityName,
  kind as kindButton,
  notesSection,
  row as entityRow,
} from "../../support/entitiesPage";
import {
  cancelButton,
  dialog as cancelDialog,
  head as jobHead,
  jobName,
  part,
  retryButton,
  rows as jobRows,
  row as jobRow,
} from "../../support/jobsPage";
import {
  bar as figuresBar,
  box,
  cards as figureCards,
  confirm as confirmSelection,
  decision,
  drop,
  keep,
  viewer as figureViewer,
  viewerDecision,
} from "../../support/reviewFiguresPage";
import {
  area,
  back as backToQueue,
  bar as textBar,
  barState,
  confirmText,
  freeze,
  save,
  skip,
  title as reviewTitle,
  type,
  openEditor,
} from "../../support/reviewTextPage";
import { jobOf, jobsOf, releasesOf, remapJobsOf, reportOf, toCheckOf, type Remap } from "../admin";
import { briefOf } from "../briefs";
import { briefsOf, campaignOf, evidenceOf, listOf, tell } from "../campaigns";
import { clusterOf, clustersOf, entityOf } from "../entities";
import {
  add,
  added,
  button as rowButton,
  chipOf,
  failedRows,
  file,
  heading,
  link,
  nameRow,
  nameRows,
  others,
  recentRows,
  title as addTitle,
  waitingRows,
  type Counts,
  type Mention,
  type Row,
} from "../intake";
import { cards, choose, details, jobNotice, main, panel, type Evidence, type Procedure, type Report } from "../report";
import { figuresOf } from "../reviewFigures";
import type { Draft } from "../reviewText";
import { ask, manifest, send, tabKey } from "../stack";
import { go, readingTour, signIn, written } from "../walk";

type Seeded = {
  attack: { current: string; older: string };
  reports: Record<string, { id: number; title: string }>;
  behaviors: Record<string, Record<string, number>>;
  mappings: { flagged: Record<string, { id: number; behavior_id: number }> };
  procedures: Record<string, { id: number; name: string; technique: string }>;
  entities: Record<string, { id: number; name: string }>;
  mentions: { unresolved: { id: number; text: string; report_id: number }[] };
  clusters: Record<"blizzard" | "akira", { id: number; name: string; members: number[] }>;
  campaigns: Record<"spring" | "empty" | "tabletop", { id: number; name: string }>;
  briefs: { latest: { id: number } };
  tags: Record<string, { id: number; key: string; value: string | null }>;
  jobs: { queued_cancellable: number; failed_retryable: number };
};

const LINK = "https://example.invalid/e2e/walk/operator";
const BYTES = Buffer.from("# Notes of an operator\n\nThe task is registered with `schtasks /create`.\n", "utf8");
const IMPORT = "19.0";

test("an operator walks through the application: the sign-in, every page, and one write of each kind, each queued job left queued", async ({
  page,
}) => {
  test.setTimeout(600_000);
  // A control that is not there fails its step at once, not the whole walk at its end.
  page.setDefaultTimeout(20_000);
  const s = manifest<Seeded>();
  const { reports, attack } = s;
  const rich = reports["rich"]!;
  const ransomware = reports["ransomware"]!;
  const phishing = reports["phishing"]!;
  const advisory = reports["advisory"]!;
  const sent = written(page);
  const expected: string[] = [];
  /** The writes the page has made are those the walk has asked for, each once. */
  const wrote = async (...lines: string[]) => {
    expected.push(...lines);
    await expect.poll(() => sent.filter((line) => line !== "POST /search")).toEqual(expected);
  };
  const at = (path: string) => expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).search).toBe(path);

  const seededJobs = new Set((await jobsOf(page)).map((job) => job.id));
  const running = (await jobsOf(page, "state=running")).map((job) => job.id);

  await test.step("sign in: the review queue is asked for, and 'Continue' leads on to it", async () => {
    await signIn(page, "operator", "/app/review");
    await expect(page.locator("main h1")).toHaveText("Review queue");
  });

  await readingTour(page, "operator");
  await wrote();

  await test.step("the ways to the pages of an operator: Reports' cards, the numbers after a search, and the navigation", async () => {
    await go(page, "Reports");
    await page.getByRole("region", { name: "Waiting on an operator" }).getByRole("link").first().click();
    await at("/app/review");
    await expect(page.locator("main h1")).toHaveText("Review queue");
    await page.goBack();
    const box = page.getByRole("searchbox", { name: /^Search the text/ });
    await box.fill("vssadmin");
    await box.press("Enter");
    await expect.poll(() => new URL(page.url()).pathname).toBe("/app/search");
    await page.getByRole("navigation", { name: "Waiting on an operator" }).getByRole("link").first().click();
    await at("/app/review");
    await expect(page.locator("main h1")).toHaveText("Review queue");
    await go(page, "Jobs");
    await expect(page.locator("main h1")).toHaveText("Jobs");
    await expect(jobRows(page)).toHaveCount((await jobsOf(page)).length);
    await go(page, "ATT&CK releases");
    await expect(page.locator("main h1")).toHaveText("ATT&CK releases");
    await expect(releaseRows(page)).toHaveCount((await releasesOf(page)).length);
  });

  await test.step("Review queue: a name resolved to its candidate, one rejected, one made a new actor", async () => {
    await go(page, "Review queue");
    const counts = await ask<Counts>(page, "operator", "/counts");
    await expect(heading(page, "names")).toHaveText(`Names to resolve · ${counts.unresolved_mentions}`);
    await expect(nameRows(page)).toHaveCount(s.mentions.unresolved.length);
    const byText = (text: string) => s.mentions.unresolved.find((one) => one.text === text)!;

    const cobalt = byText("Cobalt-Strike");
    await rowButton(nameRow(page, "Cobalt-Strike"), "Is Cobalt Strike").click();
    await expect(chipOf(nameRow(page, "Cobalt-Strike"))).toHaveText("resolved to Cobalt Strike");
    await wrote(`POST /mentions/${cobalt.id}/resolve`);
    const dll = byText("comsvcs.dll");
    await rowButton(nameRow(page, "comsvcs.dll"), "Reject").click();
    await expect(chipOf(nameRow(page, "comsvcs.dll"))).toHaveText("rejected");
    await wrote(`POST /mentions/${dll.id}/resolve`);
    const moon = byText("SilentMoon");
    await others(nameRow(page, "SilentMoon"));
    await rowButton(nameRow(page, "SilentMoon"), "New actor").click();
    await rowButton(nameRow(page, "SilentMoon"), "Create actor").click();
    await expect(chipOf(nameRow(page, "SilentMoon"))).toHaveText("new actor created");
    await wrote(`POST /mentions/${moon.id}/resolve`);

    const resolved = await ask<Mention[]>(page, "operator", `/mentions?status=resolved&report_id=${cobalt.report_id}`);
    expect(resolved.find((one) => one.id === cobalt.id)!.entity).toMatchObject({ name: "Cobalt Strike" });
    expect(resolved.find((one) => one.id === moon.id)!.entity).toMatchObject({ name: "SilentMoon" });
    const rejected = await ask<Mention[]>(page, "operator", `/mentions?status=rejected&report_id=${dll.report_id}`);
    expect(rejected.map((one) => one.id)).toContain(dll.id);
    const after = await ask<Counts>(page, "operator", "/counts");
    expect(after.unresolved_mentions).toBe(counts.unresolved_mentions - 3);
    await expect(heading(page, "names")).toHaveText(`Names to resolve · ${after.unresolved_mentions}`);
  });

  await test.step("Confirm text: 'Review text', 'Skip to next draft', a draft saved, the text confirmed, 'Next draft'", async () => {
    const id = reports["review"]!.id;
    const other = reports["duplicate"]!;
    await waitingRows(page, "drafts")
      .filter({ hasText: reports["review"]!.title })
      .getByRole("link", { name: "Review text" })
      .click();
    await at(`/app/review/${id}/text`);
    const before = await ask<Draft>(page, "operator", `/reports/${id}/draft`);
    await expect(reviewTitle(page)).toHaveText(reports["review"]!.title);
    await openEditor(page);
    await expect(area(page)).toHaveValue(before.markdown);
    // The other draft that waits, and back.
    await skip(page).click();
    await at(`/app/review/${other.id}/text`);
    await expect(reviewTitle(page)).toHaveText(other.title);
    await page.goBack();
    await expect(reviewTitle(page)).toHaveText(reports["review"]!.title);
    await openEditor(page);
    await expect(area(page)).toHaveValue(before.markdown);

    await type(page, "\nA line the walk-through added.");
    await save(page).click();
    await expect(barState(page)).toHaveText("Draft saved. Models see nothing until you confirm.");
    await wrote(`PUT /reports/${id}/draft`);
    const saved = await ask<Draft>(page, "operator", `/reports/${id}/draft`);
    expect(saved).toEqual({ markdown: `${before.markdown}\nA line the walk-through added.`, revision: before.revision + 1 });

    await confirmText(page).click();
    await freeze(page).getByRole("button", { name: "Confirm and freeze", exact: true }).click();
    await expect(textBar(page)).toContainText("Text confirmed.");
    await wrote(`POST /reports/${id}/confirm`);
    const now = await reportOf(page, id);
    expect(now.state).toBe("capturing_figures");
    expect(now.latest_job).toMatchObject({ kind: "figure_capture", state: "queued", error: null });
    expect(await jobOf(page, now.latest_job!.id)).toMatchObject({ state: "queued", attempts: 0, started_at: null });
    await expect(area(page)).toHaveAttribute("readonly", "");

    // "Next draft" leads to the one draft left, and "← Review queue" back to the queue.
    await textBar(page).getByRole("link", { name: /^Next draft · \d+ of \d+$/ }).click();
    await at(`/app/review/${other.id}/text`);
    await expect(reviewTitle(page)).toHaveText(other.title);
    await backToQueue(page).click();
    await at("/app/review");
    await expect(waitingRows(page, "drafts")).toHaveCount(1);
  });

  await test.step("Select figures: 'Select figures', two kept and one dropped, the selection confirmed, 'Back to queue'", async () => {
    const id = reports["selection"]!.id;
    await waitingRows(page, "figures").getByRole("link", { name: "Select figures" }).click();
    await at(`/app/review/${id}/figures`);
    const before = await figuresOf(page, id);
    await expect(figureCards(page)).toHaveCount(before.figures.length);
    await keep(decision(page, 1)).click();
    await expect(keep(decision(page, 1))).toHaveAttribute("aria-pressed", "true");
    await wrote(`PUT /reports/${id}/figures/1`);
    // The second in the viewer.
    await box(page, 2).click();
    await expect(figureViewer(page)).toBeVisible();
    await keep(viewerDecision(page)).click();
    // Stored: the card says so, and the viewer went on to the next figure.
    await expect(keep(decision(page, 2))).toHaveAttribute("aria-pressed", "true");
    await expect(figureViewer(page)).toHaveAccessibleName(/^Figure 3 of \d+$/);
    await wrote(`PUT /reports/${id}/figures/2`);
    await page.keyboard.press("Escape");
    await expect(figureViewer(page)).toBeHidden();
    await drop(decision(page, 3)).click();
    await expect(drop(decision(page, 3))).toHaveAttribute("aria-pressed", "true");
    await wrote(`PUT /reports/${id}/figures/3`);
    expect((await figuresOf(page, id)).figures.map((one) => one.relevance)).toEqual([
      "relevant",
      "relevant",
      "irrelevant",
      "irrelevant",
    ]);
    await expect(confirmSelection(page)).toHaveText("Confirm selection · describe 2 figures");
    await confirmSelection(page).click();
    await expect(figuresBar(page)).toContainText("Selection confirmed.");
    await wrote(`POST /reports/${id}/figures/confirm`);
    const now = await reportOf(page, id);
    expect(now.state).toBe("enriching");
    expect(now.latest_job).toMatchObject({ kind: "figure_enrichment", state: "queued", error: null });
    expect((await jobOf(page, now.latest_job!.id)).started_at).toBeNull();
    await figuresBar(page).getByRole("link", { name: "Back to queue" }).click();
    await at("/app/review");
    await expect(waitingRows(page, "figures")).toHaveCount(0);
  });

  await test.step("the review pages of a report that does not wait: 'Open the report' leads to its evidence", async () => {
    // Nothing links to these: a report that waits for nothing has no row in the queue.
    const one = reports["ingesting"]!;
    for (const tab of ["text", "figures"]) {
      await page.goto(`/app/review/${one.id}/${tab}`);
      await page.getByRole("main").getByRole("link", { name: "Open the report" }).click();
      await at(`/app/reports/${one.id}`);
      await expect(page.locator("main h1")).toHaveText(one.title);
    }
  });

  let retried = 0;
  await test.step("Review queue: 'Retry' on the failed report, and 'Open job' to the job that was queued", async () => {
    const id = reports["failed"]!.id;
    await go(page, "Review queue");
    const row = failedRows(page).first();
    await expect(row).toContainText(reports["failed"]!.title);
    await rowButton(row, "Retry").click();
    await expect(row.getByRole("status")).toContainText("Queued again as job #");
    await wrote(`POST /jobs/${s.jobs.failed_retryable}/retry`);
    const now = await reportOf(page, id);
    expect(now.latest_job).toMatchObject({ state: "queued", error: null });
    retried = now.latest_job!.id;
    expect(retried).toBeGreaterThan(s.jobs.failed_retryable);
    await expect(row.getByRole("status")).toHaveText(`Queued again as job #${retried}`);
    await row.getByRole("link", { name: "Open job" }).click();
    await at(`/app/jobs?job=${retried}`);
    await expect(jobName(page)).toContainText(`Job #${retried} · `);
    await expect(jobHead(page).locator("h2 + span")).toHaveText("queued");
    await expect(part(page, "jb-rep").locator("a")).toHaveText(now.title!);
  });

  await test.step("Jobs: the service's list; a queued job cancelled through its dialog, then retried as a new job", async () => {
    const listed = await jobsOf(page);
    await expect(jobRows(page)).toHaveCount(listed.length);
    const id = s.jobs.queued_cancellable;
    const before = await jobOf(page, id);
    expect(before.state).toBe("queued");
    await jobRow(page, id).click();
    await at(`/app/jobs?job=${id}`);
    await expect(jobName(page)).toContainText(`Job #${id} · `);
    await cancelButton(page).click();
    await expect(cancelDialog(page).getByRole("heading", { level: 2 })).toHaveText(`Cancel job #${id}?`);
    await cancelDialog(page).locator("button", { hasText: /^Cancel job$/ }).click();
    await expect(cancelDialog(page)).toBeHidden();
    await wrote(`POST /jobs/${id}/cancel`);
    expect((await jobOf(page, id)).state).toBe("cancelled");
    expect((await reportOf(page, before.report_id!)).state).toBe("failed");
    await expect(jobHead(page).locator("h2 + span")).toHaveText("cancelled");

    await retryButton(page).click();
    await wrote(`POST /jobs/${id}/retry`);
    // The page opens the job the service queued.
    await expect(page).not.toHaveURL(new RegExp(`job=${id}$`));
    const report = await reportOf(page, before.report_id!);
    const made = report.latest_job!;
    expect(made.id).toBeGreaterThan(retried);
    expect(made).toMatchObject({ kind: before.kind, state: "queued", error: null });
    await at(`/app/jobs?job=${made.id}`);
    await expect(jobName(page)).toContainText(`Job #${made.id} · `);
    await expect(jobHead(page).locator("h2 + span")).toHaveText("queued");
    await expect(jobRow(page, made.id)).toHaveAttribute("aria-current", "true");
    expect((await jobOf(page, made.id)).started_at).toBeNull();
    // The job's report, and back.
    await part(page, "jb-rep").locator("a").click();
    await at(`/app/reports/${report.id}`);
    await expect(page.locator("main h1")).toHaveText(report.title!);
    await page.goBack();
    await expect(jobName(page)).toContainText(`Job #${made.id} · `);
    // A job the service does not have (no link leads to one): "All jobs" leads to the list.
    await page.goto("/app/jobs?job=987654");
    await expect(page.locator("main article h2")).toHaveText("This job was not found");
    await page.locator("main article").getByRole("link", { name: "All jobs" }).click();
    await expect(page).toHaveURL(/\/app\/jobs\?job=\d+$/);
    await expect(jobRows(page)).toHaveCount((await jobsOf(page)).length);
  });

  await test.step("ATT&CK releases, from Jobs' header: an import queued and its job opened; the older release made current and back", async () => {
    await page.locator("main").getByRole("link", { name: "ATT&CK releases" }).click();
    await at("/app/attack");
    const before = await releasesOf(page);
    await expect(releaseRows(page)).toHaveCount(before.length);

    await importButton(page).click();
    await versionField(page).fill(IMPORT);
    await importDialog(page).locator("button", { hasText: /^Queue import$/ }).click();
    await expect(told(page)).toHaveCount(1);
    await wrote("POST /attack/imports");
    const queued = await jobsOf(page, "kind=attack_import&state=queued");
    expect(queued).toHaveLength(1);
    const job = queued[0]!;
    expect(job).toMatchObject({ attack_version: IMPORT, attempts: 0, report_id: null, started_at: null });
    await expect(told(page)).toHaveText([
      `Import of ATT&CK ${IMPORT} is queued as job #${job.id}. It appears below when the job succeeds.Open the job`,
    ]);
    // "Open the job" opens that job on Jobs: queued, and no release yet.
    await told(page).getByRole("link", { name: "Open the job" }).click();
    await at(`/app/jobs?job=${job.id}`);
    await expect(jobName(page)).toHaveText(`Job #${job.id} · ATT&CK import`);
    await expect(jobHead(page).locator("h2 + span")).toHaveText("queued");
    expect(await releasesOf(page)).toEqual(before);
    await page.goBack();
    await expect(page.locator("main h1")).toHaveText("ATT&CK releases");
    await expect(releaseRows(page)).toHaveCount(before.length);

    await makeButton(page, attack.older).click();
    const asking = dialog(page, `Make ATT&CK ${attack.older} the current release?`);
    await asking.locator("button", { hasText: new RegExp(`^Make ${attack.older.replace(".", "\\.")} current$`) }).click();
    await expect(asking).toBeHidden();
    await wrote(`POST /attack/versions/${attack.older}/current`);
    expect((await releasesOf(page)).filter((one) => one.is_current).map((one) => one.version)).toEqual([attack.older]);
    await expect(told(page)).toHaveText([`ATT&CK ${attack.older} is now the current release.`]);
    await makeButton(page, attack.current).click();
    const back = dialog(page, `Make ATT&CK ${attack.current} the current release?`);
    await back.locator("button", { hasText: new RegExp(`^Make ${attack.current.replace(".", "\\.")} current$`) }).click();
    await expect(back).toBeHidden();
    await wrote(`POST /attack/versions/${attack.current}/current`);
    expect((await releasesOf(page)).filter((one) => one.is_current).map((one) => one.version)).toEqual([attack.current]);
    await expect(remapButton(page)).toHaveText(`Remap to ${attack.current}`);
  });

  await test.step("Report: from 'Reports with mappings to check'; a behavior verified, a mapping checked, a procedure linked and one created", async () => {
    const toCheck = await toCheckOf(page);
    expect(toCheck[0]!.id).toBe(rich.id);
    await checkRows(page).first().locator("a").click();
    await at(`/app/reports/${rich.id}`);
    await expect(page.locator("main h1")).toHaveText(rich.title);
    const evidence = () => ask<Evidence>(page, "operator", `/reports/${rich.id}/evidence`);
    const found = await evidence();
    const behavior = (id: number) => found.behaviors.find((one) => one.id === id)!;

    // A behavior with a flagged mapping: verified, and its mapping checked.
    const flagged = s.mappings.flagged["left_behind"]!;
    const first = behavior(flagged.behavior_id);
    expect(first.verified).toBe(false);
    await cards(page).nth(first.ordinal - 1).click();
    const drawer = panel(page);
    await expect(drawer.locator("p").first()).toHaveText(first.statement);
    await drawer.getByRole("button", { name: "Mark verified" }).click();
    await expect(drawer.getByRole("button", { name: "Remove verified mark" })).toBeVisible();
    await wrote(`PATCH /behaviors/${first.id}`);
    await drawer.getByRole("note").getByRole("button", { name: "Mark as checked" }).click();
    await expect(drawer.getByRole("note")).toHaveCount(0);
    await wrote(`PATCH /mappings/${flagged.id}`);
    const marked = (await evidence()).behaviors.find((one) => one.id === first.id)!;
    expect(marked.verified).toBe(true);
    expect(marked.mappings.find((one) => one.id === flagged.id)).toMatchObject({ needs_review: false, review_reason: null });
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();

    // Another behavior: a procedure linked, and a new one created and linked.
    const existing = s.procedures["task"]!;
    const second = behavior(s.behaviors["rich"]!["task"]!);
    await cards(page).nth(second.ordinal - 1).click();
    await drawer.getByRole("button", { name: "Link procedure" }).click();
    const procedures = page.getByRole("dialog", { name: `Procedures for behavior B${second.ordinal}` });
    const row = (name: string) => procedures.getByRole("listitem").filter({ hasText: name });
    await row(existing.name).getByRole("button", { name: "Link" }).click();
    await expect(row(existing.name).getByRole("button")).toHaveText("Unlink");
    await wrote(`PATCH /behaviors/${second.id}`);
    const form = procedures.locator("form");
    await form.getByRole("textbox", { name: "Name" }).fill("Task registered by the walk-through");
    await form.getByRole("button", { name: "Create and link" }).click();
    await expect(row("Task registered by the walk-through").getByRole("button")).toHaveText("Unlink");
    await wrote("POST /procedures", `PATCH /behaviors/${second.id}`);
    const listed = await ask<Procedure[]>(page, "operator", `/procedures?technique=${existing.technique}&limit=200`);
    const made = listed.find((one) => one.name === "Task registered by the walk-through")!;
    expect((await evidence()).behaviors.find((one) => one.id === second.id)!.procedures.map((one) => one.id).sort()).toEqual(
      [existing.id, made.id].sort(),
    );
    await row(existing.name).getByRole("button", { name: "Unlink" }).click();
    await expect(row(existing.name).getByRole("button")).toHaveText("Link");
    await wrote(`PATCH /behaviors/${second.id}`);
    expect((await evidence()).behaviors.find((one) => one.id === second.id)!.procedures.map((one) => one.id)).toEqual([
      made.id,
    ]);
    await procedures.getByRole("button", { name: "Done" }).click();
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
  });

  await test.step("Report, details panel: a tag added and one removed, the score overridden, the cluster changed", async () => {
    const path = `/reports/${rich.id}`;
    await page.getByRole("button", { name: "Report details" }).click();
    const drawer = details(page);
    await drawer.getByRole("button", { name: "Add tag" }).click();
    const form = drawer.locator("form");
    await form.getByRole("textbox", { name: "Key" }).fill("walk");
    await form.getByRole("textbox", { name: "Value (optional)" }).fill("operator");
    await form.getByRole("button", { name: "Add tag" }).click();
    await expect(form).toHaveCount(0);
    await wrote(`POST ${path}/tags`);
    const reviewed = s.tags["reviewed"]!;
    await drawer.getByRole("button", { name: "Remove tag reviewed" }).click();
    await expect(drawer.getByRole("button", { name: "Remove tag reviewed" })).toHaveCount(0);
    await wrote(`DELETE ${path}/tags/${reviewed.id}`);

    await drawer.getByRole("button", { name: "Override score" }).click();
    await drawer.getByRole("spinbutton", { name: "Score, 0 to 1" }).fill("0.55");
    await drawer.getByRole("button", { name: "Save" }).click();
    await expect(drawer.getByRole("spinbutton")).toHaveCount(0);
    await wrote(`PATCH ${path}`);

    const to = s.clusters.akira;
    await drawer.getByRole("button", { name: "Change cluster" }).click();
    const group = drawer.getByRole("group", { name: "Cluster for this report" });
    await group.getByRole("button", { name: new RegExp(`^${to.name}`) }).click();
    await expect(group).toHaveCount(0);
    await wrote(`PUT ${path}/cluster`);
    await expect(drawer.getByText(/^Cluster:/)).toContainText(to.name);

    const now = await ask<Report>(page, "operator", path);
    expect(now.tags.map((tag) => `${tag.key}:${tag.value}`)).toContain("walk:operator");
    expect(now.tags.map((tag) => tag.id)).not.toContain(reviewed.id);
    expect(now).toMatchObject({ quality_override: 0.55, quality: 0.55, cluster: { id: to.id, name: to.name } });
    // The names of this report that wait lead to the review queue, and Back to the panel.
    await drawer.getByRole("link", { name: /unresolved/ }).click();
    await at("/app/review");
    await expect(page.locator("main h1")).toHaveText("Review queue");
    await page.goBack();
    await expect(drawer.getByText(/^Cluster:/)).toContainText(to.name);
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
  });

  await test.step("Report: linked to a campaign, 'Open the campaign to choose behaviors', and its details edited", async () => {
    const path = `/reports/${rich.id}`;
    const summer = s.campaigns.empty;
    await main(page).getByRole("button", { name: "Campaigns · 1" }).click();
    const links = page.getByRole("dialog", { name: "Campaigns for this report" });
    await links.getByRole("button", { name: `Link to ${summer.name}` }).click();
    await expect(links.getByRole("status")).toContainText(`Linked to ${summer.name}.`);
    await wrote(`PUT /campaigns/${summer.id}/reports/${rich.id}`);
    expect((await ask<Report>(page, "operator", path)).campaigns.map((one) => one.id)).toContain(summer.id);
    await links.getByRole("link", { name: "Open the campaign to choose behaviors" }).click();
    await at(`/app/campaigns/${summer.id}`);
    await expect(campaignTitle(page)).toHaveText(summer.name);
    await expect(card(page, rich.title)).toHaveCount(1);
    await expect(button(card(page, rich.title), "Link behaviors")).toBeVisible();
    await page.goBack();
    await expect(page.locator("main h1")).toHaveText(rich.title);
    // And unlinked again in the dialog: the link has no behaviors, so nothing is asked.
    await main(page).getByRole("button", { name: "Campaigns · 2" }).click();
    const linked = links.locator("div").filter({ has: page.locator("> div > span > a") });
    await linked.filter({ hasText: summer.name }).getByRole("button", { name: "Unlink" }).click();
    await expect(links.getByRole("status")).toContainText(`Unlinked from ${summer.name}.`);
    await wrote(`PUT /campaigns/${summer.id}/reports/${rich.id}`);
    expect((await ask<Report>(page, "operator", path)).campaigns.map((one) => one.id)).not.toContain(summer.id);
    await links.getByRole("button", { name: "Done" }).click();
    await expect(main(page).getByRole("button", { name: "Campaigns · 1" })).toBeVisible();

    await choose(page, "Edit metadata");
    const form = page.getByRole("dialog", { name: "Edit report details" });
    await form.getByRole("textbox", { name: "Publisher" }).fill("Northwind Threat Labs, as walked");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form).toBeHidden();
    await wrote(`PATCH ${path}`);
    const now = await ask<Report>(page, "operator", path);
    expect(now).toMatchObject({ title: rich.title, publisher: "Northwind Threat Labs, as walked" });
    await expect(main(page).locator("h1 + p")).toContainText("Northwind Threat Labs, as walked");
  });

  await test.step("Add a report: from a link, with 'Open the job' to its queued job; from a file, with 'Go to review queue'", async () => {
    await go(page, "Reports");
    await page.getByRole("banner").getByRole("link", { name: "Add report" }).click();
    await at("/app/reports/new");
    const before = await ask<Row[]>(page, "operator", "/reports?limit=5");
    await link(page).fill(LINK);
    await addTitle(page).fill("An operator's report, from a link");
    await add(page).click();
    await expect(added(page).getByRole("heading", { level: 2 })).toHaveText("Report added");
    await wrote("POST /reports/url");
    const first = (await ask<Row[]>(page, "operator", "/reports?limit=5"))[0]!;
    expect(first.id).toBeGreaterThan(before[0]!.id);
    expect(first).toMatchObject({ state: "ingesting", source_url: LINK, title: "An operator's report, from a link" });
    expect(first.latest_job).toMatchObject({ kind: "ingest", state: "queued", error: null });
    await added(page).getByRole("link", { name: "Open the job" }).click();
    await at(`/app/jobs?job=${first.latest_job!.id}`);
    await expect(jobName(page)).toContainText(`Job #${first.latest_job!.id} · `);
    await expect(jobHead(page).locator("h2 + span")).toHaveText("queued");
    await expect(part(page, "jb-rep").locator("a")).toHaveText("An operator's report, from a link");
    await page.goBack();
    await expect(page.locator("main h1")).toHaveText("Add a report");
    await expect(recentRows(page).first()).toContainText("An operator's report, from a link");

    await page.getByRole("button", { name: "Upload a file" }).click();
    await file(page).setInputFiles({ name: "operator notes.md", mimeType: "text/markdown", buffer: BYTES });
    await addTitle(page).fill("An operator's report, from a file");
    await add(page).click();
    await expect(added(page).getByRole("heading", { level: 2 })).toHaveText("Report added");
    await wrote("POST /reports/upload");
    const second = (await ask<Row[]>(page, "operator", "/reports?limit=5"))[0]!;
    expect(second).toMatchObject({
      state: "ingesting",
      filename: "operator notes.md",
      content_hash: createHash("sha256").update(BYTES).digest("hex"),
    });
    expect(second.latest_job).toMatchObject({ kind: "ingest", state: "queued", error: null });
    await added(page).getByRole("link", { name: "Go to review queue" }).click();
    await at("/app/review");
    await expect(page.locator("main h1")).toHaveText("Review queue");
    expect((await reportOf(page, first.id)).latest_job).toEqual(first.latest_job);
  });

  let walked = 0;
  await test.step("Campaigns: a campaign created, two reports linked, behaviors linked and one unlinked, a report unlinked, the campaign edited", async () => {
    await go(page, "Campaigns");
    const before = await listOf(page);
    await newCampaign(page).click();
    const create = dialog(page, "New campaign");
    await field(create, "Name").fill("Walk-through campaign");
    await field(create, "Period start").fill("2026-12-01");
    await field(create, "Period end").fill("2026-12-12");
    await button(create, "Create campaign").click();
    await expect(create).toBeHidden();
    await wrote("POST /campaigns");
    const after = await listOf(page);
    expect(after).toHaveLength(before.length + 1);
    walked = after.find((one) => one.name === "Walk-through campaign")!.id;
    await campaignNames(page).filter({ hasText: "Walk-through campaign" }).click();
    await at(`/app/campaigns/${walked}`);
    await expect(campaignTitle(page)).toHaveText("Walk-through campaign");

    await button(linkedSection(page), "Link a report").click();
    const reportsBox = dialog(page, "Link a report");
    await picks(reportsBox).filter({ hasText: ransomware.title }).click();
    await picks(reportsBox).filter({ hasText: phishing.title }).click();
    await button(reportsBox, "Link 2 reports").click();
    await expect(reportsBox).toBeHidden();
    // One request for each, one after another, in the order they were chosen.
    await wrote(
      `PUT /campaigns/${walked}/reports/${ransomware.id}`,
      `PUT /campaigns/${walked}/reports/${phishing.id}`,
    );
    const linkedNow = (await campaignOf(page, walked)).linked.map((entry) => entry.report.id);
    expect([...linkedNow].sort()).toEqual([ransomware.id, phishing.id].sort());
    await expect(linkedCards(page)).toHaveCount(2);

    const one = card(page, ransomware.title);
    const entry = (await campaignOf(page, walked)).linked.find((some) => some.report.id === ransomware.id)!;
    const offered = available((await evidenceOf(page, ransomware.id)).behaviors, entry);
    await button(one, "Link behaviors").click();
    const behaviorsBox = dialog(page, "Link behaviors");
    await expect(picks(behaviorsBox)).toHaveCount(offered.length);
    await picks(behaviorsBox).nth(0).click();
    await picks(behaviorsBox).nth(1).click();
    await button(behaviorsBox, "Link 2 behaviors").click();
    await expect(behaviorsBox).toBeHidden();
    await wrote(
      `PUT /campaigns/${walked}/behaviors/${offered[0]!.id}`,
      `PUT /campaigns/${walked}/behaviors/${offered[1]!.id}`,
    );
    await expect(behaviors(one)).toHaveCount(2);
    await button(behaviors(one).filter({ hasText: offered[0]!.statement }), "Unlink").click();
    await expect(behaviors(one)).toHaveCount(1);
    await wrote(`PUT /campaigns/${walked}/behaviors/${offered[0]!.id}`);

    await button(card(page, phishing.title), "Unlink report and its behaviors").click();
    const asking = dialog(page, "Unlink this report?");
    await button(asking, "Unlink report").click();
    await expect(asking).toBeHidden();
    await wrote(`PUT /campaigns/${walked}/reports/${phishing.id}`);
    await expect(linkedCards(page)).toHaveCount(1);

    await button(campaignHead(page), "Edit campaign").click();
    const edit = dialog(page, "Edit campaign");
    await edit.locator("textarea").fill("Walk the application from end to end.");
    await button(edit, "Save campaign").click();
    await expect(edit).toBeHidden();
    await wrote(`PATCH /campaigns/${walked}`);
    await expect(campaignMain(page).locator("> [role=status]")).toHaveText(["Campaign saved."]);
    const now = await campaignOf(page, walked);
    expect(now).toMatchObject({ objective: "Walk the application from end to end.", reports: 1, behaviors: 1 });
    expect(now.linked.map((some) => [some.report.id, some.behaviors.map((behavior) => behavior.id)])).toEqual([
      [ransomware.id, [offered[1]!.id]],
    ]);
  });

  await test.step("Campaign: the superseded link replaced, and a brief drafted, whose job is queued", async () => {
    const spring = s.campaigns.spring;
    await page.locator("main > a", { hasText: "← Campaigns" }).click();
    await campaignNames(page).filter({ hasText: spring.name }).click();
    await at(`/app/campaigns/${spring.id}`);
    await expect(campaignTitle(page)).toHaveText(spring.name);
    const before = await campaignOf(page, spring.id);
    const entry = before.linked.find((some) => some.behaviors.some((behavior) => behavior.superseded))!;
    const old = entry.behaviors.find((behavior) => behavior.superseded)!;
    const offered = available((await evidenceOf(page, entry.report.id)).behaviors, entry);
    const one = card(page, reportTitle(entry.report));
    await button(behaviors(one).filter({ hasText: "superseded" }), "Choose replacement").click();
    const replace = dialog(page, "Choose a replacement");
    await picks(replace).first().click();
    await button(replace, "Replace link").click();
    await expect(replace).toBeHidden();
    await wrote(
      `PUT /campaigns/${spring.id}/behaviors/${offered[0]!.id}`,
      `PUT /campaigns/${spring.id}/behaviors/${old.id}`,
    );
    await expect(supersededNotice(page)).toHaveCount(0);
    const replaced = await campaignOf(page, spring.id);
    expect(replaced.linked.flatMap((some) => some.behaviors).some((behavior) => behavior.superseded)).toBe(false);

    const briefs = await briefsOf(page, spring.id);
    const next = Math.max(...briefs.map((brief) => brief.version)) + 1;
    await button(briefsSection(page), "Draft a brief").click();
    const draft = dialog(page, `Draft brief version ${next}`);
    await button(draft, `Draft from ${before.linked.length} reports`).click();
    await expect(draft).toBeHidden();
    await wrote(`POST /campaigns/${spring.id}/briefs`);
    const job = (await campaignOf(page, spring.id)).latest_draft_job!;
    expect(job).toMatchObject({ kind: "brief_draft", state: "queued", error: null });
    expect(await jobOf(page, job.id)).toMatchObject({ state: "queued", campaign_id: spring.id, started_at: null });
    await expect(versions(page).nth(0)).toContainText(`job #${job.id} queued`);
    await expect(button(briefsSection(page), "Draft a brief")).toHaveAttribute("aria-disabled", "true");
    expect(await briefsOf(page, spring.id)).toEqual(briefs);
  });

  await test.step("Brief: a tag added, its list opened, and the tag removed", async () => {
    const id = s.briefs.latest.id;
    const path = `/briefs/${id}`;
    await versions(page).locator(`a[href="/app/briefs/${id}"]`).click();
    await at(`/app/briefs/${id}`);
    const before = await briefOf(page, id);
    await addTag(page).click();
    await tagField(tagForm(page), "Key").fill("walk");
    await tagForm(page).locator("button[type=submit]").click();
    await expect(tagForm(page)).toHaveCount(0);
    await wrote(`POST ${path}/tags`);
    const tag = (await briefOf(page, id)).tags.find((one) => one.key === "walk")!;
    await expect(tagButtons(page)).toHaveCount(before.tags.length + 1);
    await tagButton(page, "walk").click();
    await removeTag(page).click();
    await expect(tagButton(page, "walk")).toHaveCount(0);
    await wrote(`DELETE ${path}/tags/${tag.id}`);
    expect((await briefOf(page, id)).tags).toEqual(before.tags);
  });

  await test.step("Campaign: 'Retry the job' on the draft that failed queues a new job", async () => {
    const tabletop = s.campaigns.tabletop;
    await go(page, "Campaigns");
    await campaignNames(page).filter({ hasText: tabletop.name }).click();
    await at(`/app/campaigns/${tabletop.id}`);
    const failed = (await campaignOf(page, tabletop.id)).latest_draft_job!;
    expect(failed.state).toBe("failed");
    await button(briefsSection(page), "Retry the job").click();
    // The row's chip, once the service has answered: the failed row's
    // own advice has the word "drafting" in it.
    await expect(versions(page).nth(0).locator("> div").first()).toHaveText(/drafting$/);
    await wrote(`POST /jobs/${failed.id}/retry`);
    const job = (await campaignOf(page, tabletop.id)).latest_draft_job!;
    expect(job.id).not.toBe(failed.id);
    expect(job).toMatchObject({ kind: "brief_draft", state: "queued", error: null });
    await expect(versions(page).nth(0)).toContainText(`job #${job.id} queued again`);
  });

  await test.step("Entities: an alias added to an actor, and a tool's kind and notes set", async () => {
    const apt = s.entities["apt29"]!;
    const tool = s.entities["psexec"]!;
    await go(page, "Entities");
    await entityRow(page, apt.name).click();
    await at(`/app/entities/actor/${apt.id}`);
    const before = await entityOf(page, "actor", apt.id);
    await expect(aliases(page)).toHaveCount(before.aliases.length);
    await aliasField(page).fill("Walk Bear");
    await addButton(page).click();
    await expect(aliasField(page)).toHaveValue("");
    await wrote(`POST /entities/actor/${apt.id}/aliases`);
    const now = await entityOf(page, "actor", apt.id);
    expect(now.aliases.find((one) => one.alias === "Walk Bear")).toMatchObject({ source: "operator" });
    await expect(aliases(page)).toHaveCount(before.aliases.length + 1);

    await kindButton(page, "Tools").click();
    await entityRow(page, tool.name).click();
    await at(`/app/entities/tool/${tool.id}`);
    await expect(entityName(page)).toHaveText(tool.name);
    await editButton(page).click();
    const edit = dialog(page, "Edit tool kind and notes");
    await edit.locator("select").selectOption("commercial");
    await edit.locator("textarea").fill("Walked through.");
    await button(edit, "Save").click();
    await expect(edit).toBeHidden();
    await wrote(`PATCH /entities/tool/${tool.id}`);
    expect(await entityOf(page, "tool", tool.id)).toMatchObject({
      tool_kind: "commercial",
      reproducibility_notes: "Walked through.",
    });
    await expect(notesSection(page).locator("p")).toHaveText("Reproducibility notes · Walked through.");
  });

  await test.step("Clusters: a cluster created, renamed, its notes saved; a report added, one moved here, one removed", async () => {
    await go(page, "Clusters");
    const before = await clustersOf(page);
    await newCluster(page).click();
    await newField(page).fill("Walk-through cluster");
    await button(newForm(page), "Create cluster").click();
    await expect(newForm(page)).toHaveCount(0);
    await wrote("POST /clusters");
    const made = (await clustersOf(page)).find((one) => one.name === "Walk-through cluster")!;
    expect(await clustersOf(page)).toHaveLength(before.length + 1);
    await at(`/app/clusters/${made.id}`);
    await expect(clusterName(page)).toHaveText("Walk-through cluster");

    await renameButton(page).click();
    const rename = dialog(page, "Rename cluster");
    await rename.getByLabel("Name", { exact: true }).fill("Walk-through cluster, renamed");
    await button(rename, "Rename").click();
    await expect(rename).toBeHidden();
    await wrote(`PATCH /clusters/${made.id}`);
    await expect(clusterName(page)).toHaveText("Walk-through cluster, renamed");
    await clusterNotes(page).fill("Made by the walk-through.");
    await saveButton(page).click();
    await expect(clusterPanel(page).locator("span[role=status]")).toHaveText("Notes saved.");
    await wrote(`PATCH /clusters/${made.id}`);

    await findField(page).fill(phishing.title.slice(0, 12));
    await findButton(page).click();
    await button(found(page).filter({ hasText: "in no cluster" }).first(), "Add").click();
    await expect(members(page)).toHaveCount(1);
    await wrote(`PUT /reports/${phishing.id}/cluster`);
    await findField(page).fill(advisory.title.slice(0, 12));
    await findField(page).press("Enter");
    const moving = found(page).filter({ hasText: `now in "${s.clusters.blizzard.name}"; adding it here moves it` });
    await button(moving, "Move here").click();
    await expect(members(page)).toHaveCount(2);
    await wrote(`PUT /reports/${advisory.id}/cluster`);
    await removeButton(page, phishing.title).click();
    await expect(members(page)).toHaveCount(1);
    await wrote(`PUT /reports/${phishing.id}/cluster`);
    const now = await clusterOf(page, made.id);
    expect(now).toMatchObject({ name: "Walk-through cluster, renamed", notes: "Made by the walk-through." });
    expect(now.members.map((one) => one.id)).toEqual([advisory.id]);
    expect((await reportOf(page, phishing.id)).cluster_id).toBeNull();
  });

  await test.step("Report: technique mapping run again from the notice of mappings to check; its job is queued", async () => {
    await go(page, "Reports");
    await page.getByRole("region", { name: "Reports" }).getByRole("link", { name: rich.title, exact: true }).click();
    await at(`/app/reports/${rich.id}`);
    const before = await reportOf(page, rich.id);
    await main(page).getByRole("button", { name: "Re-run technique mapping" }).click();
    const asking = page.getByRole("dialog", { name: "Re-run technique mapping" });
    await asking.getByRole("button", { name: "Queue mapping run" }).click();
    await expect(jobNotice(page)).toContainText("Technique mapping is queued as job #");
    await wrote(`POST /reports/${rich.id}/mappings`);
    const now = await reportOf(page, rich.id);
    expect(now.latest_job).toMatchObject({ kind: "technique_mapping", state: "queued", error: null });
    expect(now.latest_job!.id).toBeGreaterThan(before.latest_job!.id);
    expect(now.state).toBe("ready");
    await expect(jobNotice(page)).toContainText(`Technique mapping is queued as job #${now.latest_job!.id}.`);
    // Asked again, the dialog offers nothing to send and "Open the job", which opens that job.
    await choose(page, "Re-run technique mapping");
    await expect(asking.getByRole("alert")).toContainText(`Job #${now.latest_job!.id} is already queued for this report.`);
    await expect(asking.getByRole("button")).toHaveText(["Close"]);
    await asking.getByRole("alert").getByRole("link", { name: "Open the job" }).click();
    await at(`/app/jobs?job=${now.latest_job!.id}`);
    await expect(jobName(page)).toHaveText(`Job #${now.latest_job!.id} · Technique mapping`);
    await expect(jobHead(page).locator("h2 + span")).toHaveText("queued");
    await page.goBack();
    await expect(page.locator("main h1")).toHaveText(rich.title);
    await wrote();
  });

  await test.step("Report: extraction run again from the menu; its job is queued, and 'Jobs for this report' lists it", async () => {
    await main(page).getByRole("link", { name: "← Reports" }).click();
    await page.getByRole("region", { name: "Reports" }).getByRole("link", { name: advisory.title, exact: true }).click();
    await at(`/app/reports/${advisory.id}`);
    const before = await reportOf(page, advisory.id);
    await choose(page, "Re-run extraction");
    const asking = page.getByRole("dialog", { name: "Re-run extraction" });
    await asking.getByRole("button", { name: "Queue extraction" }).click();
    await expect(asking).toBeHidden();
    await wrote(`POST /reports/${advisory.id}/analyses`);
    const now = await reportOf(page, advisory.id);
    expect(now.latest_job).toMatchObject({ kind: "extraction", state: "queued", error: null });
    expect(now.latest_job!.id).toBeGreaterThan(before.latest_job!.id);
    await expect(jobNotice(page)).toContainText(`Extraction is queued as job #${now.latest_job!.id}.`);
    await choose(page, "Jobs for this report");
    await at(`/app/jobs?report=${advisory.id}&job=${now.latest_job!.id}`);
    const listed = await jobsOf(page, `report_id=${advisory.id}`);
    await expect(jobRows(page)).toHaveCount(listed.length);
    await expect(jobRow(page, now.latest_job!.id)).toHaveAttribute("aria-current", "true");
    await page.locator("main").getByRole("link", { name: "Show the jobs of every report" }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("report")).toBeNull();
    await expect(jobRows(page)).toHaveCount((await jobsOf(page)).length);
  });

  await test.step("ATT&CK releases: the remap queued, one job for each eligible report, and 'Open Jobs'", async () => {
    await go(page, "ATT&CK releases");
    expect(await remapJobsOf(page)).toEqual([]);
    await remapButton(page).click();
    const asking = dialog(page, `Remap reports to ATT&CK ${attack.current}?`);
    await asking.locator("button", { hasText: /^Queue remap$/ }).click();
    await expect(remapNotice(page)).toHaveCount(1);
    await wrote("POST /attack/remaps");
    const queued = await jobsOf(page, "kind=attack_remap&state=queued");
    expect(queued.map((job) => job.report_id)).toContain(ransomware.id);
    for (const job of queued) expect(job).toMatchObject({ attack_version: attack.current, attempts: 0, started_at: null });
    // Asked again beside the page, the service queues nothing twice.
    const again = await tell(page, "operator", "POST", "/attack/remaps");
    expect((again.json as Remap).queued).toEqual([]);
    expect(await jobsOf(page, "kind=attack_remap&state=queued")).toHaveLength(queued.length);
    // The notice is built from the service's answer: the jobs queued, and the reports left out.
    const leftOut = (again.json as Remap).busy.filter((id) => !queued.some((job) => job.report_id === id)).length;
    await expect(remapNotice(page).locator("span").first()).toHaveText(
      remapWords(
        afterRemap(null, {
          attack_version: attack.current,
          queued: queued.map((job) => ({ report_id: job.report_id!, job_id: job.id })),
          busy: Array.from({ length: leftOut }, (_, index) => index),
        }),
      ),
    );
    await expect(remapButton(page)).toHaveCount(0);
    await expect(againButton(page)).toHaveCount(leftOut > 0 ? 1 : 0);
    await remapNotice(page).getByRole("link", { name: "Open Jobs" }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/app/jobs");
    await expect(page.locator("main h1")).toHaveText("Jobs");
    await expect(jobRows(page)).toHaveCount((await jobsOf(page)).length);
  });

  await test.step("Report: deleted through its dialog; Reports no longer lists it", async () => {
    await go(page, "Reports");
    await page.getByRole("region", { name: "Reports" }).getByRole("link", { name: phishing.title, exact: true }).click();
    await at(`/app/reports/${phishing.id}`);
    await choose(page, "Delete report");
    const asking = page.getByRole("dialog", { name: "Delete this report?" });
    await asking.getByRole("button", { name: "Delete report" }).click();
    await expect(page).toHaveURL(/\/app\/reports$/);
    await wrote(`DELETE /reports/${phishing.id}`);
    await expect(page.getByRole("link", { name: rich.title, exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: phishing.title, exact: true })).toHaveCount(0);
    const gone = await send(page, { key: await tabKey(page) }, "GET", `/reports/${phishing.id}`);
    expect(gone.status()).toBe(404);
  });

  // Every job the walk queued is still queued and was never started:
  // nothing works on the test stack. They are the eleven the steps above
  // name and the remap's.
  const made = (await jobsOf(page)).filter((job) => !seededJobs.has(job.id));
  const remaps = made.filter((job) => job.kind === "attack_remap");
  expect(remaps.length).toBeGreaterThan(0);
  expect(made.map((job) => job.kind).filter((kind) => kind !== "attack_remap").sort()).toEqual(
    [
      "ingest", // the failed report, retried in the queue
      "ingest", // the cancelled job, retried on Jobs
      "ingest", // the report added from a link
      "ingest", // the report added from a file
      "figure_capture", // the text confirmed
      "figure_enrichment", // the selection confirmed
      "attack_import",
      "brief_draft", // the brief drafted
      "brief_draft", // the failed draft, retried
      "technique_mapping",
      "extraction",
    ].sort(),
  );
  for (const job of made) expect(job).toMatchObject({ state: "queued", attempts: 0, started_at: null });
  expect((await jobsOf(page, "state=running")).map((job) => job.id)).toEqual(running);
});
