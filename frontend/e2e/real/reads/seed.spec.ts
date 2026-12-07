// The groundwork against the service itself: each of the three keys reads a
// seeded report and one of its figures through the proxy, from inside the
// page and under its policy, and a search is answered with the stand-in for
// the embedding model up and failing.
import type { components } from "../../../src/api/schema";
import { expect, test } from "../../fixtures";
import { fromPage, manifest, standInFails, withKey, type Role } from "../stack";

type Seeded = {
  reports: Record<string, { id: number; title: string; state: string }>;
  report_notes: Record<string, { figures?: { ordinal: number; width: number; height: number }[] }>;
  keys: Record<Role, { name: string; prefix: string }>;
  search: { queries: Record<string, { report_id: number; words: string; meaning: string }> };
};
type Report = components["schemas"]["ReportDetail"];
type Search = components["schemas"]["SearchOut"];

const seeded = () => manifest<Seeded>();

for (const role of ["reader", "submitter", "operator"] as const) {
  test(`a ${role} key reads a seeded report and its figure through the proxy`, async ({ page }) => {
    const { reports, report_notes, keys } = seeded();
    const rich = reports["rich"]!;
    const figure = report_notes["rich"]!.figures![0]!;
    await withKey(page, role);
    await page.goto("/app/");
    await expect(
      page.getByRole("link", {
        name: `Key in use: ${keys[role].name}, ${role} key. Open the key page`,
      }),
    ).toHaveText(`${keys[role].name} ${role} key`);

    const report = await fromPage(page, "GET", `/reports/${rich.id}`);
    expect(report.status).toBe(200);
    expect((report.json as Report).title).toBe(rich.title);
    expect((report.json as Report).state).toBe("ready");

    // The figure as the application will show it: fetched with the key,
    // checked to be a PNG, and drawn from an object URL (design 8.6).
    const drawn = await page.evaluate(async (path) => {
      const response = await fetch(path, {
        headers: { Authorization: `Bearer ${sessionStorage.getItem("ltdb.key")}` },
        cache: "no-store",
      });
      const blob = await response.blob();
      const image = new Image();
      const address = URL.createObjectURL(blob);
      image.src = address;
      await image.decode();
      document.body.append(image);
      const size = { width: image.naturalWidth, height: image.naturalHeight };
      image.remove();
      URL.revokeObjectURL(address);
      return {
        status: response.status,
        type: blob.type,
        store: response.headers.get("cache-control"),
        ...size,
      };
    }, `/reports/${rich.id}/figures/${figure.ordinal}/image`);
    expect(drawn).toEqual({
      status: 200,
      type: "image/png",
      store: "no-store",
      width: figure.width,
      height: figure.height,
    });
  });
}

test("no key and a wrong key are refused alike", async ({ page }) => {
  // No key: the key page, which asks nothing of the service by itself.
  await page.goto("/app/");
  await expect(page.getByRole("heading", { name: "Enter your API key" })).toBeVisible();
  const none = await fromPage(page, "GET", "/reports/1");
  await page.evaluate(() => sessionStorage.setItem("ltdb.key", "ltdb_00000000_not-a-key"));
  const wrong = await fromPage(page, "GET", "/reports/1");
  expect(none.status).toBe(401);
  expect(wrong.status).toBe(401);
  expect(wrong.json).toEqual(none.json);
});

test("a search is answered by meaning, and by words alone while the model cannot be reached", async ({
  page,
}) => {
  const query = seeded().search.queries["rich"]!;
  await withKey(page, "reader");
  await page.goto("/app/");
  const search = async (text: string) => {
    const answer = await fromPage(page, "POST", "/search", { query: text });
    expect(answer.status).toBe(200);
    return answer.json as Search;
  };

  // The word occurs in no seeded text: only its vector finds the report.
  const meant = await search(query.meaning);
  expect(meant.semantic).toBe(true);
  expect(meant.results[0]!.id).toBe(query.report_id);

  await standInFails(page, true);
  try {
    const unreachable = await search(query.meaning);
    expect(unreachable.semantic).toBe(false);
    expect(unreachable.results).toEqual([]);
    const words = await search(query.words);
    expect(words.semantic).toBe(false);
    expect(words.results.map((hit) => hit.id)).toEqual([query.report_id]);
  } finally {
    await standInFails(page, false);
  }
  expect((await search(query.meaning)).semantic).toBe(true);
});
