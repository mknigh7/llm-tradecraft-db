// The words and rules of Jobs: what the address holds and the request
// built from it, the times in UTC, a job's failure, its row, its facts,
// what can be done with it, and what an import stored.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  actions,
  cancelEffect,
  EVERY_KIND,
  facts,
  failure,
  FILTER_LABEL,
  FILTERS,
  isStale,
  jobAddress,
  KIND,
  KINDS,
  listAddress,
  listedCount,
  listKey,
  listLabel,
  listQuery,
  namesSignature,
  newerJob,
  noRows,
  readOpen,
  reportName,
  reportNote,
  rowAbout,
  rowWhen,
  splitError,
  stored,
  utcMinute,
  utcSecond,
  utcTime,
  writeOpen,
  type Job,
  type Names,
  type OfReport,
  type Summary,
} from "./words";

const spec = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "..", "openapi.json"), "utf8"),
) as { components: { schemas: Record<string, { enum?: string[] }> } };
const members = (name: string) => spec.components.schemas[name]!.enum!;

const job = (more: Partial<Job> = {}): Job => ({
  id: 431,
  kind: "extraction",
  state: "running",
  report_id: 61,
  campaign_id: null,
  attack_version: null,
  import_summary: null,
  feed_item_id: null,
  attempts: 1,
  error: null,
  created_at: "2026-11-11T14:36:02Z",
  run_after: "2026-11-11T14:36:02Z",
  started_at: "2026-11-11T14:36:04Z",
  heartbeat_at: "2026-11-11T14:39:49Z",
  finished_at: null,
  ...more,
});

const NOW = Date.parse("2026-11-11T14:40:00Z");
const NAMES: Names = {
  reports: new Map<number, string | null>([
    [61, "Phishing kit"],
    [58, null],
  ]),
  campaigns: new Map([[8, "December 2026"]]),
};
const report = (state: NonNullable<OfReport>["state"], latest: number | null = 431): OfReport => ({
  title: "Phishing kit",
  state,
  latest_job: latest === null ? null : { id: latest },
});
const params = (text: string) => new URLSearchParams(text);

describe("the address", () => {
  test("the Kind filter offers every kind of job the service has, each once", () => {
    expect([...KINDS].sort()).toEqual([...members("JobKind")].sort());
    for (const kind of KINDS) expect(KIND[kind][0]).not.toBe(EVERY_KIND);
  });

  test("the filter has a label for every state of a job, and 'all'", () => {
    expect([...FILTERS].sort()).toEqual(["all", ...members("JobState")].sort());
    for (const filter of FILTERS) expect(FILTER_LABEL[filter]).not.toBe("");
  });

  test("is read: a state, a job and a report; what the service would refuse is dropped", () => {
    expect(readOpen(params(""))).toEqual({ state: "all", kind: null, job: null, report: null });
    expect(readOpen(params("state=failed&kind=extraction&job=427&report=57"))).toEqual({
      state: "failed",
      kind: "extraction",
      job: 427,
      report: 57,
    });
    expect(readOpen(params("state=waiting&kind=polling&job=abc&report=0"))).toEqual({
      state: "all",
      kind: null,
      job: null,
      report: null,
    });
    // A name every object has is not a kind.
    expect(readOpen(params("kind=toString")).kind).toBeNull();
    expect(readOpen(params("kind=")).kind).toBeNull();
    expect(readOpen(params("state=all&job=-1&report=1.5")).state).toBe("all");
    expect(readOpen(params("job=01")).job).toBeNull();
  });

  test("is written in one order, keeping what else it carries, and read back the same", () => {
    const open = { state: "failed", kind: "feed_triage", job: 427, report: 57 } as const;
    expect(writeOpen(open, params("other=1&job=9&state=queued&kind=ingest")).toString()).toBe(
      "other=1&state=failed&kind=feed_triage&report=57&job=427",
    );
    expect(readOpen(writeOpen(open, params("")))).toEqual(open);
    expect(
      writeOpen(
        { state: "all", kind: null, job: null, report: null },
        params("state=failed&kind=ingest&job=1"),
      ).toString(),
    ).toBe("");
  });

  test("a job's address keeps the filter; the list's has no job", () => {
    expect(jobAddress(431, { state: "all", kind: null, report: null })).toBe("/jobs?job=431");
    expect(jobAddress(427, { state: "failed", kind: null, report: 57 })).toBe("/jobs?state=failed&report=57&job=427");
    expect(listAddress({ state: "all", kind: null, report: null })).toBe("/jobs");
    expect(listAddress({ state: "succeeded", kind: null, report: null })).toBe("/jobs?state=succeeded");
    expect(jobAddress(431, { state: "all", kind: "extraction", report: null })).toBe(
      "/jobs?kind=extraction&job=431",
    );
    expect(listAddress({ state: "failed", kind: "technique_mapping", report: 57 })).toBe(
      "/jobs?state=failed&kind=technique_mapping&report=57",
    );
  });

  test("the request of the list: 200 rows, the state and the report only when asked for", () => {
    expect(listQuery({ state: "all", kind: null, report: null })).toEqual({ limit: 200 });
    expect(listQuery({ state: "queued", kind: null, report: null })).toEqual({ limit: 200, state: "queued" });
    expect(listQuery({ state: "all", kind: null, report: 7 })).toEqual({ limit: 200, report_id: 7 });
    expect(listQuery({ state: "failed", kind: null, report: 7 })).toEqual({
      limit: 200,
      state: "failed",
      report_id: 7,
    });
    expect(listKey({ state: "failed", kind: null, report: 7 })).not.toBe(listKey({ state: "failed", kind: null, report: null }));
    expect(listKey({ state: "failed", kind: null, report: null })).not.toBe(listKey({ state: "all", kind: null, report: null }));
    expect(listQuery({ state: "all", kind: "extraction", report: null })).toEqual({
      limit: 200,
      kind: "extraction",
    });
    expect(listQuery({ state: "failed", kind: "feed_triage", report: 7 })).toEqual({
      limit: 200,
      state: "failed",
      kind: "feed_triage",
      report_id: 7,
    });
    expect(listKey({ state: "all", kind: "ingest", report: null })).not.toBe(
      listKey({ state: "all", kind: null, report: null }),
    );
    expect(listKey({ state: "all", kind: "ingest", report: null })).not.toBe(
      listKey({ state: "all", kind: "indexing", report: null }),
    );
  });
});

describe("times", () => {
  test("are written in UTC, whatever the zone of the instant", () => {
    expect(utcTime("2026-11-11T14:36:02Z")).toBe("14:36");
    expect(utcMinute("2026-11-10T16:42:20Z")).toBe("2026-11-10 16:42");
    expect(utcSecond("2026-11-11T14:36:02Z")).toBe("2026-11-11 14:36:02");
    // The same instant, written with an offset: the day before, in UTC.
    expect(utcSecond("2026-11-11T01:30:05+02:00")).toBe("2026-11-10 23:30:05");
    expect(utcSecond("2026-11-11T14:36:02.731842+00:00")).toBe("2026-11-11 14:36:02");
  });

  test("nothing readable is nothing", () => {
    expect(utcTime(null)).toBe("");
    expect(utcMinute(undefined)).toBe("");
    expect(utcSecond("soon")).toBe("");
  });
});

describe("a job", () => {
  test("every kind has its name and what it does", () => {
    expect(Object.keys(KIND).sort()).toEqual([...members("JobKind")].sort());
    for (const [name, what] of Object.values(KIND)) {
      expect(name).not.toBe("");
      expect(what.endsWith(".")).toBe(true);
    }
  });

  test("its failure is split at the code the service writes before it", () => {
    expect(splitError("network: A network request failed.")).toEqual({
      code: "network",
      text: "A network request failed.",
    });
    expect(splitError("brief_indicator: The draft: contained a domain.")).toEqual({
      code: "brief_indicator",
      text: "The draft: contained a domain.",
    });
    // No code: the whole text is the message.
    expect(splitError("The model declined.")).toEqual({ code: null, text: "The model declined." });
    expect(splitError("<b>x</b>: y")).toEqual({ code: null, text: "<b>x</b>: y" });
    expect(splitError("Network: x")).toEqual({ code: null, text: "Network: x" });
  });

  test("why it failed, by its state and its code", () => {
    expect(failure(job())).toBeNull();
    expect(failure(job({ error: "" }))).toBeNull();
    expect(failure(job({ state: "queued", error: "network: A network request failed." }))).toEqual({
      head: "Latest failure, will be tried again",
      code: "network",
      text: "A network request failed.",
      note: "This kind of failure usually passes. The wait doubles after each attempt, up to 15 minutes.",
    });
    const failed = (error: string) => failure(job({ state: "failed", error }))!;
    for (const code of ["network", "rate_limited", "database", "timeout", "worker_lost", "brief_indicator"]) {
      expect(failed(`${code}: x`).note).toBe("It was retried automatically until its attempts ran out.");
    }
    for (const code of ["conversion_empty", "model_refused", "attack_already_imported", "internal"]) {
      expect(failed(`${code}: x`).note).toBe("This kind of failure is not retried automatically.");
    }
    expect(failed("conversion_empty: x").head).toBe("Why it failed");
    // Tried again for some answers and not for others, or no code: nothing is said.
    expect(failed("fetch_status: x").note).toBe("");
    expect(failed("no code here").note).toBe("");
    expect(failure(job({ state: "cancelled", error: "network: x" }))).toEqual({
      head: "Latest failure",
      code: "network",
      text: "x",
      note: "",
    });
  });

  test("a running job is stale more than 90 seconds after its last heartbeat", () => {
    expect(isStale(job(), NOW)).toBe(false);
    expect(isStale(job({ heartbeat_at: "2026-11-11T14:38:30Z" }), NOW)).toBe(false);
    expect(isStale(job({ heartbeat_at: "2026-11-11T14:38:29Z" }), NOW)).toBe(true);
    expect(isStale(job({ heartbeat_at: null }), NOW)).toBe(false);
    expect(isStale(job({ state: "queued", heartbeat_at: "2026-11-11T14:00:00Z" }), NOW)).toBe(false);
  });
});

describe("a row", () => {
  test("names its report by title, by number without one, and by number alone when it was not read", () => {
    expect(reportName(61, "Phishing kit")).toBe("Phishing kit");
    expect(reportName(58, null)).toBe("Report 58, no title yet");
    expect(reportName(58, "")).toBe("Report 58, no title yet");
    expect(reportName(900, undefined)).toBe("Report 900");
  });

  test("says what the job is about", () => {
    expect(rowAbout(job(), NAMES)).toBe("Phishing kit");
    expect(rowAbout(job({ report_id: 58 }), NAMES)).toBe("Report 58, no title yet");
    expect(rowAbout(job({ report_id: 900 }), NAMES)).toBe("Report 900");
    expect(rowAbout(job({ kind: "attack_remap", attack_version: "20.1" }), NAMES)).toBe(
      "Phishing kit · ATT&CK 20.1",
    );
    expect(rowAbout(job({ report_id: null, campaign_id: 8 }), NAMES)).toBe("December 2026");
    expect(rowAbout(job({ report_id: null, campaign_id: 9 }), NAMES)).toBe("Campaign 9");
    expect(rowAbout(job({ report_id: null, attack_version: "19.0" }), NAMES)).toBe("ATT&CK 19.0");
    expect(rowAbout(job({ report_id: null }), NAMES)).toBe("no report");
    const sum = (total: number): Summary => ({
      techniques: 890,
      entities_seeded: false,
      entities_created: null,
      entities_updated: null,
      aliases_added: null,
      aliases_removed: null,
      warnings_total: total,
      warnings: [],
    });
    const imported = (total: number) =>
      job({ report_id: null, kind: "attack_import", state: "succeeded", attack_version: "19.1", import_summary: sum(total) });
    expect(rowAbout(imported(1), NAMES)).toBe("ATT&CK 19.1 · 1 warning");
    expect(rowAbout(imported(4), NAMES)).toBe("ATT&CK 19.1 · 4 warnings");
    expect(rowAbout(imported(0), NAMES)).toBe("ATT&CK 19.1");
  });

  test("says when, by the job's state", () => {
    expect(rowWhen(job())).toBe("started 14:36");
    expect(rowWhen(job({ state: "queued", started_at: null }))).toBe("created 14:36");
    expect(rowWhen(job({ state: "queued", error: "network: x", run_after: "2026-11-11T14:40:25Z" }))).toBe(
      "not before 14:40",
    );
    expect(rowWhen(job({ state: "failed", finished_at: "2026-11-11T14:20:31Z" }))).toBe("finished 14:20");
    expect(rowWhen(job({ state: "succeeded", finished_at: "2026-11-11T13:31:02Z" }))).toBe("finished 13:31");
    expect(rowWhen(job({ state: "cancelled", finished_at: "2026-11-11T11:42:19Z" }))).toBe("stopped 11:42");
    expect(rowWhen(job({ state: "failed", finished_at: null }))).toBe("");
  });

  test("the list's heading, its empty words and the number on the pressed filter", () => {
    expect(listLabel({ state: "all", kind: null, report: null })).toBe("All jobs");
    expect(listLabel({ state: "failed", kind: null, report: null })).toBe("Failed jobs");
    expect(listLabel({ state: "queued", kind: null, report: 7 })).toBe("Queued jobs of report 7");
    expect(noRows({ state: "failed", kind: null, report: null })).toBe("No job is failed right now.");
    expect(noRows({ state: "all", kind: null, report: null })).toBe("No job has been queued yet.");
    expect(noRows({ state: "all", kind: null, report: 7 })).toBe("Report 7 has no job.");
    expect(noRows({ state: "running", kind: null, report: 7 })).toBe("No job of report 7 is running right now.");
    expect(listLabel({ state: "all", kind: "extraction", report: null })).toBe("All jobs · Extraction");
    expect(listLabel({ state: "failed", kind: "attack_import", report: 7 })).toBe(
      "Failed jobs of report 7 · ATT&CK import",
    );
    expect(noRows({ state: "all", kind: "extraction", report: null })).toBe(
      "No job of this kind has been queued yet.",
    );
    expect(noRows({ state: "all", kind: "extraction", report: 7 })).toBe("Report 7 has no job of this kind.");
    expect(noRows({ state: "failed", kind: "extraction", report: null })).toBe(
      "No job of this kind is failed right now.",
    );
    expect(noRows({ state: "running", kind: "extraction", report: 7 })).toBe(
      "No job of this kind of report 7 is running right now.",
    );
    expect(listedCount(0)).toBe("0");
    expect(listedCount(15)).toBe("15");
    expect(listedCount(199)).toBe("199");
    expect(listedCount(200)).toBe("200+");
  });

  test("the titles are read again when a newer report or campaign is named, or work starts or ends", () => {
    const rows = [job(), job({ id: 430, state: "failed", report_id: 58 })];
    const before = namesSignature(rows);
    expect(namesSignature([...rows])).toBe(before);
    expect(namesSignature([job({ report_id: 62 }), rows[1]!])).not.toBe(before);
    expect(namesSignature([job({ state: "succeeded" }), rows[1]!])).not.toBe(before);
    expect(namesSignature([...rows, job({ id: 2, report_id: null, campaign_id: 9, state: "failed" })])).not.toBe(before);
    // A heartbeat alone changes nothing.
    expect(namesSignature([job({ heartbeat_at: "2026-11-11T14:40:04Z" }), rows[1]!])).toBe(before);
  });
});

describe("the report of a job", () => {
  test("the newer job is the report's latest when that is another, later one", () => {
    expect(newerJob(job(), report("enriching", 431))).toBeNull();
    expect(newerJob(job({ id: 423 }), report("ingesting", 429))).toBe(429);
    expect(newerJob(job(), report("ready", 12))).toBeNull();
    expect(newerJob(job(), report("ready", null))).toBeNull();
    expect(newerJob(job(), undefined)).toBeNull();
    expect(newerJob(job(), null)).toBeNull();
  });

  test("the line under its title", () => {
    expect(reportNote(job(), report("enriching"))).toBe(
      "Report state: enriching. It can have no other job while this one is queued or running.",
    );
    expect(reportNote(job({ state: "queued" }), report("capturing_figures"))).toBe(
      "Report state: capturing figures. It can have no other job while this one is queued or running.",
    );
    expect(reportNote(job({ state: "succeeded" }), report("awaiting_review"))).toBe(
      "Report state: awaiting review.",
    );
    expect(reportNote(job({ state: "failed" }), report("ready"))).toBe(
      "Report state: ready. It keeps its previous evidence.",
    );
    expect(reportNote(job({ state: "failed" }), report("ready", 500))).toBe(
      "Report state: ready. It keeps its previous evidence.",
    );
    expect(reportNote(job({ id: 423, state: "failed" }), report("ingesting", 429))).toBe(
      "Report state: ingesting. Job #429 is the newer job for this report.",
    );
    expect(reportNote(job({ state: "cancelled" }), report("failed"))).toBe(
      "Report state: failed. It stays failed until this job is retried.",
    );
    expect(reportNote(job({ state: "failed" }), report("awaiting_figure_selection"))).toBe(
      "Report state: figure selection.",
    );
    expect(reportNote(job(), undefined)).toBe("");
    expect(reportNote(job(), null)).toBe("The report was not found. It may have been deleted.");
    expect(reportNote(job({ report_id: null }), undefined)).toBe("");
  });

  test("every state of a report has its words", () => {
    for (const state of members("ReportState")) {
      expect(reportNote(job({ state: "succeeded" }), report(state as never))).toMatch(/^Report state: \S/);
    }
  });
});

describe("what can be done with a job", () => {
  const RETRY =
    "Retry queues a new job of the same kind with the same inputs. This one stays in the list as history.";

  test("a job under way can be cancelled, and the line says what that does to its report", () => {
    expect(actions(job(), report("enriching"))).toEqual({
      canCancel: true,
      canRetry: false,
      retryBlocked: false,
      note: "Cancelling marks the report as failed until the job is retried.",
    });
    expect(actions(job({ state: "queued" }), report("ready")).note).toBe(
      "Cancelling leaves the report ready with its previous evidence.",
    );
    expect(actions(job({ report_id: null }), undefined).note).toBe(
      "Cancelling stops this job. It can be retried later.",
    );
    // Its report was not read, or is gone.
    expect(actions(job(), undefined).note).toBe("Cancelling stops this job. It can be retried later.");
    expect(actions(job(), null).canCancel).toBe(true);
  });

  test("a job that succeeded offers nothing", () => {
    expect(actions(job({ state: "succeeded" }), report("ready"))).toEqual({
      canCancel: false,
      canRetry: false,
      retryBlocked: false,
      note: "Nothing to do. A finished job cannot be cancelled or retried.",
    });
  });

  test("a failed or cancelled job can be retried, and the line names the state its report returns to", () => {
    expect(actions(job({ state: "failed" }), report("ready"))).toEqual({
      canCancel: false,
      canRetry: true,
      retryBlocked: false,
      note: RETRY,
    });
    expect(actions(job({ state: "failed", kind: "ingest" }), report("failed")).note).toBe(
      `${RETRY} The report returns to "ingesting".`,
    );
    expect(actions(job({ state: "cancelled", kind: "figure_capture" }), report("failed")).note).toBe(
      `${RETRY} The report returns to "capturing figures".`,
    );
    expect(actions(job({ state: "cancelled" }), report("failed")).note).toBe(RETRY);
    expect(actions(job({ state: "failed", kind: "ingest" }), report("ready")).note).toBe(RETRY);
    expect(actions(job({ state: "failed", kind: "ingest", report_id: null }), undefined).note).toBe(RETRY);
    // Its report is not known: the service decides.
    expect(actions(job({ state: "failed", kind: "ingest" }), null).canRetry).toBe(true);
  });

  test("a job that is not its report's newest, or that this page retried, cannot be retried", () => {
    expect(actions(job({ id: 423, state: "failed" }), report("ingesting", 429))).toEqual({
      canCancel: false,
      canRetry: false,
      retryBlocked: true,
      note: "Only the newest job of a report can be retried. Open job #429 instead.",
    });
    expect(actions(job({ state: "failed", report_id: null }), undefined, 432)).toEqual({
      canCancel: false,
      canRetry: false,
      retryBlocked: true,
      note: "This job was retried as job #432. Open job #432 instead.",
    });
    // The report's newer job is named before the page's own.
    expect(actions(job({ id: 423, state: "failed" }), report("ingesting", 440), 432).note).toBe(
      "Only the newest job of a report can be retried. Open job #440 instead.",
    );
    // A job under way is never blocked by it.
    expect(actions(job(), report("enriching"), 432).canCancel).toBe(true);
  });

  test("what cancelling does to the report, in the dialog", () => {
    expect(cancelEffect(job(), report("enriching"))).toBe(
      'The report "Phishing kit" becomes failed and waits for a retry.',
    );
    expect(cancelEffect(job(), report("ready"))).toBe(
      'The report "Phishing kit" stays ready with its previous evidence.',
    );
    expect(cancelEffect(job({ report_id: 58 }), { title: null, state: "ingesting", latest_job: null })).toBe(
      'The report "Report 58, no title yet" becomes failed and waits for a retry.',
    );
    expect(cancelEffect(job({ report_id: null }), undefined)).toBe(
      "This job works on no report, so nothing else changes.",
    );
    expect(cancelEffect(job(), null)).toBe(
      "A report that was waiting on this job becomes failed and waits for a retry.",
    );
    expect(cancelEffect(job(), undefined)).toBe(
      "A report that was waiting on this job becomes failed and waits for a retry.",
    );
  });
});

describe("progress", () => {
  const lines = (one: Job, now = NOW) => facts(one, NAMES, now).map((fact) => `${fact.k}|${fact.v}|${fact.note}`);

  test("a running job", () => {
    expect(lines(job())).toEqual([
      "Created|2026-11-11 14:36:02|",
      "Started|2026-11-11 14:36:04|",
      "Last heartbeat|2026-11-11 14:39:49|workers report every 15 seconds",
      "Attempts started|1|the current one included",
    ]);
    expect(lines(job(), NOW + 120_000)[2]).toBe("Last heartbeat|2026-11-11 14:39:49|more than 90 seconds ago");
    expect(lines(job({ heartbeat_at: null })).some((line) => line.startsWith("Last heartbeat"))).toBe(false);
    expect(lines(job({ attempts: 2 }))[1]).toBe("Latest attempt started|2026-11-11 14:36:04|");
  });

  test("a queued job, new and waiting to be tried again", () => {
    expect(lines(job({ state: "queued", attempts: 0, started_at: null, heartbeat_at: null }))).toEqual([
      "Created|2026-11-11 14:36:02|",
      "Not started before|2026-11-11 14:36:02|",
      "Attempts started|0|not picked up by a worker yet",
    ]);
    expect(
      lines(
        job({ state: "queued", error: "network: x", run_after: "2026-11-11T14:40:25Z", heartbeat_at: null }),
      ),
    ).toEqual([
      "Created|2026-11-11 14:36:02|",
      "Not started before|2026-11-11 14:40:25|the wait before the next attempt",
      "Latest attempt started|2026-11-11 14:36:04|",
      "Attempts started|1|",
    ]);
  });

  test("a job that ended, its campaign and its release", () => {
    expect(
      lines(job({ state: "cancelled", finished_at: "2026-11-11T11:42:19Z", heartbeat_at: null })).at(-2),
    ).toBe("Cancelled|2026-11-11 11:42:19|");
    expect(lines(job({ state: "failed", finished_at: "2026-11-11T14:20:31Z" })).at(-2)).toBe(
      "Finished|2026-11-11 14:20:31|",
    );
    expect(lines(job({ report_id: null, campaign_id: 8 }))[0]).toBe(
      "Campaign|December 2026|the campaign the brief is drafted for",
    );
    expect(lines(job({ kind: "attack_import", attack_version: "19.0" }))[0]).toBe(
      "ATT&CK release|19.0|the release to import",
    );
    expect(lines(job({ kind: "attack_remap", attack_version: "20.1" }))[0]).toBe(
      "ATT&CK release|20.1|the release mappings were carried over to",
    );
    expect(lines(job({ attempts: 1234 })).at(-1)).toBe("Attempts started|1,234|the current one included");
  });
});

describe("what the import stored", () => {
  const sum = (more: Partial<Summary> = {}): Summary => ({
    techniques: 898,
    entities_seeded: true,
    entities_created: 14,
    entities_updated: 163,
    aliases_added: 37,
    aliases_removed: 2,
    warnings_total: 2,
    warnings: ["one", "two"],
    ...more,
  });
  const imported = (summary: Summary | null, state: Job["state"] = "succeeded") =>
    job({ kind: "attack_import", state, report_id: null, attack_version: "20.1", import_summary: summary });

  test("only for an import that succeeded", () => {
    expect(stored(job())).toBeNull();
    expect(stored(imported(null))).toBeNull();
    expect(stored(imported(sum(), "failed"))).toBeNull();
  });

  test("with entities seeded", () => {
    expect(stored(imported(sum()))).toEqual({
      notice: "This import succeeded with 2 warnings.",
      facts: [
        { k: "Techniques", v: "898", note: "stored for ATT&CK 20.1" },
        { k: "Entities", v: "14 created · 163 updated", note: "actors, tools and malware from the release" },
        { k: "Aliases", v: "37 added · 2 removed", note: "" },
      ],
      warnHead: "Warnings · 2",
      warnings: ["one", "two"],
      more: "",
    });
  });

  test("with entities not seeded, one warning, none, and more than the service returns", () => {
    const left = stored(
      imported(
        sum({
          entities_seeded: false,
          entities_created: null,
          entities_updated: null,
          aliases_added: null,
          aliases_removed: null,
          warnings_total: 1,
          warnings: ["one"],
        }),
      ),
    )!;
    expect(left.notice).toBe("This import succeeded with 1 warning.");
    expect(left.facts[1]).toEqual({
      k: "Entities",
      v: "not seeded",
      note: "entities come from the newest release only, so this import left them as they were",
    });
    expect(left.facts).toHaveLength(2);
    const none = stored(imported(sum({ warnings_total: 0, warnings: [] })))!;
    expect(none.notice).toBe("");
    expect(none.warnHead).toBe("Warnings · 0");
    const many = stored(imported(sum({ warnings_total: 1240, warnings: Array.from({ length: 100 }, () => "w") })))!;
    expect(many.more).toBe("The first 100 of 1,240. The service returns no more than 100.");
    expect(many.warnHead).toBe("Warnings · 1,240");
  });
});
