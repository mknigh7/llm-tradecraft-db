// "Rename" on a cluster (the canvas's Clusters artboard draws the button
// and no form): the name, saved with `PATCH /clusters/{id}`. A name in
// use, ignoring case, is the service's conflict, under the field.
import { useEffect, useState, type FormEvent } from "react";
import { updateCluster, type Cluster } from "../api/client";
import { FormField, Sends, useMay } from "../campaigns/forms";
import forms from "../campaigns/forms.module.css";
import type { Once } from "../campaigns/once";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { fieldsOf, useWriter, WriteBeside, WriteNotice } from "../write/write";
import { checkName, MAX_NAME } from "./words";

const PLACE = "rename";

type Props = {
  id: number;
  name: string;
  onClose: () => void;
  onRenamed: (row: Cluster) => void;
  once: Once;
  guard: <T>(send: () => Promise<T>) => Promise<T>;
  /** The service said the page is out of date: nothing is sent. */
  withdrawn: boolean;
  unsaved: (name: string, when: boolean) => void;
};

function RenameForm({ id, name, onClose, onRenamed, once, guard, withdrawn, unsaved }: Props) {
  const { may } = useMay();
  // The name as it was when the dialog opened: a read made meanwhile
  // does not replace what is being typed.
  const [before] = useState(name);
  const [typed, setTyped] = useState(before);
  const [refusal, setRefusal] = useState<string | null>(null);
  const write = useWriter({ what: "The cluster was not renamed.", may });
  const busy = write.busy || once.pending.has(PLACE);
  const changed = typed !== before;
  useEffect(() => {
    unsaved(PLACE, changed);
    return () => unsaved(PLACE, false);
  }, [changed, unsaved]);

  function save(event: FormEvent) {
    event.preventDefault();
    // Enter submits also where the button is not shown: nothing is sent then.
    if (busy || !may || withdrawn) return;
    const checked = checkName(typed);
    write.clear();
    if ("refusal" in checked) {
      setRefusal(checked.refusal);
      return;
    }
    setRefusal(null);
    if (checked.name === before) {
      onClose();
      return;
    }
    const end = once.begin(PLACE);
    if (end === null) return;
    write.run(() => guard(() => updateCluster(id, { name: checked.name })).finally(end), {
      origin: { from: "form", fields: ["name"], needs: "operator" },
      done: (row, here) => {
        onRenamed(row);
        if (here) onClose();
      },
    });
  }

  return (
    <form className={forms.form} onSubmit={save} noValidate>
      <WriteNotice problem={write.problem} />
      <FormField label="Name" error={refusal ?? fieldsOf(write.problem)["name"]}>
        {(control) => (
          <input
            {...control}
            type="text"
            maxLength={MAX_NAME}
            value={typed}
            readOnly={write.busy}
            onChange={(event) => {
              // What is typed while the request is under way would not
              // be what was sent.
              if (write.busy) return;
              setTyped(event.target.value);
              setRefusal(null);
              write.clear();
            }}
          />
        )}
      </FormField>
      <div className={forms.foot}>
        <WriteBeside problem={write.problem} />
        <Button variant="quiet" onClick={onClose}>
          Cancel
        </Button>
        {withdrawn ? null : (
          <Sends>
            <Button type="submit" variant="primary" className={forms.go} aria-disabled={busy}>
              Rename
            </Button>
          </Sends>
        )}
      </div>
    </form>
  );
}

export function RenameDialog({ open, ...rest }: Props & { open: boolean }) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) rest.onClose();
      }}
      width={520}
      title="Rename cluster"
      description="Another cluster cannot have the same name, ignoring case."
    >
      {open ? <RenameForm {...rest} /> : null}
    </Dialog>
  );
}
