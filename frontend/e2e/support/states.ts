// Every page of the application and its main states, for the checks of
// the whole application: the accessibility check (axe.spec.ts), zoom
// (zoom.spec.ts) and the keyboard (keyboard.spec.ts). Each state signs in,
// answers what its page reads from the fixtures of e2e/data, and leaves the
// page settled in that state.
//
//   for (const state of STATES) {
//     test(state.name, async ({ page, api }) => {
//       await state.open(page, api);
//       …
//     });
//   }
//
// The page's clock is never stopped here: where a page writes "4 d ago"
// its time is fixed (`page.clock.setFixedTime`) and its timers run, so a
// check may wait on the page as a person would.
import type { Page } from "@playwright/test";
import { Service as AttackService } from "../data/attack";
import { detail, failedJob, Service as CampaignService } from "../data/campaigns";
import { Service as ClusterService } from "../data/clusters";
import { E } from "../data/entities";
import { AS_DRAWN, NOW as INTAKE_NOW, submission } from "../data/intake";
import {
  answerFeeds,
  CHECKED as FEED_CHECKED,
  notAFeed,
  REJECTED as FEED_REJECTED,
  Service as FeedService,
  stats as feedStats,
} from "../data/feeds";
import { Service as JobService } from "../data/jobList";
import { OPERATOR, READER } from "../data/keys";
import { byModel, COBALT, COUNTS as QUEUE_COUNTS, DRAWN, EMPTY_COUNTS, FOUND } from "../data/queue";
import { answerReport, B, ID, LINKS, report } from "../data/report";
import { answerReports, COUNTS, NO_REPORTS, RELEASES, SAMPLE } from "../data/reports";
import { afterConfirmation, confirmedAs, DRAFT } from "../data/reviewText";
import {
  afterConfirmation as figuresConfirmed,
  Board,
  confirmedAs as figuresConfirmedAs,
} from "../data/reviewFigures";
import { answerPickers, NO_RESULTS, RESULTS, SAMPLE_ADDRESS } from "../data/search";
import { technique } from "../data/techniques";
import { expect, keyDialog, refuse, reply, setVisible, signIn, staleKey } from "../fixtures";
import type { Api } from "./api";
import * as attack from "./attackPage";
import * as brief from "./briefPage";
import * as campaign from "./campaignPage";
import * as clusters from "./clustersPage";
import * as entities from "./entitiesPage";
import * as feeds from "./feedsPage";
import * as jobs from "./jobsPage";
import * as queue from "./queuePage";
import * as reportPage from "./reportPage";
import * as figures from "./reviewFiguresPage";
import * as text from "./reviewTextPage";
import { FIGURES, TEXT } from "./tabsPage";

export type Kind =
  /** The page as it opens, with data. */
  | "page"
  /** A dialog or a panel open over the page. */
  | "dialog"
  /** A menu or a picker's list open. */
  | "popup"
  /** A form of the page open, or refused. */
  | "form"
  /** A read or a write that failed. */
  | "error"
  /** Nothing to show. */
  | "empty"
  /** A page the key in use may not open. */
  | "closed";

export type State = {
  /** Unique, and fit for a test's name. */
  name: string;
  /** The page, as the address table of frontend/README.md names it. */
  page: string;
  kind: Kind;
  open(page: Page, api: Api): Promise<void>;
};

const down = () => refuse(503, "unavailable", "The service is temporarily unavailable.");
const unauthenticated = () => refuse(401, "unauthenticated", "A valid API key is required.");

/** The dialog opened last, once it is drawn. */
async function dialogOpen(page: Page, name?: string | RegExp): Promise<void> {
  const dialog =
    name === undefined ? page.getByRole("dialog").last() : page.getByRole("dialog", { name });
  await expect(dialog).toBeVisible();
}

/** A brief, with the way to its earlier version: that link is drawn
    once the campaign's versions are read, after the brief itself. */
async function briefOpen(page: Page, api: Api): Promise<void> {
  await brief.open(page, api);
  await expect(page.locator("main").getByRole("link", { name: /^← Version \d+$/ })).toBeVisible();
}

/** ATT&CK releases, with each release's import warnings: they are
    drawn once the release's import job is read, after the list. */
async function attackOpen(page: Page, api: Api, given: attack.Given = {}): Promise<void> {
  await attack.open(page, api, given);
  await expect(attack.rows(page).locator("dd > span:empty")).toHaveCount(0);
}

async function typeKey(page: Page): Promise<void> {
  await page.getByRole("textbox", { name: "API key" }).fill("ltdb_typed");
  await page.keyboard.press("Enter");
}

// Reports.
async function reports(page: Page, api: Api, address = "/app/reports"): Promise<void> {
  await signIn(page, api);
  answerReports(api);
  answerPickers(api);
  await page.goto(address);
  await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(SAMPLE.length);
}
const filterChip = (page: Page, name: string) =>
  page.getByRole("group", { name: "Search filters" }).getByRole("button", { name, exact: true });

// After a search.
async function search(page: Page, api: Api, result = RESULTS): Promise<void> {
  await signIn(page, api);
  api.answer("post", "/search", result);
  api.answer("get", "/counts", COUNTS);
  api.answer("get", "/attack/versions", RELEASES);
  answerPickers(api);
  await page.goto(SAMPLE_ADDRESS);
  const results = page.getByRole("region", { name: "Matching reports" });
  await expect(results).toHaveAttribute("aria-busy", "false");
  await expect(results.getByRole("heading", { level: 1 })).not.toHaveText("Searching…");
}

// A report.
const ADDRESS = reportPage.ADDRESS;
async function evidence(page: Page, api: Api, address = ADDRESS): Promise<void> {
  await reportPage.open(page, api, { address, report: report({ campaigns: [...LINKS] }) });
  await expect(reportPage.cards(page)).toHaveCount(5);
}
async function behavior(page: Page, api: Api): Promise<void> {
  await evidence(page, api, `${ADDRESS}?behavior=${B.thread}`);
  await expect(reportPage.panel(page)).toBeVisible();
}
async function fromMenu(page: Page, api: Api, item: string, title: string): Promise<void> {
  await evidence(page, api);
  await reportPage.choose(page, item);
  await dialogOpen(page, title);
}

// Add a report.
const LINK = "https://example.invalid/reports/edr-killers";
async function add(page: Page, api: Api): Promise<void> {
  await page.clock.setFixedTime(INTAKE_NOW);
  await signIn(page, api);
  api.answer("get", "/reports", AS_DRAWN);
  await page.goto("/app/reports/new");
  await expect(
    page.getByRole("region", { name: "Added recently" }).locator("div[aria-busy] > div"),
  ).toHaveCount(3);
}

// The review queue.
const DRAWN_QUEUE = { names: DRAWN, counts: { ...QUEUE_COUNTS, unresolved_mentions: 4 } };

// Select figures.
async function selecting(page: Page, api: Api): Promise<Board> {
  await figures.open(page, api);
  const board = new Board().answer(api);
  await expect(figures.cards(page)).not.toHaveCount(0);
  return board;
}

// A campaign.
async function campaignPage(page: Page, api: Api): Promise<void> {
  await campaign.open(page, api);
  await expect(campaign.cards(page)).not.toHaveCount(0);
}
function campaignDialog(
  name: string,
  press: (page: Page) => Promise<void>,
): State {
  return {
    name: `Campaign: ${name}`,
    page: "Campaign",
    kind: "dialog",
    open: async (page, api) => {
      await campaignPage(page, api);
      await press(page);
      await dialogOpen(page);
    },
  };
}

export const STATES: State[] = [
  // The key page.
  {
    name: "API key: first visit",
    page: "API key",
    kind: "page",
    open: async (page) => {
      await page.goto("/app/key");
      await expect(page.getByRole("region", { name: "Enter your API key" })).toBeVisible();
    },
  },
  {
    name: "API key: key refused",
    page: "API key",
    kind: "error",
    open: async (page, api) => {
      api.answer("get", "/keys/current", unauthenticated);
      await page.goto("/app/key");
      await typeKey(page);
      await expect(page.getByRole("alert")).toBeVisible();
    },
  },
  {
    name: "API key: key stopped working",
    page: "API key",
    kind: "error",
    open: async (page, api) => {
      await staleKey(page);
      api.answer("get", "/keys/current", unauthenticated);
      await page.goto("/app/key");
      await expect(page.getByRole("region", { name: "Enter your API key again" })).toBeVisible();
    },
  },
  {
    name: "API key: accepted",
    page: "API key",
    kind: "page",
    open: async (page, api) => {
      api.answer("get", "/keys/current", OPERATOR);
      await page.goto("/app/key");
      await typeKey(page);
      await expect(page.getByRole("region", { name: "Key accepted" })).toBeVisible();
    },
  },
  {
    name: "The key dialog over a page",
    page: "Trial: editor",
    kind: "dialog",
    open: async (page, api) => {
      await signIn(page, api);
      api.answer("put", "/reports/{report_id}/draft", unauthenticated);
      await page.goto("/app/_trial/editor");
      await page.getByRole("textbox", { name: "Report text" }).fill("# Unsaved\n\nStill here.");
      await page.getByRole("button", { name: "Save" }).click();
      await expect(keyDialog(page).getByRole("textbox", { name: "API key" })).toBeFocused();
    },
  },

  // The shell.
  {
    name: "A page closed to the key",
    page: "Jobs",
    kind: "closed",
    open: async (page, api) => {
      await signIn(page, api, READER);
      await page.goto("/app/jobs");
      await expect(page.locator("main h1")).toHaveText("This key cannot open Jobs");
    },
  },
  {
    name: "An address that is nothing",
    page: "Page not found",
    kind: "error",
    open: async (page, api) => {
      await signIn(page, api);
      await page.goto("/app/no/such/page");
      await expect(page.locator("main h1")).toHaveText("Page not found");
    },
  },
  {
    name: "The placeholder",
    page: "Trial: a page not built",
    kind: "page",
    open: async (page, api) => {
      await signIn(page, api);
      await page.goto("/app/_trial/unbuilt");
      await expect(page.locator("main h1")).toHaveText("Trial: a page not built");
    },
  },
  {
    name: "A page that cannot be loaded",
    page: "Campaigns",
    kind: "error",
    open: async (page, api) => {
      await signIn(page, api);
      api.answer("get", "/campaigns", down);
      await page.goto("/app/campaigns");
      await expect(page.locator("main").getByRole("button", { name: "Try again now" })).toBeVisible();
    },
  },

  // Reports.
  { name: "Reports", page: "Reports", kind: "page", open: (page, api) => reports(page, api) },
  {
    name: "Reports: the Platform picker open",
    page: "Reports",
    kind: "form",
    open: async (page, api) => {
      await reports(page, api);
      await filterChip(page, "Platform").click();
      await expect(page.getByRole("region", { name: "Platform", exact: true })).toBeVisible();
    },
  },
  {
    name: "Reports: the Published picker open",
    page: "Reports",
    kind: "form",
    open: async (page, api) => {
      await reports(page, api);
      await filterChip(page, "Published").click();
      await expect(page.getByRole("region", { name: "Published", exact: true })).toBeVisible();
    },
  },
  {
    name: "Reports: a find field with its list open",
    page: "Reports",
    kind: "popup",
    open: async (page, api) => {
      await reports(page, api, "/app/reports?actor=FIN7");
      await filterChip(page, "Actor: FIN7").click();
      await page.getByRole("combobox", { name: "Find an actor by name or alias" }).fill("a");
      await expect(page.getByRole("option").first()).toBeVisible();
    },
  },
  {
    name: "Reports: no reports",
    page: "Reports",
    kind: "empty",
    open: async (page, api) => {
      await signIn(page, api);
      answerReports(api, { rows: [], counts: NO_REPORTS });
      await page.goto("/app/reports");
      await expect(page.getByRole("cell", { name: "No reports yet." })).toBeVisible();
    },
  },
  {
    name: "Reports: a read failing, under the notice",
    page: "Reports",
    kind: "error",
    open: async (page, api) => {
      await signIn(page, api);
      answerReports(api);
      let refused = false;
      api.answer("get", "/reports", () => (refused ? down() : SAMPLE));
      await page.goto("/app/reports");
      await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(SAMPLE.length);
      refused = true;
      // A page reads again when its tab is seen again (design 8.6).
      await setVisible(page, false);
      await setVisible(page, true);
      await expect(page.getByRole("main").getByRole("status").first()).toContainText(
        "The page tries again in",
      );
    },
  },

  // After a search.
  { name: "After a search", page: "After a search", kind: "page", open: (page, api) => search(page, api) },
  {
    name: "After a search: the Technique picker open",
    page: "After a search",
    kind: "form",
    open: async (page, api) => {
      await search(page, api);
      await page
        .getByRole("group", { name: "Search filters" })
        .getByRole("button", { name: /^Technique/ })
        .click();
      await expect(page.getByRole("region", { name: "Technique", exact: true })).toBeVisible();
    },
  },
  {
    name: "After a search: no results",
    page: "After a search",
    kind: "empty",
    open: (page, api) => search(page, api, NO_RESULTS),
  },
  {
    name: "After a search: the search failed",
    page: "After a search",
    kind: "error",
    open: async (page, api) => {
      await signIn(page, api);
      api.answer("post", "/search", down);
      api.answer("get", "/counts", COUNTS);
      api.answer("get", "/attack/versions", RELEASES);
      await page.goto(SAMPLE_ADDRESS);
      await expect(page.getByRole("main").getByRole("button", { name: "Try again now" })).toBeVisible();
    },
  },

  // A report, evidence.
  { name: "Report, evidence", page: "Report, evidence", kind: "page", open: (page, api) => evidence(page, api) },
  { name: "Report: a behavior's panel", page: "Report, evidence", kind: "dialog", open: behavior },
  {
    name: "Report: the details panel",
    page: "Report, evidence",
    kind: "dialog",
    open: async (page, api) => {
      await evidence(page, api, `${ADDRESS}?panel=details`);
      await expect(reportPage.details(page)).toBeVisible();
    },
  },
  {
    name: "Report: the technique panel",
    page: "Report, evidence",
    kind: "dialog",
    open: async (page, api) => {
      await behavior(page, api);
      await reportPage.panel(page).getByRole("button", { name: /^About T1055/ }).click();
      const dialog = page.getByRole("dialog", { name: "Thread Execution Hijacking", exact: true });
      await expect(dialog.getByRole("link")).toHaveCount(3);
    },
  },
  {
    name: "Report: the procedures of a behavior",
    page: "Report, evidence",
    kind: "dialog",
    open: async (page, api) => {
      await behavior(page, api);
      await reportPage.panel(page).getByRole("button", { name: "Link procedure" }).click();
      const dialog = page.getByRole("dialog", { name: "Procedures for behavior B17" });
      await expect(dialog.getByRole("listitem")).toHaveCount(2);
    },
  },
  {
    name: "Report: the campaigns dialog",
    page: "Report, evidence",
    kind: "dialog",
    open: async (page, api) => {
      await evidence(page, api);
      await page.getByRole("main").getByRole("button", { name: "Campaigns · 2" }).click();
      await dialogOpen(page);
      await expect(page.getByRole("dialog").getByRole("button", { name: "Unlink" }).first()).toBeVisible();
    },
  },
  {
    name: "Report: the menu open",
    page: "Report, evidence",
    kind: "popup",
    open: async (page, api) => {
      await evidence(page, api);
      await reportPage.menuButton(page).click();
      await expect(reportPage.item(page, "Delete report")).toBeVisible();
    },
  },
  {
    name: "Report: 'Edit report details'",
    page: "Report, evidence",
    kind: "dialog",
    open: (page, api) => fromMenu(page, api, "Edit metadata", "Edit report details"),
  },
  {
    name: "Report: 'Delete this report?'",
    page: "Report, evidence",
    kind: "dialog",
    open: (page, api) => fromMenu(page, api, "Delete report", "Delete this report?"),
  },
  {
    name: "Report: 'Re-run technique mapping'",
    page: "Report, evidence",
    kind: "dialog",
    open: (page, api) => fromMenu(page, api, "Re-run technique mapping", "Re-run technique mapping"),
  },
  {
    name: "Report: 'Re-run extraction'",
    page: "Report, evidence",
    kind: "dialog",
    open: (page, api) => fromMenu(page, api, "Re-run extraction", "Re-run extraction"),
  },
  {
    name: "Report: not found",
    page: "Report, evidence",
    kind: "error",
    open: async (page, api) => {
      await signIn(page, api);
      answerReport(api);
      api.answer("get", "/reports/{report_id}", () => refuse(404, "not_found", "Report not found."));
      await page.goto(ADDRESS);
      await expect(page.locator("main h1")).toHaveText(`Report ${ID} was not found`);
    },
  },

  // A report's other tabs.
  {
    name: "Report, full text: a citation's card",
    page: "Report, full text",
    kind: "page",
    open: async (page, api) => {
      await reportPage.open(page, api, { address: `${TEXT}?lines=52-60` });
      await expect(
        page.getByRole("complementary", { name: "Behavior citing these lines" }),
      ).toBeVisible();
    },
  },
  {
    name: "Report, figures",
    page: "Report, figures",
    kind: "page",
    open: async (page, api) => {
      await reportPage.open(page, api, { address: FIGURES });
      await expect(page.locator("main button[data-figure]").first()).toBeVisible();
    },
  },
  {
    name: "Report, figures: the viewer",
    page: "Report, figures",
    kind: "dialog",
    open: async (page, api) => {
      await reportPage.open(page, api, { address: `${FIGURES}?figure=3` });
      await dialogOpen(page, /^Figure F\d+ · /);
      await expect(page.getByRole("dialog").locator("[data-picture=shown]")).toBeVisible();
    },
  },

  // Add a report.
  { name: "Add a report", page: "Add a report", kind: "page", open: add },
  {
    name: "Add a report: 'Upload a file' chosen",
    page: "Add a report",
    kind: "form",
    open: async (page, api) => {
      await add(page, api);
      await page.getByRole("button", { name: "Upload a file" }).click();
      await expect(page.locator('form[aria-label="New report"] input[type="file"]')).toBeAttached();
    },
  },
  {
    name: "Add a report: refused under its fields",
    page: "Add a report",
    kind: "error",
    open: async (page, api) => {
      await add(page, api);
      api.answer("post", "/reports/url", () =>
        refuse(422, "invalid_request", "The request is not valid.", [
          { field: "body.url", message: "Value error, the URL must start with http:// or https://" },
          { field: "body.title", message: "String should have at most 500 characters" },
        ]),
      );
      await page.getByRole("textbox", { name: "Report link" }).fill("ftp://example.invalid/report");
      await page.getByRole("textbox", { name: "Title" }).fill("A title");
      await page.getByRole("button", { name: "Add report" }).click();
      await expect(page.locator('form[aria-label="New report"]').getByRole("alert")).toHaveCount(2);
    },
  },
  {
    name: "Add a report: 'Report added'",
    page: "Add a report",
    kind: "page",
    open: async (page, api) => {
      await add(page, api);
      api.answer("post", "/reports/url", () => reply(submission(301, 911, { source_url: LINK }), 202));
      await page.getByRole("textbox", { name: "Report link" }).fill(LINK);
      await page.getByRole("button", { name: "Add report" }).click();
      await expect(page.locator('section[aria-label="Report added"]')).toBeVisible();
    },
  },

  // The review queue.
  {
    name: "Review queue",
    page: "Review queue",
    kind: "page",
    open: async (page, api) => {
      await queue.open(page, api, DRAWN_QUEUE);
      await expect(queue.nameRows(page)).toHaveCount(4);
    },
  },
  {
    name: "Review queue: a name being created and one being picked",
    page: "Review queue",
    kind: "form",
    open: async (page, api) => {
      await queue.open(page, api, DRAWN_QUEUE);
      api.answer("get", "/entities", (call) =>
        FOUND.filter((one) => one.kind === call.query["kind"]?.[0]),
      );
      const [volt, cobalt] = DRAWN;
      const creating = queue.nameRow(page, volt!.surface_text);
      // Both are among a row's other choices, which are opened for them.
      await (await queue.choice(creating, "New actor")).click();
      await expect(creating.locator('form[aria-label="Confirm"]')).toBeVisible();
      const picking = queue.nameRow(page, cobalt!.surface_text);
      await (await queue.choice(picking, "Pick existing…")).click();
      await expect(picking.getByRole("combobox")).toBeVisible();
    },
  },
  {
    name: "Review queue: a name's other choices",
    page: "Review queue",
    kind: "form",
    open: async (page, api) => {
      await queue.open(page, api, DRAWN_QUEUE);
      const row = queue.nameRow(page, DRAWN[1]!.surface_text);
      await queue.openChoices(row);
      await expect(row.getByRole("group", { name: "It is not an entity" })).toBeVisible();
    },
  },
  {
    name: "Review queue: the names a model decided",
    page: "Review queue",
    kind: "page",
    open: async (page, api) => {
      await queue.open(page, api, {
        ...DRAWN_QUEUE,
        address: "/app/review?show=decided",
        decided: [
          byModel(
            712,
            "CobaltStrike.exe",
            { id: COBALT, name: "Cobalt Strike", kind: "tool" },
            { entity_kind: "tool", reason: "The beacon the report describes." },
          ),
          byModel(711, "the affiliate", null, { reason: "A role, not a name." }),
        ],
      });
      await expect(queue.decidedRows(page)).toHaveCount(2);
    },
  },
  {
    name: "Review queue: empty",
    page: "Review queue",
    kind: "empty",
    open: (page, api) =>
      queue.open(page, api, { counts: EMPTY_COUNTS, drafts: [], figures: [], failed: [], names: [] }),
  },

  // Confirm text.
  { name: "Confirm text", page: "Confirm text", kind: "page", open: (page, api) => text.open(page, api) },
  {
    name: "Confirm text: the dialog that asks before the text is frozen",
    page: "Confirm text",
    kind: "dialog",
    open: async (page, api) => {
      await text.open(page, api);
      await text.confirmText(page).click();
      await expect(text.freeze(page)).toBeVisible();
    },
  },
  {
    name: "Confirm text: 'Replace your text?'",
    page: "Confirm text",
    kind: "dialog",
    open: async (page, api) => {
      await text.open(page, api);
      await text.area(page).fill(DRAFT.replace("\n## Summary\n", "\n## Summary \n"));
      await text.restore(page).click();
      await expect(text.replace(page)).toBeVisible();
    },
  },
  {
    name: "Confirm text: Find open on a match",
    page: "Confirm text",
    kind: "form",
    open: async (page, api) => {
      await text.open(page, api);
      await text.find(page).click();
      await text.findField(page).fill("installer");
      await text.findField(page).press("Enter");
      await expect(text.findCount(page)).not.toHaveText("");
    },
  },
  {
    name: "Confirm text: a save refused",
    page: "Confirm text",
    kind: "error",
    open: async (page, api) => {
      await text.open(page, api);
      api.answer("put", "/reports/{report_id}/draft", () =>
        text.conflict("The draft has changed since that revision. Fetch it again before saving."),
      );
      await text.area(page).fill(DRAFT.replace("\n## Summary\n", "\n## Summary \n"));
      await text.save(page).click();
      await expect(text.alert(page)).toBeVisible();
    },
  },
  {
    name: "Confirm text: confirmed",
    page: "Confirm text",
    kind: "page",
    open: async (page, api) => {
      await text.open(page, api);
      api.answer("post", "/reports/{report_id}/confirm", () => reply(confirmedAs(30), 202));
      await text.confirmText(page).click();
      api.answer("get", "/reports/{report_id}", afterConfirmation(30));
      await text.button(text.freeze(page), "Confirm and freeze").click();
      await expect(text.bar(page)).toContainText("Back to queue");
      // Settled: the dialog has finished closing and is gone from the page.
      await expect(page.locator("[role=dialog]")).toHaveCount(0);
    },
  },

  // Select figures.
  {
    name: "Select figures",
    page: "Select figures",
    kind: "page",
    open: async (page, api) => {
      await selecting(page, api);
    },
  },
  {
    name: "Select figures: the viewer",
    page: "Select figures",
    kind: "dialog",
    open: async (page, api) => {
      await selecting(page, api);
      await figures.box(page, 3).click();
      await expect(figures.viewer(page)).toBeVisible();
    },
  },
  {
    name: "Select figures: confirmed",
    page: "Select figures",
    kind: "page",
    open: async (page, api) => {
      await selecting(page, api);
      for (const n of [1, 2, 3, 4, 6, 7]) {
        await figures.keep(figures.decision(page, n)).click();
        await expect(figures.keep(figures.decision(page, n))).toHaveAttribute("aria-pressed", "true");
      }
      api.answer("post", "/reports/{report_id}/figures/confirm", () => reply(figuresConfirmedAs(), 202));
      api.answer("get", "/reports/{report_id}", figuresConfirmed());
      await figures.confirm(page).click();
      await expect(figures.bar(page)).toContainText("Selection confirmed.");
    },
  },

  // Campaigns.
  {
    name: "Campaigns",
    page: "Campaigns",
    kind: "page",
    open: async (page, api) => {
      await campaign.openList(page, api);
      await expect(campaign.rows(page)).not.toHaveCount(0);
    },
  },
  {
    name: "Campaigns: 'New campaign'",
    page: "Campaigns",
    kind: "dialog",
    open: async (page, api) => {
      await campaign.openList(page, api);
      await campaign.newButton(page).click();
      await dialogOpen(page);
    },
  },
  {
    name: "Campaigns: 'New campaign' refused under its fields",
    page: "Campaigns",
    kind: "error",
    open: async (page, api) => {
      await campaign.openList(page, api);
      await campaign.newButton(page).click();
      await dialogOpen(page);
      const form = page.getByRole("dialog");
      await campaign.button(form, "Create campaign").click();
      await expect(form.getByRole("alert").first()).toBeVisible();
    },
  },
  {
    name: "Campaigns: no campaign",
    page: "Campaigns",
    kind: "empty",
    open: (page, api) => campaign.openList(page, api, { campaigns: [] }),
  },

  // A campaign.
  { name: "Campaign", page: "Campaign", kind: "page", open: campaignPage },
  {
    name: "Campaign: a failed draft",
    page: "Campaign",
    kind: "error",
    open: async (page, api) => {
      await campaign.open(page, api, {
        service: new CampaignService({
          campaign: detail({ latest_draft_job: failedJob("model_refused") }),
        }),
      });
      await expect(campaign.cards(page)).not.toHaveCount(0);
    },
  },
  campaignDialog("'Edit campaign'", (page) =>
    campaign.button(page.locator("main"), "Edit campaign").click(),
  ),
  campaignDialog("'Draft a brief'", (page) =>
    campaign.button(campaign.briefsSection(page), "Draft a brief").click(),
  ),
  campaignDialog("'Link a report'", (page) =>
    campaign.button(campaign.linkedSection(page), "Link a report").click(),
  ),
  campaignDialog("'Link more behaviors'", (page) =>
    campaign.button(campaign.card(page, "OAuth application abuse"), "Link more behaviors").click(),
  ),
  campaignDialog("'Choose replacement'", (page) =>
    campaign
      .button(campaign.behavior(page, "Reads mailboxes through the mail API"), "Choose replacement")
      .click(),
  ),
  campaignDialog("'Unlink report and its behaviors'", (page) =>
    campaign
      .button(campaign.card(page, "OAuth application abuse"), "Unlink report and its behaviors")
      .click(),
  ),

  // A brief.
  {
    name: "Brief",
    page: "Brief",
    kind: "page",
    open: async (page, api) => {
      await briefOpen(page, api);
    },
  },
  {
    name: "Brief: a step's cited lines shown",
    page: "Brief",
    kind: "page",
    open: async (page, api) => {
      await briefOpen(page, api);
      const button = brief.citeButton(brief.stepCard(page, 1)).first();
      await button.click();
      await expect(button).toHaveAttribute("aria-expanded", "true");
      await expect(brief.stepCard(page, 1).getByRole("status")).toHaveCount(0);
    },
  },
  {
    name: "Brief: a tag's list of briefs open",
    page: "Brief",
    kind: "form",
    open: async (page, api) => {
      await briefOpen(page, api);
      await brief.tagButton(page, "priority:high").click();
      await expect(brief.tagRows(page).first()).toBeVisible();
    },
  },
  {
    name: "Brief: 'Add tag' refused",
    page: "Brief",
    kind: "error",
    open: async (page, api) => {
      await briefOpen(page, api);
      await brief.addTag(page).click();
      await brief.field(brief.tagForm(page), "Key").fill("Priority");
      await brief.field(brief.tagForm(page), "Value (optional)").fill("high");
      await brief.tagForm(page).locator("button[type=submit]").click();
      await expect(brief.tagForm(page).getByRole("alert").first()).toBeVisible();
    },
  },

  // Entities.
  {
    name: "Entities",
    page: "Entities",
    kind: "page",
    open: async (page, api) => {
      await entities.open(page, api);
      await expect(entities.entityName(page)).toBeVisible();
    },
  },
  {
    name: "Entities: a tool's notes dialog",
    page: "Entities",
    kind: "dialog",
    open: async (page, api) => {
      await entities.open(page, api, { address: entities.address("tool", E.cobalt) });
      await entities.editButton(page).click();
      await dialogOpen(page);
    },
  },
  {
    name: "Entities: the delete dialog",
    page: "Entities",
    kind: "dialog",
    open: async (page, api) => {
      await entities.open(page, api, { address: entities.address("actor", E.amber) });
      await entities.deleteButton(page).click();
      await dialogOpen(page, "Delete this actor?");
    },
  },
  {
    name: "Entities: an alias refused",
    page: "Entities",
    kind: "error",
    open: async (page, api) => {
      await entities.open(page, api, { address: entities.address("actor", E.amber) });
      await entities.addButton(page).click();
      await expect(entities.aliasAlert(page)).toBeVisible();
    },
  },
  {
    name: "Entities: a search that finds nothing",
    page: "Entities",
    kind: "empty",
    open: async (page, api) => {
      await entities.open(page, api);
      await expect(entities.entityName(page)).toBeVisible();
      await entities.searchField(page).fill("zzz");
      await entities.findButton(page).click();
      await expect(entities.rows(page)).toHaveCount(0);
      await expect(entities.list(page).getByRole("status")).toHaveCount(0);
    },
  },
  {
    name: "Entities: an entity that is not found",
    page: "Entities",
    kind: "error",
    open: async (page, api) => {
      await entities.open(page, api, { address: entities.address("actor", 999) });
      await expect(page.locator("main h2", { hasText: "not found" })).toBeVisible();
    },
  },

  // Clusters.
  {
    name: "Clusters",
    page: "Clusters",
    kind: "page",
    open: async (page, api) => {
      await clusters.open(page, api);
      await expect(clusters.clusterName(page)).toBeVisible();
    },
  },
  {
    name: "Clusters: 'New cluster'",
    page: "Clusters",
    kind: "form",
    open: async (page, api) => {
      await clusters.open(page, api);
      await expect(clusters.clusterName(page)).toBeVisible();
      await clusters.newButton(page).click();
      await expect(clusters.newField(page)).toBeVisible();
    },
  },
  {
    name: "Clusters: the rename dialog",
    page: "Clusters",
    kind: "dialog",
    open: async (page, api) => {
      await clusters.open(page, api);
      await clusters.renameButton(page).click();
      await dialogOpen(page);
    },
  },
  {
    name: "Clusters: 'Find', with a report to add and one to move",
    page: "Clusters",
    kind: "form",
    open: async (page, api) => {
      await clusters.open(page, api);
      await expect(clusters.clusterName(page)).toBeVisible();
      await clusters.findField(page).fill("");
      await clusters.findButton(page).click();
      await expect(clusters.found(page).first()).toBeVisible();
    },
  },
  {
    name: "Clusters: no cluster",
    page: "Clusters",
    kind: "empty",
    open: async (page, api) => {
      await clusters.open(page, api, { service: new ClusterService({ clusters: [] }) });
    },
  },

  // Jobs.
  {
    name: "Jobs",
    page: "Jobs",
    kind: "page",
    open: async (page, api) => {
      await jobs.open(page, api);
      await expect(jobs.jobName(page)).toBeVisible();
    },
  },
  {
    name: "Jobs: the cancel dialog",
    page: "Jobs",
    kind: "dialog",
    open: async (page, api) => {
      await jobs.open(page, api);
      await jobs.cancelButton(page).click();
      await expect(jobs.dialog(page)).toBeVisible();
    },
  },
  {
    name: "Jobs: a failed job",
    page: "Jobs",
    kind: "page",
    open: async (page, api) => {
      await jobs.open(page, api, { address: jobs.address(427) });
      await expect(jobs.retryButton(page)).toBeVisible();
    },
  },
  {
    name: "Jobs: an import that succeeded with warnings",
    page: "Jobs",
    kind: "page",
    open: async (page, api) => {
      await jobs.open(page, api, { address: jobs.address(402) });
      await expect(jobs.part(page, "jb-sum")).toBeVisible();
    },
  },
  {
    name: "Jobs: a job that is not found",
    page: "Jobs",
    kind: "error",
    open: async (page, api) => {
      await jobs.open(page, api, { address: jobs.address(999) });
      await expect(page.locator("main h2", { hasText: "not found" })).toBeVisible();
    },
  },
  {
    name: "Jobs: no job",
    page: "Jobs",
    kind: "empty",
    open: async (page, api) => {
      await jobs.open(page, api, { service: new JobService({ jobs: [] }) });
      await expect(jobs.listNote(page)).toBeVisible();
    },
  },

  // ATT&CK releases.
  {
    name: "ATT&CK releases",
    page: "ATT&CK releases",
    kind: "page",
    open: async (page, api) => {
      await attackOpen(page, api, { service: new AttackService({ mode: "remapped to 20.1" }) });
      await expect(attack.rows(page)).not.toHaveCount(0);
    },
  },
  {
    name: "ATT&CK releases: the import dialog, a version refused",
    page: "ATT&CK releases",
    kind: "dialog",
    open: async (page, api) => {
      await attackOpen(page, api);
      await attack.importButton(page).click();
      await expect(attack.importDialog(page)).toBeVisible();
      await attack.button(attack.importDialog(page), "Queue import").click();
      await expect(attack.versionAlert(page)).toBeVisible();
    },
  },
  {
    name: "ATT&CK releases: the make-current dialog",
    page: "ATT&CK releases",
    kind: "dialog",
    open: async (page, api) => {
      await attackOpen(page, api);
      await attack.makeButton(page, "20.1").click();
      await dialogOpen(page);
    },
  },
  {
    name: "ATT&CK releases: the remap dialog",
    page: "ATT&CK releases",
    kind: "dialog",
    open: async (page, api) => {
      await attackOpen(page, api, { service: new AttackService({ mode: "18.1 is behind 20.1" }) });
      await attack.remapButton(page).click();
      await dialogOpen(page, "Remap reports to ATT&CK 20.1?");
    },
  },
  {
    name: "ATT&CK releases: no release",
    page: "ATT&CK releases",
    kind: "empty",
    open: async (page, api) => {
      await attackOpen(page, api, { service: new AttackService({ releases: [], jobs: [] }) });
    },
  },

  // The feed pages.
  {
    name: "Feeds",
    page: "Feeds",
    kind: "page",
    open: async (page, api) => {
      await feeds.openList(page, api);
      await expect(feeds.rows(page)).toHaveCount(8);
    },
  },
  {
    name: "Feeds: a feed switched off, with intake off",
    page: "Feeds",
    kind: "page",
    open: async (page, api) => {
      await feeds.openList(page, api, {
        service: new FeedService({ intake: { feeds_enabled: false } }),
      });
      await feeds.toggle(feeds.rows(page).first()).click();
      await expect(feeds.notices(page)).toHaveCount(2);
    },
  },
  {
    name: "Feeds: no feed",
    page: "Feeds",
    kind: "empty",
    open: async (page, api) => {
      await feeds.openList(page, api, {
        service: new FeedService({ feeds: [], weeks: { ...feedStats(), feeds: [] } }),
      });
      await expect(feeds.table(page).locator("p")).toBeVisible();
    },
  },
  {
    name: "Feeds: for a reader",
    page: "Feeds",
    kind: "page",
    open: async (page, api) => {
      await feeds.openList(page, api, { who: READER });
      await expect(feeds.rows(page)).toHaveCount(8);
    },
  },
  {
    name: "Feed",
    page: "Feed",
    kind: "page",
    open: async (page, api) => {
      await feeds.open(page, api);
      await expect(feeds.article(page)).toBeVisible();
      await expect(feeds.tiles(page)).toHaveCount(4);
    },
  },
  {
    name: "Feed: an article that can be made a report",
    page: "Feed",
    kind: "page",
    open: async (page, api) => {
      await feeds.open(page, api, { address: `${feeds.address()}?item=${FEED_REJECTED}` });
      await expect(feeds.button(feeds.article(page), "Make a report")).toBeVisible();
      await expect(feeds.tiles(page)).toHaveCount(4);
    },
  },
  {
    name: "Feed: the interval being changed, refused",
    page: "Feed",
    kind: "form",
    open: async (page, api) => {
      await feeds.open(page, api);
      await expect(feeds.article(page)).toBeVisible();
      await feeds.changeEvery(page).click();
      await feeds.everyField(page).fill("0");
      await feeds.button(feeds.settings(page), "Save").click();
      await expect(feeds.settings(page).getByRole("alert")).toBeVisible();
    },
  },
  {
    name: "Feed: 'Delete this feed?'",
    page: "Feed",
    kind: "dialog",
    open: async (page, api) => {
      await feeds.open(page, api);
      await expect(feeds.article(page)).toBeVisible();
      await feeds.button(feeds.settings(page), "Delete feed").click();
      await dialogOpen(page, "Delete this feed?");
    },
  },
  {
    name: "Feed: for a reader",
    page: "Feed",
    kind: "page",
    open: async (page, api) => {
      await feeds.open(page, api, { who: READER });
      await expect(feeds.tiles(page)).toHaveCount(4);
    },
  },
  {
    name: "Feed: not found",
    page: "Feed",
    kind: "error",
    open: async (page, api) => {
      await signIn(page, api);
      answerFeeds(api);
      await page.goto(feeds.address(999));
      await expect(page.locator("main h1")).toHaveText("Feed 999 was not found");
    },
  },
  {
    name: "Add a feed",
    page: "Add a feed",
    kind: "form",
    open: async (page, api) => {
      await feeds.openAdd(page, api);
      await expect(feeds.button(page, "Check feed")).toBeVisible();
    },
  },
  {
    name: "Add a feed: checked, with a name refused",
    page: "Add a feed",
    kind: "form",
    open: async (page, api) => {
      await feeds.openAdd(page, api);
      await feeds.field(page, "Feed address").fill(FEED_CHECKED);
      await feeds.button(page, "Check feed").click();
      await feeds.button(page, "Add feed").click();
      await expect(page.locator("main").getByRole("alert")).toBeVisible();
    },
  },
  {
    name: "Add a feed: not a feed",
    page: "Add a feed",
    kind: "error",
    open: async (page, api) => {
      const service = await feeds.openAdd(page, api);
      service.checked = notAFeed();
      await feeds.field(page, "Feed address").fill("https://vendor-six.example/blog");
      await feeds.button(page, "Check feed").click();
      await expect(page.locator("main").getByRole("alert")).toBeVisible();
    },
  },
  {
    name: "Add a feed: added",
    page: "Add a feed",
    kind: "page",
    open: async (page, api) => {
      await feeds.openAdd(page, api);
      await feeds.field(page, "Feed address").fill(FEED_CHECKED);
      await feeds.button(page, "Check feed").click();
      await feeds.field(page, "Name").fill("Sample Vendor Six research");
      await feeds.button(page, "Add feed").click();
      await expect(page.locator('main section[aria-label="Feed added"]')).toBeVisible();
    },
  },
  // The trial pages.
  {
    name: "Trial: pickers, with a list open",
    page: "Trial: pickers",
    kind: "popup",
    open: async (page, api) => {
      await signIn(page, api);
      api.answer("get", "/techniques", [
        technique("T1053", "Scheduled Task/Job"),
        technique("T1053.005", "Scheduled Task"),
      ]);
      await page.goto("/app/_trial/pickers");
      await page.getByRole("button", { name: "Filter by technique" }).click();
      await page.getByRole("combobox", { name: "Technique" }).fill("sched");
      await expect(page.getByRole("option").first()).toBeVisible();
    },
  },
  {
    name: "Trial: editor",
    page: "Trial: editor",
    kind: "page",
    open: async (page, api) => {
      await signIn(page, api);
      await page.goto("/app/_trial/editor");
      await page.getByRole("textbox", { name: "Report text" }).fill("# A heading\n\nSome *text*.");
      await expect(page.getByRole("button", { name: "Save" })).toBeVisible();
    },
  },
  {
    name: "Trial: errors",
    page: "Trial: errors",
    kind: "error",
    open: async (page, api) => {
      await signIn(page, api);
      api.answer("get", "/jobs", []);
      api.answer("patch", "/campaigns/{campaign_id}", () =>
        refuse(422, "invalid_request", "The request is not valid.", [
          { field: "body.name", message: "Another campaign has that name." },
          { field: "body.period_end", message: "The period end is before the period start." },
        ]),
      );
      await page.goto("/app/_trial/errors");
      await page.getByRole("textbox", { name: "Name" }).fill("November 2026 · Mail tenant takeover");
      await page.getByRole("textbox", { name: "Period end" }).fill("2026-10-27");
      await page.getByRole("button", { name: "Rename campaign 0" }).click();
      await expect(page.getByRole("alert")).toHaveCount(2);
    },
  },
];
