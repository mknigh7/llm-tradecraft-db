// "Remap reports to ATT&CK 20.1?" (the canvas's AttackReleases artboard,
// `openOnLoad: remap`): the rules of the remap (design 8.5), and `POST
// /attack/remaps`, which queues one job for each report whose mappings
// are on an older release. No answer says beforehand how many reports
// that is, so the title names none.
import { remapAttackMappings, type Remap } from "../api/client";
import { Sends, useMay } from "../campaigns/forms";
import type { Once } from "../campaigns/once";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import type { Placed } from "../errors/place";
import { useWriter, WriteBeside, WriteNotice } from "../write/write";
import styles from "./attack.module.css";
import { remapLead, remapLines } from "./words";

/** The one place a remap is sent from, the dialog and "Queue the remap
    again" alike: one request at a time. */
export const REMAP = "remap";

type Props = {
  current: string;
  older: readonly string[];
  once: Once;
  guard: <T>(send: () => Promise<T>) => Promise<T>;
  /** The service said the page is out of date: nothing is sent. */
  withdrawn: boolean;
  tell: (what: string, placed: Placed) => void;
  onClose: () => void;
  onQueued: (answer: Remap, here: boolean) => void;
};

function Body({ current, older, once, guard, withdrawn, tell, onClose, onQueued }: Props) {
  const { may } = useMay();
  const write = useWriter({ what: "The remap was not queued.", may, tell });
  const busy = write.busy || once.pending.has(REMAP);

  function queue() {
    if (busy || !may || withdrawn) return;
    const end = once.begin(REMAP);
    if (end === null) return;
    write.run(() => guard(() => remapAttackMappings()).finally(end), {
      origin: { from: "control", needs: "operator" },
      done: onQueued,
    });
  }

  return (
    <>
      <WriteNotice problem={write.problem} />
      <p className={styles.dialogText}>{remapLead(current, older)}</p>
      <ul className={styles.rules}>
        {remapLines(current, older).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className={styles.dialogNote}>
        To have the model map a report against {current} from scratch instead, re-run technique
        mapping on that report's page.
      </p>
      <div className={styles.foot}>
        <WriteBeside problem={write.problem} />
        <Button onClick={onClose}>Not now</Button>
        {!withdrawn ? (
          <Sends>
            <Button variant="primary" className={styles.go} aria-disabled={busy} onClick={queue}>
              Queue remap
            </Button>
          </Sends>
        ) : null}
      </div>
    </>
  );
}

export function RemapDialog({ open, ...rest }: Props & { open: boolean }) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) rest.onClose();
      }}
      width={600}
      className={`${styles.dialog} ${styles.remapDialog}`}
      title={`Remap reports to ATT&CK ${rest.current}?`}
    >
      {open ? <Body {...rest} /> : null}
    </Dialog>
  );
}
