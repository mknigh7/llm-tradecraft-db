// An operator makes another release the current one, and switches back,
// against the service itself. The seed has two releases.
import { behind as behindOf, currentOf } from "../../../src/attack/words";
import { expect, test } from "../../fixtures";
import {
  behind,
  button,
  currentPart,
  dialog,
  makeButton,
  remapButton,
  row,
  rows,
  told,
} from "../../support/attackPage";
import { openAttack, releasesOf, seeded, writesOf } from "../admin";

test("an operator makes the older release current: the service has it so, and the page shows it at once, with what that means for the mappings; then switches back", async ({
  page,
}) => {
  const { attack } = seeded();
  const sent = writesOf(page);
  await openAttack(page, "operator");
  expect(currentOf(await releasesOf(page))!.version).toBe(attack.current);
  await expect(remapButton(page)).toHaveText(`Remap to ${attack.current}`);

  await makeButton(page, attack.older).click();
  const asking = dialog(page, `Make ATT&CK ${attack.older} the current release?`);
  await expect(asking.locator("p").first()).toContainText(`ATT&CK ${attack.current} stays imported.`);
  // "Keep" sends nothing.
  await button(asking, `Keep ${attack.current}`).click();
  await expect(asking).toBeHidden();
  expect(sent).toEqual([]);
  await makeButton(page, attack.older).click();
  await button(asking, `Make ${attack.older} current`).click();
  await expect(asking).toBeHidden();
  expect(sent).toEqual([
    { method: "POST", path: `/attack/versions/${attack.older}/current`, body: null },
  ]);

  // The service: the older release is the current one, and only it.
  const after = await releasesOf(page);
  expect(after.filter((one) => one.is_current).map((one) => one.version)).toEqual([attack.older]);
  await expect(told(page)).toHaveText([`ATT&CK ${attack.older} is now the current release.`]);
  await expect(currentPart(page).locator("p").first()).toHaveText(`ATT&CK ${attack.older}`);
  await expect(row(page, attack.older).locator("h3 + span")).toHaveText("current");
  await expect(rows(page).locator("h3 + span")).toHaveCount(1);
  await expect(makeButton(page, attack.older)).toHaveCount(0);
  // The mappings on the newer release cannot be remapped backwards.
  const words = behindOf(after)!;
  expect(words.canRemap).toBe(false);
  await expect(behind(page)).toHaveText([words.head, words.text]);
  await expect(remapButton(page)).toHaveCount(0);

  // And back.
  await makeButton(page, attack.current).click();
  const back = dialog(page, `Make ATT&CK ${attack.current} the current release?`);
  await button(back, `Make ${attack.current} current`).click();
  await expect(back).toBeHidden();
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual({ method: "POST", path: `/attack/versions/${attack.current}/current`, body: null });
  expect(currentOf(await releasesOf(page))!.version).toBe(attack.current);
  await expect(told(page)).toHaveText([`ATT&CK ${attack.current} is now the current release.`]);
  await expect(remapButton(page)).toHaveText(`Remap to ${attack.current}`);
});
