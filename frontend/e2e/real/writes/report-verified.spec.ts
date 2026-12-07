// An operator sets and takes back a behavior's verified mark on the
// report's page, against the service itself.
import { expect, test } from "../../fixtures";
import { cards, openReport, panel, seeded, writesOf, type Evidence } from "../report";
import { ask } from "../stack";

test("an operator marks a behavior verified and takes the mark back", async ({ page }) => {
  const { reports, behaviors } = seeded();
  const id = reports["rich"]!.id;
  const behaviorId = behaviors["rich"]!["kerberoast"]!;
  const sent = writesOf(page);
  const read = async () =>
    (await ask<Evidence>(page, "operator", `/reports/${id}/evidence`)).behaviors.find(
      (one) => one.id === behaviorId,
    )!;
  const before = await read();
  expect(before.verified).toBe(false);
  await openReport(page, "operator", id, `?behavior=${behaviorId}`);
  const drawer = panel(page);
  const card = cards(page).nth(before.ordinal - 1);
  await expect(card.getByText("not verified", { exact: true })).toBeAttached();

  await drawer.getByRole("button", { name: "Mark verified" }).click();
  await expect(drawer.getByRole("button", { name: "Remove verified mark" })).toBeVisible();
  expect(sent).toEqual([{ method: "PATCH", path: `/behaviors/${behaviorId}`, body: { verified: true } }]);
  const marked = await read();
  expect(marked.verified).toBe(true);
  expect(marked.verified_at).not.toBeNull();
  await expect(card.getByText("verified", { exact: true })).toBeAttached();
  // The filter of what is not verified no longer shows it.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Not verified", exact: true }).click();
  await expect(cards(page).filter({ hasText: before.statement })).toHaveCount(0);
  await page.getByRole("button", { name: "All", exact: true }).click();

  await card.click();
  await drawer.getByRole("button", { name: "Remove verified mark" }).click();
  await expect(drawer.getByRole("button", { name: "Mark verified" })).toBeVisible();
  expect(sent[1]).toEqual({ method: "PATCH", path: `/behaviors/${behaviorId}`, body: { verified: false } });
  const taken = await read();
  expect(taken).toMatchObject({ verified: false, verified_at: null });
  await expect(card.getByText("not verified", { exact: true })).toBeAttached();
});
