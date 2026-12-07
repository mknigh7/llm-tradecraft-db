// The addresses of the application, under /app/ (design 8.6, "Addresses";
// the table in README.md). One entry for each page: its address, its name,
// the navigation item it belongs to, and the least role that may open it
// (design 10.1). `src/app/pages.tsx` says which of them are built.
//
// Filters and a citation's line range are query parameters and are not
// part of this table: `reports/7/text?lines=120-134`, `?figure=3`.
import type { components } from "../api/schema";

export type Role = components["schemas"]["ApiKeyRole"];

const RANK: Record<Role, number> = { reader: 0, submitter: 1, operator: 2 };

/** True when a key of `role` may do what needs `needs`. */
export function allows(role: Role, needs: Role): boolean {
  return RANK[role] >= RANK[needs];
}

export type NavId =
  | "reports"
  | "review"
  | "entities"
  | "campaigns"
  | "clusters"
  | "feeds"
  | "jobs"
  | "attack";

export type NavEntry = { id: NavId; label: string; to: string; role: Role };

/** The navigation, in the order the artboards draw it. */
export const NAV: readonly NavEntry[] = [
  { id: "reports", label: "Reports", to: "/reports", role: "reader" },
  { id: "review", label: "Review queue", to: "/review", role: "operator" },
  { id: "entities", label: "Entities", to: "/entities", role: "reader" },
  { id: "campaigns", label: "Campaigns", to: "/campaigns", role: "reader" },
  { id: "clusters", label: "Clusters", to: "/clusters", role: "reader" },
  { id: "feeds", label: "Feeds", to: "/feeds", role: "reader" },
  { id: "jobs", label: "Jobs", to: "/jobs", role: "operator" },
  { id: "attack", label: "ATT&CK releases", to: "/attack", role: "operator" },
];

/** The navigation items a role sees. The others are hidden (design 10.1). */
export function navFor(role: Role): NavEntry[] {
  return NAV.filter((entry) => allows(role, entry.role));
}

export type PageRoute = {
  /** The address under /app/. `:id` is a row's number, `:kind` an entity kind. */
  path: string;
  /** The page's name. */
  name: string;
  /** The navigation item marked while the page is open. */
  nav: NavId | null;
  /** The least role that may open the page. */
  role: Role;
  /** For a page not open to every key: what the refusal calls it, and whom
      it is for ("This key cannot open Jobs", "Jobs are for operator keys."). */
  closed?: { what: string; whom: string };
  /** The header is as wide as the page, which is wider than the others. */
  wide?: boolean;
};

const REVIEW = { what: "the review queue", whom: "The review queue is for operator keys." };

export const PAGES: readonly PageRoute[] = [
  { path: "reports", name: "Reports", nav: "reports", role: "reader" },
  {
    path: "reports/new",
    name: "Add a report",
    nav: "reports",
    role: "submitter",
    closed: { what: "Add a report", whom: "Adding a report is for submitter and operator keys." },
  },
  { path: "reports/:id", name: "Report, evidence", nav: "reports", role: "reader" },
  { path: "reports/:id/text", name: "Report, full text", nav: "reports", role: "reader" },
  { path: "reports/:id/figures", name: "Report, figures", nav: "reports", role: "reader" },
  { path: "search", name: "After a search", nav: "reports", role: "reader" },
  {
    path: "review",
    name: "Review queue",
    nav: "review",
    role: "operator",
    closed: REVIEW,
  },
  {
    path: "review/:id/text",
    name: "Confirm text",
    nav: "review",
    role: "operator",
    closed: REVIEW,
    wide: true,
  },
  {
    path: "review/:id/figures",
    name: "Select figures",
    nav: "review",
    role: "operator",
    closed: REVIEW,
  },
  { path: "campaigns", name: "Campaigns", nav: "campaigns", role: "reader" },
  { path: "campaigns/:id", name: "Campaign", nav: "campaigns", role: "reader" },
  { path: "briefs/:id", name: "Brief", nav: "campaigns", role: "reader" },
  { path: "entities", name: "Entities", nav: "entities", role: "reader" },
  { path: "entities/:kind/:id", name: "Entity", nav: "entities", role: "reader" },
  { path: "clusters", name: "Clusters", nav: "clusters", role: "reader" },
  { path: "clusters/:id", name: "Cluster", nav: "clusters", role: "reader" },
  // Feed intake (design 6.12). Every key may list the feeds and open one;
  // adding one is an operator's.
  { path: "feeds", name: "Feeds", nav: "feeds", role: "reader" },
  {
    path: "feeds/new",
    name: "Add a feed",
    nav: "feeds",
    role: "operator",
    closed: { what: "Add a feed", whom: "Adding a feed is for operator keys." },
  },
  { path: "feeds/:id", name: "Feed", nav: "feeds", role: "reader" },
  {
    path: "jobs",
    name: "Jobs",
    nav: "jobs",
    role: "operator",
    closed: { what: "Jobs", whom: "Jobs are for operator keys." },
  },
  {
    path: "attack",
    name: "ATT&CK releases",
    nav: "attack",
    role: "operator",
    closed: { what: "ATT&CK releases", whom: "ATT&CK releases are for operator keys." },
  },
  // The trial of design 8.6, kept as the check to run when a package is
  // upgraded. The navigation does not link these.
  { path: "_trial/pickers", name: "Trial: pickers", nav: null, role: "reader" },
  { path: "_trial/editor", name: "Trial: editor", nav: null, role: "reader" },
  // The one address with no page: it shows the placeholder that every
  // page showed until it was built, and keeps that tested. It
  // marks an item of the navigation, as each of those pages did.
  { path: "_trial/unbuilt", name: "Trial: a page not built", nav: "reports", role: "reader" },
  {
    path: "_trial/errors",
    name: "Trial: errors",
    nav: null,
    role: "operator",
    closed: { what: "the trial of errors", whom: "It is for operator keys." },
  },
];

const KINDS = ["actor", "tool", "malware"];

function fits(name: string, value: string): boolean {
  if (name === "kind") return KINDS.includes(value);
  // A row's number, as the service takes it: from 1, no sign, no leading zero.
  return /^[1-9]\d{0,17}$/.test(value);
}

export type Matched = { route: PageRoute; params: Record<string, string> };

/** The page at an address under /app/ (with or without the slashes around
    it), or null when nothing is there. The first entry that fits wins, so
    `reports/new` is listed before `reports/:id`, and `feeds/new` before `feeds/:id`. */
export function routeFor(pathname: string): Matched | null {
  const parts = pathname.split("/").filter((part) => part !== "");
  for (const route of PAGES) {
    const pattern = route.path.split("/");
    if (pattern.length !== parts.length) continue;
    const params: Record<string, string> = {};
    const fitsAll = pattern.every((piece, index) => {
      const part = parts[index]!;
      if (!piece.startsWith(":")) return piece === part;
      const name = piece.slice(1);
      if (!fits(name, part)) return false;
      params[name] = part;
      return true;
    });
    if (fitsAll) return { route, params };
  }
  return null;
}

/** Whether the page is shown. A page that was shown to this tab's key
    stays when the key is replaced by one of a lesser role, so that unsaved
    text in it can still be read and copied (design 8.6); its own controls
    hide what the new role cannot do. */
export function admits(role: Role | null, needs: Role, shownBefore: boolean): boolean {
  if (shownBefore) return true;
  return role !== null && allows(role, needs);
}

/** The words of the whole-page refusal (Errors, place 4). */
export function refusal(route: PageRoute, role: Role): { head: string; text: string } {
  const what = route.closed?.what ?? route.name;
  const whom = route.closed?.whom ?? "";
  return {
    head: `This key cannot open ${what}`,
    text: `${whom} The key in use is a ${role} key.`.trim(),
  };
}
