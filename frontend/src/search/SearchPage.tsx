// After a search (the canvas's SearchResults artboard): the search box
// with the query in it, the filter chips, what waits on an operator, and
// the reports that match, each with the passages that matched and their
// citations. Address `search`; open to every role.
//
// The search is the address (search/address.ts): `q`, the filters and
// `limit`. Whatever changes the address searches: "Search" or Enter, a
// filter's picker, "Show up to 50". A search opened from its address is
// made once.
//
// The page reads: `POST /search` (a read made with POST: it writes
// nothing, design 7.3a, so it is asked again as any read is), `GET
// /counts` for the numbers and `GET /attack/versions` for the current
// release. It writes nothing. While a search is under way the result of
// the one before is not shown: nothing on the page is of another search
// than the one in the address.
import { Fragment, useCallback, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import {
  getCounts,
  listAttackVersions,
  searchReports,
  type Counts,
} from "../api/client";
import { useQuery } from "../app/address";
import { useCan, useSession } from "../app/session";
import { HeaderSlot } from "../app/Shell";
import { formatCount } from "../components/formats";
import { Loading } from "../components/Page";
import { passes } from "../errors/place";
import { ReadNotice, ReadProblem } from "../errors/Reading";
import { useRead } from "../follow/useRead";
import {
  MAX_LIMIT,
  MAX_QUERY,
  readFilters,
  readSearch,
  searchBody,
  writeFilters,
  writeSearch,
  type Filters,
} from "./address";
import {
  askedOf,
  canShowMore,
  citation,
  clusterWords,
  footer,
  headline,
  hitMeta,
  hitTitle,
  passage,
  summaryWords,
  wordsOnly,
  type Hit,
  type Snippet,
} from "./results";
import styles from "./results.module.css";
import { SearchFilters } from "./SearchFilters";

/** The four numbers of "Waiting on you". */
function Waiting({ counts, operator }: { counts: Counts; operator: boolean }) {
  const items = [
    { count: counts.reports["awaiting_review"] ?? 0, one: "draft to review", many: "drafts to review" },
    {
      count: counts.reports["awaiting_figure_selection"] ?? 0,
      one: "figure selection",
      many: "figure selections",
    },
    { count: counts.unresolved_mentions, one: "unresolved mention", many: "unresolved mentions" },
    { count: counts.reports["failed"] ?? 0, one: "failed job", many: "failed jobs", failed: true },
  ];
  return (
    <nav aria-label="Waiting on an operator" className={styles.waiting}>
      <span className={styles.waitingLabel}>
        {operator ? "Waiting on you" : "Waiting on an operator"}
      </span>
      {items.map((item) => {
        const inside = (
          <>
            <span
              className={
                item.failed ? `${styles.waitingNumber} ${styles.failed}` : styles.waitingNumber
              }
            >
              {formatCount(item.count)}
            </span>{" "}
            {item.count === 1 ? item.one : item.many}
          </>
        );
        // The review queue is for operators: another key reads the
        // numbers and is given no link to a page it cannot open.
        return operator ? (
          <Link key={item.one} to="/review" className={styles.waitingItem}>
            {inside}
          </Link>
        ) : (
          <span key={item.one} className={styles.waitingItem}>
            {inside}
          </span>
        );
      })}
    </nav>
  );
}

/** What a link to a report carries in its history entry: the search it was
    opened from, for the report's "Back to results". */
type From = { results: string };

function Passage({ reportId, snippet, from }: { reportId: number; snippet: Snippet; from: From }) {
  const { kind, sub, mono } = passage(snippet);
  const cite = citation(reportId, snippet);
  return (
    <li className={styles.passage}>
      <span className={styles.kind}>
        <span>{kind}</span>
        <span className={styles.kindSub}>{sub}</span>
      </span>
      <span className={mono ? `${styles.text} ${styles.mono}` : styles.text}>{snippet.text}</span>
      {cite.length > 0 ? (
        <span className={styles.cite}>
          {cite.map((part, index) => (
            <Fragment key={part.to}>
              {index > 0 ? <span className={styles.citeDot}>{" · "}</span> : null}
              <Link to={part.to} state={from} className={styles.citeLink}>
                {part.label}
              </Link>
            </Fragment>
          ))}
        </span>
      ) : null}
    </li>
  );
}

function HitCard({ hit, from }: { hit: Hit; from: From }) {
  const cluster = clusterWords(hit);
  return (
    <article className={styles.hit}>
      <div className={styles.hitHead}>
        <Link to={`/reports/${hit.id}`} state={from} className={styles.hitTitle}>
          {hitTitle(hit)}
        </Link>
        <span className={styles.hitMeta}>{hitMeta(hit)}</span>
      </div>
      <div className={styles.hitLine}>
        {hit.actors.map((actor, index) => (
          <span key={`${index}-${actor}`} className={styles.actor}>
            {actor}
          </span>
        ))}
        {cluster !== null && hit.cluster_id !== null ? (
          <Link to={`/clusters/${hit.cluster_id}`} className={styles.cluster}>
            <span className={styles.clusterName}>{cluster}</span>
          </Link>
        ) : null}
        <span className={styles.summary}>{summaryWords(hit.summary)}</span>
      </div>
      {hit.snippets.length > 0 ? (
        <ul className={styles.passages}>
          {hit.snippets.map((snippet) => (
            <Passage
              key={`${snippet.kind}-${snippet.id}`}
              reportId={hit.id}
              snippet={snippet}
              from={from}
            />
          ))}
        </ul>
      ) : null}
    </article>
  );
}

export function SearchPage() {
  const [params, changeQuery] = useQuery();
  const session = useSession();
  const operator = useCan("operator");
  const mayAdd = useCan("submitter");

  const search = useMemo(() => readSearch(params), [params]);
  const body = useMemo(() => searchBody(search), [search]);
  // What is asked for: two addresses that make one request are one search.
  const asked = JSON.stringify(body);
  const about = askedOf(search);
  const address = params.toString();
  const from = useMemo<From>(
    () => ({ results: address === "" ? "/search" : `/search?${address}` }),
    [address],
  );

  // The text in the box is the page's until it is searched for; an
  // address that arrives from elsewhere (Back, a link) puts its own in.
  const [typed, setTyped] = useState({ of: search.query, text: search.query });
  // What was typed for another address is dropped, so that it does not
  // come back when that address does (Back, then Forward).
  if (typed.of !== search.query) setTyped({ of: search.query, text: search.query });
  const text = typed.of === search.query ? typed.text : search.query;

  const found = useRead((signal) => searchReports(body, signal), [asked]);
  const counts = useRead((signal) => getCounts(signal), []);
  const releases = useRead((signal) => listAttackVersions(signal), []);
  const release = releases.data?.find((one) => one.is_current)?.version ?? null;

  // The search that "Search again" was pressed for.
  const [again, setAgain] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const changeFilters = useCallback(
    (update: (before: Filters) => Filters) =>
      changeQuery((before) => writeFilters(update(readFilters(before)), before), {
        replace: true,
      }),
    [changeQuery],
  );

  const reload = found.reload;
  function submit(event: FormEvent) {
    event.preventDefault();
    const query = text.trim();
    setTyped({ of: query, text: query });
    // A new query starts from the service's own limit again.
    const next = { query, filters: search.filters, limit: null };
    changeQuery((before) => writeSearch({ ...next, filters: readFilters(before) }));
    // Without a key nothing can be searched: the key dialog is the way on.
    if (session.key === null) session.ask();
    // The same search asked for again is made again.
    else if (JSON.stringify(searchBody(next)) === asked) reload();
  }

  function showMore() {
    changeQuery((before) => {
      const next = new URLSearchParams(before);
      next.set("limit", String(MAX_LIMIT));
      return next;
    });
    // The button goes with the list it was under: the results' heading
    // takes the focus, so that the keyboard goes on from there.
    heading.current?.focus();
  }

  const add = mayAdd ? (
    <HeaderSlot>
      <Link to="/reports/new" className={styles.add}>
        Add report
      </Link>
    </HeaderSlot>
  ) : null;

  // The whole-page state: the numbers refused, or failing before there is
  // anything to show. Without a key nothing is read, and the key dialog is
  // the way on.
  const stuck =
    counts.error !== null &&
    counts.error.code !== "unauthenticated" &&
    (!passes(counts.error) || counts.data === undefined);
  if (stuck || counts.data === undefined) {
    return (
      <main className={styles.page}>
        {add}
        {session.key === null || counts.error?.code === "unauthenticated" ? null : stuck ? (
          <ReadProblem read={counts} name="After a search" />
        ) : (
          <Loading />
        )}
      </main>
    );
  }

  const ready = counts.data.reports["ready"] ?? 0;
  const result = found.data;
  // The search has nothing to show for itself: it was refused, or it
  // failed before its first answer.
  const problem =
    found.error !== null &&
    found.error.code !== "unauthenticated" &&
    (!passes(found.error) || result === undefined);
  // The notice is for a read that fails beside what is shown; a search
  // with a problem says so in its own place.
  const failing = [result !== undefined && !problem ? found : null, counts, releases].find(
    (read) => read !== null && read.error !== null,
  );
  const byWords = result !== undefined && wordsOnly(result, about);
  const line = result !== undefined ? footer(result, about) : "";

  return (
    <main className={styles.page}>
      {add}
      {failing ? <ReadNotice read={failing} roomy beside={failing !== found} /> : null}

      <div className={styles.search}>
        <label htmlFor="search-box" className={styles.searchLabel}>
          Search the text, behaviors, technical details and figures of {formatCount(ready)} ready{" "}
          {ready === 1 ? "report" : "reports"}
        </label>
        <form role="search" className={styles.searchRow} onSubmit={submit}>
          <input
            id="search-box"
            type="search"
            className={styles.searchInput}
            placeholder="process injection that avoids CreateRemoteThread"
            maxLength={MAX_QUERY}
            value={text}
            onChange={(event) => setTyped({ of: search.query, text: event.target.value })}
          />
          <button type="submit" className={styles.searchButton}>
            Search
          </button>
          <Link to="/reports" className={styles.clear}>
            Clear
          </Link>
        </form>
        <SearchFilters filters={search.filters} change={changeFilters} release={release} />
      </div>

      <Waiting counts={counts.data} operator={operator} />

      <section aria-label="Matching reports" className={styles.results} aria-busy={found.busy}>
        {problem ? (
          <ReadProblem read={found} name="After a search" />
        ) : (
          <>
            {byWords ? (
              <div role="status" className={styles.words}>
                <span className={styles.wordsText}>
                  <strong className={styles.wordsHead}>Matched by words only.</strong> The query could
                  not be matched by meaning, so these reports contain at least one of its words.
                  Reports that describe the same thing in other words may be missing.
                </span>
                <button
                  type="button"
                  className={styles.wordsAction}
                  aria-disabled={found.busy}
                  onClick={() => {
                    if (found.busy) return;
                    setAgain(asked);
                    reload();
                  }}
                >
                  Search again
                </button>
                {again === asked && !found.busy && found.error === null ? (
                  <span role="status" className={styles.wordsAgain}>
                    Searched again. Still matched by words only.
                  </span>
                ) : null}
              </div>
            ) : null}
            <div className={styles.head}>
              <h1 className={styles.headline} tabIndex={-1} ref={heading}>
                {result !== undefined
                  ? headline(result, about)
                  : session.key === null
                    ? "Not searched yet"
                    : "Searching…"}
              </h1>
              <span className={styles.headNote}>
                Filters apply to the report as a whole, so a matched passage may not meet every
                filter by itself.
              </span>
            </div>
            {result?.results.map((hit) => <HitCard key={hit.id} hit={hit} from={from} />)}
            {result !== undefined && result.results.length === 0 ? (
              <div className={styles.empty}>
                <strong className={styles.emptyHead}>No report meets these filters.</strong>
                <span className={styles.emptyText}>
                  A report has to meet every filter. Only reports that are ready are searched; a
                  report still being reviewed or enriched is not.
                </span>
                <Link to="/reports" className={styles.emptyLink}>
                  Clear the search and filters
                </Link>
              </div>
            ) : null}
            {line !== "" ? <p className={styles.footer}>{line}</p> : null}
            {result !== undefined && canShowMore(result, about) ? (
              <div className={styles.more}>
                <button type="button" className={styles.moreButton} onClick={showMore}>
                  Show up to 50
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>
    </main>
  );
}
