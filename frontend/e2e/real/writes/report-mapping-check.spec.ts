// An operator clears the check of a flagged mapping on the report's
// page, against the service itself.
import { checkNotice } from "../../../src/report/words";
import { expect, test } from "../../fixtures";
import { main, openReport, panel, seeded, writesOf, type Evidence } from "../report";
import { ask } from "../stack";

test("an operator marks flagged mappings as checked: the flag and its reason are cleared in the service", async ({
  page,
}) => {
  const { reports, mappings, attack } = seeded();
  const id = reports["rich"]!.id;
  const sent = writesOf(page);
  const evidence = () => ask<Evidence>(page, "operator", `/reports/${id}/evidence`);
  const find = (from: Evidence, mappingId: number) =>
    from.behaviors.flatMap((one) => one.mappings).find((one) => one.id === mappingId)!;
  const notice = main(page).getByRole("status").filter({ hasText: "need" });
  const before = await evidence();
  expect(checkNotice(before, attack.current)!.text).toMatch(/^5 mappings need a check\./);

  // One flagged with a reason, one flagged before reasons were stored.
  let left = 5;
  for (const reason of ["deprecated", "none"]) {
    const flagged = mappings.flagged[reason]!;
    expect(find(await evidence(), flagged.id).needs_review).toBe(true);
    await openReport(page, "operator", id, `?behavior=${flagged.behavior_id}`);
    const drawer = panel(page);
    await expect(drawer.getByRole("note")).toHaveCount(1);
    await drawer.getByRole("note").getByRole("button", { name: "Mark as checked" }).click();
    await expect(drawer.getByRole("note")).toHaveCount(0);
    expect(sent[sent.length - 1]).toEqual({
      method: "PATCH",
      path: `/mappings/${flagged.id}`,
      body: { needs_review: false },
    });
    const now = await evidence();
    expect(find(now, flagged.id)).toMatchObject({ needs_review: false, review_reason: null });
    left -= 1;
    await expect(drawer.getByText(/· check$/)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(notice.locator("span")).toHaveText(checkNotice(now, attack.current)!.text);
    await expect(notice).toContainText(`${left} mappings need a check.`);
  }
  expect(sent).toHaveLength(2);
});
