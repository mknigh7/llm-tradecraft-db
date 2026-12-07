// What the two review pages work out the same way (place.ts).
import { describe, expect, it } from "vitest";
import { followWhile, nextLine, placeLine, placeOf } from "./place";

const row = (id: number, updated: string) => ({ id, updated_at: updated });

describe("a report's place among those that wait", () => {
  const rows = [
    row(224, "2026-11-13T04:00:00Z"),
    row(221, "2026-11-12T10:00:00Z"),
    row(218, "2026-11-10T10:00:00Z"),
    row(216, "2026-11-09T10:00:00Z"),
  ];

  it("is counted from the longest wait, with the report after it", () => {
    expect(placeOf(rows, 216)).toEqual({ at: 1, of: 4, next: { id: 218, at: 2 } });
    expect(placeOf(rows, 221)).toEqual({ at: 3, of: 4, next: { id: 224, at: 4 } });
    expect(placeOf(rows, 224)).toEqual({ at: 4, of: 4, next: null });
  });

  it("is unknown for a report the list does not have", () => {
    expect(placeOf(rows, 9)).toEqual({ at: null, of: 4, next: null });
    expect(placeOf([], 9)).toEqual({ at: null, of: 0, next: null });
  });

  it("breaks a tie of the wait by the report's number", () => {
    const tied = [row(7, "2026-11-09T10:00:00Z"), row(5, "2026-11-09T10:00:00Z")];
    expect(placeOf(tied, 5).next).toEqual({ id: 7, at: 2 });
  });

  it("is written after what the reports wait for", () => {
    expect(placeLine("Figures to select", placeOf(rows, 216))).toBe("Figures to select · 1 of 4");
    expect(placeLine("Figures to select", placeOf(rows, 9))).toBe("Figures to select");
    expect(placeLine("Text to confirm", null)).toBe("Text to confirm");
    expect(nextLine("Next report", { at: 2 }, 1204)).toBe("Next report · 2 of 1,204");
  });
});

describe("how a review page follows its report", () => {
  const job = (state: "queued" | "running" | "succeeded" | "failed" | "cancelled") => ({
    id: 1,
    kind: "figure_capture" as const,
    state,
    error: null,
  });

  it("every 30 seconds while the report waits for the operator in the page's state", () => {
    expect(
      followWhile("awaiting_figure_selection", {
        state: "awaiting_figure_selection",
        latest_job: job("succeeded"),
      }),
    ).toBe("idle");
    expect(followWhile("awaiting_review", { state: "awaiting_review", latest_job: null })).toBe("idle");
  });

  it("every 5 seconds while its newest job is queued or running, whatever its state", () => {
    expect(followWhile("awaiting_figure_selection", { state: "enriching", latest_job: job("queued") })).toBe(
      "active",
    );
    expect(
      followWhile("awaiting_figure_selection", {
        state: "awaiting_figure_selection",
        latest_job: job("running"),
      }),
    ).toBe("active");
  });

  it("not at all once the report has moved on and nothing is under way", () => {
    expect(followWhile("awaiting_figure_selection", { state: "ready", latest_job: job("succeeded") })).toBe("off");
    expect(followWhile("awaiting_figure_selection", { state: "awaiting_review", latest_job: null })).toBe("off");
    expect(followWhile("awaiting_review", { state: "failed", latest_job: job("failed") })).toBe("off");
  });
});
