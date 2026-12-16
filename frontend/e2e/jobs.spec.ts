// Jobs (the canvas's Jobs artboard): the list with its State filter, the
// job shown with every region, what is in the address, polling as a page
// with a list, the links, the roles and untrusted text. The writes are in
// jobs.writes.spec.ts.
import {
  answerJobs,
  DRAWN,
  ERRORS,
  job as jobOf,
  JOBS,
  NOW,
  R,
  Service,
  SUM_402,
  TITLES,
  type Job,
} from "./data/jobList";
import { OPERATOR, READER, SUBMITTER } from "./data/keys";
import { answerReport, report as reportDetail } from "./data/report";
import { answerReports } from "./data/reports";
import { expect, held, keyDialog, setVisible, signIn, test } from "./fixtures";
import {
  actionNote,
  actions,
  address,
  broken,
  campaignReads,
  cancelButton,
  clock,
  enterKey,
  keyAsked,
  down,
  drawn,
  factsOf,
  filter,
  filters,
  forbidden,
  head,
  job,
  jobName,
  jobReads,
  kind,
  kindOptions,
  limited,
  LIST,
  list,
  listLabel,
  listNote,
  listReads,
  MARKUP,
  notices,
  open,
  part,
  reportReads,
  retryButton,
  row,
  rows,
  shownRow,
  title,
  titleReads,
  unauthenticated,
  until,
  writes,
} from "./support/jobsPage";

/** For a check made again and again while a stopped clock is moved on. */
const SOON = { timeout: 250 };

const FILTERS = ["All", "Queued", "Running", "Failed", "Succeeded", "Cancelled"];
const ids = (state: Job["state"]) => JOBS.filter((one) => one.state === state).map((one) => one.id);

test("the address opens the list and its first job, as drawn, and asks for each thing once", async ({
  page,
  api,
}) => {
  await open(page, api);
  // `jobs` leads on to its first job, in the same place in the history.
  await expect(page).toHaveURL(/\/app\/jobs\?job=431$/);
  await expect(title(page)).toHaveText("Jobs");
  await expect(page.locator("main h1 + p")).toHaveText(
    "The background work behind each report: fetching, figure capture, extraction, mapping and indexing, plus brief drafting and ATT&CK imports and remaps. Times are UTC.",
  );
  await expect(page.locator('main section[aria-label="Jobs"] > a')).toHaveText("ATT&CK releases");
  await expect(page.locator('main section[aria-label="Jobs"] > a')).toHaveAttribute("href", "/app/attack");
  // The filter: "All" pressed, with the number of the rows listed.
  await expect(filters(page)).toHaveText(["All15", ...FILTERS.slice(1)]);
  await expect(filter(page, "All")).toHaveAttribute("aria-pressed", "true");
  for (const name of FILTERS.slice(1)) {
    await expect(filter(page, name)).toHaveAttribute("aria-pressed", "false");
  }
  await expect(listLabel(page)).toHaveText("All jobs");
  expect(await drawn(page)).toEqual(
    DRAWN.map(([id, kind, about, chip, when]) => [`#${id}`, kind, about, chip, when]),
  );
  await expect(listNote(page)).toHaveText("Newest first. A job is deleted together with its report.");
  await expect(shownRow(page)).toHaveCount(1);
  await expect(row(page, 431)).toHaveAttribute("aria-current", "true");
  await expect(row(page, 431)).toHaveAttribute("href", "/app/jobs?job=431");
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["All jobs", "Job #431 · Extraction"]);

  // What was asked for: the list, the titles beside it, the job and its report.
  expect(listReads(api).map((call) => call.query)).toEqual([{ limit: ["200"] }]);
  expect(titleReads(api).map((call) => call.query)).toEqual([{ limit: ["200"] }]);
  expect(campaignReads(api).map((call) => call.query)).toEqual([{ limit: ["200"] }]);
  expect(jobReads(api).map((call) => call.path)).toEqual(["/jobs/431"]);
  expect(reportReads(api).map((call) => call.path)).toEqual([`/reports/${R.kit}`]);
  expect(writes(api)).toEqual([]);
  // Back leaves the page: the way on took no place in the history.
  await page.goto("/app/_trial/pickers");
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/jobs\?job=431$/);
});

type Drawn = {
  head: string;
  chip: string;
  raw: string;
  what: string;
  failure?: string[];
  stale?: boolean;
  report: string[] | null;
  facts: string[];
  stored?: { notice: string | null; facts: string[]; head: string; warnings: string[] | null };
  buttons: string[];
  disabled?: boolean;
  note: string;
};

const RETRY_NOTE =
  "Retry queues a new job of the same kind with the same inputs. This one stays in the list as history.";

const SHOWN: Record<number, Drawn> = {
  431: {
    head: "Job #431 · Extraction",
    chip: "running",
    raw: "kind extraction · state running",
    what: "Reads the confirmed text and its figures and produces behaviors with cited lines.",
    report: [
      TITLES[R.kit]!,
      "Report state: enriching. It can have no other job while this one is queued or running.",
    ],
    facts: [
      "Created|2026-11-11 14:36:02|",
      "Started|2026-11-11 14:36:04|",
      "Last heartbeat|2026-11-11 14:39:49|workers report every 15 seconds",
      "Attempts started|1|the current one included",
    ],
    buttons: ["Cancel job"],
    note: "Cancelling marks the report as failed until the job is retried.",
  },
  430: {
    head: "Job #430 · ATT&CK import",
    chip: "queued",
    raw: "kind attack_import · state queued",
    what: "Downloads one Enterprise ATT&CK release and stores its techniques.",
    report: null,
    facts: [
      "ATT&CK release|19.0|the release to import",
      "Created|2026-11-11 14:35:20|",
      "Not started before|2026-11-11 14:35:20|",
      "Attempts started|0|not picked up by a worker yet",
    ],
    buttons: ["Cancel job"],
    note: "Cancelling stops this job. It can be retried later.",
  },
  429: {
    head: "Job #429 · Ingest",
    chip: "waiting to retry",
    raw: "kind ingest · state queued",
    what: "Downloads the document, keeps a snapshot and converts it to text for review.",
    failure: [
      "Latest failure, will be tried again",
      "network",
      "A network request failed.",
      "This kind of failure usually passes. The wait doubles after each attempt, up to 15 minutes.",
    ],
    report: [
      "Report 58, no title yet",
      "Report state: ingesting. It can have no other job while this one is queued or running.",
    ],
    facts: [
      "Created|2026-11-11 14:33:41|",
      "Not started before|2026-11-11 14:40:25|the wait before the next attempt",
      "Latest attempt started|2026-11-11 14:39:20|",
      "Attempts started|1|",
    ],
    buttons: ["Cancel job"],
    note: "Cancelling marks the report as failed until the job is retried.",
  },
  428: {
    head: "Job #428 · Figure capture",
    chip: "running",
    raw: "kind figure_capture · state running",
    what: "Finds the images the confirmed text refers to, downloads them and normalizes them for selection.",
    stale: true,
    report: [
      TITLES[R.edge]!,
      "Report state: capturing figures. It can have no other job while this one is queued or running.",
    ],
    facts: [
      "Created|2026-11-11 14:31:08|",
      "Started|2026-11-11 14:31:10|",
      "Last heartbeat|2026-11-11 14:37:05|more than 90 seconds ago",
      "Attempts started|1|the current one included",
    ],
    buttons: ["Cancel job"],
    note: "Cancelling marks the report as failed until the job is retried.",
  },
  427: {
    head: "Job #427 · Ingest",
    chip: "failed",
    raw: "kind ingest · state failed",
    what: "Downloads the document, keeps a snapshot and converts it to text for review.",
    failure: [
      "Why it failed",
      "conversion_empty",
      "The document has no text that could be extracted. A page built by JavaScript or a scanned PDF gives this result.",
      "This kind of failure is not retried automatically.",
    ],
    report: ["Report 57, no title yet", "Report state: failed. It stays failed until this job is retried."],
    facts: [
      "Created|2026-11-11 14:20:15|",
      "Started|2026-11-11 14:20:16|",
      "Finished|2026-11-11 14:20:31|",
      "Attempts started|1|",
    ],
    buttons: ["Retry as a new job"],
    note: `${RETRY_NOTE} The report returns to "ingesting".`,
  },
  426: {
    head: "Job #426 · Technique mapping",
    chip: "failed",
    raw: "kind technique_mapping · state failed",
    what: "Maps behaviors to techniques of the current ATT&CK release.",
    failure: [
      "Why it failed",
      "rate_limited",
      "A provider asked for requests to slow down.",
      "It was retried automatically until its attempts ran out.",
    ],
    report: [TITLES[R.supply]!, "Report state: ready. It keeps its previous evidence."],
    facts: [
      "Created|2026-11-11 13:48:00|",
      "Latest attempt started|2026-11-11 14:04:13|",
      "Finished|2026-11-11 14:04:40|",
      "Attempts started|3|",
    ],
    buttons: ["Retry as a new job"],
    note: RETRY_NOTE,
  },
  425: {
    head: "Job #425 · ATT&CK remap",
    chip: "succeeded",
    raw: "kind attack_remap · state succeeded",
    what: "Carries the technique mappings of one ready report over to a newer ATT&CK release, without a model.",
    report: [TITLES[R.oauth]!, "Report state: ready."],
    facts: [
      "ATT&CK release|20.1|the release mappings were carried over to",
      "Created|2026-11-11 13:30:10|",
      "Started|2026-11-11 13:30:11|",
      "Finished|2026-11-11 13:31:02|",
      "Attempts started|1|",
    ],
    buttons: [],
    note: "Nothing to do. A finished job cannot be cancelled or retried.",
  },
  424: {
    head: "Job #424 · Brief drafting",
    chip: "failed",
    raw: "kind brief_draft · state failed",
    what: "Drafts a new brief version for a campaign from its linked behaviors.",
    failure: [
      "Why it failed",
      "model_refused",
      "The model declined to answer.",
      "This kind of failure is not retried automatically.",
    ],
    report: null,
    facts: [
      "Campaign|December 2026 · Build pipeline implant|the campaign the brief is drafted for",
      "Created|2026-11-11 13:11:40|",
      "Started|2026-11-11 13:11:41|",
      "Finished|2026-11-11 13:11:44|",
      "Attempts started|1|",
    ],
    buttons: ["Retry as a new job"],
    note: RETRY_NOTE,
  },
  423: {
    head: "Job #423 · Ingest",
    chip: "failed",
    raw: "kind ingest · state failed",
    what: "Downloads the document, keeps a snapshot and converts it to text for review.",
    failure: [
      "Why it failed",
      "timeout",
      "The job ran past its time limit and was stopped.",
      "It was retried automatically until its attempts ran out.",
    ],
    report: ["Report 58, no title yet", "Report state: ingesting. Job #429 is the newer job for this report."],
    facts: [
      "Created|2026-11-11 13:02:27|",
      "Latest attempt started|2026-11-11 13:20:45|",
      "Finished|2026-11-11 13:30:45|",
      "Attempts started|3|",
    ],
    buttons: ["Retry as a new job"],
    disabled: true,
    note: "Only the newest job of a report can be retried. Open job #429 instead.",
  },
  421: {
    head: "Job #421 · Extraction",
    chip: "cancelled",
    raw: "kind extraction · state cancelled",
    what: "Reads the confirmed text and its figures and produces behaviors with cited lines.",
    report: [TITLES[R.helpdesk]!, "Report state: failed. It stays failed until this job is retried."],
    facts: [
      "Created|2026-11-11 11:40:02|",
      "Started|2026-11-11 11:40:03|",
      "Cancelled|2026-11-11 11:42:19|",
      "Attempts started|1|",
    ],
    buttons: ["Retry as a new job"],
    note: RETRY_NOTE,
  },
  420: {
    head: "Job #420 · Embedding backfill",
    chip: "succeeded",
    raw: "kind embedding_backfill · state succeeded",
    what: "Embeds what ready reports lack under the embedding model now configured, 20 reports to a job. A full job queues the next.",
    report: null,
    facts: [
      "Created|2026-11-11 10:15:30|",
      "Started|2026-11-11 10:15:31|",
      "Finished|2026-11-11 10:15:52|",
      "Attempts started|1|",
    ],
    buttons: [],
    note: "Nothing to do. A finished job cannot be cancelled or retried.",
  },
  403: {
    head: "Job #403 · ATT&CK import",
    chip: "succeeded",
    raw: "kind attack_import · state succeeded",
    what: "Downloads one Enterprise ATT&CK release and stores its techniques.",
    report: null,
    facts: [
      "ATT&CK release|19.1|the release to import",
      "Created|2026-11-10 17:04:30|",
      "Started|2026-11-10 17:04:31|",
      "Finished|2026-11-10 17:05:12|",
      "Attempts started|1|",
    ],
    stored: {
      notice: "This import succeeded with 1 warning.",
      facts: [
        "Techniques|890|stored for ATT&CK 19.1",
        "Entities|not seeded|entities come from the newest release only, so this import left them as they were",
      ],
      head: "Warnings · 1",
      warnings: ["entities not seeded: ATT&CK 20.1 is newer and already imported"],
    },
    buttons: [],
    note: "Nothing to do. A finished job cannot be cancelled or retried.",
  },
  402: {
    head: "Job #402 · ATT&CK import",
    chip: "succeeded",
    raw: "kind attack_import · state succeeded",
    what: "Downloads one Enterprise ATT&CK release and stores its techniques.",
    report: null,
    facts: [
      "ATT&CK release|20.1|the release to import",
      "Created|2026-11-10 16:41:02|",
      "Started|2026-11-10 16:41:03|",
      "Finished|2026-11-10 16:42:20|",
      "Attempts started|1|",
    ],
    stored: {
      notice: "This import succeeded with 4 warnings.",
      facts: [
        "Techniques|898|stored for ATT&CK 20.1",
        "Entities|14 created · 163 updated|actors, tools and malware from the release",
        "Aliases|37 added · 2 removed|",
      ],
      head: "Warnings · 4",
      warnings: SUM_402.warnings,
    },
    buttons: [],
    note: "Nothing to do. A finished job cannot be cancelled or retried.",
  },
};

for (const [id, want] of Object.entries(SHOWN)) {
  test(`job #${id} opened by its address shows every region as drawn`, async ({ page, api }) => {
    await open(page, api, { address: address(Number(id)) });
    await expect(jobName(page)).toHaveText(want.head);
    await expect(head(page).locator("h2 + span")).toHaveText(want.chip);
    await expect(head(page).locator("> div").nth(1)).toHaveText(want.raw);
    await expect(head(page).locator("> p")).toHaveText(want.what);
    await expect(row(page, Number(id))).toHaveAttribute("aria-current", "true");
    await expect(shownRow(page)).toHaveCount(1);

    if (want.failure === undefined) {
      await expect(part(page, "jb-err")).toHaveCount(0);
    } else {
      await expect(part(page, "jb-err").locator("> *")).toHaveText(want.failure);
    }
    await expect(job(page).locator("> [role=status]")).toHaveText(
      want.stale === true
        ? [
            "No heartbeat for more than 90 seconds. Another worker may take this job over; if its attempts are used up it fails instead.",
          ]
        : [],
    );

    await expect(part(page, "jb-rep").locator("h3")).toHaveText("Report");
    if (want.report === null) {
      await expect(part(page, "jb-rep").locator("p")).toHaveText(
        "None. This kind of job works on no single report.",
      );
      await expect(part(page, "jb-rep").locator("a")).toHaveCount(0);
    } else {
      await expect(part(page, "jb-rep").locator("a")).toHaveText(want.report[0]!);
      await expect(part(page, "jb-rep").locator("a + div")).toHaveText(want.report[1]!);
    }

    await expect(part(page, "jb-time").locator("h3")).toHaveText("Progress");
    expect(await factsOf(page, "jb-time")).toEqual(want.facts);

    if (want.stored === undefined) {
      await expect(part(page, "jb-sum")).toHaveCount(0);
    } else {
      const sum = part(page, "jb-sum");
      await expect(sum.locator("h3")).toHaveText(["What the import stored", want.stored.head]);
      await expect(sum.locator("[role=status]")).toHaveText(
        want.stored.notice === null ? [] : [want.stored.notice],
      );
      expect(await factsOf(page, "jb-sum")).toEqual(want.stored.facts);
      await expect(sum.locator("ul")).toHaveAttribute("aria-labelledby", "jb-warn");
      await expect(sum.locator("li")).toHaveText(want.stored.warnings ?? []);
      await expect(sum.locator("h3 + p")).toHaveText(
        "The import succeeded, and left these out or changed them. Each line is the service's own text and names an entity or an alias.",
      );
    }

    await expect(actions(page).locator("button")).toHaveText(want.buttons);
    if (want.disabled === true) await expect(retryButton(page)).toBeDisabled();
    else if (want.buttons.length > 0) await expect(actions(page).locator("button")).toBeEnabled();
    await expect(actionNote(page)).toHaveText(want.note);
    expect(writes(api)).toEqual([]);
  });
}

test("an import with no warning, one with more than the service returns, a kind the artboard does not draw, and an error with no code", async ({
  page,
  api,
}) => {
  const service = new Service({
    jobs: [
      jobOf(12, "attack_import", "succeeded", {
        attack_version: "17.1",
        import_summary: { ...SUM_402, warnings_total: 0, warnings: [] },
      }),
      jobOf(11, "attack_import", "succeeded", {
        attack_version: "16.1",
        import_summary: { ...SUM_402, warnings_total: 240, warnings: SUM_402.warnings.slice(0, 2) },
      }),
      jobOf(10, "duplicate_detection", "failed", { error: "something without a code" }),
      jobOf(9, "technique_mapping", "cancelled", { error: ERRORS.network }),
      jobOf(8, "ingest", "failed", { error: "fetch_status: The server answered the request for the document with an error." }),
      jobOf(7, "name_decision", "succeeded"),
    ],
    reports: {},
    campaigns: [],
  });
  await open(page, api, { service });
  await expect(jobName(page)).toHaveText("Job #12 · ATT&CK import");
  const sum = part(page, "jb-sum");
  await expect(sum.locator("[role=status]")).toHaveCount(0);
  await expect(sum.locator("h3")).toHaveText(["What the import stored", "Warnings · 0"]);
  await expect(sum.locator("h3 + p")).toHaveText("None. Nothing was skipped or changed.");
  await expect(sum.locator("ul")).toHaveCount(0);
  await expect(row(page, 12).locator("span > span").nth(2)).toHaveText("ATT&CK 17.1");

  await row(page, 11).click();
  await expect(jobName(page)).toHaveText("Job #11 · ATT&CK import");
  await expect(sum.locator("[role=status]")).toHaveText("This import succeeded with 240 warnings.");
  await expect(sum.locator("li")).toHaveCount(2);
  await expect(sum.locator("ul + p")).toHaveText("The first 2 of 240. The service returns no more than 100.");
  await expect(row(page, 11).locator("span > span").nth(2)).toHaveText("ATT&CK 16.1 · 240 warnings");

  await row(page, 10).click();
  await expect(jobName(page)).toHaveText("Job #10 · Duplicate detection");
  await expect(head(page).locator("> p")).toHaveText("Compares the report with the others for the same content.");
  // No code: the whole text is the message, and nothing is said of retries.
  await expect(part(page, "jb-err").locator("> *")).toHaveText(["Why it failed", "something without a code"]);

  // A cancelled job that had failed before: its latest failure, with no note.
  await row(page, 9).click();
  await expect(part(page, "jb-err").locator("> *")).toHaveText([
    "Latest failure",
    "network",
    "A network request failed.",
  ]);
  // A failure that is tried again for some answers and not for others: no note.
  await row(page, 8).click();
  await expect(part(page, "jb-err").locator("> *")).toHaveText([
    "Why it failed",
    "fetch_status",
    "The server answered the request for the document with an error.",
  ]);
  // The newest kind the service has: its name in the row and over the job.
  await expect(row(page, 7)).toContainText("Name decision");
  await row(page, 7).click();
  await expect(jobName(page)).toHaveText("Job #7 · Name decision");
  await expect(head(page).locator("> p")).toHaveText(
    "Asks a model what each waiting name of one ready report is: an entity there is, a new one, or none.",
  );
});

for (const [name, state] of [
  ["Queued", "queued"],
  ["Running", "running"],
  ["Failed", "failed"],
  ["Succeeded", "succeeded"],
  ["Cancelled", "cancelled"],
] as const) {
  test(`'${name}' filters the list: the request, the address, the label, the number and the first job`, async ({
    page,
    api,
  }) => {
    await open(page, api);
    await expect(jobName(page)).toHaveText("Job #431 · Extraction");
    const before = listReads(api).length;
    await filter(page, name).click();
    const wanted = ids(state);
    await expect(rows(page)).toHaveCount(wanted.length);
    expect((await drawn(page)).map((one) => one[0])).toEqual(wanted.map((id) => `#${id}`));
    await expect(listLabel(page)).toHaveText(`${name} jobs`);
    await expect(filters(page)).toHaveText(
      FILTERS.map((one) => (one === name ? `${one}${wanted.length}` : one)),
    );
    await expect(filter(page, name)).toHaveAttribute("aria-pressed", "true");
    await expect(filter(page, "All")).toHaveAttribute("aria-pressed", "false");
    // One request, with the state; the earlier list is not asked for again.
    expect(listReads(api).slice(before).map((call) => call.query)).toEqual([
      { limit: ["200"], state: [state] },
    ]);
    // The job shown stays when the list has it; otherwise the first is shown.
    const first = wanted.includes(431) ? 431 : wanted[0]!;
    await expect(page).toHaveURL(new RegExp(`/app/jobs\\?state=${state}&job=${first}$`));
    await expect(jobName(page)).toContainText(`Job #${first} ·`);
    await expect(row(page, first)).toHaveAttribute("aria-current", "true");
    await expect(row(page, first)).toHaveAttribute("href", `/app/jobs?state=${state}&job=${first}`);
    // The pressed one again asks nothing.
    await filter(page, name).click();
    expect(listReads(api)).toHaveLength(before + 1);
    // Back is the list before, with its job.
    await page.goBack();
    await expect(page).toHaveURL(/\/app\/jobs\?job=431$/);
    await expect(filter(page, "All")).toHaveAttribute("aria-pressed", "true");
    await expect(rows(page)).toHaveCount(15);
    await expect(jobName(page)).toHaveText("Job #431 · Extraction");
    await page.goForward();
    await expect(page).toHaveURL(new RegExp(`/app/jobs\\?state=${state}&job=${first}$`));
    await expect(rows(page)).toHaveCount(wanted.length);
    expect(writes(api)).toEqual([]);
  });
}

test("the filter by keyboard: Tab reaches each state in order, Enter and Space press it; a state with no job says so", async ({
  page,
  api,
}) => {
  const service = new Service({ jobs: JOBS.filter((one) => one.state !== "cancelled") });
  await open(page, api, { service });
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  await page.locator('main section[aria-label="Jobs"] > a').focus();
  for (const name of FILTERS) {
    await page.keyboard.press("Tab");
    await expect(filter(page, name)).toBeFocused();
  }
  // "Cancelled" has the focus: Enter presses it.
  await page.keyboard.press("Enter");
  await expect(filter(page, "Cancelled")).toHaveAttribute("aria-pressed", "true");
  await expect(list(page).locator("> div > p")).toHaveText("No job is cancelled right now.");
  await expect(rows(page)).toHaveCount(0);
  await expect(filters(page)).toHaveText([...FILTERS.slice(0, 5), "Cancelled0"]);
  // Nothing is listed, so nothing is led on to and no job is shown.
  await expect(page).toHaveURL(/\/app\/jobs\?state=cancelled$/);
  await expect(job(page)).toHaveCount(0);
  await expect(filter(page, "Cancelled")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(filter(page, "Succeeded")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(filter(page, "Succeeded")).toHaveAttribute("aria-pressed", "true");
  await expect(rows(page)).toHaveCount(5);
  await expect(filter(page, "Succeeded")).toBeFocused();
  await expect(page).toHaveURL(/\/app\/jobs\?state=succeeded&job=425$/);
  // The Kind filter follows the states in the Tab order, then the first
  // row, then the next.
  for (const name of ["Cancelled"]) {
    await page.keyboard.press("Tab");
    await expect(filter(page, name)).toBeFocused();
  }
  await page.keyboard.press("Tab");
  await expect(kind(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(row(page, 425)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(row(page, 422)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/jobs\?state=succeeded&job=422$/);
  await expect(jobName(page)).toHaveText("Job #422 · Brief drafting");
});

const KINDS = [
  "All kinds",
  "Ingest",
  "Figure capture",
  "Figure enrichment",
  "Extraction",
  "Normalization",
  "Technique mapping",
  "Attribution",
  "Targeting",
  "Entity resolution",
  "Quality scoring",
  "Indexing",
  "Duplicate detection",
  "Brief drafting",
  "Embedding backfill",
  "ATT&CK import",
  "ATT&CK remap",
  "Feed poll",
  "Feed triage",
  "Name decision",
];

test("'Kind' lists one kind of job: what it offers, the request, the address, the label and the first job; with a state; and every kind again", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  await expect(kindOptions(page)).toHaveText(KINDS);
  await expect(kind(page)).toHaveValue("");
  await expect(page.getByLabel("Kind")).toHaveCount(1);
  const before = listReads(api).length;
  await kind(page).selectOption({ label: "Ingest" });
  await expect(rows(page)).toHaveCount(3);
  expect((await drawn(page)).map((one) => one[0])).toEqual(["#429", "#427", "#423"]);
  await expect(kind(page)).toHaveValue("ingest");
  await expect(listLabel(page)).toHaveText("All jobs · Ingest");
  await expect(filters(page)).toHaveText(["All3", ...FILTERS.slice(1)]);
  // One request, with the kind. The job shown is not an ingest, so the first is.
  expect(listReads(api).slice(before).map((call) => call.query)).toEqual([
    { limit: ["200"], kind: ["ingest"] },
  ]);
  await expect(page).toHaveURL(/\/app\/jobs\?kind=ingest&job=429$/);
  await expect(jobName(page)).toHaveText("Job #429 · Ingest");
  await expect(row(page, 427)).toHaveAttribute("href", "/app/jobs?kind=ingest&job=427");
  // The same kind chosen again asks nothing.
  await kind(page).selectOption({ label: "Ingest" });
  expect(listReads(api)).toHaveLength(before + 1);

  // With a state: both are asked for, and both are in the address.
  await filter(page, "Failed").click();
  await expect(rows(page)).toHaveCount(2);
  expect((await drawn(page)).map((one) => one[0])).toEqual(["#427", "#423"]);
  await expect(listLabel(page)).toHaveText("Failed jobs · Ingest");
  await expect(filters(page)).toHaveText(FILTERS.map((one) => (one === "Failed" ? "Failed2" : one)));
  expect(listReads(api).at(-1)!.query).toEqual({ limit: ["200"], state: ["failed"], kind: ["ingest"] });
  await expect(page).toHaveURL(/\/app\/jobs\?state=failed&kind=ingest&job=427$/);
  await expect(kind(page)).toHaveValue("ingest");

  // Every kind again: the state stays, and so does the job shown, which that list has.
  await kind(page).selectOption({ label: "All kinds" });
  await expect(rows(page)).toHaveCount(ids("failed").length);
  await expect(listLabel(page)).toHaveText("Failed jobs");
  expect(listReads(api).at(-1)!.query).toEqual({ limit: ["200"], state: ["failed"] });
  await expect(page).toHaveURL(/\/app\/jobs\?state=failed&job=427$/);
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");

  // Back is the list before, with its kind.
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/jobs\?state=failed&kind=ingest&job=427$/);
  await expect(kind(page)).toHaveValue("ingest");
  await expect(rows(page)).toHaveCount(2);
  expect(writes(api)).toEqual([]);
});

test("'kind' in the address: the select shows it, with a report's jobs too; a kind that is none is dropped; a kind with no job says so", async ({
  page,
  api,
}) => {
  await open(page, api, { address: "/app/jobs?kind=extraction" });
  await expect(kind(page)).toHaveValue("extraction");
  await expect(rows(page)).toHaveCount(2);
  expect((await drawn(page)).map((one) => one[0])).toEqual(["#431", "#421"]);
  await expect(page).toHaveURL(/\/app\/jobs\?kind=extraction&job=431$/);
  expect(listReads(api).map((call) => call.query)).toEqual([{ limit: ["200"], kind: ["extraction"] }]);

  // One report's jobs of one kind, and the way back to every report's keeps the kind.
  await page.goto(`/app/jobs?report=${R.untitled}&kind=ingest`);
  await expect(listLabel(page)).toHaveText(`All jobs of report ${R.untitled} · Ingest`);
  await expect(rows(page)).toHaveCount(2);
  expect((await drawn(page)).map((one) => one[0])).toEqual(["#429", "#423"]);
  expect(listReads(api).at(-1)!.query).toEqual({
    limit: ["200"],
    kind: ["ingest"],
    report_id: [String(R.untitled)],
  });
  await expect(list(page).locator("> a")).toHaveAttribute("href", "/app/jobs?kind=ingest");

  // A kind the service has none of is dropped, and every kind is listed.
  await page.goto("/app/jobs?kind=polling");
  await expect(kind(page)).toHaveValue("");
  await expect(rows(page)).toHaveCount(15);
  expect(listReads(api).at(-1)!.query).toEqual({ limit: ["200"] });
  await expect(page).toHaveURL(/\/app\/jobs\?job=431$/);

  // A kind with no job: nothing is led on to and no job is shown.
  await kind(page).selectOption({ label: "Feed poll" });
  await expect(list(page).locator("> div > p")).toHaveText("No job of this kind has been queued yet.");
  await expect(listLabel(page)).toHaveText("All jobs · Feed poll");
  await expect(filters(page)).toHaveText(["All0", ...FILTERS.slice(1)]);
  await expect(page).toHaveURL(/\/app\/jobs\?kind=feed_poll$/);
  await expect(job(page)).toHaveCount(0);
  await filter(page, "Running").click();
  await expect(list(page).locator("> div > p")).toHaveText("No job of this kind is running right now.");
  await page.goto(`/app/jobs?report=${R.untitled}&kind=feed_poll&state=failed`);
  await expect(list(page).locator("> div > p")).toHaveText(
    `No job of this kind of report ${R.untitled} is failed right now.`,
  );
});

test("the Kind filter by keyboard: a kind is chosen with the arrow keys, and the focus stays on it", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  await kind(page).focus();
  await page.keyboard.press("ArrowDown");
  await expect(kind(page)).toHaveValue("ingest");
  await expect(rows(page)).toHaveCount(3);
  await expect(page).toHaveURL(/\/app\/jobs\?kind=ingest&job=429$/);
  await expect(kind(page)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(kind(page)).toHaveValue("");
  await expect(rows(page)).toHaveCount(15);
  await expect(kind(page)).toBeFocused();
});

test("an earlier kind answered late does not overwrite a later one's list or address", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  const gate = held<void>();
  api.answer("get", "/jobs", async (call) => {
    if (call.query["kind"]?.[0] === "ingest") await gate.promise;
    return service.list(call.query);
  });
  await kind(page).selectOption({ label: "Ingest" });
  await expect(listLabel(page)).toHaveText("All jobs · Ingest");
  // The list is being read: the job shown stays, the rows are not the old list's.
  await expect(list(page).locator("[role=status]")).toHaveText("Loading…");
  await expect(rows(page)).toHaveCount(0);
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  await kind(page).selectOption({ label: "Brief drafting" });
  await expect(rows(page)).toHaveCount(2);
  await expect(page).toHaveURL(/\/app\/jobs\?kind=brief_draft&job=424$/);
  const ingest = listReads(api).find((call) => call.query["kind"]?.[0] === "ingest")!;
  await expect.poll(() => ingest.aborted).toBe(true);
  gate.release();
  await page.waitForTimeout(200);
  await expect(listLabel(page)).toHaveText("All jobs · Brief drafting");
  expect((await drawn(page)).map((one) => one[0])).toEqual(["#424", "#422"]);
  await expect(page).toHaveURL(/\/app\/jobs\?kind=brief_draft&job=424$/);
  await expect(jobName(page)).toHaveText("Job #424 · Brief drafting");
});

test("an earlier filter answered late does not overwrite a later one's list or address", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  const gate = held<void>();
  api.answer("get", "/jobs", async (call) => {
    if (call.query["state"]?.[0] === "failed") await gate.promise;
    return service.list(call.query);
  });
  await filter(page, "Failed").click();
  await expect(listLabel(page)).toHaveText("Failed jobs");
  // The list is being read: the job shown stays, the rows are not the old list's.
  await expect(list(page).locator("[role=status]")).toHaveText("Loading…");
  await expect(rows(page)).toHaveCount(0);
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  await filter(page, "Queued").click();
  await expect(rows(page)).toHaveCount(2);
  await expect(page).toHaveURL(/\/app\/jobs\?state=queued&job=430$/);
  const failed = listReads(api).find((call) => call.query["state"]?.[0] === "failed")!;
  await expect.poll(() => failed.aborted).toBe(true);
  gate.release();
  await page.waitForTimeout(200);
  await expect(listLabel(page)).toHaveText("Queued jobs");
  expect((await drawn(page)).map((one) => one[0])).toEqual(["#430", "#429"]);
  await expect(page).toHaveURL(/\/app\/jobs\?state=queued&job=430$/);
  await expect(jobName(page)).toHaveText("Job #430 · ATT&CK import");
});

test("a row opens its job at its own address, by mouse and by keyboard; Back goes job by job; a job answered late is not shown under another", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  await row(page, 427).click();
  await expect(page).toHaveURL(/\/app\/jobs\?job=427$/);
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
  await expect(row(page, 427)).toHaveAttribute("aria-current", "true");
  await expect(row(page, 431)).not.toHaveAttribute("aria-current", "true");
  // The list was not read again for it.
  expect(listReads(api)).toHaveLength(1);
  expect(jobReads(api).map((call) => call.path)).toEqual(["/jobs/431", "/jobs/427"]);
  expect(reportReads(api).map((call) => call.path)).toEqual([`/reports/${R.kit}`, `/reports/${R.empty}`]);

  await row(page, 426).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/jobs\?job=426$/);
  await expect(jobName(page)).toHaveText("Job #426 · Technique mapping");
  await expect(row(page, 426)).toBeFocused();

  // A job that answers after another was opened.
  const gate = held<void>();
  api.answer("get", "/jobs/{job_id}", async (call) => {
    if (call.params["job_id"] === "424") await gate.promise;
    return service.jobs.get(Number(call.params["job_id"]))!;
  });
  await row(page, 424).click();
  await expect(job(page).locator("[role=status]")).toHaveText("Loading the job…");
  await row(page, 420).click();
  await expect(jobName(page)).toHaveText("Job #420 · Embedding backfill");
  const late = jobReads(api).find((call) => call.path === "/jobs/424")!;
  await expect.poll(() => late.aborted).toBe(true);
  gate.release();
  await page.waitForTimeout(200);
  await expect(jobName(page)).toHaveText("Job #420 · Embedding backfill");
  await expect(page).toHaveURL(/\/app\/jobs\?job=420$/);

  await page.goBack();
  await expect(jobName(page)).toHaveText("Job #424 · Brief drafting");
  await page.goBack();
  await expect(jobName(page)).toHaveText("Job #426 · Technique mapping");
  await page.goBack();
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/jobs\?job=431$/);
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  expect(writes(api)).toEqual([]);
});

test("a job that the list does not have is shown by its address, and the list marks none", async ({
  page,
  api,
}) => {
  await open(page, api, { address: "/app/jobs?state=queued&job=427" });
  await expect(jobName(page)).toHaveText("Job #427 · Ingest");
  await expect(rows(page)).toHaveCount(2);
  await expect(shownRow(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/app\/jobs\?state=queued&job=427$/);
  expect(listReads(api).map((call) => call.query)).toEqual([{ limit: ["200"], state: ["queued"] }]);
  // A state that is none is dropped; so is a job that is no number, and
  // the first job is led on to.
  await page.goto("/app/jobs?state=waiting&job=abc");
  await expect(filter(page, "All")).toHaveAttribute("aria-pressed", "true");
  await expect(rows(page)).toHaveCount(15);
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  await expect(page).toHaveURL(/\/app\/jobs\?job=431$/);
});

test("'report' in the address lists one report's jobs: the request, the label, the filter with it, and the way back to every report's", async ({
  page,
  api,
}) => {
  await open(page, api, { address: `/app/jobs?report=${R.untitled}` });
  await expect(listLabel(page)).toHaveText(`All jobs of report ${R.untitled}`);
  expect((await drawn(page)).map((one) => one[0])).toEqual(["#429", "#423"]);
  await expect(page).toHaveURL(new RegExp(`/app/jobs\\?report=${R.untitled}&job=429$`));
  await expect(jobName(page)).toHaveText("Job #429 · Ingest");
  expect(listReads(api).map((call) => call.query)).toEqual([
    { limit: ["200"], report_id: [String(R.untitled)] },
  ]);
  await expect(row(page, 423)).toHaveAttribute("href", `/app/jobs?report=${R.untitled}&job=423`);
  await filter(page, "Failed").click();
  await expect(listLabel(page)).toHaveText(`Failed jobs of report ${R.untitled}`);
  await expect(page).toHaveURL(new RegExp(`/app/jobs\\?state=failed&report=${R.untitled}&job=423$`));
  expect(listReads(api).at(-1)!.query).toEqual({
    limit: ["200"],
    state: ["failed"],
    report_id: [String(R.untitled)],
  });
  await filter(page, "Succeeded").click();
  await expect(list(page).locator("> div > p")).toHaveText(
    `No job of report ${R.untitled} is succeeded right now.`,
  );
  const every = list(page).locator("> a");
  await expect(every).toHaveText("Show the jobs of every report");
  await expect(every).toHaveAttribute("href", "/app/jobs?state=succeeded");
  await every.click();
  await expect(listLabel(page)).toHaveText("Succeeded jobs");
  await expect(rows(page)).toHaveCount(5);
  await expect(every).toHaveCount(0);

  // A report with no job at all.
  await page.goto("/app/jobs?report=999");
  await expect(list(page).locator("> div > p")).toHaveText("Report 999 has no job.");
  await expect(job(page)).toHaveCount(0);
});

test("no job at all: the list says so and no job is shown; a full list says that it is the newest 200", async ({
  page,
  api,
}) => {
  const service = new Service({ jobs: [] });
  await open(page, api, { service });
  await expect(list(page).locator("> div > p")).toHaveText("No job has been queued yet.");
  await expect(job(page)).toHaveCount(0);
  await expect(filters(page)).toHaveText(["All0", ...FILTERS.slice(1)]);
  await expect(page).toHaveURL(/\/app\/jobs$/);

  for (let id = 1; id <= 205; id += 1) service.set(jobOf(id, "indexing", "succeeded"));
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(rows(page)).toHaveCount(200);
  await expect(filters(page)).toHaveText(["All200+", ...FILTERS.slice(1)]);
  await expect(listNote(page)).toHaveText(
    "The newest 200 are listed. Newest first. A job is deleted together with its report.",
  );
  await expect(jobName(page)).toHaveText("Job #205 · Indexing");
});

test("a job that is not found says so in its place, beside the list, with the service's words", async ({
  page,
  api,
}) => {
  await open(page, api, { address: address(999) });
  await expect(job(page).getByRole("heading", { level: 2 })).toHaveText("This job was not found");
  await expect(job(page).locator("p")).toHaveText("Job not found.");
  await expect(rows(page)).toHaveCount(15);
  await expect(shownRow(page)).toHaveCount(0);
  // It is not asked for again.
  await setVisible(page, false);
  await setVisible(page, true);
  await expect.poll(() => listReads(api).length).toBe(2);
  expect(jobReads(api)).toHaveLength(1);
  await job(page).getByRole("link", { name: "All jobs" }).click();
  await expect(page).toHaveURL(/\/app\/jobs\?job=431$/);
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
});

test("loading; a list that cannot be read is the whole page and is tried again on the waits; a later failure is the notice, and the wait the service asks for is kept", async ({
  page,
  api,
}) => {
  await clock(page, true);
  await signIn(page, api);
  const service = answerJobs(api);
  const gate = held<void>();
  let answer: "down" | "ok" | "limited" = "down";
  api.answer("get", "/jobs", async (call) => {
    await gate.promise;
    return answer === "down" ? down() : answer === "limited" ? limited(120) : service.list(call.query);
  });
  await page.goto(LIST);
  await expect(page.locator("main [role=status]")).toHaveText("Loading…");
  await expect(page.locator("main h1")).toHaveCount(0);
  await expect.poll(() => listReads(api).length).toBe(1);
  // The job, and the titles, wait for the list: it says which job is first.
  expect(jobReads(api)).toHaveLength(0);
  expect(titleReads(api)).toHaveLength(0);
  gate.release();
  await expect(page.locator("main h1")).toHaveText("The page could not be loaded");
  await expect(page.locator("main h1 + p")).toHaveText(
    "The service is not available. Nothing was changed. The page tries again in 5 seconds.",
  );
  answer = "ok";
  await until(page, () => expect(listReads(api)).toHaveLength(2));
  await expect(title(page)).toHaveText("Jobs");
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");

  answer = "limited";
  await until(page, () => expect(listReads(api)).toHaveLength(3));
  await expect(notices(page)).toHaveText([
    /^Too many requests\. .*The page tries again in 1\d\d seconds\. What you see may be out of date\.Try again now$/,
  ]);
  await expect(rows(page)).toHaveCount(15);
  // Neither a tick, nor the tab seen again, nor another minute cuts the wait short.
  await page.clock.runFor(60_000);
  await setVisible(page, false);
  await setVisible(page, true);
  await page.clock.runFor(30_000);
  expect(listReads(api)).toHaveLength(3);
  answer = "ok";
  await until(page, () => expect(listReads(api)).toHaveLength(4));
  await expect(notices(page)).toHaveCount(0);
  expect(writes(api)).toEqual([]);
});

test("the job's read: a failure in its place that is tried again; a later one is the notice at the top, over the job; the titles' failure is a notice too", async ({
  page,
  api,
}) => {
  await clock(page, true);
  await signIn(page, api);
  const service = answerJobs(api);
  let answer: "broken" | "ok" = "broken";
  api.answer("get", "/jobs/{job_id}", (call) =>
    answer === "broken" ? broken() : service.jobs.get(Number(call.params["job_id"]))!,
  );
  await page.goto(LIST);
  await expect(title(page)).toHaveText("Jobs");
  await expect(job(page).locator("[role=status]")).toContainText("The page tries again in 5 seconds.");
  await expect(rows(page)).toHaveCount(15);
  await expect(notices(page)).toHaveCount(0);
  answer = "ok";
  await job(page).getByRole("button", { name: "Try again now" }).click();
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");

  answer = "broken";
  await until(page, () => expect(notices(page)).toHaveText([/^The service could not answer\./], SOON));
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  await expect(actions(page).locator("button")).toHaveText(["Cancel job"]);
  answer = "ok";
  await until(page, () => expect(notices(page)).toHaveCount(0, SOON));

  // The report of the job cannot be read: the job's read fails with it.
  api.answer("get", "/reports/{report_id}", () => down());
  await until(page, () => expect(notices(page)).toHaveText([/^The service is not available\./], SOON));
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  api.answer("get", "/reports/{report_id}", (call) => service.report(Number(call.params["report_id"]))!);
  await until(page, () => expect(notices(page)).toHaveCount(0, SOON));

  // The titles: a notice, and the rows name their reports by number meanwhile.
  api.answer("get", "/reports", () => down());
  await setVisible(page, false);
  await setVisible(page, true);
  await until(page, () => expect(notices(page)).toHaveText([/^The service is not available\./], SOON));
  await expect(rows(page)).toHaveCount(15);
});

test("a report that is gone, and one that is not among the titles read: the job names them by number", async ({
  page,
  api,
}) => {
  const service = new Service({
    jobs: [
      jobOf(31, "extraction", "failed", { report_id: 900, error: ERRORS.timeout }),
      jobOf(30, "indexing", "succeeded", { report_id: 901 }),
      jobOf(29, "brief_draft", "succeeded", { campaign_id: 77 }),
    ],
    reports: {},
    campaigns: [],
  });
  await open(page, api, { service });
  // Neither a title nor a name was read for them.
  expect((await drawn(page)).map((one) => one[2])).toEqual(["Report 900", "Report 901", "Campaign 77"]);
  await expect(jobName(page)).toHaveText("Job #31 · Extraction");
  await expect(part(page, "jb-rep").locator("a")).toHaveText("Report 900");
  await expect(part(page, "jb-rep").locator("a")).toHaveAttribute("href", "/app/reports/900");
  await expect(part(page, "jb-rep").locator("a + div")).toHaveText(
    "The report was not found. It may have been deleted.",
  );
  // Nothing is known of its report: the job can still be retried, and the service decides.
  await expect(actions(page).locator("button")).toHaveText(["Retry as a new job"]);
  await row(page, 29).click();
  await expect(jobName(page)).toHaveText("Job #29 · Brief drafting");
  expect(await factsOf(page, "jb-time")).toContain("Campaign|Campaign 77|the campaign the brief is drafted for");
});

test("the list is asked again every 5 seconds while a row is queued or running and every 30 otherwise; not while the tab is hidden, and at once when it is seen again", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true, address: address(420) });
  await expect(jobName(page)).toHaveText("Job #420 · Embedding backfill");
  expect(listReads(api)).toHaveLength(1);
  // Rows are under way: every 5 seconds.
  await until(page, () => expect(listReads(api)).toHaveLength(2));
  await page.clock.runFor(3000);
  expect(listReads(api)).toHaveLength(2);
  await until(page, () => expect(listReads(api)).toHaveLength(3));
  // The job shown has ended: it is not asked for again, nor its like.
  expect(jobReads(api)).toHaveLength(1);
  expect(reportReads(api)).toHaveLength(0);

  // Nothing is under way any more: every 30 seconds.
  for (const one of [...service.jobs.values()]) {
    if (one.state === "queued" || one.state === "running") service.change(one.id, { state: "succeeded" });
  }
  await until(page, () => expect(listReads(api)).toHaveLength(4));
  await expect(row(page, 431).locator("span > span").nth(3)).toHaveText("succeeded");
  await page.clock.runFor(20_000);
  expect(listReads(api)).toHaveLength(4);
  await until(page, () => expect(listReads(api)).toHaveLength(5));

  // Hidden: nothing is asked. Seen again: at once.
  await setVisible(page, false);
  await page.clock.runFor(120_000);
  expect(listReads(api)).toHaveLength(5);
  await setVisible(page, true);
  await expect.poll(() => listReads(api).length).toBe(6);
  // Every request was the same one.
  for (const call of listReads(api)) expect(call.query).toEqual({ limit: ["200"] });
  expect(writes(api)).toEqual([]);
});

test("the job shown is asked again every 5 seconds with its report while it is queued or running, and not once it has ended; the titles are read again when work starts or ends", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true });
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  expect(jobReads(api)).toHaveLength(1);
  expect(reportReads(api)).toHaveLength(1);
  await until(page, () => expect(jobReads(api)).toHaveLength(2));
  await expect.poll(() => reportReads(api).length).toBe(2);
  expect(titleReads(api)).toHaveLength(1);

  // The job ends, and its report is ready: both are shown at the next tick.
  service.change(431, { state: "succeeded", finished_at: "2026-11-11T14:40:04Z", heartbeat_at: null });
  service.reports.get(R.kit)!.state = "ready";
  await until(page, () => expect(head(page).locator("h2 + span")).toHaveText("succeeded", SOON));
  await expect(part(page, "jb-rep").locator("a + div")).toHaveText("Report state: ready.");
  await expect(actions(page).locator("button")).toHaveCount(0);
  expect(await factsOf(page, "jb-time")).toEqual([
    "Created|2026-11-11 14:36:02|",
    "Started|2026-11-11 14:36:04|",
    "Finished|2026-11-11 14:40:04|",
    "Attempts started|1|",
  ]);
  const asked = jobReads(api).length;
  // A row's work ended: the titles beside the jobs are read again, once.
  await until(page, () => expect(titleReads(api)).toHaveLength(2));
  expect(campaignReads(api)).toHaveLength(2);
  await page.clock.runFor(20_000);
  expect(jobReads(api)).toHaveLength(asked);
  expect(titleReads(api)).toHaveLength(2);
});

test("a tick of the list keeps what is open: the job shown, the focus, and a job whose row has left the list", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true, address: "/app/jobs?state=queued&job=430" });
  await expect(jobName(page)).toHaveText("Job #430 · ATT&CK import");
  await cancelButton(page).focus();
  // A newer job arrives at the top of the list, and the job shown leaves it.
  service.set(jobOf(440, "ingest", "queued", { report_id: R.empty }));
  service.change(430, { state: "running", started_at: NOW.toISOString(), heartbeat_at: NOW.toISOString() });
  await until(page, async () => {
    expect((await drawn(page)).map((one) => one[0])).toEqual(["#440", "#429"]);
  });
  // The job shown is still the address's, read by itself; the focus has not moved.
  await expect(page).toHaveURL(/\/app\/jobs\?state=queued&job=430$/);
  await until(page, () => expect(head(page).locator("h2 + span")).toHaveText("running", SOON));
  await expect(jobName(page)).toHaveText("Job #430 · ATT&CK import");
  await expect(cancelButton(page)).toBeFocused();
  await expect(shownRow(page)).toHaveCount(0);
  // The focus on a row stays on that row when rows arrive above it.
  await row(page, 429).focus();
  service.set(jobOf(441, "ingest", "queued", { report_id: R.empty }));
  await until(page, () => expect(rows(page)).toHaveCount(3, SOON));
  await expect(row(page, 429)).toBeFocused();
  await expect(page).toHaveURL(/\/app\/jobs\?state=queued&job=430$/);
});

test("a running job whose worker has not reported for more than 90 seconds is marked as time passes", async ({
  page,
  api,
}) => {
  const service = new Service({
    jobs: [
      jobOf(50, "indexing", "running", {
        heartbeat_at: new Date(NOW.getTime() - 30_000).toISOString(),
      }),
    ],
    reports: {},
  });
  await open(page, api, { timed: true, service });
  await expect(jobName(page)).toHaveText("Job #50 · Indexing");
  await expect(job(page).locator("> [role=status]")).toHaveCount(0);
  expect(await factsOf(page, "jb-time")).toContain(
    "Last heartbeat|2026-11-11 14:39:30|workers report every 15 seconds",
  );
  // The worker says nothing more.
  await until(page, () =>
    expect(job(page).locator("> [role=status]")).toHaveText([/^No heartbeat for more than 90 seconds\./], SOON),
  );
  expect(await factsOf(page, "jb-time")).toContain(
    "Last heartbeat|2026-11-11 14:39:30|more than 90 seconds ago",
  );
});

test("the links out: a job's report, the releases, and the navigation here", async ({ page, api }) => {
  await open(page, api);
  answerReport(api, { report: reportDetail({ id: R.kit, title: TITLES[R.kit] }) });
  const link = part(page, "jb-rep").locator("a");
  await expect(link).toHaveAttribute("href", `/app/reports/${R.kit}`);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/app/reports/${R.kit}$`));
  await expect(page.locator("main h1")).toHaveText(TITLES[R.kit]!);
  // Back is the job that was shown.
  answerJobs(api);
  await page.goBack();
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  // The navigation's "Jobs" is the list from its start.
  await row(page, 420).click();
  await expect(jobName(page)).toHaveText("Job #420 · Embedding backfill");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Jobs" }).click();
  await expect(page).toHaveURL(/\/app\/jobs\?job=431$/);
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
});

test("leaving the page gives up what it was reading, and nothing is asked afterwards", async ({
  page,
  api,
}) => {
  await clock(page, true);
  await signIn(page, api);
  answerJobs(api);
  answerReports(api);
  const gate = held<void>();
  api.answer("get", "/jobs", async () => {
    await gate.promise;
    return [];
  });
  await page.goto(LIST);
  await expect.poll(() => listReads(api).length).toBe(1);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Reports" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect.poll(() => listReads(api)[0]!.aborted).toBe(true);
  gate.release();
  await page.clock.runFor(60_000);
  expect(listReads(api)).toHaveLength(1);
  expect(jobReads(api)).toHaveLength(0);
});

for (const who of [READER, SUBMITTER]) {
  test(`a ${who.role} cannot reach Jobs and is shown why; nothing is asked of the service`, async ({
    page,
    api,
  }) => {
    await signIn(page, api, who);
    await page.goto("/app/jobs?job=431");
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toHaveText("This key cannot open Jobs");
    await expect(main.getByRole("paragraph")).toHaveText(
      `Jobs are for operator keys. The key in use is a ${who.role} key.`,
    );
    await expect(main.getByRole("link")).toHaveText(["All reports", "Use a different key"]);
    // The navigation is what this role sees: no Jobs, no ATT&CK releases.
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText([
      "Reports",
      "Entities",
      "Campaigns",
      "Clusters",
      "Feeds",
    ]);
    expect(api.log()).toEqual(["GET /keys/current"]);
  });
}

test("the key lost while the page is shown: polling stops, the key dialog opens over the page, and a new key reads everything again; a lesser key is told that the page is not its", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true });
  await expect(jobName(page)).toHaveText("Job #431 · Extraction");
  api.answer("get", "/jobs", unauthenticated);
  const before = listReads(api).length;
  await until(page, () => expect(listReads(api).length).toBeGreaterThan(before));
  await keyAsked(page);
  await expect(keyDialog(page)).toBeVisible();
  const quiet = api.log().length;
  await page.clock.runFor(60_000);
  // Nothing more is asked without a key.
  expect(api.log()).toHaveLength(quiet);
  // What was read stays under the dialog; nothing that writes is offered.
  await expect(page.locator("main article h2")).toHaveText("Job #431 · Extraction");
  await expect(page.locator("main article button")).toHaveText(["Enter a key"]);

  // An operator's key: everything is read again, and the buttons are back.
  answerJobs(api, service);
  await enterKey(page, "another-operator-key", OPERATOR);
  await expect.poll(() => listReads(api).filter((call) => call.key === "another-operator-key").length).toBe(1);
  await expect.poll(() => jobReads(api).filter((call) => call.key === "another-operator-key").length).toBe(1);
  await expect(actions(page).locator("button")).toHaveText(["Cancel job"]);

  // Lost again, and a submitter's key takes its place: the page is not its.
  api.answer("get", "/jobs", unauthenticated);
  const again = listReads(api).length;
  await until(page, () => expect(listReads(api).length).toBeGreaterThan(again));
  await keyAsked(page);
  // The service refuses the list to a submitter, if it is asked.
  api.answer("get", "/jobs", forbidden);
  api.answer("get", "/keys/current", SUBMITTER);
  await enterKey(page, "a-submitter-key", SUBMITTER);
  // The page stays (it was shown to this tab), its list is refused, and
  // the refusal is the whole page: nothing that writes is left on it.
  await expect(page.locator("main h1")).toHaveText("This key cannot open Jobs");
  await expect(page.locator("main p")).toHaveText("The role of the key in use does not allow it.");
  await expect(page.locator("main a")).toHaveText(["All reports", "Use a different key"]);
  await expect(page.locator("main button")).toHaveCount(0);
  expect(listReads(api).filter((call) => call.key === "a-submitter-key")).toHaveLength(1);
  const asked = listReads(api).length;
  await page.clock.runFor(60_000);
  // A refusal is not asked again.
  expect(listReads(api)).toHaveLength(asked);
  expect(writes(api)).toEqual([]);
});

test("untrusted text shows as text: a report's title, a campaign's name, a job's error and an import's warning", async ({
  page,
  api,
}) => {
  const service = new Service({
    jobs: [
      jobOf(23, "ingest", "failed", { report_id: 70, error: `network: ${MARKUP}` }),
      jobOf(22, "brief_draft", "failed", { campaign_id: 3, error: MARKUP }),
      jobOf(21, "attack_import", "succeeded", {
        attack_version: "19.1",
        import_summary: { ...SUM_402, warnings_total: 1, warnings: [`alias '${MARKUP}' not added`] },
      }),
    ],
    reports: { 70: { title: `Title ${MARKUP}`, state: "failed" } },
    campaigns: [{ ...new Service().campaigns[0]!, id: 3, name: `Campaign ${MARKUP}` }],
  });
  await open(page, api, { service });
  await expect(row(page, 23).locator("span > span").nth(2)).toHaveText(`Title ${MARKUP}`);
  await expect(row(page, 22).locator("span > span").nth(2)).toHaveText(`Campaign ${MARKUP}`);
  await expect(part(page, "jb-rep").locator("a")).toHaveText(`Title ${MARKUP}`);
  await expect(part(page, "jb-err").locator("> *")).toHaveText([
    "Why it failed",
    "network",
    MARKUP,
    "It was retried automatically until its attempts ran out.",
  ]);
  await row(page, 22).click();
  await expect(part(page, "jb-err").locator("> *")).toHaveText(["Why it failed", MARKUP]);
  expect(await factsOf(page, "jb-time")).toContain(
    `Campaign|Campaign ${MARKUP}|the campaign the brief is drafted for`,
  );
  await row(page, 21).click();
  await expect(part(page, "jb-sum").locator("li")).toHaveText([`alias '${MARKUP}' not added`]);
  // No element was made from any of it.
  await expect(page.locator("main img")).toHaveCount(0);
  await expect(page.locator("main strong")).toHaveCount(0);
  await expect(page.locator('main a[href^="javascript"]')).toHaveCount(0);
});
