// "Cancel job #431?" (the canvas's Jobs artboard, `openOnLoad: cancel`):
// says what cancelling does to the job's report and asks before `POST
// /jobs/{id}/cancel`. The dialog stays open while the page reads the job
// again; once the job is no longer queued or running it offers nothing
// to send.
import type { RefObject } from "react";
import { cancelJob, type Job } from "../api/client";
import { Sends, useMay } from "../campaigns/forms";
import type { Once } from "../campaigns/once";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import type { Placed } from "../errors/place";
import { useWriter, WriteBeside, WriteNotice } from "../write/write";
import styles from "./jobs.module.css";
import { active, CANCEL_NOTE, cancelEffect, NOT_ACTIVE, type OfReport } from "./words";

type Props = {
  job: Job;
  report: OfReport;
  once: Once;
  guard: <T>(send: () => Promise<T>) => Promise<T>;
  /** The service said the page is out of date: nothing is sent. */
  withdrawn: boolean;
  tell: (what: string, placed: Placed) => void;
  onClose: () => void;
  onCancelled: (answer: Job, here: boolean) => void;
};

function Body({ job, report, once, guard, withdrawn, tell, onClose, onCancelled }: Props) {
  const { may } = useMay();
  const write = useWriter({ what: "The job was not cancelled.", may, tell });
  const place = `cancel:${job.id}`;
  // A request of this dialog that an earlier opening of it sent.
  const busy = write.busy || once.pending.has(place);
  const offered = active(job);

  function cancel() {
    if (busy || !may || withdrawn || !offered) return;
    const end = once.begin(place);
    if (end === null) return;
    write.run(() => guard(() => cancelJob(job.id)).finally(end), {
      origin: { from: "control", needs: "operator" },
      done: onCancelled,
    });
  }

  return (
    <>
      <WriteNotice problem={write.problem} />
      <p className={styles.dialogText}>{cancelEffect(job, report)}</p>
      <p className={styles.dialogNote}>{CANCEL_NOTE}</p>
      {!offered ? (
        <p role="status" className={styles.dialogText}>
          {NOT_ACTIVE}
        </p>
      ) : null}
      <div className={styles.dialogFoot}>
        <WriteBeside problem={write.problem} />
        <Button onClick={onClose}>Keep the job</Button>
        {offered && !withdrawn ? (
          <Sends>
            <Button variant="danger" aria-disabled={busy} onClick={cancel}>
              Cancel job
            </Button>
          </Sends>
        ) : null}
      </div>
    </>
  );
}

export function CancelDialog({
  open,
  returnTo,
  ...rest
}: Props & { open: boolean; returnTo: RefObject<HTMLElement | null> }) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) rest.onClose();
      }}
      width={520}
      className={styles.cancelDialog}
      title={`Cancel job #${rest.job.id}?`}
      returnTo={returnTo}
    >
      {open ? <Body {...rest} /> : null}
    </Dialog>
  );
}
