// The two re-runs of a published report (the canvas's ReportDetail,
// `mappingDialog` and `dialog: re-run extraction`): "Re-run technique
// mapping" (`POST /reports/{id}/mappings`) and "Re-run extraction" (`POST
// /reports/{id}/analyses`). Each says what the run does and queues one
// job. The job the service answers with becomes the report's newest, so
// the page follows it as it follows any job (design 8.6).
//
// A report has one queued or running job at a time. While the page knows
// of one (`latest_job`), a dialog says so and offers nothing to queue.
// When the page does not know, the service refuses with a conflict: its
// message is shown beside the button, and the report is read again.
import type { ReactNode, RefObject } from "react";
import { Link } from "react-router";
import { analyzeReport, mapReport, type Job } from "../api/client";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { underWay } from "../follow/schedule";
import { withJob } from "./changes";
import { useReport } from "./ReportShell";
import styles from "./report.module.css";
import {
  busyWords,
  extractionDoes,
  extractionIntro,
  mapNow,
  mappingIntro,
  MAPPING_RUN_DOES,
  mapsAgainst,
  mapWhy,
  type LatestJob,
} from "./words";
import { useWrite, WriteBeside, WriteNotice, Writes } from "./write";

/** The buttons of a re-run's dialog: "Close" alone while a job is under
    way, "Cancel" and the button that queues otherwise. */
function Queue({
  what,
  label,
  send,
  onClose,
  ruled = false,
  children,
}: {
  /** The buttons stand under a rule, as the mapping dialog draws them. */
  ruled?: boolean;
  what: string;
  label: string;
  send: (id: number) => Promise<Job>;
  onClose: () => void;
  /** The dialog's content, between the notice and the buttons. */
  children: (busy: LatestJob | null) => ReactNode;
}) {
  const { id, report, amend, reload } = useReport();
  const write = useWrite(what);
  const job = report.latest_job !== null && underWay(report.latest_job.state) ? report.latest_job : null;

  function queue() {
    write.run(() => send(id), {
      origin: { from: "control", needs: "operator" },
      done: (queued, here) => {
        // The job is the report's newest: the notice says so, and the
        // report is read again and followed.
        amend((before) => withJob(before, queued));
        reload("report");
        if (here) onClose();
      },
    });
  }

  return (
    <>
      <WriteNotice problem={write.problem} />
      {children(job)}
      <div className={ruled ? styles.ruledFoot : styles.dialogFoot}>
        <WriteBeside problem={write.problem} />
        <Button onClick={onClose}>{job !== null ? "Close" : "Cancel"}</Button>
        {job === null ? (
          <Writes>
            <Button variant="primary" aria-disabled={write.busy} onClick={queue}>
              {label}
            </Button>
          </Writes>
        ) : null}
      </div>
    </>
  );
}

type Props = {
  open: boolean;
  onClose: () => void;
  returnTo?: RefObject<HTMLElement | null>;
};

function MappingBody({ onClose }: { onClose: () => void }) {
  const { evidence, current } = useReport();
  const found = evidence.data;
  return (
    <Queue
      what="The mapping run was not queued."
      label="Queue mapping run"
      send={mapReport}
      onClose={onClose}
      ruled
    >
      {(job) => (
        <>
          <dl className={styles.runFacts}>
            <div className={styles.runFact}>
              <dt>Maps against</dt>
              <dd>{mapsAgainst(current)}</dd>
            </div>
            {found !== undefined ? (
              <div className={styles.runFact}>
                <dt>Mappings now</dt>
                <dd>{mapNow(found, current)}</dd>
              </div>
            ) : null}
          </dl>
          {found !== undefined ? <p className={styles.dialogText}>{mapWhy(found, current)}</p> : null}
          <div>
            <div className={styles.overline}>What the run does</div>
            <ul className={styles.runDoes}>
              {MAPPING_RUN_DOES.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
          {job !== null ? (
            <div role="alert" className={styles.blockedRow}>
              <span className={styles.blockedText}>{busyWords(job)}</span>
              <Link to={`/jobs?job=${job.id}`} className={styles.blockedLink}>
                Open the job
              </Link>
            </div>
          ) : null}
        </>
      )}
    </Queue>
  );
}

export function MappingDialog({ open, onClose, returnTo }: Props) {
  const { report, evidence } = useReport();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      width={600}
      title="Re-run technique mapping"
      description={mappingIntro(report.summary?.behaviors ?? evidence.data?.behaviors.length ?? null)}
      returnTo={returnTo}
    >
      {open ? <MappingBody onClose={onClose} /> : null}
    </Dialog>
  );
}

function ExtractionBody({ onClose }: { onClose: () => void }) {
  const { report } = useReport();
  return (
    <Queue
      what="The extraction was not queued."
      label="Queue extraction"
      send={analyzeReport}
      onClose={onClose}
    >
      {(job) => (
        <>
          <p className={styles.dialogText}>{extractionIntro(report.summary)}</p>
          <ul className={styles.bullets}>
            {extractionDoes(report.summary).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {job !== null ? (
            <div role="alert" className={styles.blocked}>
              {busyWords(job)}
            </div>
          ) : null}
        </>
      )}
    </Queue>
  );
}

export function ExtractionDialog({ open, onClose, returnTo }: Props) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      width={600}
      title="Re-run extraction"
      returnTo={returnTo}
    >
      {open ? <ExtractionBody onClose={onClose} /> : null}
    </Dialog>
  );
}
