// The key page, /app/key, in the seven states of the canvas's KeyEntry
// artboard, and the way through it (design, section 12, "The key and
// failing reads in the frontend"): by mouse and by keyboard, with the
// request it makes asserted.
import { answerCampaign, detail, NOVEMBER, Service } from "./data/campaigns";
import { answerEntities } from "./data/entities";
import { KEYS, OPERATOR, READER, SUBMITTER, type CurrentKey } from "./data/keys";
import { answerReports } from "./data/reports";
import {
  expect,
  held,
  keyDialog,
  keyInUse,
  noAnswer,
  refuse,
  reply,
  signIn,
  staleKey,
  storedKey,
  test,
  TEST_KEY,
} from "./fixtures";

// Reports is where several of these tests arrive, and it is built: what
// it reads when it opens is answered for all of them.
test.beforeEach(({ api }) => answerReports(api));

const REFUSED =
  "That key was not accepted. The service gives no further reason, whether a key is mistyped, expired or revoked.";
const KEPT =
  "The key is kept for this browser session only and is sent with every request. Closing the tab removes it. An operator creates keys with the admin command or the keys API; this page cannot.";
const unauthenticated = () => refuse(401, "unauthenticated", "A valid API key is required.");

const field = (page: import("@playwright/test").Page) =>
  page.getByRole("textbox", { name: "API key" });

test("first visit: any address opens the key page, which asks for a key", async ({ page, api }) => {
  await page.goto("/app/");
  await expect(page).toHaveURL(/\/app\/key$/);
  const form = page.getByRole("region", { name: "Enter your API key" });
  await expect(form.getByRole("heading", { level: 1 })).toHaveText("Enter your API key");
  await expect(form.getByRole("paragraph").first()).toHaveText(
    "Every page of this service needs a key. Paste yours to start.",
  );
  await expect(page.getByRole("alert")).toHaveCount(0);
  // The field hides what is typed and is not remembered or spell-checked.
  await expect(field(page)).toHaveAttribute("type", "password");
  await expect(field(page)).toHaveAttribute("autocomplete", "off");
  await expect(field(page)).toHaveAttribute("spellcheck", "false");
  await expect(field(page)).toHaveAttribute("placeholder", "ltdb_…");
  await expect(field(page)).toBeFocused();
  await expect(form.getByRole("button", { name: "Continue" })).toBeEnabled();
  await expect(form.getByText(KEPT)).toBeVisible();

  const roles = page.getByRole("region", { name: "What each role sees" });
  await expect(roles.getByRole("heading", { level: 2 })).toHaveText("What each role sees");
  await expect(roles).toContainText(
    "readerSearch and read reports, their text, evidence and figures, techniques, entities, clusters, campaigns and briefs. The text and figures of a report can be read once its text is confirmed, before it is ready.",
  );
  await expect(roles).toContainText(
    "submitterEverything a reader sees, plus Add report and the job of a report it added.",
  );
  await expect(roles).toContainText(
    "operatorEverything: the review queue, linking, campaigns, briefs, the Jobs page, ATT&CK releases, deletion.",
  );

  // The header has the name alone, as drawn: no navigation and no key.
  const header = page.getByRole("banner");
  await expect(header).toHaveText("tradecraft_db");
  await expect(header.getByRole("link")).toHaveCount(0);
  await expect(page.getByRole("navigation")).toHaveCount(0);
  // Nothing was asked of the service, and nothing happens without a key typed.
  await form.getByRole("button", { name: "Continue" }).click();
  await field(page).fill("   ");
  await page.keyboard.press("Enter");
  expect(api.log()).toEqual([]);
  expect(await storedKey(page)).toBeNull();
});

test("key refused: the service's one answer for any bad key, and nothing is stored", async ({
  page,
  api,
}) => {
  api.answer("get", "/keys/current", unauthenticated);
  await page.goto("/app/key");
  await field(page).fill("ltdb_00000000_mistyped");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert")).toHaveText(REFUSED);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Enter your API key");
  // The request: the key typed, as the bearer, and nothing else.
  const calls = api.calls("get", "/keys/current");
  expect(calls).toHaveLength(1);
  expect(calls[0]!.key).toBe("ltdb_00000000_mistyped");
  expect(calls[0]!.query).toEqual({});
  expect(api.log()).toEqual(["GET /keys/current"]);
  expect(await storedKey(page)).toBeNull();
  // The key dialog is for a page; the key page asks by itself.
  await expect(keyDialog(page)).toHaveCount(0);
  // What surrounds what was typed is not sent.
  await field(page).fill("  ltdb_spaced  ");
  await page.keyboard.press("Enter");
  await expect.poll(() => api.calls("get", "/keys/current").length).toBe(2);
  expect(api.calls("get", "/keys/current")[1]!.key).toBe("ltdb_spaced");
});

test("too many attempts: the wait is the service's, rounded up", async ({ page, api }) => {
  let wait: string | null = "173";
  api.answer("get", "/keys/current", () =>
    refuse(
      429,
      "rate_limited",
      "Too many requests. Try again later.",
      undefined,
      wait === null ? undefined : { "Retry-After": wait },
    ),
  );
  await page.goto("/app/key");
  await field(page).fill("ltdb_any");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toHaveText(
    "Too many failed attempts from this address. Wait three minutes, then try again.",
  );
  // The service's window, as the artboard words it.
  wait = "300";
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toHaveText(
    "Too many failed attempts from this address. Wait five minutes, then try again.",
  );
  wait = "45";
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toContainText("Wait one minute, then try again.");
  // Without the header: five minutes.
  wait = null;
  await page.keyboard.press("Enter");
  await expect.poll(() => api.calls("get", "/keys/current").length).toBe(4);
  await expect(page.getByRole("alert")).toHaveText(
    "Too many failed attempts from this address. Wait five minutes, then try again.",
  );
  expect(await storedKey(page)).toBeNull();
});

test("key stopped working: the tab's key is refused while the key page is open", async ({
  page,
  api,
}) => {
  await staleKey(page, "a-key-that-was-revoked");
  api.answer("get", "/keys/current", unauthenticated);
  await page.goto("/app/key");
  const form = page.getByRole("region", { name: "Enter your API key again" });
  await expect(form.getByRole("heading", { level: 1 })).toHaveText("Enter your API key again");
  await expect(form.getByRole("paragraph").first()).toHaveText(
    "The service no longer accepts the key this session was using. Nothing you had saved is lost. A draft you were editing and had not saved is still in its tab.",
  );
  expect(api.calls("get", "/keys/current")[0]!.key).toBe("a-key-that-was-revoked");
  // The refused key is gone from the tab, and the page asks in itself.
  expect(await storedKey(page)).toBeNull();
  await expect(keyDialog(page)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  // Its problems show inside it.
  await field(page).fill("ltdb_another");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toHaveText(REFUSED);
  await expect(form.getByRole("heading", { level: 1 })).toHaveText("Enter your API key again");
  // A key that is accepted ends it.
  api.answer("get", "/keys/current", READER);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Key accepted" })).toBeVisible();
  expect(await storedKey(page)).toBe("ltdb_another");
});

const ACCEPTED: Record<CurrentKey["role"], { expires: string; can: string; chip: [string, string] }> = {
  operator: {
    expires: "2027-01-31",
    can: "This key can do everything: review, linking, campaigns, briefs, jobs and deletion.",
    chip: ["rgb(127, 214, 168)", "rgb(18, 48, 31)"],
  },
  submitter: {
    expires: "no expiry",
    can: "This key can read everything and add reports. The review queue, linking, jobs and every other change are hidden.",
    chip: ["rgb(143, 192, 255)", "rgb(22, 38, 63)"],
  },
  reader: {
    expires: "2026-12-31",
    can: "This key can read: search, reports, evidence, figures, entities, campaigns and briefs. Add report and every other change are hidden.",
    chip: ["rgb(201, 209, 219)", "rgb(30, 37, 48)"],
  },
};

for (const who of [OPERATOR, SUBMITTER, READER]) {
  const typed = `ltdb_typed_${who.role}`;

  test(`accepted: ${who.role}, by mouse; the key is stored only once accepted`, async ({
    page,
    api,
  }) => {
    const answer = held();
    api.answer("get", "/keys/current", async () => {
      await answer.promise;
      return who;
    });
    await page.goto("/app/key");
    await field(page).fill(typed);
    await page.getByRole("button", { name: "Continue" }).click();
    // The check is under way: nothing is stored and the form stays.
    await expect.poll(() => api.calls("get", "/keys/current").length).toBe(1);
    expect(api.calls("get", "/keys/current")[0]!.key).toBe(typed);
    expect(await storedKey(page)).toBeNull();
    await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Enter your API key");
    answer.release();

    const panel = page.getByRole("region", { name: "Key accepted" });
    await expect(panel.getByRole("heading", { level: 1 })).toHaveText("Key accepted");
    expect(await storedKey(page)).toBe(typed);
    const expected = ACCEPTED[who.role];
    await expect(panel.getByRole("term")).toHaveText(["Name", "Prefix", "Role", "Expires"]);
    await expect(panel.getByRole("definition")).toHaveText([
      who.name,
      who.prefix,
      who.role,
      expected.expires,
    ]);
    await expect(panel.getByRole("definition").nth(1)).toHaveCSS(
      "font-family",
      /^"?JetBrains Mono"?,/,
    );
    const chip = panel.getByRole("definition").nth(2).locator("span");
    await expect(chip).toHaveCSS("color", expected.chip[0]);
    await expect(chip).toHaveCSS("background-color", expected.chip[1]);
    await expect(panel.getByText(expected.can)).toBeVisible();
    await expect(panel.getByRole("button", { name: "Use a different key" })).toBeVisible();
    // One request in all: the answer to the check is whose key it is.
    expect(api.log()).toEqual(["GET /keys/current"]);

    await panel.getByRole("link", { name: "Continue to reports" }).click();
    await expect(page).toHaveURL(/\/app\/reports$/);
    await expect(keyInUse(page, who)).toHaveText(`${who.name} ${who.role} key`);
    // Reports reads its own; the key is not asked about again.
    expect(api.calls("get", "/keys/current")).toHaveLength(1);
  });

  test(`accepted: ${who.role}, by keyboard alone`, async ({ page, api }) => {
    api.answer("get", "/keys/current", who);
    await page.goto("/app/key");
    // The field has the cursor; Enter sends the key.
    await expect(field(page)).toBeFocused();
    await page.keyboard.type(typed);
    await page.keyboard.press("Enter");
    const panel = page.getByRole("region", { name: "Key accepted" });
    await expect(panel).toBeVisible();
    expect(api.calls("get", "/keys/current")[0]!.key).toBe(typed);
    // The way on has the focus, and the other control follows it.
    const on = panel.getByRole("link", { name: "Continue to reports" });
    await expect(on).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(panel.getByRole("button", { name: "Use a different key" })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/app\/reports$/);
    await expect(keyInUse(page, who)).toBeVisible();
  });
}

test("the address first asked for is remembered through the key page", async ({ page, api }) => {
  api.answer("get", "/keys/current", OPERATOR);
  // A campaign's page reads the campaign and its briefs.
  answerCampaign(api, new Service({ campaign: detail({ id: 3 }) }));
  await page.goto("/app/campaigns/3?tab=briefs#latest");
  await expect(page).toHaveURL(/\/app\/key$/);
  await field(page).fill("ltdb_typed");
  await page.keyboard.press("Enter");
  // Not Reports, so the link says only "Continue".
  const on = page.getByRole("region", { name: "Key accepted" }).getByRole("link");
  await expect(on).toHaveText("Continue");
  await on.click();
  await expect(page).toHaveURL(/\/app\/campaigns\/3\?tab=briefs#latest$/);
  await expect(page.getByRole("heading", { level: 1, name: NOVEMBER })).toBeVisible();
});

test("Reports asked for, with its filters, is still 'Continue to reports'", async ({ page, api }) => {
  api.answer("get", "/keys/current", READER);
  await page.goto("/app/reports?state=ready");
  await field(page).fill("ltdb_typed");
  await page.keyboard.press("Enter");
  const on = page.getByRole("link", { name: "Continue to reports" });
  await on.click();
  await expect(page).toHaveURL(/\/app\/reports\?state=ready$/);
});

test("the key in the header opens the key page, which shows the key in use", async ({
  page,
  api,
}) => {
  await signIn(page, api, SUBMITTER);
  // Entities reads its lists and the names that wait.
  answerEntities(api);
  await page.goto("/app/entities");
  await keyInUse(page, SUBMITTER).click();
  await expect(page).toHaveURL(/\/app\/key$/);
  const panel = page.getByRole("region", { name: "Key accepted" });
  await expect(panel.getByRole("definition")).toHaveText([
    SUBMITTER.name,
    SUBMITTER.prefix,
    "submitter",
    "no expiry",
  ]);
  // Whose key it is was known already: it is not asked again.
  expect(api.calls("get", "/keys/current")).toHaveLength(1);
  // With a key in use the name leads back to the application.
  await page.getByRole("link", { name: "tradecraft_db" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
});

test("the key page opened directly with a key in the tab shows that key", async ({ page, api }) => {
  await signIn(page, api, READER);
  await page.goto("/app/key");
  const panel = page.getByRole("region", { name: "Key accepted" });
  await expect(panel.getByRole("definition").first()).toHaveText(READER.name);
  const calls = api.calls("get", "/keys/current");
  expect(calls).toHaveLength(1);
  expect(calls[0]!.key).toBe(TEST_KEY);
});

test("'Use a different key' keeps the working key until another is accepted", async ({
  page,
  api,
}) => {
  await signIn(page, api, OPERATOR);
  await page.goto("/app/key");
  await page.getByRole("button", { name: "Use a different key" }).click();
  // The form, as on a first visit; the key in use is still the tab's.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Enter your API key");
  await expect(field(page)).toBeFocused();
  expect(await storedKey(page)).toBe(TEST_KEY);

  // A key the service refuses changes nothing.
  api.answer("get", "/keys/current", (call) =>
    call.key === "ltdb_reader" ? READER : call.key === TEST_KEY ? OPERATOR : unauthenticated(),
  );
  await field(page).fill("ltdb_wrong");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toHaveText(REFUSED);
  expect(await storedKey(page)).toBe(TEST_KEY);
  // Refusing a key that was only tried is not the key in use stopping.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Enter your API key");
  await expect(keyDialog(page)).toHaveCount(0);

  // The working key still works: back in the application nothing changed.
  await page.getByRole("link", { name: "tradecraft_db" }).click();
  await expect(keyInUse(page, OPERATOR)).toBeVisible();
  await expect(page.getByRole("navigation").getByRole("link", { name: "Jobs" })).toBeVisible();

  // Another key is accepted: it takes the place of the first.
  await keyInUse(page, OPERATOR).click();
  await page.getByRole("button", { name: "Use a different key" }).click();
  await field(page).fill("ltdb_reader");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Key accepted" }).getByRole("definition")).toHaveText(
    [READER.name, READER.prefix, "reader", "2026-12-31"],
  );
  expect(await storedKey(page)).toBe("ltdb_reader");
  await page.getByRole("link", { name: "Continue to reports" }).click();
  await expect(keyInUse(page, READER)).toBeVisible();
  await expect(page.getByRole("navigation").getByRole("link", { name: "Jobs" })).toHaveCount(0);
});

test("a key that cannot be checked is said so, and can be tried again", async ({ page, api }) => {
  let answer: "down" | "silent" | "fault" | "good" = "down";
  api.answer("get", "/keys/current", () =>
    answer === "down"
      ? refuse(503, "unavailable", "The service is temporarily unavailable.")
      : answer === "silent"
        ? noAnswer()
        : answer === "fault"
          ? refuse(500, "internal", "Internal error.")
          : OPERATOR,
  );
  await page.goto("/app/key");
  await field(page).fill("ltdb_typed");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toHaveText(
    "The service is not available. The key could not be checked. Try again.",
  );
  answer = "silent";
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toHaveText(
    "No connection to the service. The key could not be checked. Try again.",
  );
  answer = "fault";
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toHaveText(
    "The service could not answer. The key could not be checked. Try again.",
  );
  expect(await storedKey(page)).toBeNull();
  answer = "good";
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Key accepted" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a key's name is text, in the key page and in the header", async ({ page, api }) => {
  const name = '<img src=x onerror=alert(1)> **bold** <script>document.title="x"</script>';
  const who: CurrentKey = { ...KEYS.operator, name };
  let alerted = false;
  page.on("dialog", (dialog) => {
    alerted = true;
    void dialog.dismiss();
  });
  api.answer("get", "/keys/current", who);
  await page.goto("/app/key");
  await field(page).fill("ltdb_typed");
  await page.keyboard.press("Enter");
  const panel = page.getByRole("region", { name: "Key accepted" });
  await expect(panel.getByRole("definition").first()).toHaveText(name);
  await page.getByRole("link", { name: "Continue to reports" }).click();
  const link = page.getByRole("banner").locator('a[href="/app/key"]');
  await expect(link).toHaveText(`${name} operator key`);
  await expect(link).toHaveAttribute(
    "aria-label",
    `Key in use: ${name}, operator key. Open the key page`,
  );
  await expect(page.locator("img, script:not([src]), [onerror]")).toHaveCount(0);
  await expect(page).toHaveTitle("llm-tradecraft-db");
  expect(alerted).toBe(false);
});

test("a key with an expiry shows its date, one without says so", async ({ page, api }) => {
  let who: CurrentKey = { ...READER, expires_at: "2027-06-15T12:00:00+00:00" };
  api.answer("get", "/keys/current", () => reply(who));
  await page.goto("/app/key");
  await field(page).fill("ltdb_typed");
  await page.keyboard.press("Enter");
  const expires = page.getByRole("region", { name: "Key accepted" }).getByRole("definition").nth(3);
  await expect(expires).toHaveText("2027-06-15");
  who = { ...READER, expires_at: null };
  await page.getByRole("button", { name: "Use a different key" }).click();
  await field(page).fill("ltdb_other");
  await page.keyboard.press("Enter");
  await expect(expires).toHaveText("no expiry");
});
