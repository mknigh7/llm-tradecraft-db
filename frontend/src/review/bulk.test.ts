import { expect, test } from "vitest";
import { ApiError } from "../api/error";
import {
  bulkButtons,
  bulkLines,
  bulkText,
  bulkTitle,
  outcomeWords,
  pickLabel,
  progressWords,
  selectedWords,
  sendEach,
} from "./bulk";

test("the bar's words", () => {
  expect(selectedWords(0)).toBe("None selected");
  expect(selectedWords(1)).toBe("1 selected");
  expect(selectedWords(1200)).toBe("1,200 selected");
  expect(pickLabel("Loader chain")).toBe('Select "Loader chain"');
});

test("the questions, for one report and for several", () => {
  expect(bulkTitle("confirm", 1)).toBe("Confirm and freeze the text of 1 report?");
  expect(bulkTitle("confirm", 3)).toBe("Confirm and freeze the text of 3 reports?");
  expect(bulkTitle("reject", 1)).toBe("Reject 1 report?");
  expect(bulkTitle("reject", 3)).toBe("Reject 3 reports?");
  expect(bulkText("confirm", 1)).toMatch(/^Its draft is confirmed as it is saved now/);
  expect(bulkText("confirm", 3)).toMatch(/^Each draft is confirmed as it is saved now/);
  expect(bulkText("reject", 1)).toBe("The report is removed for good. This cannot be undone.");
  expect(bulkText("reject", 3)).toBe("The reports are removed for good. This cannot be undone.");
  expect(bulkLines("confirm", 3)).toEqual([
    "Figure capture starts straight away.",
    "Each report comes back to this queue once, for figure selection.",
    "A draft that was saved again since this list was read is not confirmed.",
  ]);
  expect(bulkLines("confirm", 1)[1]).toBe(
    "The report comes back to this queue once, for figure selection.",
  );
  expect(bulkLines("reject", 1)).toEqual([
    "The original file, the text and everything made from them are deleted.",
    "A job running for the report is stopped.",
  ]);
  expect(bulkLines("reject", 2)).toEqual([
    "The original files, the texts and everything made from them are deleted.",
    "A job running for one of them is stopped.",
  ]);
  expect(bulkButtons("confirm", 1)).toEqual({ keep: "Keep it waiting", send: "Confirm and freeze" });
  expect(bulkButtons("confirm", 3)).toEqual({
    keep: "Keep them waiting",
    send: "Confirm and freeze 3",
  });
  expect(bulkButtons("reject", 1)).toEqual({ keep: "Keep the report", send: "Delete 1 report" });
  expect(bulkButtons("reject", 3)).toEqual({ keep: "Keep the reports", send: "Delete 3 reports" });
  expect(progressWords("confirm", 3, 12)).toBe("Confirming 3 of 12…");
  expect(progressWords("reject", 1, 2)).toBe("Deleting 1 of 2…");
});

test("what a run came to", () => {
  expect(outcomeWords("confirm", 3, 0, 0)).toEqual({
    done: "3 texts were confirmed and frozen.",
    refused: null,
    left: null,
  });
  expect(outcomeWords("confirm", 1, 2, 0)).toEqual({
    done: "1 text was confirmed and frozen.",
    refused: "2 reports were not confirmed:",
    left: null,
  });
  expect(outcomeWords("reject", 0, 1, 4)).toEqual({
    done: "No report is known to be deleted.",
    refused: "1 report was not deleted:",
    left: "The run stopped with 4 reports left; those still listed stay selected.",
  });
  expect(outcomeWords("reject", 2, 0, 1)).toEqual({
    done: "2 reports were deleted.",
    refused: null,
    left: "The run stopped with 1 report left; those still listed stay selected.",
  });
  expect(outcomeWords("confirm", 0, 0, 2).done).toBe("No report is known to be confirmed.");
  expect(outcomeWords("confirm", 0, 2, 0).done).toBe("No report was confirmed.");
});

const error = (status: number, code: string, message: string) => new ApiError(status, code, message);

test("a run sends one request for each row, in order, one at a time", async () => {
  const sent: number[] = [];
  const steps: number[] = [];
  let under = 0;
  const result = await sendEach(
    [4, 5, 6],
    async (row) => {
      expect(under).toBe(0);
      under += 1;
      await Promise.resolve();
      sent.push(row);
      under -= 1;
    },
    (index) => steps.push(index),
  );
  expect(sent).toEqual([4, 5, 6]);
  expect(steps).toEqual([0, 1, 2]);
  expect(result).toEqual({ done: [4, 5, 6], refused: [], stopped: null, left: [] });
});

test("a refusal about one report is recorded with the service's words, and the run goes on", async () => {
  const result = await sendEach(
    [1, 2, 3, 4],
    (row) =>
      row === 2
        ? Promise.reject(error(409, "conflict", "The draft has changed."))
        : row === 3
          ? Promise.reject(error(404, "not_found", "Report not found."))
          : Promise.resolve(),
    () => undefined,
  );
  expect(result).toEqual({
    done: [1, 4],
    refused: [
      { row: 2, text: "The draft has changed." },
      { row: 3, text: "Report not found." },
    ],
    stopped: null,
    left: [],
  });
});

test.each([
  [429, "rate_limited"],
  [503, "unavailable"],
  [500, "internal"],
  [0, "no_answer"],
  [401, "unauthenticated"],
  [403, "forbidden"],
])("a failure that is not about one report (%i %s) stops the run", async (status, code) => {
  const sent: number[] = [];
  const failure = error(status, code, "said");
  const result = await sendEach(
    [1, 2, 3],
    (row) => {
      sent.push(row);
      return row === 2 ? Promise.reject(failure) : Promise.resolve();
    },
    () => undefined,
  );
  expect(sent).toEqual([1, 2]);
  expect(result).toEqual({ done: [1], refused: [], stopped: failure, left: [2, 3] });
});

test("a fault of the page stops the run too", async () => {
  const fault = new TypeError("not an answer");
  const result = await sendEach([1, 2], () => Promise.reject(fault), () => undefined);
  expect(result).toEqual({ done: [], refused: [], stopped: fault, left: [1, 2] });
});

test("a run that is told to stop sends nothing more", async () => {
  const sent: number[] = [];
  const result = await sendEach(
    [1, 2, 3],
    (row) => {
      sent.push(row);
      return Promise.resolve();
    },
    () => undefined,
    () => sent.length < 1,
  );
  expect(sent).toEqual([1]);
  expect(result).toEqual({ done: [1], refused: [], stopped: null, left: [2, 3] });
});
