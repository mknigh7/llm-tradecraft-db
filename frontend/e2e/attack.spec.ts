// ATT&CK releases (the canvas's AttackReleases artboard): what the page
// reads and shows, the three states of the mappings and the empty state,
// how a remap that is under way is followed and when it is over, the links,
// the roles and untrusted text. The writes are in attack.writes.spec.ts.
import {
  answerAttack,
  DRAWN,
  release,
  releases,
  Service,
  TO_CHECK,
  type Mappings,
} from "./data/attack";
import { answerJobs, job as jobOf, JOBS, SUM_402 } from "./data/jobList";
import { OPERATOR, READER, SUBMITTER } from "./data/keys";
import { answerReport, report as reportDetail } from "./data/report";
import { answerReports, report } from "./data/reports";
import { expect, held, keyDialog, setVisible, signIn, test } from "./fixtures";
import {
  ADDRESS,
  behind,
  broken,
  cells,
  checkReads,
  checkRows,
  clock,
  currentPart,
  down,
  enterKey,
  forbidden,
  how,
  importButton,
  jobReads,
  keyAsked,
  limited,
  listLabel,
  listPart,
  makeButton,
  mappings,
  MARKUP,
  notices,
  open,
  remapButton,
  remapNotice,
  remapReads,
  row,
  rows,
  SOON,
  title,
  toCheck,
  told,
  top,
  unauthenticated,
  until,
  versionReads,
  writes,
} from "./support/attackPage";

const FORWARD =
  "A remap carries them over to 20.1 without a model: unchanged techniques stay, revoked ones are replaced by their successor, and anything unclear is marked for a check.";
const NOTHING =
  "Nothing to remap. After another release is made current, the reports still mapped against this one are listed here.";
const UNDER_WAY =
  "A remap is under way: remap jobs are queued or running. Each report moves to the current release when its job succeeds.Open Jobs";
const OVER = "The remap is over: no remap job is queued or running.Open Jobs";

test("the address opens the page as drawn, and asks for each thing once", async ({ page, api }) => {
  await open(page, api);
  await expect(title(page)).toHaveText("ATT&CK releases");
  await expect(top(page).locator("p")).toHaveText(
    "The Enterprise ATT&CK releases stored here. Techniques are kept per release, and every mapping records the release it was made against. Times are UTC.",
  );
  await expect(importButton(page)).toHaveText("Import a release");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    "Current release",
    "Mappings on other releases",
    "Imported releases · 4",
    "What an import does",
  ]);
  await expect(currentPart(page).locator("p")).toHaveText([
    "ATT&CK 18.1",
    "New technique mappings are made against this release, and technique filters in search are read against it. Mappings already made keep the release they were made with until they are remapped or mapping is run again.",
  ]);
  await expect(behind(page)).toHaveText(["All 214 mapped reports are on ATT&CK 18.1.", NOTHING]);
  await expect(remapButton(page)).toHaveCount(0);
  await expect(remapNotice(page)).toHaveCount(0);
  await expect(toCheck(page)).toHaveCount(0);

  await expect(rows(page).locator("h3")).toHaveText(["20.1", "19.1", "18.1", "16.1"]);
  for (const version of ["20.1", "19.1", "18.1", "16.1"]) {
    const [released, techniques, imported, job, warnings, detection] = DRAWN[version]!;
    expect(await cells(page, version)).toEqual([
      released,
      techniques,
      version === "18.1" ? "214" : "0",
      imported,
      job,
      warnings,
      detection,
    ]);
    await expect(row(page, version).locator("dt")).toHaveText([
      "Released",
      "Techniques",
      "Reports mapped",
      "Imported",
      "Import job",
      "Import warnings",
      "Detection text and data sources",
    ]);
  }
  // The current release is marked and cannot be made current; the others can.
  await expect(row(page, "18.1").locator("h3 + span")).toHaveText("current");
  await expect(row(page, "18.1").locator("> div").last()).toHaveText("In use for new mappings");
  await expect(makeButton(page, "18.1")).toHaveCount(0);
  for (const version of ["20.1", "19.1", "16.1"]) {
    await expect(makeButton(page, version)).toHaveCount(1);
    await expect(row(page, version).locator("h3 + span")).toHaveCount(0);
  }
  // The import job and its warnings link to that job.
  await expect(row(page, "20.1").locator("a")).toHaveText(["#402", "4 warnings"]);
  for (const link of await row(page, "20.1").locator("a").all()) {
    await expect(link).toHaveAttribute("href", "/app/jobs?job=402");
  }
  for (const link of await row(page, "19.1").locator("a").all()) {
    await expect(link).toHaveAttribute("href", "/app/jobs?job=403");
  }
  await expect(row(page, "18.1").locator("a")).toHaveCount(0);
  await expect(listPart(page).locator("> p")).toHaveText(
    "Not loaded: from ATT&CK 18 on, detection text and data sources are separate detection strategy objects, which are not imported. Technique lookups against those releases return neither.",
  );
  await expect(how(page)).toHaveText([
    "A release is imported once. Its techniques are not changed afterwards.",
    "Actors, tools and malware on the Entities page are seeded from the newest release imported. An older release imported later adds techniques only.",
    "Only Enterprise ATT&CK is accepted. ICS and Mobile are refused.",
    "Importing from a local file is done with the admin command, llm-tradecraft-admin attack import --file.",
  ]);

  // What was asked for.
  expect(versionReads(api)).toHaveLength(1);
  expect(versionReads(api)[0]!.query).toEqual({});
  expect(jobReads(api).map((call) => call.path).sort()).toEqual(["/jobs/402", "/jobs/403"]);
  expect(remapReads(api).map((call) => call.query)).toEqual(
    expect.arrayContaining([
      { kind: ["attack_remap"], state: ["queued"], limit: ["1"] },
      { kind: ["attack_remap"], state: ["running"], limit: ["1"] },
    ]),
  );
  expect(remapReads(api)).toHaveLength(2);
  expect(checkReads(api).map((call) => call.query)).toEqual([{ needs_review: ["true"], limit: ["50"] }]);
  expect(writes(api)).toEqual([]);
});

const STATES: [Mappings, string, string[], boolean][] = [
  ["all on 18.1", "18.1", ["All 214 mapped reports are on ATT&CK 18.1.", NOTHING], false],
  ["18.1 is behind 20.1", "20.1", ["214 reports have mappings made against ATT&CK 18.1.", FORWARD], true],
  ["remapped to 20.1", "20.1", ["All 214 mapped reports are on ATT&CK 20.1.", NOTHING], false],
];

for (const [mode, current, words, offered] of STATES) {
  test(`the three states of the mappings: '${mode}'`, async ({ page, api }) => {
    await open(page, api, { service: new Service({ mode }) });
    await expect(currentPart(page).locator("p").first()).toHaveText(`ATT&CK ${current}`);
    await expect(behind(page)).toHaveText(words);
    await expect(remapButton(page)).toHaveText(offered ? ["Remap to 20.1"] : []);
    await expect(row(page, current).locator("h3 + span")).toHaveText("current");
    await expect(rows(page).locator("h3 + span")).toHaveCount(1);
    const on = mode === "remapped to 20.1" ? "20.1" : "18.1";
    for (const version of ["20.1", "19.1", "18.1", "16.1"]) {
      expect((await cells(page, version))[2]).toBe(version === on ? "214" : "0");
    }
    if (mode !== "remapped to 20.1") {
      await expect(toCheck(page)).toHaveCount(0);
      return;
    }
    // After the remap: the reports whose mappings it marked.
    await expect(toCheck(page)).toHaveText("Reports with mappings to check · 9");
    await expect(mappings(page).locator("h3 + p")).toHaveText(
      "The remap could not carry these mappings over cleanly, so it marked them. A report leaves this list when its marked mappings are marked as checked on the report page, or when technique mapping is re-run on it.",
    );
    await expect(checkRows(page)).toHaveCount(9);
    await expect(checkRows(page).first()).toHaveText(
      "Supply chain implant in build pipelinesSample Publisher Five · published 2026-10-22",
    );
    await expect(checkRows(page).first().locator("a")).toHaveAttribute("href", "/app/reports/214");
    // A report with neither a publisher nor a date has its title alone.
    await expect(checkRows(page).last()).toHaveText("Untitled advisory");
    await expect(mappings(page).locator("h3 ~ p").last()).toHaveText("Showing 9 of 9 reports");
  });
}

test("mappings on several releases: older ones can be remapped, newer ones cannot, and a remap only goes forward", async ({
  page,
  api,
}) => {
  const list = releases("18.1 is behind 20.1");
  list[3]!.reports = 3;
  const service = new Service({ releases: list });
  await open(page, api, { service });
  await expect(behind(page)).toHaveText([
    "214 reports have mappings made against ATT&CK 18.1, 3 against ATT&CK 16.1.",
    FORWARD,
  ]);
  await expect(remapButton(page)).toHaveText("Remap to 20.1");

  // The current release is older than the one reports are mapped against.
  service.makeCurrent("16.1");
  service.releases[3]!.reports = 0;
  service.releases[2]!.reports = 1;
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(behind(page)).toHaveText([
    "1 report has mappings made against ATT&CK 18.1.",
    "ATT&CK 18.1 is newer than the current release, and a remap only goes forward. To map a report against 16.1, re-run technique mapping on that report.",
  ]);
  await expect(remapButton(page)).toHaveCount(0);

  // Both: a release behind the current one, and one ahead of it.
  service.makeCurrent("19.1");
  service.releases[0]!.reports = 2;
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(behind(page)).toHaveText([
    "2 reports have mappings made against ATT&CK 20.1, 1 against ATT&CK 18.1.",
    "A remap carries them over to 19.1 without a model: unchanged techniques stay, revoked ones are replaced by their successor, and anything unclear is marked for a check. ATT&CK 20.1 is newer than the current release, and a remap only goes forward. To map a report against 19.1, re-run technique mapping on that report.",
  ]);
  await expect(remapButton(page)).toHaveText("Remap to 19.1");

  // No report is mapped at all; one alone.
  for (const one of service.releases) one.reports = 0;
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(behind(page).first()).toHaveText("No report has technique mappings yet.");
  service.releases[1]!.reports = 1;
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(behind(page).first()).toHaveText("The 1 mapped report is on ATT&CK 19.1.");
});

test("no release: the empty state, with nothing to remap and nothing current", async ({ page, api }) => {
  await open(page, api, { service: new Service({ releases: [], jobs: [] }) });
  await expect(currentPart(page).locator("p")).toHaveText([
    "None yet",
    "Technique mapping has no release to map against until one is imported. The first release imported becomes the current one.",
  ]);
  await expect(mappings(page)).toHaveCount(0);
  await expect(listLabel(page)).toHaveText("Imported releases");
  await expect(rows(page)).toHaveCount(0);
  await expect(listPart(page).locator("> div p")).toHaveText("No ATT&CK release is imported.");
  await expect(listPart(page).locator("> div button")).toHaveText("Import a release");
  await expect(listPart(page).locator("> p")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    "Current release",
    "Imported releases",
    "What an import does",
  ]);
  // No import job is asked for.
  expect(jobReads(api)).toHaveLength(0);
});

test("a release with no date, one whose import job is gone, one whose job kept no summary, and one with no warning", async ({
  page,
  api,
}) => {
  const service = new Service({
    releases: [
      release("21.0", { released_on: null, import_job_id: 500, is_current: true, techniques: 1234 }),
      release("17.1", { import_job_id: 501 }),
      release("15.1", { import_job_id: 502 }),
    ],
    jobs: [
      jobOf(501, "attack_import", "succeeded", { attack_version: "17.1", import_summary: null }),
      jobOf(502, "attack_import", "succeeded", {
        attack_version: "15.1",
        import_summary: { ...SUM_402, warnings_total: 0, warnings: [] },
      }),
    ],
  });
  await open(page, api, { service });
  expect(await cells(page, "21.0")).toEqual([
    "unknown",
    "1,234",
    "0",
    "2026-11-10 16:42",
    "#500",
    "not kept: no import job",
    "Not loaded",
  ]);
  expect((await cells(page, "17.1")).slice(4)).toEqual(["#501", "not kept", "Loaded"]);
  expect((await cells(page, "15.1")).slice(4)).toEqual(["#502", "none", "Loaded"]);
  // The job that is gone is not a failure of the page.
  await expect(notices(page)).toHaveCount(0);
  expect(jobReads(api).map((call) => call.path).sort()).toEqual(["/jobs/500", "/jobs/501", "/jobs/502"]);
});

test("loading; releases that cannot be read are the whole page and are tried again on the waits; a later failure is the notice, and the wait the service asks for is kept", async ({
  page,
  api,
}) => {
  await clock(page, true);
  await signIn(page, api);
  const service = answerAttack(api);
  const gate = held<void>();
  let answer: "down" | "ok" | "limited" = "down";
  api.answer("get", "/attack/versions", async () => {
    await gate.promise;
    return answer === "down" ? down() : answer === "limited" ? limited(120) : service.releases;
  });
  await page.goto(ADDRESS);
  await expect(page.locator("main [role=status]")).toHaveText("Loading…");
  await expect(page.locator("main h1")).toHaveCount(0);
  await expect.poll(() => versionReads(api).length).toBe(1);
  // The import jobs wait for the releases: they say which jobs there are.
  expect(jobReads(api)).toHaveLength(0);
  gate.release();
  await expect(page.locator("main h1")).toHaveText("The page could not be loaded");
  await expect(page.locator("main h1 + p")).toHaveText(
    "The service is not available. Nothing was changed. The page tries again in 5 seconds.",
  );
  answer = "ok";
  await until(page, () => expect(versionReads(api)).toHaveLength(2));
  await expect(title(page)).toHaveText("ATT&CK releases");
  await expect(rows(page)).toHaveCount(4);

  answer = "limited";
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notices(page)).toHaveText([
    /^Too many requests\. .*The page tries again in 1\d\d seconds\. What you see may be out of date\.Try again now$/,
  ]);
  await expect(rows(page)).toHaveCount(4);
  const asked = versionReads(api).length;
  // Neither the tab seen again nor a minute and a half cuts the wait short.
  await page.clock.runFor(60_000);
  await setVisible(page, false);
  await setVisible(page, true);
  await page.clock.runFor(30_000);
  expect(versionReads(api)).toHaveLength(asked);
  answer = "ok";
  await notices(page).getByRole("button", { name: "Try again now" }).click();
  await expect(notices(page)).toHaveCount(0);
  expect(writes(api)).toEqual([]);
});

test("the other reads: each failure is a notice over the page, which stays as it is", async ({
  page,
  api,
}) => {
  await clock(page, true);
  await signIn(page, api);
  const service = answerAttack(api, new Service({ mode: "remapped to 20.1" }));
  api.answer("get", "/jobs/{job_id}", () => broken());
  api.answer("get", "/reports", () => down());
  api.answer("get", "/jobs", () => down());
  await page.goto(ADDRESS);
  await expect(title(page)).toHaveText("ATT&CK releases");
  await expect(rows(page)).toHaveCount(4);
  await expect(notices(page)).toHaveCount(3);
  await expect(notices(page).filter({ hasText: "The service could not answer." })).toHaveCount(1);
  await expect(notices(page).filter({ hasText: "The service is not available." })).toHaveCount(2);
  // What they would have said is left out, not invented.
  expect((await cells(page, "20.1"))[5]).toBe("");
  await expect(toCheck(page)).toHaveCount(0);
  answerAttack(api, service);
  await until(page, () => expect(notices(page)).toHaveCount(0, SOON));
  expect((await cells(page, "20.1"))[5]).toBe("4 warnings");
  await expect(toCheck(page)).toHaveText("Reports with mappings to check · 9");
});

test("the page does not poll while nothing is under way; seen again, it reads everything again", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  await expect(rows(page)).toHaveCount(4);
  await expect.poll(() => jobReads(api).length).toBe(2);
  const asked = api.log().length;
  await page.clock.runFor(120_000);
  expect(api.log()).toHaveLength(asked);
  await setVisible(page, false);
  await page.clock.runFor(60_000);
  await setVisible(page, true);
  await expect.poll(() => versionReads(api).length).toBe(2);
  await expect.poll(() => remapReads(api).length).toBe(4);
  await expect.poll(() => checkReads(api).length).toBe(2);
});

test("a remap that is under way when the page opens is followed every 5 seconds; it is over when no remap job is queued or running in two rounds, and the releases are read again", async ({
  page,
  api,
}) => {
  const service = new Service({ mode: "18.1 is behind 20.1" });
  service.eligible = [11, 12];
  service.remap();
  await open(page, api, { timed: true, service });
  await expect(remapNotice(page)).toHaveText(UNDER_WAY);
  await expect(remapNotice(page).locator("a")).toHaveAttribute("href", "/app/jobs");
  // The remap is not offered again while it is under way.
  await expect(remapButton(page)).toHaveCount(0);
  expect(remapReads(api)).toHaveLength(2);
  // Asked again every 5 seconds, both at once.
  await until(page, () => expect(remapReads(api)).toHaveLength(4));
  await page.clock.runFor(3000);
  expect(remapReads(api)).toHaveLength(4);
  await until(page, () => expect(remapReads(api)).toHaveLength(6));
  // The releases are not asked for meanwhile.
  expect(versionReads(api)).toHaveLength(1);

  // One job is taken by a worker: still under way.
  const [first, second] = service.remapJobs();
  service.change(first!.id, { state: "running" });
  await until(page, () => expect(remapReads(api)).toHaveLength(8));
  await expect(remapNotice(page)).toHaveText(UNDER_WAY);

  // Both have ended. One round with nothing is not yet the end.
  service.finishRemap();
  expect(second).toBeDefined();
  await until(page, () => expect(remapReads(api)).toHaveLength(10));
  await expect(remapNotice(page)).toHaveText(UNDER_WAY);
  expect(versionReads(api)).toHaveLength(1);
  // The second round with nothing is: the releases and the reports to check are read again.
  await until(page, () => expect(remapReads(api)).toHaveLength(12));
  await expect(remapNotice(page)).toHaveText(OVER);
  await expect.poll(() => versionReads(api).length).toBe(2);
  await expect.poll(() => checkReads(api).length).toBe(2);
  await expect(behind(page).first()).toHaveText("All 214 mapped reports are on ATT&CK 20.1.");
  expect((await cells(page, "20.1"))[2]).toBe("214");
  // It is no longer followed.
  await page.clock.runFor(60_000);
  expect(remapReads(api)).toHaveLength(12);
  expect(writes(api)).toEqual([]);
});

for (const late of ["queued", "running"] as const) {
  test(`is the remap over: the answer for the ${late} jobs arrives last, and the remap is under way while either has a job`, async ({
    page,
    api,
  }) => {
    const service = new Service({ mode: "18.1 is behind 20.1" });
    service.eligible = [11];
    service.remap();
    const only = service.remapJobs()[0]!;
    // The one job is in the state whose answer is held back.
    service.change(only.id, { state: late });
    await clock(page, true);
    await signIn(page, api);
    answerAttack(api, service);
    let gate = held<void>();
    api.answer("get", "/jobs", async (call) => {
      if (call.query["state"]?.[0] === late) await gate.promise;
      return service.list(call.query);
    });
    await page.goto(ADDRESS);
    await expect(title(page)).toHaveText("ATT&CK releases");
    // The other state has answered, with no job: nothing is said yet.
    await expect.poll(() => remapReads(api).length).toBe(2);
    await expect(remapNotice(page)).toHaveCount(0);
    await expect(remapButton(page)).toHaveText("Remap to 20.1");
    gate.release();
    await expect(remapNotice(page)).toHaveText(UNDER_WAY);
    await expect(remapButton(page)).toHaveCount(0);

    // The job ends while a round is held: the round that is answered
    // last still decides with both answers, and one empty round is not the end.
    gate = held<void>();
    await until(page, () => expect(remapReads(api)).toHaveLength(4));
    service.finishRemap();
    await page.clock.runFor(20_000);
    // Never two rounds at once: the next waits for this one.
    expect(remapReads(api)).toHaveLength(4);
    await expect(remapNotice(page)).toHaveText(UNDER_WAY);
    const second = gate;
    gate = held<void>();
    second.release();
    await until(page, () => expect(remapReads(api)).toHaveLength(6));
    await expect(remapNotice(page)).toHaveText(UNDER_WAY);
    expect(versionReads(api)).toHaveLength(1);
    // The second round with nothing, whichever of its answers is last.
    gate.release();
    await until(page, () => expect(remapNotice(page)).toHaveText(OVER, SOON));
    expect(remapReads(api)).toHaveLength(6);
    await expect.poll(() => versionReads(api).length).toBe(2);
  });
}

test("is the remap over: a job that moves between the two states and is missed by one round does not end the remap", async ({
  page,
  api,
}) => {
  const service = new Service({ mode: "18.1 is behind 20.1" });
  service.eligible = [11];
  service.remap();
  const only = service.remapJobs()[0]!;
  await open(page, api, { timed: true, service });
  await expect(remapNotice(page)).toHaveText(UNDER_WAY);
  // A round in which the job is seen in neither state: it was queued when
  // the running jobs were read, and running when the queued ones were.
  let missed = true;
  api.answer("get", "/jobs", (call) => (missed ? [] : service.list(call.query)));
  await until(page, () => expect(remapReads(api)).toHaveLength(4));
  await expect(remapNotice(page)).toHaveText(UNDER_WAY);
  missed = false;
  service.change(only.id, { state: "running" });
  await until(page, () => expect(remapReads(api)).toHaveLength(6));
  await until(page, () => expect(remapReads(api)).toHaveLength(8));
  // Still under way, and the releases were not read again.
  await expect(remapNotice(page)).toHaveText(UNDER_WAY);
  expect(versionReads(api)).toHaveLength(1);
});

test("a remap that ends while the releases wait to be read again: the wait is kept, and that try reads what the remap changed", async ({
  page,
  api,
}) => {
  const service = new Service({ mode: "18.1 is behind 20.1" });
  service.eligible = [11];
  service.remap();
  await open(page, api, { timed: true, service });
  await expect(remapNotice(page)).toHaveText(UNDER_WAY);
  // The service asks the page to wait 40 seconds for the releases.
  api.answer("get", "/attack/versions", () => limited(40));
  await setVisible(page, false);
  await setVisible(page, true);
  await expect(notices(page)).toHaveText([/^Too many requests\./]);
  const asked = versionReads(api).length;
  // The remap ends within the wait.
  service.finishRemap();
  api.answer("get", "/attack/versions", () => service.releases);
  await until(page, () => expect(remapNotice(page)).toHaveText(OVER, SOON));
  // The reports to check are read again at once; the releases keep their wait.
  await expect.poll(() => checkReads(api).length).toBe(3);
  expect(versionReads(api)).toHaveLength(asked);
  await expect(behind(page).first()).toHaveText("214 reports have mappings made against ATT&CK 18.1.");
  // When the wait is over they are read, as they are after the remap.
  await until(page, () => expect(versionReads(api)).toHaveLength(asked + 1));
  await expect(behind(page).first()).toHaveText("All 214 mapped reports are on ATT&CK 20.1.");
  await expect(notices(page)).toHaveCount(0);
});

test("the links out: an import job opens that job on Jobs, a report to check its report, and 'Open Jobs' the list", async ({
  page,
  api,
}) => {
  const service = new Service({ mode: "remapped to 20.1" });
  service.eligible = [11];
  service.remap();
  await open(page, api, { service });
  answerJobs(api);
  await row(page, "20.1").locator("a", { hasText: "4 warnings" }).click();
  await expect(page).toHaveURL(/\/app\/jobs\?job=402$/);
  await expect(page.locator("main article h2")).toHaveText("Job #402 · ATT&CK import");
  await expect(page.locator('main article section[aria-labelledby="jb-sum"] li')).toHaveCount(4);
  // And back, by the link on Jobs.
  answerAttack(api, service);
  await page.locator('main section[aria-label="Jobs"] > a').click();
  await expect(page).toHaveURL(/\/app\/attack$/);
  await expect(rows(page)).toHaveCount(4);

  answerJobs(api);
  await remapNotice(page).locator("a").click();
  await expect(page).toHaveURL(/\/app\/jobs\?job=431$/);
  await page.goBack();
  answerAttack(api, service);
  await expect(rows(page)).toHaveCount(4);

  answerReport(api, { report: reportDetail({ id: 214 }) });
  await checkRows(page).first().locator("a").click();
  await expect(page).toHaveURL(/\/app\/reports\/214$/);
  // The navigation leads here.
  answerAttack(api, service);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "ATT&CK releases" }).click();
  await expect(title(page)).toHaveText("ATT&CK releases");
  expect(JOBS.some((one) => one.id === 402)).toBe(true);
});

test("leaving the page gives up what it was reading, and nothing is asked afterwards", async ({
  page,
  api,
}) => {
  const service = new Service({ mode: "18.1 is behind 20.1" });
  service.eligible = [11];
  service.remap();
  await clock(page, true);
  await signIn(page, api);
  answerAttack(api, service);
  answerReports(api);
  const gate = held<void>();
  api.answer("get", "/attack/versions", async () => {
    await gate.promise;
    return service.releases;
  });
  await page.goto(ADDRESS);
  await expect.poll(() => versionReads(api).length).toBe(1);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Reports" }).click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect.poll(() => versionReads(api)[0]!.aborted).toBe(true);
  gate.release();
  const asked = remapReads(api).length;
  await page.clock.runFor(60_000);
  // The remap is no longer followed, and the releases were asked for once
  // (Reports asks for them itself).
  expect(remapReads(api)).toHaveLength(asked);
  expect(jobReads(api)).toHaveLength(0);
});

for (const who of [READER, SUBMITTER]) {
  test(`a ${who.role} cannot reach ATT&CK releases and is shown why; nothing is asked of the service`, async ({
    page,
    api,
  }) => {
    await signIn(page, api, who);
    await page.goto(ADDRESS);
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toHaveText("This key cannot open ATT&CK releases");
    await expect(main.getByRole("paragraph")).toHaveText(
      `ATT&CK releases are for operator keys. The key in use is a ${who.role} key.`,
    );
    await expect(main.getByRole("link")).toHaveText(["All reports", "Use a different key"]);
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

test("the key lost while the page is shown: the key dialog over the page, and a new key reads everything again; under a lesser key nothing that writes is offered", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true, service: new Service({ mode: "18.1 is behind 20.1" }) });
  await expect(remapButton(page)).toHaveText("Remap to 20.1");
  api.answer("get", "/attack/versions", unauthenticated);
  await setVisible(page, false);
  await setVisible(page, true);
  await keyAsked(page);
  await expect(keyDialog(page)).toBeVisible();
  // What was read stays under it; nothing that writes is offered.
  await expect(page.locator("main article")).toHaveCount(4);
  await expect(page.locator("main button")).toHaveCount(0);
  answerAttack(api, service);
  const asked = versionReads(api).length;
  await enterKey(page, "another-operator-key", OPERATOR);
  await expect.poll(() => versionReads(api).length).toBe(asked + 1);
  expect(versionReads(api).at(-1)!.key).toBe("another-operator-key");
  await expect(importButton(page)).toHaveText("Import a release");
  await expect(remapButton(page)).toHaveText("Remap to 20.1");

  // Lost again; a reader's key may read the releases, and no more.
  api.answer("get", "/attack/versions", unauthenticated);
  await setVisible(page, false);
  await setVisible(page, true);
  await keyAsked(page);
  answerAttack(api, service);
  api.answer("get", "/jobs", forbidden);
  api.answer("get", "/jobs/{job_id}", forbidden);
  api.answer("get", "/keys/current", READER);
  await enterKey(page, "a-reader-key", READER);
  await expect(rows(page)).toHaveCount(4);
  await expect(page.locator("main button")).toHaveCount(0);
  await expect(behind(page).first()).toHaveText("214 reports have mappings made against ATT&CK 18.1.");
  expect(writes(api)).toEqual([]);
});

test("untrusted text shows as text: a report's title and publisher, and a release's version", async ({
  page,
  api,
}) => {
  const service = new Service({
    releases: [release("20.1", { is_current: true, reports: 3 }), release(MARKUP, { reports: 1 })],
    jobs: [],
    toCheck: [report(9, { title: `Title ${MARKUP}`, publisher: `Publisher ${MARKUP}`, published_on: "2026-08-02" })],
  });
  await open(page, api, { service });
  await expect(checkRows(page)).toHaveText([`Title ${MARKUP}Publisher ${MARKUP} · published 2026-08-02`]);
  await expect(rows(page).locator("h3")).toHaveText(["20.1", MARKUP]);
  await expect(told(page)).toHaveCount(0);
  await expect(page.locator("main img")).toHaveCount(0);
  await expect(page.locator("main strong")).toHaveCount(0);
  await expect(page.locator('main a[href^="javascript"]')).toHaveCount(0);
  expect(TO_CHECK).toHaveLength(9);
});
