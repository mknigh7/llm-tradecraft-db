// An operator takes tags off a brief on its page, against the service
// itself: the seeded tag, with its list of briefs afterwards; and a tag
// another client took off first, which is the service's refusal.
import { tagText } from "../../../src/briefs/words";
import { expect, test } from "../../fixtures";
import {
  addTag,
  removeTag,
  tagButton,
  tagButtons,
  tagPanel,
  tagRows,
  title,
} from "../../support/briefPage";
import { briefOf, messageOf, openBrief, seeded, taggedOf, tagsOf, tell, writesOf } from "../briefs";

test("an operator removes the brief's tag: the tag stays in the service, its list of briefs is empty; a tag taken off elsewhere is the service's refusal", async ({
  page,
}) => {
  const { briefs, tags } = seeded();
  const id = briefs.latest.id;
  const path = `/briefs/${id}`;
  const exercise = tags["exercise"]!;
  const priority = tags["priority"]!;
  // The brief gets a second tag first, as another client would give it.
  const given = await tell(page, "operator", "POST", `${path}/tags`, { key: "priority", value: priority.value });
  expect(given.status).toBe(200);

  const sent = writesOf(page);
  const before = await openBrief(page, "operator", id, `?tag=${exercise.id}`);
  expect(before.tags.map((tag) => tag.id)).toEqual([exercise.id, priority.id]);
  await expect(tagButtons(page)).toHaveText(before.tags.map(tagText));
  await expect(tagPanel(page).locator("h2")).toHaveText(`Briefs tagged ${tagText(exercise)}`);
  await expect(tagRows(page)).toHaveCount(1);

  await removeTag(page).click();
  await expect(tagButtons(page)).toHaveText([tagText(priority)]);
  await expect(tagPanel(page)).toHaveCount(0);
  await expect(addTag(page)).toBeFocused();
  await expect.poll(() => page.url()).toMatch(new RegExp(`/app/briefs/${id}$`));
  expect(sent).toEqual([{ method: "DELETE", path: `${path}/tags/${exercise.id}`, body: null }]);
  let now = await briefOf(page, id);
  expect(now.tags).toEqual([{ id: priority.id, key: "priority", value: priority.value }]);
  // The tag itself stays, on no brief: its list is empty.
  expect(await taggedOf(page, exercise.id)).toEqual([]);
  const listed = (await tagsOf(page)).find((one) => one.id === exercise.id);
  expect(listed?.briefs).toBe(0);

  // The other tag is taken off by another client while its list is open here.
  await tagButton(page, tagText(priority)).click();
  await expect(tagRows(page)).toHaveCount(1);
  const elsewhere = await tell(page, "operator", "DELETE", `${path}/tags/${priority.id}`);
  expect(elsewhere.status).toBe(204);
  const refusal = await tell(page, "operator", "DELETE", `${path}/tags/${priority.id}`);
  expect(refusal.status).toBe(404);
  await removeTag(page).click();
  // The service's words are said, and then the brief, read again, has no tag.
  await expect(tagButtons(page)).toHaveCount(0);
  await expect(tagPanel(page)).toHaveCount(0);
  expect(sent[sent.length - 1]).toEqual({ method: "DELETE", path: `${path}/tags/${priority.id}`, body: null });
  expect(sent).toHaveLength(2);
  expect(messageOf(refusal.json)).toBe("Tag on this brief not found.");
  now = await briefOf(page, id);
  expect(now.tags).toEqual([]);
  await expect(title(page)).toHaveText(`Emulation brief · version ${now.version}`);
  // The brief is otherwise as it was: its content and references are never changed.
  expect({ ...now, tags: [] }).toEqual({ ...before, tags: [] });

  // A reader and a submitter are refused by the service itself.
  for (const role of ["reader", "submitter"] as const) {
    expect((await tell(page, role, "POST", `${path}/tags`, { key: "x" })).status).toBe(403);
    expect((await tell(page, role, "DELETE", `${path}/tags/${exercise.id}`)).status).toBe(403);
  }
  expect((await briefOf(page, id)).tags).toEqual([]);
});
