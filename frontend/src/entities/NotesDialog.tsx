// "Edit" on an entity's notes (the canvas's Entities artboard draws the
// button and no form): the notes on whether we can use it and, for a
// tool, what kind of tool it is, saved with `PATCH /entities/{kind}/{id}`.
// A tool is sent both fields, another entity the notes alone; "not set"
// and no text are sent as null.
import { useEffect, useState, type FormEvent } from "react";
import { updateEntity } from "../api/client";
import { FormField, Sends, useMay } from "../campaigns/forms";
import forms from "../campaigns/forms.module.css";
import type { Once } from "../campaigns/once";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { fieldsOf, useWriter, WriteBeside, WriteNotice } from "../write/write";
import {
  formOf,
  notesPatch,
  notesTitle,
  TOOL_KIND,
  TOOL_KINDS,
  typed,
  type EntityDetail,
  type NotesForm,
  type ToolKind,
} from "./words";

const PLACE = "notes";
const FIELDS = ["tool_kind", "reproducibility_notes"] as const;

type Props = {
  entity: EntityDetail;
  onClose: () => void;
  once: Once;
  guard: <T>(send: () => Promise<T>) => Promise<T>;
  /** The service said the entity is not what the page shows: nothing
      is sent until it has been read again. */
  withdrawn: boolean;
  amend: (change: (entity: EntityDetail) => EntityDetail) => void;
  reload: () => void;
  unsaved: (name: string, when: boolean) => void;
};

function NotesForm({ entity, onClose, once, guard, withdrawn, amend, reload, unsaved }: Props) {
  const { may } = useMay();
  // The entity as it was when the dialog opened: a read made meanwhile
  // does not replace what is being typed.
  const [before] = useState<NotesForm>(() => formOf(entity));
  const [form, setForm] = useState<NotesForm>(before);
  const write = useWriter({ what: "The notes were not saved.", may });
  const busy = write.busy || once.pending.has(PLACE);
  const changed = typed(before, form);
  useEffect(() => {
    unsaved(PLACE, changed);
    return () => unsaved(PLACE, false);
  }, [changed, unsaved]);

  function save(event: FormEvent) {
    event.preventDefault();
    // Enter submits also where the button is not shown: nothing is sent then.
    if (busy || !may || withdrawn) return;
    write.clear();
    if (!changed) {
      onClose();
      return;
    }
    const end = once.begin(PLACE);
    if (end === null) return;
    write.run(
      () => guard(() => updateEntity(entity.kind, entity.id, notesPatch(entity.kind, form))).finally(end),
      {
        origin: { from: "form", fields: FIELDS, needs: "operator" },
        done: (answer, here) => {
          amend(() => answer);
          reload();
          if (here) onClose();
        },
      },
    );
  }

  const under = fieldsOf(write.problem);
  return (
    <form className={forms.form} onSubmit={save} noValidate>
      <WriteNotice problem={write.problem} />
      {entity.kind === "tool" ? (
        <FormField label="Tool kind" error={under["tool_kind"]}>
          {(control) => (
            <select
              {...control}
              value={form.toolKind}
              onChange={(event) => {
                // What is chosen while the request is under way would not
                // be what was sent.
                if (write.busy) return;
                setForm((now) => ({ ...now, toolKind: event.target.value as ToolKind | "" }));
                write.clear();
              }}
            >
              <option value="">not set</option>
              {TOOL_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {TOOL_KIND[kind]}
                </option>
              ))}
            </select>
          )}
        </FormField>
      ) : null}
      <FormField
        label="Reproducibility notes"
        help="Whether we can legally and practically use it."
        error={under["reproducibility_notes"]}
      >
        {(control) => (
          <textarea
            {...control}
            rows={5}
            value={form.notes}
            readOnly={write.busy}
            onChange={(event) => {
              if (write.busy) return;
              setForm((now) => ({ ...now, notes: event.target.value }));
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
              Save
            </Button>
          </Sends>
        )}
      </div>
    </form>
  );
}

export function NotesDialog({ open, ...rest }: Props & { open: boolean }) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) rest.onClose();
      }}
      width={560}
      title={notesTitle(rest.entity.kind)}
      description={rest.entity.name}
    >
      {open ? <NotesForm {...rest} /> : null}
    </Dialog>
  );
}
