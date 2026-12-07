import { expect, test } from "vitest";
import { linkTarget } from "./links";

test("an absolute http or https address is linked", () => {
  expect(linkTarget("https://example.com/a?b=1#c")).toBe("https://example.com/a?b=1#c");
  expect(linkTarget("http://example.com")).toBe("http://example.com/");
  expect(linkTarget("HTTPS://EXAMPLE.COM/x")).toBe("https://example.com/x");
});

test("anything else is shown as text", () => {
  for (const address of [
    undefined,
    "",
    "/reports/1",
    "reports/1",
    "//example.com/x",
    "#top",
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    " javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "mailto:someone@example.com",
    "ftp://example.com/file",
    "file:///etc/passwd",
    "blob:https://example.com/1",
    "https://user:secret@example.com/",
    "https://user@example.com/",
    "https://",
  ]) {
    expect(linkTarget(address), String(address)).toBeNull();
  }
});
