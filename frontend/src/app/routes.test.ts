import { expect, test } from "vitest";
import { admits, allows, NAV, navFor, PAGES, refusal, routeFor, type Role } from "./routes";

const labels = (role: Role) => navFor(role).map((entry) => entry.label);

test("each role sees its navigation items, in the artboards' order", () => {
  expect(labels("operator")).toEqual([
    "Reports",
    "Review queue",
    "Entities",
    "Campaigns",
    "Clusters",
    "Feeds",
    "Jobs",
    "ATT&CK releases",
  ]);
  const readers = ["Reports", "Entities", "Campaigns", "Clusters", "Feeds"];
  expect(labels("submitter")).toEqual(readers);
  expect(labels("reader")).toEqual(readers);
});

test("a role may do what a lesser role may", () => {
  expect(allows("operator", "operator")).toBe(true);
  expect(allows("operator", "submitter")).toBe(true);
  expect(allows("operator", "reader")).toBe(true);
  expect(allows("submitter", "operator")).toBe(false);
  expect(allows("submitter", "submitter")).toBe(true);
  expect(allows("submitter", "reader")).toBe(true);
  expect(allows("reader", "operator")).toBe(false);
  expect(allows("reader", "submitter")).toBe(false);
  expect(allows("reader", "reader")).toBe(true);
});

test("every address of the README's page table is in the table, with its role", () => {
  const roles = Object.fromEntries(PAGES.map((page) => [page.path, page.role]));
  expect(roles).toEqual({
    reports: "reader",
    "reports/new": "submitter",
    "reports/:id": "reader",
    "reports/:id/text": "reader",
    "reports/:id/figures": "reader",
    search: "reader",
    review: "operator",
    "review/:id/text": "operator",
    "review/:id/figures": "operator",
    campaigns: "reader",
    "campaigns/:id": "reader",
    "briefs/:id": "reader",
    entities: "reader",
    "entities/:kind/:id": "reader",
    clusters: "reader",
    "clusters/:id": "reader",
    feeds: "reader",
    "feeds/new": "operator",
    "feeds/:id": "reader",
    jobs: "operator",
    attack: "operator",
    "_trial/pickers": "reader",
    // The address with no page: the placeholder's.
    "_trial/unbuilt": "reader",
    "_trial/editor": "reader",
    "_trial/errors": "operator",
  });
});

test("a page's role is at least its navigation item's, and a closed page says whom it is for", () => {
  for (const page of PAGES) {
    const item = NAV.find((entry) => entry.id === page.nav);
    if (item) expect(allows(page.role, item.role), page.path).toBe(true);
    if (page.role !== "reader") expect(page.closed, page.path).toBeDefined();
  }
  // What the navigation hides, the address refuses.
  for (const item of NAV) {
    const page = routeFor(item.to)!.route;
    expect(page.role, item.to).toBe(item.role);
    expect(page.nav).toBe(item.id);
  }
});

test("an address finds its page and the navigation item to mark", () => {
  const at = (path: string) => {
    const found = routeFor(path);
    return found ? [found.route.path, found.route.nav, found.params] : null;
  };
  expect(at("/reports")).toEqual(["reports", "reports", {}]);
  expect(at("/reports/")).toEqual(["reports", "reports", {}]);
  expect(at("/reports/new")).toEqual(["reports/new", "reports", {}]);
  expect(at("/reports/17")).toEqual(["reports/:id", "reports", { id: "17" }]);
  expect(at("/reports/17/text")).toEqual(["reports/:id/text", "reports", { id: "17" }]);
  expect(at("/reports/17/figures")).toEqual(["reports/:id/figures", "reports", { id: "17" }]);
  expect(at("/search")).toEqual(["search", "reports", {}]);
  expect(at("/review")).toEqual(["review", "review", {}]);
  expect(at("/review/9/text")).toEqual(["review/:id/text", "review", { id: "9" }]);
  expect(at("/review/9/figures")).toEqual(["review/:id/figures", "review", { id: "9" }]);
  expect(at("/campaigns")).toEqual(["campaigns", "campaigns", {}]);
  expect(at("/campaigns/3")).toEqual(["campaigns/:id", "campaigns", { id: "3" }]);
  expect(at("/briefs/2")).toEqual(["briefs/:id", "campaigns", { id: "2" }]);
  expect(at("/entities")).toEqual(["entities", "entities", {}]);
  expect(at("/entities/tool/5")).toEqual(["entities/:kind/:id", "entities", { kind: "tool", id: "5" }]);
  expect(at("/clusters")).toEqual(["clusters", "clusters", {}]);
  expect(at("/clusters/4")).toEqual(["clusters/:id", "clusters", { id: "4" }]);
  expect(at("/feeds")).toEqual(["feeds", "feeds", {}]);
  // Before a feed's address, or "new" would be taken for no feed at all.
  expect(at("/feeds/new")).toEqual(["feeds/new", "feeds", {}]);
  expect(at("/feeds/7")).toEqual(["feeds/:id", "feeds", { id: "7" }]);
  expect(at("/jobs")).toEqual(["jobs", "jobs", {}]);
  expect(at("/attack")).toEqual(["attack", "attack", {}]);
  expect(at("/_trial/editor")).toEqual(["_trial/editor", null, {}]);
});

test("an address that is nothing is not found", () => {
  for (const path of [
    "/no/such/page",
    "/",
    "/reports/abc",
    "/reports/0",
    "/reports/-1",
    "/reports/1.5",
    "/reports/01",
    "/reports/17/other",
    "/entities/group/5",
    "/entities/tool",
    "/review/9",
    "/feeds/0",
    "/feeds/old",
    "/feeds/7/items",
    "/key/more",
    "/Reports",
  ]) {
    expect(routeFor(path), path).toBeNull();
  }
});

test("a page is shown to a role that may open it, and stays once shown", () => {
  expect(admits("reader", "reader", false)).toBe(true);
  expect(admits("reader", "operator", false)).toBe(false);
  expect(admits("submitter", "submitter", false)).toBe(true);
  expect(admits("submitter", "operator", false)).toBe(false);
  expect(admits("operator", "operator", false)).toBe(true);
  // The role is not known: nothing is shown that was not shown before.
  expect(admits(null, "reader", false)).toBe(false);
  // The key was replaced by a lesser one while the page was open.
  expect(admits("reader", "operator", true)).toBe(true);
  expect(admits(null, "operator", true)).toBe(true);
});

test("the refusal names the page, whom it is for and the key in use", () => {
  const jobs = routeFor("/jobs")!.route;
  expect(refusal(jobs, "reader")).toEqual({
    head: "This key cannot open Jobs",
    text: "Jobs are for operator keys. The key in use is a reader key.",
  });
  expect(refusal(routeFor("/feeds/new")!.route, "submitter")).toEqual({
    head: "This key cannot open Add a feed",
    text: "Adding a feed is for operator keys. The key in use is a submitter key.",
  });
  expect(refusal(routeFor("/reports/new")!.route, "reader")).toEqual({
    head: "This key cannot open Add a report",
    text: "Adding a report is for submitter and operator keys. The key in use is a reader key.",
  });
  expect(refusal(routeFor("/review/3/text")!.route, "submitter").head).toBe(
    "This key cannot open the review queue",
  );
});
