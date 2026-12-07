// What changes a report's details (the canvas's ReportDetail artboard): the
// score override, the tags and the cluster in the details panel, "Edit
// report details" and "Delete this report?". For each write: its request,
// whole; what the page shows of the answer; what it reads again; one
// request for a double press or Enter; each place a failure is shown; the
// keyboard; a key lost; an answer that arrives after its place is gone.
import { OPERATOR, READER, SUBMITTER } from "./data/keys";
import { answerReport, evidence, ID, latestJob, report, reportOut, TITLE, unready } from "./data/report";
import { answerReports, cluster, SAMPLE } from "./data/reports";
import { empty, expect, held, keyDialog, noAnswer, noKey, signIn, storedKey, test } from "./fixtures";
import {
  ADDRESS,
  broken,
  cards,
  choose,
  closes,
  conflict,
  details,
  dialog,
  down,
  enterKey,
  escapeIn,
  evidenceReads,
  expectBusy,
  forbidden,
  invalid,
  item,
  keyAsked,
  limited,
  main,
  MARKUP,
  menuButton,
  NOT_ALLOWED,
  notFound,
  open,
  reads,
  said,
  stopClock,
  title,
  topNotices,
  unauthenticated,
  under,
  writes,
} from "./support/reportPage";

const DETAILS = `${ADDRESS}?panel=details`;
/** The three clusters of the artboard's picker, as the service lists them: newest first. */
const CLUSTERS = [
  cluster(3, "Hypervisor ransomware, autumn 2026", 0),
  cluster(2, "Mail tenant consent phishing", 2),
  cluster(1, "Build pipeline intrusions", 3),
];

/** Lets the page take in an answer that has just gone out: two frames. */
const frames = (page: import("@playwright/test").Page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))),
  );
const beforeUnloadAsks = (page: import("@playwright/test").Page) =>
  page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
const patches = (api: Parameters<typeof reads>[0]) => api.calls("patch", "/reports/{report_id}");

// The score override.

test("'Override score' saves a score, which is the one in use; the report is read again", async ({
  page,
  api,
}) => {
  let stored = report();
  await open(page, api, { address: DETAILS });
  api.answer("get", "/reports/{report_id}", () => stored);
  api.answer("patch", "/reports/{report_id}", (call) => {
    const override = (call.body as { quality_override: number | null }).quality_override;
    stored = report({ quality_override: override, quality: override ?? 0.91 });
    return reportOut(stored);
  });
  const panel = details(page);
  await expect(panel).toContainText("Computed score. No override.");
  const toggle = panel.getByRole("button", { name: "Override score" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  // The form, as drawn: the score in use in the field, which has the focus.
  const field = panel.getByRole("spinbutton", { name: "Score, 0 to 1" });
  await expect(field).toHaveValue("0.91");
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute("min", "0");
  await expect(field).toHaveAttribute("max", "1");
  await expect(field).toHaveAttribute("step", "0.01");
  await expect(panel.getByRole("button", { name: "Save" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Clear override" })).toBeVisible();

  const before = { report: reads(api).length, evidence: evidenceReads(api).length };
  await field.fill("0.6");
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(panel).toContainText("Overridden to 0.60. The computed score is 0.91.");
  // The request, whole: the override and nothing else.
  expect(patches(api)).toHaveLength(1);
  expect(patches(api)[0]).toMatchObject({ params: { report_id: String(ID) }, query: {} });
  expect(patches(api)[0]!.body).toEqual({ quality_override: 0.6 });
  // The score in use, in the panel and in the header; the form is closed
  // and its button has the focus again.
  await expect(panel.getByText("0.60", { exact: true })).toHaveCSS("font-size", "32px");
  await expect(main(page).getByText("quality 0.60", { exact: true })).toBeAttached();
  await expect(field).toHaveCount(0);
  await expect(toggle).toBeFocused();
  // The report was read again, the evidence was not.
  await expect.poll(() => reads(api).length).toBe(before.report + 1);
  expect(evidenceReads(api)).toHaveLength(before.evidence);

  // "Clear override" takes it off: null, which the route clears with.
  await toggle.click();
  await expect(field).toHaveValue("0.60");
  await panel.getByRole("button", { name: "Clear override" }).click();
  await expect(panel).toContainText("Computed score. No override.");
  expect(patches(api)).toHaveLength(2);
  expect(patches(api)[1]!.body).toEqual({ quality_override: null });
  await expect(main(page).getByText("quality 0.91", { exact: true })).toBeAttached();
  await expect(toggle).toBeFocused();
  await expect.poll(() => reads(api).length).toBe(before.report + 2);

  // With no override there is nothing to clear: the form closes and nothing is sent.
  await toggle.click();
  await panel.getByRole("button", { name: "Clear override" }).click();
  await expect(field).toHaveCount(0);
  expect(patches(api)).toHaveLength(2);
});

test("a score that is not one is refused under the field; so is the service's refusal, and a failure is the notice", async ({
  page,
  api,
}) => {
  await open(page, api, { address: DETAILS });
  const panel = details(page);
  await panel.getByRole("button", { name: "Override score" }).click();
  const field = panel.getByRole("spinbutton", { name: "Score, 0 to 1" });
  const save = panel.getByRole("button", { name: "Save" });

  // Not a number from 0 to 1: the form says so and sends nothing.
  for (const typed of ["", "1.5", "-0.2"]) {
    await field.fill(typed);
    await save.click();
    await expect(panel.getByRole("alert")).toHaveText(["Enter a number from 0 to 1."]);
    await expect(field).toHaveAttribute("aria-invalid", "true");
  }
  expect(writes(api)).toEqual([]);

  // The service refuses the field: its message, as text, under the field.
  api.answer("patch", "/reports/{report_id}", () =>
    invalid([{ field: "body.quality_override", message: `Input should be less than or equal to 1 ${MARKUP}` }]),
  );
  await field.fill("0.7");
  await save.click();
  await expect(panel.getByRole("alert")).toHaveText([`Input should be less than or equal to 1 ${MARKUP}`]);
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(panel.locator("img")).toHaveCount(0);
  await expect(field).toHaveValue("0.7");

  // The key's role does not allow it: the page's words, beside the buttons.
  api.answer("patch", "/reports/{report_id}", forbidden);
  await save.click();
  await expect(panel.getByRole("alert")).toHaveText([NOT_ALLOWED]);
  await expect(field).not.toHaveAttribute("aria-invalid", "true");

  // The service is down: the notice, at the top of the form; what was typed stays.
  api.answer("patch", "/reports/{report_id}", down);
  await save.click();
  const notice = panel.getByRole("status").filter({ hasText: "The service is not available." });
  await expect(notice).toHaveText("The service is not available. Nothing was changed. Try again in a while.");
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await expect(field).toHaveValue("0.7");
  // No answer at all: it may have been stored.
  api.answer("patch", "/reports/{report_id}", noAnswer);
  await save.click();
  await expect(panel.getByRole("status").filter({ hasText: "No connection" })).toHaveText(
    "No connection to the service. It is not known whether the change was stored. Read the page again before trying once more.",
  );
  // Nothing was sent twice, and nothing read again for a write that failed.
  expect(patches(api)).toHaveLength(4);
  expect(reads(api)).toHaveLength(1);
  await expect(panel).toContainText("Computed score. No override.");
});

test("a save is one request for two presses and for Enter; Escape closes the form first, the panel second", async ({
  page,
  api,
}) => {
  await open(page, api);
  const answer = held();
  api.answer("patch", "/reports/{report_id}", async () => {
    await answer.promise;
    api.answer("get", "/reports/{report_id}", report({ quality_override: 0.5, quality: 0.5 }));
    return reportOut(report());
  });
  await page.getByRole("button", { name: "Report details" }).click();
  const panel = details(page);
  const toggle = panel.getByRole("button", { name: "Override score" });
  await toggle.click();
  const field = panel.getByRole("spinbutton", { name: "Score, 0 to 1" });
  const save = panel.getByRole("button", { name: "Save" });
  await expectBusy(save, false);
  await field.fill("0.5");
  // Enter in the field saves; while the request is under way neither
  // button sends another.
  await page.keyboard.press("Enter");
  await expectBusy(save);
  await expectBusy(panel.getByRole("button", { name: "Clear override" }));
  await page.keyboard.press("Enter");
  await save.click({ force: true });
  await save.dblclick({ force: true });
  await panel.getByRole("button", { name: "Clear override" }).click({ force: true });
  expect(patches(api)).toHaveLength(1);
  answer.release();
  await expect(panel).toContainText("Overridden to 0.50.");
  expect(patches(api)).toHaveLength(1);

  // Escape: the form, then the panel; the focus goes back each time.
  await toggle.click();
  await field.fill("0.2");
  await page.keyboard.press("Escape");
  await expect(field).toHaveCount(0);
  await expect(panel).toBeVisible();
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(page.getByRole("button", { name: "Report details" })).toBeFocused();
  expect(patches(api)).toHaveLength(1);
});

// The tags.

test("'Remove' takes a tag off by its ID; the report is read again", async ({ page, api }) => {
  let stored = report();
  await open(page, api, { address: DETAILS });
  api.answer("get", "/reports/{report_id}", () => stored);
  api.answer("delete", "/reports/{report_id}/tags/{tag_id}", (call) => {
    stored = report({ tags: stored.tags.filter((tag) => String(tag.id) !== call.params["tag_id"]) });
    return empty();
  });
  const panel = details(page);
  // Each tag with its "Remove", named for the tag, inside one border.
  const remove = panel.getByRole("button", { name: "Remove tag sector:software" });
  await expect(remove).toHaveText("Remove");
  await expect(panel.getByRole("button", { name: /^Remove tag / })).toHaveCount(2);
  await remove.click();
  await expect(panel.getByText(/^(priority|sector):/)).toHaveText(["priority:high"]);
  const sent = api.calls("delete", "/reports/{report_id}/tags/{tag_id}");
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ params: { report_id: String(ID), tag_id: "11" }, query: {}, body: null });
  await expect.poll(() => reads(api).length).toBe(2);
  // Its button is gone: the focus is on "Add tag".
  await expect(panel.getByRole("button", { name: "Add tag" })).toBeFocused();

  // The last one: "No tags".
  await panel.getByRole("button", { name: "Remove tag priority:high" }).click();
  await expect(panel.getByText("No tags", { exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: /^Remove tag / })).toHaveCount(0);
  expect(api.calls("delete", "/reports/{report_id}/tags/{tag_id}")[1]!.params["tag_id"]).toBe("12");
});

test("a tag that cannot be removed: the service's words beside it, and the report read again", async ({
  page,
  api,
}) => {
  await open(page, api, { address: DETAILS });
  const answer = held();
  api.answer("delete", "/reports/{report_id}/tags/{tag_id}", async () => {
    await answer.promise;
    return notFound(`Tag on this report ${MARKUP}`);
  });
  const panel = details(page);
  const remove = panel.getByRole("button", { name: "Remove tag sector:software" });
  await remove.click();
  // Under way: no "Remove" sends another.
  await expectBusy(remove);
  await remove.click({ force: true });
  await panel.getByRole("button", { name: "Remove tag priority:high" }).click({ force: true });
  expect(api.calls("delete", "/reports/{report_id}/tags/{tag_id}")).toHaveLength(1);
  answer.release();
  await expect(panel.getByRole("alert")).toHaveText([`Tag on this report ${MARKUP} not found.`]);
  await expect(panel.locator("img")).toHaveCount(0);
  // The page was not what the service has: it is read again, evidence included.
  await expect.poll(() => reads(api).length).toBe(2);
  await expect.poll(() => evidenceReads(api).length).toBe(2);
  await expect(panel.getByText(/^(priority|sector):/)).toHaveText(["priority:high", "sector:software"]);

  // A failure that may pass is the notice; the next press takes both off.
  api.answer("delete", "/reports/{report_id}/tags/{tag_id}", broken);
  await remove.click();
  await expect(panel.getByRole("status").filter({ hasText: "could not answer" })).toHaveText(
    "The service could not answer. This is a fault in the service, not in what you did. If it happens again, tell whoever runs it and give the time.",
  );
  await expect(panel.getByRole("alert")).toHaveCount(0);
});

test("'Add tag' refuses what the artboard refuses, and sends nothing", async ({ page, api }) => {
  await open(page, api, { address: DETAILS });
  const panel = details(page);
  await panel.getByRole("button", { name: "Add tag" }).click();
  const form = panel.locator("form");
  const key = form.getByRole("textbox", { name: "Key" });
  const value = form.getByRole("textbox", { name: "Value (optional)" });
  await expect(key).toBeFocused();
  await expect(key).toHaveAttribute("aria-invalid", "false");
  await expect(key).toHaveAttribute("autocapitalize", "none");
  await expect(key).toHaveAttribute("spellcheck", "false");
  await expect(key).toHaveCSS("text-transform", "lowercase");
  await expect(key).toHaveAccessibleDescription(
    'A key has lower-case letters, digits, hyphens and underscores; capitals are turned into lower case. A key alone is a plain tag. The key "campaign" is reserved; link the report to a campaign instead.',
  );
  // The opening button is gone while the form is open: one "Add tag", the form's.
  await expect(panel.getByRole("button", { name: "Add tag" })).toHaveCount(1);
  const add = form.getByRole("button", { name: "Add tag" });

  const refusals: [string, string, string][] = [
    ["", "x", "Enter a key."],
    ["Campaign", "spring", 'The key "campaign" is reserved. Use "Link to campaign" above.'],
    [
      "two words",
      "",
      "A key has lower-case letters, digits, hyphens and underscores only, and starts with a letter or a digit.",
    ],
    ["Priority", "high", "This report already has that tag."],
  ];
  for (const [typedKey, typedValue, words] of refusals) {
    await key.fill(typedKey);
    await value.fill(typedValue);
    await add.click();
    await expect(form.getByRole("alert")).toHaveText([words]);
    await expect(form.getByRole("alert")).toHaveCSS("color", "rgb(255, 154, 143)");
    await expect(key).toHaveAttribute("aria-invalid", "true");
    await expect(key).toHaveCSS("border-color", "rgb(255, 154, 143)");
  }
  expect(writes(api)).toEqual([]);

  // "Cancel" closes the form and gives the focus back.
  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(form).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Add tag" })).toBeFocused();
  // Opened again, it is empty and says nothing.
  await page.keyboard.press("Enter");
  await expect(key).toHaveValue("");
  await expect(form.getByRole("alert")).toHaveCount(0);
});

test("'Add tag' sends the key in lower case and the value as typed; a key alone has no value", async ({
  page,
  api,
}) => {
  let stored = report();
  await open(page, api, { address: DETAILS });
  api.answer("get", "/reports/{report_id}", () => stored);
  let next = 40;
  api.answer("post", "/reports/{report_id}/tags", (call) => {
    const tag = call.body as { key: string; value: string | null };
    const tags = [...stored.tags, { id: (next += 1), ...tag }].sort((a, b) =>
      `${a.key}:${a.value ?? ""}`.localeCompare(`${b.key}:${b.value ?? ""}`),
    );
    stored = report({ tags });
    return tags;
  });
  const panel = details(page);
  const opener = panel.getByRole("button", { name: "Add tag" });
  await opener.click();
  const form = panel.locator("form");
  await form.getByRole("textbox", { name: "Key" }).fill("Sector");
  await form.getByRole("textbox", { name: "Value (optional)" }).fill(" Finance ");
  // Enter in a field adds the tag.
  await page.keyboard.press("Enter");
  await expect(panel.getByText(/^(priority|sector):/)).toHaveText([
    "priority:high",
    "sector:Finance",
    "sector:software",
  ]);
  const sent = api.calls("post", "/reports/{report_id}/tags");
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ params: { report_id: String(ID) }, query: {} });
  expect(sent[0]!.body).toEqual({ key: "sector", value: "Finance" });
  await expect(form).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect.poll(() => reads(api).length).toBe(2);
  expect(evidenceReads(api)).toHaveLength(1);

  // A key alone: the value is null.
  await opener.click();
  await form.getByRole("textbox", { name: "Key" }).fill("reviewed");
  await form.getByRole("button", { name: "Add tag" }).click();
  await expect(panel.getByText("reviewed", { exact: true })).toBeVisible();
  expect(api.calls("post", "/reports/{report_id}/tags")[1]!.body).toEqual({ key: "reviewed", value: null });
  await expect(panel.getByRole("button", { name: "Remove tag reviewed" })).toBeVisible();
});

test("a tag the service refuses: its words under the fields, with the field at fault outlined; what was typed stays", async ({
  page,
  api,
}) => {
  await open(page, api, { address: DETAILS });
  const panel = details(page);
  await panel.getByRole("button", { name: "Add tag" }).click();
  const form = panel.locator("form");
  const key = form.getByRole("textbox", { name: "Key" });
  const value = form.getByRole("textbox", { name: "Value (optional)" });
  const add = form.getByRole("button", { name: "Add tag" });
  await key.fill("sector");
  await value.fill("finance");

  // One request for two presses and Enter.
  const answer = held();
  api.answer("post", "/reports/{report_id}/tags", async () => {
    await answer.promise;
    return invalid([{ field: "body.value", message: `String should have at most 200 characters ${MARKUP}` }]);
  });
  await add.click();
  await expectBusy(add);
  await add.click({ force: true });
  await value.press("Enter");
  expect(api.calls("post", "/reports/{report_id}/tags")).toHaveLength(1);
  answer.release();
  await expect(form.getByRole("alert")).toHaveText([`String should have at most 200 characters ${MARKUP}`]);
  await expect(value).toHaveAttribute("aria-invalid", "true");
  await expect(key).toHaveAttribute("aria-invalid", "false");
  await expect(form.locator("img")).toHaveCount(0);

  // A refusal that names no field: the service's message.
  api.answer("post", "/reports/{report_id}/tags", () =>
    refuseInvalid("Campaign membership is not a tag: link the report to the campaign."),
  );
  await add.click();
  await expect(form.getByRole("alert")).toHaveText([
    "Campaign membership is not a tag: link the report to the campaign.",
  ]);
  await expect(value).not.toHaveAttribute("aria-invalid", "true");
  // The role, and a failure that may pass with the wait the service gave.
  api.answer("post", "/reports/{report_id}/tags", forbidden);
  await add.click();
  await expect(form.getByRole("alert")).toHaveText([NOT_ALLOWED]);
  api.answer("post", "/reports/{report_id}/tags", () => limited(20));
  await add.click();
  await expect(form.getByRole("status").filter({ hasText: "Too many requests." })).toHaveText(
    "Too many requests. This key has reached its request limit. Nothing was changed. Try again in 20 seconds.",
  );
  await expect(form.getByRole("alert")).toHaveCount(0);
  await expect(key).toHaveValue("sector");
  await expect(value).toHaveValue("finance");
  // A write that failed is not sent again by the page, and nothing was read again.
  expect(api.calls("post", "/reports/{report_id}/tags")).toHaveLength(4);
  expect(reads(api)).toHaveLength(1);

  // Escape closes the form and not the panel.
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("button", { name: "Add tag" })).toBeFocused();
});

function refuseInvalid(message: string) {
  return { ...invalid([]), json: { error: { code: "invalid_request", message, fields: null } } };
}

// The cluster.

test("the cluster picker lists the clusters with their reports; a choice saves at once", async ({
  page,
  api,
}) => {
  let stored = report();
  let clusters = CLUSTERS.map((one) => ({ ...one }));
  await open(page, api, { address: DETAILS, clusters });
  api.answer("get", "/reports/{report_id}", () => stored);
  api.answer("get", "/clusters", () => clusters);
  api.answer("put", "/reports/{report_id}/cluster", (call) => {
    const id = (call.body as { cluster_id: number | null }).cluster_id;
    const from = stored.cluster_id;
    clusters = clusters.map((one) => ({
      ...one,
      reports: one.reports + (one.id === id ? 1 : 0) - (one.id === from ? 1 : 0),
    }));
    const chosen = clusters.find((one) => one.id === id);
    stored = report({ cluster_id: id, cluster: chosen ? { id: chosen.id, name: chosen.name } : null });
    return reportOut(stored);
  });
  const panel = details(page);
  await expect(panel.getByText(/^Cluster:/)).toHaveText("Cluster: Build pipeline intrusions (3 reports)");
  const toggle = panel.getByRole("button", { name: "Change cluster" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const group = panel.getByRole("group", { name: "Cluster for this report" });
  await expect(group).toContainText("A report belongs to at most one cluster. Choosing one saves at once.");
  // The clusters as the service lists them, this report's marked; then "No cluster".
  await expect(group.getByRole("button")).toHaveText([
    "Hypervisor ransomware, autumn 20260 reports",
    "Mail tenant consent phishing2 reports",
    "Build pipeline intrusions3 reports, this one included",
    "No cluster",
  ]);
  await expect(group.getByRole("button", { pressed: true })).toHaveText([
    "Build pipeline intrusions3 reports, this one included",
  ]);
  await expect(group.getByRole("button", { pressed: true })).toHaveCSS("border-color", "rgb(242, 163, 58)");
  await expect(group.getByRole("link", { name: "Create a cluster on the Clusters page" })).toHaveAttribute(
    "href",
    "/app/clusters",
  );
  expect(api.calls("get", "/clusters").map((call) => call.query)).toEqual([{ limit: ["200"] }]);

  // The one it is in: the picker closes and nothing is sent.
  await group.getByRole("button", { name: /^Build pipeline intrusions/ }).click();
  await expect(group).toHaveCount(0);
  await expect(toggle).toBeFocused();
  expect(writes(api)).toEqual([]);

  // Another: saved at once, the line says so, and the clusters are read again.
  await toggle.click();
  await group.getByRole("button", { name: /^Mail tenant consent phishing/ }).click();
  await expect(panel.getByText(/^Cluster:/)).toHaveText("Cluster: Mail tenant consent phishing (3 reports)");
  const sent = api.calls("put", "/reports/{report_id}/cluster");
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ params: { report_id: String(ID) }, query: {} });
  expect(sent[0]!.body).toEqual({ cluster_id: 2 });
  await expect(group).toHaveCount(0);
  await expect(toggle).toBeFocused();
  await expect(panel.getByRole("link", { name: "Mail tenant consent phishing" })).toHaveAttribute(
    "href",
    "/app/clusters/2",
  );
  await expect.poll(() => reads(api).length).toBe(2);
  await expect.poll(() => api.calls("get", "/clusters").length).toBe(2);
  expect(evidenceReads(api)).toHaveLength(1);

  // "No cluster" takes it out: null.
  await toggle.click();
  await expect(group.getByRole("button", { pressed: true })).toHaveText([
    "Mail tenant consent phishing3 reports, this one included",
  ]);
  await group.getByRole("button", { name: "No cluster" }).click();
  await expect(panel.getByText("Not in a cluster", { exact: true })).toBeVisible();
  expect(api.calls("put", "/reports/{report_id}/cluster")[1]!.body).toEqual({ cluster_id: null });
  // The button now adds, and "No cluster" is the one marked.
  const adder = panel.getByRole("button", { name: "Add to a cluster" });
  await expect(adder).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(group.getByRole("button", { pressed: true })).toHaveText(["No cluster"]);
  await expect(group.getByRole("button").nth(1)).toHaveText("Mail tenant consent phishing2 reports");
  // Escape closes the picker first.
  await page.keyboard.press("Escape");
  await expect(group).toHaveCount(0);
  await expect(panel).toBeVisible();
  await expect(adder).toBeFocused();
});

test("a report in no cluster reads the clusters when the picker opens; a choice that fails says so in the picker", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let list: "down" | "empty" | "some" = "down";
  await signIn(page, api);
  answerReport(api, { report: report({ cluster: null, cluster_id: null }) });
  api.answer("get", "/clusters", () => (list === "down" ? down() : list === "empty" ? [] : CLUSTERS));
  await page.goto(DETAILS);
  const panel = details(page);
  await expect(panel.getByText("Not in a cluster", { exact: true })).toBeVisible();
  // Not asked for until the picker needs them.
  expect(api.calls("get", "/clusters")).toHaveLength(0);
  await panel.getByRole("button", { name: "Add to a cluster" }).click();
  const group = panel.getByRole("group", { name: "Cluster for this report" });
  // The list cannot be read: it says so in its place, with its wait.
  await expect(group.getByRole("status")).toContainText("The service is not available.");
  await expect(group.getByRole("status")).toContainText("The page tries again in 5 seconds.");
  await expect(group.getByRole("button", { name: "No cluster" })).toBeVisible();
  // No cluster exists: "No cluster" alone, and the way to make one.
  list = "empty";
  await page.clock.runFor(5000);
  await expect(group.getByRole("button")).toHaveText(["No cluster"]);
  await expect(group.getByRole("link", { name: "Create a cluster on the Clusters page" })).toBeVisible();
  list = "some";
  await group.getByRole("button", { name: "No cluster" }).click();
  await panel.getByRole("button", { name: "Add to a cluster" }).click();
  await expect.poll(() => api.calls("get", "/clusters").length).toBe(3);
  await expect(group.getByRole("button")).toHaveCount(4);

  // One request while the first is under way; then the service's refusal, beside.
  const answer = held();
  api.answer("put", "/reports/{report_id}/cluster", async () => {
    await answer.promise;
    return notFound(`Cluster ${MARKUP}`);
  });
  const first = group.getByRole("button").first();
  await first.click();
  await expectBusy(first);
  await first.click({ force: true });
  await group.getByRole("button", { name: /^Mail tenant/ }).click({ force: true });
  expect(api.calls("put", "/reports/{report_id}/cluster")).toHaveLength(1);
  answer.release();
  await expect(group.getByRole("alert")).toHaveText([`Cluster ${MARKUP} not found.`]);
  await expect(group.locator("img")).toHaveCount(0);
  await expect(panel.getByText("Not in a cluster", { exact: true })).toBeVisible();
  // Down: the notice in the picker, which stays open.
  api.answer("put", "/reports/{report_id}/cluster", down);
  await first.click();
  await expect(group.getByRole("status").filter({ hasText: "Nothing was changed." })).toBeVisible();
  await expect(group.getByRole("alert")).toHaveCount(0);
  await expect(group).toBeVisible();
});

test("a cluster that is not among those listed is still offered, without a number", async ({ page, api }) => {
  await open(page, api, {
    address: DETAILS,
    clusters: CLUSTERS,
    report: report({ cluster: { id: 77, name: "An older cluster" }, cluster_id: 77 }),
  });
  const panel = details(page);
  await panel.getByRole("button", { name: "Change cluster" }).click();
  const group = panel.getByRole("group", { name: "Cluster for this report" });
  await expect(group.getByRole("button")).toHaveText([
    "An older cluster",
    "Hypervisor ransomware, autumn 20260 reports",
    "Mail tenant consent phishing2 reports",
    "Build pipeline intrusions3 reports",
    "No cluster",
  ]);
  await expect(group.getByRole("button", { pressed: true })).toHaveText(["An older cluster"]);
});

// "Edit report details".

const edit = (page: Parameters<typeof dialog>[0]) => dialog(page, "Edit report details");

test("'Edit metadata' opens the dialog with the report's details; 'Save' sends only what changed", async ({
  page,
  api,
}) => {
  let stored = report();
  await open(page, api);
  api.answer("get", "/reports/{report_id}", () => stored);
  api.answer("patch", "/reports/{report_id}", (call) => {
    stored = report(call.body as Partial<ReturnType<typeof report>>);
    return reportOut(stored);
  });
  await choose(page, "Edit metadata");
  const form = edit(page);
  await expect(form).toContainText(
    "These are the details shown with the report. The text, its line numbers and the evidence are not changed.",
  );
  const name = form.getByRole("textbox", { name: "Title" });
  const publisher = form.getByRole("textbox", { name: "Publisher" });
  const published = form.getByLabel("Published on");
  await expect(name).toHaveValue(TITLE);
  await expect(publisher).toHaveValue("Sample Publisher Five");
  await expect(published).toHaveValue("2026-10-22");
  await expect(published).toHaveAttribute("type", "date");
  await expect(form.getByRole("button")).toHaveText(["Cancel", "Save"]);

  // Nothing changed: "Save" closes and sends nothing.
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toBeHidden();
  await expect(menuButton(page)).toBeFocused();
  expect(writes(api)).toEqual([]);

  // The title alone.
  await choose(page, "Edit metadata");
  await name.fill("  A new title  ");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toBeHidden();
  await expect(title(page)).toHaveText("A new title");
  expect(patches(api)).toHaveLength(1);
  expect(patches(api)[0]).toMatchObject({ params: { report_id: String(ID) }, query: {} });
  expect(patches(api)[0]!.body).toEqual({ title: "A new title" });
  await expect(menuButton(page)).toBeFocused();
  await expect.poll(() => reads(api).length).toBe(2);
  expect(evidenceReads(api)).toHaveLength(1);

  // The publisher and the date emptied: null clears each; the title, unchanged, is left out.
  await choose(page, "Edit metadata");
  await expect(name).toHaveValue("A new title");
  await publisher.fill("");
  await published.fill("");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toBeHidden();
  expect(patches(api)[1]!.body).toEqual({ publisher: null, published_on: null });
  await expect(main(page).locator("h1 + p")).toHaveText("Lazarus Group");

  // All three, by keyboard: Enter in a field saves.
  await menuButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(item(page, "Copy enriched Markdown")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(item(page, "Edit metadata")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(name).toBeFocused();
  await name.fill("Third title");
  await page.keyboard.press("Tab");
  await expect(publisher).toBeFocused();
  await publisher.fill("A publisher");
  await published.fill("2026-11-01");
  await published.press("Enter");
  await expect(form).toBeHidden();
  expect(patches(api)[2]!.body).toEqual({
    title: "Third title",
    publisher: "A publisher",
    published_on: "2026-11-01",
  });
  await expect(main(page).locator("h1 + p")).toHaveText("A publisher · published 2026-11-01 · Lazarus Group");
  await expect(menuButton(page)).toBeFocused();
});

test("'Cancel' and Escape close the dialog and send nothing; opened again it shows the report's details", async ({
  page,
  api,
}) => {
  await open(page, api);
  await choose(page, "Edit metadata");
  const form = edit(page);
  await form.getByRole("textbox", { name: "Title" }).fill("Typed and given up");
  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(form).toBeHidden();
  await expect(menuButton(page)).toBeFocused();
  await choose(page, "Edit metadata");
  await expect(form.getByRole("textbox", { name: "Title" })).toHaveValue(TITLE);
  await form.getByRole("textbox", { name: "Publisher" }).fill("Typed and given up");
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();
  await expect(menuButton(page)).toBeFocused();
  expect(writes(api)).toEqual([]);
  await expect(title(page)).toHaveText(TITLE);
});

test("details the service refuses: each field's message under its field, the rest beside 'Save'; a failure is the notice", async ({
  page,
  api,
}) => {
  await open(page, api);
  await choose(page, "Edit metadata");
  const form = edit(page);
  const name = form.getByRole("textbox", { name: "Title" });
  const publisher = form.getByRole("textbox", { name: "Publisher" });
  const save = form.getByRole("button", { name: "Save" });
  await name.fill("x".repeat(20));
  await publisher.fill("Another publisher");

  api.answer("patch", "/reports/{report_id}", () =>
    invalid([
      { field: "body.title", message: `Value error, must be one line ${MARKUP}` },
      { field: "body.publisher", message: "String should have at most 200 characters" },
      { field: "body.published_on", message: "Input should be a valid date" },
      { field: "body.unknown", message: "Extra inputs are not permitted" },
    ]),
  );
  await save.click();
  await expect(name).toHaveAccessibleDescription(`Value error, must be one line ${MARKUP}`);
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(publisher).toHaveAccessibleDescription("String should have at most 200 characters");
  await expect(form.getByLabel("Published on")).toHaveAccessibleDescription("Input should be a valid date");
  // What names no field of the form is beside the button.
  await expect(form.getByRole("alert")).toHaveText([
    `Value error, must be one line ${MARKUP}`,
    "String should have at most 200 characters",
    "Input should be a valid date",
    "Extra inputs are not permitted",
  ]);
  await expect(form.locator("img")).toHaveCount(0);
  await expect(form.locator("strong", { hasText: "bold" })).toHaveCount(0);
  await expect(form).toBeVisible();
  await expect(name).toHaveValue("x".repeat(20));

  // Gone meanwhile: the service's message beside the button; the report is read again.
  api.answer("patch", "/reports/{report_id}", () => conflict(`The report is being changed ${MARKUP}`));
  await save.click();
  await expect(form.getByRole("alert")).toHaveText([`The report is being changed ${MARKUP}`]);
  await expect(name).not.toHaveAttribute("aria-invalid", "true");
  await expect.poll(() => reads(api).length).toBe(2);
  // The role.
  api.answer("patch", "/reports/{report_id}", forbidden);
  await save.click();
  await expect(form.getByRole("alert")).toHaveText([NOT_ALLOWED]);
  // Passing failures: the notice at the top of the dialog, in the page's words.
  for (const [answer, words] of [
    [down, "The service is not available. Nothing was changed. Try again in a while."],
    [
      broken,
      "The service could not answer. This is a fault in the service, not in what you did. If it happens again, tell whoever runs it and give the time.",
    ],
    [
      () => limited(1),
      "Too many requests. This key has reached its request limit. Nothing was changed. Try again in 1 second.",
    ],
    [
      noAnswer,
      "No connection to the service. It is not known whether the change was stored. Read the page again before trying once more.",
    ],
  ] as const) {
    api.answer("patch", "/reports/{report_id}", answer);
    await save.click();
    await expect(form.getByRole("status")).toHaveText([words]);
    await expect(form.getByRole("alert")).toHaveCount(0);
  }
  // Seven presses, seven requests: none was sent again by the page.
  expect(patches(api)).toHaveLength(7);
  expect(patches(api).every((call) => JSON.stringify(call.body) === JSON.stringify(patches(api)[0]!.body))).toBe(true);
  await expect(name).toHaveValue("x".repeat(20));
  await expect(title(page)).toHaveText(TITLE);
  // The page behind has no notice of its own for it.
  await expect(topNotices(page)).toHaveCount(0);
});

test("a save is one request for two presses and Enter, and its button cannot be pressed while it is under way", async ({
  page,
  api,
}) => {
  await open(page, api);
  const answer = held();
  api.answer("patch", "/reports/{report_id}", async () => {
    await answer.promise;
    api.answer("get", "/reports/{report_id}", report({ title: "Saved once" }));
    return reportOut(report({ title: "Saved once" }));
  });
  await choose(page, "Edit metadata");
  const form = edit(page);
  const save = form.getByRole("button", { name: "Save" });
  await expectBusy(save, false);
  await form.getByRole("textbox", { name: "Title" }).fill("Saved once");
  await save.dblclick({ force: true });
  await expectBusy(save);
  await form.getByRole("textbox", { name: "Title" }).press("Enter");
  await save.click({ force: true });
  expect(patches(api)).toHaveLength(1);
  answer.release();
  await expect(form).toBeHidden();
  await expect(title(page)).toHaveText("Saved once");
  expect(patches(api)).toHaveLength(1);
});

test("a key refused on 'Save': the key dialog over the dialog, what was typed kept, nothing sent again until 'Save' is pressed", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await open(page, api);
  api.answer("patch", "/reports/{report_id}", unauthenticated);
  await choose(page, "Edit metadata", true);
  await page.clock.runFor(500);
  const form = edit(page);
  const name = form.getByRole("textbox", { name: "Title" });
  await name.fill("Typed before the key was lost");
  await form.getByRole("button", { name: "Save" }).click();
  await keyAsked(page);
  expect(await storedKey(page)).toBeNull();
  expect(patches(api)).toHaveLength(1);
  // Nothing of the refusal is shown in the dialog under the key dialog,
  // which stays with its text.
  const below = under(page, "Edit report details");
  await expect(below).toBeVisible();
  await expect(below.locator("[role=alert]")).toHaveCount(0);
  await expect(below.locator('input[type="text"]').first()).toHaveValue("Typed before the key was lost");

  // Escape closes the key dialog and nothing else, also when it arrives
  // in the dialog under it; without a key there is no "Save", and a line
  // says why.
  await escapeIn(below);
  await closes(page, keyDialog(page));
  await expect(form).toBeVisible();
  await expect(name).toHaveValue("Typed before the key was lost");
  await expect(form.getByRole("button", { name: "Save" })).toHaveCount(0);
  await expect(form.getByRole("status")).toHaveText(["No key is in use, so nothing can be changed here."]);
  // Enter in the field sends nothing either.
  await name.press("Enter");
  await page.clock.runFor(1000);
  expect(patches(api)).toHaveLength(1);

  // The line offers the key dialog, since the header is behind the dialog.
  // A reader's key: the text stays to be read, and cannot be saved.
  api.answer("get", "/keys/current", READER);
  await form.getByRole("button", { name: "Enter a key" }).click();
  await keyAsked(page);
  await enterKey(page, "ltdb_reader", READER);
  await expect(name).toHaveValue("Typed before the key was lost");
  await expect(form.getByRole("button", { name: "Save" })).toHaveCount(0);
  await expect(form.getByRole("status")).toHaveText([
    "This key cannot change anything here: an operator key is needed.",
  ]);
  await name.press("Enter");
  await page.clock.runFor(60_000);
  expect(patches(api)).toHaveLength(1);
  // The page behind follows the role too: closed, the dialog cannot be opened again.
  await form.getByRole("button", { name: "Cancel" }).click();
  await closes(page, form);
  await menuButton(page).click();
  await page.clock.runFor(500);
  await expect(page.getByRole("menuitem")).toHaveText(["Copy enriched Markdown"]);
});

test("after a key is refused and an operator's key entered, the dialog is as it was and 'Save' sends what was typed", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await open(page, api);
  let refuse = true;
  api.answer("patch", "/reports/{report_id}", (call) => {
    if (refuse) return unauthenticated();
    api.answer("get", "/reports/{report_id}", report(call.body as object));
    return reportOut(report(call.body as object));
  });
  await choose(page, "Edit metadata", true);
  await page.clock.runFor(500);
  const form = edit(page);
  await form.getByRole("textbox", { name: "Title" }).fill("Kept through the key dialog");
  await form.getByRole("button", { name: "Save" }).click();
  await keyAsked(page);
  refuse = false;
  await enterKey(page, "ltdb_another", OPERATOR);
  // The page read its state again with the new key; the write was not sent again.
  await expect.poll(() => reads(api).filter((call) => call.key === "ltdb_another").length).toBe(1);
  await page.clock.runFor(30_000);
  expect(patches(api)).toHaveLength(1);
  await expect(form).toBeVisible();
  await expect(form.getByRole("textbox", { name: "Title" })).toHaveValue("Kept through the key dialog");
  await form.getByRole("button", { name: "Save" }).click();
  await page.clock.runFor(500);
  await expect(title(page)).toHaveText("Kept through the key dialog");
  expect(patches(api)).toHaveLength(2);
  expect(patches(api)[1]).toMatchObject({
    key: "ltdb_another",
    body: { title: "Kept through the key dialog" },
  });
});

test("a save answered after the dialog was closed: a refusal is said under the header's buttons, a success is shown, and the dialog stays closed", async ({
  page,
  api,
}) => {
  await open(page, api);
  let answer = held<"refuse" | "down" | "store">();
  api.answer("patch", "/reports/{report_id}", async (call) => {
    const what = await answer.promise;
    return what === "refuse"
      ? invalid([{ field: "body.title", message: `Value error, must be one line ${MARKUP}` }])
      : what === "down"
        ? down()
        : stored(call.body as object);
  });
  const stored = (body: object) => {
    api.answer("get", "/reports/{report_id}", report(body));
    return reportOut(report(body));
  };
  const form = edit(page);
  async function saveAndClose(typed: string) {
    await choose(page, "Edit metadata");
    await form.getByRole("textbox", { name: "Title" }).fill(typed);
    await form.getByRole("button", { name: "Save" }).click();
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect(form).toBeHidden();
  }

  // Refused: the page says what was not done and why; the dialog is not opened again.
  await saveAndClose("Refused after closing");
  answer.release("refuse");
  await expect(said(page)).toHaveText([`The details were not saved. Value error, must be one line ${MARKUP}`]);
  await expect(main(page).locator("img")).toHaveCount(0);
  await expect(form).toBeHidden();
  await expect(title(page)).toHaveText(TITLE);
  // Opened again, the dialog has the report's title and no message.
  await choose(page, "Edit metadata");
  await expect(form.getByRole("textbox", { name: "Title" })).toHaveValue(TITLE);
  await expect(form.getByRole("alert")).toHaveCount(0);
  await page.keyboard.press("Escape");

  // A failure that may pass: the notice at the top of the page.
  answer = held();
  await saveAndClose("Down after closing");
  answer.release("down");
  await expect(topNotices(page)).toHaveText([
    "The service is not available. Nothing was changed. Try again in a while.",
  ]);
  await expect(form).toBeHidden();

  // Stored: the page shows it and reads the report again.
  answer = held();
  const before = reads(api).length;
  await saveAndClose("Stored after closing");
  answer.release("store");
  await expect(title(page)).toHaveText("Stored after closing");
  await expect.poll(() => reads(api).length).toBe(before + 1);
  await expect(form).toBeHidden();
});

test("a save answered after the page went on to another report shows nothing there, and writes nothing to it", async ({
  page,
  api,
}) => {
  await open(page, api, { address: DETAILS });
  const answer = held<boolean>();
  api.answer("patch", "/reports/{report_id}", async (call) => {
    const store = await answer.promise;
    return store ? reportOut(report(call.body as object)) : conflict("The report moved on.");
  });
  // The override, slow; meanwhile the reader goes on to the duplicate.
  const panel = details(page);
  await panel.getByRole("button", { name: "Override score" }).click();
  await panel.getByRole("spinbutton", { name: "Score, 0 to 1" }).fill("0.3");
  await panel.getByRole("button", { name: "Save" }).click();
  api.answer("get", "/reports/{report_id}", (call) =>
    report({ id: Number(call.params["report_id"]), title: "The duplicate", duplicates: [] }),
  );
  await panel.getByRole("link", { name: "report 171" }).click();
  // Unsaved text is asked about; it is given up.
  await page.getByRole("button", { name: "Leave without saving" }).click();
  await expect(page).toHaveURL(/\/app\/reports\/171$/);
  await expect(title(page)).toHaveText("The duplicate");
  await expect(cards(page)).toHaveCount(5);
  const before = api.log().length;
  const answered = page.waitForResponse((response) => response.request().method() === "PATCH");
  answer.release(false);
  await answered;
  await frames(page);
  // Nothing of it on this report: no message, no notice, no read, no write.
  await expect(said(page)).toHaveCount(0);
  await expect(topNotices(page)).toHaveCount(0);
  await expect(main(page).getByText("quality 0.91", { exact: true })).toBeVisible();
  expect(api.log().length).toBe(before);
  expect(patches(api).map((call) => call.params["report_id"])).toEqual([String(ID)]);
  // Its own forms start closed and empty.
  await page.getByRole("button", { name: "Report details" }).click();
  await expect(details(page).getByRole("spinbutton")).toHaveCount(0);
});

test("typed text is asked about before the page is left, and a poll does not replace it", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await signIn(page, api);
  answerReports(api);
  let shown = report({ latest_job: latestJob(435, "extraction", "running") });
  answerReport(api, {});
  api.answer("get", "/reports/{report_id}", () => shown);
  // From Reports, inside the application, so that Back stays in it.
  await page.goto("/app/reports");
  await page.getByRole("link", { name: TITLE }).click();
  await expect(cards(page)).toHaveCount(5);
  await choose(page, "Edit metadata", true);
  await page.clock.runFor(500);
  const form = edit(page);
  const name = form.getByRole("textbox", { name: "Title" });
  await name.fill("Typed and not saved");
  // The report is followed: another title arrives. The field keeps what was typed.
  shown = report({ title: "Changed elsewhere", latest_job: latestJob(435, "extraction", "running") });
  await page.clock.runFor(5000);
  await expect.poll(() => reads(api).length).toBeGreaterThan(1);
  await expect(page.locator("main h1")).toHaveText("Changed elsewhere");
  await expect(name).toHaveValue("Typed and not saved");

  // Back: the application asks. "Stay on the page" keeps the dialog and its text.
  await page.goBack();
  await page.clock.runFor(500);
  const leave = page.getByRole("dialog", { name: "Leave this page?" });
  await expect(leave).toBeVisible();
  await leave.getByRole("button", { name: "Stay on the page" }).click();
  await page.clock.runFor(500);
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}$`));
  await expect(name).toHaveValue("Typed and not saved");
  // The browser is asked to warn before a reload.
  expect(await beforeUnloadAsks(page)).toBe(true);
  // "Leave without saving" leaves; nothing was written.
  await page.goBack();
  await page.clock.runFor(500);
  await leave.getByRole("button", { name: "Leave without saving" }).click();
  await page.clock.runFor(500);
  await expect(page).toHaveURL(/\/app\/reports$/);
  expect(writes(api)).toEqual([]);
  // With nothing typed, nothing is asked.
  await page.goForward();
  await expect(cards(page)).toHaveCount(5);
  expect(await beforeUnloadAsks(page)).toBe(false);
});

// "Delete this report?".

const remove = (page: Parameters<typeof dialog>[0]) => dialog(page, "Delete this report?");

test("'Delete report' asks first, says what goes, and on success goes to Reports", async ({ page, api }) => {
  await signIn(page, api);
  // Reports, as the service lists them once the report is gone.
  answerReports(api, { rows: SAMPLE.filter((row) => row.id !== ID) });
  answerReport(api, {
    report: report({ campaigns: [{ id: 6, name: "December", status: "planned", behaviors: 0, superseded_behaviors: 0 }] }),
  });
  api.answer("delete", "/reports/{report_id}", () => empty());
  await page.goto("/app/reports?state=ready");
  await page.goto(ADDRESS);
  await expect(cards(page)).toHaveCount(5);
  await menuButton(page).click();
  // The item that deletes: last, red, under a rule.
  await expect(item(page, "Delete report")).toHaveCSS("color", "rgb(255, 163, 163)");
  await expect(item(page, "Delete report")).toHaveCSS("border-top-color", "rgb(58, 67, 82)");
  await item(page, "Delete report").click();
  const asking = remove(page);
  await expect(asking.locator("p")).toHaveText([`"${TITLE}" is removed for good. This cannot be undone.`]);
  await expect(asking.getByRole("listitem")).toHaveText([
    "The original file, the text, the figures, every extraction, 31 behaviors, their mappings and the search entries are deleted.",
    "Its links to 1 campaign and the behavior links in them are removed.",
    "Briefs that cite it keep their content. Their references to this report are marked as lost.",
    "A job running for this report is stopped.",
  ]);
  await expect(asking.getByRole("button")).toHaveText(["Keep the report", "Delete report"]);
  // "Keep the report" and Escape keep it: nothing is sent.
  await asking.getByRole("button", { name: "Keep the report" }).click();
  await expect(asking).toBeHidden();
  await expect(menuButton(page)).toBeFocused();
  await choose(page, "Delete report");
  await page.keyboard.press("Escape");
  await expect(asking).toBeHidden();
  await expect(menuButton(page)).toBeFocused();
  expect(writes(api)).toEqual([]);

  // By keyboard: the last item of the menu, then the dialog's red button.
  await page.keyboard.press("Enter");
  await expect(item(page, "Copy enriched Markdown")).toBeFocused();
  for (let step = 0; step < 6; step += 1) await page.keyboard.press("ArrowDown");
  await expect(item(page, "Delete report")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(asking).toBeVisible();
  await asking.getByRole("button", { name: "Delete report" }).focus();
  await page.keyboard.press("Enter");
  // Reports, where the report is no longer listed.
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Report inventory · newest first");
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByRole("link", { name: TITLE })).toHaveCount(0);
  const sent = api.calls("delete", "/reports/{report_id}");
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ params: { report_id: String(ID) }, query: {}, body: null });
  // The deleted report's address is not left in the history: Back is the page before it.
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/reports\?state=ready$/);
});

test("a delete that fails keeps the report and says why in the dialog; one request for two presses", async ({
  page,
  api,
}) => {
  await open(page, api, { report: report({ title: `Title ${MARKUP}`, summary: null, campaigns: [] }) });
  await choose(page, "Delete report");
  const asking = remove(page);
  // The title as text; with no summary and no campaign, the other sentences.
  await expect(asking.locator("p")).toHaveText([`"Title ${MARKUP}" is removed for good. This cannot be undone.`]);
  await expect(asking.locator("img")).toHaveCount(0);
  await expect(asking.getByRole("listitem").first()).toHaveText(
    "The original file, the text, the figures and everything extracted from them are deleted.",
  );
  await expect(asking.getByRole("listitem").nth(1)).toHaveText(
    "Its links to campaigns, if it had any, are removed.",
  );
  const answer = held();
  api.answer("delete", "/reports/{report_id}", async () => {
    await answer.promise;
    return down();
  });
  const button = asking.getByRole("button", { name: "Delete report" });
  await button.dblclick({ force: true });
  await expectBusy(button);
  await button.click({ force: true });
  expect(api.calls("delete", "/reports/{report_id}")).toHaveLength(1);
  answer.release();
  await expect(asking.getByRole("status")).toHaveText([
    "The service is not available. Nothing was changed. Try again in a while.",
  ]);
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}$`));
  api.answer("delete", "/reports/{report_id}", forbidden);
  await button.click();
  await expect(asking.getByRole("alert")).toHaveText([NOT_ALLOWED]);
  await expect(asking.getByRole("status")).toHaveCount(0);
  expect(api.calls("delete", "/reports/{report_id}")).toHaveLength(2);
  await expect(asking).toBeVisible();
});

test("a report deleted elsewhere: the service says it is not found, and the page says the report is gone", async ({
  page,
  api,
}) => {
  await open(page, api);
  await choose(page, "Delete report");
  api.answer("delete", "/reports/{report_id}", () => notFound());
  api.answer("get", "/reports/{report_id}", () => notFound());
  await remove(page).getByRole("button", { name: "Delete report" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Report ${ID} was not found`);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/app/reports/${ID}$`));
});

test("a delete answered after the page went on to another report does not leave that report", async ({
  page,
  api,
}) => {
  await open(page, api, { address: DETAILS });
  const answer = held();
  api.answer("delete", "/reports/{report_id}", async () => {
    await answer.promise;
    return empty();
  });
  // Asked for, then closed; the reader goes on to the duplicate.
  await details(page).getByRole("button", { name: "Close" }).click();
  await choose(page, "Delete report");
  await remove(page).getByRole("button", { name: "Delete report" }).click();
  await remove(page).getByRole("button", { name: "Keep the report" }).click();
  api.answer("get", "/reports/{report_id}", (call) =>
    report({ id: Number(call.params["report_id"]), title: "The duplicate", duplicates: [] }),
  );
  await page.getByRole("button", { name: "Report details" }).click();
  await details(page).getByRole("link", { name: "report 171" }).click();
  await expect(title(page)).toHaveText("The duplicate");
  const answered = page.waitForResponse((response) => response.request().method() === "DELETE");
  answer.release();
  await answered;
  await frames(page);
  await expect(page).toHaveURL(/\/app\/reports\/171$/);
  await expect(title(page)).toHaveText("The duplicate");
  expect(api.calls("delete", "/reports/{report_id}").map((call) => call.params["report_id"])).toEqual([
    String(ID),
  ]);
});

// The roles, and a key lost.

for (const who of [READER, SUBMITTER]) {
  test(`a ${who.role} is offered nothing that changes the report`, async ({ page, api }) => {
    await open(page, api, {
      who,
      address: DETAILS,
      evidence: evidence("remapped"),
      report: report({ campaigns: [{ id: 6, name: "December", status: "planned", behaviors: 0, superseded_behaviors: 0 }] }),
    });
    const panel = details(page);
    // The panel shows everything and has the cross alone.
    await expect(panel).toContainText("Linked to 1 campaign");
    await expect(panel.getByText(/^(priority|sector):/)).toHaveText(["priority:high", "sector:software"]);
    await expect(panel.getByRole("button")).toHaveText([""]);
    await panel.getByRole("button", { name: "Close" }).click();
    // The header: no campaigns button; the menu has the copy alone.
    await expect(main(page).getByRole("button", { name: /campaign/i })).toHaveCount(0);
    await menuButton(page).click();
    await expect(page.getByRole("menuitem")).toHaveText(["Copy enriched Markdown"]);
    await page.keyboard.press("Escape");
    // The notice of mappings to check shows them, and offers no re-run.
    await expect(main(page).getByRole("link", { name: "Show them" })).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Re-run technique mapping" })).toHaveCount(0);
    expect(writes(api)).toEqual([]);
  });
}

test("a report that is not ready offers no re-run; its details, its campaigns and its deletion are offered", async ({
  page,
  api,
}) => {
  await open(page, api, { report: unready("awaiting_review") });
  await expect(main(page).getByRole("button", { name: "Link to campaign" })).toBeVisible();
  await menuButton(page).click();
  await expect(page.getByRole("menuitem")).toHaveText([
    "Copy enriched Markdown",
    "Edit metadata",
    "Download original PDF",
    "Jobs for this report",
    "Delete report",
  ]);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Report details" }).click();
  await expect(details(page).getByRole("button")).toHaveText([
    "",
    "Override score",
    "Link to campaign",
    "Change cluster",
    "Remove",
    "Remove",
    "Add tag",
  ]);
});

test("a key lost while the tag form is open: what was typed stays, nothing writes, and a line says why", async ({
  page,
  api,
}) => {
  await stopClock(page);
  await open(page, api, { address: DETAILS });
  api.answer("post", "/reports/{report_id}/tags", unauthenticated);
  const panel = details(page);
  await panel.getByRole("button", { name: "Add tag" }).click();
  const form = panel.locator("form");
  await form.getByRole("textbox", { name: "Key" }).fill("sector");
  await form.getByRole("textbox", { name: "Value (optional)" }).fill("finance");
  await form.getByRole("button", { name: "Add tag" }).click();
  await keyAsked(page);
  await page.keyboard.press("Escape");
  await closes(page, keyDialog(page));
  await expect(noKey(page)).toBeVisible();
  // The panel is as it was, without what writes.
  await expect(form.getByRole("textbox", { name: "Key" })).toHaveValue("sector");
  await expect(form.getByRole("textbox", { name: "Value (optional)" })).toHaveValue("finance");
  await expect(form.getByRole("status")).toHaveText(["No key is in use, so nothing can be changed here."]);
  await expect(panel.getByRole("button")).toHaveText(["", "Enter a key", "Cancel"]);
  await expect(form.getByRole("alert")).toHaveCount(0);
  expect(api.calls("post", "/reports/{report_id}/tags")).toHaveLength(1);

  // An operator's key: the buttons are back, and "Add tag" sends it once.
  api.answer("post", "/reports/{report_id}/tags", () => {
    const tags = [...report().tags, { id: 50, key: "sector", value: "finance" }];
    api.answer("get", "/reports/{report_id}", report({ tags }));
    return tags;
  });
  await form.getByRole("button", { name: "Enter a key" }).click();
  await keyAsked(page);
  await enterKey(page, "ltdb_another", OPERATOR);
  await page.clock.runFor(10_000);
  expect(api.calls("post", "/reports/{report_id}/tags")).toHaveLength(1);
  await expect(form.getByRole("textbox", { name: "Key" })).toHaveValue("sector");
  await form.getByRole("button", { name: "Add tag" }).click();
  await expect(panel.getByText("sector:finance", { exact: true })).toBeVisible();
  expect(api.calls("post", "/reports/{report_id}/tags")).toHaveLength(2);
  expect(api.calls("post", "/reports/{report_id}/tags")[1]).toMatchObject({
    key: "ltdb_another",
    body: { key: "sector", value: "finance" },
  });
});

test("a write does not cut short the wait of a read: the report is read again when its wait is over", async ({
  page,
  api,
}) => {
  await stopClock(page);
  let answer: "ok" | "limited" = "ok";
  let stored = report({ latest_job: latestJob(435, "extraction", "running") });
  await signIn(page, api);
  answerReport(api, {});
  api.answer("get", "/reports/{report_id}", () => (answer === "limited" ? limited(60) : stored));
  api.answer("delete", "/reports/{report_id}/tags/{tag_id}", () => {
    stored = report({ tags: [stored.tags[0]!], latest_job: latestJob(435, "extraction", "running") });
    return empty();
  });
  await page.goto(DETAILS);
  const panel = details(page);
  await expect(panel).toBeVisible();
  // A poll is refused: the service asks for a minute.
  answer = "limited";
  await page.clock.runFor(5000);
  await expect.poll(() => reads(api).length).toBe(2);
  // A tag is removed meanwhile: the page shows it, and does not ask the report again yet.
  await panel.getByRole("button", { name: "Remove tag sector:software" }).click();
  await expect(panel.getByText(/^(priority|sector):/)).toHaveText(["priority:high"]);
  await page.clock.runFor(50_000);
  expect(reads(api)).toHaveLength(2);
  expect(evidenceReads(api)).toHaveLength(1);
  // The wait over, the read is made, and says what the service has.
  answer = "ok";
  await page.clock.runFor(10_000);
  await expect.poll(() => reads(api).length).toBe(3);
  await expect(panel.getByText(/^(priority|sector):/)).toHaveText(["priority:high"]);
});
