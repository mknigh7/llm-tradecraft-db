// What became of each test of a real-API run, for `scripts/e2e.sh real`
// to say at the end of all its runs (the reads and the write scenarios of
// each browser are a run each). Lines are appended to the file
// LTDB_E2E_RESULTS names, tab-separated. For a test, when it is over:
//
//   outcome  project  file  title
//
// The outcome is Playwright's: "expected" (passed), "flaky" (failed, then
// passed when it was tried again), "unexpected" (failed every time) or
// "skipped"; and two of this file's for a run that was cut short:
// "interrupted" and "not run". A test that passed, or failed for the last
// time, is written down at once, so a run that dies leaves what it had
// found; the others are written at the end of the run. The last line of a
// run that came to its end is
//
//   done  project
//
// and a run without it broke off, whatever else it wrote.
import { appendFileSync } from "node:fs";
import { relative } from "node:path";
import type {
  FullConfig,
  Reporter,
  Suite,
  TestCase,
  TestResult,
} from "@playwright/test/reporter";

const oneLine = (text: string) => text.replace(/[\t\r\n]+/g, " ");

/** What a test came to that was not written down when it ended. */
function atEnd(test: TestCase): string {
  const last = test.results.at(-1);
  if (last === undefined) return "not run";
  if (last.status === "interrupted") return "interrupted";
  // Skipped by Playwright and never run after all, not by the test itself.
  if (last.status === "skipped" && test.expectedStatus !== "skipped") return "not run";
  // It failed and was to be tried again, and the run ended first.
  if (last.status !== "skipped" && last.status !== test.expectedStatus && last.retry < test.retries) {
    return "interrupted";
  }
  return test.outcome();
}

export default class Results implements Reporter {
  private readonly to = process.env.LTDB_E2E_RESULTS;
  private root = "";
  private suite: Suite | null = null;
  private readonly written = new Set<TestCase>();

  private write(fields: string[]): void {
    if (this.to) appendFileSync(this.to, `${fields.map(oneLine).join("\t")}\n`);
  }

  private settle(test: TestCase, outcome: string): void {
    if (this.written.has(test)) return;
    this.written.add(test);
    this.write([
      outcome,
      test.parent.project()?.name ?? "",
      relative(this.root, test.location.file),
      test.title,
    ]);
  }

  onBegin(config: FullConfig, suite: Suite): void {
    this.root = config.rootDir;
    this.suite = suite;
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    // Only what nothing more can become of. A failure is tried again
    // unless it was the last try. A skip may be Playwright's own, of a
    // test it will still run (its worker died before it), and a run that
    // was cut short may be either: those wait for the end.
    if (result.status === "skipped" || result.status === "interrupted") return;
    if (result.status !== test.expectedStatus && result.retry < test.retries) return;
    this.settle(test, test.outcome());
  }

  onEnd(): void {
    const projects = new Set<string>();
    for (const test of this.suite?.allTests() ?? []) {
      projects.add(test.parent.project()?.name ?? "");
      this.settle(test, atEnd(test));
    }
    this.write(["done", [...projects].join(" ")]);
  }

  printsToStdio(): boolean {
    return false;
  }
}
