// The reports of the review queue that wait for their text or their
// figures, and "Text to confirm" with its tick boxes: several drafts
// confirmed or rejected at once.
//
// It writes `POST /reports/{id}/confirm`, with the draft revision the
// list gave, or `DELETE /reports/{id}`: one request for each report
// selected, one after another, each once and never again. Both ask
// first. A report the service refuses is listed with the service's
// words and the run goes on; a failure that is not about one report
// stops it, and what is left stays selected (bulk.ts).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { confirmReport, deleteReport, type ReportRow } from "../api/client";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import type { Placed } from "../errors/place";
import { Beside } from "../errors/Reading";
import { besideOf, useWriter } from "../write/write";
import {
  bulkButtons,
  bulkLines,
  bulkText,
  bulkTitle,
  outcomeWords,
  pickLabel,
  progressWords,
  selectedWords,
  sendEach,
  type Bulk,
} from "./bulk";
import { QUEUE_LIMIT, reportMeta, reportTitle, waitWords } from "./queue";
import styles from "./queue.module.css";

/** A row's tick box. */
type Tick = { checked: boolean; busy: boolean; onChange: (checked: boolean) => void };

/** A report that waits for its text or its figures. */
export function WaitingRow({
  report,
  to,
  label,
  now,
  pick,
}: {
  report: ReportRow;
  to: string;
  label: string;
  now: number;
  /** For a row that can be selected. */
  pick?: Tick;
}) {
  const meta = reportMeta(report);
  return (
    <div className={styles.row}>
      {pick !== undefined ? (
        <input
          type="checkbox"
          className={styles.pick}
          aria-label={pickLabel(reportTitle(report))}
          checked={pick.checked}
          aria-disabled={pick.busy}
          onChange={(event) => {
            if (!pick.busy) pick.onChange(event.target.checked);
          }}
        />
      ) : null}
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

/** What the last run came to, as the section says it. */
type Outcome = {
  action: Bulk;
  done: number;
  refused: { id: number; title: string; text: string }[];
  left: number;
};

const NOTICE = "drafts-bulk";

/** "Text to confirm": its heading, the bar that selects and decides, and
    the rows. */
export function Drafts({
  heading,
  drafts: listed,
  capped,
  may,
  now,
  onChanged,
  onNotice,
}: {
  heading: ReactNode;
  /** The drafts, in the order shown. */
  drafts: readonly ReportRow[];
  /** The service listed as many as were asked for: there may be more. */
  capped: boolean;
  may: boolean;
  now: number;
  /** Reports were confirmed or deleted, or the list is out of date. */
  onChanged: () => void;
  onNotice: (place: string, problem: Placed | null) => void;
}) {
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  // The question asked, with the reports as they were when it was.
  const [asked, setAsked] = useState<{ action: Bulk; rows: ReportRow[] } | null>(null);
  const [step, setStep] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // The reports confirmed or deleted here: they are drafts no more,
  // whatever a list says that was read before, or that could not be read
  // again since.
  const [decided, setDecided] = useState<ReadonlySet<number>>(new Set());
  const drafts = listed.filter((row) => !decided.has(row.id));
  const write = useWriter({ what: "The selected reports were not all decided.", may });

  // What stopped a run is said at the top of the page: its dialog is
  // closed by then.
  const failing = write.problem?.place === "notice" ? write.problem : null;
  useEffect(() => {
    onNotice(NOTICE, failing);
    return () => onNotice(NOTICE, null);
  }, [failing, onNotice]);

  // Only a report that is listed is selected: one that was decided
  // elsewhere leaves the selection with its row.
  const selected = drafts.filter((row) => picked.has(row.id));
  const all = drafts.length > 0 && selected.length === drafts.length;
  const selectAll = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (selectAll.current !== null) {
      selectAll.current.indeterminate = selected.length > 0 && !all;
    }
  });

  const busy = write.busy;
  // What the question is about: of the reports it was asked for, those
  // still listed. One that left the list while the dialog was open is
  // out of the question for good, also if it is listed again, and with
  // none left the question is closed. Once the requests are made the
  // rows are fixed.
  const asking =
    asked === null
      ? []
      : busy
        ? asked.rows
        : asked.rows.filter((row) => drafts.some((one) => one.id === row.id));
  if (asked !== null && asking.length !== asked.rows.length) {
    setAsked(asking.length === 0 ? null : { action: asked.action, rows: asking });
  }
  // A run sends nothing more once the queue is left: a page opened again
  // knows nothing of it, and could decide the same reports otherwise.
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);
  function ask(action: Bulk) {
    if (busy || selected.length === 0) return;
    write.clear();
    setOutcome(null);
    setStep(0);
    setAsked({ action, rows: selected });
  }

  function run() {
    if (asked === null || busy || asking.length === 0) return;
    const action = asked.action;
    const rows = asking;
    setAsked({ action, rows });
    write.run(
      async () => {
        const result = await sendEach(
          rows,
          (row) =>
            action === "confirm" ? confirmReport(row.id, row.draft_revision) : deleteReport(row.id),
          setStep,
          () => !left.current,
        );
        setOutcome({
          action,
          done: result.done.length,
          refused: result.refused.map(({ row, text }) => ({
            id: row.id,
            title: reportTitle(row),
            text,
          })),
          left: result.left.length,
        });
        setPicked(new Set(result.left.map((row) => row.id)));
        setDecided((before) => new Set([...before, ...result.done.map((row) => row.id)]));
        setAsked(null);
        onChanged();
        if (result.stopped !== null) throw result.stopped;
      },
      { origin: { from: "control", needs: "operator" }, done: () => undefined },
    );
  }

  const count = asking.length;
  const buttons = asked === null ? null : bulkButtons(asked.action, count);
  const said =
    outcome === null
      ? null
      : outcomeWords(outcome.action, outcome.done, outcome.refused.length, outcome.left);
  const beside = besideOf(write.problem);

  return (
    <>
      <header className={styles.draftsHead}>
        {heading}
        {may && drafts.length > 0 ? (
          <div role="group" aria-label="Selected reports" className={styles.bulk}>
            <label className={styles.pickAll}>
              <input
                ref={selectAll}
                type="checkbox"
                className={styles.pick}
                checked={all}
                aria-disabled={busy}
                onChange={(event) => {
                  if (busy) return;
                  setPicked(event.target.checked ? new Set(drafts.map((row) => row.id)) : new Set());
                }}
              />
              Select all
            </label>
            <span className={styles.picked}>{selectedWords(selected.length)}</span>
            <Button
              variant="danger"
              aria-disabled={busy || selected.length === 0}
              onClick={() => ask("reject")}
            >
              Reject…
            </Button>
            <Button
              variant="primary"
              aria-disabled={busy || selected.length === 0}
              onClick={() => ask("confirm")}
            >
              Confirm text…
            </Button>
            {beside !== null ? <Beside>{beside}</Beside> : null}
          </div>
        ) : null}
        {outcome !== null && said !== null ? (
          <div role="status" className={styles.outcome}>
            <p className={styles.outcomeLine}>
              <strong className={styles.outcomeHead}>{said.done}</strong>
              {said.left !== null ? ` ${said.left}` : null}
            </p>
            {said.refused !== null ? (
              <>
                <p className={styles.outcomeLine}>{said.refused}</p>
                <ul className={styles.outcomeList}>
                  {outcome.refused.map((one) => (
                    <li key={one.id}>
                      <span className={styles.outcomeTitle}>{one.title}</span>: {one.text}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>
        ) : null}
      </header>

      <div className={styles.panel}>
        {drafts.map((report) => (
          <WaitingRow
            key={report.id}
            report={report}
            to={`/review/${report.id}/text`}
            label="Review text"
            now={now}
            pick={
              may
                ? {
                    checked: picked.has(report.id),
                    busy,
                    onChange: (checked) =>
                      setPicked((before) => {
                        const next = new Set(before);
                        if (checked) next.add(report.id);
                        else next.delete(report.id);
                        return next;
                      }),
                  }
                : undefined
            }
          />
        ))}
        {drafts.length === 0 ? (
          <p className={styles.none}>No text is waiting to be confirmed.</p>
        ) : null}
        {capped ? <p className={styles.none}>The newest {QUEUE_LIMIT} are listed.</p> : null}
      </div>

      <Dialog
        open={asked !== null && count > 0}
        onOpenChange={(open) => {
          // Requests under way cannot be taken back: the dialog stays
          // until the last of them is answered.
          if (!open && !busy) setAsked(null);
        }}
        width={560}
        className={styles.dialog}
        title={asked === null || count === 0 ? "" : bulkTitle(asked.action, count)}
      >
        {asked !== null && buttons !== null && count > 0 ? (
          <>
            <p className={styles.dialogText}>{bulkText(asked.action, count)}</p>
            <ul className={styles.dialogList}>
              {bulkLines(asked.action, count).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {busy ? (
              <p role="status" className={styles.dialogText}>
                {progressWords(asked.action, step + 1, count)}
              </p>
            ) : null}
            <div className={styles.dialogFoot}>
              <Button
                aria-disabled={busy}
                onClick={() => {
                  if (!busy) setAsked(null);
                }}
              >
                {buttons.keep}
              </Button>
              <Button
                variant={asked.action === "confirm" ? "primary" : "danger"}
                aria-disabled={busy}
                onClick={run}
              >
                {buttons.send}
              </Button>
            </div>
          </>
        ) : null}
      </Dialog>
    </>
  );
}
