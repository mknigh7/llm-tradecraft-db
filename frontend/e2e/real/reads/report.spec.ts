// A report's page against the service itself, on the seeded test database:
// what the page shows is compared with what was seeded and with the
// service's own answer to the same request, with a key of each role. The
// page writes nothing. No worker runs on the test stack: a queued job stays
// queued, and the page is seen to follow it.
import type { Page } from "@playwright/test";
import type { components } from "../../../src/api/schema";
import { withoutNumbers, numberedLines } from "../../../src/report/text";
import {
  checkNotice,
  citeLabel,
  mappingNote,
  metaLine,
  recordExtraction,
  techniqueStatus,
  whyFlagged,
} from "../../../src/report/words";
import { expect, test } from "../../fixtures";
import { ask, fromPage, manifest, send, withKey } from "../stack";

type Schemas = components["schemas"];
type Report = Schemas["ReportDetail"];
type Evidence = Schemas["EvidenceOut"];
type Text = Schemas["TextOut"];
type Technique = Schemas["TechniqueOut"];
type TechniqueReport = Schemas["TechniqueReport"];
type Procedure = Schemas["ProcedureOut"];
type Figure = Schemas["FigureDetail"];
type Cluster = Schemas["ClusterOut"];

type Seeded = {
  attack: { current: string; older: string };
  reports: Record<string, { id: number; title: string; state: string; latest_job?: { id: number; kind: string; state: string } }>;
  report_notes: Record<string, { publisher?: string; cluster_id?: number; duplicate_of?: number; tags?: string[]; actors?: string[]; quality_override?: number; actor_linked_by_operator?: string }>;
  behaviors: Record<string, Record<string, number>> & { with_figure_citation: number; with_procedure: number; statement_has_markup: number };
  mappings: { flagged: Record<string, { id: number; attack_id: string; behavior_id: number }>; remapped_clean: { id: number; attack_id: string; behavior_id: number } };
  clusters: Record<string, { id: number; name: string; members: number[] }>;
  campaigns: Record<string, { id: number; name: string; reports?: number[] }>;
  markup: { html: string };
  search: { queries: Record<string, { report_id: number; words: string }> };
};
const seeded = () => manifest<Seeded>();

const main = (page: Page) => page.locator("main");
const cards = (page: Page) => page.locator('section[aria-label="Behaviors"] > button');
const panel = (page: Page) => page.getByRole("dialog", { name: /^Behavior B\d+ · / });
const details = (page: Page) => page.getByRole("dialog", { name: "Report details" });
const jobNotice = (page: Page) => main(page).getByRole("status").filter({ hasText: "as job #" });
const menuButton = (page: Page) => page.getByRole("button", { name: "More actions" });

for (const role of ["reader", "submitter", "operator"] as const) {
  test(`a ${role} reads the seeded report: its header, its tabs and its behaviors are the service's`, async ({
    page,
  }) => {
    const { reports, attack } = seeded();
    const rich = reports["rich"]!;
    await withKey(page, role);
    await page.goto(`/app/reports/${rich.id}`);
    const report = await ask<Report>(page, role, `/reports/${rich.id}`);
    const evidence = await ask<Evidence>(page, role, `/reports/${rich.id}/evidence`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(rich.title);
    await expect(main(page).locator("h1 + p")).toHaveText(metaLine(report));
    await expect(main(page).getByText("ready", { exact: true })).toBeVisible();
    await expect(main(page).getByText(`quality ${report.quality!.toFixed(2)}`, { exact: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Report sections" }).getByRole("link")).toHaveText([
      `Behaviors ${report.summary!.behaviors}`,
      "Full text",
      `Figures ${report.summary!.figures}`,
    ]);
    // Its newest job succeeded: nothing is said of it, and it is not followed.
    expect(report.latest_job!.state).toBe("succeeded");
    await expect(jobNotice(page)).toHaveCount(0);

    // The behaviors, in the service's order, each with its techniques.
    await expect(cards(page)).toHaveCount(evidence.behaviors.length);
    expect(evidence.behaviors.length).toBe(report.summary!.behaviors);
    for (const [index, behavior] of evidence.behaviors.entries()) {
      const card = cards(page).nth(index);
      await expect(card.locator("> span").first()).toHaveText(behavior.statement);
      await expect(card.locator("> span").last().locator("> span").filter({ hasText: /^T\d/ })).toHaveText(
        behavior.mappings.map((mapping) => mapping.attack_id),
      );
      await expect(card.getByText(behavior.verified ? "verified" : "not verified", { exact: true })).toBeVisible();
      await expect(card.getByText("check mapping", { exact: true })).toHaveCount(
        behavior.mappings.some((mapping) => mapping.needs_review) ? 1 : 0,
      );
    }
    await expect(main(page).locator("section > p")).toHaveText(
      `Showing ${evidence.behaviors.length} of ${evidence.behaviors.length} behaviors, in report order`,
    );
    await expect(main(page).locator("p").filter({ hasText: evidence.notice })).toBeVisible();
    // The seeded remap flagged a mapping of every reason: the notice counts them.
    const check = checkNotice(evidence, attack.current)!;
    expect(check.text).toMatch(/^5 mappings need a check\. The remap to ATT&CK 20\.1 /);
    await expect(page.locator("main > [role=status]").filter({ hasText: "need a check" }).locator("span")).toHaveText(
      check.text,
    );
    await expect(page.getByRole("group", { name: "Filter behaviors" }).getByRole("button")).toHaveText([
      "All",
      "Not verified",
      "Inferred",
      "Mapping to check",
    ]);
    // What an operator's key is needed for is offered to an operator only.
    await menuButton(page).click();
    await expect(page.getByRole("menuitem")).toHaveText(
      role === "operator"
        ? [
            "Copy enriched Markdown",
            // What changes the report is the operator's as well.
            "Edit metadata",
            "Download original",
            "Jobs for this report",
            "Re-run technique mapping",
            "Re-run extraction",
            "Delete report",
          ]
        : ["Copy enriched Markdown"],
    );
  });
}

for (const role of ["reader", "submitter", "operator"] as const) {
  test(`what changes the report is offered to an operator, and a ${role} ${role === "operator" ? "sees it" : "does not see it"}`, async ({
    page,
  }) => {
    const { reports, mappings } = seeded();
    const rich = reports["rich"]!;
    const flagged = mappings.flagged["deprecated"]!;
    const operator = role === "operator";
    const count = operator ? 1 : 0;
    const written: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET") written.push(`${request.method()} ${new URL(request.url()).pathname}`);
    });
    await withKey(page, role);
    await page.goto(`/app/reports/${rich.id}`);
    await expect(cards(page).first()).toBeVisible();
    // The header's primary button, and the re-run in the notice of mappings to check.
    await expect(main(page).getByRole("button", { name: /^Campaigns · \d+$/ })).toHaveCount(count);
    await expect(main(page).getByRole("link", { name: "Show them" })).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Re-run technique mapping" })).toHaveCount(count);

    // The details panel: for the others the cross alone.
    await page.getByRole("button", { name: "Report details" }).click();
    const drawer = details(page);
    await expect(drawer.getByText(/^Cluster:/)).toBeVisible();
    if (operator) {
      await expect(drawer.getByRole("button")).toHaveText([
        "",
        "Override score",
        "Re-run technique mapping",
        "Change campaign links",
        "Change cluster",
        "Remove",
        "Remove",
        "Add tag",
      ]);
    } else {
      await expect(drawer.getByRole("button")).toHaveText([""]);
    }
    await page.keyboard.press("Escape");

    // A behavior with a flagged mapping: why it is flagged is said to all;
    // the box's buttons and the mark are the operator's.
    await page.goto(`/app/reports/${rich.id}?behavior=${flagged.behavior_id}`);
    const behavior = panel(page);
    await expect(behavior.getByRole("note")).toHaveCount(1);
    await expect(behavior.getByRole("note").getByRole("button")).toHaveText(
      operator ? ["Mark as checked", "Re-run technique mapping"] : [],
    );
    await expect(behavior.locator("> div").last().getByRole("button")).toHaveText(
      operator ? ["Mark verified", "Link procedure", "↑", "↓"] : ["Procedures", "↑", "↓"],
    );
    // The procedures: listed for all, linked and created by the operator.
    await behavior.getByRole("button", { name: operator ? "Link procedure" : "Procedures" }).click();
    const procedures = page.getByRole("dialog", { name: /^Procedures for behavior B\d+$/ });
    await expect(procedures.getByRole("button", { name: "Done" })).toBeVisible();
    await expect(procedures.locator("form")).toHaveCount(count);
    await expect(procedures.getByRole("button", { name: "Create and link" })).toHaveCount(count);
    // Nothing was written by looking.
    expect(written).toEqual([]);
  });
}

test("a behavior's panel: its lines, its figure, its technique and its procedures are the service's", async ({
  page,
}) => {
  const { reports, behaviors, mappings, attack } = seeded();
  const id = reports["rich"]!.id;
  await withKey(page, "reader");
  await page.goto(`/app/reports/${id}?behavior=${behaviors.with_figure_citation}`);
  const evidence = await ask<Evidence>(page, "reader", `/reports/${id}/evidence`);
  const behavior = evidence.behaviors.find((one) => one.id === behaviors.with_figure_citation)!;
  const drawer = panel(page);
  await expect(drawer).toHaveAccessibleName(
    `Behavior B${behavior.ordinal} · ${behavior.classification === "inferred" ? "inferred" : "report-supported"}`,
  );
  await expect(drawer.locator("p").first()).toHaveText(behavior.statement);
  await expect(drawer.getByRole("heading", { level: 2 }).last()).toHaveText(
    `Source text · ${citeLabel(behavior.sources)}`,
  );

  // The cited lines with one around them: what the service serves for each range.
  const cited = behavior.sources.filter((source) => source.start_line !== null);
  expect(cited.length).toBeGreaterThan(0);
  const lines = [];
  for (const source of cited) {
    const range = `${Math.max(1, source.start_line! - 1)}-${source.end_line! + 1}`;
    const text = await ask<Text>(page, "reader", `/reports/${id}/source?lines=${range}`);
    lines.push(...numberedLines(text.text));
  }
  expect(lines.length).toBeGreaterThan(2);
  const rows = drawer.locator("div").filter({ has: page.locator("> span + span") }).filter({ hasNot: page.locator("div") });
  await expect(rows.locator("span:first-child")).toHaveText(lines.map((line) => String(line.n)));
  for (const line of lines.filter((one) => one.text.trim() !== "").slice(0, 4)) {
    await expect(drawer.getByText(line.text, { exact: true }).first()).toBeVisible();
  }
  await expect(drawer.getByRole("link", { name: /in full text$/ })).toHaveCount(cited.length);
  await expect(drawer.getByRole("link", { name: /in full text$/ }).first()).toHaveAttribute(
    "href",
    `/app/reports/${id}/text?lines=${cited[0]!.start_line}-${cited[0]!.end_line}`,
  );

  // The figure it cites.
  const ordinal = behavior.sources.find((source) => source.figure_ordinal !== null)!.figure_ordinal!;
  const figure = await ask<Figure>(page, "reader", `/reports/${id}/figures/${ordinal}`);
  await expect(drawer.getByRole("link", { name: `Open figure F${ordinal}` })).toHaveAttribute(
    "href",
    `/app/reports/${id}/figures?figure=${ordinal}`,
  );
  await expect(drawer.locator("figcaption")).toHaveText(
    `F${ordinal} · cited figure${figure.description ?? figure.caption}`,
  );

  // A technique the remap carried over cleanly: no note, and the release's own account of it.
  const clean = behavior.mappings.find((mapping) => mapping.id === mappings.remapped_clean.id)!;
  expect(mappingNote(clean, attack.current)).toEqual({ text: "", check: false });
  await drawer.getByRole("button", { name: `About ${clean.attack_id} ${clean.name}` }).click();
  const dialog = page.getByRole("dialog", { name: clean.name, exact: true });
  const technique = await ask<Technique>(
    page,
    "reader",
    `/techniques/${clean.attack_id}?version=${clean.attack_version}`,
  );
  await expect(dialog.locator("dd")).toHaveText([
    `ATT&CK ${clean.attack_version}, as this mapping records it`,
    technique.tactics.length > 0 ? technique.tactics.join(", ") : "none listed",
    technique.platforms.length > 0 ? technique.platforms.join(", ") : "none listed",
    techniqueStatus(technique, false).text,
  ]);
  if (technique.description !== null) await expect(dialog).toContainText(technique.description);
  const mapped = await ask<TechniqueReport[]>(page, "reader", `/techniques/${clean.attack_id}/reports?limit=11`);
  expect(mapped.map((one) => one.id)).toContain(id);
  await expect(dialog.getByRole("link")).toHaveCount(mapped.length);
  await expect(dialog.getByRole("link").filter({ hasText: "this report" })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // Its procedures: the ones of its techniques, the linked one marked.
  expect(behavior.id).toBe(behaviors.with_procedure);
  expect(behavior.procedures.length).toBeGreaterThan(0);
  await expect(drawer).toContainText(
    `Procedures: ${behavior.procedures.map((procedure) => procedure.name).join(", ")}`,
  );
  await drawer.getByRole("button", { name: "Procedures" }).click();
  const procedures = page.getByRole("dialog", { name: `Procedures for behavior B${behavior.ordinal}` });
  const listed: Procedure[] = [];
  for (const attackId of [...new Set(behavior.mappings.map((mapping) => mapping.attack_id))]) {
    listed.push(...(await ask<Procedure[]>(page, "reader", `/procedures?technique=${attackId}&limit=200`)));
  }
  const linked = new Set(behavior.procedures.map((procedure) => procedure.id));
  const known = new Set(listed.map((procedure) => procedure.id));
  const all = [...behavior.procedures.filter((procedure) => !known.has(procedure.id)), ...listed];
  await expect(procedures.getByRole("listitem")).toHaveCount(all.length);
  for (const procedure of all) {
    const row = procedures.getByRole("listitem").filter({ hasText: procedure.name });
    await expect(row).toContainText(procedure.technique_attack_id);
    if (linked.has(procedure.id)) await expect(row).toContainText("· linked");
    else await expect(row).not.toContainText("linked");
  }
});

test("the flagged mappings of every reason, and of none: each note and each explanation", async ({
  page,
}) => {
  const { reports, mappings, attack } = seeded();
  const id = reports["rich"]!.id;
  await withKey(page, "submitter");
  const evidence = await ask<Evidence>(page, "submitter", `/reports/${id}/evidence`);
  const seen = new Set<string>();
  for (const [reason, flagged] of Object.entries(mappings.flagged)) {
    const behavior = evidence.behaviors.find((one) => one.id === flagged.behavior_id)!;
    const mapping = behavior.mappings.find((one) => one.id === flagged.id)!;
    expect(mapping.needs_review).toBe(true);
    expect(mapping.review_reason).toBe(reason === "none" ? null : reason);
    await page.goto(`/app/reports/${id}?behavior=${behavior.id}`);
    const drawer = panel(page);
    const note = mappingNote(mapping, attack.current);
    seen.add(note.text);
    const row = drawer.locator("div").filter({ has: page.locator(`> button[aria-label="About ${mapping.attack_id} ${mapping.name}"]`) });
    await expect(row.locator("> span")).toHaveText(note.text);
    await expect(drawer.getByRole("note").filter({ hasText: whyFlagged(mapping, attack.current) })).toHaveCount(1);

    // The technique, in the release the mapping is on.
    await row.getByRole("button").click();
    const dialog = page.getByRole("dialog", { name: mapping.name, exact: true });
    const technique = await ask<Technique>(
      page,
      "submitter",
      `/techniques/${mapping.attack_id}?version=${mapping.attack_version}`,
    );
    await expect(dialog.locator("dd").first()).toHaveText(
      `ATT&CK ${mapping.attack_version}, as this mapping records it`,
    );
    const status = techniqueStatus(technique, mapping.review_reason === "left_behind");
    await expect(dialog.locator("dd").last()).toHaveText(status.text);
    if (reason === "left_behind") {
      expect(mapping.attack_version).toBe(attack.older);
      expect(status.text).toBe(`not in the current release · shown from ${attack.older}`);
    }
    if (reason === "revoked") expect(status.text).toMatch(/^revoked in this release/);
    if (reason === "deprecated") expect(status.text).toBe("deprecated in this release");
  }
  // Five different notes: one for each reason, and the one for no reason.
  expect(seen.size).toBe(5);
  const merged = [...seen].find((note) => note.startsWith("merged from "))!;
  expect(merged).toMatch(/^merged from T\d{4}(\.\d{3})? and another mapping · check$/);
  expect([...seen].filter((note) => note !== merged).sort()).toEqual(
    [
      `not in ${attack.current} · still on ${attack.older} · check`,
      "flagged by the remap · check",
      `deprecated in ${attack.current} · check`,
      `revoked in ${attack.current} · check`,
    ].sort(),
  );

  // "Show them" leaves the behaviors with a flagged mapping.
  await page.goto(`/app/reports/${id}`);
  await page.locator("main > [role=status]").getByRole("link", { name: "Show them" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${id}\\?show=check$`));
  await expect(cards(page)).toHaveCount(
    evidence.behaviors.filter((behavior) => behavior.mappings.some((mapping) => mapping.needs_review)).length,
  );
});

test("the details panel is the seeded report's: cluster, tags, campaigns, duplicate, record", async ({
  page,
}) => {
  const { reports, report_notes, clusters, campaigns, attack } = seeded();
  const rich = reports["rich"]!;
  const notes = report_notes["rich"]!;
  await withKey(page, "reader");
  await page.goto(`/app/reports/${rich.id}`);
  await page.getByRole("button", { name: "Report details" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${rich.id}\\?panel=details$`));
  const drawer = details(page);
  const report = await ask<Report>(page, "reader", `/reports/${rich.id}`);
  const evidence = await ask<Evidence>(page, "reader", `/reports/${rich.id}/evidence`);
  const listed = await ask<Cluster[]>(page, "reader", "/clusters?limit=200");
  await expect(drawer.getByText(report.quality!.toFixed(2), { exact: true })).toBeVisible();
  await expect(drawer).toContainText("Computed score. No override.");
  for (const actor of notes.actors!) await expect(drawer).toContainText(`actor · ${actor}`);
  // The names that wait are counted; a reader has no way to the queue.
  const unresolved = evidence.mentions.filter((mention) => mention.status === "unresolved").length;
  expect(unresolved).toBeGreaterThan(0);
  await expect(drawer).toContainText(unresolved === 1 ? "1 mention unresolved" : `${unresolved} mentions unresolved`);
  await expect(drawer.getByRole("link", { name: /unresolved/ })).toHaveCount(0);
  // The mappings are on both releases since the remap left one behind.
  await expect(drawer.getByRole("heading", { level: 2 }).nth(2)).toHaveText(
    `Techniques · ATT&CK ${attack.older} and ${attack.current}`,
  );
  await expect(drawer).toContainText(
    `Carried over from ${attack.older} by a remap, without a model. 5 mappings need a check.`,
  );
  // Curation.
  const linked = Object.values(campaigns).filter((campaign) => campaign.reports?.includes(rich.id));
  expect(linked.length).toBeGreaterThan(0);
  await expect(drawer).toContainText(linked.length === 1 ? "Linked to 1 campaign" : `Linked to ${linked.length} campaigns`);
  for (const campaign of linked) {
    await expect(drawer.getByRole("link", { name: campaign.name })).toHaveAttribute(
      "href",
      `/app/campaigns/${campaign.id}`,
    );
  }
  const cluster = Object.values(clusters).find((one) => one.id === notes.cluster_id)!;
  const members = listed.find((one) => one.id === cluster.id)!.reports;
  expect(members).toBe(cluster.members.length);
  await expect(drawer.getByText(/^Cluster:/)).toHaveText(
    `Cluster: ${cluster.name} (${members} ${members === 1 ? "report" : "reports"})`,
  );
  await expect(drawer.getByRole("link", { name: cluster.name })).toHaveAttribute("href", `/app/clusters/${cluster.id}`);
  for (const tag of notes.tags!) await expect(drawer.getByText(tag, { exact: true })).toBeVisible();
  // The record, and the report with the same content.
  await expect(drawer).toContainText(`report ${rich.id} · confirmed `);
  await expect(drawer).toContainText(`${report.line_count} lines`);
  await expect(drawer).toContainText(recordExtraction(evidence, attack.current));
  const twin = reports["duplicate"]!;
  expect(notes.duplicate_of).toBe(twin.id);
  await expect(drawer).toContainText(`same content as report ${twin.id}, "${twin.title}"`);

  // The duplicate opens as its own page: nothing of this report under its title.
  await drawer.getByRole("link", { name: `report ${twin.id}` }).click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${twin.id}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(twin.title);
  await expect(main(page).getByText("awaiting review", { exact: true })).toBeVisible();
  await expect(main(page).getByText("No evidence yet")).toBeVisible();
  await expect(main(page).getByText("The converted text waits to be confirmed.", { exact: false })).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  // A reader is not sent to the review page.
  await expect(main(page).getByRole("link", { name: "Confirm the text" })).toHaveCount(0);
  await page.getByRole("button", { name: "Report details" }).click();
  await expect(details(page)).toContainText(`same content as report ${rich.id}, "${rich.title}"`);
  await expect(details(page)).toContainText("Not in a cluster");
});

test("a report whose mappings are all on the older release, with an override and an actor linked by hand", async ({
  page,
}) => {
  const { reports, report_notes, attack } = seeded();
  const ransomware = reports["ransomware"]!;
  const notes = report_notes["ransomware"]!;
  await withKey(page, "operator");
  await page.goto(`/app/reports/${ransomware.id}?panel=details`);
  const drawer = details(page);
  const report = await ask<Report>(page, "operator", `/reports/${ransomware.id}`);
  expect(report.quality_override).toBe(notes.quality_override);
  await expect(drawer.getByText(notes.quality_override!.toFixed(2), { exact: true })).toBeVisible();
  await expect(drawer).toContainText(
    `Overridden to ${notes.quality_override!.toFixed(2)}. The computed score is ${report.quality_score!.toFixed(2)}.`,
  );
  await expect(drawer).toContainText(`actor · ${notes.actor_linked_by_operator}`);
  await expect(drawer.getByRole("heading", { level: 2 }).nth(2)).toHaveText(`Techniques · ATT&CK ${attack.older}`);
  await expect(drawer).toContainText(
    `ATT&CK ${attack.current} is the current release. These mappings were made against ${attack.older}.`,
  );
  await page.keyboard.press("Escape");
  // No remap touched them: nothing to check, and no fourth filter.
  await expect(page.locator("main > [role=status]")).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Filter behaviors" }).getByRole("button")).toHaveText([
    "All",
    "Not verified",
    "Inferred",
  ]);
});

const STATES: [string, string, string][] = [
  ["ingesting", "ingesting", "The report is being fetched and converted."],
  ["review", "awaiting review", "The converted text waits to be confirmed. The evidence is extracted after that."],
  ["capturing", "capturing figures", "The figures of the report are being captured."],
  ["selection", "figure selection", "The figures wait to be selected. The evidence is extracted after that."],
  ["enriching", "enriching", "The evidence is being extracted."],
  ["failed", "failed", "A stage failed before any evidence was published."],
];

for (const [name, chip, waits] of STATES) {
  test(`the seeded report that is ${chip}: its state, what it waits for, and its newest job`, async ({
    page,
  }) => {
    const { reports } = seeded();
    const one = reports[name]!;
    // The page follows a job that is under way: its clock is stopped.
    await page.clock.install({ time: new Date("2026-11-13T10:00:00Z") });
    await page.clock.pauseAt(new Date("2026-11-13T10:00:01Z"));
    await withKey(page, "operator");
    await page.goto(`/app/reports/${one.id}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(one.title);
    const report = await ask<Report>(page, "operator", `/reports/${one.id}`);
    expect(report.state).toBe(one.state);
    expect(report.active_extraction_id).toBeNull();
    await expect(main(page).getByText(chip, { exact: true })).toBeVisible();
    await expect(main(page).getByText("No evidence yet", { exact: true })).toBeVisible();
    await expect(main(page).getByText(waits, { exact: true })).toBeVisible();
    await expect(cards(page)).toHaveCount(0);

    const job = report.latest_job!;
    if (job.state === "succeeded") {
      await expect(jobNotice(page)).toHaveCount(0);
    } else {
      await expect(jobNotice(page)).toContainText(`as job #${job.id}.`);
      await expect(jobNotice(page)).toContainText(
        job.state === "running"
          ? "is running"
          : job.state === "failed"
            ? "failed"
            : job.error
              ? "is waiting to be tried again"
              : "is queued",
      );
      // The job's own error is shown as it is.
      if (job.error) await expect(jobNotice(page)).toContainText(job.error);
      await expect(jobNotice(page).getByRole("link", { name: "Open the job" })).toHaveAttribute(
        "href",
        `/app/jobs?job=${job.id}`,
      );
    }
    // An operator is shown the way to the review page of a report that waits on one.
    const review = main(page).getByRole("link", { name: /^(Confirm the text|Select the figures)$/ });
    if (name === "review") await expect(review).toHaveAttribute("href", `/app/review/${one.id}/text`);
    else if (name === "selection") await expect(review).toHaveAttribute("href", `/app/review/${one.id}/figures`);
    else await expect(review).toHaveCount(0);
  });
}

test("a report with a queued job is followed every 5 seconds, and the job stays queued", async ({
  page,
}) => {
  const { reports } = seeded();
  const one = reports["ingesting"]!;
  expect(one.latest_job!.state).toBe("queued");
  await page.clock.install({ time: new Date("2026-11-13T10:00:00Z") });
  await page.clock.pauseAt(new Date("2026-11-13T10:00:01Z"));
  const asked: string[] = [];
  let answered = 0;
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/reports/")) asked.push(url.pathname + url.search);
  });
  page.on("response", (response) => {
    if (new URL(response.url()).pathname.startsWith("/reports/")) answered += 1;
  });
  await withKey(page, "reader");
  await page.goto(`/app/reports/${one.id}`);
  await expect(jobNotice(page)).toHaveText(`Ingestion is queued as job #${one.latest_job!.id}.`);
  // The report alone is asked for: it has no evidence to read.
  expect(asked).toEqual([`/reports/${one.id}`]);
  await page.clock.runFor(4999);
  expect(asked).toHaveLength(1);
  await page.clock.runFor(1);
  await expect.poll(() => asked.length).toBe(2);
  // And again, five seconds after its answer was taken in.
  await expect.poll(() => answered).toBe(2);
  await expect(async () => {
    await page.clock.runFor(5000);
    expect(asked.length).toBeGreaterThanOrEqual(3);
  }).toPass();
  expect(new Set(asked)).toEqual(new Set([`/reports/${one.id}`]));
  // No worker takes the job: the report is as it was.
  await expect(jobNotice(page)).toHaveText(`Ingestion is queued as job #${one.latest_job!.id}.`);
  const again = await ask<Report>(page, "reader", `/reports/${one.id}`);
  expect(again.latest_job).toMatchObject({ id: one.latest_job!.id, state: "queued" });
});

test("a ready report whose re-run failed or was cancelled says so over evidence that is unchanged", async ({
  page,
}) => {
  const { reports, markup, behaviors } = seeded();
  await withKey(page, "operator");
  const advisory = reports["advisory"]!;
  await page.goto(`/app/reports/${advisory.id}`);
  const failed = await ask<Report>(page, "operator", `/reports/${advisory.id}`);
  expect(failed.latest_job).toMatchObject({ kind: "extraction", state: "failed" });
  await expect(jobNotice(page)).toContainText(
    `Extraction failed as job #${failed.latest_job!.id}. What is shown here is unchanged.`,
  );
  if (failed.latest_job!.error) await expect(jobNotice(page)).toContainText(failed.latest_job!.error);
  await expect(cards(page)).toHaveCount(failed.summary!.behaviors);

  // The report whose title has markup: it is text, and so is the statement that has it.
  const phishing = reports["phishing"]!;
  expect(phishing.title).toContain(markup.html);
  await page.goto(`/app/reports/${phishing.id}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(phishing.title);
  const cancelled = await ask<Report>(page, "operator", `/reports/${phishing.id}`);
  expect(cancelled.latest_job).toMatchObject({ kind: "technique_mapping", state: "cancelled" });
  await expect(jobNotice(page)).toContainText(
    `Technique mapping was cancelled as job #${cancelled.latest_job!.id}. What is shown here is unchanged.`,
  );
  const evidence = await ask<Evidence>(page, "operator", `/reports/${phishing.id}/evidence`);
  const marked = evidence.behaviors.find((behavior) => behavior.id === behaviors.statement_has_markup)!;
  await expect(cards(page).filter({ hasText: marked.statement })).toHaveCount(1);
  await expect(page.locator("main img")).toHaveCount(0);
  // Made against the current release: nothing to check.
  await expect(page.locator("main > [role=status]").filter({ hasText: "need a check" })).toHaveCount(0);
});

test("a report that was deleted is the whole page, in the service's words", async ({ page }) => {
  const { reports } = seeded();
  const gone = reports["deleted"]!;
  await withKey(page, "reader");
  await page.goto(`/app/reports/${gone.id}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Report ${gone.id} was not found`);
  const answer = await fromPage(page, "GET", `/reports/${gone.id}`);
  expect(answer.status).toBe(404);
  const message = (answer.json as { error: { message: string } }).error.message;
  await expect(main(page)).toContainText(message);
  await expect(page.getByRole("navigation", { name: "Report sections" })).toHaveCount(0);
  await main(page).getByRole("link", { name: "All reports" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  // Its other tabs say the same.
  await page.goto(`/app/reports/${gone.id}/text`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Report ${gone.id} was not found`);
});

test("'Copy enriched Markdown' copies the service's enriched text without its line numbers", async ({
  page,
  browserName,
}) => {
  const { reports } = seeded();
  const id = reports["rich"]!.id;
  // Chromium and Edge need the permission a person's browser gives the tab in front.
  if (browserName === "chromium") {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  }
  await page.addInitScript(() => {
    const copied: string[] = [];
    (window as unknown as { __copied: string[] }).__copied = copied;
    const real = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = async (text: string) => {
      copied.push(text);
      return real(text);
    };
  });
  await withKey(page, "reader");
  await page.goto(`/app/reports/${id}`);
  await expect(cards(page).first()).toBeVisible();
  await menuButton(page).click();
  await page.getByRole("menuitem", { name: "Copy enriched Markdown" }).click();
  await expect(main(page).getByRole("status").filter({ hasText: "copied" })).toHaveText(
    "Enriched Markdown copied.",
  );
  const enriched = await ask<Text>(page, "reader", `/reports/${id}/enriched`);
  const expected = withoutNumbers(enriched.text);
  // The service's text has a number on every line and a block for a described figure.
  expect(enriched.text).toMatch(/^L000001: /);
  expect(enriched.text).toContain("<<< figure F");
  expect(expected).not.toMatch(/^L\d{6}: /m);
  expect(expected).toContain("<<< figure F");
  expect(expected.split("\n").length).toBe(enriched.text.split("\n").length);
  const copied = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  expect(copied).toEqual([expected]);
  if (browserName === "chromium") {
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(expected);
  }

  // A report whose text is not confirmed yet: the service's refusal, beside the menu.
  const draft = reports["review"]!;
  await page.goto(`/app/reports/${draft.id}`);
  await expect(main(page).getByText("No evidence yet")).toBeVisible();
  await menuButton(page).click();
  await page.getByRole("menuitem", { name: "Copy enriched Markdown" }).click();
  const refused = await fromPage(page, "GET", `/reports/${draft.id}/enriched`);
  expect(refused.status).toBe(409);
  await expect(main(page).getByRole("alert")).toHaveText(
    (refused.json as { error: { message: string } }).error.message,
  );
});

test("'Download original' saves the file the service stored, under the service's name for it", async ({
  page,
}) => {
  const { reports } = seeded();
  const id = reports["rich"]!.id;
  await withKey(page, "operator");
  await page.goto(`/app/reports/${id}`);
  await expect(cards(page).first()).toBeVisible();
  await menuButton(page).click();
  const saving = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: /^Download original/ }).click();
  const download = await saving;
  expect(download.url()).toMatch(/^blob:/);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  const saved = Buffer.concat(chunks);

  // The service's own answer to the same request, with the operator's key.
  const answer = await send(page, "operator", "GET", `/reports/${id}/original`);
  expect(answer.status()).toBe(200);
  expect(answer.headers()["content-type"]).toBe("application/octet-stream");
  const body = await answer.body();
  expect(body.length).toBeGreaterThan(0);
  expect(saved.equals(body)).toBe(true);
  const named = /filename="([^"]+)"/.exec(answer.headers()["content-disposition"] ?? "")![1]!;
  expect(named).toMatch(new RegExp(`^report-${id}-`));
  expect(download.suggestedFilename()).toBe(named);
  await expect(main(page).getByRole("status").filter({ hasText: "saved" })).toHaveText(
    `The original file was saved as ${named}.`,
  );

  // The route is the operator's: the service refuses a reader, and the page offers a reader no such item.
  const reader = await send(page, "reader", "GET", `/reports/${id}/original`);
  expect(reader.status()).toBe(403);
});

test("from a search and from Reports: the links open the report, and the behavior a passage names", async ({
  page,
}) => {
  const { reports, search } = seeded();
  const rich = reports["rich"]!;
  const query = search.queries["rich"]!;
  await withKey(page, "reader");
  const address = `/app/search?${new URLSearchParams({ q: query.words })}`;
  await page.goto(address);
  const hit = page.getByRole("region", { name: "Matching reports" }).getByRole("article").first();
  await expect(hit.locator("> div:first-child a")).toHaveText(rich.title);
  // A behavior's number: the report's evidence with that behavior's panel open.
  const number = hit.getByRole("listitem").getByRole("link", { name: /^B\d+$/ }).first();
  const label = (await number.textContent())!;
  const href = (await number.getAttribute("href"))!;
  const behaviorId = Number(new URL(href, "http://x").searchParams.get("behavior"));
  await number.click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${rich.id}\\?behavior=${behaviorId}$`));
  const evidence = await ask<Evidence>(page, "reader", `/reports/${rich.id}/evidence`);
  const behavior = evidence.behaviors.find((one) => one.id === behaviorId)!;
  expect(`B${behavior.ordinal}`).toBe(label);
  await expect(panel(page).locator("p").first()).toHaveText(behavior.statement);
  await expect(page.locator('section[aria-label="Behaviors"] > button[aria-expanded="true"]')).toContainText(
    behavior.statement,
  );
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
  // The way back is that search.
  const back = main(page).getByRole("link", { name: "← Back to results" });
  await expect(back).toHaveAttribute("href", address);
  await back.click();
  await expect(page).toHaveURL(new RegExp(`/app/search\\?q=`));

  // The hit's title opens the report.
  await hit.locator("> div:first-child a").click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${rich.id}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(rich.title);
  await expect(cards(page)).toHaveCount(evidence.behaviors.length);

  // From Reports: a row's title; the way back is Reports.
  await page.goto("/app/reports");
  await page.getByRole("link", { name: rich.title, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${rich.id}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(rich.title);
  await expect(main(page).getByRole("link", { name: "← Reports" })).toHaveAttribute("href", "/app/reports");
});
