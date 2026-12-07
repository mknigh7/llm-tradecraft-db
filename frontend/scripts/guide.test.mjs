// The user guide and the README show the pictures the browser tests
// compare the pages with (e2e/baselines). A baseline that is renamed or
// removed must not leave either with a picture that is not there.
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** The pictures a document names, as paths from the repository's root. */
function pictures(file, pattern) {
  const text = readFileSync(resolve(root, file), "utf8");
  return [...text.matchAll(pattern)].map((match) => resolve(root, dirname(file), match[1]));
}

describe("the pictures of the documents", () => {
  const guide = pictures("docs/user-guide/index.html", /(?:src|href)\s*=\s*["']([^"'#]+\.png)["']/g);
  const readme = pictures("README.md", /\]\(([^)#]+\.png)\)/g);

  test("the guide and the README name pictures", () => {
    expect(guide.length).toBeGreaterThan(30);
    expect(readme.length).toBeGreaterThan(0);
  });

  test.each([...new Set([...guide, ...readme])])("%s is there", (path) => {
    expect(path.startsWith(resolve(root, "frontend/e2e/baselines") + "/")).toBe(true);
    expect(existsSync(path)).toBe(true);
  });
});
