// A reader, start to end, against the service of the test stack: the key
// typed into the key page, every page a reader may see by the pages' own
// links, and every page it may not see, which says why. A reader may write
// nothing: the test asserts that the pages offer no control that writes and
// that nothing but reads was sent, which is also why this file is among the
// reading tests.
import { expect, test } from "../../fixtures";
import { closedPages, readingTour, seeded, signIn, written } from "../walk";

test("a reader walks through the application: the sign-in, every page it may see, and why the others are closed", async ({
  page,
}) => {
  test.setTimeout(240_000);
  // A control that is not there fails its step at once, not the whole walk at its end.
  page.setDefaultTimeout(20_000);
  const sent = written(page);
  const query = seeded().search.queries["ransomware"]!;

  await test.step("sign in: a search's address is asked for, and 'Continue' leads on to that search", async () => {
    const address = `/app/search?${new URLSearchParams({ q: query.words })}`;
    await signIn(page, "reader", address);
    const hit = page.getByRole("region", { name: "Matching reports" }).getByRole("article").first();
    await expect(hit.locator("> div:first-child a")).toHaveText(seeded().reports["ransomware"]!.title);
    // "Clear" leaves for Reports.
    await page.getByRole("link", { name: "Clear", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Report inventory · newest first");
  });

  await readingTour(page, "reader");
  await closedPages(page, "reader");

  // The search is a POST that writes nothing; no other request but reads was made.
  expect(sent.filter((line) => line !== "POST /search")).toEqual([]);
});
