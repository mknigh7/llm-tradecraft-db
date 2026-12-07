import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Markdown } from "./Markdown";

const html = (text: string) => renderToStaticMarkup(<Markdown text={text} />);

test("raw HTML is shown as text", () => {
  const out = html('before <script>alert(1)</script> <img src=x onerror="alert(1)"> after');
  expect(out).not.toContain("<script");
  expect(out).not.toContain("<img");
  expect(out).toContain("&lt;script&gt;");
});

test("an image is shown as text", () => {
  const out = html("![a chart](https://example.com/chart.png)");
  expect(out).not.toContain("<img");
  expect(out).toContain("![a chart](https://example.com/chart.png)");
});

test("an http link shows its address and opens safely", () => {
  const out = html("[the report](https://example.com/r)");
  expect(out).toContain(
    '<a href="https://example.com/r" target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">',
  );
  expect(out).toContain("(https://example.com/r)");
});

test("other addresses are not links", () => {
  for (const text of [
    "[x](javascript:alert(1))",
    "[x](data:text/html,hi)",
    "[x](/reports/1)",
    "<mailto:a@example.com>",
    "a@example.com",
    "[x](https://user:pw@example.com/)",
  ]) {
    expect(html(text), text).not.toContain("<a ");
  }
  expect(html("[x](javascript:alert(1))")).toContain("(javascript:alert(1))");
});

test("a bare address is linked by the same rule", () => {
  expect(html("see https://example.com/a now")).toContain('<a href="https://example.com/a"');
});

test("column alignment is a class and never a style", () => {
  const out = html("| a | b |\n| :-- | --: |\n| 1 | 2 |");
  expect(out).toContain("<table>");
  expect(out).not.toContain("style=");
  expect(out).toMatch(/<td class="[^"]*right[^"]*">2<\/td>/);
});

test("a task list cannot be changed", () => {
  const out = html("- [x] done\n- [ ] open");
  expect(out).not.toContain("<input");
  expect(out).toMatch(/\[x\] <\/span>\s*done/);
});
