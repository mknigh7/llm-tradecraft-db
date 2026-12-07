// One job (the right column of the canvas's Jobs artboard): what it is,
// why it failed, its report, its progress, what an import stored, and
// "Cancel job" and "Retry as a new job".
//
// It reads `GET /jobs/{id}` and, for a job of a report, `GET
// /reports/{id}` (the title, the state and whether the report has a
// newer job), as one read: every 5 seconds while the job is queued or
// running, and after each write. It is made anew for each job, so
// nothing of one job is shown, asked for or written to under another,
// and it stays as it is when the list beside it is read again or no
// longer has its row.
//
// A retry queues a NEW job (the old one stays as a record): the page
// opens the new job, and the old one cannot be retried from the page a
// second time. A refusal that says the page is out of date (a conflict,
// the job not found) withdraws what sends until the job, asked for
// after it, has answered.
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import {
  ApiError,
  getJob,
  getReport,
  retryJob,
  type Job,
  type Report,
} from "../api/client";
import { useCan } from "../app/session";
import { Sends } from "../campaigns/forms";
import type { Once } from "../campaigns/once";
import { Button } from "../components/Button";
import { Chip } from "../components/Chip";
import { jobChip } from "../components/chips";
import { PageState } from "../components/Page";
import type { Placed } from "../errors/place";
import { ReadNotice } from "../errors/Reading";
import { jobMode } from "../follow/schedule";
import { useNow, useRead } from "../follow/useRead";
import { InPlace } from "../report/InPlace";
import { useReloadKept } from "../review/shared";
import { useShown, type Asked } from "../write/shown";
import { useWriter, WriteBeside, WriteNotice } from "../write/write";
import { CancelDialog } from "./CancelDialog";
import styles from "./jobs.module.css";
import {
  actions,
  facts,
  failure,
  isStale,
  KIND,
  NO_REPORT,
  NO_WARNINGS,
  reportName,
  reportNote,
  STALE,
  stored,
  WARNINGS_LEAD,
  type Fact,
  type Names,
  type OfReport,
} from "./words";

/** A job with its report: null for a job of no report and for a report
    that is gone. */
type Both = { job: Job; report: Report | null };

async function readBoth(id: number, signal: AbortSignal): Promise<Both> {
  const job = await getJob(id, signal);
  if (job.report_id === null) return { job, report: null };
  try {
    return { job, report: await getReport(job.report_id, signal) };
  } catch (failed) {
    // The report was deleted between the two answers; its jobs go with it.
    if (failed instanceof ApiError && failed.code === "not_found") return { job, report: null };
    throw failed;
  }
}

function Facts({ list }: { list: Fact[] }) {
  return (
    <dl className={styles.facts}>
      {list.map((fact) => (
        <div key={fact.k} className={styles.fact}>
          <dt className={styles.factKey}>{fact.k}</dt>
          <dd className={styles.factValue}>
            <span className={styles.factText}>{fact.v}</span>
            {fact.note !== "" ? <span className={styles.factNote}> {fact.note}</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function JobShown({
  id,
  names,
  once,
  slot,
  retriedAs,
  tell,
  reloadList,
  moves,
  onRetried,
  onCancelled,
}: {
  id: number;
  /** The titles and names the page read beside the list. */
  names: Names;
  once: Once;
  /** Where the page's notices stand: at its top. */
  slot: HTMLElement | null;
  /** The job a retry on this page queued for this one, or null. */
  retriedAs: number | null;
  tell: (what: string, placed: Placed) => void;
  reloadList: () => void;
  /** The filter in the address now: a write says what it was when the
      write was sent (the dialog opened, for a cancel). */
  moves: () => string;
  onRetried: (old: number, queued: Job, here: boolean, sentAt: string) => void;
  onCancelled: (id: number, here: boolean, sentAt: string) => void;
}) {
  const may = useCan("operator");
  // The requests for the job, counted: an answer says which it is.
  const asks = useRef(0);
  const read = useRead<Asked<Both>>(
    (signal) => {
      const asked = ++asks.current;
      return readBoth(id, signal).then((value) => ({ value, asked }));
    },
    [id],
    { poll: (data) => jobMode(data.value.job.state) },
  );
  const again = useReloadKept(read);
  const reload = useCallback(() => {
    again();
    reloadList();
  }, [again, reloadList]);
  const { value, amend, guard, withdrawn } = useShown(read, asks, reload);
  const now = useNow();
  const write = useWriter({ what: "The job was not retried.", may, tell });
  const [asking, setAsking] = useState(false);
  const askedAt = useRef("");

  // Where the focus goes when the dialog closes: the button of the job
  // as it then is, or the job itself when it has none (the library then
  // takes the first thing in the job that can be pressed, and the job
  // itself when there is nothing).
  const article = useRef<HTMLElement | null>(null);
  const control = useRef<HTMLButtonElement | null>(null);
  const back = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    back.current = control.current ?? article.current;
  });

  // The job is gone, or was never there.
  if (read.error?.code === "not_found") {
    return (
      <article aria-label="Job" className={styles.job}>
        <PageState
          level={2}
          head="This job was not found"
          text={read.error.message}
          action={{ label: "All jobs", to: "/jobs" }}
        />
      </article>
    );
  }
  if (value === undefined) {
    return (
      <article aria-label="Job" className={`${styles.job} ${styles.reading}`}>
        <InPlace read={read} what="the job">
          {() => null}
        </InPlace>
      </article>
    );
  }

  const { job } = value;
  const report: OfReport = job.report_id === null ? undefined : value.report;
  const look = jobChip(job.state, job.error);
  const failed = failure(job);
  const sum = stored(job);
  const can = actions(job, report, retriedAs);
  const sends = may && !withdrawn;
  const retryPlace = `retry:${id}`;
  const busy = write.busy || once.pending.has(retryPlace);

  function retry() {
    if (busy || !sends || !can.canRetry) return;
    const end = once.begin(retryPlace);
    if (end === null) return;
    const sentAt = moves();
    write.run(() => guard(() => retryJob(id)).finally(end), {
      origin: { from: "control", needs: "operator" },
      done: (queued, here) => {
        again();
        onRetried(id, queued, here, sentAt);
      },
    });
  }

  return (
    <article ref={article} tabIndex={-1} aria-labelledby="jb-name" className={styles.job}>
      {slot !== null
        ? createPortal(
            <>
              <ReadNotice read={read} />
              <WriteNotice problem={write.problem} />
            </>,
            slot,
          )
        : null}

      <div className={styles.head}>
        <div className={styles.headLine}>
          <h2 id="jb-name" className={styles.name}>
            Job #{job.id} · {KIND[job.kind][0]}
          </h2>
          <Chip tone={look.tone} light>
            {look.label}
          </Chip>
        </div>
        <div className={styles.raw}>
          kind {job.kind} · state {job.state}
        </div>
        <p className={styles.what}>{KIND[job.kind][1]}</p>
      </div>

      {failed !== null ? (
        <section aria-labelledby="jb-err" className={styles.failure}>
          <h3 id="jb-err" className={styles.overline}>
            {failed.head}
          </h3>
          {failed.code !== null ? (
            <div>
              <Chip tone="redJob" light className={styles.code}>
                {failed.code}
              </Chip>
            </div>
          ) : null}
          <p className={styles.failureText}>{failed.text}</p>
          {failed.note !== "" ? <p className={styles.small}>{failed.note}</p> : null}
        </section>
      ) : null}

      {isStale(job, now) ? (
        <div role="status" className={styles.stale}>
          {STALE}
        </div>
      ) : null}

      <section aria-labelledby="jb-rep" className={styles.report}>
        <h3 id="jb-rep" className={styles.overline}>
          Report
        </h3>
        {job.report_id !== null ? (
          <div>
            <Link to={`/reports/${job.report_id}`} className={styles.reportLink}>
              {reportName(
                job.report_id,
                value.report !== null ? value.report.title : names.reports.get(job.report_id),
              )}
            </Link>
            <div className={styles.reportNote}>{reportNote(job, report)}</div>
          </div>
        ) : (
          <p className={styles.noReport}>{NO_REPORT}</p>
        )}
      </section>

      <section aria-labelledby="jb-time" className={styles.part}>
        <h3 id="jb-time" className={styles.overline}>
          Progress
        </h3>
        <Facts list={facts(job, names, now)} />
      </section>

      {sum !== null ? (
        <section aria-labelledby="jb-sum" className={styles.part}>
          <h3 id="jb-sum" className={styles.overline}>
            What the import stored
          </h3>
          {sum.notice !== "" ? (
            <div role="status" className={styles.sumNotice}>
              {sum.notice}
            </div>
          ) : null}
          <Facts list={sum.facts} />
          <h3 id="jb-warn" className={`${styles.overline} ${styles.warnHead}`}>
            {sum.warnHead}
          </h3>
          {sum.warnings.length > 0 ? (
            <>
              <p className={styles.small}>{WARNINGS_LEAD}</p>
              <ul aria-labelledby="jb-warn" className={styles.warnings}>
                {sum.warnings.map((warning, index) => (
                  <li key={index} className={styles.warning}>
                    {warning}
                  </li>
                ))}
              </ul>
              {sum.more !== "" ? <p className={styles.smallPlain}>{sum.more}</p> : null}
            </>
          ) : (
            <p className={styles.noWarnings}>{NO_WARNINGS}</p>
          )}
        </section>
      ) : null}

      <section aria-label="Actions" className={styles.actions}>
        {/* Drawn also when it holds nothing, as the artboard does: the line
            under it keeps its place. */}
        <div className={styles.buttons}>
          {can.canCancel || can.canRetry || can.retryBlocked ? (
            <Sends>
              {can.canCancel && sends ? (
                <Button
                  ref={control}
                  onClick={() => {
                    askedAt.current = moves();
                    setAsking(true);
                  }}
                >
                  Cancel job
                </Button>
              ) : null}
              {can.canRetry && sends ? (
                <Button
                  ref={control}
                  variant="primary"
                  className={styles.retry}
                  aria-disabled={busy}
                  onClick={retry}
                >
                  Retry as a new job
                </Button>
              ) : null}
              {can.retryBlocked ? (
                <Button variant="primary" className={styles.retry} disabled>
                  Retry as a new job
                </Button>
              ) : null}
            </Sends>
          ) : null}
          <WriteBeside problem={write.problem} />
        </div>
        <p className={styles.small}>{can.note}</p>
      </section>

      <CancelDialog
        open={asking}
        job={job}
        report={report}
        once={once}
        guard={guard}
        withdrawn={withdrawn}
        returnTo={back}
        tell={tell}
        onClose={() => setAsking(false)}
        onCancelled={(answer, here) => {
          amend((shown) => ({ ...shown, job: answer }));
          reload();
          if (here) setAsking(false);
          onCancelled(id, here, askedAt.current);
        }}
      />
    </article>
  );
}
