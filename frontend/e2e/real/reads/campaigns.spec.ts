// Campaigns and a campaign's page against the service itself, on the seeded
// test database: what the pages show is compared with the service's own
// answers and with what was seeded, with a key of each role. Nothing is
// written here; the writes are in e2e/real/writes/campaign-*.spec.ts.
import {
  ADVICE,
  available,
  briefMade,
  briefsWords,
  briefWhen,
  errorParts,
  linesWords,
  linkCounts,
  linkedLine,
  newestPeriodFirst,
  objectiveOf,
  periodOf,
  reportMeta,
  reportTitle,
  sourceCount,
  techniqueChips,
  unlinked,
} from "../../../src/campaigns/words";
import { expect, test } from "../../fixtures";
import {
  behaviors,
  briefsSection,
  button,
  cards,
  dialog,
  filter,
  filters,
  head,
  linkedSection,
  main,
  names,
  newButton,
  picks,
  rows,
  stats,
  supersededNotice,
  title,
  versions,
} from "../../support/campaignPage";
import {
  briefsOf,
  campaignOf,
  evidenceOf,
  listOf,
  openCampaign,
  openCampaigns,
  ROLES,
  seeded,
  writesOf,
  type Row,
} from "../campaigns";
import { openReport } from "../report";
import { ask, fromPage, withKey } from "../stack";

const count = (status: string | null, list: { status: string }[]) =>
  status === null ? list.length : list.filter((one) => one.status === status).length;

for (const role of ROLES) {
  test(`a ${role} sees the campaigns as the service lists them, newest period first`, async ({
    page,
  }) => {
    const sent = writesOf(page);
    await openCampaigns(page, role);
    const list = await listOf(page, role);
    const { campaigns } = seeded();
    expect(list.map((one) => one.name).sort()).toEqual(
      Object.values(campaigns)
        .map((one) => one.name)
        .sort(),
    );
    const shown = newestPeriodFirst(list);
    await expect(names(page)).toHaveText(shown.map((one) => one.name));
    for (const [index, campaign] of shown.entries()) {
      await expect(rows(page).nth(index).locator("td")).toHaveText([
        `${campaign.name}${objectiveOf(campaign)}`,
        `${campaign.period_start}to ${campaign.period_end}`,
        campaign.status,
        String(campaign.reports),
        String(campaign.behaviors),
        briefsWords(campaign.briefs),
      ]);
      await expect(names(page).nth(index)).toHaveAttribute("href", `/app/campaigns/${campaign.id}`);
    }
    // The seed has a campaign with no objective, and one with briefs.
    expect(shown.some((one) => one.objective === null)).toBe(true);
    expect(shown.some((one) => one.briefs > 0)).toBe(true);
    await expect(filters(page)).toHaveText(
      [null, "planned", "active", "completed", "cancelled"].map(
        (status) =>
          `${status === null ? "All" : status[0]!.toUpperCase() + status.slice(1)}${count(status, list)}`,
      ),
    );
    // "New campaign" is the operator's.
    await expect(newButton(page)).toHaveCount(role === "operator" ? 1 : 0);

    // The filter is the page's own: it asks the service nothing.
    await filter(page, "Completed").click();
    await expect(names(page)).toHaveText(
      shown.filter((one) => one.status === "completed").map((one) => one.name),
    );
    await filter(page, "Cancelled").click();
    await expect(page.locator("main table + p")).toHaveText("No campaigns have this status.");
    expect(sent).toEqual([]);
  });

  test(`a ${role} sees the seeded campaign as the service has it: its links, its superseded link, its versions and its failed draft`, async ({
    page,
  }) => {
    const { campaigns } = seeded();
    const spring = campaigns.spring;
    const sent = writesOf(page);
    const campaign = await openCampaign(page, role, spring.id);
    const briefs = await briefsOf(page, spring.id, role);

    await expect(title(page)).toHaveText(spring.name);
    await expect(head(page).locator("h1 + span")).toHaveText(campaign.status);
    await expect(head(page)).toContainText(periodOf(campaign));
    await expect(head(page).locator("p")).toHaveText(`Objective · ${campaign.objective}`);

    // The numbers are counted from the service's answer.
    const counts = linkCounts(campaign.linked);
    expect(campaign.linked.map((entry) => entry.report.id).sort()).toEqual([...spring.reports!].sort());
    expect(counts.superseded).toBe(1);
    await expect(stats(page)).toHaveText([
      `Linked reports${counts.reports}`,
      `Linked behaviors${counts.behaviors}`,
      `Superseded links${counts.superseded}`,
      `Brief versions${briefs.length} + 1 draft failed`,
    ]);
    await expect(supersededNotice(page)).toContainText("1 linked behavior is superseded.");

    // Each linked report, newest first, with its behaviors: current ones first.
    await expect(cards(page).locator("a")).toHaveText(
      campaign.linked.map((entry) => reportTitle(entry.report)),
    );
    for (const [index, entry] of campaign.linked.entries()) {
      const card = cards(page).nth(index);
      await expect(card.locator("a")).toHaveAttribute("href", `/app/reports/${entry.report.id}`);
      await expect(card.locator("a ~ div")).toHaveText([reportMeta(entry.report), linkedLine(entry)]);
      await expect(behaviors(card)).toHaveCount(entry.behaviors.length);
      for (const [at, behavior] of entry.behaviors.entries()) {
        const row = behaviors(card).nth(at);
        await expect(row.locator("> div").first()).toHaveText(
          [
            behavior.statement,
            ...techniqueChips(behavior),
            linesWords(behavior.sources),
            behavior.superseded ? "superseded" : "",
          ].join(""),
        );
      }
    }
    const old = campaign.linked.flatMap((entry) => entry.behaviors).find((one) => one.superseded)!;
    expect(old.id).toBe(spring.superseded_behavior_id);

    // The versions the service lists, newest first, each a link to its brief.
    expect(briefs.map((one) => one.id).sort()).toEqual([...spring.briefs!].sort());
    const failed = campaign.latest_draft_job!;
    expect(failed).toMatchObject({ id: spring.latest_draft_job!.id, state: "failed", kind: "brief_draft" });
    const { code, reason } = errorParts(failed.error);
    expect(code).toBe(spring.latest_draft_job!.code);
    const next = Math.max(...briefs.map((one) => one.version)) + 1;
    await expect(versions(page).nth(0)).toContainText(
      `Version ${next}draft failedJob #${failed.id} failed${code}${reason}${ADVICE[code!]}`,
    );
    for (const [index, brief] of briefs.entries()) {
      const row = versions(page).nth(index + 1);
      await expect(row).toHaveText(
        `Version ${brief.version}${index === 0 ? "latest" : "earlier"}${briefWhen(brief)}${briefMade(brief)}Open brief`,
      );
      await expect(row.locator("a")).toHaveAttribute("href", `/app/briefs/${brief.id}`);
    }

    // What writes is the operator's; so are the failed job's two controls.
    const writing = [
      "Edit campaign",
      "Link a report",
      "Choose replacement",
      "Unlink",
      "Link more behaviors",
      "Unlink report and its behaviors",
      "Draft a brief",
      "Retry the job",
    ];
    for (const name of writing) {
      const found = await button(main(page), name).count();
      expect(found > 0, `${name} for a ${role}`).toBe(role === "operator");
    }
    await expect(versions(page).nth(0).locator("a")).toHaveCount(role === "operator" ? 1 : 0);
    if (role === "operator") {
      await expect(versions(page).nth(0).locator("a")).toHaveAttribute(
        "href",
        `/app/jobs?job=${failed.id}`,
      );
      await expect(button(briefsSection(page), "Draft a brief")).toHaveAttribute(
        "aria-disabled",
        "false",
      );
    }
    // The filter of the superseded links is for everyone.
    await supersededNotice(page).locator("button").click();
    await expect(cards(page)).toHaveCount(1);
    await expect(behaviors(cards(page).first())).toHaveCount(1);
    await expect(behaviors(cards(page).first())).toContainText(old.statement);
    expect(sent).toEqual([]);
  });
}

test("the other two seeded campaigns: one whose draft the model declined, and one with nothing linked and no objective", async ({
  page,
}) => {
  const { campaigns } = seeded();
  const tabletop = await openCampaign(page, "reader", campaigns.tabletop.id);
  const job = tabletop.latest_draft_job!;
  expect(job.error).toBe("model_refused: The model declined to answer.");
  await expect(versions(page)).toHaveText([
    `Version 1draft failedJob #${job.id} failedmodel_refusedThe model declined to answer.${ADVICE["model_refused"]}`,
  ]);
  await expect(stats(page).nth(3)).toHaveText("Brief versions0 + 1 draft failed");
  await expect(supersededNotice(page)).toHaveCount(0);
  await expect(head(page).locator("h1 + span")).toHaveText("completed");

  const empty = await openCampaign(page, "submitter", campaigns.empty.id);
  expect(empty.objective).toBeNull();
  await expect(head(page).locator("p")).toHaveText("No objective written yet.");
  await expect(stats(page)).toHaveText([
    "Linked reports0",
    "Linked behaviors0",
    "Superseded links0",
    "Brief versions0",
  ]);
  await expect(linkedSection(page).locator("> p")).toHaveText("No report is linked yet.");
  await expect(briefsSection(page).locator("> div:nth-of-type(2)")).toHaveText(
    "No brief has been drafted yet.",
  );
});

test("a campaign the service does not have is the whole page, in the service's words", async ({
  page,
}) => {
  await withKey(page, "reader");
  await page.goto("/app/campaigns/999999");
  const answer = await fromPage(page, "GET", "/campaigns/999999");
  expect(answer.status).toBe(404);
  await expect(page.locator("main h1")).toHaveText("Campaign 999999 was not found");
  await expect(page.locator("main h1 + p")).toHaveText(
    (answer.json as { error: { message: string } }).error.message,
  );
  await page.locator("main a", { hasText: "All campaigns" }).click();
  await expect(page.locator("main h1")).toHaveText("Campaigns");
});

test("the links in and out: the list's row, the report's title and back, 'Open brief', and a report's details panel and campaigns dialog", async ({
  page,
}) => {
  const { campaigns, reports } = seeded();
  const spring = campaigns.spring;
  await openCampaigns(page, "operator");
  await names(page).filter({ hasText: spring.name }).click();
  await expect.poll(() => page.url()).toMatch(new RegExp(`/app/campaigns/${spring.id}$`));
  await expect(title(page)).toHaveText(spring.name);
  const campaign = await campaignOf(page, spring.id);

  // A linked report's title opens that report.
  const first = campaign.linked[0]!.report;
  await cards(page).first().locator("a").click();
  await expect.poll(() => page.url()).toMatch(new RegExp(`/app/reports/${first.id}$`));
  await expect(page.locator("main h1")).toHaveText(first.title!);
  await page.goBack();
  await expect(title(page)).toHaveText(spring.name);

  // "Open brief" leads to the brief's page, which shows that version.
  const briefs = await briefsOf(page, spring.id);
  await versions(page).nth(1).locator("a").click();
  await expect.poll(() => page.url()).toMatch(new RegExp(`/app/briefs/${briefs[0]!.id}$`));
  await expect(page.locator("main h1")).toHaveText(`Emulation brief · version ${briefs[0]!.version}`);
  await expect(page.locator("main > a").first()).toHaveText(`← ${spring.name}`);
  await page.goBack();
  await page.locator("main > a", { hasText: "← Campaigns" }).click();
  await expect(page.locator("main h1")).toHaveText("Campaigns");

  // From a report: the details panel's campaign, and the campaigns dialog's.
  const rich = reports["rich"]!.id;
  await openReport(page, "operator", rich, "?panel=details");
  await page
    .getByRole("dialog", { name: "Report details" })
    .getByRole("link", { name: spring.name })
    .click();
  await expect.poll(() => page.url()).toMatch(new RegExp(`/app/campaigns/${spring.id}$`));
  await expect(title(page)).toHaveText(spring.name);
  await expect(cards(page)).toHaveCount(campaign.linked.length);

  await openReport(page, "operator", rich);
  await page.locator("main").getByRole("button", { name: /^Campaigns · \d+$/ }).click();
  const box = page.getByRole("dialog", { name: "Campaigns for this report" });
  await box.getByRole("link", { name: spring.name }).click();
  await expect.poll(() => page.url()).toMatch(new RegExp(`/app/campaigns/${spring.id}$`));
  await expect(title(page)).toHaveText(spring.name);

  await openReport(page, "operator", rich);
  await page.locator("main").getByRole("button", { name: /^Campaigns · \d+$/ }).click();
  await box.getByRole("link", { name: "Create a campaign on the Campaigns page" }).click();
  await expect.poll(() => page.url()).toMatch(/\/app\/campaigns$/);
  await expect(page.locator("main h1")).toHaveText("Campaigns");
  await expect(newButton(page)).toBeVisible();
});

test("the dialogs read what the service has, and write nothing until they are confirmed: the reports to link, the behaviors to link, the replacement, the sources of a draft", async ({
  page,
}) => {
  const { campaigns, reports } = seeded();
  const spring = campaigns.spring;
  const sent = writesOf(page);
  const campaign = await openCampaign(page, "operator", spring.id);

  // "Link a report": the newest reports the campaign does not have; a search by title.
  await button(linkedSection(page), "Link a report").click();
  const pick = dialog(page, "Link a report");
  const newest = await ask<Row[]>(page, "operator", "/reports?limit=50");
  const pool = unlinked(newest, campaign.linked);
  expect(pool.length).toBeGreaterThan(0);
  expect(pool.length).toBeLessThan(newest.length);
  await expect(picks(pick)).toHaveCount(pool.length);
  await expect(picks(pick).locator("> span:first-child > span:first-child")).toHaveText(
    pool.map((row) => reportTitle(row)),
  );
  // A report that is not ready says it has no behaviors yet.
  const waiting = pool.findIndex((row) => row.state !== "ready");
  expect(waiting).toBeGreaterThanOrEqual(0);
  await expect(picks(pick).nth(waiting)).toContainText("no behaviors yet");
  await pick.locator("input[type=search]").fill("kerberos");
  await button(pick, "Search").click();
  const found = unlinked(await ask<Row[]>(page, "operator", "/reports?q=kerberos&limit=50"), campaign.linked);
  expect(found.map((row) => row.id)).toEqual([reports["review"]!.id]);
  await expect(picks(pick)).toHaveCount(1);
  await expect(picks(pick)).toContainText(reports["review"]!.title);
  await expect(pick.locator("form + div")).toHaveText('Reports matching "kerberos"');
  // A report that is linked is found by the service and not offered.
  await pick.locator("input[type=search]").fill("akira");
  await pick.locator("input[type=search]").press("Enter");
  await expect(pick.locator("[role=group] > p")).toHaveText("No unlinked report matches that search.");
  await page.keyboard.press("Escape");

  // "Link more behaviors": the published behaviors of the report that are not linked.
  const entry = campaign.linked.find((one) => one.report.id === reports["rich"]!.id)!;
  const evidence = await evidenceOf(page, entry.report.id);
  const offered = available(evidence.behaviors, entry);
  expect(offered.length).toBeGreaterThan(0);
  expect(offered.length).toBeLessThan(evidence.behaviors.length);
  const card = cards(page).filter({ has: page.locator("a", { hasText: reportTitle(entry.report) }) });
  await button(card, "Link more behaviors").click();
  const some = dialog(page, "Link behaviors");
  await expect(some.locator("h2 + p")).toContainText(reportTitle(entry.report));
  await expect(picks(some)).toHaveCount(offered.length);
  for (const [index, behavior] of offered.entries()) {
    await expect(picks(some).nth(index)).toContainText(behavior.statement);
  }
  await page.keyboard.press("Escape");

  // "Choose replacement": the superseded link, and the same list.
  const old = entry.behaviors.find((one) => one.superseded)!;
  await button(behaviors(card).filter({ hasText: "superseded" }), "Choose replacement").click();
  const replace = dialog(page, "Choose a replacement");
  await expect(replace.locator("> div").nth(1)).toContainText(old.statement);
  await expect(picks(replace)).toHaveCount(offered.length);
  await page.keyboard.press("Escape");

  // "Draft a brief": the linked reports with their current behaviors.
  await button(briefsSection(page), "Draft a brief").click();
  const briefs = await briefsOf(page, spring.id);
  const draft = dialog(page, `Draft brief version ${Math.max(...briefs.map((one) => one.version)) + 1}`);
  await expect(picks(draft)).toHaveText(
    campaign.linked.map((one) => `${reportTitle(one.report)}${sourceCount(one)}included`),
  );
  await expect(draft.locator("> div:last-child button").last()).toHaveText(
    `Draft from ${campaign.linked.length} reports`,
  );
  await page.keyboard.press("Escape");
  await expect(draft).toBeHidden();
  expect(sent).toEqual([]);
});
