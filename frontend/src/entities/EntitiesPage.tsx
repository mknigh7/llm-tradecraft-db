// Entities (the canvas's Entities artboard): the canonical actors, tools
// and malware families that report names resolve to, by kind, with a
// search by name or alias, and beside the list the entity shown.
// Addresses `entities` and `entities/{kind}/{id}`; open to every role,
// "Add alias" and "Edit" to operators.
//
// The two addresses are one component, so that the list stays as it is
// while its rows are opened. `kind` in the address of the list is the
// kind listed (left out: actors); an entity's kind is in its path. `q`
// is the text searched for. The list's address leads on to its first
// entity's, as the artboard shows the first: an entity that is shown is
// always the one its address names, so that another kind, another
// search and Back are all a change of path, which the page asks about
// when text typed on it would be lost. A list with nothing in it stays
// at its own address.
//
// The page reads `GET /counts` for the names that wait, and `GET
// /entities` once for each kind without a search: they are the lists,
// and how many each kind has (no answer of the service says that). A
// search is one more `GET /entities`, made again when the text or the
// kind changes; the request before it is given up, so an earlier
// search never shows under a later one. The page does not poll.
import { useCallback, useEffect, useMemo, useState, type FormEvent, useRef } from "react";
import { flushSync } from "react-dom";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { getCounts, listEntities, type EntityListed } from "../api/client";
import { useCan } from "../app/session";
import { Button } from "../components/Button";
import { Loading, Page } from "../components/Page";
import { UnsavedWarning } from "../components/UnsavedWarning";
import { ReadNotice, ReadProblem, usePlaced } from "../errors/Reading";
import { useRead } from "../follow/useRead";
import { rowId } from "../report/address";
import { InPlace } from "../report/InPlace";
import { useReloadKept } from "../review/shared";
import styles from "./entities.module.css";
import { Entity, NoEntity } from "./Entity";
import {
  alsoLine,
  byName,
  CREATED,
  emptyWords,
  entityAddress,
  FULL,
  isKind,
  kindCount,
  kindPlural,
  KINDS,
  LIST_LIMIT,
  listAddress,
  listLabel,
  MAX_QUERY,
  readKind,
  readSearch,
  readSource,
  reportsCount,
  rowMark,
  sourceLabel,
  sourceQuery,
  SOURCES,
  waiting,
  type EntityKind,
  type SourceFilter,
} from "./words";

/** The three lists of one source: an answer says whose it is, since the
    lists of the source before stay until it has come. */
type Lists = { of: SourceFilter; kinds: Record<EntityKind, EntityListed[]> };

/** What the page says of an entity it deleted, carried to the list's address. */
type Told = { deletedEntity?: string } | null;

function Rows({
  rows,
  kind,
  q,
  source,
  shown,
}: {
  rows: EntityListed[];
  kind: EntityKind;
  q: string;
  source: SourceFilter;
  shown: number | null;
}) {
  return (
    <>
      {rows.map((row) => {
        const also = alsoLine(row);
        return (
          <Link
            key={row.id}
            to={entityAddress(kind, row.id, q, source)}
            className={styles.row}
            aria-current={row.id === shown ? "true" : undefined}
          >
            <span className={styles.rowNames}>
              <span className={styles.rowName}>{row.name}</span>
              {also !== "" ? <span className={styles.rowAlso}>{also}</span> : null}
            </span>
            <span className={styles.rowMarks}>
              <span className={styles.rowMark}>{rowMark(row)}</span>
              <span>{reportsCount(row.reports)}</span>
            </span>
          </Link>
        );
      })}
      {rows.length === 0 ? <p className={styles.empty}>{emptyWords(kind, q, source)}</p> : null}
    </>
  );
}

export function EntitiesPage() {
  const route = useParams();
  const navigate = useNavigate();
  const operator = useCan("operator");
  // The router's own parameters, and not `useQuery`'s: the page changes
  // its address through the router alone, a path and its parameters at
  // once, and the list's first entity is worked out from both. They must
  // be of one moment.
  const [params] = useSearchParams();
  // An entity's address: its kind and its number.
  const addressed = isKind(route["kind"]) ? route["kind"] : null;
  const addressedId = addressed !== null ? rowId(route["id"] ?? "") : null;
  const kind = addressed ?? readKind(params);
  const q = useMemo(() => readSearch(params), [params]);
  const source = useMemo(() => readSource(params), [params]);
  const location = useLocation();

  const counts = useRead((signal) => getCounts(signal), []);
  const reloadCounts = useReloadKept(counts);
  const lists = useRead<Lists>(
    (signal) =>
      Promise.all(
        KINDS.map((one) =>
          listEntities({ kind: one, limit: LIST_LIMIT, ...sourceQuery(source) }, signal),
        ),
      ).then((answers) => {
        const kinds = {} as Lists["kinds"];
        KINDS.forEach((one, index) => (kinds[one] = answers[index]!));
        return { of: source, kinds };
      }),
    [source],
    // The lists of the source before stay, out of use, until these come:
    // the controls keep their places.
    { keep: true },
  );
  const reloadLists = useReloadKept(lists);
  const searching = q !== "";
  const found = useRead(
    (signal) => listEntities({ kind, q, limit: LIST_LIMIT, ...sourceQuery(source) }, signal),
    [kind, q, source],
    { enabled: searching },
  );
  const again = useReloadKept(found);
  // The entities deleted here: a list read before says nothing of that.
  const [gone, setGone] = useState<ReadonlySet<number>>(new Set());

  // What is typed in the search field; the address's text when that
  // changes (a search made, Back).
  const [draft, setDraft] = useState({ of: q, text: q });
  if (draft.of !== q) setDraft({ of: q, text: q });

  // To a kind's list, with the search and the source: a step Back undoes.
  const go = useCallback(
    (nextKind: EntityKind, text: string, nextSource: SourceFilter) =>
      void navigate(listAddress(nextKind, text, nextSource)),
    [navigate],
  );

  function find(event: FormEvent) {
    event.preventDefault();
    const text = draft.text.trim();
    // The same search again is asked again.
    if (text === q && searching) again();
    go(kind, text, source);
  }

  // Text typed on the page that would be lost, by its place.
  const [unsavedText, setUnsavedText] = useState<readonly string[]>([]);
  const unsaved = useCallback((name: string, when: boolean) => {
    setUnsavedText((before) => {
      const without = before.filter((one) => one !== name);
      return when ? [...without, name] : without.length === before.length ? before : without;
    });
  }, []);
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  // The list shown: a search's result, or the kind's whole list; null
  // while it is not read.
  const all = lists.data;
  // The lists read are of the source asked for.
  const fresh = all !== undefined && all.of === source;
  const rows = useMemo(() => {
    if (all === undefined || !fresh) return null;
    const listed = searching ? found.data : all.kinds[kind];
    return listed === undefined ? null : byName(listed.filter((row) => !gone.has(row.id)));
  }, [all, fresh, searching, found.data, kind, gone]);
  // The entity shown: the address's, or the first of the list, whose
  // address then takes the list's place. Not while text typed on the
  // page would be asked about.
  const firstId = rows?.[0]?.id ?? null;
  const shown = addressed !== null ? addressedId : firstId;
  const onward =
    addressed === null && firstId !== null && unsavedText.length === 0
      ? entityAddress(kind, firstId, q, source)
      : null;
  useEffect(() => {
    // What the page says of a deletion goes on with the address.
    if (onward !== null) void navigate(onward, { replace: true, state: location.state });
  }, [onward, navigate, location.state]);

  // An entity was deleted: the lists are read again, and the names that
  // wait, since its names may wait now. While it is still the entity
  // shown, the list's address is the page's, with what is said of the
  // deletion; text typed for it is no one's to save any more. An answer
  // that comes after the operator went on to another entity leaves that
  // one shown, and is said above it.
  // As they are now: the answer of a deletion may come to a press made
  // under another address.
  const now = useRef({ shown, key: location.key });
  useEffect(() => {
    now.current = { shown, key: location.key };
  });
  const [toldHere, setToldHere] = useState<{ at: string; said: string } | null>(null);
  // Whether Entities was left: an answer that comes then changes nothing
  // of the page the operator went to.
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);
  const onDeleted = useCallback(
    (id: number, said: string) => {
      if (left.current) return;
      setGone((before) => new Set(before).add(id));
      reloadLists();
      reloadCounts();
      if (searching) again();
      if (now.current.shown !== id) {
        setToldHere({ at: now.current.key, said });
        return;
      }
      flushSync(() => setUnsavedText([]));
      void navigate(listAddress(kind, q, source), {
        replace: true,
        state: { deletedEntity: said } satisfies Told,
      });
    },
    [reloadLists, reloadCounts, searching, again, navigate, kind, q, source],
  );

  const placed = usePlaced(lists, { name: "Entities" });
  if (placed?.place === "page") {
    return (
      <Page>
        <ReadProblem read={lists} name="Entities" />
      </Page>
    );
  }
  // Nothing read yet; under the key dialog the page has nothing to say.
  if (all === undefined) return <Page>{placed?.place === "key" ? null : <Loading />}</Page>;

  // What is said of a deletion: with the address it led to, or, when the
  // operator had gone on, until the address changes again.
  // The newer one first: an address gone back to may carry an older one.
  const told =
    (toldHere !== null && toldHere.at === location.key ? toldHere.said : null) ??
    (location.state as Told)?.deletedEntity ??
    null;
  const full = rows !== null && rows.length >= LIST_LIMIT;
  const notice = counts.data !== undefined ? waiting(counts.data.unresolved_mentions) : null;
  return (
    <Page>
      <UnsavedWarning when={unsavedText.length > 0} />
      <ReadNotice read={lists} />
      {counts.data === undefined ? <ReadNotice read={counts} beside /> : <ReadNotice read={counts} />}
      {found.data !== undefined ? <ReadNotice read={found} /> : null}
      <div ref={setSlot} className={styles.slot} data-notices />

      <section aria-label="Entities">
        <h1 className={styles.title}>Entities</h1>
        <p className={styles.lead}>
          The canonical actors, tools and malware families that report names resolve to. Each one
          keeps every name it is known by, so a search for one alias finds them all.
        </p>
      </section>

      {told !== null ? (
        <div role="status" className={styles.deleted}>
          {told}
        </div>
      ) : null}

      {notice !== null ? (
        <div role="status" className={styles.waiting}>
          <div className={styles.waitingText}>
            <strong className={styles.waitingHead}>{notice.head}</strong> {notice.text}
          </div>
          {operator ? (
            <Link to="/review" className={styles.toQueue}>
              Resolve in the review queue
            </Link>
          ) : null}
        </div>
      ) : null}

      <div className={styles.controls}>
        <div role="group" aria-label="Kind" className={styles.kinds}>
          {KINDS.map((one) => (
            <button
              key={one}
              type="button"
              className={styles.kind}
              aria-pressed={one === kind}
              onClick={() => go(one, q, source)}
            >
              {kindPlural(one)}
              {/* How many of the source chosen; none while they are read. */}
              {fresh ? (
                <span className={styles.kindCount}>
                  {kindCount(all.kinds[one].filter((row) => !gone.has(row.id)).length)}
                </span>
              ) : null}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Source" className={styles.sources} aria-busy={!fresh}>
          <span className={styles.sourcesLabel}>Source</span>
          {SOURCES.map((one) => (
            <button
              key={one}
              type="button"
              className={styles.source}
              aria-pressed={one === source}
              onClick={() => go(kind, q, one)}
            >
              {sourceLabel(one)}
            </button>
          ))}
        </div>
        <form className={styles.search} onSubmit={find} noValidate>
          <input
            type="search"
            aria-label="Find by name or alias"
            placeholder="Find by name or alias"
            className={styles.searchInput}
            maxLength={MAX_QUERY}
            value={draft.text}
            onChange={(event) => setDraft({ of: q, text: event.target.value })}
          />
          <Button type="submit">Find</Button>
        </form>
      </div>

      <div className={styles.columns}>
        <section aria-labelledby="en-list" className={styles.list}>
          <h2 id="en-list" className={styles.label}>
            {listLabel(kind, q)}
          </h2>
          <div className={styles.rows}>
            {rows !== null ? (
              <Rows rows={rows} kind={kind} q={q} source={source} shown={shown} />
            ) : (
              <div className={styles.inList}>
                {fresh ? (
                  <InPlace read={found} what="the entities">
                    {() => null}
                  </InPlace>
                ) : (
                  <InPlace read={lists} what="the entities">
                    {() => null}
                  </InPlace>
                )}
              </div>
            )}
          </div>
          {full ? <p className={styles.note}>{FULL}</p> : null}
          <p className={styles.note}>{CREATED}</p>
        </section>

        {addressed !== null && addressedId === null ? (
          <NoEntity kind={addressed} text={`No ${addressed} has that number.`} />
        ) : shown !== null ? (
          <Entity
            key={`${kind}/${shown}`}
            kind={kind}
            id={shown}
            slot={slot}
            unsaved={unsaved}
            onDeleted={onDeleted}
          />
        ) : null}
      </div>
    </Page>
  );
}
