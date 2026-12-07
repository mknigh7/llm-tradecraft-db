// "Delete this report?" (the canvas's ReportDetail, `dialog: delete`):
// says what goes with the report and asks before `DELETE /reports/{id}`.
// When the service has deleted it, the page goes to Reports.
import type { RefObject } from "react";
import { deleteReport } from "../api/client";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { useReport } from "./ReportShell";
import styles from "./report.module.css";
import { deleteLines, reportTitle } from "./words";
import { useWrite, WriteBeside, WriteNotice, Writes } from "./write";

function Body({ onClose }: { onClose: () => void }) {
  const { id, report, leave } = useReport();
  const write = useWrite("The report was not deleted.");

  function remove() {
    write.run(() => deleteReport(id), {
      origin: { from: "control", needs: "operator" },
      // Asked for here, so it is done whether or not the dialog is still open.
      done: () => leave(),
    });
  }

  return (
    <>
      <WriteNotice problem={write.problem} />
      <p className={styles.dialogText}>
        "{reportTitle(report)}" is removed for good. This cannot be undone.
      </p>
      <ul className={styles.bullets}>
        {deleteLines(report).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <div className={styles.dialogFoot}>
        <WriteBeside problem={write.problem} />
        <Button onClick={onClose}>Keep the report</Button>
        <Writes>
          <Button variant="danger" aria-disabled={write.busy} onClick={remove}>
            Delete report
          </Button>
        </Writes>
      </div>
    </>
  );
}

export function DeleteDialog({
  open,
  onClose,
  returnTo,
}: {
  open: boolean;
  onClose: () => void;
  returnTo?: RefObject<HTMLElement | null>;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      width={560}
      title="Delete this report?"
      returnTo={returnTo}
    >
      {open ? <Body onClose={onClose} /> : null}
    </Dialog>
  );
}
