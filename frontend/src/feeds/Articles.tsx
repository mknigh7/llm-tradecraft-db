// "Articles and their reports" on a feed's page (the canvas's Feed
// artboard): every entry the feed has shown, newest first, with what
// became of it, and beside the list the article that is chosen: its
// report, why it was not judged, the model's verdict, and the two things
// an operator can do with an article that was left out or failed.
//
// The list is one request, `GET /feed-items?feed_id=&limit=`, and is an
// operator's. It is followed as a page with a list is (design 8.6): asked
// again every 5 seconds while an article shown is being judged, every 30
// otherwise. "Show 50 more" asks for the same list with a larger limit,
// never with an offset, so that an article arriving while the list is
// followed cannot shift it. "Make a report" is
// `POST /feed-items/{id}/submit` and "Judge again"
// `POST /feed-items/{id}/retriage`; the answer's article takes the place
// of the one with its ID, whichever is shown by then.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import {
  ApiError,
  listFeedItems,
  retriageFeedItem,
  submitFeedItem,
  type FeedItem,
  type FeedItemAction,
  type FeedItemList,
} from "../api/client";
import type { ChangeQuery } from "../app/address";
import { Button } from "../components/Button";
import { Chip, ReportStateChip } from "../components/Chip";
import { Loading } from "../components/Page";
import type { Placed } from "../errors/place";
import { placeWrite, ReadNotice } from "../errors/Reading";
import { useRead } from "../follow/useRead";
import { useReloadKept } from "../review/shared";
import { WriteBeside, WriteNotice } from "../write/write";
import styles from "./feed.module.css";
import { FilterChips } from "./parts";
import {
  actionNote,
  articlesLead,
  bare,
  groupLabel,
  groupOf,
  ITEM_FILTERS,
  itemChip,
  itemDates,
  itemDay,
  itemFailure,
  itemSub,
  ITEMS_PAGE,
  itemTitle,
  itemWhat,
  judgedWords,
  listed,
  noArticles,
  reportNote,
  settled,
  shownItem,
  verdictFacts,
  writeGroup,
  writeItem,
  type Group,
} from "./words";

/** The most articles one request may hold. */
const MOST = 200;

/** What an answer says of the articles' states: when it differs from the
    answer before, the feed's counts have changed too. */
const stateOf = (list: FeedItemList) =>
  `${list.total}|${list.items
    .map((item) => `${item.id}:${item.state}:${item.triaged_at ?? ""}:${item.report?.state ?? ""}`)
    .join(",")}`;

const WHAT = "The article was not changed.";

/** How an article's write stands: under way, or refused. */
type Held = { busy: boolean; problem: Placed | null };
const IDLE: Held = { busy: false, problem: null };

/** The writes of the articles, one for each article at a time. Each
    article has its own: a write of one is still under way when the
    article is come back to, whatever was written of another meanwhile,
    and its refusal is said under it. A refusal of an article that is no
    longer the one shown is handed to `tell`. Nothing is sent again. */
function useArticleWrites(
  shownId: number | null,
  reload: () => void,
  tell: (what: string, placed: Placed) => void,
): {
  of: (id: number) => Held;
  run: (
    id: number,
    send: (id: number) => Promise<FeedItemAction>,
    done: (answer: FeedItemAction, here: boolean) => void,
  ) => void;
} {
  const [held, setHeld] = useState<ReadonlyMap<number, Held>>(new Map());
  const sending = useRef(new Set<number>());
  const gone = useRef(false);
  const shown = useRef(shownId);
  const page = useRef({ reload, tell });
  useEffect(() => {
    shown.current = shownId;
    page.current = { reload, tell };
  });
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const put = useCallback((id: number, next: Held) => {
    setHeld((before) => {
      const map = new Map(before);
      if (next === IDLE) map.delete(id);
      else map.set(id, next);
      return map;
    });
  }, []);
  const run = useCallback<ReturnType<typeof useArticleWrites>["run"]>(
    (id, send, done) => {
      if (sending.current.has(id)) return;
      sending.current.add(id);
      put(id, { busy: true, problem: null });
      send(id).then(
        (answer) => {
          sending.current.delete(id);
          if (gone.current) return;
          put(id, IDLE);
          done(answer, shown.current === id);
        },
        (failure: unknown) => {
          sending.current.delete(id);
          if (gone.current) return;
          const error =
            failure instanceof ApiError
              ? failure
              : new ApiError(-1, "client_fault", "The page could not read the answer.");
          const placed = placeWrite(error, { from: "control", needs: "operator" });
          // The page is not what the service has: the list is read again.
          if (error.code === "conflict" || error.code === "not_found") page.current.reload();
          if (shown.current === id) put(id, { busy: false, problem: placed });
          else {
            put(id, IDLE);
            page.current.tell(WHAT, placed);
          }
        },
      );
    },
    [put],
  );
  const of = useCallback((id: number) => held.get(id) ?? IDLE, [held]);
  return { of, run };
}

function Article({
  item,
  write,
  onSend,
}: {
  item: FeedItem;
  /** How this article's write stands. */
  write: Held;
  onSend: (request: (id: number) => Promise<FeedItemAction>) => void;
}) {
  const chip = itemChip(item);
  const failure = itemFailure(item);
  const report = item.report;
  const send = onSend;
  return (
    <article aria-labelledby="feed-item" className={styles.article}>
      <div className={styles.part}>
        <div className={styles.articleHead}>
          <h3 id="feed-item" tabIndex={-1} className={styles.articleTitle}>
            {itemTitle(item)}
          </h3>
          <Chip tone={chip.tone} light>
            {chip.label}
          </Chip>
        </div>
        {/* Text, not a link: the address came from the feed. */}
        <div className={styles.articleLink}>
          item #{item.id} · {bare(item.link)}
        </div>
        <div className={styles.articleDates}>{itemDates(item)}</div>
        <p className={styles.what}>{itemWhat(item)}</p>
      </div>

      {report !== null ? (
        <section aria-labelledby="feed-item-report" className={`${styles.part} ${styles.report}`}>
          <h4 id="feed-item-report" className={styles.overline}>
            Report
          </h4>
          <div className={styles.reportLine}>
            <Link to={`/reports/${report.id}`} className={styles.reportTitle}>
              {report.title !== null && report.title.trim() !== ""
                ? report.title
                : `Report ${report.id}`}
            </Link>
            <ReportStateChip state={report.state} className={styles.small} />
          </div>
          <div className={styles.reportNote}>{reportNote(item)}</div>
          {item.state === "ingested" && report.state === "awaiting_review" ? (
            <div>
              <Link to={`/review/${report.id}/text`} className={styles.review}>
                Review the text
              </Link>
            </div>
          ) : null}
        </section>
      ) : null}

      {failure !== null ? (
        <section aria-labelledby="feed-item-failure" className={`${styles.part} ${styles.failure}`}>
          <h4 id="feed-item-failure" className={styles.overline}>
            {failure.head}
          </h4>
          {failure.code !== null ? (
            <div>
              <Chip tone="redJob" light className={styles.small}>
                {failure.code}
              </Chip>
            </div>
          ) : null}
          <p className={styles.failureText}>{failure.text}</p>
        </section>
      ) : null}

      {item.verdict !== null && item.state !== "triaging" ? (
        <section aria-labelledby="feed-item-verdict" className={`${styles.part} ${styles.verdict}`}>
          <h4 id="feed-item-verdict" className={styles.overline}>
            The model's verdict
          </h4>
          <dl className={styles.facts}>
            {verdictFacts(item).map((fact) => (
              <div key={fact.key} className={styles.fact}>
                <dt>{fact.key}</dt>
                <dd className={styles.mono}>{fact.value}</dd>
              </div>
            ))}
          </dl>
          <p className={styles.summary}>{item.verdict.summary}</p>
          <ul aria-label="Reasons" className={styles.reasons}>
            {item.verdict.reasons.map((reason, index) => (
              // A model's sentences: two may be the same.
              <li key={index}>{reason}</li>
            ))}
          </ul>
          <p className={styles.judged}>{judgedWords(item)}</p>
        </section>
      ) : null}

      <section aria-label="Actions" className={styles.actions}>
        <WriteNotice problem={write.problem} />
        {settled(item) ? (
          <div className={styles.buttons}>
            <Button
              variant="primary"
              aria-disabled={write.busy}
              onClick={() => send(submitFeedItem)}
            >
              Make a report
            </Button>
            <Button aria-disabled={write.busy} onClick={() => send(retriageFeedItem)}>
              Judge again
            </Button>
            <WriteBeside problem={write.problem} />
          </div>
        ) : null}
        <p className={styles.actionNote}>{actionNote(item)}</p>
      </section>
    </article>
  );
}

export function Articles({
  feedId,
  group,
  named,
  change,
  onChanged,
  tell,
}: {
  feedId: number;
  /** The group the address names, and the article. */
  group: Group | null;
  named: number | null;
  change: ChangeQuery;
  /** The articles are not as they were: the feed and its counts are read again. */
  onChanged: () => void;
  tell: (what: string, placed: Placed) => void;
}) {
  const [limit, setLimit] = useState(ITEMS_PAGE);
  const read = useRead(
    (signal) => listFeedItems({ feed_id: feedId, limit }, signal),
    [feedId, limit],
    {
      keep: true,
      poll: (data) => (data.items.some((item) => item.state === "triaging") ? "active" : "idle"),
    },
  );
  const reload = useReloadKept(read);
  // What the page's writes answered, over the list they were made on.
  const [answered, setAnswered] = useState<{
    base: FeedItemList | undefined;
    byId: Map<number, FeedItem>;
  }>({ base: undefined, byId: new Map() });
  const base = read.data;
  const title = useRef(false);
  // The list as it is on the page when an answer arrives: a read made
  // while a write was under way has taken the place of the one the
  // write was made on.
  const latest = useRef(base);
  useEffect(() => {
    latest.current = base;
  });

  // An answer that differs from the one before in what became of an
  // article: the counts above are read again.
  const state = base === undefined ? null : stateOf(base);
  const before = useRef<string | null>(null);
  useEffect(() => {
    if (state === null) return;
    if (before.current !== null && before.current !== state) onChanged();
    before.current = state;
  }, [state, onChanged]);

  const items = useMemo(() => {
    if (base === undefined) return [];
    const patches = answered.base === base ? answered.byId : null;
    return patches === null ? base.items : base.items.map((item) => patches.get(item.id) ?? item);
  }, [base, answered]);

  // An article the address names and the list does not hold: it may be
  // further down than was asked for, so more are asked for, up to the
  // most one request holds. One the whole list does not hold is not
  // shown under its name: the name goes.
  // `current`: the answer on the page is the one for the limit asked for.
  const current = base !== undefined && base.items.length === Math.min(limit, base.total);
  const held = named === null || items.some((item) => item.id === named);
  const more = base !== undefined && base.items.length < base.total && limit < MOST;
  // State that follows other state, set while rendering as React allows:
  // once for each answer, since the next answer is for the larger limit.
  if (current && !held && more) setLimit(Math.min(MOST, limit + ITEMS_PAGE));
  useEffect(() => {
    if (current && !held && !more) change((params) => writeItem(null, params), { replace: true });
  }, [current, held, more, change]);

  const onAnswer = useCallback(
    (answer: FeedItemAction, here: boolean) => {
      setAnswered((old) => {
        const now = latest.current;
        const byId = new Map(old.base === now ? old.byId : []);
        byId.set(answer.item.id, answer.item);
        return { base: now, byId };
      });
      if (here) {
        // The write moved the article out of its group: it stays shown.
        title.current = true;
        change((params) => writeItem(answer.item.id, writeGroup(null, params)), { replace: true });
      }
      // The list is read again; when its answer differs, the feed and its
      // counts are read again too (above).
      reload();
    },
    [change, reload],
  );

  const rows = listed(items, group);
  // The article the address names is being asked for further down the
  // list: until it is there, no other article stands in for it, whose
  // buttons would write to that other one.
  const seeking = named !== null && !held && (more || !current);
  const shown = seeking ? null : shownItem(rows, named);
  const writes = useArticleWrites(shown?.id ?? null, reload, tell);
  // The buttons that were pressed are gone: the focus goes to the article.
  useLayoutEffect(() => {
    if (!title.current) return;
    title.current = false;
    document.getElementById("feed-item")?.focus();
  });

  return (
    <section aria-labelledby="feed-articles" className={styles.articles}>
      <div>
        <h2 id="feed-articles" className={styles.heading}>
          Articles and their reports
        </h2>
        <p className={styles.articlesLead}>
          {articlesLead(items.length, base?.total ?? 0)}
        </p>
      </div>
      <ReadNotice read={read} beside />
      {base === undefined ? (
        read.error === null ? (
          <Loading what="Loading the articles…" />
        ) : null
      ) : (
        <>
          <FilterChips<Group>
            label="What became of the article"
            chosen={group}
            filters={ITEM_FILTERS.map((filter) => ({
              key: filter,
              label: groupLabel(filter),
              count:
                filter === null
                  ? items.length
                  : items.filter((item) => groupOf(item) === filter).length,
            }))}
            onPick={(next) => change((params) => writeGroup(next, params))}
          />
          <div className={styles.columns}>
            <div className={styles.listColumn}>
              <div className={styles.rows}>
                {rows.map((item) => {
                  const chip = itemChip(item);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={styles.rowButton}
                      aria-pressed={shown !== null && item.id === shown.id}
                      onClick={() =>
                        change((params) => writeItem(item.id, params), { replace: true })
                      }
                    >
                      <span className={styles.rowText}>
                        <span className={styles.rowTitle}>{itemTitle(item)}</span>
                        <span className={styles.rowSub}>{itemSub(item)}</span>
                      </span>
                      <span className={styles.rowEnd}>
                        <Chip tone={chip.tone} light className={styles.small}>
                          {chip.label}
                        </Chip>
                        <span className={styles.rowDay}>{itemDay(item)}</span>
                      </span>
                    </button>
                  );
                })}
                {rows.length === 0 ? (
                  <p className={styles.noRows}>{noArticles(items.length)}</p>
                ) : null}
              </div>
              {items.length < base.total && limit < MOST ? (
                <Button
                  aria-disabled={read.busy}
                  onClick={() => setLimit((now) => Math.min(MOST, now + ITEMS_PAGE))}
                >
                  Show {ITEMS_PAGE} more
                </Button>
              ) : null}
              {items.length < base.total && limit >= MOST ? (
                <p className={styles.most}>The newest {MOST} are the most this page lists.</p>
              ) : null}
            </div>
            {seeking ? (
              <div className={styles.seeking}>
                <Loading what="Loading the article…" />
              </div>
            ) : null}
            {shown !== null ? (
              <Article
                key={shown.id}
                item={shown}
                write={writes.of(shown.id)}
                onSend={(request) => writes.run(shown.id, request, onAnswer)}
              />
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}
