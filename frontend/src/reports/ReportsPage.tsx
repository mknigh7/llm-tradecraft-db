// Reports (the canvas's SearchLedger artboard): the search box with its
// filter chips, what waits on an operator, and the inventory of reports
// with its State filter. Address `reports`; open to every role.
//
// The page reads: `GET /reports` for the inventory (one request for each
// report state of the State filter, followed as a page with a list:
// design 8.6), `GET /counts` for the numbers, and `GET /attack/versions`
// for the current release. It writes nothing. The search filters, the
// State filter, the title-or-publisher text and the page are in the
// address (search/address.ts, reports/list.ts).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  getCounts,
  listAttackVersions,
  listReports,
  type Counts,
  type ReportRow,
} from "../api/client";
import { useQuery } from "../app/address";
import { useCan, useSession } from "../app/session";
import { HeaderSlot } from "../app/Shell";
import { ReportStateChip } from "../components/Chip";
import { formatCount, formatDate, formatQuality } from "../components/formats";
import { Loading } from "../components/Page";
import { Table, Td, Th } from "../components/parts";
import { passes } from "../errors/place";
import { ReadNotice, ReadProblem } from "../errors/Reading";
import { listMode } from "../follow/schedule";
import { useRead } from "../follow/useRead";
import { readFilters, searchAddress, writeFilters, type Filters } from "../search/address";
import { SearchFilters } from "../search/SearchFilters";
import {
  groupLabel,
  GROUPS,
  listQueries,
  mergePages,
  readList,
  signature,
  totalWords,
  writeList,
  type Group,
  type ListView,
} from "./list";
import styles from "./reports.module.css";

const NONE = "—";

/** The four numbers of "Waiting on an operator". */
function Waiting({
  counts,
  operator,
  busy,
}: {
  counts: Counts;
  operator: boolean;
  /** The numbers are being read again. */
  busy: boolean;
}) {
  const cards = [
    {
      count: counts.reports["awaiting_review"] ?? 0,
      one: "Draft to review",
      many: "Drafts to review",
      text: "Confirming freezes the text and its line numbers.",
    },
    {
      count: counts.reports["awaiting_figure_selection"] ?? 0,
      one: "Figure selection",
      many: "Figure selections",
      text: "Pick which images are worth describing.",
    },
    {
      count: counts.unresolved_mentions,
      one: "Unresolved mention",
      many: "Unresolved mentions",
      text: "Names that matched no alias exactly.",
    },
    {
      count: counts.reports["failed"] ?? 0,
      one: "Failed job",
      many: "Failed jobs",
      text: "A stage stopped; retry or inspect.",
      failed: true,
    },
  ];
  return (
    <section aria-label="Waiting on an operator" className={styles.cards} aria-busy={busy}>
      {cards.map((card) => {
        const inside = (
          <>
            <span className={card.failed ? `${styles.number} ${styles.failed}` : styles.number}>
              {formatCount(card.count)}
            </span>
            <span className={styles.cardTitle}>{card.count === 1 ? card.one : card.many}</span>
            <span className={styles.cardText}>{card.text}</span>
          </>
        );
        // The review queue is for operators: another key reads the
        // numbers and is given no link to a page it cannot open.
        return operator ? (
          <Link key={card.one} to="/review" className={styles.card}>
            {inside}
          </Link>
        ) : (
          <div key={card.one} className={styles.card}>
            {inside}
          </div>
        );
      })}
    </section>
  );
}

function Row({ report }: { report: ReportRow }) {
  return (
    <tr>
      <Td>
        <Link to={`/reports/${report.id}`} className={styles.title}>
          {report.title ?? `Report ${report.id}`}
        </Link>
        {report.publisher !== null ? (
          <div className={styles.publisher}>{report.publisher}</div>
        ) : null}
      </Td>
      <Td mono>{report.published_on !== null ? formatDate(report.published_on) : NONE}</Td>
      <Td>{report.actors.length > 0 ? report.actors.join(", ") : NONE}</Td>
      <Td mono right>
        {report.quality !== null ? formatQuality(report.quality) : NONE}
      </Td>
      <Td className={styles.stateCell}>
        <ReportStateChip state={report.state} />
      </Td>
    </tr>
  );
}

/** What the table says when it has no row. */
function nothing(view: ListView, operator: boolean): string {
  const find = view.find.trim();
  if (find !== "") return `No report has "${find}" in its title or publisher.`;
  if (view.before !== null) return "No older reports.";
  switch (view.group) {
    case "all":
      return "No reports yet.";
    case "ready":
      return "No report is ready.";
    case "waiting":
      return operator ? "No report is waiting on you." : "No report is waiting on an operator.";
    case "running":
      return "No report is in progress.";
    case "failed":
      return "No report has failed.";
  }
}

export function ReportsPage() {
  const [params, changeQuery] = useQuery();
  const navigate = useNavigate();
  const session = useSession();
  const operator = useCan("operator");
  const mayAdd = useCan("submitter");

  const view = useMemo(() => readList(params), [params]);
  const filters = useMemo(() => readFilters(params), [params]);
  const [query, setQuery] = useState("");

  // A change is made to the filters and the list as they are now, which
  // may be newer than what is drawn (app/address.ts).
  const changeFilters = useCallback(
    (update: (before: Filters) => Filters) =>
      changeQuery((before) => writeFilters(update(readFilters(before)), before), {
        replace: true,
      }),
    [changeQuery],
  );
  function changeView(update: (before: ListView) => ListView, replace: boolean) {
    changeQuery((before) => writeList(update(readList(before)), before), { replace });
  }
  /** The address of this page with another page of the list. */
  function pageAddress(before: number | null): string {
    const text = writeList({ ...view, before }, new URLSearchParams(params)).toString();
    return text === "" ? "/reports" : `/reports?${text}`;
  }

  const find = view.find.trim();
  // What the rows are of. While another state, text or page is read the
  // rows of the last one stay, and are not what the page is paged from.
  const asked = JSON.stringify([view.group, find, view.before]);
  const list = useRead(
    async (signal) => ({
      ...mergePages(await Promise.all(listQueries(view).map((one) => listReports(one, signal)))),
      of: asked,
    }),
    [view.group, find, view.before],
    {
      // The rows stay while another state, text or page is read.
      keep: true,
      poll: (data) => listMode(data.rows.map((row) => row.latest_job?.state)),
    },
  );
  const counts = useRead((signal) => getCounts(signal), [], { poll: () => "idle" });
  const releases = useRead((signal) => listAttackVersions(signal), []);
  const release = releases.data?.find((one) => one.is_current)?.version ?? null;

  // The numbers are read again when the rows shown or their states have
  // changed: a report that moved on is counted elsewhere.
  const shown = list.data === undefined ? null : signature(list.data.rows);
  const counted = useRef<string | null>(null);
  const recount = counts.reload;
  const countsWait = useRef(false);
  useEffect(() => {
    countsWait.current = counts.error !== null;
  });
  useEffect(() => {
    if (shown === null) return;
    // Not while the numbers wait to be tried again after a failure: the
    // wait the service asked for is kept, and that try reads them anyway.
    if (counted.current !== null && counted.current !== shown && !countsWait.current) recount();
    counted.current = shown;
  }, [shown, recount]);

  const add = mayAdd ? (
    <HeaderSlot>
      <Link to="/reports/new" className={styles.add}>
        Add report
      </Link>
    </HeaderSlot>
  ) : null;

  // The whole-page state: a read the service refuses, whenever that is,
  // or one that fails before there is anything to show. "Loading…" until
  // both have answered. Without a key nothing is read, and the key dialog
  // is the way on: the page has nothing of its own to say.
  const main = [list, counts];
  const stuck =
    main.find(
      (read) => read.error !== null && !passes(read.error) && read.error.code !== "unauthenticated",
    ) ?? main.find((read) => read.data === undefined && read.error !== null);
  if (stuck !== undefined || list.data === undefined || counts.data === undefined) {
    return (
      <main className={styles.page}>
        {add}
        {session.key === null || stuck?.error?.code === "unauthenticated" ? null : stuck ===
          undefined ? (
          <Loading />
        ) : (
          <ReadProblem read={stuck} name="Reports" />
        )}
      </main>
    );
  }

  const { rows } = list.data;
  // "Older reports" starts from the last row, so it is offered only for
  // rows of the list now asked for.
  const older = list.data.older && list.data.of === asked;
  const ready = counts.data.reports["ready"] ?? 0;
  const failing = [list, counts, releases].find((read) => read.error !== null);
  const last = rows.at(-1);

  return (
    <main className={styles.page}>
      {add}
      {failing !== undefined ? <ReadNotice read={failing} roomy beside /> : null}

      <div className={styles.search}>
        <label htmlFor="reports-search" className={styles.searchLabel}>
          Search the text, behaviors, technical details and figures of {formatCount(ready)} ready{" "}
          {ready === 1 ? "report" : "reports"}
        </label>
        <form
          role="search"
          className={styles.searchRow}
          onSubmit={(event) => {
            event.preventDefault();
            void navigate(searchAddress({ query, filters, limit: null }));
          }}
        >
          <input
            id="reports-search"
            type="search"
            className={styles.searchInput}
            placeholder="process injection that avoids CreateRemoteThread"
            maxLength={1000}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button type="submit" className={styles.searchButton}>
            Search
          </button>
        </form>
        <SearchFilters filters={filters} change={changeFilters} release={release} />
      </div>

      <Waiting counts={counts.data} operator={operator} busy={counts.busy} />

      <section aria-label="Reports" className={styles.inventory} aria-busy={list.busy}>
        <div className={styles.inventoryHead}>
          <h1 className={styles.heading}>Report inventory · newest first</h1>
          <input
            type="search"
            className={styles.find}
            aria-label="Find reports by title or publisher"
            placeholder="Title or publisher"
            maxLength={200}
            value={view.find}
            onChange={(event) => {
              const find = event.target.value;
              changeView((before) => ({ ...before, find, before: null }), true);
            }}
          />
          <div role="group" aria-label="State" className={styles.states}>
            {GROUPS.map((group: Group) => (
              <button
                key={group}
                type="button"
                className={group === view.group ? `${styles.state} ${styles.stateOn}` : styles.state}
                aria-pressed={group === view.group}
                onClick={() => changeView((before) => ({ ...before, group, before: null }), false)}
              >
                {groupLabel(group, operator)}
              </button>
            ))}
          </div>
        </div>
        <Table
          className={styles.table}
          head={
            <>
              <Th>Report</Th>
              <Th>Published</Th>
              <Th>Actors</Th>
              <Th right>Quality</Th>
              <Th>State</Th>
            </>
          }
        >
          {rows.map((report) => (
            <Row key={report.id} report={report} />
          ))}
          {rows.length === 0 ? (
            <tr>
              <Td colSpan={5} className={styles.none}>
                {nothing(view, operator)}
              </Td>
            </tr>
          ) : null}
        </Table>
        <div className={styles.foot}>
          <p className={styles.showing}>
            {find !== ""
              ? `Showing ${formatCount(rows.length)} with "${find}" in the title or publisher`
              : `Showing ${formatCount(rows.length)} of ${totalWords(view.group, counts.data, operator)}`}
            {release !== null ? ` · ATT&CK Enterprise ${release} (current)` : ""}
          </p>
          {view.before !== null || older ? (
            <nav aria-label="Pages of the inventory" className={styles.pages}>
              {view.before !== null ? (
                <Link to={pageAddress(null)} className={styles.pageLink}>
                  Newest reports
                </Link>
              ) : null}
              {older && last !== undefined ? (
                <Link to={pageAddress(last.id)} className={styles.pageLink}>
                  Older reports
                </Link>
              ) : null}
            </nav>
          ) : null}
        </div>
      </section>
    </main>
  );
}
