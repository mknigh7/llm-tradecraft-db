# Frontend

The web frontend of llm-tradecraft-db: React and TypeScript, built with
Vite into static files that the reverse proxy serves under `/app/` on the
API's own origin. Section 8.6 of [the design](../docs/design.md) holds the
decisions it is built from; read it before changing anything here.

Every page of the design canvas (Version 49) is built, each at its
address under `/app/` (the table below): the key page, Reports and the
page after a search, a report's three tabs, Add a report, the review
queue with Confirm text and Select figures, Campaigns, a campaign and a
brief, Entities, Clusters, Jobs and ATT&CK releases, and the three feed
pages that Version 56 added: Feeds, a feed's page and Add a feed. One
address of the route table has no page on purpose: `_trial/unbuilt`
shows the placeholder (its name and "not built yet") that every page
showed until it was built, and is kept so that the placeholder stays
tested.

The design canvas is the drawing the pages were built from: one artboard
for each page, with its states. The artboards' sources are kept in
[`../docs/design-canvas/`](../docs/design-canvas/), as HTML with sample
data; the canvas itself is not part of the repository. The decisions
made while building are in the decisions log of the design (section 12)
and under "Decisions that are easy to undo" below, and what the pages
cannot do is in
[`../docs/known-limitations.md`](../docs/known-limitations.md).

## Commands

Node 22 or later. Run these in `frontend/`.

| Command | What it does |
| --- | --- |
| `npm ci` | Installs exactly what the lock file names. |
| `npm run dev` | Development server on port 5173. It passes API paths to `http://127.0.0.1:8000` (`LTDB_API` changes that). It runs without the production headers. |
| `npm run check` | Everything to run before a merge: the API types check, the type check, the lint, the unit tests, the licence check and a build. |
| `npm run generate:api` | Writes `src/api/schema.d.ts` again from `openapi.json`. |
| `scripts/e2e.sh` | The browser check, against the built application behind the proxy (below). |

## Addresses

Everything is under `/app/`. `/app/` itself goes to `reports`. An address
that is not in this table, or whose `{id}` is not a row's number, shows
the not-found state inside the shell.

| Address | Page | Least role | Navigation item marked |
| --- | --- | --- | --- |
| `key` | API key | none | (no navigation) |
| `reports` | Reports | reader | Reports |
| `reports/new` | Add a report | submitter | Reports |
| `reports/{id}` | Report, evidence | reader | Reports |
| `reports/{id}/text` | Report, full text | reader | Reports |
| `reports/{id}/figures` | Report, figures | reader | Reports |
| `search` | After a search | reader | Reports |
| `review` | Review queue | operator | Review queue |
| `review/{id}/text` | Confirm text | operator | Review queue |
| `review/{id}/figures` | Select figures | operator | Review queue |
| `campaigns` | Campaigns | reader | Campaigns |
| `campaigns/{id}` | Campaign | reader | Campaigns |
| `briefs/{id}` | Brief | reader | Campaigns |
| `entities` | Entities: a kind's list. It leads on to the first entity's address, in its own place in the history; it stays where the list is empty | reader | Entities |
| `entities/{kind}/{id}` | Entities, with that entity shown (`actor`, `tool`, `malware`) | reader | Entities |
| `clusters` | Clusters. It leads on to the first cluster's address in the same way | reader | Clusters |
| `clusters/{id}` | Clusters, with that cluster shown | reader | Clusters |
| `jobs` | Jobs. It leads on to its first job's address (`jobs?job=431`) in the same way | operator | Jobs |
| `attack` | ATT&CK releases | operator | ATT&CK releases |
| `feeds` | Feeds | reader | Feeds |
| `feeds/new` | Add a feed | operator | Feeds |
| `feeds/{id}` | Feed. The switches, the interval, the delete and the articles are an operator's | reader | Feeds |
| `_trial/pickers`, `_trial/editor`, `_trial/errors` | The trial pages | reader, reader, operator | none; not linked |
| `_trial/unbuilt` | No page: the placeholder ("not built yet"), kept so that it stays tested | reader | Reports; not linked |

Filters, a search and what a page has open are query parameters, so that
a page can be linked and reloaded. A citation is one of three addresses
of a report, which the page after a search, a brief, a cluster and the
report's own tabs link to:

| Address | What it opens | What the page does with it |
| --- | --- | --- |
| `reports/{id}/text?lines=120-134` | The full text at a citation's lines. One line is `lines=120`, as `GET /reports/{id}/source` takes it. | The Full text tab marks the lines and brings them into view, and the card of the behavior that cites exactly them opens. A range that starts after the last line says so; one that is not `N` or `N-M`, or is reversed, is dropped. |
| `reports/{id}/figures?figure=3` | The figure with that number (`F3`). | The Figures tab opens its viewer on it. A number the report has no figure for says so. |
| `reports/{id}?behavior=4117` | The behavior with that ID on the report's evidence (a search passage's "B17"; the number is for reading, the ID for linking, design 8.5a). | The evidence tab opens the behavior's panel, and its card is marked and brought into view. An ID the published evidence does not have says so. |

A report's page writes two more, which the Jobs page reads:
`jobs?job=433` ("Open the job") and `jobs?report=7` ("Jobs for this
report"). Add a report and the review queue link to `jobs?job={id}` too
("Open the job", "Open job"), and to the two review pages by the
report's ID: `review/7/text` ("Review text"; Confirm text) and
`review/9/figures` ("Select figures"). Neither keeps anything in its
address but the report.
A campaign's page links to `briefs/{id}` ("Open brief")
and to `jobs?job={id}` ("Open the job"), and keeps nothing in its
address but the campaign. A brief's page links to its
campaign, to its source reports, to a behavior on its report's evidence
(`reports/{id}?behavior=…`), to cited lines and figures
(`reports/{id}/text?lines=…`, `reports/{id}/figures?figure=…`) and to
`jobs?job={id}` ("Open the drafting job").

These are fixed and stay as they are, since pages link to
each other with them. A value the service would refuse is dropped when an
address is read.

| Parameter | On | What it is |
| --- | --- | --- |
| `q` | `search` | The search query. |
| `platform`, `technique`, `actor`, `tool`, `tag` | `reports`, `search` | A search filter of several values: the parameter is repeated, 20 times at most. A technique is an ATT&CK ID; a tag is `key` (any value) or `key:value`. |
| `from`, `to` | `reports`, `search` | The ends of the publish date range, as `2026-11-02`. |
| `publisher` | `reports`, `search` | The publisher filter. |
| `cluster` | `reports`, `search` | The cluster filter: a cluster's ID. |
| `quality` | `reports`, `search` | The lowest quality score, 0 to 1. |
| `verified` | `reports`, `search` | `true` or `false`. |
| `limit` | `search` | How many reports to return, 1 to 50. Left out, the service's 10. |
| `state` | `reports` | The State filter of the inventory: `ready`, `waiting`, `running` or `failed`. Left out, all. |
| `find` | `reports` | Text the title or the publisher must contain. |
| `before` | `reports` | The ID the page of the inventory ends before. |
| `behavior` | `reports/{id}` | The ID of the behavior whose panel is open. |
| `panel` | `reports/{id}` and its two other tabs | `details`: the details panel is open. `behavior` wins over it. |
| `show` | `reports/{id}` | The filter of the behaviors: `unverified`, `inferred` or `check`. Left out, all. |
| `lines` | `reports/{id}/text` | The lines marked and in view: `104` or `96-117`. |
| `cited` | `reports/{id}/text` | The ID of the behavior whose card is open, written when a cited line is pressed. Left out, the first behavior that cites exactly `lines`. |
| `figure` | `reports/{id}/figures` | The number of the figure the viewer shows. |
| `show` | `review` | The filter chip of the review queue: `drafts`, `figures`, `mentions`, `failed`, or `decided` for the names a model decided. Left out, all that waits. |
| `status` | `campaigns` | The status filter of the list: `planned`, `active`, `completed` or `cancelled`. Left out, all. |
| `tag` | `briefs/{id}` | The ID of the tag whose list of briefs is open. One the brief does not carry is dropped. |
| `kind` | `entities` | The kind listed: `tool` or `malware`. Left out, actors. An entity's kind is in its path. |
| `source` | `entities` | Where the entities listed come from: `attack`, `operator` or `model`. Left out, all. |
| `q` | `entities`, `entities/{kind}/{id}` | The text searched for among names and aliases, 200 characters at most. On an entity's address it is the search of the list beside it. |
| `state` | `jobs` | The State filter: `queued`, `running`, `failed`, `succeeded` or `cancelled`. Left out, all. |
| `kind` | `jobs` | The Kind filter: one kind of job. Left out, all kinds. |
| `job` | `jobs` | The ID of the job shown beside the list. Left out, the page leads on to the first job listed. |
| `report` | `jobs` | A report's ID: only that report's jobs are listed. |
| `show` | `feeds` | The filter of the list: `enabled`, `disabled` or `failing`. Left out, all. |
| `weeks` | `feeds`, `feeds/{id}` | `13`: the period counted is thirteen weeks. Left out, four. |
| `sort` | `feeds` | The column the list is ordered by: `name`, `articles`, `rate` or `week`. Left out, reports made. |
| `show` | `feeds/{id}` | The filter of the articles: `report`, `out_of_scope`, `duplicate`, `failed` or `waiting`. Left out, all. |
| `item` | `feeds/{id}` | The ID of the article shown beside the list. One the list does not hold is taken out of the address. |

`src/search/address.ts` reads and writes a search and its filters, and
builds the body of `POST /search` from them (`readSearch`, `writeSearch`,
`searchAddress`, `searchBody`). On `reports` the filters are the ones
chosen before a search; "Search" sends them on to `search`.

## How a page is built

The parts below are what a page is made of. Read the file's first comment
before using one.

**The route table** (`src/app/routes.ts`) has one entry for each address:
`path`, `name`, `nav` (the item to mark), `role` (the least role), and for
a page not open to every key `closed` (the words of its refusal). To
build a page, add its element to `BUILT` in `src/app/pages.tsx` under its
`path`; nothing else changes. The shell (`src/app/Shell.tsx`) draws the
header, hides the navigation items a role may not use, shows the
whole-page refusal for a page the role may not open, and waits for the
role before showing any page. The key in use, in the header, is the
link to the key page; its accessible name holds the words it shows
("Key in use: NAME, ROLE key. Open the key page").

**A page draws its own `<main>`.** `Page` (`src/components/Page.tsx`) is
`<main>` as most artboards have it; `PageTitle` is the heading. The
artboards' `max-width: 1280px` is the width of the content with the
gutters outside it, and the stylesheet's `box-sizing` is `border-box`, so
a page that writes its own `<main>` adds the two gutters to the width as
`Page.module.css` does.

**A control in the header.** `<HeaderSlot>…</HeaderSlot>`
(`src/app/Shell.tsx`), rendered anywhere in a page, puts its children at
the right end of the header, after the key in use. Reports puts "Add
report" there.

**The key and the role** (`src/app/session.tsx`). `useSession()` gives
`key`, `who` (name, prefix, role, expiry), `can(role)` and `epoch`.
`useCan("operator")` is how a page hides a control its role may not use.
A page never reads `GET /keys/current` itself. On a 401 the client drops
the key and the key dialog opens by itself; a page does nothing for it.
When a key of a lesser role replaces the one a page was opened with, the
page stays, so its controls must follow `useCan`, and text that can no
longer be saved gets `<Cannot>` (`src/components/parts.tsx`) saying why.

**Reading** (`src/follow/useRead.ts`). One hook for every read a page
makes:

```tsx
const report = useRead((signal) => getReport(id, signal), [id], {
  poll: (data) => jobMode(data.latest_job?.state),
});
```

- It returns `data`, `error`, `loading`, `busy`, `stale`, `retryAt`,
  `stopped` and `reload()`.
- `deps` are strings, numbers, booleans or null. The request is
  cancelled when they change or the page is left, and a late answer never
  replaces a newer one. `keep: true` keeps the old answer on the page
  until the new one arrives (a list whose filters changed).
- `poll` gives `"active"` (ask again in 5 seconds), `"idle"` (30) or
  `"off"`. `listMode(states)` is the rule for a page with a list,
  `jobMode(state)` for a report or a campaign (`src/follow/schedule.ts`).
  Without `poll` the page reads once.
- It reads again when the tab is seen after being hidden and when
  `reload()` is called. Call `reload()` after each of the page's own
  writes.
- A failure that may pass (no answer, 500, 503, 429) is tried again
  after 5, 10, 20, 40 and then 60 seconds, or as `Retry-After` says. A
  401 stops it until a key is accepted; a 403, 404 or 422 stops it.
- The fetcher is a function of `src/api/client.ts` that takes the signal.
  Add the function there; requests are made nowhere else.

**State in the address** (`src/app/address.ts`). A page that keeps
filters or what it has open in its query parameters uses `useQuery()`,
not the router's `useSearchParams`:

```tsx
const [params, change] = useQuery();
const filters = useMemo(() => readFilters(params), [params]);
change((before) => writeFilters(next(readFilters(before)), before), { replace: true });
```

The router changes the address a moment after it is asked to. `useQuery`
gives the parameters as the page last asked for them, and `change` takes
a function of them as they are now, so that two choices made one straight
after another both count and a field bound to the address loses nothing
that is typed. A component that changes such state takes a function of
the state too (`SearchFilters`' `change`). `replace` keeps the history as
it is; leave it out for a change that Back should undo. Back and Forward
are taken up from the browser's own address as they happen, since the
router may draw nothing for a Back that comes before it has drawn the
page's last change. What the history entry carries (`location.state`)
stays with it when a page changes its parameters.

**Showing a read** (`src/errors/Reading.tsx`):

```tsx
<Reading read={report} subject={`Report ${id}`} back={{ label: "All reports", to: "/reports" }}>
  {(data) => <ReportBody report={data} />}
</Reading>
```

It shows "Loading…", then the content; the whole-page state when the page
cannot load or what it showed is gone ("Report 7 was not found", with the
service's message); and the notice over the content, with its count and
"Try again now", while a later read fails. `ReadNotice` and `ReadProblem`
are its two halves for a page that lays them out itself. The notice is a
`role="status"` region; its sentence that counts down ("The page tries
again in N seconds.") is in a part with `aria-live="off"` (`partWait` in
`place.ts`), so that a screen reader is not told every second.

**Showing a write's failure** (`src/errors/place.ts`). A write is never
sent again by the page.

```tsx
try { await retryJob(id); jobs.reload(); }
catch (failure) {
  if (failure instanceof ApiError) setProblem(placeWrite(failure, { from: "control" }));
}
```

`placeWrite(error, { from: "control" })` or
`{ from: "form", fields: ["name", "period_end"] }` gives one of:

- `{ place: "fields", fields, beside }`: each message for `<Field error=…>`
  under its field (`body.name` is `name`), the rest beside the button;
- `{ place: "control", text }`: `<Beside>{text}</Beside>` next to the
  control;
- `{ place: "notice", head, text }`: `<Notice>` at the top of the page;
- `{ place: "key" }`: nothing to show; the key dialog is open.

The place and the words are decided by the error's `code`, never by its
message, and the service's message is always rendered as text.
`src/trial/ErrorsPage.tsx` uses every one of these and is the example to
copy.

**Shared components** (`src/components/`):

| File | What it has |
| --- | --- |
| `Button.tsx` | `Button`, `LinkButton`, `buttonClass`: `primary`, `secondary`, `quiet`, `danger`, `icon`. |
| `Chip.tsx`, `chips.ts` | `ReportStateChip`, `JobStateChip`, `CampaignStatusChip`, `RoleChip`, `Chip`; the colour pair and the words of every state are in `chips.ts`. |
| `Dialog.tsx` | `Dialog` (`width` 520, 560, 600, 640 or 680; `title`, `description`, `foot`; `className` for an artboard's own corners and spacing; `returnTo` for what gets the focus when it closes, for a dialog opened from a menu), `DialogClose`. `isTopmost` says whether a dialog is the one opened last: `Dialog` and `Drawer` close on Escape only then, so that Escape closes the innermost thing first. |
| `Menu.tsx` | `Menu`: the "⋯" menu, with items that act, link or delete; `buttonRef` gives its button. |
| `Drawer.tsx` | `Drawer`, `DrawerBody`, `DrawerFoot`: the panel at the right edge of a report. `onEscape` is asked before Escape closes it: a form of the panel that is open closes first. |
| `Picker.tsx` | `Picker`: search as you type over any source `(query, signal) => Promise<Item[]>`. One item is chosen, or several with `multiple` (`value` and `onChange` are then lists, `max` is the most it takes and `onFull` is told of one more). A picker of several keeps its list open while items are chosen and does not show them in its field: the page does. Escape closes the list and nothing else. |
| `parts.tsx` | `Table` with `Th` and `Td` (in its bordered panel), `Overline`, `BackLink`, `Field`, `Cannot`. |
| `Page.tsx` | `Page`, `PageTitle`, `Loading`, `PageState` (the whole-page state; `level={2}` where it stands for one part of a page that has its own first heading). |
| `UnsavedWarning.tsx` | `<UnsavedWarning when={unsaved} />`: asks before unsaved text is left or reloaded. |
| `formats.ts` | `formatDate` (`2026-11-02`), `formatQuality` (`0.91`), `formatCount` (`2,946`), `countOf`, `formatSpan` ("4 d"). Instants are in the browser's time zone. `formatTime` and `formatDateTime` are used by no page (Jobs and ATT&CK releases write their times in UTC, `src/jobs/words.ts`); their unit tests keep them. |

**A search's result** (`src/search/results.ts`, pure). The words of the
page after a search: `headline`, `footer`, `hitMeta`, `summaryWords`,
`passage` (what a passage is called) and `citation` (its parts, "B17"
and "L96–117", each with the address it opens). A page that cites a
report's lines or a figure builds the link the same way.
`searchReports` in the client is `POST /search`: a read made with POST,
so it goes through `useRead` like any read.

**The report pages** (`src/report/`). The three addresses of a report
are one component, `ReportPage` (`ReportPage.tsx`): the shell around the
content of the tab the address names. Being one component, the shell
stays as it is from tab to tab: the report is not read again, and a job
goes on being followed.

```tsx
<ReportShell tab={tab}>
  {tab === "evidence" ? <EvidenceTab /> : tab === "text" ? <FullText /> : <Figures />}
</ReportShell>

function FullText() {
  const { id, report, evidence, current, settled, open, change, carried, reload } = useReport();
  …
}
```

- `ReportShell` (`ReportShell.tsx`) reads `GET /reports/{id}` and follows
  it while `latest_job` is queued or running, `GET /reports/{id}/evidence`
  when the report has an active extraction (the details panel and the
  notice of mappings to check need it on every tab), and `GET
  /attack/versions`. It draws the back link, the header, the notice of the
  newest job, the notice of mappings to check, the tabs, the details panel
  (`DetailsPanel.tsx`, `panel=details`) and the "⋯" menu. A report that is
  not found, or cannot be read at all, is the whole page; the tab is not
  rendered then.
- `useReport()` gives a tab its report. `settled` counts the followed jobs
  that have ended: a tab that reads something of its own (the text, the
  figures) puts it in the `deps` of that read, so that it is read again
  when work ends (design 8.6). `carried` is what the history entry
  carries (the search the report was opened from): pass it as `state` on
  every link inside the report, as the tabs do.
- The shell is made anew for another report (`key`), so no state of one
  report is shown, followed or asked for under another. A number in the
  address that no number holds exactly (`rowId` in `address.ts`) is "not
  found" without a request.
- `EvidenceTab.tsx` is the evidence tab; `BehaviorPanel.tsx` the panel
  of a behavior (`behavior={id}` in the address), `TechniqueDialog.tsx`
  and `ProceduresDialog.tsx` what it opens.
- `TextTab.tsx` is the Full text tab and `FiguresTab.tsx`, with
  `FigureViewer.tsx`, the Figures tab; `tabs.ts` has what
  they read from the address (`lines`, `cited`, `figure`), the outline,
  which behavior cites which line, and their words (`lineLabel` is a
  cited line's accessible name: its number, its text and its badge as
  shown, then who cites it), pure and unit-tested; `tabs.module.css` their look. A tab keeps what it has
  open in the address through the shell's one `useQuery`
  (`useReport().params` and `changeParams`), never one of its own: two
  would each build on their own copy. A tab's own reads take `settled`
  in their `deps` with `keep: true`, and are handed to the shell with
  `also([...])`, so that one that fails under what it shows is said in
  the notice at the top of the page.
- `words.ts` has every sentence of these pages and the tables of words
  for the closed sets (a job's kind and state, a report's state, the
  reason a mapping is flagged); `words.test.ts` reads the sets from
  `openapi.json`, so a member the service gains fails it until it has
  words. `address.ts` reads and writes what is open; `text.ts` reads the
  service's numbered text.
- `InPlace` (`InPlace.tsx`) shows a read that is one part of a page or a
  panel in its own place: loading, a refusal in the service's words, a
  failure that may pass with its wait and "Try again now". It never
  blanks what is around it.
- `Drawer` (`src/components/Drawer.tsx`) is the panel at the right edge,
  on Base UI's dialog, with `DrawerBody` and `DrawerFoot`.

**Changing a report** (`src/report/write.tsx`, `changes.ts`). Every
write of the report's pages is made the same way:

```tsx
const { id, amend, reload } = useReport();
const write = useWrite("The tag was not added.");

write.run(() => addReportTag(id, tag), {
  origin: { from: "form", fields: ["key", "value"], needs: "operator" },
  done: (tags, here) => {
    amend((report) => withTags(report, tags)); // what the service answered, on the page at once
    reload("report");                          // then the read that the write made stale
    if (here) close();                         // only where the write was made from
  },
});

<Button type="submit" aria-disabled={write.busy}>Add tag</Button>
<WriteNotice problem={write.problem} />   // a failure that may pass, at the top of the form
<WriteBeside problem={write.problem} />   // a refusal, beside the control
fieldsOf(write.problem)["key"]            // or under the field the service named
```

- `useWrite(what, scope?)` makes one request at a time: `run` does
  nothing while its last one is under way, under a key that may not
  write, or under none. A write is never sent again by the page. The
  button is `aria-disabled` while `busy`, so that it keeps the focus.
- A failure is placed by its `code` (`placeWrite`). On a 401 nothing is
  shown: the key dialog opens by itself, and the form stays with what
  was typed. `<Writes>` around a form's buttons replaces them by the
  line that says why the key in use cannot write, with "Enter a key"
  when there is none.
- `done` is given the answer and `here`: whether the place the write
  was made from is still there (the dialog open, the same behavior
  shown). The answer goes into the page either way; a failure whose
  place is gone is said on the page (`tell`). `what` says what was not
  done, for that line. `scope` is what the place is of (a behavior's or
  a procedure's ID), so that one's failure is not shown under another.
- `amend` and `amendEvidence` put an answer into the report and the
  evidence shown, until they are read again; `changes.ts` has the pure
  functions for it and the body of each write (`detailsPatch`,
  `tagBody`, `procedureBody`). `reload("report" | "evidence")` reads
  again, both when nothing is named; a read that is waiting to try
  again after a failure keeps its wait.
- `useUnsaved(name, when)` marks typed text as not saved: the browser
  and the application then ask before the page is left.
- `ask("campaigns" | "edit" | "delete" | "extraction" | "mapping")`
  opens one of the shell's dialogs; `ask(name, "menu")` gives the focus
  back to the "⋯" button when it closes. `leave()` goes to Reports
  after a deletion.
- `useFocusByName()` gives the focus to a control once it is drawn: a
  row that a write moved, the button that opened a form that closed.

**A write on another page** (`src/write/write.tsx`). The way itself is
shared; the report's `useWrite` is it with the report's own read again
and its own place for a failure whose place is gone:

```tsx
const write = useWriter({ what: "The report was not added.", may: useCan("submitter") });

write.run(() => submitReportUrl(linkBody(url, details)), {
  origin: { from: "form", fields: ["url", "title"], needs: "submitter" },
  done: (answer, here) => { … },
});
```

- `may` is whether the key in use may make the write; nothing is sent
  otherwise. `scope` is what the place is of. `stale()` is called when
  the service says the page is out of date (a conflict, a not-found),
  for the page to read again; `tell(what, problem)` is given a failure
  whose place is gone.
- `WriteNotice`, `WriteBeside`, `besideOf`, `fieldsOf` and
  `useFocusByName` are here; `src/report/write.tsx` passes them on.
- A page that writes from the page itself, not from a dialog, shows a
  failure that may pass as the notice at the top of the page.
- After a write, read again what it changed unless that read waits to
  try again after a failure (`retryAt !== null`): the wait is kept.

**Add a report** (`src/intake/`). `AddReportPage.tsx` is
the page; `intake.ts` (pure, unit-tested) has the two requests'
contents, what the form refuses itself, and the words.
`submitReportUpload` in the client sends the file as the request's
body, with its name and the details as query parameters: the route
takes no multipart form (design 6.10). The page refuses an empty file,
one over 100 MiB and one that is neither a PDF nor text (`supported`,
the rule of the service's `ingest/detect.py`) under the file's field
before anything is sent, since the service refuses no type when a file
arrives. What is typed is in no address.

**The review queue** (`src/review/`).
`ReviewQueuePage.tsx` reads `GET /counts`, the reports of the three
states it lists (one read of three requests) and the unresolved names,
whatever its filter shows: the filter (`show`) hides sections and reads
nothing. `NameRow.tsx` is one name with its ways of being decided, each
a `POST /mentions/{id}/resolve`; rows are kept by the name's ID, so a
form open on one name stays that name's when the list is read again.
A tick box, off by default, sends `remember` with a resolution to an
existing entity, which keeps the written form as its alias; the chip of
a decided name counts the same name resolved elsewhere (`also_resolved`).
`queue.ts` (pure, unit-tested) has the filter, the order, the words,
the choices and the body of each decision. A name decided here, and a
report retried here, stay on the page after the service stops listing
them; a retried report is followed with `GET /reports/{id}` until its
work ends. `formatSpan` (`components/formats.ts`) writes "4 d", "6 h",
"4 min"; `useNow()` (`follow/useRead.ts`) is the time it is counted
from.

"Text to confirm" (`Drafts.tsx`; 2026-12-15, not on the artboard) has a
tick box on each row and a bar over them: "Select all", how many are
selected, "Reject…" and "Confirm text…". Each asks first. "Confirm and
freeze N" is `confirmReport(id, draft_revision)` with the revision the
list gave, so a draft saved since is refused, not confirmed; "Delete
N reports" is `deleteReport(id)`. `sendEach`
(`bulk.ts`, pure, unit-tested, with the words) sends one request for
each report, one after another, each once, through one `useWriter`.
A refusal about one report (a conflict, a 404, a 422) is listed under
the bar with the service's message and the run goes on. Anything else
(a 401, 403, 429, 500, 503, no answer) would meet every report left:
the run stops, the failure is placed as any write's is, and the
reports left stay selected. A report decided here is no row from then
on (`decided`), whatever a list read before says; and of the reports a
question was asked for, only those still listed are sent. A run sends
nothing more once the queue is left (`goOn`). The dialog stays, counting, while the
requests are made. The key's limit of 300 requests a minute is what
stops a long run; pressing again sends the rest. Only a listed report
is selected: one decided elsewhere leaves the selection with its row.
"Figures to select" has no tick boxes.

**Confirm text** (`src/review/`). `ReviewTextPage.tsx` is
the page at `review/{id}/text`, made anew for each report; `text.ts`
(pure, unit-tested) has its words, the report's place among the drafts,
the count of lines and Find's matches.

- It reads `GET /reports/{id}` (every 30 seconds while the report
  awaits review, every 5 while a job is under way: `followMode`), `GET
  /reports?state=awaiting_review` for "1 of 4" and the next draft, and
  once each `GET /reports/{id}/draft` and `/converted`.
- **The text in the text area is the operator's** (design 8.6,
  "Editing"). The draft's read is switched off once it has answered, so
  no poll, return of the tab, new key or write makes it again. Text is
  put in the text area by "Load the saved draft" (`getDraft`, offered
  after a conflict) and "Restore conversion" (the conversion already on
  the page) alone; each asks first when the text has changes that are
  not saved, and a loaded draft that arrives after more was typed is
  dropped. Keep it so: nothing else may call `setEditor` with a text.
- "Save draft" is `saveDraft(id, text, revision)`; "Confirm and freeze"
  is `confirmReport(id, revision)`, after a save when the text differs
  from what was saved, since the service confirms the draft it holds.
  Both go through one `useWriter`, so one request is under way at most.
  There is no autosave.
- "Reject report…" (2026-11-20, not on the artboard) asks "Reject this
  report?" with what the report page's "Delete this report?" lists
  (`rejectLines`, on `deleteLines`), and first that unsaved text goes
  too. "Delete report" is `deleteReport(id)` through a `useWriter` of
  its own; the three buttons of the bar are busy together. Deleted, the
  page goes to the queue (`rejected`, which also switches off the
  question about unsaved text). A refusal closes the dialog and is said
  after "Not deleted." in the bar, or as the notice at the top.
- A refusal is said in the bar's alert, as the artboard draws it: the
  service's message after "Not saved.", "Not confirmed." or "Not
  loaded.". A conflict that names no field means the state changed: the
  alert offers "Load the saved draft" and the report is read again;
  when it no longer awaits review, or is gone, the text stays and the
  controls that send are replaced by a line saying why.
- The preview (`src/markdown/Markdown.tsx`) is drawn 250 ms after the
  last key, not with every key. The text area is as high as its lines
  and is scrolled, with its numbers, by the box around it.

**What the two review pages share** (`src/review/shared.tsx`,
`place.ts`, `review.module.css`). `ReviewTop` (the way back to the
queue, the report's place among those that wait, the way to the next
one), `ReviewHead` (title, state chip, the line under them), `Bar` and
`ConfirmedBar` (the bar at the foot of the window, and its green state
after the page's own confirmation; `wide` is Confirm text's width),
`CannotSend` (the line that stands for controls that can no longer
send, with "Enter a key"), `NoSuchReport`, and `useReloadKept(read)`:
`reload()` unless the read waits to try again after a failure. Use it
for every "read again" a page asks for after a write or a refusal, so
that a wait a read is in is never cut short. `place.ts` (pure) has
`placeOf`, `placeLine`, `nextLine` and `followWhile(state, report)`.

**Select figures** (`src/review/`).
`ReviewFiguresPage.tsx` is the page at `review/{id}/figures`, made anew
for each report; `figures.ts` (pure, unit-tested) has its words, the
counts, a figure's note and `withStored`.

- It reads `GET /reports/{id}` (every 30 seconds while the report
  awaits figure selection, every 5 while a job is under way), `GET
  /reports?state=awaiting_figure_selection` for "1 of 2" and the next
  report, and `GET /reports/{id}/figures`. The pictures are
  `FigureImage`'s, with the loader's `id` the report pages use.
- **What a card shows as decided is what the service stored.** "Keep"
  and "Drop" are `setFigureRelevance(id, ordinal, "relevant" |
  "irrelevant")`, one `useWriter` for each card (its `scope` is the
  figure's row), so decisions for several figures can be under way at
  once and each ends on its own. The answer goes into `stored` with
  the page's count of requests and answers (`clock`), and the list is
  read again; `withStored(list, asked, stored)` keeps a decision over
  any list that was asked for before the decision was stored. Keep it
  so: a list never takes a stored decision away.
- The viewer is on a figure's row (`view`), not its number, and closes
  when the list no longer has the row. It has no write of its own: the
  card of its figure draws its buttons, its refusal and its notice
  into the viewer (`createPortal`).
- **A decision made in the viewer takes it on to the next figure**
  (`deciding.next`), once the service has stored it and while the
  viewer still shows that figure (`viewed`, a ref the answer is checked
  against). It stops at the last figure (`following`); the arrows go
  round the ends (`step`). A press on the choice the figure already has
  sends nothing and goes on too. A decision on a card moves nothing.
  The buttons of the next figure are other elements, drawn by another
  card, so the focus is put on the same choice of the next figure
  (`data-choice`). A press in the viewer within `MOVED_ON_MS` of its
  going on is not taken: the second press of a quick double click
  arrives on the next figure's button. So does Enter repeating while
  it is held down, which the buttons do not take (`oncePerPress`). A
  browser test that presses twice in the
  viewer waits for that (`movedOn`, `e2e/support/reviewFiguresPage.ts`).
- "Confirm selection" is `confirmFigures(id)`. It is offered when no
  figure the page holds is undecided, cannot be sent while a decision
  is under way, and while it is under way nothing can be decided
  (`under`, a ref that a press is checked against).
- A refusal that says the page is out of date (a 409 that names no
  field, a 404) is recorded as it arrives (`refusal`, with `clock`):
  the controls that send are withdrawn at once, with the service's
  words, and come back only when the report, asked for after it, still
  awaits figure selection. The figures always stay.

**The campaign pages** (`src/campaigns/`).
`CampaignsPage.tsx` is the list at `campaigns`: one read of `GET
/campaigns`, ordered by period and filtered by status in the page
(`status` in the address), and "New campaign" (`NewDialog.tsx`).
`CampaignPage.tsx` is a campaign at `campaigns/{id}`, made anew for
each campaign; `Linked.tsx` draws the linked reports and behaviors,
`Briefs.tsx` the versions and the row of the newest drafting job,
`EditDialog.tsx`, `DraftDialog.tsx` and `LinkDialogs.tsx` the six
dialogs. `words.ts` (pure, unit-tested) has the words, what a form
refuses itself, the body of each write, and what a write's answer
changes on the page.

- The page reads `GET /campaigns/{id}` and follows it while
  `latest_draft_job` is queued or running (`jobMode`); when that job
  has ended it reads `GET /campaigns/{id}/briefs` again. Every "read
  again" goes through `useReloadKept`.
- `useCampaign()` gives a part of the page the campaign as shown, and
  what a write needs:

  ```tsx
  const { id, may, amend, reload, guard, withdrawn, once, tell, focus } = useCampaign();
  const write = useWriter({ what: "The report was not unlinked.", may, tell });
  const busy = write.busy || once.pending.has(place);

  const end = once.begin(place);            // null: a request of this place is under way
  if (end === null) return;
  write.run(() => guard(() => linkCampaignReport(id, reportId, false)).finally(end), {
    origin: { from: "control", needs: "operator" },
    done: (_, here) => {
      amend((campaign) => withoutReport(campaign, reportId)); // the answer, on the page at once
      reload();                                               // then the campaign, read again
      if (here) onClose();
    },
  });
  ```

- `guard` records a refusal that says the page is out of date (a
  conflict that names no field, a not-found): `withdrawn` is then true
  until a campaign asked for after it has answered, and nothing that
  sends is offered meanwhile. A conflict that names a field is the
  form's to correct.
- `once` (`once.ts`) holds a place's request for the whole page: a
  dialog opened again, or a row hidden and shown, while its request is
  under way cannot send a second one. Give each place a name of its
  own (`unlink:{behavior}`, `replace:{behavior}`).
- A write of several requests ("Link N reports", "Link N behaviors",
  a replacement) makes them one after another inside one `write.run`,
  and puts on the page what was stored before one that fails.
- `forms.tsx` has the field as these two artboards draw it
  (`FormField`), `Sends` (a form's button, or the line that says why
  the key in use cannot write) and what a failure says once its dialog
  is closed (`saidOf`).

**The brief page** (`src/briefs/`). `BriefPage.tsx` is
the page at `briefs/{id}`, made anew for each brief; `Steps.tsx` draws
the steps with the behaviors each emulates and their cited lines,
`Tags.tsx` the tags, "Add tag", the list of briefs by tag and the
removal of a tag, `Export.tsx` "Copy as Markdown" and "Download .md".
`words.ts` (pure, unit-tested) has the words and counts.

- The page reads `GET /briefs/{id}` once (it does not poll) and `GET
  /campaigns/{id}/briefs` for "← Version N". A behavior's cited lines
  are read from `GET /reports/{id}/source?lines=…` when "Show cited
  lines" is first opened; a tag's briefs from `GET /tags/{id}/briefs`
  while its box is open (`tag` in the address).
- **Everything in a brief is shown as text.** The API returns no
  Markdown: the model's prose is plain strings that hold commands and
  paths, which a Markdown reader would change. Do not pass them to
  `Markdown.tsx` without a decision (design, section 12, "The brief page in the frontend").
- **The export** is `briefMarkdown(brief)` and `briefFileName(brief)`
  in `markdown.ts`: pure, with no time, time zone or locale in it, so
  two exports of one brief are the same bytes. The layout is design
  8.6's, line for line; `markdown.test.ts` has a test for each rule.
  Every string from the API goes through `one` (a string on one line)
  or `prose` (one that keeps its lines), which escape what could become
  markup and write a word that holds an address as code. A new string
  in the layout must go through one of them; the test "… cannot add
  markup to the file" lists the strings it tries.
- The copy is `navigator.clipboard.writeText` called in the press; the
  download is `saveBlob` (below). Neither makes a request.
- The tag form is the report's (`src/report/TagForm.tsx`): it is given
  what the tag goes on (`on`), the tags applied, the place's write and
  `add`. The two writes follow the campaign page's way: `guard`,
  `withdrawn`, `once` (`tag:add`, `tag:remove:{id}`), `amend`, and
  "read again" through `useReloadKept`.

**Entities and Clusters** (`src/entities/`, `src/clusters/`). Each is one component at two addresses, the list's and an entry's,
so that the list stays as it is while its rows are opened:
`EntitiesPage.tsx` with `Entity.tsx` (the entity shown) and
`NotesDialog.tsx`; `ClustersPage.tsx` with `Cluster.tsx` (the cluster
shown) and `RenameDialog.tsx`. `words.ts` of each (pure, unit-tested)
has the words, what is in the address, what a form refuses itself, the
body of each write and what a write's answer changes on the page.

- **What is shown is what the address names.** A list's address
  (`entities`, `entities?kind=tool&q=bear`, `clusters`) leads on to its
  first entry's with a replacing navigation, once the list is read and
  while no text typed on the page would be asked about. Another kind,
  another search, another row and Back are then a change of path, which
  `UnsavedWarning` asks about; a list read again never puts another
  entry under what is being typed. Keep it so: nothing but the address
  chooses the entity or cluster.
- Entities changes its address through the router alone (`navigate`,
  `Link`) and reads its parameters with the router's `useSearchParams`,
  not `useQuery`: the first entity is worked out from the path and the
  parameters together, and they must be of one moment.
- Entities reads `GET /counts`, `GET /entities` once for each kind
  with `limit=200` (the lists without a search, and the numbers on the
  kinds: no answer counts a kind) and, for a search, `GET /entities`
  with `q`, given up when the text or the kind changes. The rows are
  ordered by name in the page. Clusters reads `GET /clusters`. Neither
  polls.
- `Entity` and `Cluster` are made anew for each entry (`key`) and read
  `GET /entities/{kind}/{id}` and `GET /clusters/{id}`. One that is not
  found is said in its own place (`PageState` with `level={2}`), with
  the list beside it. Their notices (a read failing under what is
  shown, a write that may pass) are drawn at the top of the page,
  through a portal into the page's `data-notices` box.
- The writes follow the campaign page's way: `useWriter`, `once`
  (`alias`, `notes`, `create`, `rename`, `remove:{report}`,
  `add:{report}`), `guard` and `withdrawn`, `amend`, and "read again"
  through `useReloadKept`. A cluster's writes read the list again too.
- **The notes of a cluster are the operator's once changed.** The text
  area shows the service's notes until something is typed; from then
  on no read replaces the text, until "Save notes" has stored it.
- "Add a report, found by title" is `GET /reports?q=&limit=20`, asked
  when "Find" is pressed; its text is in no address. What it found
  belongs to the cluster it was found for.

**Jobs and ATT&CK releases** (`src/jobs/`, `src/attack/`;
for operators). `words.ts` of each (pure, unit-tested) has the words,
what is in the address, the requests, and the rules.

- `JobsPage.tsx` is a page with a list: `GET /jobs` with `limit=200`
  and the address's `state` and `report`, asked again every 5 seconds
  while a row listed is queued or running and every 30 otherwise
  (`listMode`). A filter is a step Back undoes; an earlier filter's
  answer is given up. The rows are shown only for the filter in the
  address (`Listed.key`). A job carries no title: the page reads the
  newest 200 reports and campaigns beside the list, and again when the
  list names a newer one or a row's work starts or ends
  (`namesSignature`), never cutting short a wait.
- **The job shown is the one the address names** (`job`). `jobs` leads
  on to the first job listed, replacing itself in the history; a filter
  that is changed keeps the job shown when the new list has it. `Job.tsx`
  is made anew for each job and reads `GET /jobs/{id}` and, for a job
  of a report, `GET /reports/{id}` as one read, every 5 seconds while
  the job is under way: it stays as it is when the list is read again
  or no longer has its row, and so does its dialog. Keep it so: nothing
  but the address chooses the job.
- "Cancel job" is `CancelDialog.tsx` (`POST /jobs/{id}/cancel`); the
  dialog stays open when the job ends meanwhile and then offers nothing
  to send. "Retry as a new job" is `POST /jobs/{id}/retry`, which
  answers a NEW job: the page opens it (the filter taken off), and the
  job it repeated is blocked, by its report's `latest_job` or, for a
  job of no report, by what the page remembers (`retried`). Both go
  through `guard`, `withdrawn` and `once` (`cancel:{id}`, `retry:{id}`,
  held by the page, not the job).
- Every time on the two pages is written in UTC (`utcTime`, `utcMinute`,
  `utcSecond` in `src/jobs/words.ts`), as the pages say; the shared
  formats are in the browser's zone.
- A job's `error` is `code: message`; `splitError` parts them, and an
  error with no code is all message. Whether a failure is tried again
  by the worker is a list of codes in `words.ts`, from
  `jobs/failures.py`.
- `AttackPage.tsx` reads `GET /attack/versions`, the import job of each
  release that has one (one read of several `GET /jobs/{id}`), `GET
  /reports?needs_review=true`, and whether a remap is under way. It
  does not poll but for what it follows.
- **An import** (`ImportDialog.tsx`) is `POST /attack/imports` with
  `importBody` (`make_current` only when ticked). Each import the page
  queued is an `Import` (`Imports.tsx`) that follows its job with `GET
  /jobs/{id}` until it ends and then has the releases read again.
- **The remap** (`RemapDialog.tsx`, and "Queue the remap again") is
  `POST /attack/remaps`. It is followed by asking for one queued and
  one running `attack_remap` job at once; `followRemap` (words.ts) has
  the rule: under way while either has a job, over after two rounds
  with none, one after another. The fetcher keeps the state in a ref
  (`followNow`) so that each round builds on the last. When it is over,
  or an import ends, `ended` counts up and `useSettled` reads the
  releases and the reports to check again, unless a read waits.
- "Make current" (`CurrentDialog.tsx`) is `POST
  /attack/versions/{version}/current`; the answer is put into the list
  at once (`withCurrent`).

**The feed pages** (`src/feeds/`; design 6.12).
`FeedsPage.tsx`, `FeedPage.tsx` (with `Articles.tsx`, `Chart.tsx` and
`DeleteDialog.tsx`) and `AddFeedPage.tsx`; `words.ts` holds every sum
and sentence of the three and is pure; `parts.tsx` has what they share
(`Switch`, `PeriodControl`, `FilterChips`, `Swatch`, the two notices).

- **The counts are worked out in the page** from one answer of
  `GET /feeds/stats?weeks=13`: the weeks are every Monday from the
  answer's `since`, and the four-week numbers are the last four of them,
  so changing the period asks for nothing. A report that was not
  confirmed automatically counts as sent to review.
- **A bar's measures are attributes, never styles.** A row's bar of
  reports and the chart's bars are inline SVG whose `width`, `height`
  and path come from the counts; their colours are classes. The policy
  allows no style from a value of the API, and `style` is still used
  nowhere in the application.
- **A change of a feed is one field.** Every switch and the interval
  send `PATCH /feeds/{id}` with the one field, one change at a time,
  and of the answer (the whole feed) only that field and
  `next_poll_at` are taken into the page: two changes made one after
  another cannot undo each other by the order their answers come in.
- **A feed's articles are one request**, `GET /feed-items?feed_id=&limit=`,
  followed every 5 seconds while one is `triaging` and every 30
  otherwise. "Show 50 more" asks again with a larger `limit` (200 at
  most), never with an `offset`. When an answer differs from the one
  before in what became of an article, the feed and its counts are read
  again. An article's write is placed by its ID: `Article` is keyed by
  the article, so an answer that comes after another was chosen does
  not touch the one shown.
- **A feed's page is keyed by the feed** (`FeedPage` renders
  `<FeedBody key={id}>`), so no answer to a request of one feed's page
  reaches another's; a delete leaves for `feeds` only while its own
  page is still the one shown, and Feeds says what was deleted from
  what the history entry carries (`readDeleted`).
- **A check belongs to its address.** Add a feed drops an answer of
  `POST /feeds/check` that comes after the address was changed, and
  sends `POST /feeds` with the address that was checked, since the
  service adds any address without reading it.
- **The service's settings** (`intake` of `GET /feeds`) are read by all
  three pages, so that none promises a read while feed intake is off,
  or an automatic confirmation the service has switched off.

**What a page shows of the thing it is about** (`src/write/shown.ts`).
`useShown(read, asks, reload)` is what the campaign's, the brief's, the
entity's and the cluster's pages share: `amend` puts a write's answer
into the thing shown until it is read again, `guard` wraps a write and
records a refusal that says the page is out of date (a not-found, a
conflict that names no field), and `withdrawn` is true until a read
asked for after that refusal has answered. The read's fetcher counts
its requests and answers `{ value, asked }`.

What writes, and where:

| Control | Where |
| --- | --- |
| "Link to campaign" / "Campaigns · N"; the menu's "Edit metadata", the two re-runs and "Delete report"; "Re-run technique mapping" in the notice of mappings to check | `ReportShell.tsx`, which holds the five dialogs |
| The campaigns dialog | `CampaignsDialog.tsx` |
| "Edit report details"; "Delete this report?"; the two re-runs | `EditDialog.tsx`, `DeleteDialog.tsx`, `RerunDialogs.tsx` |
| "Override score"; the cluster picker; "Remove" on a tag and "Add tag" | `DetailsPanel.tsx` |
| "Mark verified"; "Mark as checked" | `BehaviorPanel.tsx` |
| "Link", "Unlink", "Create and link" | `ProceduresDialog.tsx` |
| "New campaign" | `src/campaigns/NewDialog.tsx` |
| "Edit campaign"; "Draft a brief" | `src/campaigns/EditDialog.tsx`, `DraftDialog.tsx` |
| "Link a report", "Link more behaviors", "Choose replacement", "Unlink report and its behaviors" | `src/campaigns/LinkDialogs.tsx` |
| "Unlink" on a behavior; "Retry the job" | `src/campaigns/Linked.tsx`, `Briefs.tsx` |
| "Add tag" and "Remove this tag from the brief" on a brief | `src/briefs/Tags.tsx` |
| "Add alias" | `src/entities/Entity.tsx` |
| "Edit" on an entity's notes and a tool's kind | `src/entities/NotesDialog.tsx` |
| "New cluster" | `src/clusters/ClustersPage.tsx` |
| "Rename" | `src/clusters/RenameDialog.tsx` |
| "Save notes"; "Remove", "Add" and "Move here" | `src/clusters/Cluster.tsx` |
| "Retry as a new job" | `src/jobs/Job.tsx` |
| "Cancel job" in its dialog | `src/jobs/CancelDialog.tsx` |
| "Queue import"; "Make {version} current"; "Queue remap" | `src/attack/ImportDialog.tsx`, `CurrentDialog.tsx`, `RemapDialog.tsx` |
| "Queue the remap again" | `src/attack/AttackPage.tsx` |

**A file fetched with the key** (`src/api/objectUrl.ts`). An image
element and a download cannot send the key, so the file is fetched
through `client.ts` and shown or saved from an object URL (design 8.6,
"Loading figures"); nothing comes from a `data:` address.
`fetchObjectUrl(fetcher, signal)` gives `{ url, revoke }` for a fetched
blob and makes no object URL for an answer that arrives after `signal`
was aborted; `hold(blob)` is the same for a blob already there; whoever
takes one revokes it, once. `saveBlob(blob, filename)` saves a blob as a
file and revokes its address half a minute later. The report's "Download
original" uses `saveBlob`. The figure loader (below) uses `hold`: it
keeps the blob, so that every place showing a figure has an object URL
of its own from one fetch.

**Figures** (`src/figures/`; design 8.6, "Loading figures", every
sentence of which binds this). One loader for the whole tab, with no
knowledge of the page a figure is on:

```tsx
<FigureImage
  id={`${reportId}/${figure.id}`}   // what the loader knows the figure by
  fetch={(signal) => figureImage(reportId, figure.ordinal, signal)}
  label="F3"                        // what stands in the box until the picture is there
  alt="Figure F3: Injection routine"
  width={figure.width} height={figure.height}
  className={styles.box}            // the box and its size are the page's
/>
```

- `FigureImage` (`FigureImage.tsx`) draws the box. The picture is asked
  for when the box comes within 400px of the viewport (one
  `IntersectionObserver` for all boxes) and given up when the box leaves
  the page. `first` puts it before the figures already waiting (a
  viewer's figure); `again` offers "Try again now" on a failure (not
  inside a button or a link); `labelClassName` puts the label in an
  element of its own with that class (Select figures draws it on the
  panel's ground). `useNear(ref)` is the same "came near"
  for something else that is read lazily (a figure's description).
- `FigureLoader` (`loader.ts`, no React, unit-tested in `loader.test.ts`)
  decides what is fetched when: four at a time, in the order asked for;
  one fetch for an `id`, shared by every place that shows it, each with
  an object URL of its own, revoked when that place goes; a request
  nobody waits for any more is aborted; the answer must be a picture type the service serves (`isFigureType`);
  a blob no place shows is kept, 24 of them at most, the oldest dropped
  first. After a failure that may pass, nothing is asked until the wait
  of "Following work" is over (`Retry-After` after a 429), then the
  figure is tried again; a refusal is not tried again.
- `figures` (`shared.ts`) is the tab's loader. It is reset whenever the
  key changes or is removed: requests aborted, a late answer thrown
  away, every object URL revoked, the memory emptied; with a new key
  the figures on the page are fetched again. Nothing is asked without a
  key.
- Give a figure an `id` that changes when its picture does: the report
  pages use the figure's row ID, which a recapture replaces.
- The space is the box's: the pages give it a fixed size as the canvas
  draws it, and the picture is fitted into it whole. `width` and
  `height` go on the image element as attributes; a size from the API is
  never put into a `style`.

**The search filters** (`src/search/`). `<SearchFilters filters={…}
change={…} release={…} />` is the row of ten filter chips and the picker
each opens, for Reports and for the page after a search. `words.ts` has
what a chip and a value say; `panels.tsx` the ten pickers and their
sources (`GET /search/values`, `/entities`, `/tags`, `/clusters`,
`/techniques`). `release` is the current ATT&CK release
(`GET /attack/versions`), for the technique picker's words.

**Sizes.** The stylesheet's `box-sizing` is `border-box`, and so is a
button's in the canvas: a control drawn `min-height: 44px` with a border
is 44px high. A link drawn the same way is 46px in the canvas, since its
44px are inside its border (`--control-bordered`; "Add report"). A
table's cell paddings differ between artboards: `Table` takes a class,
and the page sets its own.

**Tests of a page.** Answered tests use `signIn(page, api, READER)` to
start with a key and a role, `keyInUse`, `keyDialog`, `noKey`, `staleKey`
and `setVisible` (`e2e/fixtures.ts`). For anything timed, stop the page's
clock before opening it and move it with `page.clock.runFor`, as
`e2e/errors.spec.ts` does. A baseline may differ from its picture by 40
pixels. A test that arrives on Reports answers what it reads with
`answerReports(api)` (`e2e/data/reports.ts`), and one that arrives on the
page after a search with `answerSearch(api)` (`e2e/data/search.ts`), and
one that arrives on a report with `answerReport(api)`
(`e2e/data/report.ts`), which also answers the two tabs' reads
(`e2e/data/tabs.ts`) and every picture with a real PNG
(`e2e/data/png.ts`), one that arrives on Add a report with
`answerAdd(api)` (`e2e/data/intake.ts`), on the review queue with
`answerQueue(api)` (`e2e/data/queue.ts`) and on Confirm text with
`answerReviewText(api)` (`e2e/data/reviewText.ts`; the page's parts are
in `e2e/support/reviewTextPage.ts`, and a draft that starts with "# …"
puts a second first-level heading on the page, in the preview, so find
the page's own by `main > div > h1`), and on Select figures with
`answerReviewFigures(api)` (`e2e/data/reviewFigures.ts`, whose `Board`
holds the figures as a service does: a decision is stored and the list
read afterwards has it; the page's parts are in
`e2e/support/reviewFiguresPage.ts`), on Campaigns with
`answerCampaigns(api)` and on a campaign's page with
`answerCampaign(api)` (`e2e/data/campaigns.ts`, whose `Service` holds
a campaign as a service does: a write is stored, and what is read
afterwards has it; the pages' parts are in
`e2e/support/campaignPage.ts`), on a brief's page with
`answerBrief(api)` (`e2e/data/briefs.ts`, whose `Service` stores a
tag that is added or removed; the page's parts are in
`e2e/support/briefPage.ts`; a test of the copy stands in for
`navigator.clipboard.writeText` with a recorder, the same in every
browser, and a test of the download reads the file of
`page.waitForEvent("download")`), on Entities with
`answerEntities(api)` (`e2e/data/entities.ts`) and on Clusters with
`answerClusters(api)` (`e2e/data/clusters.ts`), each with a `Service`
that stores what is written (the pages' parts are in
`e2e/support/entitiesPage.ts` and `clustersPage.ts`; a test that
arrives at a list's address is led on to its first entry's), on Jobs
with `answerJobs(api)` (`e2e/data/jobList.ts`, whose `Service` cancels
a job and queues a new one for a retry; the page's parts are in
`e2e/support/jobsPage.ts`; `e2e/data/jobs.ts` is the older builder of
one job that the earlier pages' tests use) and on ATT&CK releases with
`answerAttack(api)` (`e2e/data/attack.ts`, whose `Service` queues an
import and a remap and can end them, `finishImport` and `finishRemap`;
`e2e/support/attackPage.ts`), and on the three feed pages with
`answerFeeds(api)` (`e2e/data/feeds.ts`, whose `Service` stores a
switch, an added and a deleted feed and an article's write, and can
end a triage, `settle`; the pages' parts and `openList`, `open` and
`openAdd` are in `e2e/support/feedsPage.ts`; an answer registered
later is tried first, so `/feeds/stats` is registered after
`/feeds/{feed_id}`); the queue's parts, the
refusals of a service and `until` (which moves a stopped clock on in
steps until something holds) are in `e2e/support/queuePage.ts`. A page
that writes "4 d ago" is opened with the page's time fixed
(`page.clock.setFixedTime`), or stopped. A request's bytes are in
`Call.bytes`, for a file that was sent. A test of the tabs takes their parts, and the count
of the object URLs the page makes and revokes (`countUrls`, `urls`),
from `e2e/support/tabsPage.ts`. A picture is fetched only when it is
near the window, so a test scrolls to it before it expects it. A test of a report's writes takes its page's
parts, the refusals of a service and `open`, `choose`, `closes`,
`keyAsked`, `enterKey` and `escapeIn` from `e2e/support/reportPage.ts`.
A press on a button whose write is under way needs `{ force: true }`:
the button is `aria-disabled`, and Playwright waits for it otherwise. A
test that makes a write answer the read that follows it with what was
written (the page shows the answer at once and the read after it). Under a stopped clock a menu opens and a dialog
finishes closing only as the clock moves: run it on a little
(`page.clock.runFor(500)`) after the press. A count of requests is
asserted with `expect.poll`, since a request the clock set off is
recorded a moment after `runFor` returns. While a picker's list is
open, Base UI hides the rest of the page from the accessibility tree, so
a locator by role does not find it: find the page's parts by their markup
then, as `e2e/reports.pickers.spec.ts` does, and by role once the list is
closed.

## When the API changes

1. In the repository root:
   `uv run python -m llm_tradecraft_db.api.openapi_spec > frontend/openapi.json`
2. Here: `npm run generate:api`

`uv run pytest` fails while `openapi.json` is stale, and `npm run check`
fails while the types are.

## The browser check

`scripts/e2e.sh` is the one command. It builds the application, starts the
test stack, and runs the Playwright suite in Playwright's container (with
Edge added, `e2e/Dockerfile`) against the production build behind the real
proxy and its headers, in Chromium, Firefox and Edge. Every test fails on
a violation of the Content Security Policy.

| Command | What it runs |
| --- | --- |
| `scripts/e2e.sh answered [playwright arguments]` | The tests of `e2e/` that answer the API's requests themselves, in parallel. `--project=chromium e2e/key.spec.ts` limits it to one browser and one file. |
| `scripts/e2e.sh real [browser ...]` | The tests of `e2e/real/` against the service itself, one at a time. `LTDB_REAL_ONLY=text` limits it to files whose path has the text. It runs to the end whatever fails, and then names what failed. |
| `scripts/e2e.sh all` | Both, in every browser; the real-API tests run even when an answered test failed. Run this and `uv run pytest` before a merge. |
| `scripts/e2e.sh baselines [playwright arguments]` | Writes the baseline pictures again. |

`LTDB_E2E_NO_BUILD=1` skips the build.

**The test stack** (`deploy/e2e/`, started by `deploy/e2e/stack.sh up`) is
a compose project of its own, `ltdb-e2e`: the API in front of a second
database, `llm_tradecraft_e2e`, in the development project's Postgres
(`docker compose up -d db` first); a stand-in for the embedding model, so
that search calls no model service; and the proxy on
`http://127.0.0.1:8081`. It has no job worker and must never get one: a
job queued there stays queued. The script checks that the API is on a
database whose name ends in `_e2e` before anything is written. The
development database is never written to.

The stack has one user at a time, whichever checkout or session starts
it: it is one compose project, one port and one database. `scripts/e2e.sh`
and `stack.sh up`, `seed`, `seeder` and `down` hold a lock while they run
(`/tmp/ltdb-e2e.lock`) and wait for a run that has it.

**The seed** (`python -m llm_tradecraft_db.testing.seed`, run by
`stack.sh up` and `stack.sh seed`) empties the test database and writes a
fixed set of rows that covers every page. It writes three keys, one of
each role, to `e2e/.stack/keys.json`, and what it seeded to
`e2e/.stack/manifest.json`; git ignores both, and a key is never printed.
`stack.sh seed` takes 8 to 9 seconds, nearly all of it starting Python
four times; the seeding is a little over one. `stack.sh seeder` keeps the
seed ready instead (`python -m llm_tradecraft_db.testing.seeder`): until
it is stopped, `POST http://127.0.0.1:8083/seed` seeds the database again
with the same checks, and answers when it is done. It listens on the
loopback address only, and a request chooses neither the database nor
where the two files go.
The stand-in answers on port 8082; `POST /_control {"fail": true}` makes
it fail, for the test of a search while the model cannot be reached.

**Answered tests** use the `api` fixture (`e2e/support/api.ts`):
`api.answer("get", "/reports/{report_id}", report)` answers a request and
records it, typed by the API document, and `api.calls(...)` gives what the
page sent, so a test asserts the method, path, query and body. A request
the test registered no answer for fails it. Fixtures are in `e2e/data/`,
typed with the generated API types.

**Real-API tests** share one database, so they run one at a time, one
browser after another. `e2e/real/reads/` only reads. Each file of
`e2e/real/writes/` is one scenario that writes, with one test; the
database is seeded again before it.

For each browser `scripts/e2e.sh real` seeds the database and runs the
reading tests in one run of Playwright, then the write scenarios in
another. A write scenario asks for its own seeding before it starts (the
`fresh` fixture of `e2e/fixtures.ts`, which asks the seeder that the
script starts and stops), so one worker and one browser go through all of
them. A test of `e2e/real/writes/` that is run without the seeder fails
and says so. A scenario costs its own 2 to 5 seconds and a second for the
seed; when each had `stack.sh seed` and a container of its own it cost
about 13.

A real-API test that fails is tried once more (`retries` in
`playwright.config.ts`; a write scenario is seeded again first), and the
run goes on to the end. The script's summary then lists, by browser,
every test that failed twice and every test that passed only when it was
tried again, as flaky. It ends with 1 if a test failed twice or a run of
Playwright broke off, and with 0 otherwise: a flaky test does not fail
the run, and is always listed. The answered tests are not tried again.
Each run of Playwright keeps what a failed test left in a directory of
its own, `test-results/real/chromium-reads`, `…/chromium-writes` and so
on, so a later run does not empty an earlier one's; the outcome of every
test is in `test-results/real/results.tsv`, written as each test ends.

`e2e/real/stack.ts` gives a test the keys and the
manifest; `e2e/real/report.ts` a report's page with a role's key, its
parts, and the writes the page sends (`writesOf`); `e2e/real/intake.ts`
the same for Add a report and the review queue,
`e2e/real/reviewText.ts` for Confirm text (`tell` makes a request beside
the page, as another client would), `e2e/real/reviewFigures.ts` for
Select figures, `e2e/real/campaigns.ts` for the campaign pages and
`e2e/real/briefs.ts` for a brief's page, `e2e/real/entities.ts` for
Entities and Clusters, `e2e/real/admin.ts` for Jobs and ATT&CK
releases, `e2e/real/feeds.ts` for the feed pages (the seed dates its
feeds' articles from the Monday of the week it runs in, so that the
weekly counts are not empty; a check of an address is answered by the
test where it would fetch one). A browser does not show
a listening test the bytes of a file it sends: what arrived is read
from the service.

A test gives a key to Playwright in two ways only, both in
`e2e/real/stack.ts`: `send` makes a request with a key beside the page,
and `typeKey` types one into a field. Playwright's message for a call
that fails has the log of the call, with a request's headers and what
was typed, and the reporter prints it; the two say the failure again
without the key. A new test that needs a key in a request or a field
uses them (`{ key: await tabKey(page) }` is the key the page holds), and
does not pass `keyOf(…)` to Playwright itself. `e2e/stack.keys.spec.ts`
checks both with a made-up key.

**Baselines.** `baseline(page, info, name)` (`e2e/support/look.ts`)
compares a page state with `e2e/baselines/{name}.png`, in Chromium only.
Only baselines are committed. A baseline is replaced on purpose, in the
commit that changes the look, with the reason in its message. The
pictures of a failed comparison are in `test-results/out/`.

**The whole application**. Four checks go over every
page instead of one, and each can be run alone:

| Check | Files | Alone |
| --- | --- | --- |
| A walk-through for each role, against the service | `e2e/real/reads/walk-reader.spec.ts`, `e2e/real/writes/walk-submitter.spec.ts`, `e2e/real/writes/walk-operator.spec.ts`; what they share is `e2e/real/walk.ts` | `LTDB_REAL_ONLY=walk scripts/e2e.sh real chromium` |
| Accessibility (axe) | `e2e/axe.spec.ts` | `scripts/e2e.sh answered --project=chromium e2e/axe.spec.ts` |
| Zoom at 200% | `e2e/zoom.spec.ts`, `e2e/support/reach.ts` | `scripts/e2e.sh answered --project=chromium e2e/zoom.spec.ts` |
| Keyboard | `e2e/keyboard.spec.ts`, `e2e/support/tabwalk.ts` | `scripts/e2e.sh answered --project=chromium e2e/keyboard.spec.ts` |

- *The walk-throughs.* One test for each role: it types the role's key
  into the key page, goes from page to page by the pages' own links,
  compares each with the service's answer, opens each page the role may
  not see and reads why, and makes each kind of write the role may
  make. The reader's writes nothing and is a reading file; the other
  two are writing scenarios. A write that queues a job stops at the
  queued job.
- *The catalogue of states*, `e2e/support/states.ts`. `STATES` is a
  list of `{ name, page, kind, open(page, api) }`: every page and its
  main states (a dialog, a panel or a list open; a form; an error; an
  empty page; a page closed to the key). `open` signs in, answers what
  the page reads from the fixtures of `e2e/data/`, and leaves the page
  settled in the state, with no clock stopped. The three specs below
  run on every state of it. A new page, or a new main state of a page,
  is added to the catalogue, and the three then check it.
- *Axe*, `e2e/axe.spec.ts`, with `@axe-core/playwright` (a development
  dependency). It runs axe's rules for WCAG 2.0, 2.1 and 2.2 at levels
  A and AA and its best practices on each state, and fails on a
  serious or critical finding. `EXCLUSIONS` in the spec lists what is
  let through: one rule, on one element, on the states named, with the
  reason (design 8.6, "As built", names them). Add one only for a
  finding that cannot be fixed without leaving the canvas or changing
  a library; never a rule as a whole. Lesser findings are printed and
  annotated, not failed on.
- *Zoom*, `e2e/zoom.spec.ts`. A window 1440 by 900 at 200% is a
  viewport of 720 by 450 CSS pixels at a device scale of 2, and that is
  what the spec sets. `unreachable(page, allow)` (`reach.ts`) measures
  the page and returns a sentence for each fault: a document that
  cannot be scrolled to its end, a box that hides what overflows it
  (other than a line shortened with an ellipsis), a scrolling box that
  does not reach its end, a fixed part outside the window, a control
  that cannot be brought into the window or lies under something else.
  A page wider than the window that scrolls is not a fault. `CONTROLS`
  is the selector of everything that counts as a control.
- *Keyboard*, `e2e/keyboard.spec.ts`. `walk` (`tabwalk.ts`) presses Tab
  through a state (and Shift+Tab through the first state of each page)
  and reports: a control that is no Tab stop, a stop out of the
  document's order, a `tabindex` above 0, a trap (an open dialog keeps
  the focus in itself and is walked round), and a stop whose focus
  cannot be seen. The focus is seen when the control has an outline of
  a pixel or more that is not transparent, or a shadow, border or
  ground that differs from its own when it does not have the focus,
  and is neither cut away by a box that hides overflow nor covered.
  The states of kind `popup` (a menu or a list open) are not walked:
  Tab closes them, and their own tests work them with the arrows. The
  spec also works by keyboard the kinds of control no page's own tests
  did: a file's field, a choice field, a box that scrolls, and a wide
  table at 200%.

**Reference pictures.** `scripts/reference.sh [Artboard ...]` photographs
the artboards of the design canvas from an export of the whole canvas,
`../docs/Tradecraft DB frontend.html`, into `.reference/pictures/`
(ignored by git), in the container with no network. The export is not
in the repository, so the script is of use only to someone who has the
canvas; the baselines in `e2e/baselines/` are what the look tests
compare with. States that only a control reaches are listed
in `scripts/reference/states.json`.

## Decisions that are easy to undo

Each of these was chosen on purpose, and a change that looks like a tidy-up
would undo it.

- **The order of sources.** When sources disagree, the higher wins: the
  design (sections 8.5, 8.5a, 8.6, 10.1, 10.3), then the API as built
  (`openapi.json` and the generated types: a page shows only what the
  API returns and offers only what it can do), then the canvas (layout,
  colours, sizes, wording and which states a page has). Everything in
  an artboard is sample data.
- **What "matches the canvas" means.** A page has its artboard's regions
  in the same order, the same widths, the same grid, control heights of
  at least 44 pixels, the same heading levels and labels, and the
  artboard's wording except where it is sample data. A difference stays
  only when the design requires it or the API cannot provide what is
  drawn. The artboards' accent colour options and the `stepsLayout`
  setting of Add a report are design aids; the default of each
  (`#F2A33A`, `strip`) is what is built. The A, B and C artboards are
  earlier directions and are not built.
- **The key page.** After a key is accepted, "Continue" goes to the
  address first asked for. The key's name in the header links to the
  key page, and there the name links back to Reports.
- **Roles on Reports and search.** For a reader or submitter the state
  cards are not links and "Waiting on you" reads "Waiting on an
  operator"; "Open the job", "Download original", "Jobs for this
  report" and the link on unresolved names are an operator's.
- **Pickers have no "Find" or "Show all" button.** They search as typed
  on the library's combobox, which empties the field when the list
  closes, so a button would have nothing to act on. A failed or empty
  find is said inside the list.
- **Lists whose rows open something are links with `aria-current`**
  (Entities, Clusters, Jobs), not buttons with `aria-pressed`.
- **In-page outline links** (the outline of Full text, a brief's "On
  this page") keep `href="#…"`, but the page handles the press itself
  and does not put the fragment in the address: the address carries
  query state, and the target may not be drawn yet.
- **Dialogs and panels are the library's dialogs.** The backdrop is not
  a button, and a write failure that may pass is shown as the notice at
  the top of the dialog, not of the dimmed page behind it. The notice
  is `role="status"`, also where the canvas drew an alert.
- **Reports' grouped State filter** ("Waiting on you", "In progress") is
  one request for each state with the same `before` and `limit`, merged
  by ID.
- **The review queue's order.** Reports oldest first by `updated_at`
  over the newest 200; names newest first, ten at a time.
- **Name rows.** With no model answer the highlighted button is the
  first candidate and the row says nothing about a model, so that it
  reads right with name decisions switched off. The opened choices are
  always in the order: other "Is …" candidates, "New …", "Pick
  existing…". The numbers on Entities' kinds are hidden until the
  chosen source's lists have arrived. The delete dialog offers two of
  the service's four combinations.
- **Confirm text opens on the Preview alone.** "Edit text" opens the
  editor, with the Preview and the converter's output behind two tabs.
  Closing the editor keeps unsaved changes, and the Preview's head says
  so. "Edit text" reads "Show Markdown" once the text can no longer be
  changed. The editor is kept in the page while closed (put away by
  size and visibility, not `hidden`), so that Undo still works in
  Firefox.
- **Select figures** keeps a focused control clear of the bar at the
  window's foot with `scroll-margin-bottom` (96px) in
  `src/review/figures.module.css`.
- **Forms** trim spaces around a title, publisher, tag value and
  procedure name before sending, and turn a tag key into lower case as
  it is typed.
- **Copies of the service's rules.** Add a report keeps a copy of the
  file type rule in `src/intake/intake.ts` (`supported`), which must
  follow `ingest/detect.py`. Whether a failure "was retried
  automatically" on Jobs is a list of worker codes copied from
  `jobs/failures.py`; a new code needs an entry. Select figures has
  words for the twelve reasons a reference is skipped.
- **The ATT&CK import.** The service's "already imported" and "already
  queued" conflicts are shown beside the button; the form's own check
  of the same two is under the field.
- **Feeds.** The notice that intake is off is worded narrowly on
  purpose: the setting stops the scheduler only. A feed's page opens on
  its newest article. "Last article" is `last_item_at`. An aggregator
  has no switch for automatic confirmation.
- **A brief.** A step lists each behavior it emulates with its own
  "Show cited lines", closed at first. Sources are in ID order. The
  export's file name is `brief-{campaign ID}-v{version}.md`.

## Rules that are easy to break

- No `<style>` element, no literal `style` attribute, nothing from a
  `data:` address, no inline script: the policy blocks them. Styling is in
  CSS Modules; shared values are custom properties in
  `src/styles/global.css`, which holds the canvas's colours, sizes and
  spacing. A CSS Module names a colour only through one of them; a unit
  test refuses a literal colour.
- The two typefaces, Inter and JetBrains Mono, are served from the origin
  by the `@fontsource` packages. Nothing is fetched from another origin. React's `style` property is allowed, for
  positions and measurements only, and never with a value from the API.
- Text from reports and models is rendered by `src/markdown/Markdown.tsx`
  and nothing else. HTML is never set from a string; the lint refuses it.
- Requests go through `src/api/client.ts` and nowhere else. It sends
  nothing while the tab has no key: the caller gets the 401 the service
  would give. A page that stays open under a lesser key or none hides its
  controls that write, by `useCan`, and says why.
- Only the key is stored in the browser, in session storage.
