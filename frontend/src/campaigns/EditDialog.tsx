// "Edit campaign" (the canvas's Campaign artboard, `openOnLoad: edit`):
// name, period, objective and status, saved with `PATCH /campaigns/{id}`.
// Only what differs from what the dialog opened with is sent; an emptied
// objective is sent as null. The form refuses what the artboard's does
// before anything is sent; a name in use is the service's conflict,
// under the name field.
import { useEffect, useState, type FormEvent, type RefObject } from "react";
import { updateCampaign } from "../api/client";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { fieldsOf, useWriter, WriteBeside, WriteNotice } from "../write/write";
import { useCampaign } from "./CampaignPage";
import { FormField, Sends } from "./forms";
import styles from "./forms.module.css";
import {
  checkForm,
  editPatch,
  FIELDS,
  formOf,
  periodMessage,
  STATUS_NOTE,
  STATUSES,
  typed,
  unchanged,
  withDetails,
  type Form,
  type Refusal,
} from "./words";

const PLACE = "edit";

function EditForm({ onClose, onSaved }: { onClose: () => void; onSaved: (changed: boolean) => void }) {
  const { id, campaign, may, amend, reload, guard, withdrawn, once, tell, unsaved } = useCampaign();
  // The campaign as it was when the dialog opened: a poll does not
  // replace what is being typed (design 8.6).
  const [before] = useState<Form>(() => formOf(campaign));
  const [form, setForm] = useState<Form>(before);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const write = useWriter({ what: "The campaign was not saved.", may, tell });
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
    const refused = checkForm(form);
    setRefusal(refused);
    write.clear();
    if (refused !== null) return;
    const patch = editPatch(before, form);
    if (unchanged(patch)) {
      onClose();
      return;
    }
    const end = once.begin(PLACE);
    if (end === null) return;
    write.run(() => guard(() => updateCampaign(id, patch)).finally(end), {
      origin: { from: "form", fields: FIELDS, needs: "operator" },
      done: (answer, here) => {
        amend((shown) => withDetails(shown, answer));
        reload();
        onSaved(true);
        if (here) onClose();
      },
    });
  }

  // What is typed while this form's request is under way would not be
  // what was sent: the fields are held until it has answered.
  const set =
    (name: "name" | "start" | "end" | "objective") =>
    (event: { target: { value: string } }) => {
      if (write.busy) return;
      setForm((typedIn) => ({ ...typedIn, [name]: event.target.value }));
      setRefusal(null);
      write.clear();
    };
  const under = fieldsOf(write.problem);
  const period = refusal?.under === "period" ? refusal.text : periodMessage(under);
  // The artboard outlines both dates for a refusal of the period.
  const periodRefused = (name: "period_start" | "period_end") =>
    refusal?.under === "period" || under[name] !== undefined;
  return (
    <form className={styles.form} onSubmit={save} noValidate>
      <WriteNotice problem={write.problem} />
      <FormField label="Name" error={refusal?.under === "name" ? refusal.text : under["name"]}>
        {(control) => (
          <input {...control} type="text" value={form.name} readOnly={write.busy} onChange={set("name")} />
        )}
      </FormField>
      <div className={styles.period}>
        <FormField
          label="Period start"
          refused={periodRefused("period_start")}
          describedBy="edit-period"
        >
          {(control) => (
            <input {...control} type="date" value={form.start} readOnly={write.busy} onChange={set("start")} />
          )}
        </FormField>
        <FormField label="Period end" refused={periodRefused("period_end")} describedBy="edit-period">
          {(control) => (
            <input {...control} type="date" value={form.end} readOnly={write.busy} onChange={set("end")} />
          )}
        </FormField>
      </div>
      {period !== null ? (
        <div role="alert" id="edit-period" className={styles.under}>
          {period}
        </div>
      ) : null}
      <FormField
        label="Objective"
        help="Optional. One or two sentences on what the campaign tests."
        error={under["objective"]}
      >
        {(control) => (
          <textarea
            {...control}
            rows={4}
            value={form.objective}
            readOnly={write.busy}
            onChange={set("objective")}
          />
        )}
      </FormField>
      <div className={styles.statusBlock}>
        <div id="edit-status" className={styles.statusLabel}>
          Status
        </div>
        <div role="group" aria-labelledby="edit-status" className={styles.statuses}>
          {STATUSES.map((status) => (
            <button
              key={status}
              type="button"
              className={styles.status}
              aria-pressed={form.status === status}
              aria-disabled={write.busy}
              onClick={() => {
                if (write.busy) return;
                setForm((typedIn) => ({ ...typedIn, status }));
                write.clear();
              }}
            >
              {status}
            </button>
          ))}
        </div>
        <p className={styles.statusNote}>{STATUS_NOTE[form.status]}</p>
      </div>
      {under["status"] !== undefined ? (
        <div role="alert" className={styles.under}>
          {under["status"]}
        </div>
      ) : null}
      <div className={styles.foot}>
        <WriteBeside problem={write.problem} />
        <Button variant="quiet" onClick={onClose}>
          Discard changes
        </Button>
        <Sends>
          {withdrawn ? null : (
            <Button type="submit" variant="primary" className={styles.go} aria-disabled={busy}>
              Save campaign
            </Button>
          )}
        </Sends>
      </div>
    </form>
  );
}

export function EditDialog({
  open,
  onClose,
  onSaved,
  returnTo,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (changed: boolean) => void;
  returnTo: RefObject<HTMLElement | null>;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      width={560}
      title="Edit campaign"
      description="Linked reports and behaviors are not changed here, and briefs already drafted stay as they were written."
      returnTo={returnTo}
    >
      {open ? <EditForm onClose={onClose} onSaved={onSaved} /> : null}
    </Dialog>
  );
}
