// The tags of a brief: the list of briefs by tag, "Add tag" and removing a
// tag, with what must not happen: a write sent twice, a late answer shown
// on another brief, a wait cut short, a write under a lesser key.
import { EARLIER, ID, NOVEMBER, Service, tagged, TAGGED } from "./data/briefs";
import { READER, SUBMITTER } from "./data/keys";
import { empty, expect, held, keyDialog, test, TEST_KEY } from "./fixtures";
import {
  addTag,
  address,
  briefReads,
  broken,
  conflict,
  down,
  enterKey,
  expectBusy,
  field,
  forbidden,
  head,
  invalid,
  keyAsked,
  limited,
  MARKUP,
  NOT_ALLOWED,
  notFound,
  notices,
  open,
  removeTag,
  said,
  tagAdds,
  tagButton,
  tagButtons,
  tagForm,
  taggedReads,
  tagPanel,
  tagRemovals,
  tagRows,
  title,
  unauthenticated,
  until,
  writes,
} from "./support/briefPage";

const submit = (page: import("@playwright/test").Page) => tagForm(page).locator("button[type=submit]");
const formAlert = (page: import("@playwright/test").Page) => tagForm(page).locator("span[role=alert]");
const key = (page: import("@playwright/test").Page) => field(tagForm(page), "Key");
const value = (page: import("@playwright/test").Page) => field(tagForm(page), "Value (optional)");

test("a tag opens the list of briefs that carry it, by mouse and by keyboard; it is in the address", async ({
  page,
  api,
}) => {
  await open(page, api);
  await expect(tagPanel(page)).toHaveCount(0);
  await tagButton(page, "priority:high").click();
  await expect(tagButton(page, "priority:high")).toHaveAttribute("aria-expanded", "true");
  await expect(tagButton(page, "status:reviewed")).toHaveAttribute("aria-expanded", "false");
  await expect(tagButton(page, "priority:high").locator("span")).toHaveCSS("border-top-color", "rgb(242, 163, 58)");
  await expect(tagPanel(page).locator("h2")).toHaveText("Briefs tagged priority:high");
  await expect(tagRows(page)).toHaveText([
    `${NOVEMBER} · version 3this brief · drafted 2026-11-09`,
    "September 2026 · Cloud storage exfiltration · version 4drafted 2026-09-22",
  ]);
  await expect(tagRows(page).nth(0)).toHaveAttribute("href", `/app/briefs/${ID}?tag=31`);
  await expect(tagRows(page).nth(0)).toHaveAttribute("aria-current", "page");
  await expect(tagRows(page).nth(1)).toHaveAttribute("href", "/app/briefs/172?tag=31");
  await expect(tagPanel(page).locator("> span").last()).toHaveText("Newest first.");
  await expect.poll(() => page.url()).toMatch(/\/app\/briefs\/193\?tag=31$/);
  expect(taggedReads(api).map((call) => [call.method, call.path, call.query])).toEqual([
    ["get", "/tags/31/briefs", { limit: ["200"] }],
  ]);

  // The same tag again closes it; Enter and Space on the other open and close it.
  await tagButton(page, "priority:high").click();
  await expect(tagPanel(page)).toHaveCount(0);
  await expect.poll(() => page.url()).toMatch(/\/app\/briefs\/193$/);
  await tagButton(page, "status:reviewed").focus();
  await page.keyboard.press("Enter");
  await expect(tagPanel(page).locator("h2")).toHaveText("Briefs tagged status:reviewed");
  await expect(tagRows(page)).toHaveCount(3);
  await expect(tagButton(page, "status:reviewed")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(tagPanel(page)).toHaveCount(0);
  // Opening a tag adds nothing to the history: Back leaves the page.
  expect(briefReads(api)).toHaveLength(1);
  expect(writes(api)).toEqual([]);
});

test("another tag pressed while one is open shows its own list; an answer for the first that arrives late is not shown", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const gate = held<void>();
  api.answer("get", "/tags/{tag_id}/briefs", async (call) => {
    const id = Number(call.params["tag_id"]);
    if (id === 31) await gate.promise;
    return structuredClone(service.tagged.get(id)!);
  });
  await tagButton(page, "priority:high").click();
  await expect(tagPanel(page).locator("[role=status]")).toHaveText("Loading the briefs…");
  await tagButton(page, "status:reviewed").click();
  await expect(tagPanel(page).locator("h2")).toHaveText("Briefs tagged status:reviewed");
  await expect(tagRows(page)).toHaveCount(3);
  await expect.poll(() => taggedReads(api)[0]!.aborted).toBe(true);
  gate.release();
  await page.waitForTimeout(300);
  await expect(tagRows(page)).toHaveCount(3);
  await expect(tagPanel(page)).toHaveCount(1);
  await expect.poll(() => page.url()).toMatch(/\?tag=32$/);
});

test("the address opens the list; a row leads to its brief with the list open there; a tag the brief does not carry opens nothing", async ({
  page,
  api,
}) => {
  await open(page, api, { address: address(ID, "?tag=32") });
  await expect(tagPanel(page).locator("h2")).toHaveText("Briefs tagged status:reviewed");
  await expect(tagRows(page)).toHaveText([
    `${NOVEMBER} · version 3this brief · drafted 2026-11-09`,
    `${NOVEMBER} · version 2drafted 2026-11-05`,
    "July 2026 · Web shell persistence · version 1drafted 2026-07-10",
  ]);
  // The fixture's version 2 carries priority:high alone.
  await tagRows(page).nth(1).click();
  await expect(title(page)).toHaveText("Emulation brief · version 2");
  // It does not carry tag 32 here: nothing is open, nothing is asked for it, and the address drops it.
  await expect(tagPanel(page)).toHaveCount(0);
  await expect.poll(() => page.url()).toMatch(new RegExp(`/app/briefs/${EARLIER}$`));
  expect(taggedReads(api)).toHaveLength(1);

  // A tag in the address that is no number.
  await page.goto(address(ID, "?tag=abc"));
  await expect(title(page)).toHaveText("Emulation brief · version 3");
  await expect(tagPanel(page)).toHaveCount(0);
  await expect.poll(() => page.url()).toMatch(new RegExp(`/app/briefs/${ID}$`));
  await page.waitForTimeout(200);
  expect(taggedReads(api)).toHaveLength(1);
});

test("the list: loading, a failure in its place that is tried again, a tag that is gone, an empty list, a full one, and markup as text", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { timed: true });
  let answer: "down" | "gone" | "empty" | "full" | "markup" = "down";
  api.answer("get", "/tags/{tag_id}/briefs", () => {
    if (answer === "down") return down();
    if (answer === "gone") return notFound("Tag");
    if (answer === "empty") return [];
    if (answer === "markup") return [tagged(700, 1, 9, MARKUP, "2026-01-02T12:00:00Z")];
    return Array.from({ length: 200 }, (_, index) => tagged(1000 - index, 1, 9, "Many", "2026-01-02T12:00:00Z"));
  });
  await tagButton(page, "priority:high").click();
  await expect(tagPanel(page).locator("[role=status]")).toHaveText(
    /^The service is not available\. Nothing was changed\. The page tries again in \d seconds?\.Try again now$/,
  );
  await expect(tagPanel(page).locator("h2")).toHaveText("Briefs tagged priority:high");
  await expect(notices(page)).toHaveCount(0);
  answer = "markup";
  await until(page, () => expect(taggedReads(api)).toHaveLength(2));
  await expect(tagRows(page)).toHaveText([`${MARKUP} · version 1drafted 2026-01-02`]);
  await expect(tagPanel(page).locator("img, strong")).toHaveCount(0);
  await expect(tagRows(page)).toHaveAttribute("href", "/app/briefs/700?tag=31");

  answer = "gone";
  await tagButton(page, "status:reviewed").click();
  await expect(tagPanel(page).locator("p[role=alert]")).toHaveText("Tag not found.");
  await expect(tagRows(page)).toHaveCount(0);

  answer = "empty";
  await tagButton(page, "priority:high").click();
  await expect(tagPanel(page).locator("> span")).toHaveText(["No brief carries this tag now.", "Newest first."]);

  answer = "full";
  await tagButton(page, "status:reviewed").click();
  await expect(tagRows(page)).toHaveCount(200);
  await expect(tagPanel(page).locator("> span").last()).toHaveText(
    "Newest first. The newest 200 are listed.",
  );
  void service;
});

test("'Add tag' opens the report's form; it refuses what it can itself, and 'Cancel' closes it with the focus back", async ({
  page,
  api,
}) => {
  await open(page, api);
  await addTag(page).click();
  await expect(key(page)).toBeFocused();
  await expect(tagForm(page).locator("label")).toHaveText(["Key", "Value (optional)"]);
  await expect(tagForm(page)).toContainText(
    'A key has lower-case letters, digits, hyphens and underscores; capitals are turned into lower case. A key alone is a plain tag. The key "campaign" is reserved.',
  );
  await expect(tagForm(page).locator("button")).toHaveText(["Add tag", "Cancel"]);
  // "Add tag" itself is the form's now.
  await expect(head(page).locator("button", { hasText: /^Add tag$/ })).toHaveCount(1);

  await submit(page).click();
  await expect(formAlert(page)).toHaveText("Enter a key.");
  await expect(key(page)).toHaveAttribute("aria-invalid", "true");
  await key(page).fill("Campaign");
  await page.keyboard.press("Enter");
  await expect(formAlert(page)).toHaveText('The key "campaign" is reserved: a brief belongs to its campaign.');
  await key(page).fill("two words");
  await submit(page).click();
  await expect(formAlert(page)).toHaveText(
    "A key has lower-case letters, digits, hyphens and underscores only, and starts with a letter or a digit.",
  );
  await key(page).fill("PRIORITY");
  await value(page).fill(" high ");
  await submit(page).click();
  await expect(formAlert(page)).toHaveText("This brief already has that tag.");
  expect(writes(api)).toEqual([]);

  await tagForm(page).locator("button", { hasText: "Cancel" }).click();
  await expect(tagForm(page)).toHaveCount(0);
  await expect(addTag(page)).toBeFocused();
  // Opened again it is empty.
  await addTag(page).click();
  await expect(key(page)).toHaveValue("");
  await expect(formAlert(page)).toHaveCount(0);
});

test("'Add tag' sends the tag once, shows it at once, reads the brief again and closes; a new tag and one that exists", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  const gate = held<void>();
  api.answer("post", "/briefs/{brief_id}/tags", async (call) => {
    await gate.promise;
    return service.add(ID, call.body as { key: string; value?: string | null });
  });
  await addTag(page).click();
  await key(page).fill("Sector");
  await value(page).fill("  Finance ");
  await submit(page).click();
  await expectBusy(submit(page));
  // A second press, Enter in a field and a press on the busy button send nothing more.
  await submit(page).click({ force: true });
  await submit(page).dblclick({ force: true });
  await value(page).press("Enter");
  await key(page).press("Enter");
  await expect.poll(() => tagAdds(api).length).toBe(1);
  // What was typed stays while the request is under way.
  await expect(key(page)).toHaveValue("Sector");
  gate.release();
  await expect(tagForm(page)).toHaveCount(0);
  await expect(tagButtons(page)).toHaveText(["priority:high", "sector:Finance", "status:reviewed"]);
  await expect(addTag(page)).toBeFocused();
  const sent = tagAdds(api);
  expect(sent).toHaveLength(1);
  expect([sent[0]!.method, sent[0]!.path, sent[0]!.query]).toEqual(["post", `/briefs/${ID}/tags`, {}]);
  expect(sent[0]!.body).toEqual({ key: "sector", value: "Finance" });
  expect(sent[0]!.key).toBe(TEST_KEY);
  // The brief is read again after the write.
  await expect.poll(() => briefReads(api).length).toBe(2);

  // A key alone, and a tag the service already has (it gives its ID).
  api.answer("post", "/briefs/{brief_id}/tags", (call) =>
    service.add(ID, call.body as { key: string; value?: string | null }),
  );
  await addTag(page).click();
  await key(page).fill("exercise");
  await page.keyboard.press("Enter");
  await expect(tagButtons(page)).toHaveText(["exercise", "priority:high", "sector:Finance", "status:reviewed"]);
  expect(tagAdds(api)[1]!.body).toEqual({ key: "exercise", value: null });
  expect(writes(api)).toEqual([`POST /briefs/${ID}/tags`, `POST /briefs/${ID}/tags`]);

  // The new tag's list has this brief, and the brief that carried it before.
  await tagButton(page, "exercise").click();
  await expect(tagRows(page)).toHaveText([
    `${NOVEMBER} · version 3this brief · drafted 2026-11-09`,
    "July 2026 · Web shell persistence · version 1drafted 2026-07-10",
  ]);
  expect(taggedReads(api).at(-1)!.path).toBe("/tags/35/briefs");
});

test("a tag added while another tag's list is open: the list is read again", async ({ page, api }) => {
  await open(page, api, { address: address(ID, "?tag=31") });
  await expect(tagRows(page)).toHaveCount(2);
  await addTag(page).click();
  await key(page).fill("reviewed");
  await submit(page).click();
  await expect(tagButtons(page)).toHaveText(["priority:high", "reviewed", "status:reviewed"]);
  await expect.poll(() => taggedReads(api).length).toBe(2);
  await expect(tagPanel(page).locator("h2")).toHaveText("Briefs tagged priority:high");
  await expect(tagRows(page)).toHaveCount(2);
});

test("the service's refusals of a tag: under the fields in its words, with the field outlined; a failure that may pass as the notice in the form", async ({
  page,
  api,
}) => {
  await open(page, api);
  await addTag(page).click();
  await key(page).fill("sector");
  await value(page).fill("x");

  api.answer("post", "/briefs/{brief_id}/tags", () =>
    invalid("The request is not valid.", [{ field: "body.value", message: `Not one line. ${MARKUP}` }]),
  );
  await submit(page).click();
  await expect(formAlert(page)).toHaveText(`Not one line. ${MARKUP}`);
  await expect(tagForm(page).locator("img, strong")).toHaveCount(0);
  await expect(value(page)).toHaveAttribute("aria-invalid", "true");
  await expect(key(page)).toHaveAttribute("aria-invalid", "false");
  await expectBusy(submit(page), false);

  api.answer("post", "/briefs/{brief_id}/tags", () =>
    invalid("Campaign membership is not a tag: link the report to the campaign."),
  );
  await submit(page).click();
  await expect(formAlert(page)).toHaveText(
    "Campaign membership is not a tag: link the report to the campaign.",
  );

  api.answer("post", "/briefs/{brief_id}/tags", forbidden);
  await submit(page).click();
  await expect(formAlert(page)).toHaveText(NOT_ALLOWED);

  for (const [answer, words] of [
    [down, /^The service is not available\./],
    [broken, /^The service could not answer\./],
    [() => limited(30), /^Too many requests\./],
  ] as const) {
    api.answer("post", "/briefs/{brief_id}/tags", answer);
    await submit(page).click();
    await expect(tagForm(page).locator("[role=status]")).toHaveText(words);
    await expect(formAlert(page)).toHaveCount(0);
  }
  // Each press sent one request, none was sent again by the page, and what was typed stayed.
  await page.waitForTimeout(300);
  expect(tagAdds(api)).toHaveLength(6);
  await expect(key(page)).toHaveValue("sector");
  await expect(value(page)).toHaveValue("x");
  await expect(tagButtons(page)).toHaveText(["priority:high", "status:reviewed"]);
});

test("the open tag is removed by 'Remove this tag from the brief': one request, the tag gone at once, the panel closed, the focus on 'Add tag'", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { address: address(ID, "?tag=31") });
  const gate = held<void>();
  api.answer("delete", "/briefs/{brief_id}/tags/{tag_id}", async () => {
    await gate.promise;
    service.remove(ID, 31);
    return empty();
  });
  await expect(removeTag(page)).toBeVisible();
  await removeTag(page).click();
  await expectBusy(removeTag(page));
  await removeTag(page).click({ force: true });
  await removeTag(page).dblclick({ force: true });
  await removeTag(page).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  await expect.poll(() => tagRemovals(api).length).toBe(1);
  // Closed and opened again while it is under way: still one request.
  await tagButton(page, "priority:high").click();
  await expect(tagPanel(page)).toHaveCount(0);
  await tagButton(page, "priority:high").click();
  await expectBusy(removeTag(page));
  await removeTag(page).click({ force: true });
  gate.release();
  await expect(tagButtons(page)).toHaveText(["status:reviewed"]);
  await expect(tagPanel(page)).toHaveCount(0);
  await expect.poll(() => page.url()).toMatch(/\/app\/briefs\/193$/);
  const sent = tagRemovals(api);
  expect(sent).toHaveLength(1);
  expect([sent[0]!.method, sent[0]!.path, sent[0]!.query, sent[0]!.body]).toEqual([
    "delete",
    `/briefs/${ID}/tags/31`,
    {},
    null,
  ]);
  await expect.poll(() => briefReads(api).length).toBe(2);
  expect(writes(api)).toEqual([`DELETE /briefs/${ID}/tags/31`]);

  // The other tag, by keyboard: the focus goes to "Add tag" when its button is gone.
  api.answer("delete", "/briefs/{brief_id}/tags/{tag_id}", () => {
    service.remove(ID, 32);
    return empty();
  });
  await tagButton(page, "status:reviewed").click();
  await removeTag(page).focus();
  await page.keyboard.press("Enter");
  await expect(tagButtons(page)).toHaveCount(0);
  await expect(addTag(page)).toBeFocused();
  expect(tagRemovals(api).map((call) => call.path)).toEqual([`/briefs/${ID}/tags/31`, `/briefs/${ID}/tags/32`]);
});

test("a tag that is no longer on the brief: the service's words, nothing more is sent, and the brief read again has it gone", async ({
  page,
  api,
}) => {
  const service = await open(page, api, { address: address(ID, "?tag=31") });
  const gate = held<void>();
  // Another client took the tag off.
  service.remove(ID, 31);
  api.answer("get", "/briefs/{brief_id}", async () => {
    await gate.promise;
    return structuredClone(service.brief);
  });
  await removeTag(page).click();
  await expect(tagPanel(page).locator("div [role=alert]")).toHaveText("Tag on this brief not found.");
  // Recorded at once: the button cannot send again, nor can "Add tag".
  await expectBusy(removeTag(page));
  await removeTag(page).click({ force: true });
  await addTag(page).click();
  await key(page).fill("sector");
  await expectBusy(submit(page));
  await submit(page).click({ force: true });
  await key(page).press("Enter");
  await page.waitForTimeout(200);
  expect(writes(api)).toEqual([`DELETE /briefs/${ID}/tags/31`]);
  // The brief, read again, is what the service has: the tag and its panel are gone, and the form sends again.
  gate.release();
  await expect(tagButtons(page)).toHaveText(["status:reviewed"]);
  await expect(tagPanel(page)).toHaveCount(0);
  await expectBusy(submit(page), false);
  await expect(key(page)).toHaveValue("sector");
  await submit(page).click();
  await expect(tagButtons(page)).toHaveText(["sector", "status:reviewed"]);
  expect(writes(api)).toEqual([`DELETE /briefs/${ID}/tags/31`, `POST /briefs/${ID}/tags`]);
});

test("a brief that is gone when a tag is added: the service's words, then the whole page", async ({
  page,
  api,
}) => {
  await open(page, api);
  await addTag(page).click();
  await key(page).fill("sector");
  api.answer("post", "/briefs/{brief_id}/tags", () => notFound("Brief"));
  api.answer("get", "/briefs/{brief_id}", () => notFound("Brief"));
  await submit(page).click();
  await expect(page.locator("main h1")).toHaveText("Brief 193 was not found");
  await expect(page.locator("main h1 + p")).toHaveText("Brief not found.");
  expect(tagAdds(api)).toHaveLength(1);
});

test("a removal refused or failing: beside the button in the service's words, the notice in the panel, and the tag stays", async ({
  page,
  api,
}) => {
  await open(page, api, { address: address(ID, "?tag=31") });
  api.answer("delete", "/briefs/{brief_id}/tags/{tag_id}", () => conflict(`It is in use. ${MARKUP}`, "body.tag"));
  await removeTag(page).click();
  await expect(tagPanel(page).locator("div [role=alert]")).toHaveText(`It is in use. ${MARKUP}`);
  await expect(tagPanel(page).locator("img, strong")).toHaveCount(0);
  api.answer("delete", "/briefs/{brief_id}/tags/{tag_id}", forbidden);
  await removeTag(page).click();
  await expect(tagPanel(page).locator("div [role=alert]")).toHaveText(NOT_ALLOWED);
  api.answer("delete", "/briefs/{brief_id}/tags/{tag_id}", down);
  await removeTag(page).click();
  await expect(tagPanel(page).locator("> [role=status]")).toHaveText(/^The service is not available\./);
  await expect(tagPanel(page).locator("div [role=alert]")).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(tagRemovals(api)).toHaveLength(3);
  await expect(tagButtons(page)).toHaveText(["priority:high", "status:reviewed"]);
  await expect(tagRows(page)).toHaveCount(2);
});

test("a tag answered after its form was closed: the tag is on the page, a refusal is said under the header, and a form opened meanwhile cannot send a second one", async ({
  page,
  api,
}) => {
  const service = await open(page, api);
  let gate = held<void>();
  let refuse = false;
  api.answer("post", "/briefs/{brief_id}/tags", async (call) => {
    await gate.promise;
    return refuse
      ? invalid("The value is not one line.")
      : service.add(ID, call.body as { key: string; value?: string | null });
  });
  await addTag(page).click();
  await key(page).fill("sector");
  await submit(page).click();
  await expect.poll(() => tagAdds(api).length).toBe(1);
  await tagForm(page).locator("button", { hasText: "Cancel" }).click();
  // Opened again while the first is under way: it can be typed in and cannot send.
  await addTag(page).click();
  await key(page).fill("other");
  await expectBusy(submit(page));
  await submit(page).click({ force: true });
  await key(page).press("Enter");
  expect(tagAdds(api)).toHaveLength(1);
  gate.release();
  await expect(tagButtons(page)).toHaveText(["priority:high", "sector", "status:reviewed"]);
  // The form that is open now stays, with what was typed, and can send.
  await expect(key(page)).toHaveValue("other");
  await expectBusy(submit(page), false);
  await expect(formAlert(page)).toHaveCount(0);

  // A refusal that arrives after "Cancel" is said under the header.
  gate = held<void>();
  refuse = true;
  await submit(page).click();
  await expect.poll(() => tagAdds(api).length).toBe(2);
  await tagForm(page).locator("button", { hasText: "Cancel" }).click();
  gate.release();
  await expect(said(page)).toHaveText("The tag was not added. The value is not one line.");
  await expect(tagButtons(page)).toHaveText(["priority:high", "sector", "status:reviewed"]);
});

test("a tag answered after the page went on to another brief changes nothing there", async ({ page, api }) => {
  const service = await open(page, api);
  const gate = held<void>();
  api.answer("post", "/briefs/{brief_id}/tags", async (call) => {
    await gate.promise;
    return service.add(ID, call.body as { key: string; value?: string | null });
  });
  await addTag(page).click();
  await key(page).fill("x");
  await submit(page).click();
  await expect.poll(() => tagAdds(api).length).toBe(1);
  // The form holds typed text: the page asks before it is left.
  await page.locator('main section[aria-label="Brief"] a', { hasText: "← Version 2" }).click();
  const asking = page.getByRole("dialog", { name: "Leave this page?" });
  await asking.getByRole("button", { name: "Leave" }).click();
  await expect(title(page)).toHaveText("Emulation brief · version 2");
  const address2 = page.url();
  const reads = briefReads(api).length;
  gate.release();
  await page.waitForTimeout(400);
  // Version 2 is as it was: its one tag, its address, no line, no further read.
  await expect(tagButtons(page)).toHaveText(["priority:high"]);
  await expect(said(page)).toHaveCount(0);
  await expect(notices(page)).toHaveCount(0);
  expect(page.url()).toBe(address2);
  expect(briefReads(api)).toHaveLength(reads);
  await expect(tagForm(page)).toHaveCount(0);
});

test("typed text is asked about before the page is left, and 'Stay' keeps it", async ({ page, api }) => {
  await open(page, api);
  await addTag(page).click();
  await value(page).fill("typed");
  await page.locator("main > a").first().click();
  const asking = page.getByRole("dialog", { name: "Leave this page?" });
  await expect(asking).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(asking).toBeHidden();
  await expect(value(page)).toHaveValue("typed");
  await expect(title(page)).toHaveText("Emulation brief · version 3");
  // Opening a tag's list changes the address's query only: nothing is asked.
  await tagButton(page, "priority:high").click();
  await expect(tagRows(page)).toHaveCount(2);
  await expect(asking).toBeHidden();
  await expect(value(page)).toHaveValue("typed");
});

test("a re-read after a write does not cut short a wait the service asked for", async ({ page, api }) => {
  const service = await open(page, api, { timed: true, address: address(ID, "?tag=31") });
  await expect(tagRows(page)).toHaveCount(2);
  // The brief's read and the list's read are told to wait 120 seconds.
  api.answer("get", "/briefs/{brief_id}", () => limited(120));
  api.answer("get", "/tags/{tag_id}/briefs", () => limited(120));
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(notices(page)).toHaveText([/^Too many requests\. .*The page tries again in 1\d\d seconds\./]);
  await expect.poll(() => taggedReads(api).length).toBe(2);
  const briefs = briefReads(api).length;
  // A tag is added meanwhile: its answer is shown, and neither read is made again.
  await addTag(page).click();
  await key(page).fill("sector");
  await submit(page).click();
  await expect(tagButtons(page)).toHaveText(["priority:high", "sector", "status:reviewed"]);
  await page.clock.runFor(60_000);
  await page.clock.runFor(30_000);
  expect(briefReads(api)).toHaveLength(briefs);
  expect(taggedReads(api)).toHaveLength(2);
  await expect(tagButtons(page)).toHaveText(["priority:high", "sector", "status:reviewed"]);
  // When the wait is over the page reads again, and shows what the service has.
  api.answer("get", "/briefs/{brief_id}", () => structuredClone(service.brief));
  api.answer("get", "/tags/{tag_id}/briefs", () => structuredClone(TAGGED[31]!));
  await until(page, () => expect(briefReads(api).length).toBeGreaterThan(briefs));
  await expect(notices(page)).toHaveCount(0);
  await expect(tagButtons(page)).toHaveText(["priority:high", "sector", "status:reviewed"]);
});

test("a key refused on 'Add tag': the key dialog opens, the form and its text stay, and nothing is sent again by itself", async ({
  page,
  api,
}) => {
  await open(page, api, { timed: true });
  await addTag(page).click();
  await key(page).fill("sector");
  await value(page).fill("finance");
  api.answer("post", "/briefs/{brief_id}/tags", unauthenticated);
  await submit(page).click();
  await keyAsked(page);
  await expect(keyDialog(page)).toBeVisible();
  // Behind it the form says why it cannot send.
  await expect(tagForm(page)).toContainText("No key is in use, so nothing can be changed here.");
  await expect(key(page)).toHaveValue("sector");
  await expect(value(page)).toHaveValue("finance");

  // A reader's key is entered: the form stays, readable, and cannot send.
  api.answer("get", "/keys/current", READER);
  await enterKey(page, "a-reader-key", READER);
  await expect(tagForm(page)).toContainText(
    "This key cannot change anything here: an operator key is needed.",
  );
  await expect(submit(page)).toHaveCount(0);
  await expect(key(page)).toHaveValue("sector");
  await key(page).press("Enter");
  await page.clock.runFor(1000);
  expect(tagAdds(api)).toHaveLength(1);
  // The page read its state again under the new key.
  await expect.poll(() => briefReads(api).length).toBe(2);
});

for (const who of [READER, SUBMITTER]) {
  test(`a ${who.role} opens a tag's list and is offered neither 'Add tag' nor the removal`, async ({
    page,
    api,
  }) => {
    await open(page, api, { who });
    await expect(addTag(page)).toHaveCount(0);
    await tagButton(page, "status:reviewed").click();
    await expect(tagRows(page)).toHaveCount(3);
    await expect(tagPanel(page).locator("button")).toHaveCount(0);
    await tagRows(page).nth(1).click();
    await expect(title(page)).toHaveText("Emulation brief · version 2");
    expect(writes(api)).toEqual([]);
  });
}

test("a tagged brief of another campaign opens from the list, with the list open there", async ({
  page,
  api,
}) => {
  const other = new Service();
  const far = structuredClone(other.brief);
  far.id = 172;
  far.version = 4;
  far.campaign = { id: 3, name: "September 2026 · Cloud storage exfiltration" };
  far.tags = [far.tags[0]!];
  const service = new Service([other.brief, far]);
  await open(page, api, { service, address: address(ID, "?tag=31") });
  await tagRows(page).nth(1).click();
  await expect.poll(() => page.url()).toMatch(/\/app\/briefs\/172\?tag=31$/);
  await expect(title(page)).toHaveText("Emulation brief · version 4");
  await expect(page.locator("main > a").first()).toHaveText("← September 2026 · Cloud storage exfiltration");
  // The list is open there too, with that brief marked as this one.
  await expect(tagRows(page)).toHaveText([
    `${NOVEMBER} · version 3drafted 2026-11-09`,
    "September 2026 · Cloud storage exfiltration · version 4this brief · drafted 2026-09-22",
  ]);
  await expect(tagRows(page).nth(1)).toHaveAttribute("aria-current", "page");
});
