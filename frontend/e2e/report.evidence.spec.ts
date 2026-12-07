// A report's evidence, /app/reports/{id} (the canvas's ReportDetail
// artboard): the filter, the behaviors, the four options of the artboard's
// `mappings` setting, the panel of a behavior with the lines and the figure
// it cites, the technique panel and the procedures list. The shell around
// it is in report.spec.ts.
import type { Page } from "@playwright/test";
import { OPERATOR, READER, type CurrentKey } from "./data/keys";
import {
  answerReport,
  B,
  behavior,
  evidence,
  FIGURE,
  ID,
  lineText,
  mapping,
  NOTICE,
  procedure,
  PROCEDURES,
  report,
  technique,
  TECHNIQUE_REPORTS,
  techniqueReport,
  TITLE,
  type Evidence,
  type Given,
  type Mappings,
} from "./data/report";
import { answerReports } from "./data/reports";
import { expect, held, keyDialog, refuse, signIn, test } from "./fixtures";
import type { Api } from "./support/api";

const START = new Date("2026-11-13T10:00:00Z");
const down = () => refuse(503, "unavailable", "The service is temporarily unavailable.");
const notFound = (what: string) => refuse(404, "not_found", `${what} not found.`);
const ADDRESS = `/app/reports/${ID}`;

async function open(
  page: Page,
  api: Api,
  given: Given & { who?: CurrentKey; address?: string } = {},
) {
  await signIn(page, api, given.who ?? OPERATOR);
  answerReport(api, given);
  await page.goto(given.address ?? ADDRESS);
}

async function stopClock(page: Page) {
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
}

// The page's parts by their markup: an open panel hides the page behind
// it from roles.
const main = (page: Page) => page.locator("main");
const cards = (page: Page) => page.locator('section[aria-label="Behaviors"] > button');
const card = (page: Page, index: number) => cards(page).nth(index);
const openCard = (page: Page) => page.locator('section[aria-label="Behaviors"] > button[aria-expanded="true"]');
const filters = (page: Page) => page.locator('[role="group"][aria-label="Filter behaviors"] button');
const filter = (page: Page, name: string) =>
  page.getByRole("group", { name: "Filter behaviors" }).getByRole("button", { name, exact: true });
const count = (page: Page) => page.locator('section[aria-label="Behaviors"] > p');
const check = (page: Page) => page.locator("main > [role=status]").filter({ hasText: "need" });
const panel = (page: Page) => page.getByRole("dialog", { name: /^Behavior B\d+ · / });
/** Under a stopped clock a dialog finishes closing only as the clock moves. */
async function closes(page: Page, dialog: import("@playwright/test").Locator) {
  await expect(async () => {
    await page.clock.runFor(500);
    await expect(dialog).toBeHidden({ timeout: 500 });
  }).toPass();
}
const techniqueDialog = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const proceduresDialog = (page: Page) => page.getByRole("dialog", { name: /^Procedures for behavior / });
const about = (page: Page, id: string) => panel(page).getByRole("button", { name: new RegExp(`^About ${id} `) });
const sourceCalls = (api: Api) => api.calls("get", "/reports/{report_id}/source");

// The behaviors.

test("the behaviors as the service gives them, under the line on what is checked", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(cards(page)).toHaveCount(5);
  await expect(filters(page)).toHaveText(["All", "Not verified", "Inferred"]);
  await expect(filter(page, "All")).toHaveAttribute("aria-pressed", "true");
  // The service's notice, and the limits the extraction noted.
  await expect(main(page).locator("p").filter({ hasText: "Limits noted" })).toHaveText(
    `${NOTICE} Limits noted by the extraction: hostnames and account names are redacted in the report; figure F2 was only partly legible.`,
  );
  // A card: the statement, the techniques, the kind, verified or not.
  await expect(card(page, 0).locator("> span").first()).toHaveText(
    "A maintainer account for a build dependency is taken over through a reused password, and a new package version is published from it.",
  );
  await expect(card(page, 0).locator("> span").last().locator("> span")).toHaveText([
    "T1078",
    "T1195.002",
    "report-supported",
    "verified",
    "",
    "evidence →",
  ]);
  await expect(card(page, 1).locator("> span").last().locator("> span")).toHaveText([
    "T1195.002",
    "T1059.006",
    "T1059.004",
    "report-supported",
    "verified",
    "",
    "evidence →",
  ]);
  await expect(card(page, 3).locator("> span").last().locator("> span")).toHaveText([
    "T1552.001",
    "T1553.002",
    "inferred",
    "not verified",
    "",
    "evidence →",
  ]);
  await expect(card(page, 0).getByText("verified", { exact: true })).toHaveCSS("color", "rgb(127, 214, 168)");
  await expect(card(page, 3).getByText("not verified", { exact: true })).toHaveCSS("color", "rgb(169, 178, 191)");
  await expect(count(page)).toHaveText("Showing 5 of 5 behaviors, in report order");
  await expect(check(page)).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
});

test("an extraction with no limits and no behaviors", async ({ page, api }) => {
  await open(page, api, { evidence: evidence("18.1", { limitations: [], behaviors: [] }) });
  await expect(count(page)).toHaveText("Showing 0 of 0 behaviors, in report order");
  await expect(main(page).locator("p").filter({ hasText: "untrusted report" })).toHaveText(NOTICE);
  await expect(cards(page)).toHaveCount(0);
});

test("the filter shows the behaviors it names and is in the address, by mouse and by keyboard", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(cards(page)).toHaveCount(5);
  await filter(page, "Not verified").click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}\\?show=unverified$`));
  await expect(filter(page, "Not verified")).toHaveAttribute("aria-pressed", "true");
  await expect(filter(page, "All")).toHaveAttribute("aria-pressed", "false");
  await expect(filter(page, "Not verified")).toHaveCSS("color", "rgb(242, 163, 58)");
  await expect(filter(page, "Not verified")).toHaveCSS("border-top-color", "rgb(242, 163, 58)");
  await expect(cards(page)).toHaveCount(3);
  await expect(count(page)).toHaveText("Showing 3 of 5 behaviors, in report order");

  // By keyboard: the three in the order drawn; Enter and Space press.
  await filter(page, "All").focus();
  await page.keyboard.press("Tab");
  await expect(filter(page, "Not verified")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(filter(page, "Inferred")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}\\?show=inferred$`));
  await expect(cards(page)).toHaveCount(2);
  await expect(card(page, 0)).toContainText("Signing credentials");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Space");
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}$`));
  await expect(cards(page)).toHaveCount(5);
  // The filter read no more than the page had: nothing was asked for.
  expect(api.calls("get", "/reports/{report_id}/evidence")).toHaveLength(1);
});

test("a filter opened from its address; one the page does not know is all", async ({ page, api }) => {
  await open(page, api, { address: `${ADDRESS}?show=inferred` });
  await expect(cards(page)).toHaveCount(2);
  await expect(filter(page, "Inferred")).toHaveAttribute("aria-pressed", "true");
  await page.goto(`${ADDRESS}?show=everything`);
  await expect(cards(page)).toHaveCount(5);
  await expect(filter(page, "All")).toHaveAttribute("aria-pressed", "true");
  // "Mapping to check" is not offered for mappings no remap touched: an
  // address that asks for it shows all.
  await page.goto(`${ADDRESS}?show=check`);
  await expect(filters(page)).toHaveText(["All", "Not verified", "Inferred"]);
  await expect(filter(page, "All")).toHaveAttribute("aria-pressed", "true");
  await expect(cards(page)).toHaveCount(5);
  await expect(count(page)).toHaveText("Showing 5 of 5 behaviors, in report order");
});

// The four options of the artboard's `mappings` setting.

type Expected = {
  filters: string[];
  check: string | null;
  toCheck: number[];
  /** The chips of the second and fourth cards. */
  chips: [string[], string[]];
  /** The notes beside the techniques of each behavior's panel, in order. */
  notes: Record<keyof typeof B, string[]>;
  why: Partial<Record<keyof typeof B, string>>;
  heading: string;
  state: string;
  warn: boolean;
  record: string;
};

const EXPECTED: Record<Mappings, Expected> = {
  "18.1": {
    filters: ["All", "Not verified", "Inferred"],
    check: null,
    toCheck: [],
    chips: [
      ["T1195.002", "T1059.006", "T1059.004"],
      ["T1552.001", "T1553.002"],
    ],
    notes: { account: [], package: [], thread: [], signing: [], deploy: [] },
    why: {},
    heading: "Techniques · ATT&CK 18.1",
    state: "ATT&CK 20.1 is the current release. These mappings were made against 18.1.",
    warn: true,
    record: "extraction 88 (active) · mapped against ATT&CK 18.1 on 2026-10-23",
  },
  remapped: {
    filters: ["All", "Not verified", "Inferred", "Mapping to check"],
    check:
      "4 mappings need a check. The remap to ATT&CK 20.1 could not carry them over cleanly. Open each one to see why, then mark it as checked, or re-run technique mapping to replace all mappings.",
    toCheck: [0, 1, 2, 4],
    chips: [
      ["T1195.002", "T1059"],
      ["T1552.001", "T1553"],
    ],
    notes: {
      account: ["revoked in 20.1 · check"],
      package: ["merged from T1059.006 and another mapping · check"],
      thread: ["not in 20.1 · still on 18.1 · check"],
      signing: ["replaces T1553.002 from 18.1"],
      deploy: ["deprecated in 20.1 · check"],
    },
    why: {
      account:
        "T1078 is revoked in ATT&CK 20.1 and the release names nothing usable in its place, so the remap carried the mapping over as it was. If the technique still fits the cited lines, mark it as checked. Otherwise re-run technique mapping on the report.",
      package:
        "In ATT&CK 20.1 several mappings of this behavior arrive at T1059, so the remap wrote one mapping for them. It keeps the confidence and rationale of the stronger one (T1059.006). The replaced mappings are kept, inactive. If T1059 fits the cited lines, mark it as checked. Otherwise re-run technique mapping on the report.",
      thread:
        "T1055.003 is not in ATT&CK 20.1, so the remap left this mapping on 18.1. Marking it as checked keeps it on 18.1. To map this behavior against 20.1, re-run technique mapping on the report.",
      deploy:
        "T1072 is deprecated in ATT&CK 20.1 and names no replacement, so the remap carried the mapping over as it was. If the technique still fits the cited lines, mark it as checked. Otherwise re-run technique mapping on the report.",
    },
    heading: "Techniques · ATT&CK 18.1 and 20.1",
    state: "Carried over from 18.1 by a remap, without a model. 4 mappings need a check.",
    warn: true,
    record: "extraction 88 (active) · remapped to ATT&CK 20.1 on 2026-11-11, from 18.1",
  },
  "no reasons": {
    filters: ["All", "Not verified", "Inferred", "Mapping to check"],
    check:
      "4 mappings need a check. The remap to ATT&CK 20.1 could not carry them over cleanly. Open each one to see why, then mark it as checked, or re-run technique mapping to replace all mappings.",
    toCheck: [0, 1, 2, 4],
    chips: [
      ["T1195.002", "T1059"],
      ["T1552.001", "T1553"],
    ],
    notes: {
      account: ["flagged by the remap · check"],
      package: ["flagged by the remap · check"],
      thread: ["flagged · check"],
      signing: ["replaces T1553.002 from 18.1"],
      deploy: ["flagged by the remap · check"],
    },
    why: {
      account:
        "The remap to ATT&CK 20.1 flagged this mapping before the service recorded why. Read the technique and the cited lines: if it fits, mark it as checked. Otherwise re-run technique mapping on the report.",
      thread:
        "This mapping is flagged for a check and the service recorded no reason. Read the technique and the cited lines: if it fits, mark it as checked. Otherwise re-run technique mapping on the report.",
    },
    heading: "Techniques · ATT&CK 18.1 and 20.1",
    state: "Carried over from 18.1 by a remap, without a model. 4 mappings need a check.",
    warn: true,
    record: "extraction 88 (active) · remapped to ATT&CK 20.1 on 2026-11-11, from 18.1",
  },
  "20.1": {
    filters: ["All", "Not verified", "Inferred"],
    check: null,
    toCheck: [],
    chips: [
      ["T1195.002", "T1059.006", "T1059.004"],
      ["T1552.001", "T1553.002"],
    ],
    notes: { account: [], package: [], thread: [], signing: [], deploy: [] },
    why: {},
    heading: "Techniques · ATT&CK 20.1",
    state: "Made against the current release.",
    warn: false,
    record: "extraction 88 (active) · mapped against ATT&CK 20.1 on 2026-11-11",
  },
};

const NAMES: Record<Mappings, string> = {
  "18.1": "made against 18.1",
  remapped: "remapped to 20.1",
  "no reasons": "remapped to 20.1, reasons not recorded",
  "20.1": "made against 20.1",
};
const KEYS = ["account", "package", "thread", "signing", "deploy"] as const;

for (const option of ["18.1", "remapped", "no reasons", "20.1"] as const) {
  test(`mappings ${NAMES[option]}: the notice, the filter, the cards, each panel's notes and the details`, async ({
    page,
    api,
  }) => {
    const expected = EXPECTED[option];
    await open(page, api, { evidence: evidence(option) });
    await expect(cards(page)).toHaveCount(5);
    await expect(filters(page)).toHaveText(expected.filters);

    // The notice over the tabs.
    if (expected.check === null) {
      await expect(check(page)).toHaveCount(0);
    } else {
      await expect(check(page).locator("span")).toHaveText(expected.check);
      await expect(check(page)).toHaveCSS("background-color", "rgb(42, 34, 19)");
      await expect(check(page)).toHaveCSS("color", "rgb(246, 189, 107)");
    }
    // The cards: their chips, and which say "check mapping".
    await expect(card(page, 1).locator("> span").last().locator("> span").filter({ hasText: /^T\d/ })).toHaveText(
      expected.chips[0],
    );
    await expect(card(page, 3).locator("> span").last().locator("> span").filter({ hasText: /^T\d/ })).toHaveText(
      expected.chips[1],
    );
    for (let index = 0; index < 5; index += 1) {
      await expect(card(page, index).getByText("check mapping", { exact: true })).toHaveCount(
        expected.toCheck.includes(index) ? 1 : 0,
      );
    }

    // Each behavior's panel: the note beside each technique, and why.
    await card(page, 0).click();
    for (const key of KEYS) {
      await expect(page).toHaveURL(new RegExp(`behavior=${B[key]}$`));
      const rows = panel(page).locator("div").filter({ has: page.locator("> button[aria-label^='About ']") });
      const notes = rows.locator("> span");
      await expect(notes).toHaveText(expected.notes[key]);
      const why = expected.why[key];
      const box = panel(page).getByRole("note");
      if (why !== undefined) {
        // The box also holds an operator's two buttons (report.marks.spec.ts).
        await expect(box.locator("> span")).toHaveText([why]);
        await expect(notes.filter({ hasText: "· check" })).toHaveCSS("color", "rgb(246, 189, 107)");
      } else if (option === "18.1" || option === "20.1") {
        await expect(box).toHaveCount(0);
      }
      await panel(page).getByRole("button", { name: "Next behavior" }).click();
    }
    await page.keyboard.press("Escape");
    await expect(panel(page)).toBeHidden();

    // "Mapping to check" shows the flagged behaviors; the notice's link sets it.
    if (expected.check !== null) {
      await check(page).getByRole("link", { name: "Show them" }).click();
      await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}\\?show=check$`));
      await expect(filter(page, "Mapping to check")).toHaveAttribute("aria-pressed", "true");
      await expect(cards(page)).toHaveCount(4);
      await expect(count(page)).toHaveText("Showing 4 of 5 behaviors, in report order");
      await filter(page, "All").click();
    }

    // The details panel: the releases, the sentence, the record.
    await page.getByRole("button", { name: "Report details" }).click();
    const details = page.getByRole("dialog", { name: "Report details" });
    await expect(details.getByRole("heading", { level: 2 }).nth(2)).toHaveText(expected.heading);
    const state = details.getByText(expected.state, { exact: true });
    await expect(state).toHaveCSS("color", expected.warn ? "rgb(246, 189, 107)" : "rgb(169, 178, 191)");
    await expect(details).toContainText(expected.record);
  });
}

test("one mapping to check: 'Show it'; a job under way hides the notice", async ({ page, api }) => {
  const one = evidence("18.1");
  one.behaviors[4]!.mappings[0] = mapping(609, "T1072", "Software Deployment Tools", {
    attack_version: "20.1",
    run: { id: 322, kind: "upgrade_remap", created_at: "2026-11-11T10:00:00Z" },
    needs_review: true,
    review_reason: "deprecated",
    remapped_from: { attack_id: "T1072", attack_version: "18.1" },
  });
  await stopClock(page);
  await open(page, api, { evidence: one, report: report({ latest_job: null }) });
  await expect(check(page).locator("span")).toHaveText(
    "1 mapping needs a check. The remap to ATT&CK 20.1 could not carry it over cleanly. Open each one to see why, then mark it as checked, or re-run technique mapping to replace all mappings.",
  );
  await expect(check(page).getByRole("link")).toHaveText("Show it");
  // A mapping run is queued: the mappings are about to be replaced.
  api.answer(
    "get",
    "/reports/{report_id}",
    report({ latest_job: { id: 433, kind: "technique_mapping", state: "queued", error: null } }),
  );
  await page.reload();
  await expect(main(page).getByRole("status").filter({ hasText: "as job #433" })).toBeVisible();
  await expect(cards(page)).toHaveCount(5);
  await expect(check(page)).toHaveCount(0);
});

// The panel of a behavior.

test("a card opens its behavior's panel by mouse; the panel as the service's answers fill it", async ({
  page,
  api,
}) => {
  await open(page, api);
  await card(page, 2).click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}\\?behavior=${B.thread}$`));
  const drawer = panel(page);
  await expect(drawer).toHaveAccessibleName("Behavior B17 · report-supported");
  await expect(openCard(page)).toHaveCount(1);
  await expect(openCard(page)).toHaveCSS("border-top-color", "rgb(242, 163, 58)");
  await expect(drawer.locator("p").first()).toHaveText(
    "The implant maps a section into the target and redirects an existing thread to it by rewriting the thread context, without creating a remote thread.",
  );
  await expect(drawer.getByRole("heading", { level: 2 })).toHaveText([
    "Technical detail",
    "Mapped techniques",
    "Source text · L96–117, F3",
  ]);
  await expect(drawer.locator("code")).toHaveText(["NtMapViewOfSection → SetThreadContext → ResumeThread"]);
  await expect(about(page, "T1055.003")).toHaveAccessibleName("About T1055.003 Thread Execution Hijacking");
  await expect(drawer).toContainText(
    "Mapping rationale: the text names suspension of an existing thread and a context rewrite to point it at the mapped section.",
  );
  await expect(drawer).toContainText("No procedure linked.");

  // The lines it cites, with one before and one after: asked for once.
  expect(sourceCalls(api).map((call) => [call.params, call.query])).toEqual([
    [{ report_id: String(ID) }, { lines: ["95-118"] }],
  ]);
  const rows = drawer.locator("div").filter({ has: page.locator("> span + span") }).filter({ hasNot: page.locator("div") });
  await expect(rows).toHaveCount(24);
  await expect(rows.first()).toHaveText("95### Stage two: in-memory execution");
  await expect(rows.nth(1)).toHaveText("96The second stage never writes its payload to disk. It starts");
  await expect(rows.last().locator("span").first()).toHaveText("118");
  // The cited lines are marked; the two around them are not.
  await expect(rows.first()).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(rows.nth(1)).toHaveCSS("background-color", "rgb(34, 28, 16)");
  await expect(rows.nth(1)).toHaveCSS("border-left-color", "rgb(242, 163, 58)");
  await expect(rows.nth(22)).toHaveCSS("background-color", "rgb(34, 28, 16)");
  await expect(rows.last()).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(drawer.getByRole("link", { name: "Open in full text" })).toHaveAttribute(
    "href",
    `/app/reports/${ID}/text?lines=96-117`,
  );

  // The figure it cites: its number as the way to the figure, and its description.
  expect(api.calls("get", "/reports/{report_id}/figures/{ordinal}").map((call) => call.params)).toEqual([
    { report_id: String(ID), ordinal: "3" },
  ]);
  await expect(drawer.getByRole("link", { name: "Open figure F3" })).toHaveAttribute(
    "href",
    `/app/reports/${ID}/figures?figure=3`,
  );
  await expect(drawer.locator("figcaption")).toHaveText(
    "F3 · cited figureDecompiled routine showing the section mapping call followed by the thread context write.",
  );
  // Its buttons: the cross, the technique, and in the foot an operator's
  // "Mark verified" (report.marks.spec.ts), "Link procedure", "↑" and "↓".
  await expect(drawer.getByRole("button")).toHaveCount(6);
  expect(api.log().filter((line) => !line.startsWith("GET "))).toEqual([]);
});

test("the panel by keyboard: Enter opens it, Escape closes it and the card has the focus again", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(cards(page)).toHaveCount(5);
  // The cards follow the filter in the Tab order.
  await filter(page, "Inferred").focus();
  await page.keyboard.press("Tab");
  await expect(card(page, 0)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(card(page, 1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(panel(page)).toHaveAccessibleName("Behavior B16 · report-supported");
  await expect(page).toHaveURL(new RegExp(`behavior=${B.package}$`));
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}$`));
  await expect(card(page, 1)).toBeFocused();

  // Space opens it too; the cross closes it; so does a press beside it.
  await page.keyboard.press("Space");
  await expect(panel(page)).toBeVisible();
  await panel(page).getByRole("button", { name: "Close" }).click();
  await expect(panel(page)).toBeHidden();
  await expect(card(page, 1)).toBeFocused();
  await card(page, 3).click();
  await expect(panel(page)).toHaveAccessibleName("Behavior B18 · inferred");
  await page.mouse.click(300, 400);
  await expect(panel(page)).toBeHidden();
  await expect(card(page, 3)).toBeFocused();
});

test("'↑' and '↓' go through the behaviors shown, by mouse and by keyboard, and stop at the ends", async ({
  page,
  api,
}) => {
  await open(page, api, { address: `${ADDRESS}?behavior=${B.account}` });
  const drawer = panel(page);
  const previous = drawer.getByRole("button", { name: "Previous behavior" });
  const next = drawer.getByRole("button", { name: "Next behavior" });
  await expect(drawer).toHaveAccessibleName("Behavior B15 · report-supported");
  // At the first: "↑" stays.
  await previous.click();
  await expect(drawer).toHaveAccessibleName("Behavior B15 · report-supported");
  await next.click();
  await expect(drawer).toHaveAccessibleName("Behavior B16 · report-supported");
  await expect(page).toHaveURL(new RegExp(`behavior=${B.package}$`));
  await expect(openCard(page)).toContainText("A trojanized Python package");
  // The panel stays open and the button keeps the focus, for the next press.
  await expect(next).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(drawer).toHaveAccessibleName("Behavior B17 · report-supported");
  await page.keyboard.press("Space");
  await page.keyboard.press("Space");
  await expect(drawer).toHaveAccessibleName("Behavior B19 · inferred");
  await page.keyboard.press("Space");
  await expect(drawer).toHaveAccessibleName("Behavior B19 · inferred");
  await page.keyboard.press("Shift+Tab");
  await expect(previous).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(drawer).toHaveAccessibleName("Behavior B18 · inferred");
  await expect(drawer).toContainText(
    "Uncertainty: the report shows the signed artifact but not how the credentials were read.",
  );
  // Each behavior's lines were asked for as it was shown.
  await expect
    .poll(() => sourceCalls(api).map((call) => call.query["lines"]![0]))
    .toEqual(["51-61", "70-89", "95-118", "130-141", "151-159", "130-141"]);
  // Escape gives the focus to the card of the behavior now shown.
  await page.keyboard.press("Escape");
  await expect(card(page, 3)).toBeFocused();
});

test("with a filter, '↑' and '↓' go through the behaviors it shows", async ({ page, api }) => {
  await open(page, api, { address: `${ADDRESS}?show=inferred&behavior=${B.signing}` });
  const drawer = panel(page);
  await expect(drawer).toHaveAccessibleName("Behavior B18 · inferred");
  await drawer.getByRole("button", { name: "Previous behavior" }).click();
  await expect(drawer).toHaveAccessibleName("Behavior B18 · inferred");
  await drawer.getByRole("button", { name: "Next behavior" }).click();
  await expect(drawer).toHaveAccessibleName("Behavior B19 · inferred");
  await expect(page).toHaveURL(new RegExp(`show=inferred&behavior=${B.deploy}$`));
});

test("a behavior opened from its address is marked and in view; one the evidence does not have says so", async ({
  page,
  api,
}) => {
  const many = evidence("18.1");
  many.behaviors = [
    ...Array.from({ length: 30 }, (_, index) => behavior(4000 + index, `An earlier behavior, number ${index + 1}.`)),
    ...many.behaviors,
  ];
  await open(page, api, { evidence: many, address: `${ADDRESS}?behavior=${B.thread}` });
  await expect(panel(page)).toHaveAccessibleName("Behavior B17 · report-supported");
  await expect(openCard(page)).toContainText("The implant maps a section into the target");
  await expect(openCard(page)).toBeInViewport();

  // An ID the published evidence does not have: no panel, and a line saying so.
  await page.goto(`${ADDRESS}?behavior=9999`);
  await expect(cards(page)).toHaveCount(35);
  await expect(panel(page)).toHaveCount(0);
  await expect(main(page).getByRole("status").filter({ hasText: "Behavior 9999" })).toHaveText(
    "Behavior 9999 is not in this report's published evidence. It may belong to an earlier extraction of the report.",
  );
  // Something that is not an ID is dropped.
  await page.goto(`${ADDRESS}?behavior=abc`);
  await expect(cards(page)).toHaveCount(35);
  await expect(panel(page)).toHaveCount(0);
  await expect(main(page).getByRole("status").filter({ hasText: "Behavior" })).toHaveCount(0);
});

test("a behavior with several citations, one line, no line, no mapping and a procedure", async ({
  page,
  api,
}) => {
  const some = evidence("18.1");
  const cite = (start: number | null, end: number | null, ordinal: number | null = null) => ({
    start_line: start,
    end_line: end,
    figure_id: ordinal === null ? null : 30 + ordinal,
    figure_ordinal: ordinal,
  });
  some.behaviors = [
    behavior(4201, "Cited to two ranges and one line.", {
      sources: [cite(1, 2), cite(104, 104), cite(410, 412)],
      procedures: [procedure(71, "Sample procedure one"), procedure(80, "Another <b>procedure</b>")],
    }),
    behavior(4202, "Cited to a figure and to no line.", { sources: [cite(null, null, 3)] }),
    behavior(4203, "Cited to nothing.", {}),
  ];
  api.answer("get", "/reports/{report_id}/figures/{ordinal}", { ...FIGURE, description: null });
  await open(page, api, { evidence: some, address: `${ADDRESS}?behavior=4201` });
  api.answer("get", "/reports/{report_id}/figures/{ordinal}", { ...FIGURE, description: null });
  const drawer = panel(page);
  await expect(drawer.getByRole("heading", { level: 2 })).toHaveText([
    "Mapped techniques",
    "Source text · L1–2, L104, L410–412",
  ]);
  await expect(drawer).toContainText("No technique is mapped to this behavior.");
  await expect(drawer).toContainText("Procedures: Sample procedure one, Another <b>procedure</b>");
  // One request for each citation; the first starts at line 1, the last ends where the text does.
  await expect
    .poll(() => sourceCalls(api).map((call) => call.query["lines"]![0]).sort())
    .toEqual(["1-3", "103-105", "409-413"]);
  await expect(drawer.getByRole("link", { name: /in full text$/ })).toHaveText([
    "Open L1–2 in full text",
    "Open L104 in full text",
    "Open L410–412 in full text",
  ]);
  await expect(drawer.getByRole("link", { name: "Open L104 in full text" })).toHaveAttribute(
    "href",
    `/app/reports/${ID}/text?lines=104`,
  );
  await expect(drawer.getByText(lineText(104), { exact: true })).toHaveCSS("color", "rgb(242, 244, 247)");
  await expect(drawer.getByText(lineText(105), { exact: true })).toHaveCSS("color", "rgb(169, 178, 191)");

  // A figure and no line: no lines are asked for; the caption stands in for a description.
  await drawer.getByRole("button", { name: "Next behavior" }).click();
  await expect(drawer.getByRole("heading", { level: 2 })).toHaveText(["Mapped techniques", "Source text · F3"]);
  await expect(drawer.locator("figcaption")).toHaveText("F3 · cited figureInjection routine, decompiled");
  await expect(drawer.getByRole("link", { name: /in full text$/ })).toHaveCount(0);
  // Nothing cited: no source text at all.
  await drawer.getByRole("button", { name: "Next behavior" }).click();
  await expect(drawer.getByRole("heading", { level: 2 })).toHaveText(["Mapped techniques"]);
  expect(sourceCalls(api)).toHaveLength(3);
});

test("the cited lines cannot be read: the panel says so in their place and tries again", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let answer: "down" | "gone" | "up" = "down";
  await signIn(page, api);
  answerReport(api);
  const answered = api.calls.bind(api);
  api.answer("get", "/reports/{report_id}/source", (call) =>
    answer === "down"
      ? down()
      : answer === "gone"
        ? refuse(409, "conflict", "The report's text has <b>not</b> been confirmed yet.")
        : { report_id: ID, line_count: 412, start_line: 95, end_line: 118, text: `L000096: ${call.query["lines"]![0]}` },
  );
  await page.goto(`${ADDRESS}?behavior=${B.thread}`);
  const drawer = panel(page);
  const failing = drawer.getByRole("status").filter({ hasText: "The service is not available." });
  await expect(failing).toContainText("The page tries again in 5 seconds.");
  // The rest of the panel and of the page is there.
  await expect(drawer.locator("code")).toHaveCount(1);
  await expect(drawer.locator("figcaption")).toBeVisible();
  await expect(page.locator("main h1")).toHaveText(TITLE);
  await expect(page.locator("main > [role=status]")).toHaveCount(0);
  await page.clock.runFor(5000);
  await expect(failing).toContainText("The page tries again in 10 seconds.");
  answer = "up";
  await failing.getByRole("button", { name: "Try again now" }).click();
  await expect(drawer.getByText("95-118", { exact: true })).toBeVisible();
  await expect(failing).toHaveCount(0);
  expect(answered("get", "/reports/{report_id}/source")).toHaveLength(3);

  // A refusal is the service's message, there, and is not asked again.
  answer = "gone";
  await drawer.getByRole("button", { name: "Next behavior" }).click();
  await expect(drawer.getByRole("alert")).toHaveText("The report's text has <b>not</b> been confirmed yet.");
  await expect(drawer.getByRole("link", { name: "Open in full text" })).toHaveCount(0);
  await page.clock.runFor(60_000);
  expect(answered("get", "/reports/{report_id}/source")).toHaveLength(4);
});

test("a cited figure that cannot be read says so in its place", async ({ page, api }) => {
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}/figures/{ordinal}", () => notFound("Figure"));
  await page.goto(`${ADDRESS}?behavior=${B.thread}`);
  const drawer = panel(page);
  await expect(drawer.getByRole("alert")).toHaveText("Figure not found.");
  await expect(drawer.locator("figure")).toHaveCount(0);
  await expect(drawer.getByRole("link", { name: "Open in full text" })).toBeVisible();
  await expect(page.locator("main h1")).toHaveText(TITLE);
});

test("lines that arrive for the behavior before are not shown under the next one", async ({
  page,
  api,
}) => {
  const gate = held();
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}/source", async (call) => {
    const asked = call.query["lines"]![0]!;
    if (asked === "51-61") await gate.promise;
    return { report_id: ID, line_count: 412, start_line: 1, end_line: 2, text: `L000052: the lines ${asked}` };
  });
  await page.goto(`${ADDRESS}?behavior=${B.account}`);
  const drawer = panel(page);
  await expect(drawer.getByRole("status")).toHaveText("Loading the cited lines…");
  await drawer.getByRole("button", { name: "Next behavior" }).click();
  await expect(drawer).toHaveAccessibleName("Behavior B16 · report-supported");
  await expect(drawer.getByText("the lines 70-89", { exact: true })).toBeVisible();
  // The first behavior's request was given up; its answer changes nothing.
  expect(sourceCalls(api)[0]!.aborted).toBe(true);
  gate.release();
  await expect(drawer.getByText("the lines 70-89", { exact: true })).toBeVisible();
  await expect(drawer.getByText("the lines 51-61", { exact: true })).toHaveCount(0);
});

// The technique panel.

test("a technique opens its panel: what the mapping's release says of it, and the reports mapped to it", async ({
  page,
  api,
}) => {
  await open(page, api, { address: `${ADDRESS}?behavior=${B.thread}` });
  await about(page, "T1055.003").click();
  const dialog = techniqueDialog(page, "Thread Execution Hijacking");
  await expect(dialog).toBeVisible();
  // Asked for in the release the mapping records, not in the current one.
  expect(api.calls("get", "/techniques/{attack_id}").map((call) => [call.params, call.query])).toEqual([
    [{ attack_id: "T1055.003" }, { version: ["18.1"] }],
  ]);
  expect(api.calls("get", "/techniques/{attack_id}/reports").map((call) => [call.params, call.query])).toEqual([
    [{ attack_id: "T1055.003" }, { limit: ["11"] }],
  ]);
  await expect(dialog.locator("div > span").first()).toHaveText("T1055.003");
  await expect(dialog.locator("dt")).toHaveText(["Release", "Tactics", "Platforms", "Status"]);
  await expect(dialog.locator("dd")).toHaveText([
    "ATT&CK 18.1, as this mapping records it",
    "defense-evasion, privilege-escalation",
    "Windows",
    "in use",
  ]);
  await expect(dialog).toContainText("Adversaries may inject malicious code into hijacked processes");
  await expect(dialog).toContainText("Detection text and data sources are not loaded for releases from 18 on.");
  await expect(dialog.getByRole("heading", { level: 3 })).toHaveText("Reports mapped to this technique");
  const rows = dialog.getByRole("link");
  await expect(rows).toHaveText([
    "Edge device persistence in telecom networks2026-11-04 · 1 behavior",
    "Help desk social engineering to cloud takeover2026-11-03 · 3 behaviors",
    `${TITLE}this report · 2 behaviors`,
  ]);
  await expect(rows.first()).toHaveAttribute("href", "/app/reports/211");
  await expect(dialog).toContainText("Showing all 3 reports mapped to it.");

  // Escape closes the technique panel and nothing else; the technique has the focus again.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(panel(page)).toBeVisible();
  await expect(about(page, "T1055.003")).toBeFocused();
  // By keyboard: Enter opens it, "Close" closes it.
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  await expect(about(page, "T1055.003")).toBeFocused();
  // Escape again closes the behavior's panel, and the card has the focus.
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
  await expect(card(page, 2)).toBeFocused();
});

test("a technique that is revoked, deprecated, or left behind by the remap says so", async ({
  page,
  api,
}) => {
  await open(page, api, { evidence: evidence("remapped"), address: `${ADDRESS}?behavior=${B.account}` });
  api.answer("get", "/techniques/{attack_id}", (call) =>
    technique({
      attack_id: call.params["attack_id"]!,
      attack_version: call.query["version"]![0]!,
      revoked: call.params["attack_id"] === "T1078",
      revoked_by: call.params["attack_id"] === "T1078" ? { attack_id: "T1078.004", name: "Cloud Accounts" } : null,
      deprecated: call.params["attack_id"] === "T1072",
      detection: call.params["attack_id"] === "T1072" ? "Watch the deployment tool." : null,
    }),
  );
  await about(page, "T1078").click();
  let dialog = techniqueDialog(page, "Valid Accounts");
  await expect(dialog.locator("dd").first()).toHaveText("ATT&CK 20.1, as this mapping records it");
  await expect(dialog.locator("dd").last()).toHaveText("revoked in this release · replaced by T1078.004");
  await expect(dialog.locator("dd").last()).toHaveCSS("color", "rgb(246, 189, 107)");
  await dialog.getByRole("button", { name: "Close" }).click();

  // Left on 18.1: the technique is read from that release.
  await page.goto(`${ADDRESS}?behavior=${B.thread}`);
  await about(page, "T1055.003").click();
  dialog = techniqueDialog(page, "Thread Execution Hijacking");
  await expect(dialog.locator("dd").first()).toHaveText("ATT&CK 18.1, as this mapping records it");
  await expect(dialog.locator("dd").last()).toHaveText("not in the current release · shown from 18.1");
  expect(api.calls("get", "/techniques/{attack_id}").at(-1)!.query).toEqual({ version: ["18.1"] });
  await dialog.getByRole("button", { name: "Close" }).click();

  await page.goto(`${ADDRESS}?behavior=${B.deploy}`);
  await about(page, "T1072").click();
  dialog = techniqueDialog(page, "Software Deployment Tools");
  await expect(dialog.locator("dd").last()).toHaveText("deprecated in this release");
  // The release has detection text for this one: the line that it has none is not shown.
  await expect(dialog).not.toContainText("Detection text and data sources are not loaded");
});

test("the technique panel with more reports than it lists, with none, and with a report that has no title", async ({
  page,
  api,
}) => {
  await open(page, api, { address: `${ADDRESS}?behavior=${B.thread}` });
  api.answer(
    "get",
    "/techniques/{attack_id}/reports",
    Array.from({ length: 11 }, (_, index) => techniqueReport(300 - index, index === 0 ? null : `Report ${300 - index}`, null, 2)),
  );
  await about(page, "T1055.003").click();
  const dialog = techniqueDialog(page, "Thread Execution Hijacking");
  await expect(dialog.getByRole("link")).toHaveCount(10);
  await expect(dialog.getByRole("link").first()).toHaveText("Report 3002 behaviors");
  await expect(dialog).toContainText("Showing the newest 10 reports; more are mapped to it.");
  await dialog.getByRole("button", { name: "Close" }).click();
  api.answer("get", "/techniques/{attack_id}/reports", []);
  await about(page, "T1055.003").click();
  await expect(dialog.getByRole("link")).toHaveCount(0);
  await expect(dialog).toContainText("No report with published evidence is mapped to it.");
});

test("a technique the release does not have, and reports that cannot be read: each says so in its place", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let answer: "down" | "up" = "down";
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/techniques/{attack_id}", () => notFound("Technique"));
  api.answer("get", "/techniques/{attack_id}/reports", () => (answer === "down" ? down() : TECHNIQUE_REPORTS));
  await page.goto(`${ADDRESS}?behavior=${B.thread}`);
  await about(page, "T1055.003").click();
  const dialog = techniqueDialog(page, "Thread Execution Hijacking");
  // The panel keeps the ID and the name the mapping has.
  await expect(dialog.locator("div > span").first()).toHaveText("T1055.003");
  await expect(dialog.getByRole("alert")).toHaveText("Technique not found.");
  await expect(dialog.locator("dl")).toHaveCount(0);
  const failing = dialog.getByRole("status").filter({ hasText: "The service is not available." });
  await expect(failing).toContainText("The page tries again in 5 seconds.");
  // Neither blanks the page or the panel under it.
  await expect(page.locator("main h1")).toHaveText(TITLE);
  await expect(page.locator("main > [role=status]")).toHaveCount(0);

  // Escape with both parts failed closes the technique panel first.
  await page.keyboard.press("Escape");
  await closes(page, dialog);
  await expect(panel(page)).toBeVisible();
  await about(page, "T1055.003").click();
  await page.clock.runFor(500);
  answer = "up";
  await page.clock.runFor(5000);
  await expect(dialog.getByRole("link")).toHaveCount(3);
  // The technique that was not found is not asked for again by the page.
  await page.clock.runFor(60_000);
  expect(api.calls("get", "/techniques/{attack_id}")).toHaveLength(2);
});

test("a report in the technique panel opens that report; Back brings the panel back without the technique panel", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReport(api);
  api.answer("get", "/reports/{report_id}", (call) =>
    call.params["report_id"] === "211"
      ? report({ id: 211, title: "Edge device persistence in telecom networks", active_extraction_id: null, summary: null, duplicates: [] })
      : report(),
  );
  await page.goto(`${ADDRESS}?behavior=${B.thread}`);
  await about(page, "T1055.003").click();
  const dialog = techniqueDialog(page, "Thread Execution Hijacking");
  await dialog.getByRole("link", { name: /^Edge device persistence/ }).click();
  await expect(page).toHaveURL(/\/app\/reports\/211$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Edge device persistence in telecom networks");
  // Nothing of the report before is open over it.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(cards(page)).toHaveCount(0);

  // Back: the address had the behavior, so its panel is open; the technique panel
  // was the page's own and does not come back.
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}\\?behavior=${B.thread}$`));
  await expect(panel(page)).toHaveAccessibleName("Behavior B17 · report-supported");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.goForward();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Edge device persistence in telecom networks");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

// The procedures.

test("'Procedures' lists the procedures of the behavior's techniques, with the linked ones marked", async ({
  page,
  api,
}) => {
  const some = evidence("18.1");
  some.behaviors[1]!.procedures = [PROCEDURES[1]!, procedure(90, "A procedure of another technique", "T1105", null)];
  // As a reader, for whom the dialog only lists. An operator's has the
  // controls that link and create (report.marks.spec.ts).
  await open(page, api, { who: READER, evidence: some, address: `${ADDRESS}?behavior=${B.package}` });
  api.answer("get", "/procedures", (call) => {
    const id = call.query["technique"]![0]!;
    return id === "T1059.006"
      ? [procedure(75, "Install hook in setup.py", id, "Linux"), procedure(74, "Sitecustomize <i>import</i>", id, null)]
      : id === "T1195.002"
        ? [{ ...PROCEDURES[1]!, technique_attack_id: id }]
        : [];
  });
  const drawer = panel(page);
  await expect(drawer).toContainText(
    "Procedures: Sample procedure one for T1055.003, A procedure of another technique",
  );
  await drawer.getByRole("button", { name: "Procedures" }).click();
  const dialog = proceduresDialog(page);
  await expect(dialog).toHaveAccessibleName("Procedures for behavior B16");
  await expect(dialog).toContainText(
    "A procedure is our own name for one specific way of carrying out a technique. It does not change when ATT&CK does.",
  );
  // One request for each technique the behavior is mapped to, by its exact ID.
  expect(
    api
      .calls("get", "/procedures")
      .map((call) => call.query)
      .sort((a, b) => a["technique"]![0]!.localeCompare(b["technique"]![0]!)),
  ).toEqual([
    { technique: ["T1059.004"], limit: ["200"] },
    { technique: ["T1059.006"], limit: ["200"] },
    { technique: ["T1195.002"], limit: ["200"] },
  ]);
  // A linked procedure of a technique that is not mapped is listed first; a linked one is marked.
  await expect(dialog.getByRole("listitem")).toHaveText([
    "A procedure of another techniqueT1105 · linked",
    "Sample procedure one for T1055.003T1195.002 · Windows · linked",
    "Install hook in setup.pyT1059.006 · Linux",
    "Sitecustomize <i>import</i>T1059.006",
  ]);
  // It only lists.
  await expect(dialog.getByRole("button")).toHaveText(["Done"]);

  // Escape closes the list and nothing else; the button has the focus again.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Procedures" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toBeHidden();
  await expect(drawer.getByRole("button", { name: "Procedures" })).toBeFocused();
  // Another behavior's list starts closed.
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await drawer.getByRole("button", { name: "Next behavior" }).click();
  await expect(drawer).toHaveAccessibleName("Behavior B17 · report-supported");
  await expect(page.getByRole("dialog")).toHaveCount(1);
});

test("no procedure for the techniques, a behavior with no technique, and a list that cannot be read", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let answer: "none" | "down" = "none";
  const some = evidence("18.1");
  some.behaviors.push(behavior(4120, "A behavior that is mapped to nothing.", {}));
  // As a reader: the list alone (an operator's dialog is in report.marks.spec.ts).
  await signIn(page, api, READER);
  answerReport(api, { evidence: some });
  api.answer("get", "/procedures", () => (answer === "down" ? down() : []));
  await page.goto(`${ADDRESS}?behavior=${B.package}`);
  const drawer = panel(page);
  await drawer.getByRole("button", { name: "Procedures" }).click();
  const dialog = proceduresDialog(page);
  await expect(dialog).toContainText("No procedure is listed for T1195.002, T1059.006, T1059.004.");
  await expect(dialog.getByRole("listitem")).toHaveCount(0);
  // Escape on the empty list closes it first, the panel second.
  await page.keyboard.press("Escape");
  await closes(page, dialog);
  await expect(drawer).toBeVisible();

  // The list fails: it says so in the dialog, with its wait, and the page is as it was.
  answer = "down";
  await drawer.getByRole("button", { name: "Procedures" }).click();
  await page.clock.runFor(500);
  const failing = dialog.getByRole("status").filter({ hasText: "The service is not available." });
  await expect(failing).toContainText("The page tries again in 5 seconds.");
  await expect(page.locator("main > [role=status]")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await closes(page, dialog);
  await expect(drawer).toBeVisible();
  // Closed, it is not tried again.
  const asked = api.calls("get", "/procedures").length;
  await page.clock.runFor(60_000);
  expect(api.calls("get", "/procedures")).toHaveLength(asked);

  // No technique: nothing is asked for.
  await page.goto(`${ADDRESS}?behavior=4120`);
  await drawer.getByRole("button", { name: "Procedures" }).click();
  await page.clock.runFor(500);
  await expect(dialog).toContainText(
    "The behavior is mapped to no technique, so no procedure is listed for it.",
  );
  expect(api.calls("get", "/procedures")).toHaveLength(asked);
});

// Untrusted text, the roles, the key.

test("a statement, a rationale, a detail, a line, a description and a name with markup show as text", async ({
  page,
  api,
}) => {
  const markup = '<img src=x onerror=alert(1)> **bold** [link](javascript:alert(1))';
  const some: Evidence = evidence("18.1");
  some.limitations = [`a limit ${markup}`];
  some.notice = `Notice ${markup}`;
  const thread = some.behaviors[2]!;
  thread.statement = `Statement ${markup}`;
  thread.uncertainties = [`unsure ${markup}`];
  thread.mappings[0] = { ...thread.mappings[0]!, name: `Name ${markup}`, rationale: `because ${markup}` };
  some.technical_details[0] = { ...some.technical_details[0]!, value: `detail ${markup}` };
  await signIn(page, api);
  answerReport(api, { evidence: some });
  api.answer("get", "/reports/{report_id}/source", {
    report_id: ID,
    line_count: 412,
    start_line: 95,
    end_line: 96,
    text: `L000095: before\nL000096: line ${markup}`,
  });
  api.answer("get", "/reports/{report_id}/figures/{ordinal}", { ...FIGURE, description: `figure ${markup}` });
  api.answer("get", "/techniques/{attack_id}", technique({ description: `description ${markup}`, tactics: [`tactic ${markup}`] }));
  api.answer("get", "/techniques/{attack_id}/reports", [techniqueReport(211, `Report ${markup}`, "2026-11-04", 1)]);
  await page.goto(`${ADDRESS}?behavior=${B.thread}`);
  const drawer = panel(page);
  await expect(drawer.locator("p").first()).toHaveText(`Statement ${markup}`);
  await expect(drawer).toContainText(`Uncertainty: unsure ${markup}`);
  await expect(drawer.locator("code")).toHaveText([`detail ${markup}`]);
  await expect(drawer).toContainText(`Mapping rationale: because ${markup}`);
  await expect(drawer.getByText(`line ${markup}`, { exact: true })).toBeVisible();
  await expect(drawer.locator("figcaption")).toContainText(`figure ${markup}`);
  await expect(page.locator('section[aria-label="Behaviors"] > button').nth(2)).toContainText(`Statement ${markup}`);
  await expect(page.locator("main p").filter({ hasText: "Notice" })).toHaveText(
    `Notice ${markup} Limits noted by the extraction: a limit ${markup}`,
  );
  await drawer.getByRole("button", { name: /^About T1055\.003 / }).click();
  const dialog = techniqueDialog(page, `Name ${markup}`);
  await expect(dialog).toContainText(`description ${markup}`);
  await expect(dialog).toContainText(`tactic ${markup}`);
  await expect(dialog.getByRole("link")).toHaveText([`Report ${markup}2026-11-04 · 1 behavior`]);
  // The one picture is the cited figure's own, fetched with the key.
  await expect(page.locator('img:not([src^="blob:"])')).toHaveCount(0);
  await expect(page.locator("strong", { hasText: "bold" })).toHaveCount(0);
  await expect(page.locator('a[href^="javascript"]')).toHaveCount(0);
});

test("a reader reads the evidence, a behavior's panel, the technique panel and the procedures", async ({
  page,
  api,
}) => {
  await open(page, api, { who: READER, address: `${ADDRESS}?behavior=${B.thread}` });
  const drawer = panel(page);
  await expect(drawer.getByRole("link", { name: "Open in full text" })).toBeVisible();
  await about(page, "T1055.003").click();
  await expect(techniqueDialog(page, "Thread Execution Hijacking").locator("dd")).toHaveCount(4);
  await page.keyboard.press("Escape");
  await drawer.getByRole("button", { name: "Procedures" }).click();
  await expect(proceduresDialog(page).getByRole("listitem")).toHaveCount(2);
  expect(api.log().filter((line) => !line.startsWith("GET "))).toEqual([]);
});

test("a key refused while a panel is open: the key dialog is over it, Escape closes the dialog first, and a new key reads again", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let refused = false;
  await signIn(page, api);
  answerReport(api);
  answerReports(api);
  api.answer("get", "/techniques/{attack_id}", () =>
    refused ? refuse(401, "unauthenticated", "A valid API key is required.") : technique(),
  );
  await page.goto(`${ADDRESS}?behavior=${B.thread}`);
  const drawer = panel(page);
  await expect(drawer.getByRole("link", { name: "Open in full text" })).toBeVisible();
  refused = true;
  await about(page, "T1055.003").click();
  await page.clock.runFor(500);
  await expect(keyDialog(page)).toBeVisible();
  // What was read stays under it.
  await expect(page.locator('[role="dialog"]').filter({ hasText: "Open in full text" })).toHaveCount(1);
  const before = api.log().length;
  await page.clock.runFor(60_000);
  expect(api.log().length).toBe(before);

  // A new key: the panel's reads are made again with it.
  refused = false;
  await keyDialog(page).getByRole("textbox", { name: "API key" }).fill("ltdb_another");
  await page.keyboard.press("Enter");
  await closes(page, keyDialog(page));
  const dialog = techniqueDialog(page, "Thread Execution Hijacking");
  await expect(dialog.locator("dd")).toHaveCount(4);
  await expect.poll(() => sourceCalls(api).filter((call) => call.key === "ltdb_another").length).toBe(1);
  // Escape, innermost first: the technique panel, then the behavior's panel.
  await page.keyboard.press("Escape");
  await closes(page, dialog);
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Escape");
  await closes(page, drawer);
});
