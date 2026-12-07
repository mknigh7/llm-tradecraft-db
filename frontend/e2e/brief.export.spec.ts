// "Copy as Markdown" and "Download .md" on a brief's page (design 8.6, "A
// brief as Markdown"): what each produces, compared with the export built
// from the same brief, and what the page says of it. The layout's rules are
// unit-tested in src/briefs/markdown.test.ts.
import { readFile } from "node:fs/promises";
import { briefFileName, briefMarkdown } from "../src/briefs/markdown";
import { brief, deletedBrief, ID, Service } from "./data/briefs";
import { READER } from "./data/keys";
import { expect, test } from "./fixtures";
import { action, exportNote, MARKUP, open, title, writes } from "./support/briefPage";

const COPIED =
  "Copied. The Markdown has the outline, every step with its citations, and the superseded marks.";
const NOT_COPIED =
  'Not copied: the browser did not allow this page to write to the clipboard. "Download .md" saves the same text.';

type Recorder = { texts: string[]; mode: "take" | "refuse" | "hold"; release?: () => void };

/** Stands in for the clipboard's `writeText`, in every browser alike: it
    records what the page wrote, and takes it, refuses it or holds it. */
async function recordClipboard(page: import("@playwright/test").Page, mode: Recorder["mode"] = "take") {
  await page.addInitScript((initial) => {
    const recorder: Recorder = { texts: [], mode: initial };
    (window as unknown as { __clipboard: Recorder }).__clipboard = recorder;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText(text: string) {
          recorder.texts.push(text);
          if (recorder.mode === "refuse") {
            return Promise.reject(new DOMException("Write permission denied.", "NotAllowedError"));
          }
          if (recorder.mode === "hold") {
            return new Promise<void>((resolve) => (recorder.release = resolve));
          }
          return Promise.resolve();
        },
      },
    });
  }, mode);
}

const written = (page: import("@playwright/test").Page) =>
  page.evaluate(() => (window as unknown as { __clipboard: Recorder }).__clipboard.texts);

test("'Copy as Markdown' writes the export to the clipboard from the press, once, and says so; by keyboard too", async ({
  page,
  api,
}) => {
  await recordClipboard(page);
  const service = await open(page, api);
  const expected = briefMarkdown(service.brief);
  await expect(exportNote(page)).toHaveCount(0);
  await action(page, "Copy as Markdown").click();
  await expect(exportNote(page)).toHaveText(COPIED);
  await expect(exportNote(page)).toHaveAttribute("role", "status");
  expect(await written(page)).toEqual([expected]);
  // What was written is the layout: its first lines, and one line feed at the end.
  expect(expected.startsWith("# November 2026 · Mail tenant takeover: emulation brief, version 3\n\nBrief 193, drafted 2026-11-09 by sample-model-2026-10, prompt v2.\n\n> A brief is a model's outline")).toBe(true);
  expect(expected).toContain("> 2 behaviors were superseded after the brief was drafted.\n");
  expect(expected.endsWith("- Report 226: OAuth application abuse in mail tenants\n")).toBe(true);

  await action(page, "Copy as Markdown").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  await expect.poll(() => written(page)).toEqual([expected, expected, expected]);
  // Nothing was asked of the service for it.
  expect(writes(api)).toEqual([]);
  expect(api.log().filter((line) => line.startsWith("GET /briefs/"))).toHaveLength(1);
});

test("the real clipboard holds the export, where the browser lets a test read it", async ({
  page,
  api,
  context,
  browserName,
}) => {
  // Chromium and Edge grant a test the clipboard; Firefox lets the page
  // write from a press, and does not let a test read it back.
  const readable = browserName === "chromium";
  if (readable) await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const service = await open(page, api);
  await action(page, "Copy as Markdown").click();
  await expect(exportNote(page)).toHaveText(COPIED);
  if (readable) {
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(briefMarkdown(service.brief));
  }
});

test("a copy the browser refuses says so, and a browser without a clipboard too", async ({ page, api }) => {
  await recordClipboard(page, "refuse");
  await open(page, api);
  await action(page, "Copy as Markdown").click();
  await expect(exportNote(page)).toHaveText(NOT_COPIED);
  await expect(exportNote(page)).toHaveAttribute("role", "alert");
  await expect(exportNote(page)).toHaveCSS("color", "rgb(255, 154, 143)");
  expect(await written(page)).toHaveLength(1);
  // A copy that works afterwards takes the refusal's place.
  await page.evaluate(() => {
    (window as unknown as { __clipboard: Recorder }).__clipboard.mode = "take";
  });
  await action(page, "Copy as Markdown").click();
  await expect(exportNote(page)).toHaveText(COPIED);

  // No clipboard at all: a page that is not served securely.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
  });
  await action(page, "Copy as Markdown").click();
  await expect(exportNote(page)).toHaveText(NOT_COPIED);
});

test("'Download .md' saves the export as brief-{campaign}-v{version}.md, and says so; by keyboard too", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { service: new Service([deletedBrief()]) });
  const expected = briefMarkdown(service.brief);
  expect(briefFileName(service.brief)).toBe("brief-5-v3.md");

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    action(page, "Download .md").click(),
  ]);
  expect(download.suggestedFilename()).toBe("brief-5-v3.md");
  expect(download.url()).toMatch(/^blob:/);
  const bytes = await readFile(await download.path());
  expect(bytes.equals(Buffer.from(expected, "utf8"))).toBe(true);
  await expect(exportNote(page)).toHaveText("Saved as brief-5-v3.md");
  await expect(exportNote(page)).toHaveAttribute("role", "status");
  // The file has the deleted source and the two lost behaviors.
  const text = bytes.toString("utf8");
  expect(text).toContain("> 1 source report was deleted after the brief was drafted.\n");
  expect(text).toContain("- behavior 5302, report 215: deleted with its report.\n");
  expect(text).toContain("- Report 215: Help-desk impersonation leads to remote tool installs (deleted)\n");
  expect(text).not.toContain("\r");

  // A second one, by keyboard, is the same bytes.
  await action(page, "Download .md").focus();
  const [again] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Enter")]);
  expect((await readFile(await again.path())).equals(bytes)).toBe(true);
  // The link the file was saved from is gone from the page.
  await expect(page.locator("a[download]")).toHaveCount(0);
  expect(writes(api)).toEqual([]);
});

test("a reader copies and downloads; markup in the brief is escaped in both", async ({ page, api }) => {
  await recordClipboard(page);
  const one = brief();
  one.campaign.name = `Name ${MARKUP}`;
  one.content.objective = `# Heading\n${MARKUP}\n- item`;
  one.content.steps[0]!.title = "[x](https://evil.example) ![i](https://evil.example/i.png)";
  one.referenced_behaviors[0]!.behavior!.statement = "<script>alert(1)</script> | a | b |";
  const service = await open(page, api, { who: READER, service: new Service([one]) });
  const expected = briefMarkdown(service.brief);
  await action(page, "Copy as Markdown").click();
  await expect(exportNote(page)).toHaveText(COPIED);
  expect(await written(page)).toEqual([expected]);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    action(page, "Download .md").click(),
  ]);
  const text = (await readFile(await download.path())).toString("utf8");
  expect(text).toBe(expected);
  expect(text).toContain("\\<img src=x onerror=alert(1)\\> \\*\\*bold\\*\\* \\[link\\](javascript:alert(1))");
  expect(text).toContain("## Objective\n\n\\# Heading  \n");
  expect(text).toContain("\n\\- item\n");
  // A word that holds an address is written as code: no reader makes a link or an image of it.
  expect(text).toContain("### 1. `[x](https://evil.example)` `![i](https://evil.example/i.png)`\n");
  expect(text).toContain("\\<script\\>alert(1)\\</script\\> \\| a \\| b \\|");
});

test("the copy is of the brief as the page holds it now: a tag does not change it, a brief read again does", async ({
  page,
  api,
}) => {
  await recordClipboard(page);
  const service = await open(page, api);
  await action(page, "Copy as Markdown").click();
  await expect.poll(() => written(page)).toHaveLength(1);
  // The service's brief changes (a behavior was verified), and the tab is seen again.
  service.brief.referenced_behaviors[0]!.behavior!.verified = true;
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => api.log().filter((line) => line === `GET /briefs/${ID}`).length).toBe(2);
  await expect(page.locator("main article").getByText("verified", { exact: true })).toHaveCount(1);
  await action(page, "Copy as Markdown").click();
  await expect.poll(() => written(page)).toHaveLength(2);
  const texts = await written(page);
  expect(texts[1]).toBe(briefMarkdown(service.brief));
  expect(texts[1]).not.toBe(texts[0]);
  expect(texts[1]).toContain("; verified).");
});

test("a copy answered after the page went on to another brief says nothing there; only the last press is said", async ({
  page,
  api,
}) => {
  await recordClipboard(page, "hold");
  await open(page, api);
  await action(page, "Copy as Markdown").click();
  await expect.poll(() => written(page)).toHaveLength(1);
  // A download meanwhile: its line is the one shown, also after the copy is taken.
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    action(page, "Download .md").click(),
  ]);
  expect(download.suggestedFilename()).toBe("brief-5-v3.md");
  await expect(exportNote(page)).toHaveText("Saved as brief-5-v3.md");
  await page.evaluate(() => (window as unknown as { __clipboard: Recorder }).__clipboard.release?.());
  await page.waitForTimeout(200);
  await expect(exportNote(page)).toHaveText("Saved as brief-5-v3.md");

  // A copy held, and the page moved on to version 2 by its link.
  await action(page, "Copy as Markdown").click();
  await expect.poll(() => written(page)).toHaveLength(2);
  const before = page.url();
  await action(page, "← Version 2").click();
  await expect(title(page)).toHaveText("Emulation brief · version 2");
  await page.evaluate(() => (window as unknown as { __clipboard: Recorder }).__clipboard.release?.());
  await page.waitForTimeout(300);
  await expect(exportNote(page)).toHaveCount(0);
  expect(page.url()).not.toBe(before);
  expect(page.url()).toMatch(/\/app\/briefs\/187$/);
});
