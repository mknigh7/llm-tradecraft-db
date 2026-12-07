// Jobs (the canvas's Jobs artboard): the background work, newest first,
// with the State filter, and beside the list the job shown. Address
// `jobs`; for operators.
//
// What is listed and what is shown are in the address: `state` and
// `kind` are the two filters, `report` lists one report's jobs alone
// ("Jobs for this report" on a report's page), `job` is the job shown.
// The Kind filter is not on the artboard: feed intake queues a poll of
// every feed every few minutes, so the newest 200 jobs of every kind are
// nearly all polls, and a kind's own jobs are found by asking for it. `jobs` without a job leads
// on to the first job listed, as the artboard shows the first: the job
// shown is always the one its address names, so that a list read again
// never puts another job under an open dialog. The job is read by
// itself (Job.tsx) and stays when its row leaves the list.
//
// The page is one with a list (design 8.6, "Following work"): `GET
// /jobs` is asked again every 5 seconds while a row listed is queued or
// running and every 30 otherwise. A job carries no title of its report
// and no name of its campaign (backend gap 8), so the page reads the
// newest reports and campaigns beside the list, and again when the list
// names a newer one or a row's work starts or ends.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { findJobs, listCampaigns, listReports, type Job } from "../api/client";
import { useQuery } from "../app/address";
import { SaidNotice, SaidRefusal, saidOf, type Said } from "../campaigns/forms";
import { useOnce } from "../campaigns/once";
import { Chip } from "../components/Chip";
import { jobChip } from "../components/chips";
import { Loading, Page } from "../components/Page";
import type { Placed } from "../errors/place";
import { ReadNotice, ReadProblem, usePlaced } from "../errors/Reading";
import { listMode } from "../follow/schedule";
import { useRead, type Read } from "../follow/useRead";
import { useReloadKept } from "../review/shared";
import { JobShown } from "./Job";
import styles from "./jobs.module.css";
import {
  EVERY_KIND,
  FILTER_LABEL,
  FILTERS,
  FULL_NOTE,
  jobAddress,
  KIND,
  KINDS,
  LIST_LIMIT,
  LIST_NOTE,
  listAddress,
  listedCount,
  listKey,
  listLabel,
  listQuery,
  namesSignature,
  noRows,
  readOpen,
  rowAbout,
  rowWhen,
  writeOpen,
  type Filter,
  type JobKind,
  type Names,
} from "./words";

/** An answer of the list, with the filter it is of. */
type Listed = { rows: Job[]; key: string };

/** Reads again when `mark` has changed since it was last looked at,
    unless the read waits to try again after a failure: the wait is
    kept, and that try reads what changed. */
function useReadAgain(read: Read<unknown>, mark: string | null): void {
  const now = useRef(read);
  useEffect(() => {
    now.current = read;
  });
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (mark === null) return;
    const before = seen.current;
    seen.current = mark;
    if (before !== null && before !== mark && now.current.retryAt === null) now.current.reload();
  }, [mark]);
}

export function JobsPage() {
  const [params, change] = useQuery();
  const open = useMemo(() => readOpen(params), [params]);
  const key = listKey(open);

  const list = useRead<Listed>(
    (signal) => findJobs(listQuery(open), signal).then((rows) => ({ rows, key })),
    [open.state, open.kind, open.report],
    { keep: true, poll: (data) => listMode(data.rows.map((row) => row.state)) },
  );
  const reloadList = useReloadKept(list);
  // The rows of the filter in the address; null while they are read.
  const rows = list.data !== undefined && list.data.key === key ? list.data.rows : null;

  // The titles and names beside the jobs.
  const listed = list.data !== undefined;
  const reports = useRead((signal) => listReports({ limit: LIST_LIMIT }, signal), [], {
    enabled: listed,
  });
  const campaigns = useRead((signal) => listCampaigns({ limit: LIST_LIMIT }, signal), [], {
    enabled: listed,
  });
  const mark = list.data !== undefined ? namesSignature(list.data.rows) : null;
  useReadAgain(reports, mark);
  useReadAgain(campaigns, mark);
  const names = useMemo<Names>(
    () => ({
      reports: new Map((reports.data ?? []).map((one) => [one.id, one.title])),
      campaigns: new Map((campaigns.data ?? []).map((one) => [one.id, one.name])),
    }),
    [reports.data, campaigns.data],
  );

  // The job that was shown when the filter was changed: it stays shown
  // while the new list is read, and after it when that list has it.
  const [wanted, setWanted] = useState<number | null>(null);
  const first =
    rows === null ? null : (rows.find((row) => row.id === wanted)?.id ?? rows[0]?.id ?? null);
  useEffect(() => {
    if (open.job !== null || first === null) return;
    change(
      (before) => {
        const now = readOpen(before);
        return now.job !== null ? before : writeOpen({ ...now, job: first }, before);
      },
      { replace: true },
    );
  }, [open.job, first, change]);
  // Between the new list's arrival and the address naming its job, the
  // job that will be named is shown already: the job shown is not taken
  // away and put back, which would lose what a write of it is saying.
  const shown = open.job ?? (rows === null ? wanted : first);

  // The filter in the address, as it is now: a write's answer does not
  // move the address when the filter is another than when the write was
  // sent, whether a button or the browser's Back changed it.
  const filterNow = useRef(key);
  useEffect(() => {
    filterNow.current = key;
  });
  const movesNow = useCallback(() => filterNow.current, []);
  const pick = useCallback(
    (state: Filter) => {
      if (state === open.state) return;
      setWanted(shown);
      change((before) => writeOpen({ ...readOpen(before), state, job: null }, before));
    },
    [open.state, shown, change],
  );
  const pickKind = useCallback(
    (kind: JobKind | null) => {
      if (kind === open.kind) return;
      setWanted(shown);
      change((before) => writeOpen({ ...readOpen(before), kind, job: null }, before));
    },
    [open.kind, shown, change],
  );

  // The page was left: an answer that comes afterwards is not for the
  // page shown now, whose address is its own.
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);
  const shownNow = useRef(shown);
  useEffect(() => {
    shownNow.current = shown;
  });

  const once = useOnce();
  // The jobs retried on this page, each with the job that was queued for it.
  const [retried, setRetried] = useState<Readonly<Record<number, number>>>({});
  const [said, setSaid] = useState<Said | null>(null);
  const tell = useCallback((what: string, placed: Placed) => setSaid(saidOf(what, placed)), []);
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  const onRetried = useCallback(
    (old: number, queued: Job, here: boolean, sentAt: string) => {
      if (left.current) return;
      setRetried((before) => ({ ...before, [old]: queued.id }));
      reloadList();
      // The new job is opened, in the whole list, while the old one is
      // still the job shown.
      if (!here || shownNow.current !== old || filterNow.current !== sentAt) return;
      change((before) =>
        writeOpen({ ...readOpen(before), state: "all", job: queued.id }, before),
      );
    },
    [reloadList, change],
  );
  const onCancelled = useCallback(
    (id: number, here: boolean, sentAt: string) => {
      if (left.current) return;
      reloadList();
      // As the artboard does: the cancelled job is shown in the whole list.
      if (!here || shownNow.current !== id || filterNow.current !== sentAt) return;
      change((before) => writeOpen({ ...readOpen(before), state: "all", job: id }, before));
    },
    [reloadList, change],
  );

  const placed = usePlaced(list, { name: "Jobs" });
  if (placed?.place === "page") {
    return (
      <Page>
        <ReadProblem read={list} name="Jobs" />
      </Page>
    );
  }
  // Nothing read yet; under the key dialog the page has nothing to say.
  if (list.data === undefined) return <Page>{placed?.place === "key" ? null : <Loading />}</Page>;

  return (
    <Page>
      <ReadNotice read={list} />
      <ReadNotice read={reports} beside />
      <ReadNotice read={campaigns} beside />
      <SaidNotice said={said} />
      <div ref={setSlot} className={styles.slot} data-notices />

      <section aria-label="Jobs" className={styles.top}>
        <div className={styles.about}>
          <h1 className={styles.title}>Jobs</h1>
          <p className={styles.lead}>
            The background work behind each report: fetching, figure capture, extraction, mapping
            and indexing, plus brief drafting and ATT&amp;CK imports and remaps. Times are UTC.
          </p>
        </div>
        <Link to="/attack" className={styles.toAttack}>
          ATT&amp;CK releases
        </Link>
      </section>
      <SaidRefusal said={said} />

      <div className={styles.filterRow}>
        <div role="group" aria-label="State" className={styles.filters}>
          {FILTERS.map((filter) => {
            const on = filter === open.state;
            return (
              <button
                key={filter}
                type="button"
                className={on ? `${styles.filter} ${styles.on}` : styles.filter}
                aria-pressed={on}
                onClick={() => pick(filter)}
              >
                {FILTER_LABEL[filter]}
                {on && rows !== null ? (
                  <span className={styles.filterCount}>{listedCount(rows.length)}</span>
                ) : null}
              </button>
            );
          })}
        </div>
        <label className={styles.kind}>
          <span className={styles.kindLabel}>Kind</span>
          <select
            className={styles.kindSelect}
            value={open.kind ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              pickKind(value === "" ? null : (value as JobKind));
            }}
          >
            <option value="">{EVERY_KIND}</option>
            {KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {KIND[kind][0]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className={styles.columns}>
        <section aria-labelledby="jb-list" aria-busy={list.busy} className={styles.listPart}>
          <h2 id="jb-list" className={styles.overline}>
            {listLabel(open)}
          </h2>
          <div className={styles.list}>
            {rows === null ? (
              <div className={styles.none}>
                <Loading />
              </div>
            ) : (
              rows.map((row) => {
                const look = jobChip(row.state, row.error);
                return (
                  <Link
                    key={row.id}
                    to={jobAddress(row.id, open)}
                    className={styles.row}
                    aria-current={row.id === shown ? "true" : undefined}
                  >
                    <span className={styles.rowNames}>
                      <span className={styles.rowId}>#{row.id}</span>{" "}
                      <span className={styles.rowKind}>{KIND[row.kind][0]}</span>
                      <span className={styles.rowAbout}>{rowAbout(row, names)}</span>
                    </span>
                    <span className={styles.rowState}>
                      <Chip tone={look.tone} light className={styles.rowChip}>
                        {look.label}
                      </Chip>
                      <span className={styles.rowWhen}>{rowWhen(row)}</span>
                    </span>
                  </Link>
                );
              })
            )}
            {rows !== null && rows.length === 0 ? (
              <p className={styles.none}>{noRows(open)}</p>
            ) : null}
          </div>
          <p className={styles.listNote}>
            {rows !== null && rows.length >= LIST_LIMIT ? `${FULL_NOTE} ` : ""}
            {LIST_NOTE}
          </p>
          {open.report !== null ? (
            <Link
              to={listAddress({ state: open.state, kind: open.kind, report: null })}
              className={styles.every}
            >
              Show the jobs of every report
            </Link>
          ) : null}
        </section>

        {shown !== null ? (
          <JobShown
            key={shown}
            id={shown}
            names={names}
            once={once}
            slot={slot}
            retriedAs={retried[shown] ?? null}
            tell={tell}
            reloadList={reloadList}
            moves={movesNow}
            onRetried={onRetried}
            onCancelled={onCancelled}
          />
        ) : null}
      </div>
    </Page>
  );
}
