// What Confirm text reads and is answered, as the API gives it: the
// sample report of the canvas's ReviewText artboard, its converter
// output (18 lines), its draft (30 lines), its place among the four
// drafts of the review queue, and the answers of a save and of a
// confirmation.
import type { components } from "../../src/api/schema";
import type { Api, Call } from "../support/api";
import { NOW, reportOut } from "./intake";
import { job } from "./jobs";
import { detail, DRAFTS, type ReportDetail } from "./queue";
import type { ReportRow } from "./reports";

type Schemas = components["schemas"];
export type Draft = Schemas["DraftOut"];
export type DraftIn = Schemas["DraftIn"];
export type Submission = Schemas["SubmissionOut"];
export type ReportState = Schemas["ReportState"];

export { DRAFTS, NOW };

/** The report of the artboard: the draft that has waited longest of the queue's four. */
export const ID = 216;
export const TITLE = "Loader chain abuses signed drivers to disable EDR";
/** The draft after it in the queue's order, and the last one. */
export const NEXT_ID = 218;
export const LAST_ID = 224;

const ROW: ReportRow = { ...DRAFTS.find((row) => row.id === ID)!, published_on: "2026-11-06" };

export function reviewed(more: Partial<ReportRow> = {}, row: ReportRow = ROW): ReportDetail {
  return detail(row, more);
}

export const REPORT: ReportDetail = reviewed();

export const CONVERTED = [
  "# Loader chain abuses signed drivers to disable EDR",
  "",
  "Sample Publisher One, 6 November 2026",
  "",
  "Page 1 of 14",
  "",
  "## Summary",
  "",
  "A financially motivated intrusion set, which we track as FIN7,",
  "delivered a three-stage loader through a trojanized installer.",
  "The final stage loads a vulnerable signed driver and uses it to",
  "remove kernel callbacks registered by endpoint security products.",
  "",
  "## Initial access",
  "",
  "The installer was hosted on a look-alike download site and was",
  "promoted through paid search results. It carried a valid code",
  "signing certificate issued eleven days before first use.",
].join("\n");

export const DRAFT = [
  "# Loader chain abuses signed drivers to disable EDR",
  "",
  "Sample Publisher One, 6 November 2026",
  "",
  "## Summary",
  "",
  "A financially motivated intrusion set, which we track as FIN7,",
  "delivered a three-stage loader through a trojanized installer.",
  "The final stage loads a vulnerable signed driver and uses it to",
  "remove kernel callbacks registered by endpoint security products.",
  "",
  "## Initial access",
  "",
  "The installer was hosted on a look-alike download site and was",
  "promoted through paid search results. It carried a valid code",
  "signing certificate issued eleven days before first use.",
  "",
  "## Stage one: installer",
  "",
  "On launch the installer writes two files to a new directory",
  "under ProgramData and starts the second with rundll32:",
  "",
  "```",
  "C:\\ProgramData\\WinSvcHost\\svchelper.dll",
  "C:\\ProgramData\\WinSvcHost\\cfg.dat",
  "rundll32.exe svchelper.dll,Start",
  "```",
  "",
  "The DLL export decrypts cfg.dat with a 16-byte XOR key that is",
  "stored in the resource section of the DLL.",
].join("\n");

/** The revision the page is given with the draft. */
export const REVISION = 3;

export const draft = (markdown = DRAFT, revision = REVISION): Draft => ({ markdown, revision });

/** What the service answers a save with: the text as sent, one revision on. */
export function saved(call: Call): Draft {
  const body = call.body as DraftIn;
  return { markdown: body.markdown, revision: body.revision + 1 };
}

/** What the service answers a confirmation with: the report capturing
    its figures, with its lines counted, and the queued job. */
export function confirmedAs(lines: number, jobId = 951, row: ReportRow = ROW): Submission {
  return {
    report: reportOut(row.id, {
      state: "capturing_figures",
      title: row.title,
      publisher: row.publisher,
      published_on: row.published_on,
      mime_type: row.mime_type,
      draft_revision: REVISION,
      line_count: lines,
      confirmed_at: NOW.toISOString(),
    }),
    job: job(jobId, "queued", { kind: "figure_capture", report_id: row.id }),
  };
}

/** The report as it is read after its confirmation. */
export function afterConfirmation(lines: number, jobId = 951): ReportDetail {
  return reviewed({
    state: "capturing_figures",
    line_count: lines,
    confirmed_at: NOW.toISOString(),
    latest_job: { id: jobId, kind: "figure_capture", state: "queued", error: null },
  });
}

/** `count` lines of text, each saying its number: a text of thousands of lines. */
export function longText(count: number): string {
  return Array.from({ length: count }, (_, index) =>
    index % 40 === 0 ? `## Section ${index / 40 + 1}` : `Line ${index + 1} of the long report.`,
  ).join("\n");
}

export type Given = {
  report?: ReportDetail;
  drafts?: ReportRow[];
  draft?: Draft;
  converted?: string;
};

/** Answers what Confirm text reads when it opens. A test that is about
    the page gives its own. */
export function answerReviewText(api: Api, given: Given = {}): void {
  api.answer("get", "/reports/{report_id}", given.report ?? REPORT);
  api.answer("get", "/reports", given.drafts ?? DRAFTS);
  api.answer("get", "/reports/{report_id}/draft", given.draft ?? draft());
  api.answer("get", "/reports/{report_id}/converted", { markdown: given.converted ?? CONVERTED });
}
