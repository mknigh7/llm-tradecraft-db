// Confirm text: what the page says and works out (text.ts).
import { describe, expect, it } from "vitest";
import type { ReportRow } from "../api/client";
import { deleteLines } from "../report/words";
import {
  confirmedWords,
  downloadWords,
  DRAFTS_QUERY,
  draftWords,
  findAll,
  followMode,
  freezeWords,
  gutter,
  lineCount,
  linesWords,
  matchFrom,
  matchWords,
  metaWords,
  barWords,
  previewWords,
  sideWords,
  textIs,
  nextWords,
  notWaiting,
  placeOf,
  placeWords,
  rejectLines,
  step,
  withdrawnWords,
} from "./text";

const row = (id: number, updated: string) => ({ id, updated_at: updated });

describe("the lines of a text", () => {
  it("are what stands between line feeds, as the service counts them", () => {
    expect(lineCount("")).toBe(1);
    expect(lineCount("one")).toBe(1);
    expect(lineCount("one\ntwo")).toBe(2);
    // A line feed at the end starts a line: the service keeps it.
    expect(lineCount("one\ntwo\n")).toBe(3);
    expect(lineCount("\n\n")).toBe(3);
    const long = Array.from({ length: 50_000 }, () => "x").join("\n");
    expect(lineCount(long)).toBe(long.split("\n").length);
  });

  it("are numbered in the gutter, one number for each", () => {
    expect(gutter(1, 1)).toBe("1");
    expect(gutter(1, 3)).toBe("1\n2\n3");
    expect(gutter(9, 11)).toBe("9\n10\n11");
    expect(gutter(5, 4)).toBe("");
  });

  it("are counted in words", () => {
    expect(linesWords(1)).toBe("1 line");
    expect(linesWords(412)).toBe("412 lines");
    expect(linesWords(5000)).toBe("5,000 lines");
    expect(draftWords(412, "editable")).toBe("· editable · 412 lines");
    expect(draftWords(1, "confirmed")).toBe("· confirmed · 1 line");
    expect(draftWords(2, "read only")).toBe("· read only · 2 lines");
  });
});

describe("the line under the title", () => {
  const report = {
    publisher: "Sample Publisher One",
    published_on: "2026-11-06",
    mime_type: "application/pdf",
  };

  it("is as the artboard writes it", () => {
    expect(metaWords(report, 412)).toBe(
      "Sample Publisher One · published 2026-11-06 · PDF · converted to 412 lines of Markdown",
    );
  });

  it("leaves out what the report does not have, and the count until the conversion is read", () => {
    expect(metaWords(report, null)).toBe("Sample Publisher One · published 2026-11-06 · PDF");
    expect(metaWords({ publisher: null, published_on: null, mime_type: null }, 1)).toBe(
      "converted to 1 line of Markdown",
    );
    expect(metaWords({ publisher: null, published_on: null, mime_type: "text/html; charset=utf-8" }, null)).toBe(
      "web page",
    );
    expect(metaWords({ publisher: "P", published_on: null, mime_type: "application/zip" }, null)).toBe("P");
  });

  it("names the feed of a report a feed made, after its kind", () => {
    expect(metaWords({ ...report, mime_type: "text/html" }, 30, "Sample feed one")).toBe(
      "Sample Publisher One · published 2026-11-06 · web page · from the feed Sample feed one · converted to 30 lines of Markdown",
    );
    expect(metaWords(report, null, "")).toBe("Sample Publisher One · published 2026-11-06 · PDF");
  });

  it("names the download by the kind of file", () => {
    expect(downloadWords("application/pdf")).toBe("Download original PDF");
    expect(downloadWords("Application/PDF; x=1")).toBe("Download original PDF");
    expect(downloadWords("text/html")).toBe("Download original");
    expect(downloadWords(null)).toBe("Download original");
  });
});

describe("a report's place among the drafts", () => {
  // As the service lists them: newest first.
  const rows = [
    row(224, "2026-11-13T04:00:00Z"),
    row(221, "2026-11-12T10:00:00Z"),
    row(218, "2026-11-10T10:00:00Z"),
    row(216, "2026-11-09T10:00:00Z"),
  ];

  it("is counted from the longest wait, as the queue lists them", () => {
    expect(placeOf(rows, 216)).toEqual({ at: 1, of: 4, next: { id: 218, at: 2 } });
    expect(placeOf(rows, 221)).toEqual({ at: 3, of: 4, next: { id: 224, at: 4 } });
    expect(placeOf(rows, 224)).toEqual({ at: 4, of: 4, next: null });
  });

  it("is unknown for a report the list does not have", () => {
    expect(placeOf(rows, 7)).toEqual({ at: null, of: 4, next: null });
    expect(placeOf([], 7)).toEqual({ at: null, of: 0, next: null });
  });

  it("orders reports that came to wait at one moment by their numbers", () => {
    const same = [row(9, "2026-11-09T10:00:00Z"), row(3, "2026-11-09T10:00:00Z")];
    expect(placeOf(same, 3).next).toEqual({ id: 9, at: 2 });
  });

  it("is said as the artboard says it", () => {
    expect(placeWords(placeOf(rows, 216))).toBe("Text to confirm · 1 of 4");
    expect(placeWords(placeOf(rows, 7))).toBe("Text to confirm");
    expect(placeWords(null)).toBe("Text to confirm");
    expect(nextWords({ at: 2 }, 4)).toBe("Next draft · 2 of 4");
  });

  it("is asked for as the queue asks for its drafts", () => {
    expect(DRAFTS_QUERY).toEqual({ state: "awaiting_review", limit: 200 });
  });
});

describe("the words of the confirmation", () => {
  it("count the lines that are frozen", () => {
    expect(freezeWords(412)).toBe(
      "All 412 lines are frozen as they are now. Every behavior and citation will point at these line numbers, so the text cannot be edited afterwards.",
    );
    expect(freezeWords(1)).toMatch(/^The one line is frozen as it is now\. /);
    expect(freezeWords(5000)).toMatch(/^All 5,000 lines /);
    expect(confirmedWords(412)).toBe("412 lines are frozen and figure capture has started.");
    expect(confirmedWords(1)).toBe("1 line is frozen and figure capture has started.");
    expect(confirmedWords(null)).toBe("The text is frozen and figure capture has started.");
  });

  it("say why a text can no longer be sent", () => {
    expect(withdrawnWords("moved")).toMatch(/^This report is no longer awaiting review, /);
    expect(withdrawnWords("deleted")).toMatch(/^This report no longer exists, /);
    expect(withdrawnWords("role")).toMatch(/an operator key is needed/);
    expect(withdrawnWords("no key")).toMatch(/^No key is in use, /);
    for (const why of ["moved", "deleted", "role", "no key"] as const)
      expect(withdrawnWords(why)).toMatch(/It stays here to read and copy\.$/);
  });
});

describe("the lines of 'Reject this report?'", () => {
  const report = { summary: null, campaigns: [] };

  it("are what the report's deletion takes, as its own page says it", () => {
    expect(rejectLines(report, false)).toEqual(deleteLines(report));
    expect(rejectLines(report, false)[0]).toBe(
      "The original file, the text, the figures and everything extracted from them are deleted.",
    );
  });

  it("say first that text which is not saved goes with the report", () => {
    expect(rejectLines(report, true)).toEqual([
      "The text you changed is not saved, and is lost with the report.",
      ...deleteLines(report),
    ]);
  });
});

describe("a report whose text is not waiting", () => {
  const report = (state: ReportRow["state"], confirmed: string | null = null) => ({
    id: 7,
    state,
    confirmed_at: confirmed,
  });

  it("says what it waits for instead, and where the report has something to show", () => {
    expect(notWaiting(report("ingesting"))).toEqual({
      head: "This report's text is not waiting to be confirmed",
      text: "The report is still being fetched and converted. Its text can be reviewed when that is done.",
      to: "/reports/7",
    });
    expect(notWaiting(report("failed")).text).toBe("The report failed before its text could be reviewed.");
    expect(notWaiting(report("ready", "2026-11-12"))).toMatchObject({
      text: "Its text was confirmed on 2026-11-12 and is frozen.",
      to: "/reports/7/text",
    });
    // A report that failed after its text was confirmed has a text to show.
    expect(notWaiting(report("failed", "2026-11-12")).to).toBe("/reports/7/text");
  });
});

describe("how the report is followed", () => {
  const report = (state: ReportRow["state"], job: string | null) => ({
    state,
    latest_job:
      job === null ? null : ({ id: 1, kind: "ingest", state: job, error: null } as ReportRow["latest_job"]),
  });

  it("is slowly while it awaits review, fast while a job is under way, and not otherwise", () => {
    expect(followMode(report("awaiting_review", "succeeded"))).toBe("idle");
    expect(followMode(report("awaiting_review", null))).toBe("idle");
    expect(followMode(report("capturing_figures", "queued"))).toBe("active");
    expect(followMode(report("capturing_figures", "running"))).toBe("active");
    expect(followMode(report("awaiting_figure_selection", "succeeded"))).toBe("off");
    expect(followMode(report("failed", "failed"))).toBe("off");
    expect(followMode(report("ready", "succeeded"))).toBe("off");
  });
});

describe("Find", () => {
  const text = "The installer\nwrites an Installer\n\ninstaller.installer";

  it("finds every place, ignoring case, with its line", () => {
    expect(findAll(text, "installer")).toEqual([
      { start: 4, end: 13, line: 1 },
      { start: 24, end: 33, line: 2 },
      { start: 35, end: 44, line: 4 },
      { start: 45, end: 54, line: 4 },
    ]);
    expect(findAll(text, "INSTALLER")).toHaveLength(4);
  });

  it("finds nothing for an empty query or words that are not there", () => {
    expect(findAll(text, "")).toEqual([]);
    expect(findAll(text, "driver")).toEqual([]);
    expect(findAll("", "x")).toEqual([]);
  });

  it("takes the query as it is written, not as a pattern", () => {
    expect(findAll("a.b a*b (a)", ".")).toEqual([{ start: 1, end: 2, line: 1 }]);
    expect(findAll("a.b a*b (a)", "(a)")).toEqual([{ start: 8, end: 11, line: 1 }]);
    expect(findAll("C:\\ProgramData\\x", "\\programdata\\")).toHaveLength(1);
  });

  it("does not count a match twice where matches would overlap", () => {
    expect(findAll("aaaa", "aa")).toEqual([
      { start: 0, end: 2, line: 1 },
      { start: 2, end: 4, line: 1 },
    ]);
  });

  it("finds a match that spans a line feed, on the line it starts on", () => {
    expect(findAll("one\ntwo\nthree", "two\nthree")).toEqual([{ start: 4, end: 13, line: 2 }]);
  });

  it("keeps its places right in a text whose lower case has another length", () => {
    // "İ" in lower case is two characters.
    const turkish = "İstanbul and istanbul";
    const found = findAll(turkish, "istanbul");
    expect(found).toEqual([{ start: 13, end: 21, line: 1 }]);
    expect(turkish.slice(found[0]!.start, found[0]!.end)).toBe("istanbul");
  });

  it("stops counting at its limit", () => {
    expect(findAll("x".repeat(100), "x", 10)).toHaveLength(10);
  });

  it("says how many there are and which one is shown", () => {
    expect(matchWords(0, null)).toBe("No matches");
    expect(matchWords(4, null)).toBe("4");
    expect(matchWords(4, 0)).toBe("1 of 4");
    expect(matchWords(12, 11)).toBe("12 of 12");
    expect(matchWords(5000, 2)).toBe("3 of 5,000 or more");
    expect(matchWords(10, null, 10)).toBe("10 or more");
  });

  it("steps to the next and the one before, going round", () => {
    expect(step(0, null, 1)).toBeNull();
    expect(step(4, null, 1)).toBe(0);
    expect(step(4, null, -1)).toBe(3);
    expect(step(4, 0, 1)).toBe(1);
    expect(step(4, 3, 1)).toBe(0);
    expect(step(4, 0, -1)).toBe(3);
    expect(step(1, 0, 1)).toBe(0);
  });

  it("starts from the caret", () => {
    const matches = findAll(text, "installer");
    expect(matchFrom(matches, 0)).toBe(0);
    expect(matchFrom(matches, 5)).toBe(1);
    expect(matchFrom(matches, 24)).toBe(1);
    expect(matchFrom(matches, 46)).toBe(0);
    expect(matchFrom([], 0)).toBeNull();
  });
});

describe("what the text on the page is", () => {
  it("is the operator's while it differs from the saved draft", () => {
    expect(textIs("a!", "a", "a")).toBe("unsaved");
    expect(textIs("a", "b", "a")).toBe("unsaved");
  });

  it("is the conversion while the saved draft is the converter's output", () => {
    expect(textIs("a", "a", "a")).toBe("unedited");
  });

  it("is a saved draft once it differs, and until the conversion is read", () => {
    expect(textIs("b", "b", "a")).toBe("saved");
    expect(textIs("a", "a", null)).toBe("saved");
  });

  it("is said in the bar", () => {
    expect(barWords("unsaved")).toBe("Not saved yet. Models see nothing until you confirm.");
    expect(barWords("saved")).toBe("Draft saved. Models see nothing until you confirm.");
    expect(barWords("unedited")).toBe(
      "This is the conversion, not edited. Models see nothing until you confirm.",
    );
  });

  it("is said beside Preview", () => {
    expect(previewWords("unedited", "editable")).toBe("· the text as it will be shown · not edited");
    expect(previewWords("saved", "editable")).toBe("· the saved draft as it will be shown");
    expect(previewWords("unsaved", "editable")).toBe(
      "· your text as it will be shown · changes not saved",
    );
    expect(previewWords("unsaved", "read only")).toBe(
      "· your text as it will be shown · changes not saved",
    );
    expect(previewWords("saved", "read only")).toBe("· read only · the draft as it will be shown");
    expect(previewWords("unsaved", "confirmed")).toBe("· the confirmed text");
  });

  it("is said beside the two buttons next to the editor", () => {
    expect(sideWords("preview")).toBe("follows the draft as you type");
    expect(sideWords("converted")).toBe("read only · not changed by your edits");
  });
});
