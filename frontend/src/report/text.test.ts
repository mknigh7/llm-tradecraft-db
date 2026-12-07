// The service's numbered text as lines, and without its numbers.
import { expect, test } from "vitest";
import { around, numberedLines, withoutNumbers } from "./text";

test("numbered lines are read with their numbers, an empty line included", () => {
  expect(numberedLines("L000095: ### Stage two\nL000096: The second stage\nL000097: \nL000098:")).toEqual([
    { n: 95, text: "### Stage two" },
    { n: 96, text: "The second stage" },
    { n: 97, text: "" },
    { n: 98, text: "" },
  ]);
});

test("a line keeps its own spaces and anything that looks like a number inside it", () => {
  expect(numberedLines("L000007:   indented L000001: x")).toEqual([
    { n: 7, text: "  indented L000001: x" },
  ]);
  expect(numberedLines("L1234567: beyond six digits")).toEqual([{ n: 1234567, text: "beyond six digits" }]);
});

test("a line with no number is not a line of the report", () => {
  expect(numberedLines("<<< figure F1 >>>\nDescription: x\n<<< end figure F1 >>>")).toEqual([]);
  expect(numberedLines("")).toEqual([]);
});

test("the enriched text loses its numbers and keeps each figure's block as it is", () => {
  const text = [
    "L000001: # Title",
    "L000002: ",
    "L000003: ![Figure 1](F1)",
    "<<< figure F1 >>>",
    "Description: a timeline",
    "L000009: text of the figure that looks numbered",
    "<<< end figure F1 >>>",
    "L000004: after <b>the</b> figure",
  ].join("\n");
  expect(withoutNumbers(text)).toBe(
    [
      "# Title",
      "",
      "![Figure 1](F1)",
      "<<< figure F1 >>>",
      "Description: a timeline",
      "L000009: text of the figure that looks numbered",
      "<<< end figure F1 >>>",
      "after <b>the</b> figure",
    ].join("\n"),
  );
});

test("a line of the report that quotes a figure marker is a line, not a marker", () => {
  expect(withoutNumbers("L000001: <<< figure F1 >>>\nL000002: next")).toBe("<<< figure F1 >>>\nnext");
});

test("the lines asked for around a citation: one before and one after, from line 1", () => {
  expect(around(96, 117)).toBe("95-118");
  expect(around(104, 104)).toBe("103-105");
  expect(around(104, null)).toBe("103-105");
  expect(around(1, 3)).toBe("1-4");
  expect(around(9, 4)).toBe("8-10");
});
