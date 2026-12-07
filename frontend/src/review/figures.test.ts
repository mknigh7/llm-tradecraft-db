// Select figures: what the page says and works out (figures.ts).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { FigureRow, ReportState } from "../api/client";
import {
  anchorWords,
  blockedWords,
  confirmedWords,
  confirmWords,
  countsOf,
  DECISION,
  DROP,
  FIGURES_QUERY,
  following,
  followMode,
  KEEP,
  metaLine,
  metaWords,
  nextWords,
  noteOf,
  notWaiting,
  placeWords,
  reasonWords,
  sizeWords,
  skippedWords,
  step,
  viewerLabel,
  viewerTitle,
  withdrawnWords,
  withStored,
  type Seen,
} from "./figures";

const document = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "..", "openapi.json"), "utf8"),
) as { components: { schemas: Record<string, { enum?: string[]; properties?: Record<string, { enum?: string[] }> }> } };
const members = (name: string) => document.components.schemas[name]!.enum!;

function figure(ordinal: number, more: Partial<FigureRow> = {}): FigureRow {
  return {
    id: 700 + ordinal,
    ordinal,
    anchor_line: ordinal * 10,
    caption: `Figure ${ordinal}`,
    source_url: null,
    width: 1280,
    height: 720,
    relevance: "undecided",
    relevance_source: null,
    ...more,
  };
}

const kept = (ordinal: number) => figure(ordinal, { relevance: "relevant", relevance_source: "operator" });

describe("what the page asks for and sends", () => {
  it("the reports that wait are the queue's own request", () => {
    expect(FIGURES_QUERY).toEqual({ state: "awaiting_figure_selection", limit: 200 });
  });

  it("'Keep' and 'Drop' are the two values the service takes", () => {
    expect([KEEP, DROP].sort()).toEqual(
      [...document.components.schemas["RelevanceIn"]!.properties!["relevance"]!.enum!].sort(),
    );
    expect(KEEP).toBe("relevant");
    expect(DROP).toBe("irrelevant");
  });

  it("the report is followed while it awaits figure selection or has a job under way", () => {
    expect(followMode({ state: "awaiting_figure_selection", latest_job: null })).toBe("idle");
    expect(
      followMode({
        state: "enriching",
        latest_job: { id: 1, kind: "figure_enrichment", state: "queued", error: null },
      }),
    ).toBe("active");
    expect(followMode({ state: "ready", latest_job: null })).toBe("off");
  });
});

describe("the figures as the page holds them", () => {
  const list = [figure(1), figure(2), figure(3)];

  it("are the list's while nothing was stored", () => {
    expect(withStored(list, 5, new Map())).toEqual(list);
  });

  it("have a decision stored after the list was asked for, whenever the list arrives", () => {
    const stored = new Map([[701, { figure: kept(1), at: 6 }]]);
    const held = withStored(list, 5, stored);
    expect(held.map((one) => one.relevance)).toEqual(["relevant", "undecided", "undecided"]);
    expect(held[0]!.relevance_source).toBe("operator");
  });

  it("are the list's again once a list asked after the decision was stored has arrived", () => {
    const stored = new Map([[701, { figure: kept(1), at: 6 }]]);
    // Decided otherwise by another client meanwhile: the newer list says so.
    const newer = [figure(1, { relevance: "irrelevant", relevance_source: "operator" }), figure(2)];
    expect(withStored(newer, 7, stored)[0]!.relevance).toBe("irrelevant");
  });

  it("each decision is weighed against the list by itself", () => {
    const stored = new Map([
      [701, { figure: kept(1), at: 4 }],
      [702, { figure: kept(2), at: 8 }],
    ]);
    expect(withStored(list, 6, stored).map((one) => one.relevance)).toEqual([
      "undecided",
      "relevant",
      "undecided",
    ]);
  });

  it("never show a figure the list does not have, and keep the list's order", () => {
    const stored = new Map([[999, { figure: figure(9, { id: 999 }), at: 9 }]]);
    expect(withStored(list, 1, stored).map((one) => one.id)).toEqual([701, 702, 703]);
  });

  it("a stored decision belongs to the row it was stored for, not to its number", () => {
    const stored = new Map([[701, { figure: kept(1), at: 9 }]]);
    const recaptured = [figure(1, { id: 801 })];
    expect(withStored(recaptured, 1, stored)[0]!.relevance).toBe("undecided");
  });
});

describe("the bar", () => {
  it("counts the kept, the dropped and the undecided", () => {
    expect(countsOf([])).toEqual({ kept: 0, dropped: 0, undecided: 0 });
    expect(
      countsOf([kept(1), kept(2), figure(3), figure(4, { relevance: "irrelevant", relevance_source: "heuristic" })]),
    ).toEqual({ kept: 2, dropped: 1, undecided: 1 });
  });

  it("every relevance of the API is counted", () => {
    for (const relevance of members("FigureRelevance")) {
      const counts = countsOf([figure(1, { relevance: relevance as FigureRow["relevance"] })]);
      expect(counts.kept + counts.dropped + counts.undecided).toBe(1);
      expect(DECISION[relevance as FigureRow["relevance"]]).toMatch(/^[A-Z]/);
    }
  });

  it("says what is still to decide", () => {
    expect(blockedWords(6)).toBe("Decide the remaining 6 figures to continue.");
    expect(blockedWords(1)).toBe("Decide the remaining figure to continue.");
  });

  it("names the figures the confirmation has described", () => {
    expect(confirmWords(6)).toBe("Confirm selection · describe 6 figures");
    expect(confirmWords(1)).toBe("Confirm selection · describe 1 figure");
    expect(confirmWords(0)).toBe("Confirm selection · describe no figures");
  });

  it("says what follows the confirmation", () => {
    expect(confirmedWords(6)).toBe(
      "6 figures are being described, then extraction runs. Nothing more is needed from you on this report.",
    );
    expect(confirmedWords(1)).toBe(
      "1 figure is being described, then extraction runs. Nothing more is needed from you on this report.",
    );
    expect(confirmedWords(0)).toBe(
      "No figure was kept, so extraction runs next. Nothing more is needed from you on this report.",
    );
  });

  it("says where the report stands among those that wait", () => {
    expect(placeWords({ at: 1, of: 2, next: { id: 9, at: 2 } })).toBe("Figures to select · 1 of 2");
    expect(placeWords(null)).toBe("Figures to select");
    expect(nextWords({ at: 2 }, 2)).toBe("Next report · 2 of 2");
  });
});

describe("the line under the title", () => {
  const TAIL =
    "Kept figures get a description and a text transcription and become searchable. Dropped figures are stored but not described.";

  it("is the artboard's for its sample", () => {
    expect(
      metaWords("Sample Publisher One", { references: 9, captured: 7, duplicates: 1, skipped: { too_large: 1 } }),
    ).toBe(
      `Sample Publisher One · 9 image references found · 7 captured · 1 repeated image · 1 skipped (too large). ${TAIL}`,
    );
  });

  it("leaves out what is none, and follows its numbers", () => {
    expect(metaWords(null, { references: 1, captured: 1, duplicates: 0, skipped: {} })).toBe(
      `1 image reference found · 1 captured. ${TAIL}`,
    );
    expect(metaWords("A", { references: 1204, captured: 100, duplicates: 2, skipped: { over_limit: 1102 } })).toBe(
      `A · 1,204 image references found · 100 captured · 2 repeated images · 1,102 skipped (beyond the limit of references). ${TAIL}`,
    );
  });

  it("has no counts while the capture job's are not known", () => {
    expect(metaWords("A", null)).toBe(`A. ${TAIL}`);
    expect(metaWords(null, null)).toBe(TAIL);
  });

  it("counts the skipped by reason, in the order of the reasons", () => {
    expect(skippedWords({})).toBe("");
    expect(skippedWords({ too_large: 0 })).toBe("");
    expect(skippedWords({ too_large: 2, not_an_image: 1 })).toBe("3 skipped (1 not an image, 2 too large)");
  });

  it("has words for every reason the capture job gives, and shows another as it is", () => {
    for (const reason of [
      "too_large",
      "not_an_image",
      "invalid_reference",
      "unsupported_reference",
      "unreachable",
      "over_limit",
      "not_reached",
      "over_budget",
      "fetch_blocked",
      "fetch_failed",
      "fetch_status",
    ]) {
      expect(reasonWords(reason)).not.toContain("_");
      expect(reasonWords(reason)).not.toBe("");
    }
    expect(reasonWords("unreachable")).toBe("could not be reached");
    expect(reasonWords("fetch_status")).toBe("refused by its host");
    expect(reasonWords("a_reason_of_tomorrow")).toBe("a reason of tomorrow");
  });
});

describe("a figure's lines", () => {
  it("its number, its line and its size", () => {
    expect(metaLine(figure(1, { anchor_line: 18 }))).toBe("F1 · anchors at L18 · 1280×720");
    expect(metaLine(figure(2, { anchor_line: null }))).toBe("F2 · no line · 1280×720");
    expect(metaLine(figure(3, { anchor_line: 4, width: null, height: null }))).toBe("F3 · anchors at L4");
    expect(anchorWords({ anchor_line: 71 })).toBe("anchors at L71");
    expect(sizeWords({ width: 1100, height: null })).toBe("");
  });

  it("the viewer's label and title", () => {
    expect(viewerLabel(figure(3, { width: 1100, height: 420 }))).toBe("F3 · 1100×420");
    expect(viewerLabel(figure(3, { width: null }))).toBe("F3");
    expect(viewerTitle(3, 7)).toBe("Figure 3 of 7");
  });

  it("'←' and '→' go round the ends", () => {
    expect(step(7, 0, -1)).toBe(6);
    expect(step(7, 6, 1)).toBe(0);
    expect(step(7, 3, 1)).toBe(4);
    expect(step(1, 0, 1)).toBe(0);
  });

  it("after a decision the viewer goes to the next figure, and to none after the last", () => {
    expect(following(7, 0)).toBe(1);
    expect(following(7, 5)).toBe(6);
    expect(following(7, 6)).toBeNull();
    expect(following(1, 0)).toBeNull();
    expect(following(7, -1)).toBeNull();
  });
});

describe("a figure's note", () => {
  const none: Seen = { relevance: "undecided", relevance_source: null };
  const small: Seen = { relevance: "irrelevant", relevance_source: "heuristic" };
  const mineKept: Seen = { relevance: "relevant", relevance_source: "operator" };
  const mineDropped: Seen = { relevance: "irrelevant", relevance_source: "operator" };

  it("a figure not decided has no suggestion, in amber", () => {
    expect(noteOf(none, none, false)).toEqual({ text: "No suggestion", decided: false });
  });

  it("the capture job's heuristic is a suggested drop", () => {
    expect(noteOf(small, small, false)).toEqual({
      text: "Suggested drop · smaller than 64 pixels on one side",
      decided: true,
    });
  });

  it("the operator's decision says how it stands to what was suggested", () => {
    expect(noteOf(mineKept, none, true).text).toBe("Your decision · there was no suggestion");
    expect(noteOf(mineDropped, none, true).text).toBe("Your decision · there was no suggestion");
    expect(noteOf(mineKept, small, true).text).toBe("Your decision · suggestion was drop");
    // As suggested: the suggestion stays, as the artboard keeps it.
    expect(noteOf(mineDropped, small, true).text).toBe("Suggested drop · smaller than 64 pixels on one side");
    expect(noteOf(mineDropped, { relevance: "relevant", relevance_source: "model" }, true).text).toBe(
      "Your decision · suggestion was keep",
    );
  });

  it("a decision whose suggestion the page never saw is the operator's alone", () => {
    expect(noteOf(mineKept, mineDropped, true).text).toBe("Your decision");
    expect(noteOf(mineKept, undefined, true).text).toBe("Your decision");
  });

  it("an operator's decision that was not made on this page says only that", () => {
    expect(noteOf(mineKept, mineKept, false).text).toBe("Decided by an operator");
    expect(noteOf(mineKept, none, false).text).toBe("Decided by an operator");
  });

  it("every source of the API has its words, for a keep and for a drop", () => {
    for (const source of [...members("RelevanceSource"), null]) {
      for (const relevance of ["relevant", "irrelevant"] as const) {
        const seen = { relevance, relevance_source: source as Seen["relevance_source"] };
        const note = noteOf(seen, seen, false);
        expect(note.decided).toBe(true);
        expect(note.text).not.toBe("");
        expect(note.text).not.toBe("No suggestion");
      }
    }
    expect(noteOf({ relevance: "relevant", relevance_source: "model" }, undefined, false).text).toBe(
      "Suggested keep · by a model",
    );
    expect(noteOf({ relevance: "relevant", relevance_source: "heuristic" }, undefined, false).text).toBe(
      "Suggested keep",
    );
    expect(noteOf({ relevance: "irrelevant", relevance_source: null }, undefined, false).text).toBe("Dropped");
  });
});

describe("a report whose figures are not waiting", () => {
  it("has words for every state of the API, and the report's own page to open", () => {
    for (const state of members("ReportState") as ReportState[]) {
      if (state === "awaiting_figure_selection") continue;
      const said = notWaiting({ id: 7, state, confirmed_at: null });
      expect(said.head).toBe("This report's figures are not waiting to be selected");
      expect(said.text).not.toBe("");
      expect(said.to).toBe(state === "enriching" || state === "ready" ? "/reports/7/figures" : "/reports/7");
    }
  });

  it("says why nothing can be sent", () => {
    for (const why of ["moved", "deleted", "role", "no key", "refused"] as const) {
      expect(withdrawnWords(why)).toMatch(/\.$/);
    }
    expect(withdrawnWords("role")).toContain("an operator key is needed");
  });
});
