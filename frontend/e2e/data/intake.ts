// What Add a report reads and is answered, as the API gives it: the
// three sample rows of the canvas's AddReport artboard and the answer to
// a submission.
import type { components } from "../../src/api/schema";
import type { Api } from "../support/api";
import { job } from "./jobs";
import { report, type ReportRow } from "./reports";

type Schemas = components["schemas"];
export type Submission = Schemas["SubmissionOut"];
export type ReportOut = Schemas["ReportOut"];

/** The time the tests of the two pages stop the page's clock at. */
export const NOW = new Date("2026-11-13T10:00:00Z");
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

/** The artboard's three rows, newest first: "added 4 min ago from a
    link", "11 h ago from a file", "6 h ago from a link". */
export const RECENT: ReportRow[] = [
  report(215, {
    title: "Remote management tools in intrusion sets",
    publisher: "Sample Publisher Two",
    state: "ingesting",
    source_url: "https://example.invalid/remote-management",
    confirmed_at: null,
    line_count: null,
    ingested_at: ago(4),
    updated_at: ago(4),
    // Nothing queued or running: the list is read at the slow rate.
    latest_job: { id: 905, kind: "ingest", state: "cancelled", error: null },
  }),
  report(214, {
    title: "Kernel callback removal in recent intrusions",
    publisher: "Sample Publisher Four",
    state: "awaiting_figure_selection",
    filename: "kernel-callbacks.pdf",
    mime_type: "application/pdf",
    ingested_at: ago(11 * 60),
    updated_at: ago(9 * 60),
    latest_job: { id: 903, kind: "figure_capture", state: "succeeded", error: null },
  }),
  report(213, {
    title: "Phishing kit targets identity provider sign-in pages",
    publisher: "Sample Publisher Five",
    state: "awaiting_review",
    source_url: "https://example.invalid/phishing-kit",
    confirmed_at: null,
    line_count: null,
    ingested_at: ago(6 * 60),
    updated_at: ago(6 * 60),
    latest_job: { id: 901, kind: "ingest", state: "succeeded", error: null },
  }),
];

/** The artboard's order: the report awaiting review first. */
export const AS_DRAWN: ReportRow[] = [RECENT[2]!, RECENT[1]!, RECENT[0]!];

/** A report as a submission answers with it: no job, score or actors. */
export function reportOut(id: number, more: Partial<ReportOut> = {}): ReportOut {
  return {
    id,
    state: "ingesting",
    title: null,
    publisher: null,
    published_on: null,
    source_url: null,
    final_url: null,
    filename: null,
    mime_type: null,
    content_hash: null,
    draft_revision: 0,
    line_count: null,
    cluster_id: null,
    review_mode: "operator",
    confirmed_at: null,
    ingested_at: NOW.toISOString(),
    updated_at: NOW.toISOString(),
    ...more,
  };
}

/** The answer to a submission: the report and its queued ingest job. */
export function submission(id: number, jobId: number, more: Partial<ReportOut> = {}): Submission {
  return {
    report: reportOut(id, more),
    job: job(jobId, "queued", { kind: "ingest", report_id: id }),
  };
}

/** The row of a report just added, as the list has it afterwards. */
export function addedRow(sent: Submission, more: Partial<ReportRow> = {}): ReportRow {
  return {
    ...sent.report,
    latest_job: { id: sent.job.id, kind: "ingest", state: "queued", error: null },
    quality: null,
    actors: [],
    ...more,
  };
}

/** Answers what Add a report reads when it opens. */
export function answerAdd(api: Api, given: { rows?: ReportRow[] } = {}): void {
  api.answer("get", "/reports", given.rows ?? RECENT);
}
