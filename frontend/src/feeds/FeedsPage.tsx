// Feeds (the canvas's Feeds artboard; design 6.12): the feeds that are
// read for articles, what each brought in over the last four or thirteen
// weeks, how its reading stands, and the switch that enables it.
// Address `feeds`; open to every role, the switch and "Add feed" to
// operators.
//
// The page reads `GET /feeds` and `GET /feeds/stats?weeks=13` together,
// once, when the tab is seen again and after its own write; it does not
// poll (design 8.6). The filter, the period and the order are in the
// address and ask for nothing: the four weeks are the last four of the
// thirteen. A switch is `PATCH /feeds/{id}`; of its answer only what was
// switched, and when the feed is due, is taken into the row.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import {
  feedStats,
  listFeeds,
  updateFeed,
  type Feed,
  type FeedList,
  type FeedStats,
} from "../api/client";
import { useQuery } from "../app/address";
import { useCan } from "../app/session";
import { LinkButton } from "../components/Button";
import { Chip } from "../components/Chip";
import { formatCount } from "../components/formats";
import { Loading, Page } from "../components/Page";
import { ReadNotice, ReadProblem, usePlaced } from "../errors/Reading";
import { useRead } from "../follow/useRead";
import { useReloadKept } from "../review/shared";
import { useWriter, WriteBeside, WriteNotice } from "../write/write";
import styles from "./feeds.module.css";
import { FilterChips, IntakeNotice, PeriodControl, Swatch, Switch, Told } from "./parts";
import {
  barOf,
  barWords,
  COLUMNS,
  deletedWords,
  FILTERS,
  INTAKE_OFF_NUMBERS,
  lastArticle,
  listLabel,
  noRows,
  ordered,
  perWeekWords,
  rateWords,
  readDeleted,
  readingOf,
  readPeriod,
  readShow,
  readSort,
  rowsOf,
  showLabel,
  shows,
  sortDirection,
  splitWords,
  switchedWords,
  totalsWords,
  WEEKS,
  writePeriod,
  writeShow,
  writeSort,
  type Period,
  type Row,
  type Show,
  type Sort,
} from "./words";

type Data = { list: FeedList; stats: FeedStats };
/** What a switch's answer says of a feed: what was switched, and when it is due. */
type Switched = Pick<Feed, "id" | "name" | "enabled" | "next_poll_at">;

/** A row's bar of reports: as long as its reports beside the most, its
    two kinds in their colours. Its measures are attributes, not styles. */
function ReportsBar({ bar, title }: { bar: { width: number; auto: number }; title: string }) {
  // Of the bar itself, how much is the first colour.
  const auto = bar.auto;
  const both = auto > 0 && auto < 100;
  return (
    <svg className={styles.bar} width="100%" height="12" role="img" aria-label={title}>
      <title>{title}</title>
      <svg width={`${Math.max(4, Math.min(100, bar.width))}%`} height="12" aria-hidden="true">
        {/* The whole bar, rounded, in its last colour; the first colour
            is square and covers the rounding at the left. */}
        <rect
          className={auto >= 100 ? styles.auto : styles.review}
          width="100%"
          height="12"
          rx="4"
        />
        <rect
          className={auto > 0 ? styles.auto : styles.review}
          width={`${both ? auto : 50}%`}
          height="12"
        />
        {both ? <rect className={styles.gap} x={`${auto}%`} width="2" height="12" /> : null}
      </svg>
    </svg>
  );
}

function FeedRow({
  row,
  intake,
  period,
  most,
  operator,
  busy,
  refused,
  onSwitch,
}: {
  row: Row;
  intake: FeedList["intake"];
  period: Period;
  most: number;
  operator: boolean;
  busy: boolean;
  /** What the service said to this row's switch, or null. */
  refused: string | null;
  onSwitch: (feed: Feed, to: boolean) => void;
}) {
  const { feed, counts } = row;
  const reading = readingOf(feed, intake);
  const bar = barOf(counts, most);
  return (
    <div role="row" className={styles.row}>
      <div role="cell" className={styles.feed}>
        <Link
          to={`/feeds/${feed.id}`}
          className={feed.enabled ? styles.name : `${styles.name} ${styles.off}`}
        >
          {feed.name}
        </Link>
        <div className={styles.about}>
          <span className={styles.kind}>{feed.kind}</span>
          <span className={styles.host}>{feed.host}</span>
        </div>
      </div>
      <div role="cell" className={styles.number}>
        {formatCount(counts.articles)}
      </div>
      <div role="cell" className={styles.reports}>
        <div className={styles.made}>
          <span className={styles.count}>{formatCount(counts.reports)}</span>
          <div className={styles.track}>
            {bar !== null ? <ReportsBar bar={bar} title={barWords(counts)} /> : null}
          </div>
        </div>
        <div className={styles.split}>{splitWords(feed, counts)}</div>
      </div>
      <div role="cell" className={styles.number}>
        {rateWords(counts)}
      </div>
      <div role="cell" className={styles.number}>
        {perWeekWords(counts, period)}
      </div>
      <div role="cell" className={styles.last}>
        {lastArticle(feed)}
      </div>
      <div role="cell" className={styles.reading}>
        <Chip tone={reading.tone} light className={styles.chip}>
          {reading.chip}
        </Chip>
        <span className={styles.note}>{reading.note}</span>
      </div>
      <div role="cell" className={styles.enabled}>
        {operator ? (
          <Switch
            checked={feed.enabled}
            busy={busy}
            label={`Read ${feed.name}`}
            onChange={(to) => onSwitch(feed, to)}
          >
            {feed.enabled ? "On" : "Off"}
          </Switch>
        ) : (
          <span className={styles.word}>{feed.enabled ? "On" : "Off"}</span>
        )}
        {refused !== null ? <WriteBeside problem={{ place: "control", text: refused }} /> : null}
      </div>
    </div>
  );
}

export function FeedsPage() {
  const operator = useCan("operator");
  const location = useLocation();
  const [params, change] = useQuery();
  const show = useMemo(() => readShow(params), [params]);
  const period = useMemo(() => readPeriod(params), [params]);
  const sort = useMemo(() => readSort(params), [params]);
  const read = useRead<Data>(
    (signal) =>
      Promise.all([listFeeds(signal), feedStats({ weeks: WEEKS }, signal)]).then(
        ([list, stats]) => ({ list, stats }),
      ),
    [],
  );
  const reload = useReloadKept(read);
  // What switches answered, over the list they were made on: on the page
  // at once, and until the list is read again.
  const [answered, setAnswered] = useState<{ base: Data | undefined; byId: Map<number, Switched> }>(
    { base: undefined, byId: new Map() },
  );
  // The switch last pressed: its notice, or its refusal beside its row.
  const [last, setLast] = useState<{ id: number; told: Switched | null } | null>(null);
  // The list as it is on the page when an answer arrives: a read made
  // while a switch was under way has taken the place of the one the
  // switch was pressed on.
  const latest = useRef(read.data);
  useEffect(() => {
    latest.current = read.data;
  });
  const write = useWriter({ what: "The feed was not changed.", may: operator, stale: reload });

  const onSwitch = useCallback(
    (feed: Feed, to: boolean) => {
      setLast({ id: feed.id, told: null });
      write.run(() => updateFeed(feed.id, { enabled: to }), {
        origin: { from: "control", needs: "operator" },
        done: (answer) => {
          const told: Switched = {
            id: answer.id,
            name: answer.name,
            enabled: answer.enabled,
            next_poll_at: answer.next_poll_at,
          };
          setAnswered((before) => {
            const base = latest.current;
            const byId = new Map(before.base === base ? before.byId : []);
            byId.set(told.id, told);
            return { base, byId };
          });
          setLast({ id: told.id, told });
          reload();
        },
      });
    },
    [write, reload],
  );

  const placed = usePlaced(read, { name: "Feeds" });
  if (placed?.place === "page") {
    return (
      <Page>
        <ReadProblem read={read} name="Feeds" />
      </Page>
    );
  }
  // Nothing read yet; under the key dialog the page has nothing to say.
  if (read.data === undefined) return <Page>{placed?.place === "key" ? null : <Loading />}</Page>;

  const { list, stats } = read.data;
  const patches = answered.base === read.data ? answered.byId : new Map<number, Switched>();
  const feeds = list.feeds.map((feed) => {
    const patch = patches.get(feed.id);
    return patch === undefined
      ? feed
      : { ...feed, enabled: patch.enabled, next_poll_at: patch.next_poll_at };
  });
  const all = rowsOf(feeds, stats, period);
  const shown = ordered(
    all.filter((row) => shows(row.feed, show)),
    sort,
  );
  const most = Math.max(1, ...all.map((row) => row.counts.reports));
  const deleted = readDeleted(location.state);
  const refused =
    write.problem?.place === "control" || write.problem?.place === "fields"
      ? (write.problem.place === "control" ? write.problem.text : write.problem.beside)
      : null;
  const pick = (to: URLSearchParams | ((before: URLSearchParams) => URLSearchParams)) =>
    change(typeof to === "function" ? to : () => to);

  return (
    <Page>
      <ReadNotice read={read} />
      <WriteNotice problem={write.problem} />
      <section aria-label="Feeds" className={styles.top}>
        <div className={styles.intro}>
          <h1 className={styles.title}>Feeds</h1>
          <p className={styles.lead}>
            The RSS and Atom feeds that are read for new articles. A model judges each article
            against the scope, and an article in scope becomes a report: confirmed automatically, or
            sent to the review queue. The report rate is the share of a feed's articles that became
            a report.
          </p>
        </div>
        {operator ? (
          <LinkButton variant="primary" to="/feeds/new" className={styles.add}>
            Add feed
          </LinkButton>
        ) : null}
      </section>

      {list.intake.feeds_enabled ? null : <IntakeNotice>{INTAKE_OFF_NUMBERS}</IntakeNotice>}

      <div className={styles.controls}>
        <FilterChips<Show>
          label="Show"
          chosen={show}
          filters={FILTERS.map((filter) => ({
            key: filter,
            label: showLabel(filter),
            count: feeds.filter((feed) => shows(feed, filter)).length,
          }))}
          onPick={(next) => pick((before) => writeShow(next, before))}
        />
        <PeriodControl
          period={period}
          onPick={(next) => pick((before) => writePeriod(next, before))}
        />
      </div>

      {deleted !== null ? (
        <Told>
          <strong className={styles.toldHead}>Feed deleted.</strong> {deletedWords(deleted)}
        </Told>
      ) : null}
      {last?.told != null ? <Told>{switchedWords(last.told, list.intake)}</Told> : null}

      <section aria-labelledby="feeds-list" className={styles.list}>
        <div className={styles.listHead}>
          <h2 id="feeds-list" className={styles.label}>
            {listLabel(show, period)}
          </h2>
          <div aria-label="Colours of the reports bar" className={styles.legend}>
            <Swatch series="auto">confirmed automatically</Swatch>
            <Swatch series="review">sent to review</Swatch>
          </div>
        </div>

        {/* A box that scrolls is a Tab stop of its own in Firefox; the
            links and switches inside it are the stops. */}
        <div className={styles.panel} tabIndex={-1}>
          <div role="table" aria-label="Feeds and what they brought in" className={styles.table}>
            <div role="row" className={styles.head}>
              {COLUMNS.map((column) => (
                <div
                  key={column.label}
                  role="columnheader"
                  aria-sort={
                    column.sort === null
                      ? undefined
                      : column.sort === sort
                        ? sortDirection(sort)
                        : "none"
                  }
                  className={styles.column}
                >
                  {column.sort === null ? (
                    <span className={styles.plain}>{column.label}</span>
                  ) : (
                    <button
                      type="button"
                      className={
                        column.sort === sort ? `${styles.sort} ${styles.sorted}` : styles.sort
                      }
                      onClick={() => {
                        const by = column.sort as Sort;
                        pick((before) => writeSort(by, before));
                      }}
                    >
                      {column.label}
                      <span aria-hidden="true" className={styles.mark}>
                        {column.sort === sort ? (sort === "name" ? "↑" : "↓") : ""}
                      </span>
                    </button>
                  )}
                </div>
              ))}
            </div>
            {shown.map((row) => (
              <FeedRow
                key={row.feed.id}
                row={row}
                intake={list.intake}
                period={period}
                most={most}
                operator={operator}
                busy={write.busy}
                refused={last?.id === row.feed.id ? refused : null}
                onSwitch={onSwitch}
              />
            ))}
            {shown.length === 0 ? <p className={styles.empty}>{noRows(show, feeds.length)}</p> : null}
          </div>
        </div>

        <p className={styles.foot}>
          {totalsWords(all, period)} Counted by the day an article was found. An article that two
          feeds show is counted for the feed that showed it first. A disabled feed is not read; its
          articles and reports stay. Times are UTC.
        </p>
      </section>
    </Page>
  );
}
