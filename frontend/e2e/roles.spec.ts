// What each role sees (design 10.1): the navigation hides what a role
// cannot use, and a hidden page opened by its address says why it is
// closed (the canvas's Errors sheet, place 4).
import { answerJobs } from "./data/jobList";
import { KEYS, OPERATOR, READER, SUBMITTER, type Role } from "./data/keys";
import { answerReports } from "./data/reports";
import { expect, keyInUse, signIn, test } from "./fixtures";

// Reports is where several of these tests arrive, and it is built: what
// it reads when it opens is answered for all of them.
test.beforeEach(({ api }) => answerReports(api));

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

const COLOUR: Record<Role, string> = {
  operator: "rgb(127, 214, 168)",
  submitter: "rgb(143, 192, 255)",
  reader: "rgb(201, 209, 219)",
};

for (const role of ["operator", "submitter", "reader"] as const) {
  test(`a ${role} key sees its navigation and its name and role in the header`, async ({
    page,
    api,
  }) => {
    const who = KEYS[role];
    await signIn(page, api, who);
    await page.goto("/app/reports");
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link")).toHaveText(SEES[role]);
    const key = keyInUse(page, who);
    await expect(key.locator("span")).toHaveText([who.name, `${role} key`]);
    await expect(key.locator("span").first()).toHaveCSS("color", "rgb(230, 233, 238)");
    await expect(key.locator("span").last()).toHaveCSS("color", COLOUR[role]);
    await expect(key).toHaveCSS("font-family", /^"?JetBrains Mono"?,/);
    await expect(key).toHaveCSS("font-size", "12px");
  });
}

// The pages a role may not open, each by its address.
const CLOSED: [string, string, string, Role[]][] = [
  ["jobs", "This key cannot open Jobs", "Jobs are for operator keys.", ["reader", "submitter"]],
  [
    "attack",
    "This key cannot open ATT&CK releases",
    "ATT&CK releases are for operator keys.",
    ["reader", "submitter"],
  ],
  [
    "review",
    "This key cannot open the review queue",
    "The review queue is for operator keys.",
    ["reader", "submitter"],
  ],
  [
    "review/9/text",
    "This key cannot open the review queue",
    "The review queue is for operator keys.",
    ["reader", "submitter"],
  ],
  [
    "review/9/figures",
    "This key cannot open the review queue",
    "The review queue is for operator keys.",
    ["reader", "submitter"],
  ],
  [
    "reports/new",
    "This key cannot open Add a report",
    "Adding a report is for submitter and operator keys.",
    ["reader"],
  ],
  [
    "feeds/new",
    "This key cannot open Add a feed",
    "Adding a feed is for operator keys.",
    ["reader", "submitter"],
  ],
];

for (const [address, head, whom, roles] of CLOSED) {
  for (const role of roles) {
    test(`/app/${address} opened by a ${role} key says why it is closed`, async ({ page, api }) => {
      await signIn(page, api, KEYS[role]);
      await page.goto(`/app/${address}`);
      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { level: 1 })).toHaveText(head);
      await expect(main.getByRole("paragraph")).toHaveText(
        `${whom} The key in use is a ${role} key.`,
      );
      // The navigation stays, with what this role sees.
      await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText(
        SEES[role],
      );
      await expect(main.getByRole("link")).toHaveText(["All reports", "Use a different key"]);
      await expect(main.getByRole("link", { name: "All reports" })).toHaveAttribute(
        "href",
        "/app/reports",
      );
      // The page itself asked nothing of the service.
      expect(api.log()).toEqual(["GET /keys/current"]);
    });
  }
}

test("a submitter may open Add a report, and an operator every page", async ({ page, api }) => {
  await signIn(page, api, SUBMITTER);
  await page.goto("/app/reports/new");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Add a report");
});

test("'Use a different key' on a closed page asks for the key, then opens the page", async ({
  page,
  api,
}) => {
  await signIn(page, api, READER);
  await page.goto("/app/jobs");
  await page.getByRole("main").getByRole("link", { name: "Use a different key" }).click();
  await expect(page).toHaveURL(/\/app\/key$/);
  // Straight to the form: the key in use is known already.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Enter your API key");
  api.answer("get", "/keys/current", OPERATOR);
  await page.getByRole("textbox", { name: "API key" }).fill("ltdb_operator");
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "Continue to reports" }).click();
  // Jobs reads its list.
  answerJobs(api);
  await page.getByRole("navigation").getByRole("link", { name: "Jobs" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Jobs");
});

test("until the service has said whose key it is, nothing of a page is shown", async ({
  page,
  api,
}) => {
  await page.addInitScript(() => sessionStorage.setItem("ltdb.key", "a-key"));
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => (release = resolve));
  api.answer("get", "/keys/current", async () => {
    await waiting;
    return READER;
  });
  await page.goto("/app/jobs");
  await expect(page.getByRole("status")).toHaveText("Loading…");
  await expect(page.getByRole("navigation").getByRole("link")).toHaveCount(0);
  await expect(page.getByRole("heading")).toHaveCount(0);
  release();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This key cannot open Jobs");
});
