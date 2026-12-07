// "Import an ATT&CK release" (the canvas's AttackReleases artboard,
// `openOnLoad: import`): the version number and whether the release
// becomes the current one, sent with `POST /attack/imports`, which
// queues a job. What the form can tell itself it refuses under the
// field, as the artboard does; the service's conflict is beside the
// button, and an error it names the field for is under the field. A
// conflict also means the releases shown are out of date: they are read
// again, and nothing can be sent until they have answered.
import { useState, type FormEvent } from "react";
import { importAttackRelease, type Job } from "../api/client";
import { Sends, useMay } from "../campaigns/forms";
import type { Once } from "../campaigns/once";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import type { Placed } from "../errors/place";
import { fieldsOf, useWriter, WriteBeside, WriteNotice } from "../write/write";
import styles from "./attack.module.css";
import { checkVersion, currentHint, importBody, type Release } from "./words";

const PLACE = "import";

type Props = {
  releases: readonly Release[];
  current: string | null;
  /** The versions of the imports this page queued that have not ended. */
  queued: readonly string[];
  once: Once;
  guard: <T>(send: () => Promise<T>) => Promise<T>;
  /** The service said the page is out of date: nothing is sent. */
  withdrawn: boolean;
  tell: (what: string, placed: Placed) => void;
  onClose: () => void;
  onQueued: (job: Job, version: string, ticked: boolean, here: boolean) => void;
};

function Form({
  releases,
  current,
  queued,
  once,
  guard,
  withdrawn,
  tell,
  onClose,
  onQueued,
}: Props) {
  const { may } = useMay();
  const [typed, setTyped] = useState("");
  const [ticked, setTicked] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const write = useWriter({ what: "The import was not queued.", may, tell });
  // A request of this form that an earlier opening of it sent.
  const busy = write.busy || once.pending.has(PLACE);

  function send(event: FormEvent) {
    event.preventDefault();
    // Enter submits also where the button is not shown: nothing is sent then.
    if (busy || !may || withdrawn) return;
    const checked = checkVersion(typed, releases, queued);
    write.clear();
    if ("refusal" in checked) {
      setRefusal(checked.refusal);
      return;
    }
    setRefusal(null);
    const end = once.begin(PLACE);
    if (end === null) return;
    const { version } = checked;
    // A conflict says the list of releases is out of date: it is read again.
    const body = importBody(version, ticked);
    write.run(() => guard(() => importAttackRelease(body)).finally(end), {
      origin: { from: "form", fields: ["version"], needs: "operator" },
      done: (job, here) => onQueued(job, version, ticked, here),
    });
  }

  const under = refusal ?? fieldsOf(write.problem)["version"] ?? null;
  return (
    <form className={styles.form} onSubmit={send} noValidate>
      <WriteNotice problem={write.problem} />
      <p className={styles.dialogText}>
        Queues a job that downloads one Enterprise ATT&amp;CK release and stores its techniques.
        The release appears in the list when the job succeeds.
      </p>
      <label htmlFor="ar-ver" className={styles.label}>
        Version number
      </label>
      <input
        id="ar-ver"
        type="text"
        inputMode="decimal"
        placeholder="for example 20.1"
        maxLength={9}
        autoComplete="off"
        className={under !== null ? `${styles.input} ${styles.refused}` : styles.input}
        value={typed}
        readOnly={write.busy}
        aria-invalid={under !== null ? true : undefined}
        aria-describedby={under !== null ? "ar-ver-error" : undefined}
        onChange={(event) => {
          // What is typed while the request is under way would not be
          // what was sent.
          if (write.busy) return;
          setTyped(event.target.value);
          setRefusal(null);
          write.clear();
        }}
      />
      {under !== null ? (
        <div role="alert" id="ar-ver-error" className={styles.alert}>
          {under}
        </div>
      ) : null}
      <label className={styles.box}>
        <input
          id="ar-cur-box"
          type="checkbox"
          className={styles.check}
          checked={ticked}
          aria-describedby="ar-cur-hint"
          onChange={(event) => {
            if (write.busy) return;
            setTicked(event.target.checked);
          }}
        />
        Make it the current release when the import finishes
      </label>
      <p id="ar-cur-hint" className={styles.hint}>
        {currentHint(current)}
      </p>
      <div className={styles.foot}>
        <WriteBeside problem={write.problem} />
        <Button onClick={onClose}>Close</Button>
        {!withdrawn ? (
          <Sends>
            <Button type="submit" variant="primary" className={styles.go} aria-disabled={busy}>
              Queue import
            </Button>
          </Sends>
        ) : null}
      </div>
    </form>
  );
}

export function ImportDialog({ open, ...rest }: Props & { open: boolean }) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) rest.onClose();
      }}
      width={520}
      className={styles.dialog}
      title="Import an ATT&CK release"
    >
      {open ? <Form {...rest} /> : null}
    </Dialog>
  );
}
