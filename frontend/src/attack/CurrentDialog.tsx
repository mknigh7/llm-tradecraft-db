// "Make ATT&CK 19.1 the current release?" (the canvas's AttackReleases
// artboard, `openOnLoad: make current`): asks before `POST
// /attack/versions/{version}/current`, since the current release is
// what new mappings and the technique filters of search are read
// against.
import { makeAttackCurrent, type AttackVersion } from "../api/client";
import { Sends, useMay } from "../campaigns/forms";
import type { Once } from "../campaigns/once";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import type { Placed } from "../errors/place";
import { useWriter, WriteBeside, WriteNotice } from "../write/write";
import styles from "./attack.module.css";
import { makeCurrentNote, makeCurrentText, type Release } from "./words";

type Props = {
  /** The release to make current. */
  target: string;
  releases: readonly Release[];
  current: string | null;
  once: Once;
  guard: <T>(send: () => Promise<T>) => Promise<T>;
  /** The service said the page is out of date: nothing is sent. */
  withdrawn: boolean;
  tell: (what: string, placed: Placed) => void;
  onClose: () => void;
  onMade: (release: AttackVersion, here: boolean) => void;
};

function Body({ target, releases, current, once, guard, withdrawn, tell, onClose, onMade }: Props) {
  const { may } = useMay();
  const write = useWriter({ what: `ATT&CK ${target} was not made current.`, may, tell });
  const place = `current:${target}`;
  const busy = write.busy || once.pending.has(place);
  // The release as the list has it now: it may have gone, or be current already.
  const listed = releases.find((one) => one.version === target);
  const offered = listed !== undefined && !listed.is_current;

  function make() {
    if (busy || !may || withdrawn || !offered) return;
    const end = once.begin(place);
    if (end === null) return;
    write.run(() => guard(() => makeAttackCurrent(target)).finally(end), {
      origin: { from: "control", needs: "operator" },
      done: onMade,
    });
  }

  return (
    <>
      <WriteNotice problem={write.problem} />
      <p className={styles.dialogText}>{makeCurrentText(target, current)}</p>
      <p className={styles.dialogNote}>{makeCurrentNote(target)}</p>
      {!offered ? (
        <p role="status" className={styles.dialogText}>
          {listed === undefined
            ? `ATT&CK ${target} is not among the imported releases.`
            : `ATT&CK ${target} is the current release already.`}
        </p>
      ) : null}
      <div className={styles.foot}>
        <WriteBeside problem={write.problem} />
        <Button onClick={onClose}>{current !== null ? `Keep ${current}` : "Not now"}</Button>
        {offered && !withdrawn ? (
          <Sends>
            <Button variant="primary" className={styles.go} aria-disabled={busy} onClick={make}>
              Make {target} current
            </Button>
          </Sends>
        ) : null}
      </div>
    </>
  );
}

export function CurrentDialog({ target, ...rest }: Omit<Props, "target"> & { target: string | null }) {
  return (
    <Dialog
      open={target !== null}
      onOpenChange={(next) => {
        if (!next) rest.onClose();
      }}
      width={520}
      className={styles.dialog}
      title={`Make ATT&CK ${target ?? ""} the current release?`}
    >
      {target !== null ? <Body target={target} {...rest} /> : null}
    </Dialog>
  );
}
