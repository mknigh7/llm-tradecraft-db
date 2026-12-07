// The look of Campaigns and of a campaign's page against the canvas's
// Campaigns and Campaign artboards: a baseline for
// each state, and the computed values and measures that must hold. The
// states the artboards draw are pictured as their reference pictures
// are, 1440 wide, so that the two can be laid over each other.
import { detail, draftJob, failedJob, Service } from "./data/campaigns";
import { READER } from "./data/keys";
import { expect, test } from "./fixtures";
import { baseline, CANVAS, expectCanvasBasics, expectPrimary } from "./support/look";
import {
  behavior,
  behaviors,
  briefsSection,
  button,
  card,
  cards,
  conflict,
  dialog,
  field,
  filter,
  filters,
  head,
  linkedSection,
  main,
  NAME_TAKEN,
  names,
  newButton,
  open,
  openList,
  picks,
  rows,
  stats,
  supersededNotice,
  title,
  versions,
} from "./support/campaignPage";

const near = (value: number, wanted: number) => Math.abs(value - wanted) <= 1;

test("Campaigns as drawn: its measures, its type and its colours", async ({ page, api }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openList(page, api);
  await expectCanvasBasics(page);
  // The content is 1280 wide, from 80; the heading is the artboards' 24px.
  const top = (await page.locator('main section[aria-label="Campaigns"]').boundingBox())!;
  expect(near(top.x, 80)).toBe(true);
  expect(near(top.width, 1280)).toBe(true);
  await expect(title(page)).toHaveCSS("font-size", "24px");
  await expect(title(page)).toHaveCSS("font-weight", "600");
  await expectPrimary(newButton(page));
  await expect(newButton(page)).toHaveCSS("padding-left", "18px");
  // The filter: the chosen chip edged in the accent, the others in the control's line.
  expect(near((await filter(page, "All").boundingBox())!.height, CANVAS.control)).toBe(true);
  await expect(filter(page, "All")).toHaveCSS("border-top-color", CANVAS.accent);
  await expect(filter(page, "All")).toHaveCSS("background-color", "rgb(30, 37, 48)");
  await expect(filter(page, "Planned")).toHaveCSS("border-top-color", "rgb(58, 67, 82)");
  await expect(filters(page).nth(1).locator("span")).toHaveCSS("font-size", "12px");
  // The table: its head in the small upper-case monospace, the name's link 44 high.
  const head = page.locator("main table thead tr");
  await expect(head).toHaveCSS("font-size", "12px");
  await expect(head).toHaveCSS("text-transform", "uppercase");
  await expect(head).toHaveCSS("font-family", /JetBrains Mono/);
  await expect(page.locator("main table th").first()).toHaveCSS("padding-left", "20px");
  expect(near((await names(page).first().boundingBox())!.height, CANVAS.control)).toBe(true);
  await expect(names(page).first()).toHaveCSS("font-weight", "600");
  await expect(names(page).first()).toHaveCSS("color", "rgb(242, 244, 247)");
  await expect(rows(page).first().locator("td").nth(1)).toHaveCSS("font-size", "13px");
  await expect(rows(page).first().locator("td").nth(5)).toHaveCSS("color", "rgb(169, 178, 191)");
  await expect(rows(page).nth(1).locator("td").nth(5)).toHaveCSS("color", CANVAS.text);
  const panel = (await page.locator("main table").locator("xpath=..").boundingBox())!;
  expect(near(panel.width, 1280)).toBe(true);
});

test("a campaign as drawn: its measures, its type and its colours", async ({ page, api }) => {
  await page.setViewportSize({ width: 1440, height: 1240 });
  await open(page, api);
  await expectCanvasBasics(page);
  const about = (await head(page).boundingBox())!;
  expect(near(about.x, 80)).toBe(true);
  expect(near(about.width, 1280)).toBe(true);
  await expect(title(page)).toHaveCSS("font-size", "24px");
  await expect(head(page).locator("h1 + span")).toHaveCSS("background-color", "rgb(18, 48, 31)");
  await expect(head(page).locator("p")).toHaveCSS("color", "rgb(201, 209, 219)");
  // The four numbers: equal boxes, the superseded one in amber.
  const boxes = await Promise.all([0, 1, 2, 3].map((index) => stats(page).nth(index).boundingBox()));
  expect(boxes.every((box) => near(box!.width, boxes[0]!.width))).toBe(true);
  await expect(stats(page).nth(2).locator("dd")).toHaveCSS("color", "rgb(246, 189, 107)");
  await expect(stats(page).nth(0).locator("dd")).toHaveCSS("font-size", "20px");
  await expect(stats(page).nth(0).locator("dd")).toHaveCSS("font-family", /JetBrains Mono/);
  // The two columns: 24px apart, the briefs 400 wide at the right edge.
  const linked = (await linkedSection(page).boundingBox())!;
  const briefs = (await briefsSection(page).boundingBox())!;
  expect(near(briefs.width, 400)).toBe(true);
  expect(near(briefs.x + briefs.width, 1360)).toBe(true);
  expect(near(briefs.x - (linked.x + linked.width), 24)).toBe(true);
  await expect(linkedSection(page).locator("h2")).toHaveCSS("font-size", "16px");
  await expectPrimary(button(briefsSection(page), "Draft a brief"));
  // The notice of superseded links, and a superseded row's amber edge.
  await expect(supersededNotice(page)).toHaveCSS("background-color", "rgb(42, 34, 19)");
  await expect(supersededNotice(page).locator("button")).toHaveCSS("border-top-color", "rgb(138, 106, 44)");
  const old = behaviors(card(page, "OAuth application abuse")).nth(2);
  await expect(old).toHaveCSS("border-left-color", "rgb(246, 189, 107)");
  await expect(old).toHaveCSS("border-left-width", "3px");
  await expect(behaviors(card(page, "OAuth application abuse")).nth(0)).toHaveCSS(
    "border-left-color",
    "rgba(0, 0, 0, 0)",
  );
  for (const control of [
    button(head(page), "Edit campaign"),
    button(linkedSection(page), "Link a report"),
    button(cards(page).first(), "Hide behaviors"),
    button(old, "Choose replacement"),
    button(old, "Unlink"),
    button(cards(page).first(), "Link more behaviors"),
    versions(page).first().locator("a"),
  ]) {
    expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(CANVAS.control);
  }
  await expect(button(cards(page).first(), "Hide behaviors")).toHaveCSS("color", CANVAS.accent);
  await expect(versions(page).first().locator("span").nth(1)).toHaveCSS("color", "rgb(127, 214, 168)");
});

test("Campaigns as drawn", async ({ page, api }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openList(page, api);
  await baseline(page, info, "campaigns-default");
});

test("'New campaign' as drawn", async ({ page, api }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openList(page, api);
  await newButton(page).click();
  await expect(dialog(page, "New campaign")).toBeVisible();
  await baseline(page, info, "campaigns-new");
});

test("a campaign as drawn", async ({ page, api }, info) => {
  await page.setViewportSize({ width: 1440, height: 1240 });
  await open(page, api);
  // The artboard's third card starts closed.
  await button(card(page, "Help-desk impersonation"), "Hide behaviors").click();
  await baseline(page, info, "campaign-default");
});

for (const [name, code] of [
  ["model-declined", "model_refused"],
  ["indicator-rule", "brief_indicator"],
  ["links-changed", "brief_links_changed"],
] as const) {
  test(`a failed draft as drawn: ${name}`, async ({ page, api }, info) => {
    await page.setViewportSize({ width: 1440, height: 1240 });
    await open(page, api, {
      service: new Service({ campaign: detail({ latest_draft_job: failedJob(code) }) }),
    });
    await button(card(page, "Help-desk impersonation"), "Hide behaviors").click();
    await baseline(page, info, `campaign-failed-${name}`);
  });
}

test("the list's other states: a status chosen, a name refused, and what a reader sees", async ({
  page,
  api,
}, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openList(page, api);
  await filter(page, "Completed").click();
  await expect(rows(page)).toHaveCount(3);
  await baseline(page, info, "campaigns-completed");

  api.answer("post", "/campaigns", () => conflict(NAME_TAKEN, "body.name"));
  await newButton(page).click();
  const form = dialog(page, "New campaign");
  await field(form, "Name").fill("November 2026 · Mail tenant takeover");
  await field(form, "Period start").fill("2026-11-02");
  await field(form, "Period end").fill("2026-11-27");
  await button(form, "Create campaign").click();
  await expect(form.locator("[role=alert]")).toHaveText([NAME_TAKEN]);
  await expect(form.locator("[role=alert]")).toHaveCSS("color", "rgb(255, 154, 143)");
  await expect(field(form, "Name")).toHaveCSS("border-top-color", "rgb(255, 154, 143)");
  // The focus is moved off the field, as the artboard is pictured.
  await button(form, "Cancel").focus();
  await baseline(page, info, "campaigns-name-in-use");
  await page.keyboard.press("Escape");

  await field(form, "Name").waitFor({ state: "hidden" });
  await newButton(page).click();
  await button(form, "Create campaign").click();
  await field(form, "Name").fill("January 2027 · Backup deletion");
  await button(form, "Create campaign").click();
  await expect(form.locator("[role=alert]")).toHaveText([
    "Set both the period start and the period end.",
  ]);
  await button(form, "Cancel").focus();
  await baseline(page, info, "campaigns-no-dates");
});

test("Campaigns for a reader, and with no campaign", async ({ page, api }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openList(page, api, { who: READER });
  await baseline(page, info, "campaigns-reader");
  await openList(page, api, { campaigns: [] });
  await baseline(page, info, "campaigns-empty");
});

test("a campaign's other states: a draft under way, only the superseded links, saved, and what a reader sees", async ({
  page,
  api,
}, info) => {
  await page.setViewportSize({ width: 1440, height: 1240 });
  await open(page, api, {
    service: new Service({ campaign: detail({ latest_draft_job: draftJob("queued") }) }),
  });
  await button(card(page, "Help-desk impersonation"), "Hide behaviors").click();
  const draft = button(briefsSection(page), "Draft a brief");
  await expect(draft).toHaveCSS("background-color", "rgb(43, 50, 61)");
  await expect(draft).toHaveCSS("color", "rgb(169, 178, 191)");
  await baseline(page, info, "campaign-drafting");

  await supersededNotice(page).locator("button").click();
  await expect(cards(page)).toHaveCount(1);
  await expect(supersededNotice(page).locator("button")).toHaveCSS(
    "background-color",
    "rgb(74, 58, 24)",
  );
  await page.mouse.move(0, 0);
  await baseline(page, info, "campaign-only-superseded");

  await open(page, api);
  await button(card(page, "Help-desk impersonation"), "Hide behaviors").click();
  await button(head(page), "Edit campaign").click();
  const form = dialog(page, "Edit campaign");
  await form.locator("[role=group] button").nth(2).click();
  await button(form, "Save campaign").click();
  const saved = main(page).locator("> [role=status]");
  await expect(saved).toHaveText("Campaign saved.");
  await expect(saved).toHaveCSS("background-color", "rgb(18, 48, 31)");
  await expect(saved).toHaveCSS("border-top-color", "rgb(31, 82, 55)");
  await page.locator("main h1").click();
  await baseline(page, info, "campaign-saved");

  await open(page, api, { who: READER });
  await baseline(page, info, "campaign-reader");
  await open(page, api, {
    service: new Service({ campaign: detail({ objective: null, linked: [] }), briefs: [] }),
  });
  await baseline(page, info, "campaign-empty");
});

test("the dialogs' chosen states: a source left out, reports and behaviors selected, a replacement chosen, and a refusal in its place", async ({
  page,
  api,
}, info) => {
  await page.setViewportSize({ width: 1440, height: 1240 });
  await open(page, api);
  await button(card(page, "Help-desk impersonation"), "Hide behaviors").click();

  await button(briefsSection(page), "Draft a brief").click();
  const draft = dialog(page, "Draft brief version 4");
  await picks(draft).nth(2).click();
  await expect(picks(draft).nth(0)).toHaveCSS("border-top-color", CANVAS.accent);
  await expect(picks(draft).nth(2)).toHaveCSS("border-top-color", "rgb(58, 67, 82)");
  await expect(picks(draft).nth(2)).toHaveCSS("color", "rgb(169, 178, 191)");
  expect((await picks(draft).nth(0).boundingBox())!.height).toBeGreaterThanOrEqual(52);
  await button(draft, "Cancel").focus();
  await baseline(page, info, "campaign-draft-left-out");
  await page.keyboard.press("Escape");

  await button(linkedSection(page), "Link a report").click();
  const reports = dialog(page, "Link a report");
  await picks(reports).nth(0).click();
  await picks(reports).nth(1).click();
  await expectPrimary(button(reports, "Link 2 reports"));
  await button(reports, "Cancel").focus();
  await baseline(page, info, "campaign-link-report-selected");
  await page.keyboard.press("Escape");

  await button(card(page, "OAuth application abuse"), "Link more behaviors").click();
  const some = dialog(page, "Link behaviors");
  await picks(some).nth(0).click();
  await picks(some).nth(3).click();
  api.answer("put", "/campaigns/{campaign_id}/behaviors/{behavior_id}", () =>
    conflict("The behavior belongs to evidence that is not published."),
  );
  await button(some, "Link 2 behaviors").click();
  await expect(some.locator("[role=alert]")).toHaveCSS("color", "rgb(255, 154, 143)");
  await button(some, "Cancel").focus();
  await baseline(page, info, "campaign-link-behaviors-refused");
  await page.keyboard.press("Escape");

  await button(behavior(page, "Reads mailboxes through the mail API"), "Choose replacement").click();
  const replace = dialog(page, "Choose a replacement");
  await picks(replace).nth(1).click();
  await expect(replace.locator("> div").nth(1)).toHaveCSS("border-left-color", "rgb(246, 189, 107)");
  await button(replace, "Cancel").focus();
  await baseline(page, info, "campaign-replace-selected");
});

test("the dialogs as drawn", async ({ page, api }, info) => {
  await page.setViewportSize({ width: 1440, height: 1240 });
  await open(page, api);
  await button(card(page, "Help-desk impersonation"), "Hide behaviors").click();

  await button(page.locator("main"), "Edit campaign").click();
  await expect(dialog(page, "Edit campaign")).toBeVisible();
  await baseline(page, info, "campaign-edit");
  await page.keyboard.press("Escape");

  await button(briefsSection(page), "Draft a brief").click();
  await expect(dialog(page, "Draft brief version 4")).toBeVisible();
  await baseline(page, info, "campaign-draft");
  await page.keyboard.press("Escape");

  await button(linkedSection(page), "Link a report").click();
  await expect(dialog(page, "Link a report").locator("[role=group] > button")).toHaveCount(3);
  await baseline(page, info, "campaign-link-report");
  await page.keyboard.press("Escape");

  await button(card(page, "OAuth application abuse"), "Link more behaviors").click();
  await expect(dialog(page, "Link behaviors").locator("[role=group] > button")).toHaveCount(4);
  await baseline(page, info, "campaign-link-behaviors");
  await page.keyboard.press("Escape");

  await button(behavior(page, "Reads mailboxes through the mail API"), "Choose replacement").click();
  await expect(dialog(page, "Choose a replacement").locator("[role=group] > button")).toHaveCount(4);
  await baseline(page, info, "campaign-replace");
  await page.keyboard.press("Escape");

  await button(card(page, "OAuth application abuse"), "Unlink report and its behaviors").click();
  await expect(dialog(page, "Unlink this report?")).toBeVisible();
  await baseline(page, info, "campaign-unlink");
});
