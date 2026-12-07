// What Select figures reads and is answered, as the API gives it: the
// sample report of the canvas's ReviewFigures artboard, its seven
// figures (six undecided, one set aside by the capture job's heuristic),
// the capture job's counts, its place among the two reports of the
// review queue that wait for their figures, and the answers of a
// decision and of a confirmation.
import type { components } from "../../src/api/schema";
import { raw } from "../support/api";
import type { Api, Call } from "../support/api";
import { NOW, reportOut } from "./intake";
import { job } from "./jobs";
import { PNG } from "./png";
import { detail, FIGURES, type ReportDetail } from "./queue";
import type { ReportRow } from "./reports";

type Schemas = components["schemas"];
export type FigureOut = Schemas["FigureOut"];
export type FigureList = Schemas["FigureList"];
export type RelevanceIn = Schemas["RelevanceIn"];
export type Submission = Schemas["SubmissionOut"];
export type JobKind = Schemas["JobKind"];

export { FIGURES as WAITING, NOW };

/** The report of the artboard: the one that has waited longest of the queue's two. */
export const ID = 219;
export const TITLE = "OAuth application abuse in mail tenants";
/** The report after it in the queue's order, which is the last. */
export const NEXT_ID = 223;
export const NEXT_TITLE = "Kernel callback removal in recent intrusions";

const ROW: ReportRow = FIGURES.find((row) => row.id === ID)!;
export const NEXT_ROW: ReportRow = FIGURES.find((row) => row.id === NEXT_ID)!;

export function selecting(more: Partial<ReportRow> = {}, row: ReportRow = ROW): ReportDetail {
  return detail(row, more);
}

export const REPORT: ReportDetail = selecting();

export function figure(ordinal: number, more: Partial<FigureOut> = {}): FigureOut {
  return {
    id: 700 + ordinal,
    ordinal,
    anchor_line: null,
    caption: null,
    source_url: null,
    width: 1200,
    height: 800,
    relevance: "undecided",
    relevance_source: null,
    ...more,
  };
}

/** The seven figures of the artboard. */
export function figures(): FigureOut[] {
  return [
    figure(1, { caption: "Consent prompt shown for the malicious application", anchor_line: 18, width: 1280, height: 720 }),
    figure(2, { caption: "Permissions granted to the application in the tenant", anchor_line: 44, width: 1440, height: 810 }),
    figure(3, { caption: "PowerShell adding a credential to the service principal", anchor_line: 71, width: 1100, height: 420 }),
    figure(4, { caption: "Sign-in log entries from the actor infrastructure", anchor_line: 103, width: 1600, height: 540 }),
    figure(5, {
      caption: "Publisher logo",
      anchor_line: 1,
      width: 180,
      height: 48,
      relevance: "irrelevant",
      relevance_source: "heuristic",
    }),
    figure(6, { caption: "Attack flow overview", anchor_line: 9, width: 1920, height: 1080 }),
    figure(7, { caption: "Report cover artwork", anchor_line: 1, width: 2400, height: 1350 }),
  ];
}

/** "9 image references found · 7 captured · 1 repeated image · 1 skipped (too large)". */
const CAPTURE: NonNullable<FigureList["capture"]> = {
  references: 9,
  captured: 7,
  duplicates: 1,
  skipped: { too_large: 1 },
};

export const META =
  "Sample Publisher One · 9 image references found · 7 captured · 1 repeated image · 1 skipped (too large). Kept figures get a description and a text transcription and become searchable. Dropped figures are stored but not described.";

export function figureList(
  list: FigureOut[] = figures(),
  capture: FigureList["capture"] = CAPTURE,
): FigureList {
  return { figures: list, capture };
}

/** `list` with some figures decided by an operator: `{ 1: "relevant" }`. */
export function decided(
  list: FigureOut[],
  choices: Record<number, RelevanceIn["relevance"]>,
): FigureOut[] {
  return list.map((one) =>
    choices[one.ordinal] === undefined
      ? one
      : { ...one, relevance: choices[one.ordinal]!, relevance_source: "operator" },
  );
}

/** Every figure decided: kept, but the fifth, which stays as the capture job left it. */
export function allDecided(list: FigureOut[] = figures()): FigureOut[] {
  return decided(
    list,
    Object.fromEntries(
      list.filter((one) => one.relevance === "undecided").map((one) => [one.ordinal, "relevant"]),
    ),
  );
}

const ordinalOf = (call: Call) => Number(call.params["ordinal"]);

/** The figures as a service holds them: a decision is stored, and the
    list that is read afterwards has it. */
export class Board {
  figures: FigureOut[];
  capture: FigureList["capture"];

  constructor(list: FigureOut[] = figures(), capture: FigureList["capture"] = CAPTURE) {
    this.figures = list;
    this.capture = capture;
  }

  list(): FigureList {
    return { figures: this.figures, capture: this.capture };
  }

  /** Stores the decision of a `PUT` and answers the figure as stored. */
  decide(call: Call): FigureOut {
    const body = call.body as RelevanceIn;
    this.figures = decided(this.figures, { [ordinalOf(call)]: body.relevance });
    return this.figures.find((one) => one.ordinal === ordinalOf(call))!;
  }

  /** Answers the list and the decisions from what is held. */
  answer(api: Api): this {
    api.answer("get", "/reports/{report_id}/figures", () => this.list());
    api.answer("put", "/reports/{report_id}/figures/{ordinal}", (call) => this.decide(call));
    return this;
  }
}

/** What the service answers a confirmation with: the report enriching,
    and the queued job (extraction when no figure is relevant). */
export function confirmedAs(
  kind: JobKind = "figure_enrichment",
  jobId = 961,
  row: ReportRow = ROW,
): Submission {
  return {
    report: reportOut(row.id, {
      state: "enriching",
      title: row.title,
      publisher: row.publisher,
      published_on: row.published_on,
      mime_type: row.mime_type,
      draft_revision: row.draft_revision,
      line_count: row.line_count,
      confirmed_at: row.confirmed_at,
    }),
    job: job(jobId, "queued", { kind, report_id: row.id }),
  };
}

/** The report as it is read after its figures were selected. */
export function afterConfirmation(kind: JobKind = "figure_enrichment", jobId = 961): ReportDetail {
  return selecting({
    state: "enriching",
    latest_job: { id: jobId, kind, state: "queued", error: null },
  });
}

/** A hundred undecided figures, each on its own line. */
export function hundred(): FigureOut[] {
  return Array.from({ length: 100 }, (_, index) =>
    figure(index + 1, { id: 2000 + index + 1, anchor_line: index + 1, caption: `Figure number ${index + 1}` }),
  );
}

export type Given = {
  report?: ReportDetail;
  waiting?: ReportRow[];
  figures?: FigureOut[];
  capture?: FigureList["capture"];
};

/** Answers what Select figures reads when it opens, and every picture
    with a real PNG. A test that is about the page gives its own. */
export function answerReviewFigures(api: Api, given: Given = {}): void {
  api.answer("get", "/reports/{report_id}", given.report ?? REPORT);
  api.answer("get", "/reports", given.waiting ?? FIGURES);
  api.answer(
    "get",
    "/reports/{report_id}/figures",
    figureList(given.figures ?? figures(), given.capture === undefined ? CAPTURE : given.capture),
  );
  api.answer("get", "/reports/{report_id}/figures/{ordinal}/image", () => raw(PNG, "image/png"));
}
