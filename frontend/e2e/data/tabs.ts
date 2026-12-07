// What the Full text and Figures tabs of a report read, as the API gives
// it: the text of the canvas's ReportText artboard (its 63 lines, and the
// rest of the 412 from the report's fixture), and the seven figures of
// the ReportFigures artboard. The behaviors that cite them are the
// report fixture's (B15 to B19).
import type { components } from "../../src/api/schema";
import type { Call } from "../support/api";
import { FIGURE, ID, LINE_COUNT, lineText } from "./report";

type Schemas = components["schemas"];
export type TextOut = Schemas["TextOut"];
export type FigureOut = Schemas["FigureOut"];
export type FigureDetail = Schemas["FigureDetail"];
export type FigureList = Schemas["FigureList"];

/** The first lines of the text, as the artboard has them. */
const DOC = [
  "# Supply chain implant in build pipelines",
  "",
  "Sample Publisher Five · 22 October 2026",
  "",
  "## Summary",
  "A software vendor's build pipeline was used to distribute a",
  "modified release to its customers. The intrusion began with a",
  "dependency maintainer account and ended with a signed update.",
  "",
  "This report follows the intrusion in order and gives the",
  "commands and artifacts observed at each stage.",
  "",
  "## Attribution",
  "Tooling and infrastructure overlap with activity tracked as",
  "Lazarus Group. Attribution confidence is moderate.",
  "",
  "## Timeline",
  "![Figure 1: intrusion timeline](F1)",
  "",
  "The whole sequence, from first sign-in to the signed release,",
  "took under nine hours.",
  "",
  "## Reconnaissance",
  "The public repository's dependency manifest was cloned from a",
  "hosting provider address two days before the intrusion.",
  "",
  "Only dependencies with a single maintainer were queried on",
  "the package index afterwards.",
  "",
  "```",
  "git clone --depth 1 https://[REPOSITORY]",
  "pip index versions [PACKAGE]",
  "```",
  "",
  "## Resource development",
  "A lookalike domain for the package index was registered and",
  "given a valid certificate the same day.",
  "",
  "The second stage was staged on that host under a path that",
  "mimics a package archive.",
  "",
  "![Figure 2: staging host directory listing](F2)",
  "",
  "## Intrusion",
  "The sections below describe each stage on the vendor side.",
  "",
  "Times are in UTC and come from the vendor's audit logs.",
  "",
  "Hostnames and account names are redacted.",
  "",
  "### Initial access",
  "The maintainer account for the dependency was accessed with a",
  "password that also appeared in an unrelated credential dump.",
  "No second factor was enrolled on the account.",
  "",
  "The sign-in came from the hosting provider address seen during",
  "reconnaissance.",
  "",
  "Version 4.2.1 was published from the account eleven minutes",
  "after the first successful sign-in.",
  "",
  "The new version differed from 4.2.0 only in its setup script.",
  "",
];

/** Line `n` of the whole text. Line 320 is a heading beyond the lines first shown. */
export function textLine(n: number): string {
  if (n <= DOC.length) return DOC[n - 1]!;
  if (n === 320) return "## Indicators";
  return lineText(n);
}

export function numbered(texts: string[], id = ID): TextOut {
  return {
    report_id: id,
    line_count: texts.length,
    start_line: 1,
    end_line: texts.length,
    text: texts.map((text, index) => `L${String(index + 1).padStart(6, "0")}: ${text}`).join("\n"),
  };
}

/** `GET /reports/{id}/source` without `lines`: the whole text. */
export function fullText(): TextOut {
  return numbered(Array.from({ length: LINE_COUNT }, (_, index) => textLine(index + 1)));
}

/** The outline the page makes of it. */
export const OUTLINE = [
  ["Summary", 5],
  ["Attribution", 13],
  ["Timeline", 17],
  ["Reconnaissance", 23],
  ["Resource development", 35],
  ["Intrusion", 44],
  ["Initial access", 51],
  ["Stage two: in-memory execution", 95],
  ["Indicators", 320],
] as const;

export function figure(ordinal: number, more: Partial<FigureOut> = {}): FigureOut {
  return {
    id: 30 + ordinal,
    ordinal,
    anchor_line: null,
    caption: null,
    source_url: null,
    width: 1200,
    height: 800,
    relevance: "relevant",
    relevance_source: "model",
    ...more,
  };
}

const texts = (): Record<number, { description: string; ocr_text: string }> => ({
  1: {
    description:
      "Horizontal timeline of the intrusion in six steps, from the first sign-in to the signed release, with UTC times.",
    ocr_text:
      "first sign-in\npackage 4.2.1 published\nbuild agent installs dependency\nstage two in memory\nartifact signed\nrelease deployed",
  },
  2: {
    description:
      "Directory listing from the staging host showing one archive named like a package release and its upload time.",
    ocr_text: "Index of /simple/[PACKAGE]/\n[PACKAGE]-4.2.1.tar.gz",
  },
  3: {
    description: FIGURE.description!,
    ocr_text:
      "NtCreateSection(...)\nNtMapViewOfSection(hProc, ...)\nctx.Rip = view;\nSetThreadContext(hThread, &ctx);\nResumeThread(hThread);",
  },
  4: {
    description:
      "Signature properties of the release artifact, showing a valid signature from the vendor certificate and the signing time.",
    ocr_text: "Signer: [VENDOR]\nStatus: valid\nTimestamp: 2026-10-14 03:52 UTC",
  },
});

/** The seven figures of the artboard: four relevant, three not. */
export function figures(): FigureOut[] {
  return [
    figure(1, { anchor_line: 18, caption: "Intrusion timeline" }),
    figure(2, { anchor_line: 42, caption: "Staging host directory listing" }),
    figure(3, {
      anchor_line: 109,
      caption: "Section mapping and thread context write",
      relevance_source: "operator",
    }),
    figure(4, {
      anchor_line: 133,
      caption: "Signature details of the modified release",
      relevance_source: "operator",
    }),
    figure(5, { anchor_line: 1, caption: "Publisher logo", relevance: "irrelevant", relevance_source: "heuristic", width: 48, height: 48 }),
    figure(6, { anchor_line: 3, caption: "Author portrait", relevance: "irrelevant", relevance_source: "heuristic", width: 60, height: 60 }),
    figure(7, { anchor_line: 398, caption: "Product banner", relevance: "irrelevant", relevance_source: "model" }),
  ];
}

const CAPTURE: NonNullable<FigureList["capture"]> = {
  references: 8,
  captured: 7,
  duplicates: 1,
  skipped: {},
};

export function figureList(list: FigureOut[] = figures()): FigureList {
  return { figures: list, capture: CAPTURE };
}

/** `GET /reports/{id}/figures/{ordinal}` for a figure of `list`; a number
    it does not have is the report fixture's figure under that number, as
    the tests of the evidence tab were answered before. */
export function figureDetail(ordinal: number, list: FigureOut[] = figures()): FigureDetail {
  const row = list.find((one) => one.ordinal === ordinal);
  if (row === undefined) return { ...FIGURE, id: 30 + ordinal, ordinal };
  const known = row.relevance === "relevant" ? texts()[ordinal] : undefined;
  return {
    ...row,
    description: known?.description ?? (row.relevance === "relevant" ? `Description of figure ${ordinal}.` : null),
    ocr_text: known?.ocr_text ?? null,
  };
}

/** The figure a call names. */
export const ordinalOf = (call: Call) => Number(call.params["ordinal"]);

/** A hundred relevant figures, each on its own line. */
export function hundred(): FigureOut[] {
  return Array.from({ length: 100 }, (_, index) =>
    figure(index + 1, { id: 1000 + index + 1, anchor_line: index + 1, caption: `Figure number ${index + 1}` }),
  );
}
