// A brief's page against the service itself: the seeded briefs as the
// service gives them, for each role; the copy and the download against an
// export built from the service's answer; the cited lines; the links in and
// out; the briefs by tag. Nothing here writes.
import { readFile } from "node:fs/promises";
import { briefFileName, briefMarkdown } from "../../../src/briefs/markdown";
import {
  deletedCounts,
  deletedNotice,
  draftedLine,
  metaRows,
  outline as outlineOf,
  sourceNote,
  sourceTitle,
  supersededCount,
  supersededNotice,
  taggedRow,
  tagText,
} from "../../../src/briefs/words";
import { expect, test } from "../../fixtures";
import {
  action,
  addTag,
  back,
  citeButton,
  deleted,
  exportNote,
  head,
  meta,
  note,
  outline,
  section,
  sources,
  stepCard,
  steps,
  superseded,
  tagButton,
  tagButtons,
  tagPanel,
  tagRows,
  title,
} from "../../support/briefPage";
import {
  briefOf,
  copied,
  messageOf,
  openBrief,
  recordClipboard,
  ROLES,
  seeded,
  taggedOf,
  tagsOf,
  writesOf,
  type Text,
} from "../briefs";
import { ask, fromPage, withKey } from "../stack";

for (const role of ROLES) {
  test(`a ${role} reads the seeded brief as the service gives it, with its superseded and deleted references`, async ({
    page,
  }) => {
    const sent = writesOf(page);
    const { briefs, campaigns } = seeded();
    const brief = await openBrief(page, role, briefs.latest.id);
    // The seed's brief has what the page is for: superseded references, a deleted source.
    expect(brief.referenced_behaviors.filter((one) => one.superseded).map((one) => one.behavior_id)).toEqual(
      briefs.latest.superseded_behavior_ids,
    );
    expect(brief.source_reports.find((one) => one.deleted)?.report_id).toBe(briefs.latest.deleted_report_id);
    expect(brief.campaign).toEqual({ id: campaigns.spring.id, name: campaigns.spring.name });

    await expect(back(page)).toHaveText(`← ${brief.campaign.name}`);
    await expect(back(page)).toHaveAttribute("href", `/app/campaigns/${brief.campaign.id}`);
    await expect(head(page).locator("h1 + span")).toHaveText(brief.latest ? "latest" : "earlier");
    await expect(head(page)).toContainText(draftedLine(brief));
    await expect(tagButtons(page)).toHaveText(brief.tags.map(tagText));
    await expect(note(page)).toHaveText(brief.notice);

    const lost = deletedCounts(brief);
    const supersededWords = supersededNotice(supersededCount(brief));
    const deletedWords = deletedNotice(lost.sources, lost.behaviors);
    await expect(superseded(page)).toHaveText(
      `${supersededWords.strong}${supersededWords.rest}Re-link on the campaign`,
    );
    await expect(deleted(page)).toHaveText(`${deletedWords.strong}${deletedWords.rest}`);

    // The outline as the model wrote it.
    const content = brief.content;
    await expect(section(page, "obj").locator("p")).toHaveText(content.objective);
    await expect(section(page, "scope").locator("> div").nth(0).locator("span")).toHaveText(content.actors);
    await expect(section(page, "scope").locator("> div").nth(1).locator("span")).toHaveText(content.tools);
    await expect(steps(page)).toHaveCount(content.steps.length);
    for (const [index, step] of content.steps.entries()) {
      const card = stepCard(page, index + 1);
      await expect(card.locator("> div > div").nth(0)).toHaveText(step.title);
      await expect(card.locator("> div > div").nth(1)).toHaveText(step.procedure);
      for (const action of step.actions) {
        await expect(card).toContainText(`suggested action · ${action.external_id} ${action.name}`);
      }
      // Each behavior the step emulates, as the service has it now.
      for (const id of step.behavior_ids) {
        const reference = brief.referenced_behaviors.find((one) => one.behavior_id === id)!;
        if (reference.behavior === null) {
          await expect(card).toContainText(
            `Behavior ${id} of report ${reference.report_id} was deleted with its report.`,
          );
        } else {
          await expect(card).toContainText(
            `B${reference.behavior.ordinal} · ${reference.behavior.statement}`,
          );
          for (const mapping of reference.behavior.mappings) {
            await expect(card).toContainText(`${mapping.attack_id} · ${mapping.name}`);
          }
        }
      }
      const marked = step.behavior_ids.some(
        (id) => brief.referenced_behaviors.find((one) => one.behavior_id === id)?.superseded,
      );
      await expect(card.getByText("superseded", { exact: true })).toHaveCount(
        step.behavior_ids.filter(
          (id) => brief.referenced_behaviors.find((one) => one.behavior_id === id)?.superseded,
        ).length,
      );
      await expect(card).toHaveCSS("border-left-color", marked ? "rgb(246, 189, 107)" : "rgb(38, 45, 56)");
    }
    await expect(page.locator("main article").getByText("verified", { exact: true })).toHaveCount(
      brief.referenced_behaviors.filter((one) => one.behavior?.verified).length,
    );
    await expect(section(page, "plat").locator("span")).toHaveText(content.platforms);
    await expect(section(page, "unc").locator("li")).toHaveText(content.uncertainties);
    await expect(section(page, "not").locator("> div > div")).toHaveText(
      content.not_reproduced.map((item) => `${item.what}Why · ${item.why}`),
    );

    await expect(outline(page)).toHaveText(outlineOf(content).map((entry) => entry.label));
    await expect(sources(page)).toHaveText(
      brief.source_reports.map(
        (source) =>
          `${sourceTitle(source, source.report_id)}${sourceNote(source, brief.referenced_behaviors).text}`,
      ),
    );
    for (const [index, source] of brief.source_reports.entries()) {
      await expect(sources(page).nth(index).locator("a")).toHaveCount(source.deleted ? 0 : 1);
    }
    await expect(meta(page).locator("dl > div")).toHaveText(
      metaRows(brief).map((row) => `${row.label}${row.value}`),
    );

    // The page itself sent nothing that writes.
    expect(sent).toEqual([]);

    // What a role is offered.
    if (role === "operator") {
      await expect(addTag(page)).toBeVisible();
      await expect(meta(page).locator("a")).toHaveAttribute("href", `/app/jobs?job=${brief.job_id}`);
    } else {
      await expect(addTag(page)).toHaveCount(0);
      await expect(meta(page).locator("a")).toHaveCount(0);
      // And the service agrees: a tag is an operator's to add and to remove.
      const refused = await fromPage(page, "POST", `/briefs/${brief.id}/tags`, { key: "x" });
      expect(refused.status).toBe(403);
      const removal = await fromPage(page, "DELETE", `/briefs/${brief.id}/tags/${brief.tags[0]!.id}`);
      expect(removal.status).toBe(403);
    }
    // The refused requests changed nothing, and every role is given the same brief.
    expect(await briefOf(page, brief.id, role)).toEqual(brief);
    expect(await briefOf(page, brief.id, "operator")).toEqual(brief);
  });
}

for (const role of ["reader", "operator"] as const) {
  test(`a ${role} copies and downloads the brief: both are the export of the service's answer`, async ({
    page,
  }) => {
    await recordClipboard(page);
    const sent = writesOf(page);
    const { briefs } = seeded();
    const brief = await openBrief(page, role, briefs.latest.id);
    const expected = briefMarkdown(brief);
    await action(page, "Copy as Markdown").click();
    await expect(exportNote(page)).toHaveText(
      "Copied. The Markdown has the outline, every step with its citations, and the superseded marks.",
    );
    expect(await copied(page)).toEqual([expected]);

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      action(page, "Download .md").click(),
    ]);
    const name = `brief-${brief.campaign.id}-v${brief.version}.md`;
    expect(briefFileName(brief)).toBe(name);
    expect(download.suggestedFilename()).toBe(name);
    const bytes = await readFile(await download.path());
    expect(bytes.equals(Buffer.from(expected, "utf8"))).toBe(true);
    await expect(exportNote(page)).toHaveText(`Saved as ${name}`);

    // The file says what the seed has: the header, the caveats, a deleted behavior, a superseded one, the deleted source.
    expect(expected.split("\n").slice(0, 3)).toEqual([
      `# ${brief.campaign.name.replace(/[\\`*[\]<>|~&#]/g, "\\$&")}: emulation brief, version ${brief.version}`,
      "",
      `Brief ${brief.id}, drafted ${brief.created_at.slice(0, 10)} by ${brief.model_id}, prompt ${brief.prompt_version}.`,
    ]);
    expect(expected).toContain("> 1 source report was deleted after the brief was drafted.\n");
    expect(expected).toContain(
      `> ${briefs.latest.superseded_behavior_ids.length} behaviors were superseded after the brief was drafted.\n`,
    );
    expect(expected).toContain(
      `- behavior ${briefs.latest.deleted_behavior_id}, report ${briefs.latest.deleted_report_id}: deleted with its report.\n`,
    );
    expect(expected).toMatch(/\. \(superseded\)\n/);
    expect(expected).toMatch(new RegExp(`- Report ${briefs.latest.deleted_report_id}: .* \\(deleted\\)\\n`));
    expect(expected).toContain("; verified).");
    expect(expected).toContain("\nSuggested actions:\n\n- ");
    expect(sent).toEqual([]);
  });
}

test("the cited lines are the report's own, and lead to its text; a cited figure leads to the figure", async ({
  page,
}) => {
  const { briefs } = seeded();
  const brief = await openBrief(page, "reader", briefs.latest.id);
  // A current behavior that cites two ranges and a figure, and a superseded one.
  const several = brief.referenced_behaviors.find(
    (one) =>
      one.behavior !== null &&
      one.behavior.sources.filter((source) => source.start_line !== null).length > 1 &&
      one.behavior.sources.some((source) => source.figure_ordinal !== null),
  )!;
  expect(several, "the seed has a behavior cited from two ranges and a figure").toBeDefined();
  const index = brief.content.steps.findIndex((step) => step.behavior_ids.includes(several.behavior_id));
  const card = stepCard(page, index + 1);
  const at = brief.content.steps[index]!.behavior_ids
    .filter((id) => {
      const reference = brief.referenced_behaviors.find((one) => one.behavior_id === id);
      return reference?.behavior != null && reference.behavior.sources.length > 0;
    })
    .indexOf(several.behavior_id);
  await citeButton(card).nth(at).click();
  const ranges = several.behavior!.sources.filter((source) => source.start_line !== null);
  for (const [position, range] of ranges.entries()) {
    const lines =
      range.end_line === null || range.end_line === range.start_line
        ? String(range.start_line)
        : `${range.start_line}-${range.end_line}`;
    const text = await ask<Text>(page, "reader", `/reports/${several.report_id}/source?lines=${lines}`);
    const plain = text.text
      .split("\n")
      .map((line) => line.replace(/^L\d+: ?/, ""))
      .join("\n");
    await expect(card.locator("button + div > div > div").nth(position)).toHaveText(plain, {
      useInnerText: true,
    });
  }
  const figure = several.behavior!.sources.find((source) => source.figure_ordinal !== null)!;
  await expect(card.locator("a", { hasText: `Open figure F${figure.figure_ordinal}` })).toHaveAttribute(
    "href",
    `/app/reports/${several.report_id}/figures?figure=${figure.figure_ordinal}`,
  );
  // The first range, followed to the report's full text at those lines.
  const first = ranges[0]!;
  const lines =
    first.end_line === first.start_line ? String(first.start_line) : `${first.start_line}-${first.end_line}`;
  await card.locator("a", { hasText: "in the report text" }).first().click();
  await expect
    .poll(() => page.url())
    .toMatch(new RegExp(`/app/reports/${several.report_id}/text\\?lines=${lines}$`));
  const title = sourceTitle(
    brief.source_reports.find((source) => source.report_id === several.report_id),
    several.report_id,
  );
  await expect(page.locator("main h1")).toHaveText(title);
  await expect(page.locator(`#L${first.start_line}`)).toBeVisible();

  // A superseded behavior's lines are still the report's.
  await page.goBack();
  const old = brief.referenced_behaviors.find((one) => one.superseded && one.behavior !== null)!;
  const oldStep = brief.content.steps.findIndex((step) => step.behavior_ids.includes(old.behavior_id));
  await citeButton(stepCard(page, oldStep + 1)).first().click();
  const source = old.behavior!.sources[0]!;
  const oldLines =
    source.end_line === source.start_line ? String(source.start_line) : `${source.start_line}-${source.end_line}`;
  const oldText = await ask<Text>(page, "reader", `/reports/${old.report_id}/source?lines=${oldLines}`);
  await expect(stepCard(page, oldStep + 1).locator("button + div > div > div").first()).toHaveText(
    oldText.text
      .split("\n")
      .map((line) => line.replace(/^L\d+: ?/, ""))
      .join("\n"),
    { useInnerText: true },
  );
  // Its number is no link: the report's evidence no longer has it.
  await expect(stepCard(page, oldStep + 1).locator("a[aria-label^='Behavior B']")).toHaveCount(
    brief.content.steps[oldStep]!.behavior_ids.filter((id) => {
      const reference = brief.referenced_behaviors.find((one) => one.behavior_id === id);
      return reference?.behavior != null && !reference.superseded;
    }).length,
  );
});

test("the links in and out: from the campaign and back, the version before, a source report, a behavior on its report's evidence", async ({
  page,
}) => {
  const { briefs, campaigns } = seeded();
  await withKey(page, "operator");
  await page.goto(`/app/campaigns/${campaigns.spring.id}`);
  await expect(page.locator("main h1")).toHaveText(campaigns.spring.name);
  const latest = await briefOf(page, briefs.latest.id);
  const first = await briefOf(page, briefs.first.id);

  // In: the campaign's "Open brief" on its newest version.
  await page
    .locator(`main aside[aria-labelledby="campaign-briefs"] a[href="/app/briefs/${latest.id}"]`)
    .click();
  await expect(title(page)).toHaveText(`Emulation brief · version ${latest.version}`);
  await expect(steps(page)).toHaveCount(latest.content.steps.length);

  // The version before it: an earlier brief, with what the service says of it.
  await expect(action(page, `← Version ${first.version}`)).toHaveAttribute("href", `/app/briefs/${first.id}`);
  await action(page, `← Version ${first.version}`).click();
  await expect(title(page)).toHaveText(`Emulation brief · version ${first.version}`);
  await expect(head(page).locator("h1 + span")).toHaveText("earlier");
  await expect(steps(page)).toHaveCount(first.content.steps.length);
  await expect(action(page, /^← Version/)).toHaveCount(0);
  await expect(superseded(page)).toHaveCount(supersededCount(first) > 0 ? 1 : 0);
  await expect(deleted(page)).toHaveCount(deletedCounts(first).sources > 0 ? 1 : 0);
  await expect(tagButtons(page)).toHaveText(first.tags.map(tagText));
  await page.goBack();
  await expect(title(page)).toHaveText(`Emulation brief · version ${latest.version}`);

  // Out: the campaign, by the way back, "All versions" and "Re-link on the campaign".
  for (const follow of [
    () => back(page).click(),
    () => action(page, "All versions").click(),
    () => superseded(page).locator("a").click(),
  ]) {
    await follow();
    await expect.poll(() => page.url()).toMatch(new RegExp(`/app/campaigns/${campaigns.spring.id}$`));
    await expect(page.locator("main h1")).toHaveText(campaigns.spring.name);
    await page.goBack();
    await expect(title(page)).toHaveText(`Emulation brief · version ${latest.version}`);
  }

  // A source report that still exists.
  const kept = latest.source_reports.findIndex((source) => !source.deleted);
  const source = latest.source_reports[kept]!;
  await sources(page).nth(kept).locator("a").click();
  await expect.poll(() => page.url()).toMatch(new RegExp(`/app/reports/${source.report_id}$`));
  await expect(page.locator("main h1")).toHaveText(source.title!);
  await page.goBack();

  // A current behavior's number: its report's evidence, with that behavior's panel open.
  const current = latest.referenced_behaviors.find((one) => one.behavior !== null && !one.superseded)!;
  await page
    .locator(`main article a[href="/app/reports/${current.report_id}?behavior=${current.behavior_id}"]`)
    .first()
    .click();
  await expect(
    page.getByRole("dialog", { name: new RegExp(`^Behavior B${current.behavior!.ordinal} · `) }),
  ).toContainText(current.behavior!.statement);
});

test("the briefs by tag: the seeded tag's list is the service's, in the address, and opens from it", async ({
  page,
}) => {
  const sent = writesOf(page);
  const { briefs, tags } = seeded();
  const brief = await openBrief(page, "reader", briefs.latest.id);
  const tag = tags["exercise"]!;
  expect(tagText(tag)).toBe(briefs.latest.tag);
  expect(brief.tags).toEqual([tag]);
  // The service counts the brief under the tag.
  expect((await tagsOf(page)).find((one) => one.id === tag.id)?.briefs).toBe(1);

  await tagButton(page, briefs.latest.tag).click();
  const list = await taggedOf(page, tag.id, "reader");
  expect(list.map((row) => row.id)).toEqual([brief.id]);
  await expect(tagPanel(page).locator("h2")).toHaveText(`Briefs tagged ${briefs.latest.tag}`);
  await expect(tagRows(page)).toHaveText(
    list.map((row) => {
      const words = taggedRow(row, brief.id);
      return `${words.name}${words.meta}`;
    }),
  );
  await expect(tagRows(page).first()).toContainText(`${brief.campaign.name} · version ${brief.version}`);
  await expect(tagRows(page).first()).toContainText("this brief · drafted");
  await expect(tagPanel(page).locator("button")).toHaveCount(0);
  await expect.poll(() => page.url()).toMatch(new RegExp(`/app/briefs/${brief.id}\\?tag=${tag.id}$`));

  // The address opens it, and the first version, which does not carry the tag, opens nothing.
  await page.goto(`/app/briefs/${brief.id}?tag=${tag.id}`);
  await expect(tagRows(page)).toHaveCount(1);
  await page.goto(`/app/briefs/${briefs.first.id}?tag=${tag.id}`);
  await expect(title(page)).toHaveText(`Emulation brief · version ${briefs.first.version}`);
  await expect(tagPanel(page)).toHaveCount(0);
  expect(sent).toEqual([]);
});

test("a brief the service does not have is the whole page, in the service's words", async ({ page }) => {
  await withKey(page, "reader");
  await page.goto("/app/briefs/987654");
  const refused = await fromPage(page, "GET", "/briefs/987654");
  expect(refused.status).toBe(404);
  await expect(page.locator("main h1")).toHaveText("Brief 987654 was not found");
  await expect(page.locator("main h1 + p")).toHaveText(messageOf(refused.json));
  await page.locator("main a", { hasText: "All campaigns" }).click();
  await expect(page.locator("main h1")).toHaveText("Campaigns");
});
