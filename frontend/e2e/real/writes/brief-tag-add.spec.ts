// An operator adds tags to a brief on its page, against the service
// itself: a tag the service has, a new one and a key alone, with the list
// of briefs by tag after each; a value the service refuses.
import { tagText } from "../../../src/briefs/words";
import { expect, test } from "../../fixtures";
import {
  addTag,
  field,
  tagButton,
  tagButtons,
  tagForm,
  tagPanel,
  tagRows,
} from "../../support/briefPage";
import { briefOf, openBrief, seeded, taggedOf, tagsOf, writesOf } from "../briefs";

test("an operator adds a tag that exists, a new one and a key alone; each tag's list then has the brief", async ({
  page,
}) => {
  const { briefs, tags } = seeded();
  const id = briefs.latest.id;
  const path = `/briefs/${id}`;
  const sent = writesOf(page);
  const before = await openBrief(page, "operator", id);
  await expect(tagButtons(page)).toHaveText(before.tags.map(tagText));
  const form = tagForm(page);
  const submit = form.locator("button[type=submit]");

  // A tag the service has (on reports only, so far), typed with a capital in its key.
  const priority = tags["priority"]!;
  expect((await tagsOf(page)).find((one) => one.id === priority.id)?.briefs).toBe(0);
  await addTag(page).click();
  await field(form, "Key").fill("Priority");
  await field(form, "Value (optional)").fill(priority.value!);
  await submit.click();
  await expect(form).toHaveCount(0);
  expect(sent).toEqual([{ method: "POST", path: `${path}/tags`, body: { key: "priority", value: priority.value } }]);
  let now = await briefOf(page, id);
  // The tag that existed was applied, not made again.
  expect(now.tags).toContainEqual({ id: priority.id, key: "priority", value: priority.value });
  await expect(tagButtons(page)).toHaveText(now.tags.map(tagText));
  // Its list of briefs has this brief now.
  await tagButton(page, tagText(priority)).click();
  let list = await taggedOf(page, priority.id);
  expect(list.map((row) => row.id)).toEqual([id]);
  await expect(tagRows(page)).toHaveCount(1);
  await expect(tagRows(page).first()).toContainText(`${now.campaign.name} · version ${now.version}`);
  await expect(tagRows(page).first()).toContainText("this brief");
  expect((await tagsOf(page)).find((one) => one.id === priority.id)?.briefs).toBe(1);

  // A value the service refuses: its message in the form, and nothing applied.
  await addTag(page).click();
  await field(form, "Key").fill("note");
  await field(form, "Value (optional)").fill("two\tparts");
  await submit.click();
  await expect(form.locator("span[role=alert]")).toHaveText(
    "Value error, must be one line of printable text without surrounding spaces",
  );
  await expect(field(form, "Value (optional)")).toHaveAttribute("aria-invalid", "true");
  expect((await briefOf(page, id)).tags).toEqual(now.tags);

  // A new tag with a value, in the same form: the service makes it.
  await field(form, "Key").fill("wave");
  await field(form, "Value (optional)").fill("two");
  await submit.click();
  await expect(form).toHaveCount(0);
  expect(sent[sent.length - 1]).toEqual({ method: "POST", path: `${path}/tags`, body: { key: "wave", value: "two" } });
  now = await briefOf(page, id);
  const wave = now.tags.find((tag) => tag.key === "wave")!;
  expect(Object.values(tags).map((tag) => tag.id)).not.toContain(wave.id);
  await expect(tagButtons(page)).toHaveText(now.tags.map(tagText));
  // The open list (priority:high) was read again and still has the brief.
  await expect(tagPanel(page).locator("h2")).toHaveText(`Briefs tagged ${tagText(priority)}`);
  await expect(tagRows(page)).toHaveCount(1);

  // A key alone.
  await addTag(page).click();
  await field(form, "Key").fill("triage");
  await page.keyboard.press("Enter");
  await expect(form).toHaveCount(0);
  expect(sent[sent.length - 1]).toEqual({ method: "POST", path: `${path}/tags`, body: { key: "triage", value: null } });
  now = await briefOf(page, id);
  expect(now.tags.map(tagText)).toEqual(expect.arrayContaining(["triage", "wave:two", tagText(priority)]));
  await expect(tagButtons(page)).toHaveText(now.tags.map(tagText));
  const triage = now.tags.find((tag) => tag.key === "triage")!;
  await tagButton(page, "triage").click();
  list = await taggedOf(page, triage.id);
  expect(list.map((row) => row.id)).toEqual([id]);
  await expect(tagPanel(page).locator("h2")).toHaveText("Briefs tagged triage");
  await expect(tagRows(page)).toHaveCount(1);

  // The form refuses a tag the brief now has, without asking the service.
  const writes = sent.length;
  await addTag(page).click();
  await field(form, "Key").fill("triage");
  await submit.click();
  await expect(form.locator("span[role=alert]")).toHaveText("This brief already has that tag.");
  // The service's own refusal of the reserved key is the form's too.
  await field(form, "Key").fill("campaign");
  await submit.click();
  await expect(form.locator("span[role=alert]")).toHaveText(
    'The key "campaign" is reserved: a brief belongs to its campaign.',
  );
  expect(sent).toHaveLength(writes);
  expect(writes).toBe(4);

  // The other version of the campaign was not touched.
  expect((await briefOf(page, briefs.first.id)).tags).toEqual([]);
  // A reload shows what the service holds.
  await page.reload();
  await expect(tagButtons(page)).toHaveText(now.tags.map(tagText));
});
