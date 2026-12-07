// An operator adds and removes tags on a report's page, against the
// service itself.
import { tagText } from "../../../src/report/words";
import { expect, test } from "../../fixtures";
import { details, openReport, seeded, writesOf, type Report } from "../report";
import { ask } from "../stack";

test("an operator adds a tag that exists, one that is new and a key alone, and removes one", async ({
  page,
}) => {
  const { reports, tags } = seeded();
  const id = reports["rich"]!.id;
  const path = `/reports/${id}`;
  const sent = writesOf(page);
  await openReport(page, "operator", id, "?panel=details");
  const drawer = details(page);
  const shown = drawer.locator("span").filter({ has: page.locator("> button[aria-label^='Remove tag ']") });
  const before = await ask<Report>(page, "operator", path);
  await expect(shown.locator("> span")).toHaveText(before.tags.map(tagText));

  // A tag the service has, typed with a capital in its key.
  const priority = tags["priority"]!;
  await drawer.getByRole("button", { name: "Add tag" }).click();
  const form = drawer.locator("form");
  await form.getByRole("textbox", { name: "Key" }).fill("Priority");
  await form.getByRole("textbox", { name: "Value (optional)" }).fill(priority.value!);
  await form.getByRole("button", { name: "Add tag" }).click();
  await expect(form).toHaveCount(0);
  expect(sent[sent.length - 1]).toEqual({
    method: "POST",
    path: `${path}/tags`,
    body: { key: "priority", value: priority.value },
  });
  let now = await ask<Report>(page, "operator", path);
  // The tag that existed was applied, not made again.
  expect(now.tags).toContainEqual({ id: priority.id, key: "priority", value: priority.value });
  await expect(shown.locator("> span")).toHaveText(now.tags.map(tagText));

  // A value the service refuses: its message in the form, and nothing applied.
  await drawer.getByRole("button", { name: "Add tag" }).click();
  await form.getByRole("textbox", { name: "Key" }).fill("note");
  await form.getByRole("textbox", { name: "Value (optional)" }).fill("two\tparts");
  await form.getByRole("button", { name: "Add tag" }).click();
  await expect(form.getByRole("alert")).toHaveText([
    "Value error, must be one line of printable text without surrounding spaces",
  ]);
  await expect(form.getByRole("textbox", { name: "Value (optional)" })).toHaveAttribute("aria-invalid", "true");
  expect((await ask<Report>(page, "operator", path)).tags).toEqual(now.tags);

  // A new key alone, in the same form.
  await form.getByRole("textbox", { name: "Key" }).fill("triage");
  await form.getByRole("textbox", { name: "Value (optional)" }).fill("");
  await form.getByRole("button", { name: "Add tag" }).click();
  await expect(form).toHaveCount(0);
  expect(sent[sent.length - 1]).toEqual({ method: "POST", path: `${path}/tags`, body: { key: "triage", value: null } });
  now = await ask<Report>(page, "operator", path);
  expect(now.tags.map(tagText)).toContain("triage");
  await expect(shown.locator("> span")).toHaveText(now.tags.map(tagText));
  // The form refuses a tag the report now has, without asking the service.
  const writes = sent.length;
  await drawer.getByRole("button", { name: "Add tag" }).click();
  await form.getByRole("textbox", { name: "Key" }).fill("triage");
  await form.getByRole("button", { name: "Add tag" }).click();
  await expect(form.getByRole("alert")).toHaveText(["This report already has that tag."]);
  expect(sent).toHaveLength(writes);
  await form.getByRole("button", { name: "Cancel" }).click();

  // "Remove" takes the seeded tag off by its ID.
  const reviewed = tags["reviewed"]!;
  await drawer.getByRole("button", { name: "Remove tag reviewed" }).click();
  await expect(drawer.getByRole("button", { name: "Remove tag reviewed" })).toHaveCount(0);
  expect(sent[sent.length - 1]).toEqual({
    method: "DELETE",
    path: `${path}/tags/${reviewed.id}`,
    body: null,
  });
  now = await ask<Report>(page, "operator", path);
  expect(now.tags.map((tag) => tag.id)).not.toContain(reviewed.id);
  await expect(shown.locator("> span")).toHaveText(now.tags.map(tagText));
});
