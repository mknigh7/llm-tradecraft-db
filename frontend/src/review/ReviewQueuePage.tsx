// The review queue (the canvas's ReviewQueue artboard). Address `review`,
// with `show` for the filter chip chosen; for operator keys.
//
// The page reads, each followed as a page with a list (design 8.6):
// `GET /counts` for the numbers; `GET /reports` once for each of the
// three states it lists (awaiting review, awaiting figure selection,
// failed); and `GET /mentions?status=unresolved` for the names. It
// writes `POST /mentions/{id}/resolve` (NameRow.tsx) and
// `POST /jobs/{id}/retry`, each once for a press and never again.
//
// Everything is read whatever the filter shows, so that a change of the
// filter asks for nothing and cuts no wait short; and a section the
// filter hides stays as it is, with the form that is open in it.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import {
  ApiError,
  getCounts,
  getReport,
  listMentions,
  listReports,
  retryJob,
  type Job,
  type QueuedMention,
  type ReportRow,
} from "../api/client";
import { useQuery } from "../app/address";
import { useCan, useSession } from "../app/session";
import { formatCount } from "../components/formats";
import { Loading, PageTitle } from "../components/Page";
import { Cannot, Overline } from "../components/parts";
import { UnsavedWarning } from "../components/UnsavedWarning";
import { passes, type Placed } from "../errors/place";
import { Beside, Notice, ReadNotice, ReadProblem } from "../errors/Reading";
import { underWay } from "../follow/schedule";
import { useNow, useRead, type Read } from "../follow/useRead";
import { besideOf, useWriter } from "../write/write";
import { InPlace } from "../report/InPlace";
import { NameRow, type Decided } from "./NameRow";
import {
  countFor,
  DECIDED_NOTE,
  NAMES_NOTE,
  failedAgo,
  failedWords,
  leadWords,
  moreWords,
  NAMES_STEP,
  oldestFirst,
  QUEUE_LIMIT,
  QUEUE_STATES,
  readShow,
  reportMeta,
  reportTitle,
  retryable,
  showLabel,
  shows,
  SHOWS,
  waitWords,
  writeShow,
  type Show,
} from "./queue";
import { useReloadKept } from "./shared";
import styles from "./queue.module.css";

/** A report that was retried here, as its row was, with the job the
    service queued. */
type Retried = { row: ReportRow; job: Job | null };

/** What the lists' read answers: the three lists, and where each report
    retried on this page stands now (null when it is gone). */
type Lists = {
  drafts: ReportRow[];
  figures: ReportRow[];
  failed: ReportRow[];
  followed: Record<number, ReportRow | null>;
};

/** A failed report's row: what stopped, when, "Retry" and "Open job". */
function FailedRow({
  report,
  listed,
  retried,
  may,
  now,
  onRetried,
  onStale,
  onNotice,
}: {
  report: ReportRow;
  /** The service still lists the report as failed. */
  listed: boolean;
  /** The job a retry on this page queued, or null. */
  retried: Job | null;
  may: boolean;
  now: number;
  onRetried: (report: ReportRow, job: Job) => void;
  onStale: (report: ReportRow) => void;
  onNotice: (place: string, problem: Placed | null) => void;
}) {
  const write = useWriter({
    what: "The job was not retried.",
    may,
    stale: () => onStale(report),
  });
  const failing = write.problem?.place === "notice" ? write.problem : null;
  useEffect(() => {
    const place = `failed-${report.id}`;
    onNotice(place, failing);
    return () => onNotice(place, null);
  }, [failing, onNotice, report.id]);

  const job = report.latest_job;
  const words = failedWords(job);
  const shownJob = retried?.id ?? job?.id ?? null;
  return (
    <div className={styles.failed}>
      <div className={styles.text}>
        <div className={styles.title}>{reportTitle(report)}</div>
        <div className={styles.error}>{words.said}</div>
        <div className={styles.meta}>{words.note}</div>
      </div>
      <span className={styles.wait}>{failedAgo(report, now)}</span>
      <div className={styles.choices}>
        <div className={styles.actions}>
          {retried !== null ? (
            <span role="status" className={styles.queued}>
              Queued again as job #{retried.id}
            </span>
          ) : may && listed && job !== null && retryable(job) ? (
            <button
              type="button"
              className={styles.retry}
              aria-disabled={write.busy}
              onClick={() =>
                write.run(() => retryJob(job.id), {
                  origin: { from: "control", needs: "operator" },
                  done: (queued) => onRetried(report, queued),
                })
              }
            >
              Retry
            </button>
          ) : null}
          {shownJob !== null ? (
            <Link to={`/jobs?job=${shownJob}`} className={styles.job}>
              Open job
            </Link>
          ) : null}
        </div>
        {besideOf(write.problem) !== null ? (
          <div className={styles.said}>
            <Beside>{besideOf(write.problem)}</Beside>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** A report that waits for its text or its figures. */
function WaitingRow({
  report,
  to,
  label,
  now,
}: {
  report: ReportRow;
  to: string;
  label: string;
  now: number;
}) {
  const meta = reportMeta(report);
  return (
    <div className={styles.row}>
      <div className={styles.text}>
        <div className={styles.title}>{reportTitle(report)}</div>
        {meta !== "" ? <div className={styles.meta}>{meta}</div> : null}
      </div>
      <span className={styles.wait}>{waitWords(report, now)}</span>
      <Link to={to} className={styles.open}>
        {label}
      </Link>
    </div>
  );
}

/** Whether an answer of the names shows that the service no longer lists
    `id` as unresolved: the name is not in it, and the answer is whole or
    reaches back past that name (names are paged newest first, by ID). */
function missing(rows: readonly QueuedMention[], of: number, id: number): boolean {
  if (rows.some((row) => row.id === id)) return false;
  const whole = rows.length <= of;
  const oldest = rows.at(-1)?.id ?? 0;
  return whole || id > oldest;
}

/** As many names as are asked for and one more, which says whether there
    are more: the service pages them newest first, by ID. */
async function readNames(
  which: { status: "unresolved" } | { decided_by: "model" },
  wanted: number,
  signal: AbortSignal,
): Promise<QueuedMention[]> {
  const rows: QueuedMention[] = [];
  let need = wanted + 1;
  let before: number | undefined;
  while (need > 0) {
    const limit = Math.min(need, QUEUE_LIMIT);
    const page = await listMentions(
      { ...which, limit, ...(before === undefined ? {} : { before }) },
      signal,
    );
    rows.push(...page);
    if (page.length < limit) break;
    need -= page.length;
    before = page[page.length - 1]!.id;
  }
  return rows;
}

/** A name of the list of those a model decided that was reopened or
    decided again on this page: it stays in its place there. */
type KeptDecided = { mention: QueuedMention; decided: Decided | null };

export function ReviewQueuePage() {
  const [params, changeQuery] = useQuery();
  const session = useSession();
  const may = useCan("operator");
  const now = useNow();
  const show = useMemo(() => readShow(params), [params]);

  // The reports retried here, and the names decided or refused here: they
  // stay on the page, as they were, after the service stops listing them.
  const [retried, setRetried] = useState<Record<number, Retried>>({});
  const [kept, setKept] = useState<
    Record<number, { mention: QueuedMention; decided: Decided | null }>
  >({});
  // The reports whose retried work is still followed, for the next read.
  const following = useRef<number[]>([]);

  const counts = useRead((signal) => getCounts(signal), [], {
    poll: () => "idle",
  });
  const lists = useRead(
    async (signal): Promise<Lists> => {
      const followed = following.current;
      const [[drafts, figures, failed], stands] = await Promise.all([
        Promise.all(
          QUEUE_STATES.map((state) => listReports({ state, limit: QUEUE_LIMIT }, signal)),
        ),
        // A report retried here is in none of the lists while it is
        // worked on: it is followed as a report is, by its newest job.
        Promise.all(
          followed.map((id) =>
            getReport(id, signal).catch((failure: unknown): null => {
              if (failure instanceof ApiError && failure.code === "not_found") return null;
              throw failure;
            }),
          ),
        ),
      ]);
      return {
        drafts: drafts!,
        figures: figures!,
        failed: failed!,
        followed: Object.fromEntries(followed.map((id, index) => [id, stands[index] ?? null])),
      };
    },
    [],
    {
      poll: (data) =>
        [...data.drafts, ...data.figures, ...data.failed, ...Object.values(data.followed)].some(
          (row) => row !== null && underWay(row.latest_job?.state),
        ) || following.current.some((id) => data.followed[id] === undefined)
          ? "active"
          : "idle",
    },
  );
  // How many names are shown; "Show more" asks for more of them.
  const [wanted, setWanted] = useState(NAMES_STEP);
  const tracked = useRef<number[]>([]);
  const goneSoFar = useRef<ReadonlySet<number>>(new Set());
  // The reads of the names, counted, and for each name reopened here how
  // many had been asked for by then: an answer asked for before a name
  // was reopened says nothing of whether it waits now.
  const asks = useRef(0);
  const reopenedAt = useRef<Map<number, number>>(new Map());
  const names = useRead(
    async (signal) => {
      const mine = ++asks.current;
      const rows = await readNames({ status: "unresolved" }, wanted, signal);
      // Of the names kept on the page, those this answer shows to be no
      // longer unresolved, and those an answer before did: a later answer
      // that says nothing of them does not make them the service's to
      // decide again; one that lists them does.
      const gone = new Set(goneSoFar.current);
      for (const id of tracked.current) if (missing(rows, wanted, id)) gone.add(id);
      for (const row of rows) gone.delete(row.id);
      for (const [id, at] of reopenedAt.current) if (at >= mine) gone.delete(id);
      goneSoFar.current = gone;
      return { rows, of: wanted, gone: gone as ReadonlySet<number>, asked: mine };
    },
    // One read, of as many names as are asked for when it is made: asking
    // for more reads again below, and keeps a wait the read is in.
    [],
    { keep: true, poll: () => "idle" },
  );

  // The names a model decided: read when their filter is chosen.
  const [wantedDecided, setWantedDecided] = useState(NAMES_STEP);
  const decidedNames = useRead(
    async (signal) => ({
      rows: await readNames({ decided_by: "model" }, wantedDecided, signal),
      of: wantedDecided,
    }),
    [],
    { keep: true, poll: () => "idle", enabled: show === "decided" },
  );
  const [keptDecided, setKeptDecided] = useState<Record<number, KeptDecided>>({});
  // The names reopened here, as `reopenedAt` has them: they wait again,
  // whatever a read asked for before the reopening says of them. A read
  // asked for after it says what the service has.
  const [reopened, setReopened] = useState<ReadonlyMap<number, number>>(new Map());

  const reloadCounts = useReloadKept(counts);
  const reloadLists = useReloadKept(lists);
  const reloadNames = useReloadKept(names);
  const reloadDecided = useReloadKept(decidedNames);
  const askedDecided = useRef(wantedDecided);
  useEffect(() => {
    if (askedDecided.current === wantedDecided) return;
    askedDecided.current = wantedDecided;
    reloadDecided();
  }, [wantedDecided, reloadDecided]);
  // "Show more": the names are read again, as many as are now asked for,
  // unless their read waits to try again; that try then asks for as many.
  const asked = useRef(wanted);
  useEffect(() => {
    if (asked.current === wanted) return;
    asked.current = wanted;
    reloadNames();
  }, [wanted, reloadNames]);

  // The numbers are read again when the rows shown have changed: after a
  // name was decided or a job retried here, and when something arrives
  // from elsewhere.
  const signature =
    lists.data === undefined || names.data === undefined
      ? null
      : JSON.stringify([
          lists.data.drafts.map((row) => row.id),
          lists.data.figures.map((row) => row.id),
          lists.data.failed.map((row) => [row.id, row.latest_job?.id]),
          names.data.rows.map((row) => row.id),
        ]);
  const counted = useRef<string | null>(null);
  useEffect(() => {
    if (signature === null) return;
    if (counted.current !== null && counted.current !== signature) reloadCounts();
    counted.current = signature;
  }, [signature, reloadCounts]);

  // A failure of a write that may pass, from whichever row made it.
  const [failing, setFailing] = useState<Record<string, Placed>>({});
  const onNotice = useCallback((place: string, problem: Placed | null) => {
    setFailing((before) => {
      if (problem === null) {
        if (!(place in before)) return before;
        const rest = { ...before };
        delete rest[place];
        return rest;
      }
      return { ...before, [place]: problem };
    });
  }, []);

  // The names with a name typed in their form that is not sent.
  // They stay on the page with their forms while the text is there, also
  // when newer names have taken their places among those asked for.
  const [typed, setTyped] = useState<Record<number, QueuedMention>>({});
  const onTyped = useCallback((id: number, mention: QueuedMention | null) => {
    setTyped((before) => {
      if ((mention !== null) === id in before) return before;
      const next = { ...before };
      if (mention === null) delete next[id];
      else next[id] = mention;
      return next;
    });
  }, []);

  // The same for a form of a name in the list of those a model decided,
  // which is a row of its own: its text is asked about before the page is
  // left, and it is in that list whatever is typed.
  const [typedDecided, setTypedDecided] = useState<ReadonlySet<number>>(new Set());
  const onTypedDecided = useCallback((id: number, mention: QueuedMention | null) => {
    setTypedDecided((before) => {
      if ((mention !== null) === before.has(id)) return before;
      const next = new Set(before);
      if (mention === null) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // The names kept on the page, in either list, for the names' read to
  // say which of them the service no longer lists.
  useEffect(() => {
    tracked.current = [
      ...Object.keys(typed),
      ...Object.keys(kept),
      ...Object.keys(keptDecided),
    ].map(Number);
  });

  // A name is in both lists once it was reopened under "Decided by a
  // model": what happens to it in one list is what the other shows.
  const waitsNoMore = useCallback((id: number) => {
    reopenedAt.current.delete(id);
    setReopened((before) => {
      if (!before.has(id)) return before;
      const next = new Map(before);
      next.delete(id);
      return next;
    });
  }, []);
  const waitsAgain = useCallback((id: number) => {
    const gone = new Set(goneSoFar.current);
    gone.delete(id);
    goneSoFar.current = gone;
    const at = asks.current;
    reopenedAt.current.set(id, at);
    setReopened((before) => new Map(before).set(id, at));
  }, []);
  const decidedIn = useCallback(
    (list: "waiting" | "decided", mention: QueuedMention, result: string) => {
      const decided = { result };
      // Among the names that wait the name stays with its chip, wherever
      // it was decided: a read of them that is under way would show it
      // with its choices.
      setKept((before) => ({ ...before, [mention.id]: { mention, decided } }));
      setKeptDecided((before) =>
        list === "decided" || before[mention.id] !== undefined
          ? { ...before, [mention.id]: { mention, decided } }
          : before,
      );
      waitsNoMore(mention.id);
      reloadNames();
      // The numbers are read again when the names listed have changed
      // (below). A name of the other list may not be among those listed.
      if (list === "decided") reloadCounts();
    },
    [reloadNames, reloadCounts, waitsNoMore],
  );
  const reopenedIn = useCallback(
    (list: "waiting" | "decided", mention: QueuedMention) => {
      waitsAgain(mention.id);
      setKept((before) =>
        list === "waiting" || before[mention.id] !== undefined
          ? { ...before, [mention.id]: { mention, decided: null } }
          : before,
      );
      setKeptDecided((before) =>
        list === "decided" || before[mention.id] !== undefined
          ? { ...before, [mention.id]: { mention, decided: null } }
          : before,
      );
      if (list === "decided") reloadDecided();
      reloadNames();
      reloadCounts();
    },
    [reloadDecided, reloadNames, reloadCounts, waitsAgain],
  );
  const onDecided = useCallback(
    (mention: QueuedMention, result: string) => decidedIn("waiting", mention, result),
    [decidedIn],
  );
  const onReopened = useCallback(
    (mention: QueuedMention) => reopenedIn("waiting", mention),
    [reopenedIn],
  );
  const onDecidedAgain = useCallback(
    (mention: QueuedMention, result: string) => decidedIn("decided", mention, result),
    [decidedIn],
  );
  const onReopenedDecided = useCallback(
    (mention: QueuedMention) => reopenedIn("decided", mention),
    [reopenedIn],
  );
  // A decision the service refused as out of date: the row is kept, and
  // the names are read again, which says whether the name still waits.
  const onStaleName = useCallback(
    (mention: QueuedMention) => {
      setKept((before) =>
        before[mention.id] !== undefined
          ? before
          : { ...before, [mention.id]: { mention, decided: null } },
      );
      waitsNoMore(mention.id);
      reloadNames();
    },
    [reloadNames, waitsNoMore],
  );
  const onStaleDecided = useCallback(
    (mention: QueuedMention) => {
      waitsNoMore(mention.id);
      reloadDecided();
      reloadNames();
    },
    [reloadDecided, reloadNames, waitsNoMore],
  );
  const onRetried = useCallback(
    (row: ReportRow, job: Job) => {
      setRetried((before) => ({ ...before, [row.id]: { row, job } }));
      following.current = [...following.current.filter((id) => id !== row.id), row.id];
      reloadLists();
    },
    [reloadLists],
  );
  const onStaleRetry = useCallback(
    (row: ReportRow) => {
      setRetried((before) =>
        before[row.id] !== undefined ? before : { ...before, [row.id]: { row, job: null } },
      );
      reloadLists();
    },
    [reloadLists],
  );

  // What is listed, and what is kept beside it.
  const data = lists.data;
  const listedRows = useMemo(
    () =>
      new Map(
        data === undefined
          ? []
          : [...data.drafts, ...data.figures, ...data.failed].map((row) => [row.id, row] as const),
      ),
    [data],
  );
  // A report retried here stays, with its new job, while that work is
  // under way: the service lists it nowhere in the queue then, and it is
  // followed as a report is. Once the work has ended the report is in a
  // list again, with that job or a newer one, or has left the queue.
  const stillRetried = useMemo(() => {
    const still: Retried[] = [];
    for (const entry of Object.values(retried)) {
      const id = entry.row.id;
      const listed = listedRows.get(id);
      if (entry.job === null) {
        // Refused as out of date: the row stays with the service's words.
        if (listed === undefined) still.push(entry);
        continue;
      }
      // The queue has the report again, as it stands after the retry.
      if (listed !== undefined && (listed.latest_job?.id ?? 0) >= entry.job.id) continue;
      const stands = data?.followed[id];
      if (stands === undefined || (stands !== null && underWay(stands.latest_job?.state))) {
        still.push(entry);
      }
    }
    return still;
  }, [retried, listedRows, data]);
  useEffect(() => {
    following.current = stillRetried
      .filter((entry) => entry.job !== null)
      .map((entry) => entry.row.id);
  }, [stillRetried]);

  const main: Read<unknown>[] = [counts, lists, names];
  const stuck =
    main.find(
      (read) => read.error !== null && !passes(read.error) && read.error.code !== "unauthenticated",
    ) ?? main.find((read) => read.data === undefined && read.error !== null);
  const unsaved = (
    <UnsavedWarning when={Object.keys(typed).length > 0 || typedDecided.size > 0} />
  );
  if (
    stuck !== undefined ||
    counts.data === undefined ||
    data === undefined ||
    names.data === undefined
  ) {
    return (
      <main className={styles.page}>
        {unsaved}
        {session.key === null || stuck?.error?.code === "unauthenticated" ? null : stuck ===
          undefined ? (
          <Loading />
        ) : (
          <ReadProblem read={stuck} name="the review queue" />
        )}
      </main>
    );
  }

  const drafts = oldestFirst(data.drafts);
  const figures = oldestFirst(data.figures);
  const keptRetried = new Map(stillRetried.map((entry) => [entry.row.id, entry] as const));
  const failedListed = new Set(data.failed.map((row) => row.id));
  const failed = oldestFirst([
    ...data.failed.filter((row) => !keptRetried.has(row.id)),
    ...stillRetried.map((entry) => entry.row),
  ]);

  // The names: those the service lists, as many as are asked for, and
  // those decided or refused here that it lists no more, each in its
  // place by its ID (newest first, as the service pages them).
  // While more are read, the names shown are those asked for before.
  const asGiven = names.data.rows.slice(0, Math.min(wanted, names.data.of));
  const given = new Set(asGiven.map((row) => row.id));
  // Beside the names asked for stay those with text typed in their form
  // (design 8.6: a poll never takes away text that is being edited) and
  // those decided or refused here, each in its place by its ID (newest
  // first, as the service pages them).
  const answered = new Map(names.data.rows.map((row) => [row.id, row] as const));
  const beside = new Map<number, QueuedMention>();
  for (const mention of Object.values(typed)) beside.set(mention.id, mention);
  for (const entry of Object.values(kept)) beside.set(entry.mention.id, entry.mention);
  for (const id of given) beside.delete(id);
  // A name beside the others is still the service's to decide unless a
  // read has shown otherwise (`gone`, or this answer), or it was decided
  // here. An answer that had more to come says nothing of older names.
  const namesNow = names.data;
  // Whether a name kept on the page still waits, as far as is known: the
  // service lists it; or it was reopened here and no read asked for since
  // has answered; or no read has shown otherwise.
  const waitsStill = (id: number) => {
    if (answered.has(id)) return true;
    const at = reopened.get(id);
    if (at !== undefined && namesNow.asked <= at) return true;
    return !namesNow.gone.has(id) && !missing(namesNow.rows, namesNow.of, id);
  };
  const besideListed = (id: number) =>
    answered.has(id) || (kept[id]?.decided == null && waitsStill(id));
  const shownNames = [
    ...asGiven,
    ...[...beside.values()].map((mention) => answered.get(mention.id) ?? mention),
  ].sort((a, b) => b.id - a.id);
  const namesListed = new Set([
    ...given,
    ...[...beside.keys()].filter((id) => besideListed(id)),
  ]);
  // "Show more" is of the names now asked for, not of a list still read.
  const moreNames = names.data.of === wanted && names.data.rows.length > wanted;
  const left = countFor("mentions", counts.data) - asGiven.length;

  // The names a model decided, as many as are asked for, and those of
  // them reopened or decided again here, each in its place by its ID.
  const decidedData = decidedNames.data;
  const decidedGiven =
    decidedData === undefined
      ? []
      : decidedData.rows.slice(0, Math.min(wantedDecided, decidedData.of));
  const decidedHas = new Set(decidedGiven.map((row) => row.id));
  // A name reopened there is shown as the names that wait have it, once
  // a read of them has it: its candidates may have changed since.
  const keptAs = (entry: KeptDecided) =>
    entry.decided === null ? (answered.get(entry.mention.id) ?? entry.mention) : entry.mention;
  const shownDecided = [
    ...decidedGiven.map((row) => {
      const entry = keptDecided[row.id];
      return entry === undefined ? row : keptAs(entry);
    }),
    ...Object.values(keptDecided)
      .filter((entry) => !decidedHas.has(entry.mention.id))
      .map(keptAs),
  ].sort((a, b) => b.id - a.id);
  const moreDecided =
    decidedData !== undefined &&
    decidedData.of === wantedDecided &&
    decidedData.rows.length > wantedDecided;

  const numbers = counts.data;
  const total = countFor("all", numbers);
  const noticed = Object.values(failing);

  return (
    <main className={styles.page}>
      {unsaved}
      {main.map((read, index) => (
        <ReadNotice key={index} read={read} beside />
      ))}
      {decidedData !== undefined ? <ReadNotice read={decidedNames} beside /> : null}
      {noticed.map((problem, index) =>
        problem.place === "notice" ? (
          <Notice key={index} head={problem.head} text={problem.text} />
        ) : null,
      )}

      <div className={styles.head}>
        <PageTitle lead={leadWords(total)}>Review queue</PageTitle>
        {!may ? (
          <Cannot>
            {session.key === null
              ? "No key is in use, so nothing can be decided here."
              : "This key cannot decide anything here: an operator key is needed."}
          </Cannot>
        ) : null}
        <div role="group" aria-label="Show" className={styles.chips} aria-busy={counts.busy}>
          {SHOWS.map((one: Show) => (
            <button
              key={one}
              type="button"
              aria-pressed={one === show}
              className={one === show ? `${styles.chip} ${styles.chipOn}` : styles.chip}
              onClick={() => changeQuery((before) => writeShow(one, before))}
            >
              {showLabel(one)}{" "}
              <span className={styles.number}>{formatCount(countFor(one, numbers))}</span>
            </button>
          ))}
          <span aria-hidden="true" className={styles.chipRule} />
          <button
            type="button"
            aria-pressed={show === "decided"}
            className={show === "decided" ? `${styles.chip} ${styles.chipOn}` : styles.chip}
            onClick={() => changeQuery((before) => writeShow("decided", before))}
          >
            {showLabel("decided")}
          </button>
        </div>
      </div>

      <section
        hidden={!shows(show, "drafts")}
        aria-labelledby="queue-drafts"
        className={styles.section}
        aria-busy={lists.busy}
      >
        <Overline id="queue-drafts">
          Text to confirm · {formatCount(countFor("drafts", numbers))}
        </Overline>
        <div className={styles.panel}>
          {drafts.map((report) => (
            <WaitingRow
              key={report.id}
              report={report}
              to={`/review/${report.id}/text`}
              label="Review text"
              now={now}
            />
          ))}
          {drafts.length === 0 ? (
            <p className={styles.none}>No text is waiting to be confirmed.</p>
          ) : null}
          {data.drafts.length === QUEUE_LIMIT ? (
            <p className={styles.none}>The newest {QUEUE_LIMIT} are listed.</p>
          ) : null}
        </div>
      </section>

      <section
        hidden={!shows(show, "figures")}
        aria-labelledby="queue-figures"
        className={styles.section}
        aria-busy={lists.busy}
      >
        <Overline id="queue-figures">
          Figures to select · {formatCount(countFor("figures", numbers))}
        </Overline>
        <div className={styles.panel}>
          {figures.map((report) => (
            <WaitingRow
              key={report.id}
              report={report}
              to={`/review/${report.id}/figures`}
              label="Select figures"
              now={now}
            />
          ))}
          {figures.length === 0 ? (
            <p className={styles.none}>No figures are waiting to be selected.</p>
          ) : null}
          {data.figures.length === QUEUE_LIMIT ? (
            <p className={styles.none}>The newest {QUEUE_LIMIT} are listed.</p>
          ) : null}
        </div>
      </section>

      <section
        hidden={!shows(show, "mentions")}
        aria-labelledby="queue-names"
        className={styles.section}
        aria-busy={names.busy}
      >
        <div className={styles.namesHead}>
          <Overline id="queue-names">
            Names to resolve · {formatCount(countFor("mentions", numbers))}
          </Overline>
          <span className={styles.note}>{NAMES_NOTE}</span>
        </div>
        <div className={styles.panel}>
          {shownNames.map((mention) => (
            <NameRow
              key={mention.id}
              scope="waiting"
              mention={mention}
              listed={namesListed.has(mention.id)}
              decided={kept[mention.id]?.decided ?? null}
              may={may}
              onDecided={onDecided}
              onReopened={onReopened}
              onStale={onStaleName}
              onNotice={onNotice}
              onTyped={onTyped}
            />
          ))}
          {shownNames.length === 0 ? <p className={styles.none}>No name is waiting.</p> : null}
          {moreNames ? (
            <div className={styles.more}>
              <button
                type="button"
                className={styles.moreButton}
                onClick={() => setWanted((before) => before + NAMES_STEP)}
              >
                {moreWords(left)}
              </button>
            </div>
          ) : null}
        </div>
      </section>

      <section
        hidden={!shows(show, "decided")}
        aria-labelledby="queue-decided"
        className={styles.section}
        aria-busy={decidedNames.busy}
      >
        <div className={styles.namesHead}>
          <Overline id="queue-decided">Decided by a model</Overline>
          <span className={styles.note}>{DECIDED_NOTE}</span>
        </div>
        <div className={styles.panel}>
          {shownDecided.map((mention) => (
            <NameRow
              key={mention.id}
              scope="decided"
              mention={mention}
              listed={keptDecided[mention.id] === undefined || waitsStill(mention.id)}
              decided={keptDecided[mention.id]?.decided ?? null}
              may={may}
              onDecided={onDecidedAgain}
              onReopened={onReopenedDecided}
              onStale={onStaleDecided}
              onNotice={onNotice}
              onTyped={onTypedDecided}
            />
          ))}
          {decidedData === undefined ? (
            // Read when the filter is first chosen: said here, so that the
            // rest of the page, and a form open in it, stays as it is.
            <div className={styles.none}>
              <InPlace read={decidedNames} what="the names a model decided">
                {() => null}
              </InPlace>
            </div>
          ) : shownDecided.length === 0 ? (
            <p className={styles.none}>No name was decided by a model.</p>
          ) : null}
          {moreDecided ? (
            <div className={styles.more}>
              <button
                type="button"
                className={styles.moreButton}
                onClick={() => setWantedDecided((before) => before + NAMES_STEP)}
              >
                Show older decisions
              </button>
            </div>
          ) : null}
        </div>
      </section>

      <section
        hidden={!shows(show, "failed")}
        aria-labelledby="queue-failed"
        className={styles.section}
        aria-busy={lists.busy}
      >
        <Overline id="queue-failed">Failed · {formatCount(countFor("failed", numbers))}</Overline>
        {failed.map((report) => (
          <FailedRow
            key={report.id}
            report={report}
            listed={failedListed.has(report.id)}
            retried={keptRetried.get(report.id)?.job ?? null}
            may={may}
            now={now}
            onRetried={onRetried}
            onStale={onStaleRetry}
            onNotice={onNotice}
          />
        ))}
        {failed.length === 0 ? (
          <div className={styles.panel}>
            <p className={styles.none}>Nothing has failed.</p>
          </div>
        ) : null}
        {data.failed.length === QUEUE_LIMIT ? (
          <p className={styles.note}>The newest {QUEUE_LIMIT} are listed.</p>
        ) : null}
      </section>
    </main>
  );
}
