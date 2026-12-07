// The key page and the shell against the service itself: a real key of each
// role is typed into the field, the panel shows what the seed made, a wrong
// key is refused in the artboard's words, and each role gets its
// navigation. "Too many attempts" is tested with answered requests only:
// the test stack's limit is very high on purpose.
import { expect, test } from "../../fixtures";
import { manifest, typeKey, withKey, type Role } from "../stack";

type Seeded = { keys: Record<Role, { name: string; prefix: string }> };

const ALL = [
  "Reports",
  "Review queue",
  "Entities",
  "Campaigns",
  "Clusters",
  "Feeds",
  "Jobs",
  "ATT&CK releases",
];
const READERS = ["Reports", "Entities", "Campaigns", "Clusters", "Feeds"];
const SEES: Record<Role, string[]> = { operator: ALL, submitter: READERS, reader: READERS };

for (const role of ["reader", "submitter", "operator"] as const) {
  test(`a real ${role} key is accepted, and the shell is that role's`, async ({ page }) => {
    const seeded = manifest<Seeded>().keys[role];
    await page.goto("/app/entities");
    await expect(page).toHaveURL(/\/app\/key$/);
    await typeKey(page.getByRole("textbox", { name: "API key" }), role);
    await page.getByRole("button", { name: "Continue" }).click();

    const panel = page.getByRole("region", { name: "Key accepted" });
    await expect(panel.getByRole("definition")).toHaveText([
      `e2e-${role}`,
      seeded.prefix,
      role,
      "no expiry",
    ]);
    expect(seeded.name).toBe(`e2e-${role}`);
    // The key is in the tab now, and only there.
    expect(await page.evaluate(() => sessionStorage.getItem("ltdb.key") !== null)).toBe(true);
    expect(await page.evaluate(() => Object.keys(localStorage).length)).toBe(0);

    // On to the address first asked for, in the role's shell.
    await panel.getByRole("link", { name: "Continue", exact: true }).click();
    // The address of Entities' list leads on to the first actor's, by name.
    await expect(page).toHaveURL(/\/app\/entities\/actor\/\d+$/);
    await expect(page.locator("main h1")).toHaveText("Entities");
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link")).toHaveText(SEES[role]);
    await expect(nav.locator('[aria-current="page"]')).toHaveText(["Entities"]);

    // The key in the header is the link to the key page, which shows it.
    const key = page.getByRole("link", {
      name: `Key in use: e2e-${role}, ${role} key. Open the key page`,
    });
    await expect(key).toHaveText(`e2e-${role} ${role} key`);
    await key.click();
    await expect(page).toHaveURL(/\/app\/key$/);
    await expect(page.getByRole("region", { name: "Key accepted" }).getByRole("definition")).toHaveText(
      [`e2e-${role}`, seeded.prefix, role, "no expiry"],
    );
  });
}

test("a wrong key is refused in the artboard's words, and a real one then accepted", async ({
  page,
}) => {
  await page.goto("/app/key");
  const field = page.getByRole("textbox", { name: "API key" });
  // A right prefix with a wrong secret is an unknown key like any other.
  const prefix = manifest<Seeded>().keys.reader.prefix;
  for (const wrong of ["not-a-key", `${prefix}_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`]) {
    await field.fill(wrong);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alert")).toHaveText(
      "That key was not accepted. The service gives no further reason, whether a key is mistyped, expired or revoked.",
    );
    expect(await page.evaluate(() => sessionStorage.getItem("ltdb.key"))).toBeNull();
    await field.fill("");
  }
  await typeKey(field, "reader");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Key accepted" })).toContainText("e2e-reader");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a key already in the tab opens a page directly; a page closed to it says so", async ({
  page,
}) => {
  await withKey(page, "submitter");
  await page.goto("/app/reports/new");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Add a report");
  await page.goto("/app/jobs");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This key cannot open Jobs");
  await expect(page.getByRole("main")).toContainText(
    "Jobs are for operator keys. The key in use is a submitter key.",
  );
});

test("a key the service no longer knows opens the key dialog over the page", async ({ page }) => {
  // As a revoked key would be: in the tab, and refused by the service.
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("seen")) {
      sessionStorage.setItem("ltdb.key", "ltdb_00000000_no-longer-a-key");
    }
    sessionStorage.setItem("seen", "1");
  });
  await page.goto("/app/_trial/editor");
  const dialog = page.getByRole("dialog", { name: "Enter your API key again" });
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("ltdb.key"))).toBeNull();
  await typeKey(dialog.getByRole("textbox", { name: "API key" }), "operator");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("link", { name: "Key in use: e2e-operator, operator key. Open the key page" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Save" })).toBeVisible();
});
