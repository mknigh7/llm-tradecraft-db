// The search filter chips of Reports and the ten pickers they open (the
// canvas's SearchLedger artboard): each by mouse and by keyboard, with the
// request it makes asserted, with slow answers and answers out of order,
// with failures, and at the limit of 20 values. The page after a search
// shows the same component.
import type { Page } from "@playwright/test";
import { READER } from "./data/keys";
import {
  ACTORS,
  answerReports,
  CLUSTERS,
  cluster,
  entity,
  MALWARE,
  RELEASES,
  tag,
  TAGS,
  TOOLS,
  VALUES,
  type Entity,
} from "./data/reports";
import { RESULTS } from "./data/search";
import { technique } from "./data/techniques";
import {
  expect,
  held,
  keyDialog,
  keyInUse,
  refuse,
  signIn,
  storedKey,
  test,
  type Call,
} from "./fixtures";
import { endsWith } from "./support/address";
import type { Api } from "./support/api";

const START = new Date("2026-11-13T10:00:00Z");
const down = () => refuse(503, "unavailable", "The service is temporarily unavailable.");
const unauthenticated = () => refuse(401, "unauthenticated", "A valid API key is required.");

const KINDS = [
  "Platform",
  "Technique",
  "Published",
  "Actor",
  "Tool",
  "Publisher",
  "Tag",
  "Cluster",
  "Quality ≥",
  "Verified",
];
/** A picker's heading for each chip. */
const TITLE: Record<string, string> = { "Quality ≥": "Quality" };
const titleOf = (name: string) => TITLE[name] ?? name;
/** The pickers with a find field, and its label. */
const FIND: Record<string, string> = {
  Technique: "Find a technique by ID or name",
  Actor: "Find an actor by name or alias",
  Tool: "Find a tool or malware by name or alias",
  Tag: "Show the tags of one key (the whole key)",
};

const ALL = " With several chosen, a report must have all of them.";
// The notes, word for word as the artboard has them.
const NOTES: Record<string, string> = {
  Platform:
    "The platforms named in the technical details of the reports that are searched, as the reports write them. A filter matches every platform with its words in it, ignoring case: Linux also finds Linux/ESXi." +
    ALL,
  Technique:
    "Techniques of the current ATT&CK release, 20.1. A search matches a part of the ID or of the name, and lists a technique with its sub-techniques. A chosen technique includes its sub-techniques, so choosing both changes nothing." +
    ALL,
  Published:
    "By publish date, or by the date the report was added when it has no publish date. Either end can be left empty.",
  Actor:
    "Actors from the entity list. A report matches when a name in it was linked to the actor, under any of its aliases." +
    ALL,
  Tool:
    "Tools and malware from the entity list. A report matches when a name in it was linked to the entity, under any of its aliases." +
    ALL,
  Publisher:
    "The publishers of the reports that are searched. A filter matches every publisher with its words in the name, ignoring case. One publisher at a time.",
  Tag:
    "The tags in use on reports. A key by itself matches any value, and a report with the key and no value." +
    ALL,
  Cluster: "Reports in one cluster.",
  Quality:
    "The lowest quality score to return. With none chosen the service uses its default, 0.30, and says how many reports fell below it.",
  Verified:
    "A report with at least one behavior an operator has verified, or a report with none.",
};

const UP_TO = "Up to 20 values.";
const AT_LIMIT = "This filter has 20 values, the most it takes. Remove one to add another.";
const FULL = "A filter takes at most 20 values. Remove one to add another.";

const APT29 = entity(41, "actor", "APT29");

/** Entities as the service finds them: by a part of the name, or of an
    alias, which it then names. */
function found(all: Entity[], q: string | undefined): Entity[] {
  if (q === undefined) return all;
  const text = q.toLowerCase();
  const aliases: Record<string, string[]> = {
    APT29: ["Cozy Bear", "Midnight Blizzard"],
    "Scattered Spider": ["UNC3944"],
    BlackCat: ["ALPHV"],
    QakBot: ["Qbot"],
  };
  return all.flatMap((one) => {
    if (one.name.toLowerCase().includes(text)) return [{ ...one, matched_alias: one.name }];
    const alias = (aliases[one.name] ?? []).find((name) => name.toLowerCase().includes(text));
    return alias ? [{ ...one, matched_alias: alias }] : [];
  });
}

const TECHNIQUES = [
  technique("T1055", "Process Injection"),
  technique("T1055.001", "Dynamic-link Library Injection", {
    parent: { attack_id: "T1055", name: "Process Injection" },
  }),
  technique("T1055.012", "Process Hollowing", {
    parent: { attack_id: "T1055", name: "Process Injection" },
  }),
  technique("T1072", "Software Deployment Tools", { deprecated: true }),
  technique("T1078", "Valid Accounts", { revoked: true }),
];

/** Answers every list a picker reads, from the samples. */
function answerPickers(api: Api) {
  api.answer("get", "/search/values", VALUES);
  api.answer("get", "/clusters", CLUSTERS);
  api.answer("get", "/tags", (call) => {
    const key = call.query["key"]?.[0];
    return key === undefined ? TAGS : TAGS.filter((one) => one.key === key);
  });
  api.answer("get", "/entities", (call) => {
    const kind = call.query["kind"]?.[0];
    const all = kind === "actor" ? ACTORS : kind === "tool" ? TOOLS : MALWARE;
    return found(all, call.query["q"]?.[0]);
  });
  api.answer("get", "/techniques", (call) => {
    const q = (call.query["q"]?.[0] ?? "").toLowerCase();
    return TECHNIQUES.filter(
      (one) =>
        one.attack_id.toLowerCase().includes(q) ||
        one.name.toLowerCase().includes(q) ||
        (one.parent?.name.toLowerCase().includes(q) ?? false),
    );
  });
}

async function open(page: Page, api: Api, address = "/app/reports") {
  await signIn(page, api);
  answerReports(api);
  answerPickers(api);
  // "Search" leaves for the page after a search, which makes the search.
  api.answer("post", "/search", RESULTS);
  await page.goto(address);
  await expect(chips(page)).toBeVisible();
}

async function openTimed(page: Page, api: Api, address = "/app/reports") {
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await open(page, api, address);
}

// The page's own parts are found by their markup and their text, not by
// their role: while a find field's list is open the library hides the
// rest of the page from the accessibility tree, as it does for any
// combobox, and a locator by role would not find them. The roles and
// names are asserted in the first tests, with the list closed.
/** Matches a text that is all of `text`. */
const whole = (text: string) => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
const chips = (page: Page) => page.locator('[role="group"][aria-label="Search filters"]');
/** A chip by what it says. */
const chip = (page: Page, name: string) =>
  chips(page).locator("button:not([aria-label])").filter({ hasText: whole(name) });
const remove = (page: Page, label: string) =>
  chips(page).locator(`button[aria-label=${JSON.stringify(`Remove the filter ${label}`)}]`);
const panel = (page: Page, title: string) => page.locator(`section[aria-label="${title}"]`);
const openPanels = (page: Page) => page.locator("section").filter({ hasText: "Clear this filter" });
/** The value buttons of an open picker. */
const values = (page: Page, title: string) =>
  panel(page, title).locator(`[role="group"][aria-label="${title}"] button`);
const value = (page: Page, title: string, name: string) =>
  values(page, title).filter({ hasText: whole(name) });
const pressed = (page: Page, title: string) =>
  panel(page, title).locator(`[role="group"][aria-label="${title}"] button[aria-pressed="true"]`);
const button = (page: Page, title: string, name: string) =>
  panel(page, title).locator("button").filter({ hasText: whole(name) });
const clear = (page: Page, title: string) => button(page, title, "Clear this filter");
const close = (page: Page, title: string) => button(page, title, "Close");
/** A message of the picker: a choice refused, a list that could not be read. */
const alert = (page: Page, title: string) => panel(page, title).locator('[role="alert"]');
const field = (page: Page, name: string) => page.getByRole("combobox", { name: FIND[name]! });
const options = (page: Page) => page.getByRole("option");
const option = (page: Page, name: string) => page.getByRole("option", { name, exact: true });
/** The address's query, decoded. */
const search = (page: Page) => decodeURIComponent(new URL(page.url()).search.replace(/\+/g, " "));
const query = (call: Call) =>
  Object.fromEntries(Object.entries(call.query).map(([name, values]) => [name, values.join(",")]));
const entities = (api: Api) => api.calls("get", "/entities");

/** Presses Tab until `target` has the focus: a few times at most. */
async function tabTo(page: Page, target: ReturnType<Page["locator"]>) {
  for (let presses = 0; presses < 8; presses += 1) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  await expect(target).toBeFocused();
}

/** `count` values of a filter, as query parameters. */
const many = (param: string, count: number, name = (index: number) => `value ${index + 1}`) =>
  Array.from({ length: count }, (_, index) => `${param}=${encodeURIComponent(name(index))}`).join("&");

// The chips and the panel.

test("the ten chips are drawn in order, and each opens its picker, one at a time", async ({
  page,
  api,
}) => {
  await open(page, api);
  const group = page.getByRole("group", { name: "Search filters" });
  await expect(group.getByRole("button")).toHaveText(KINDS);
  await expect(openPanels(page)).toHaveCount(0);
  for (const name of KINDS) {
    const title = titleOf(name);
    const button = group.getByRole("button", { name, exact: true });
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    // One picker, under the chips: a region with its heading, its two
    // buttons, its note and the group of its values.
    await expect(openPanels(page)).toHaveCount(1);
    const region = page.getByRole("region", { name: title, exact: true });
    await expect(region.getByRole("heading", { level: 2 })).toHaveText(title);
    await expect(region.getByRole("button", { name: "Clear this filter" })).toBeVisible();
    await expect(region.getByRole("button", { name: "Close", exact: true })).toBeVisible();
    await expect(region.getByRole("paragraph").first()).toHaveText(NOTES[title]!);
    await expect(region.getByRole("group", { name: title, exact: true })).toHaveCount(1);
    if (FIND[name]) await expect(region.getByRole("combobox", { name: FIND[name]! })).toBeVisible();
    // It comes straight after the chips, before the numbers.
    await expect(chips(page).locator("xpath=following-sibling::*[1]")).toHaveAttribute("aria-label", title);
    // A chip that is open and not set is drawn lighter, on a filled ground.
    await expect(button).toHaveCSS("color", "rgb(255, 255, 255)");
    await expect(button.locator("xpath=..")).toHaveCSS("background-color", "rgb(30, 37, 48)");
    await expect(button.locator("xpath=..")).toHaveCSS("border-top-color", "rgb(201, 209, 219)");
  }
  // The same chip again closes its picker.
  await chip(page, "Verified").click();
  await expect(panel(page, "Verified")).toHaveCount(0);
  await expect(chip(page, "Verified")).toHaveCSS("color", "rgb(169, 178, 191)");
  // Opening the pickers chose nothing.
  await expect(page).toHaveURL(/\/app\/reports$/);
});

test("the technique note leaves the release out while the page does not know it", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api, { releases: RELEASES.map((one) => ({ ...one, is_current: false })) });
  answerPickers(api);
  await page.goto("/app/reports");
  await chip(page, "Technique").click();
  await expect(panel(page, "Technique").locator("p").first()).toHaveText(
    /^Techniques of the current ATT&CK release\. A search matches/,
  );
});

for (const name of KINDS) {
  const title = titleOf(name);
  test(`${title}: opens by Enter and by Space, takes the focus, and Escape gives it back to the chip`, async ({
    page,
    api,
  }) => {
    await open(page, api);
    await chip(page, name).focus();
    await page.keyboard.press("Enter");
    await expect(panel(page, title)).toBeVisible();
    // The focus is in the picker: on its find field when it has one.
    if (FIND[name]) await expect(field(page, name)).toBeFocused();
    else await expect(panel(page, title)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(panel(page, title)).toHaveCount(0);
    await expect(chip(page, name)).toBeFocused();

    // Space opens it too; "Close" is reached by Tab and closes it.
    await page.keyboard.press("Space");
    await expect(panel(page, title)).toBeVisible();
    if (FIND[name]) {
      // Backwards from the find field: "Close", then "Clear this filter".
      await page.keyboard.press("Shift+Tab");
      await expect(close(page, title)).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await expect(clear(page, title)).toBeFocused();
      await page.keyboard.press("Tab");
    } else {
      await page.keyboard.press("Tab");
      await expect(clear(page, title)).toBeFocused();
      await page.keyboard.press("Tab");
    }
    await expect(close(page, title)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(panel(page, title)).toHaveCount(0);
    await expect(chip(page, name)).toBeFocused();

    // Escape from a control inside the picker closes it as well.
    await page.keyboard.press("Enter");
    await clear(page, title).focus();
    await page.keyboard.press("Escape");
    await expect(panel(page, title)).toHaveCount(0);
    await expect(chip(page, name)).toBeFocused();
  });
}

const EVERY =
  "platform=Windows&platform=Linux&technique=T1055&from=2026-01-01&to=2026-06-30" +
  "&actor=APT29&tool=Mimikatz&publisher=Sample+Publisher+Two&tag=sector%3Afinance" +
  "&cluster=2&quality=0.5&verified=false";
/** The same filters as the body of `POST /search` carries them. */
const EVERY_SENT = {
  platforms: ["Windows", "Linux"],
  techniques: ["T1055"],
  published_from: "2026-01-01",
  published_to: "2026-06-30",
  actors: ["APT29"],
  tools: ["Mimikatz"],
  publisher: "Sample Publisher Two",
  tags: [{ key: "sector", value: "finance" }],
  cluster_id: 2,
  min_quality: 0.5,
  verified: false,
};
const SET = [
  "Platform: Windows and Linux",
  "Technique: T1055 and sub-techniques",
  "Published: 2026-01-01 to 2026-06-30",
  "Actor: APT29",
  "Tool: Mimikatz",
  "Publisher: Sample Publisher Two",
  "Tag: sector:finance",
  "Cluster: Mail tenant consent phishing",
  "Quality ≥ 0.50",
  "Verified: without a verified behavior",
];

test("every filter of the address is on its chip, and Search carries them all", async ({
  page,
  api,
}) => {
  await open(page, api, `/app/reports?${EVERY}`);
  for (const label of SET) {
    await expect(chip(page, label)).toHaveAttribute("aria-pressed", "true");
    // A chip that is set is drawn in the accent, with "✕" beside it.
    await expect(chip(page, label)).toHaveCSS("color", "rgb(242, 163, 58)");
    await expect(chip(page, label).locator("xpath=..")).toHaveCSS("border-top-color", "rgb(242, 163, 58)");
    await expect(remove(page, label)).toHaveText("✕");
  }
  // The cluster's name was read for its chip.
  expect(api.calls("get", "/clusters").map(query)).toEqual([{ limit: "200" }]);
  await page.getByRole("searchbox", { name: /^Search the text/ }).fill("lsass");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(endsWith(`/app/search?q=lsass&${EVERY}`));
  // The page after a search sends every one of them to the service.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Top 4 reports/);
  expect(api.calls("post", "/search").map((call) => call.body)).toEqual([
    { query: "lsass", filters: EVERY_SENT },
  ]);
});

test("'✕' takes a filter off without opening its picker, and the chip keeps the focus", async ({
  page,
  api,
}) => {
  await open(page, api, `/app/reports?${EVERY}`);
  const names = [
    "Platform",
    "Technique",
    "Published",
    "Actor",
    "Tool",
    "Publisher",
    "Tag",
    "Cluster",
    "Quality ≥",
    "Verified",
  ];
  for (const [index, label] of SET.entries()) {
    const cross = remove(page, label);
    // By keyboard: "✕" comes after its chip.
    await chip(page, label).focus();
    await page.keyboard.press("Tab");
    await expect(cross).toBeFocused();
    await page.keyboard.press(index % 2 === 0 ? "Enter" : "Space");
    await expect(chip(page, names[index]!)).toBeFocused();
    await expect(chip(page, names[index]!)).toHaveAttribute("aria-pressed", "false");
    await expect(cross).toHaveCount(0);
    await expect(openPanels(page)).toHaveCount(0);
  }
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect(chips(page).locator("button")).toHaveText(KINDS);
});

test("'✕' on the chip of the open picker closes it; on another chip it leaves it open", async ({
  page,
  api,
}) => {
  await open(page, api, "/app/reports?platform=Windows&verified=true");
  await chip(page, "Platform: Windows").click();
  await expect(panel(page, "Platform")).toBeVisible();
  await remove(page, "Verified: with a verified behavior").click();
  await expect(panel(page, "Platform")).toBeVisible();
  await expect(page).toHaveURL(/\/app\/reports\?platform=Windows$/);
  await remove(page, "Platform: Windows").click();
  await expect(panel(page, "Platform")).toHaveCount(0);
  await expect(page).toHaveURL(/\/app\/reports$/);
});

test("'Clear this filter' takes off the open picker's filter and no other", async ({ page, api }) => {
  await open(page, api, `/app/reports?state=ready&${EVERY}`);
  const left = new URLSearchParams(EVERY);
  const params: Record<string, string[]> = {
    Platform: ["platform"],
    Technique: ["technique"],
    Published: ["from", "to"],
    Actor: ["actor"],
    Tool: ["tool"],
    Publisher: ["publisher"],
    Tag: ["tag"],
    Cluster: ["cluster"],
    Quality: ["quality"],
    Verified: ["verified"],
  };
  for (const [index, label] of SET.entries()) {
    const title = titleOf(KINDS[index]!);
    await chip(page, label).click();
    const clearing = clear(page, title);
    await clearing.focus();
    await page.keyboard.press("Enter");
    for (const param of params[title]!) left.delete(param);
    await expect.poll(() => new URL(page.url()).search).toBe(`?state=ready${left.size ? "&" : ""}${left}`);
    // The picker stays open, with nothing chosen, and the button keeps the focus.
    await expect(panel(page, title)).toBeVisible();
    await expect(clearing).toBeFocused();
    await expect(pressed(page, title)).toHaveCount(0);
    await expect(chip(page, KINDS[index]!)).toHaveAttribute("aria-pressed", "false");
  }
});

// Platform: several values of a list.

test("Platform: the values of the service, chosen by mouse and by keyboard", async ({ page, api }) => {
  await open(page, api);
  await chip(page, "Platform").click();
  await expect(values(page, "Platform")).toHaveText(VALUES.platforms);
  expect(api.calls("get", "/search/values").map(query)).toEqual([{}]);
  await expect(panel(page, "Platform").getByText(UP_TO)).toHaveCSS("color", "rgb(169, 178, 191)");

  await value(page, "Platform", "Windows").click();
  await expect(page).toHaveURL(/\/app\/reports\?platform=Windows$/);
  await expect(value(page, "Platform", "Windows")).toHaveAttribute("aria-pressed", "true");
  await expect(value(page, "Platform", "Windows")).toHaveCSS("border-top-color", "rgb(242, 163, 58)");
  await expect(value(page, "Platform", "Windows")).toHaveCSS("background-color", "rgb(30, 37, 48)");
  await expect(value(page, "Platform", "Linux")).toHaveCSS("border-top-color", "rgb(58, 67, 82)");
  await expect(chip(page, "Platform: Windows")).toHaveAttribute("aria-pressed", "true");

  // By keyboard: back two values, Space; on one, Enter.
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(value(page, "Platform", "macOS")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(value(page, "Platform", "macOS")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?platform=Windows&platform=macOS&platform=Linux$/);
  // Several are joined with "and": a report must have all of them.
  await expect(chip(page, "Platform: Windows and macOS and Linux")).toBeVisible();

  // Pressed again, a value is taken off.
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?platform=Windows&platform=macOS$/);
  await expect(value(page, "Platform", "Linux")).toHaveAttribute("aria-pressed", "false");
  await expect(value(page, "Platform", "Linux")).toBeFocused();
  // The list was read once.
  expect(api.calls("get", "/search/values")).toHaveLength(1);
});

test("values chosen one straight after another all count", async ({ page, api }) => {
  // The address follows a choice a moment later; a second choice made
  // before it has must be added to the first, not put in its place.
  await open(page, api);
  await chip(page, "Platform").click();
  await expect(values(page, "Platform")).toHaveCount(6);
  await close(page, "Platform").focus();
  for (let index = 0; index < 6; index += 1) {
    await page.keyboard.press("Tab");
    await page.keyboard.press("Space");
  }
  await expect(pressed(page, "Platform")).toHaveCount(6);
  await expect
    .poll(() => new URL(page.url()).searchParams.getAll("platform"))
    .toEqual(VALUES.platforms);
  // In a find field's list as well.
  await chip(page, "Actor").click();
  await field(page, "Actor").fill("a");
  await expect(options(page)).toHaveCount(4);
  for (let index = 0; index < 4; index += 1) {
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
  }
  await expect
    .poll(() => new URL(page.url()).searchParams.getAll("actor"))
    .toEqual(["Scattered Spider", "Lazarus Group", "Cluster Amber", "APT29"]);
  // And in one go, as fast as the browser hands the presses over.
  await page.keyboard.press("Escape");
  await chip(page, "Tag").click();
  await expect(values(page, "Tag")).toHaveCount(7);
  await page.evaluate(() => {
    for (const button of document.querySelectorAll<HTMLButtonElement>(
      'section[aria-label="Tag"] [role="group"] button',
    )) {
      button.click();
    }
  });
  await expect.poll(() => new URL(page.url()).searchParams.getAll("tag")).toHaveLength(7);
  await expect(pressed(page, "Tag")).toHaveCount(7);
});

test("Platform: a chosen value the service does not list stays listed, and case is ignored", async ({
  page,
  api,
}) => {
  await open(page, api, "/app/reports?platform=windows&platform=Solaris");
  await chip(page, "Platform: windows and Solaris").click();
  await expect(values(page, "Platform")).toHaveText([...VALUES.platforms, "Solaris"]);
  await expect(value(page, "Platform", "Windows")).toHaveAttribute("aria-pressed", "true");
  await expect(value(page, "Platform", "Solaris")).toHaveAttribute("aria-pressed", "true");
  // Taken off by the button with the service's spelling.
  await value(page, "Platform", "Windows").click();
  await expect(page).toHaveURL(/\?platform=Solaris$/);
  await value(page, "Platform", "Solaris").click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  // Once it is not chosen, nothing lists it.
  await expect(values(page, "Platform")).toHaveText(VALUES.platforms);
});

test("Platform: the list is being read, could not be read and is tried again, and is empty", async ({
  page,
  api,
}) => {
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await signIn(page, api);
  answerReports(api);
  const slow = held();
  let answer: "slow" | "down" | "empty" = "slow";
  api.answer("get", "/search/values", async () => {
    if (answer === "slow") {
      await slow.promise;
      return down();
    }
    return answer === "down" ? down() : { platforms: [], publishers: [], sectors: [], locations: [] };
  });
  await page.goto("/app/reports");
  await chip(page, "Platform").click();
  const list = panel(page, "Platform");
  await expect(list.locator('[role="status"]')).toHaveText("Loading…");
  await expect(values(page, "Platform")).toHaveCount(0);
  answer = "down";
  slow.release();
  await expect(alert(page, "Platform")).toHaveText(
    "The platforms could not be read. The page tries again in 5 seconds.",
  );
  // Escape still closes the picker, and the chip gets the focus.
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(chip(page, "Platform")).toBeFocused();
  // Closed, it asks nothing more.
  const asked = api.calls("get", "/search/values").length;
  await page.clock.runFor(120_000);
  expect(api.calls("get", "/search/values")).toHaveLength(asked);

  // Opened again it fails again, and is tried again after 5 and 10 seconds.
  await page.keyboard.press("Enter");
  await expect(alert(page, "Platform")).toContainText("tries again in 5 seconds.");
  await page.clock.runFor(5000);
  await expect.poll(() => api.calls("get", "/search/values").length).toBe(asked + 2);
  await expect(alert(page, "Platform")).toContainText("tries again in 10 seconds.");
  answer = "empty";
  await page.clock.runFor(10_000);
  // Nothing in the corpus yet: no value, and nothing said.
  await expect(alert(page, "Platform")).toHaveCount(0);
  await expect(list.locator('[role="status"]')).toHaveCount(0);
  await expect(values(page, "Platform")).toHaveCount(0);
  await expect(list.getByText(UP_TO)).toBeVisible();
});

test("Platform: closing the picker cancels the list it was reading", async ({ page, api }) => {
  await signIn(page, api);
  answerReports(api);
  const slow = held();
  api.answer("get", "/search/values", async () => {
    await slow.promise;
    return VALUES;
  });
  await page.goto("/app/reports");
  await chip(page, "Platform").click();
  await expect(panel(page, "Platform").locator('[role="status"]')).toHaveText("Loading…");
  await close(page, "Platform").click();
  await expect.poll(() => api.calls("get", "/search/values")[0]!.aborted).toBe(true);
  slow.release();
});

test("Platform: a key refused while the list is read opens the key dialog; the next key reads it", async ({
  page,
  api,
}) => {
  await signIn(page, api);
  answerReports(api);
  let refused = true;
  api.answer("get", "/search/values", () => (refused ? unauthenticated() : VALUES));
  await page.goto("/app/reports");
  await chip(page, "Platform").click();
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  expect(await storedKey(page)).toBeNull();
  // Closed without a key: the picker says why it has no values, and
  // nothing more is asked.
  await expect(dialog.getByRole("textbox", { name: "API key" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(alert(page, "Platform")).toHaveText("The platforms cannot be read without a key.");
  const asked = api.log().length;
  await close(page, "Platform").click();
  await chip(page, "Publisher").click();
  await expect(alert(page, "Publisher")).toHaveText("The publishers cannot be read without a key.");
  expect(api.log()).toHaveLength(asked);
  await expect(dialog).toBeHidden();

  // A key is entered: the list is read with it, and the picker works.
  refused = false;
  await page.locator('button[aria-label="No key in use. Enter a key"]').click();
  await dialog.getByRole("textbox", { name: "API key" }).fill("the-next-key");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(values(page, "Publisher")).toHaveText(VALUES.publishers);
  expect(api.calls("get", "/search/values").at(-1)!.key).toBe("the-next-key");
  await value(page, "Publisher", "Sample Publisher Three").click();
  await expect(page).toHaveURL(/\?publisher=Sample\+Publisher\+Three$/);
});

// Publisher, Cluster, Quality, Verified: one value.

test("Publisher: one value at a time, from the service's list", async ({ page, api }) => {
  await open(page, api);
  await chip(page, "Publisher").focus();
  await page.keyboard.press("Enter");
  await expect(values(page, "Publisher")).toHaveText(VALUES.publishers);
  expect(api.calls("get", "/search/values").map(query)).toEqual([{}]);
  // No limit line: the filter takes one value.
  await expect(panel(page, "Publisher").getByText(UP_TO)).toHaveCount(0);

  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(value(page, "Publisher", "Sample Publisher One")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page).toHaveURL(/\?publisher=Sample\+Publisher\+One$/);
  await expect(chip(page, "Publisher: Sample Publisher One")).toBeVisible();
  // Another one replaces it.
  await value(page, "Publisher", "Sample Publisher Four").click();
  await expect(page).toHaveURL(/\?publisher=Sample\+Publisher\+Four$/);
  await expect(pressed(page, "Publisher")).toHaveText([
    "Sample Publisher Four",
  ]);
  // Pressed again, it is taken off.
  await value(page, "Publisher", "Sample Publisher Four").click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect(chip(page, "Publisher")).toHaveAttribute("aria-pressed", "false");
});

test("Publisher: a publisher of the address that is not listed keeps its button", async ({
  page,
  api,
}) => {
  await open(page, api, "/app/reports?publisher=sample+publisher+two");
  await chip(page, "Publisher: sample publisher two").click();
  await expect(value(page, "Publisher", "Sample Publisher Two")).toHaveAttribute("aria-pressed", "true");
  await expect(values(page, "Publisher")).toHaveCount(6);
  await page.goto("/app/reports?publisher=Elsewhere+Press");
  await chip(page, "Publisher: Elsewhere Press").click();
  await expect(values(page, "Publisher")).toHaveText([...VALUES.publishers, "Elsewhere Press"]);
  await expect(value(page, "Publisher", "Elsewhere Press")).toHaveAttribute("aria-pressed", "true");
});

test("Cluster: one of the service's clusters, by its ID, named on the chip", async ({ page, api }) => {
  await open(page, api);
  // Nothing is read for the clusters until the picker opens.
  expect(api.calls("get", "/clusters")).toHaveLength(0);
  await chip(page, "Cluster").click();
  await expect(values(page, "Cluster")).toHaveText(CLUSTERS.map((one) => one.name));
  expect(api.calls("get", "/clusters").map(query)).toEqual([{ limit: "200" }]);
  await values(page, "Cluster").nth(1).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?cluster=2$/);
  await expect(chip(page, "Cluster: Mail tenant consent phishing")).toHaveAttribute("aria-pressed", "true");
  await value(page, "Cluster", "Build pipeline intrusions").click();
  await expect(page).toHaveURL(/\?cluster=1$/);
  await value(page, "Cluster", "Build pipeline intrusions").click();
  await expect(page).toHaveURL(/\/app\/reports$/);
  expect(api.calls("get", "/clusters")).toHaveLength(1);
});

test("Cluster: a cluster of the address the list does not have is shown by its number", async ({
  page,
  api,
}) => {
  await open(page, api, "/app/reports?cluster=77");
  await expect(chip(page, "Cluster: 77")).toBeVisible();
  await chip(page, "Cluster: 77").click();
  await expect(values(page, "Cluster")).toHaveText([...CLUSTERS.map((one) => one.name), "Cluster 77"]);
  await expect(value(page, "Cluster", "Cluster 77")).toHaveAttribute("aria-pressed", "true");
});

test("Cluster: while the clusters cannot be read the chip has the number, and then the name", async ({
  page,
  api,
}) => {
  await page.clock.install({ time: START });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  await signIn(page, api);
  answerReports(api);
  let up = false;
  api.answer("get", "/clusters", () => (up ? CLUSTERS : down()));
  await page.goto("/app/reports?cluster=3");
  await expect(chip(page, "Cluster: 3")).toBeVisible();
  await chip(page, "Cluster: 3").click();
  await expect(alert(page, "Cluster")).toHaveText(
    "The clusters could not be read. The page tries again in 5 seconds.",
  );
  up = true;
  await page.clock.runFor(5000);
  await expect(chip(page, "Cluster: Hypervisor ransomware, autumn 2026")).toBeVisible();
  await expect(value(page, "Cluster", "Hypervisor ransomware, autumn 2026")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("Quality: one of five steps, and no request", async ({ page, api }) => {
  await open(page, api);
  const before = api.log().length;
  await chip(page, "Quality ≥").click();
  await expect(values(page, "Quality")).toHaveText([
    "0 · every report",
    "0.30 · the default",
    "0.50",
    "0.70",
    "0.90",
  ]);
  await value(page, "Quality", "0.30 · the default").click();
  await expect(page).toHaveURL(/\?quality=0\.3$/);
  await expect(chip(page, "Quality ≥ 0.30")).toHaveAttribute("aria-pressed", "true");
  // Zero is a choice, not the lack of one.
  await value(page, "Quality", "0 · every report").focus();
  await page.keyboard.press("Space");
  await expect(page).toHaveURL(/\?quality=0$/);
  await expect(chip(page, "Quality ≥ 0")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\/reports$/);
  await expect(chip(page, "Quality ≥")).toHaveAttribute("aria-pressed", "false");
  expect(api.log()).toHaveLength(before);
  // A score of the address between the steps keeps a button of its own.
  await page.goto("/app/reports?quality=0.42");
  await chip(page, "Quality ≥ 0.42").click();
  await expect(values(page, "Quality")).toHaveCount(6);
  await expect(value(page, "Quality", "0.42")).toHaveAttribute("aria-pressed", "true");
});

test("Verified: with or without a verified behavior, and no request", async ({ page, api }) => {
  await open(page, api);
  const before = api.log().length;
  await chip(page, "Verified").click();
  await expect(values(page, "Verified")).toHaveText([
    "With a verified behavior",
    "Without a verified behavior",
  ]);
  await value(page, "Verified", "With a verified behavior").click();
  await expect(page).toHaveURL(/\?verified=true$/);
  await expect(chip(page, "Verified: with a verified behavior")).toBeVisible();
  await value(page, "Verified", "Without a verified behavior").focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?verified=false$/);
  await expect(chip(page, "Verified: without a verified behavior")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(page).toHaveURL(/\/app\/reports$/);
  expect(api.log()).toHaveLength(before);
});

// Published: two dates.

test("Published: a start, an end or both, applied by the button or by Enter", async ({ page, api }) => {
  await open(page, api);
  const before = api.log().length;
  await chip(page, "Published").click();
  const from = panel(page, "Published").getByLabel("From");
  const to = panel(page, "Published").getByLabel("To");
  const apply = button(page, "Published", "Apply");
  await expect(from).toHaveAttribute("type", "date");
  await expect(apply).toHaveCSS("background-color", "rgb(242, 163, 58)");
  // Tab order: From, To, Apply. A date field has several stops of its
  // own, as many as the browser gives it.
  await from.focus();
  await tabTo(page, to);
  await tabTo(page, apply);
  await from.fill("2026-01-01");
  // Nothing is chosen until it is applied.
  await expect(page).toHaveURL(/\/app\/reports$/);
  await apply.click();
  await expect(page).toHaveURL(/\?from=2026-01-01$/);
  await expect(chip(page, "Published: from 2026-01-01")).toBeVisible();

  await to.fill("2026-06-30");
  await to.press("Enter");
  await expect(page).toHaveURL(/\?from=2026-01-01&to=2026-06-30$/);
  await expect(chip(page, "Published: 2026-01-01 to 2026-06-30")).toBeVisible();

  await from.fill("");
  await apply.focus();
  await page.keyboard.press("Space");
  await expect(page).toHaveURL(/\?to=2026-06-30$/);
  await expect(chip(page, "Published: until 2026-06-30")).toBeVisible();
  expect(api.log()).toHaveLength(before);
});

test("Published: an end before the start is refused, and nothing changes", async ({ page, api }) => {
  await open(page, api, "/app/reports?from=2026-03-01&to=2026-03-31");
  await chip(page, "Published: 2026-03-01 to 2026-03-31").click();
  const from = panel(page, "Published").getByLabel("From");
  const to = panel(page, "Published").getByLabel("To");
  await expect(from).toHaveValue("2026-03-01");
  await expect(to).toHaveValue("2026-03-31");
  await to.fill("2026-02-01");
  await button(page, "Published", "Apply").click();
  const refusal = alert(page, "Published");
  await expect(refusal).toHaveText("The end date is before the start date.");
  await expect(refusal).toHaveCSS("color", "rgb(255, 154, 143)");
  await expect(page).toHaveURL(/\?from=2026-03-01&to=2026-03-31$/);
  // Put right, it is applied and the line goes. The same day is a range.
  await to.fill("2026-03-01");
  await to.press("Enter");
  await expect(refusal).toHaveCount(0);
  await expect(page).toHaveURL(/\?from=2026-03-01&to=2026-03-01$/);
  // "Clear this filter" empties the fields.
  await clear(page, "Published").click();
  await expect(from).toHaveValue("");
  await expect(to).toHaveValue("");
  await expect(page).toHaveURL(/\/app\/reports$/);
});

// Actor: the newest listed, and a find field over names and aliases.

test("Actor: the newest are listed and chosen as values", async ({ page, api }) => {
  await open(page, api);
  await chip(page, "Actor").click();
  await expect(values(page, "Actor")).toHaveText(ACTORS.map((one) => one.name));
  expect(entities(api).map(query)).toEqual([{ kind: "actor", limit: "20" }]);
  await expect(panel(page, "Actor").getByText(UP_TO)).toBeVisible();
  await expect(
    panel(page, "Actor").getByText("The newest are listed. Find one that is not here by searching."),
  ).toBeVisible();
  // From the find field, Tab goes to the first value.
  await page.keyboard.press("Tab");
  await expect(value(page, "Actor", "Volt Typhoon")).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?actor=Volt\+Typhoon&actor=Scattered\+Spider$/);
  await expect(chip(page, "Actor: Volt Typhoon and Scattered Spider")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?actor=Volt\+Typhoon$/);
  expect(entities(api)).toHaveLength(1);
});

test("Actor: found by an alias as it is typed, chosen by keyboard, and the list stays for the next", async ({
  page,
  api,
}) => {
  await open(page, api);
  await chip(page, "Actor").focus();
  await page.keyboard.press("Enter");
  await expect(values(page, "Actor")).toHaveCount(6);
  await page.keyboard.type("bear");
  await expect(options(page)).toHaveCount(1);
  // The alias that matched is named.
  await expect(option(page, "APT29 · alias Cozy Bear")).toBeVisible();
  expect(query(entities(api).at(-1)!)).toEqual({ kind: "actor", q: "bear", limit: "50" });
  await expect(
    panel(page, "Actor").getByText('Found for "bear"; what is chosen stays listed.'),
  ).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?actor=APT29$/);
  await expect(chip(page, "Actor: APT29")).toBeVisible();
  await expect(value(page, "Actor", "APT29")).toHaveAttribute("aria-pressed", "true");
  // The list is still open on the same answer, the chosen one marked.
  await expect(option(page, "APT29 · alias Cozy Bear")).toHaveAttribute("aria-selected", "true");
  await expect(field(page, "Actor")).toHaveValue("bear");

  // Another search in the same list; what is chosen stays listed.
  await field(page, "Actor").fill("spider");
  await expect(options(page)).toHaveCount(2);
  await expect(option(page, "Scattered Spider")).toBeVisible();
  await expect(option(page, "APT29")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?actor=APT29&actor=Scattered\+Spider$/);
  // Enter on a chosen one takes it off again.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?actor=Scattered\+Spider$/);

  // Escape closes the list and empties the field; the picker stays.
  await page.keyboard.press("Escape");
  await expect(options(page)).toHaveCount(0);
  await expect(panel(page, "Actor")).toBeVisible();
  await expect(field(page, "Actor")).toHaveValue("");
  await expect(field(page, "Actor")).toBeFocused();
  await expect(
    panel(page, "Actor").getByText("The newest are listed. Find one that is not here by searching."),
  ).toBeVisible();
  // What was chosen is kept. Escape again closes the picker.
  await expect(page).toHaveURL(/\?actor=Scattered\+Spider$/);
  await page.keyboard.press("Escape");
  await expect(panel(page, "Actor")).toHaveCount(0);
  await expect(chip(page, "Actor: Scattered Spider")).toBeFocused();
  await expect(page).toHaveURL(/\?actor=Scattered\+Spider$/);
});

test("Actor: an item is chosen with the mouse, and the list stays open", async ({ page, api }) => {
  await open(page, api);
  await chip(page, "Actor").click();
  await field(page, "Actor").fill("a");
  await expect(options(page)).toHaveCount(4);
  await option(page, "Lazarus Group").click();
  await expect(page).toHaveURL(/\?actor=Lazarus\+Group$/);
  await expect(options(page)).toHaveCount(4);
  await option(page, "Cluster Amber").click();
  await expect(page).toHaveURL(/\?actor=Lazarus\+Group&actor=Cluster\+Amber$/);
  // A press outside the list closes it.
  await panel(page, "Actor").locator("h2").click();
  await expect(options(page)).toHaveCount(0);
  await expect(panel(page, "Actor")).toBeVisible();
});

test("Actor: a slow answer never replaces a newer one, and is cancelled", async ({ page, api }) => {
  await open(page, api);
  const slow = held();
  api.answer("get", "/entities", async (call) => {
    const q = call.query["q"]?.[0];
    if (q === "s") {
      // The first search answers long after the second.
      await slow.promise;
      return [entity(99, "actor", "A stale answer")];
    }
    return found(ACTORS, q);
  });
  await chip(page, "Actor").click();
  await expect(values(page, "Actor")).toHaveCount(6);
  await page.keyboard.type("s");
  await expect(page.getByText("Searching…")).toBeVisible();
  await page.keyboard.type("pider");
  await expect(options(page)).toHaveCount(1);
  await expect(option(page, "Scattered Spider")).toBeVisible();
  const first = entities(api).find((call) => call.query["q"]?.[0] === "s")!;
  await expect.poll(() => first.aborted).toBe(true);
  slow.release();
  await page.waitForTimeout(300);
  await expect(options(page)).toHaveCount(1);
  await expect(page.getByText("A stale answer")).toHaveCount(0);
});

test("Actor: answers out of order leave the list of what was typed last", async ({ page, api }) => {
  await open(page, api);
  const gates = new Map<string, { promise: Promise<void>; release: () => void }>();
  api.answer("get", "/entities", async (call) => {
    const q = call.query["q"]?.[0];
    if (q === undefined) return ACTORS;
    const gate = held<void>();
    gates.set(q, gate);
    await gate.promise;
    return found(ACTORS, q);
  });
  await chip(page, "Actor").click();
  await page.keyboard.type("fin");
  await expect.poll(() => gates.has("fin")).toBe(true);
  // The newest search is answered first, then the older ones.
  gates.get("fin")!.release();
  await expect(option(page, "FIN7")).toBeVisible();
  for (const q of ["fi", "f"]) gates.get(q)?.release();
  await page.waitForTimeout(300);
  await expect(options(page)).toHaveCount(1);
  await expect(option(page, "FIN7")).toBeVisible();
});

test("Actor: Escape closes an empty list first and the picker second", async ({ page, api }) => {
  await open(page, api);
  let answer: "none" | "down" | "slow" = "none";
  const slow = held();
  api.answer("get", "/entities", async (call) => {
    if (call.query["q"] === undefined) return ACTORS;
    if (answer === "slow") await slow.promise;
    return answer === "down" ? down() : [];
  });

  // Nothing found.
  await chip(page, "Actor").click();
  await field(page, "Actor").fill("zzz");
  const nothing = page.getByText('Nothing found for "zzz".');
  await expect(nothing).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(nothing).toBeHidden();
  await expect(panel(page, "Actor")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel(page, "Actor")).toHaveCount(0);
  await expect(chip(page, "Actor")).toBeFocused();

  // A search that failed.
  answer = "down";
  await page.keyboard.press("Enter");
  await field(page, "Actor").fill("boom");
  const failed = page.getByText("The actors could not be read. Try again.");
  await expect(failed).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(failed).toBeHidden();
  await expect(panel(page, "Actor")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel(page, "Actor")).toHaveCount(0);
  await expect(chip(page, "Actor")).toBeFocused();

  // A search under way: closing the list cancels it.
  answer = "slow";
  await page.keyboard.press("Enter");
  await field(page, "Actor").fill("wait");
  const searching = page.getByText("Searching…");
  await expect(searching).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(searching).toBeHidden();
  await expect(panel(page, "Actor")).toBeVisible();
  await expect.poll(() => entities(api).find((call) => call.query["q"]?.[0] === "wait")!.aborted).toBe(true);
  await page.keyboard.press("Escape");
  await expect(panel(page, "Actor")).toHaveCount(0);
  await expect(chip(page, "Actor")).toBeFocused();
  slow.release();
});

test("Actor: a search that fails for a passing reason is tried again, until the picker closes", async ({
  page,
  api,
}) => {
  await openTimed(page, api);
  let answer: "down" | "up" = "down";
  api.answer("get", "/entities", (call) => {
    if (call.query["q"] === undefined) return ACTORS;
    return answer === "down" ? down() : found(ACTORS, call.query["q"]![0]);
  });
  await chip(page, "Actor").click();
  await expect(values(page, "Actor")).toHaveCount(6);
  await field(page, "Actor").fill("fin");
  const failed = page.getByText("The actors could not be read. Try again.");
  await expect(failed).toBeVisible();
  const asked = entities(api).length;
  // Still down after 5 seconds: asked once more, and then after 10.
  await page.clock.runFor(5000);
  await expect.poll(() => entities(api).length).toBe(asked + 1);
  await expect(page.getByText("Searching…")).toBeHidden();
  await expect(failed).toBeVisible();
  await page.clock.runFor(9000);
  expect(entities(api)).toHaveLength(asked + 1);
  answer = "up";
  await page.clock.runFor(1000);
  await expect(option(page, "FIN7")).toBeVisible();
  expect(entities(api)).toHaveLength(asked + 2);
  await page.clock.runFor(120_000);
  expect(entities(api)).toHaveLength(asked + 2);

  // It fails again, and the picker is closed while a try is still to come.
  answer = "down";
  await field(page, "Actor").fill("spider");
  await expect(failed).toBeVisible();
  const before = entities(api).length;
  await close(page, "Actor").click();
  await expect(panel(page, "Actor")).toHaveCount(0);
  await page.clock.runFor(300_000);
  expect(entities(api)).toHaveLength(before);
});

test("Actor: leaving the page ends a search and the tries still to come", async ({ page, api }) => {
  await openTimed(page, api);
  api.answer("get", "/entities", (call) => (call.query["q"] === undefined ? ACTORS : down()));
  await chip(page, "Actor").click();
  await field(page, "Actor").fill("fin");
  await expect(page.getByText("The actors could not be read. Try again.")).toBeVisible();
  // Campaigns reads its list once, and does not poll.
  api.answer("get", "/campaigns", []);
  await page.locator('nav a[href="/app/campaigns"]').click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Campaigns");
  const before = api.log().length;
  await page.clock.runFor(300_000);
  expect(api.log()).toHaveLength(before);
});

test("Actor: a key refused in the middle of a search opens the key dialog, and the next key searches", async ({
  page,
  api,
}) => {
  await open(page, api);
  let refused = true;
  api.answer("get", "/entities", (call) => {
    if (call.query["q"] === undefined) return ACTORS;
    return refused ? unauthenticated() : found(ACTORS, call.query["q"]![0]);
  });
  await chip(page, "Actor").click();
  await expect(values(page, "Actor")).toHaveCount(6);
  await field(page, "Actor").pressSequentially("fin");
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  expect(await storedKey(page)).toBeNull();
  const asked = entities(api).length;

  // Another key is accepted over the picker, which is still open.
  refused = false;
  await dialog.getByRole("textbox", { name: "API key" }).fill("the-next-key");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(panel(page, "Actor")).toBeVisible();
  await expect(page.getByText("The actors could not be read. Try again.")).toHaveCount(0);
  await expect(page.getByText("The actors cannot be read without a key.")).toHaveCount(0);
  // The page read its lists again with the new key; no search was made
  // by itself.
  await expect.poll(() => entities(api).at(-1)!.key).toBe("the-next-key");
  expect(entities(api).slice(asked).every((call) => call.query["q"] === undefined)).toBe(true);
  await expect(values(page, "Actor")).toHaveCount(6);
  // The next search is made with the new key and is answered.
  await field(page, "Actor").fill("fin");
  await expect(option(page, "FIN7")).toBeVisible();
  const last = entities(api).at(-1)!;
  expect(last.key).toBe("the-next-key");
  expect(query(last)).toEqual({ kind: "actor", q: "fin", limit: "50" });
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?actor=FIN7$/);
});

test("Actor: with no key in the tab a search asks the service nothing", async ({ page, api }) => {
  await open(page, api);
  api.answer("get", "/entities", (call) => (call.query["q"] === undefined ? ACTORS : unauthenticated()));
  await chip(page, "Actor").click();
  await expect(values(page, "Actor")).toHaveCount(6);
  await field(page, "Actor").pressSequentially("fin");
  const dialog = keyDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "API key" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  const asked = api.log().length;
  if (!(await panel(page, "Actor").isVisible())) await chip(page, "Actor").click();
  await field(page, "Actor").pressSequentially("spider");
  await expect(page.getByText("The actors cannot be read without a key.")).toBeVisible();
  expect(api.log()).toHaveLength(asked);
  await expect(dialog).toBeHidden();
});

test("Actor: a name with markup is text in the list, among the values and on the chip", async ({
  page,
  api,
}) => {
  const name = '<img src=x onerror="document.title=1"> [link](javascript:document.title=2) **bold**';
  await open(page, api);
  api.answer("get", "/entities", (call) =>
    call.query["q"] === undefined
      ? ACTORS
      : [entity(50, "actor", name, { matched_alias: "<b>alias</b>" })],
  );
  await chip(page, "Actor").click();
  await field(page, "Actor").fill("img");
  await expect(option(page, `${name} · alias <b>alias</b>`)).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(value(page, "Actor", name)).toHaveAttribute("aria-pressed", "true");
  await expect(chip(page, `Actor: ${name}`)).toBeVisible();
  await expect(page.locator("main img, main b, main strong, [role=listbox] img, [role=listbox] b")).toHaveCount(0);
  await expect(page).toHaveTitle("llm-tradecraft-db");
  // It is read back from the address as it was chosen.
  await page.reload();
  await expect(chip(page, `Actor: ${name}`)).toBeVisible();
});

// Tool: tools and malware as one list.

test("Tool: tools and malware are one list, read and searched with a request for each kind", async ({
  page,
  api,
}) => {
  await open(page, api);
  await chip(page, "Tool").click();
  // Newest first across the two kinds.
  await expect(values(page, "Tool")).toHaveText([
    "SUNBURST",
    "ScreenConnect",
    "QakBot",
    "Mimikatz",
    "Cobalt Strike",
    "Evilginx",
    "BlackCat",
    "certutil",
  ]);
  expect(entities(api).map(query)).toEqual([
    { kind: "tool", limit: "20" },
    { kind: "malware", limit: "20" },
  ]);
  await page.keyboard.type("c");
  await expect(options(page)).toHaveText([/ScreenConnect$/, /Cobalt Strike$/, /BlackCat$/, /certutil$/]);
  expect(entities(api).slice(2).filter((call) => call.query["q"]?.[0] === "c").map(query)).toEqual([
    { kind: "tool", q: "c", limit: "50" },
    { kind: "malware", q: "c", limit: "50" },
  ]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await field(page, "Tool").fill("alphv");
  await expect(option(page, "BlackCat · alias ALPHV")).toBeVisible();
  await option(page, "BlackCat · alias ALPHV").click();
  await expect(page).toHaveURL(/\?tool=Cobalt\+Strike&tool=BlackCat$/);
  await expect(chip(page, "Tool: Cobalt Strike and BlackCat")).toBeVisible();
  await expect(
    panel(page, "Tool").getByText('Found for "alphv"; what is chosen stays listed.'),
  ).toBeVisible();
});

test("Tool: when one of its two lists fails the search fails, and both are asked again", async ({
  page,
  api,
}) => {
  await openTimed(page, api);
  let answer: "down" | "up" = "down";
  api.answer("get", "/entities", (call) => {
    const kind = call.query["kind"]![0];
    const q = call.query["q"]?.[0];
    if (q !== undefined && kind === "malware" && answer === "down") return down();
    return found(kind === "tool" ? TOOLS : MALWARE, q);
  });
  await chip(page, "Tool").click();
  await expect(values(page, "Tool")).toHaveCount(8);
  await field(page, "Tool").fill("mimi");
  await expect(page.getByText("The tools could not be read. Try again.")).toBeVisible();
  await expect(options(page)).toHaveCount(0);
  const asked = entities(api).length;
  answer = "up";
  await page.clock.runFor(5000);
  await expect(option(page, "Mimikatz")).toBeVisible();
  expect(entities(api).slice(asked).map(query)).toEqual([
    { kind: "tool", q: "mimi", limit: "50" },
    { kind: "malware", q: "mimi", limit: "50" },
  ]);
});

// Tag: a key by itself, or a key with a value.

test("Tag: the tags in use on reports, a key by itself as 'any value'", async ({ page, api }) => {
  await open(page, api);
  await chip(page, "Tag").click();
  // By key, the key by itself first. The tag no report carries is not offered.
  await expect(values(page, "Tag")).toHaveText([
    "priority · any value",
    "priority:high",
    "sector · any value",
    "sector:finance",
    "sector:telecom",
    "status · any value",
    "status:reviewed",
  ]);
  expect(api.calls("get", "/tags").map(query)).toEqual([{ limit: "50" }]);
  await value(page, "Tag", "priority · any value").click();
  await value(page, "Tag", "sector:finance").focus();
  await page.keyboard.press("Space");
  await expect(page).toHaveURL(/\?tag=priority&tag=sector%3Afinance$/);
  await expect(chip(page, "Tag: priority and sector:finance")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?tag=priority$/);
});

test("Tag: the tags of one key are found by the whole key, as it is typed", async ({ page, api }) => {
  await open(page, api);
  await chip(page, "Tag").focus();
  await page.keyboard.press("Enter");
  await expect(values(page, "Tag")).toHaveCount(7);
  // A part of a key finds nothing: the service matches the whole key.
  await page.keyboard.type("sec");
  await expect(page.getByText('Nothing found for "sec".')).toBeVisible();
  await page.keyboard.type("tor");
  await expect(options(page)).toHaveText([/sector · any value$/, /sector:finance$/, /sector:telecom$/]);
  expect(query(api.calls("get", "/tags").at(-1)!)).toEqual({ key: "sector", limit: "200" });
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?tag=sector%3Atelecom$/);
  await expect(value(page, "Tag", "sector:telecom")).toHaveAttribute("aria-pressed", "true");
  // A key is lower-case, so what is typed is asked for in lower case.
  await field(page, "Tag").fill("Status");
  await expect(option(page, "status:reviewed")).toBeVisible();
  expect(query(api.calls("get", "/tags").at(-1)!)).toEqual({ key: "status", limit: "200" });
  // What is chosen stays listed whatever is searched.
  await expect(option(page, "sector:telecom")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(chip(page, "Tag: sector:telecom")).toBeFocused();
});

test("Tag: a tag of the address that no list has stays listed", async ({ page, api }) => {
  await open(page, api, "/app/reports?tag=campaign-x&tag=sector:energy");
  await chip(page, "Tag: campaign-x and sector:energy").click();
  await expect(values(page, "Tag")).toHaveCount(9);
  await expect(value(page, "Tag", "campaign-x · any value")).toHaveAttribute("aria-pressed", "true");
  await expect(value(page, "Tag", "sector:energy")).toHaveAttribute("aria-pressed", "true");
});

// Technique: found by ID or name.

test("Technique: found as it is typed, listed with what it is under and what the release says", async ({
  page,
  api,
}) => {
  await open(page, api);
  await chip(page, "Technique").focus();
  await page.keyboard.press("Enter");
  // Nothing is listed before a search, and nothing was asked.
  await expect(values(page, "Technique")).toHaveCount(0);
  expect(api.calls("get", "/techniques")).toHaveLength(0);
  await expect(
    panel(page, "Technique").getByText("Search to list techniques. What is chosen is shown."),
  ).toBeVisible();
  await expect(panel(page, "Technique").getByText(UP_TO)).toBeVisible();

  await page.keyboard.type("process injection");
  await expect(options(page)).toHaveText([
    /T1055 Process Injection$/,
    /T1055\.001 Dynamic-link Library Injection · under Process Injection$/,
    /T1055\.012 Process Hollowing · under Process Injection$/,
  ]);
  expect(query(api.calls("get", "/techniques").at(-1)!)).toEqual({
    q: "process injection",
    limit: "50",
  });
  await expect(
    panel(page, "Technique").getByText(
      'Found for "process injection", in the order of their IDs; what is chosen stays listed.',
    ),
  ).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?technique=T1055$/);
  await expect(chip(page, "Technique: T1055 and sub-techniques")).toBeVisible();
  // What is chosen is shown among the values, with its name.
  await expect(values(page, "Technique")).toHaveText(["T1055 Process Injection"]);
  await expect(value(page, "Technique", "T1055 Process Injection")).toHaveAttribute("aria-pressed", "true");

  // Deprecated and revoked techniques are listed and marked.
  await field(page, "Technique").fill("t107");
  await expect(options(page)).toHaveText([
    /T1072 Software Deployment Tools · deprecated in 20\.1$/,
    /T1078 Valid Accounts · revoked in 20\.1$/,
    /T1055 Process Injection$/,
  ]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?technique=T1055&technique=T1078$/);
  await expect(chip(page, "Technique: T1055 and T1078, with sub-techniques")).toBeVisible();
  await expect(values(page, "Technique")).toHaveText([
    "T1055 Process Injection",
    "T1078 Valid Accounts · revoked in 20.1",
  ]);

  // List, then picker.
  await page.keyboard.press("Escape");
  await expect(options(page)).toHaveCount(0);
  // A value is taken off by its button.
  await value(page, "Technique", "T1055 Process Injection").click();
  await expect(page).toHaveURL(/\?technique=T1078$/);
  await value(page, "Technique", "T1078 Valid Accounts · revoked in 20.1").focus();
  await page.keyboard.press("Escape");
  await expect(panel(page, "Technique")).toHaveCount(0);
  await expect(chip(page, "Technique: T1078 and sub-techniques")).toBeFocused();
});

test("Technique: a technique of the address is shown by its ID until a search names it", async ({
  page,
  api,
}) => {
  await open(page, api, "/app/reports?technique=t1055&technique=T1566");
  // The ID is written as the service writes it.
  await chip(page, "Technique: T1055 and T1566, with sub-techniques").click();
  await expect(values(page, "Technique")).toHaveText(["T1055", "T1566"]);
  expect(api.calls("get", "/techniques")).toHaveLength(0);
  await field(page, "Technique").fill("t1055");
  await expect(options(page)).toHaveCount(4);
  // The chosen one that the search did not find stays in the list.
  await expect(option(page, "T1566")).toHaveAttribute("aria-selected", "true");
  await expect(option(page, "T1055 Process Injection")).toHaveAttribute("aria-selected", "true");
  await expect(values(page, "Technique")).toHaveText(["T1055 Process Injection", "T1566"]);
});

test("Technique: a slow answer never replaces a newer one, and is cancelled", async ({ page, api }) => {
  await open(page, api);
  const slow = held();
  api.answer("get", "/techniques", async (call) => {
    if (call.query["q"]![0] !== "t") return [TECHNIQUES[4]!];
    await slow.promise;
    return [technique("T9999", "Stale answer")];
  });
  await chip(page, "Technique").click();
  await page.keyboard.type("t");
  await expect(page.getByText("Searching…")).toBeVisible();
  await page.keyboard.type("1078");
  await expect(options(page)).toHaveCount(1);
  await expect.poll(() => api.calls("get", "/techniques")[0]!.aborted).toBe(true);
  slow.release();
  await page.waitForTimeout(300);
  await expect(options(page)).toHaveText([/T1078 Valid Accounts · revoked in 20\.1$/]);
  await expect(page.getByText("Stale answer")).toHaveCount(0);
});

test("Technique: what the service says is wrong with the text typed is shown in its words", async ({
  page,
  api,
}) => {
  await open(page, api);
  const said = "q must not contain <b>that</b>.";
  api.answer("get", "/techniques", () => refuse(422, "invalid_request", said));
  await chip(page, "Technique").click();
  await field(page, "Technique").fill("x");
  await expect(page.getByText(said)).toBeVisible();
  await expect(page.locator("[role=listbox] b, main b")).toHaveCount(0);
});

// The limit of 20 values (the artboard's `atValueLimit`).

const twenty = (index: number) => `value ${index + 1}`;
const LIMITED: [string, string, string][] = [
  // The chip, the parameter, a value that is listed and not chosen.
  ["Platform", "platform", "Windows"],
  ["Actor", "actor", "FIN7"],
  ["Tool", "tool", "Mimikatz"],
  ["Tag", "tag", "sector:finance"],
];

for (const [name, param, other] of LIMITED) {
  test(`${name}: at 20 values the line warns, the rest are greyed, and one more is refused`, async ({
    page,
    api,
  }) => {
    const valueOf = param === "tag" ? (index: number) => `key${index + 1}` : twenty;
    await open(page, api, `/app/reports?${many(param, 20, valueOf)}`);
    await chips(page).locator("button").filter({ hasText: new RegExp(`^${name}: `) }).first().click();
    const line = panel(page, name).getByText(AT_LIMIT);
    await expect(line).toHaveCSS("color", "rgb(246, 189, 107)");
    await expect(panel(page, name).getByText(UP_TO)).toHaveCount(0);
    await expect(pressed(page, name)).toHaveCount(20);
    // A value that is not chosen is greyed; pressing it changes nothing
    // and says why.
    await expect(value(page, name, other)).toHaveCSS("color", "rgb(136, 146, 160)");
    const before = page.url();
    await value(page, name, other).focus();
    await page.keyboard.press("Enter");
    const refusal = alert(page, name);
    await expect(refusal).toHaveText(FULL);
    await expect(refusal).toHaveCSS("color", "rgb(255, 154, 143)");
    await expect(value(page, name, other)).toHaveAttribute("aria-pressed", "false");
    expect(page.url()).toBe(before);

    // One is taken off: the line goes back, the message goes, and the
    // value can be added.
    const first = param === "tag" ? "key1 · any value" : "value 1";
    await value(page, name, first).click();
    await expect(refusal).toHaveCount(0);
    await expect(panel(page, name).getByText(UP_TO)).toBeVisible();
    await expect(value(page, name, other)).toHaveCSS("color", "rgb(201, 209, 219)");
    await value(page, name, other).click();
    await expect(value(page, name, other)).toHaveAttribute("aria-pressed", "true");
    await expect(line).toBeVisible();
    await expect.poll(() => new URL(page.url()).searchParams.getAll(param)).toHaveLength(20);
  });
}

test("Actor: at 20 values an item found by searching is greyed and refused as well", async ({
  page,
  api,
}) => {
  await open(page, api, `/app/reports?${many("actor", 20)}`);
  await chips(page).locator("button").filter({ hasText: /^Actor: / }).first().click();
  await field(page, "Actor").fill("fin");
  await expect(option(page, "FIN7")).toHaveCSS("color", "rgb(136, 146, 160)");
  const before = page.url();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(alert(page, "Actor")).toHaveText(FULL);
  await expect(option(page, "FIN7")).toHaveAttribute("aria-selected", "false");
  expect(page.url()).toBe(before);
  // A chosen one is taken off in the list: there is room again.
  await option(page, "value 20").click();
  await expect(alert(page, "Actor")).toHaveCount(0);
  await option(page, "FIN7").click();
  await expect(option(page, "FIN7")).toHaveAttribute("aria-selected", "true");
  expect(new URL(page.url()).searchParams.getAll("actor").at(-1)).toBe("FIN7");
});

test("Technique: at 20 values the line warns and one more is refused", async ({ page, api }) => {
  const ids = (index: number) => `T${1100 + index}`;
  await open(page, api, `/app/reports?${many("technique", 20, ids)}`);
  await chips(page).locator("button").filter({ hasText: /^Technique: / }).first().click();
  await expect(panel(page, "Technique").getByText(AT_LIMIT)).toHaveCSS("color", "rgb(246, 189, 107)");
  await expect(values(page, "Technique")).toHaveCount(20);
  await field(page, "Technique").fill("t1078");
  await expect(option(page, "T1078 Valid Accounts · revoked in 20.1")).toHaveCSS(
    "color",
    "rgb(136, 146, 160)",
  );
  const before = page.url();
  await option(page, "T1078 Valid Accounts · revoked in 20.1").click();
  await expect(alert(page, "Technique")).toHaveText(FULL);
  expect(page.url()).toBe(before);
  await page.keyboard.press("Escape");
  await value(page, "Technique", "T1100").click();
  await expect(alert(page, "Technique")).toHaveCount(0);
  await expect(panel(page, "Technique").getByText(UP_TO)).toBeVisible();
  await field(page, "Technique").fill("t1078");
  await option(page, "T1078 Valid Accounts · revoked in 20.1").click();
  await expect(values(page, "Technique")).toHaveCount(20);
  await expect(panel(page, "Technique").getByText(AT_LIMIT)).toBeVisible();
});

test("more than 20 values in an address are cut to the 20 the service takes", async ({ page, api }) => {
  await open(page, api, `/app/reports?${many("platform", 25)}`);
  await chips(page).locator("button").filter({ hasText: /^Platform: / }).first().click();
  await expect(pressed(page, "Platform")).toHaveCount(20);
  await expect(panel(page, "Platform").getByText(AT_LIMIT)).toBeVisible();
});

// Every filter, set through its picker.

test("each filter set through its picker is in the address, and Search sends them on", async ({
  page,
  api,
}) => {
  await open(page, api, "/app/reports?state=ready");
  await chip(page, "Platform").click();
  await value(page, "Platform", "Windows").click();
  await value(page, "Platform", "Linux").click();
  await chip(page, "Technique").click();
  await field(page, "Technique").fill("t1055");
  await option(page, "T1055 Process Injection").click();
  await chip(page, "Published").click();
  await panel(page, "Published").getByLabel("From").fill("2026-01-01");
  await panel(page, "Published").getByLabel("To").fill("2026-06-30");
  await button(page, "Published", "Apply").click();
  await chip(page, "Actor").click();
  await value(page, "Actor", "APT29").click();
  await chip(page, "Tool").click();
  await value(page, "Tool", "Mimikatz").click();
  await chip(page, "Publisher").click();
  await value(page, "Publisher", "Sample Publisher Two").click();
  await chip(page, "Tag").click();
  await value(page, "Tag", "sector:finance").click();
  await chip(page, "Cluster").click();
  await value(page, "Cluster", "Mail tenant consent phishing").click();
  await chip(page, "Quality ≥").click();
  await value(page, "Quality", "0.50").click();
  await chip(page, "Verified").click();
  await value(page, "Verified", "Without a verified behavior").click();
  await close(page, "Verified").click();

  await expect.poll(() => new URL(page.url()).search).toBe(`?state=ready&${EVERY}`);
  await expect(chips(page).locator("button:not([aria-label])")).toHaveText(SET);
  // The inventory does not change with the search filters: its list was
  // asked for once, by its own state.
  expect(api.calls("get", "/reports").map(query)).toEqual([{ state: "ready", limit: "51" }]);
  // Reloaded, the page is the same.
  await page.reload();
  await expect(chips(page).locator("button:not([aria-label])")).toHaveText(SET);
  await page.getByRole("searchbox", { name: /^Search the text/ }).fill("credential theft");
  await page.keyboard.press("Enter");
  await expect.poll(() => search(page)).toBe(
    "?q=credential theft&platform=Windows&platform=Linux&technique=T1055&from=2026-01-01&to=2026-06-30" +
      "&actor=APT29&tool=Mimikatz&publisher=Sample Publisher Two&tag=sector:finance&cluster=2&quality=0.5&verified=false",
  );
  await expect(page).toHaveURL(/\/app\/search\?/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Top 4 reports/);
  expect(api.calls("post", "/search").map((call) => call.body)).toEqual([
    { query: "credential theft", filters: EVERY_SENT },
  ]);
});

test("a reader uses the pickers as an operator does", async ({ page, api }) => {
  await signIn(page, api, READER);
  answerReports(api);
  answerPickers(api);
  await page.goto("/app/reports");
  await expect(keyInUse(page, READER)).toBeVisible();
  await chip(page, "Actor").click();
  await field(page, "Actor").fill("bear");
  await option(page, "APT29 · alias Cozy Bear").click();
  await expect(chip(page, "Actor: APT29")).toBeVisible();
  await chip(page, "Cluster").click();
  await value(page, "Cluster", "Build pipeline intrusions").click();
  await expect(page).toHaveURL(/\?actor=APT29&cluster=1$/);
});

test("many values wrap inside the picker and none is cut off", async ({ page, api }) => {
  await signIn(page, api);
  answerReports(api);
  api.answer("get", "/search/values", {
    platforms: Array.from({ length: 120 }, (_, index) => `Platform number ${index + 1}`),
    publishers: [],
    sectors: [],
    locations: [],
  });
  api.answer("get", "/clusters", [cluster(1, "A cluster")]);
  api.answer("get", "/tags", [tag(1, "a", null)]);
  await page.goto("/app/reports");
  await chip(page, "Platform").click();
  await expect(values(page, "Platform")).toHaveCount(120);
  const box = (await panel(page, "Platform").boundingBox())!;
  for (const index of [0, 60, 119]) {
    const one = (await values(page, "Platform").nth(index).boundingBox())!;
    expect(one.x).toBeGreaterThanOrEqual(box.x);
    expect(one.x + one.width).toBeLessThanOrEqual(box.x + box.width);
    expect(one.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1440);
  expect(APT29.name).toBe("APT29");
});
