// One write against the service itself: an operator tags a seeded report,
// the tag is read back, and the other two roles are refused the same write.
import type { components } from "../../../src/api/schema";
import { expect, test } from "../../fixtures";
import { fromPage, manifest, withKey } from "../stack";

type Report = components["schemas"]["ReportDetail"];

test("an operator tags a report; a reader and a submitter may not", async ({ page, browser }) => {
  const { reports } = manifest<{ reports: Record<string, { id: number }> }>();
  const path = `/reports/${reports["rich"]!.id}`;
  const tag = { key: "groundwork", value: "m0" };

  for (const role of ["reader", "submitter"] as const) {
    const other = await browser.newPage();
    await withKey(other, role);
    await other.goto("/app/");
    const refused = await fromPage(other, "POST", `${path}/tags`, tag);
    expect(refused.status).toBe(403);
    expect((refused.json as { error: { code: string } }).error.code).toBe("forbidden");
    await other.close();
  }

  await withKey(page, "operator");
  await page.goto("/app/");
  const before = (await fromPage(page, "GET", path)).json as Report;
  expect(before.tags.some((applied) => applied.key === tag.key)).toBe(false);

  const written = await fromPage(page, "POST", `${path}/tags`, tag);
  expect(written.status).toBeLessThan(300);
  const after = (await fromPage(page, "GET", path)).json as Report;
  expect(after.tags.filter((applied) => applied.key === tag.key)).toEqual([
    expect.objectContaining(tag),
  ]);
  // Applying it twice changes nothing (design 8.5).
  await fromPage(page, "POST", `${path}/tags`, tag);
  const again = (await fromPage(page, "GET", path)).json as Report;
  expect(again.tags).toEqual(after.tags);
});
