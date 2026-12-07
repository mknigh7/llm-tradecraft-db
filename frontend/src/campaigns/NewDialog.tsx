// "New campaign" (the canvas's Campaigns artboard, `startWithDialogOpen`):
// name, period, objective and status, sent as `POST /campaigns`. The
// form refuses what the artboard's does before anything is sent; a name
// in use is the service's conflict, under the name field.
import { useEffect, useState, type FormEvent } from "react";
import { createCampaign, type Campaign } from "../api/client";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import type { Placed } from "../errors/place";
import { fieldsOf, useWriter, WriteBeside, WriteNotice } from "../write/write";
import { FormField, Sends, useMay } from "./forms";
import styles from "./forms.module.css";
import type { Once } from "./once";
import {
  checkForm,
  createBody,
  EMPTY_FORM,
  FIELDS,
  periodMessage,
  STATUSES,
  typed,
  type Form,
  type Refusal,
  type Status,
} from "./words";

const PLACE = "create";

function NewForm({
  onClose,
  onCreated,
  once,
  tell,
  unsaved,
}: {
  onClose: () => void;
  onCreated: (campaign: Campaign, here: boolean) => void;
  once: Once;
  tell: (what: string, placed: Placed) => void;
  unsaved: (when: boolean) => void;
}) {
  const { may } = useMay();
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const write = useWriter({ what: "The campaign was not created.", may, tell });
  // A request of this form that an earlier opening of the dialog sent.
  const busy = write.busy || once.pending.has(PLACE);
  const changed = typed(EMPTY_FORM, form);
  useEffect(() => {
    unsaved(changed);
    return () => unsaved(false);
  }, [changed, unsaved]);

  function create(event: FormEvent) {
    event.preventDefault();
    // Enter submits also where the button is hidden: nothing is sent then.
    if (busy || !may) return;
    const refused = checkForm(form);
    setRefusal(refused);
    write.clear();
    if (refused !== null) return;
    const end = once.begin(PLACE);
    if (end === null) return;
    write.run(() => createCampaign(createBody(form)).finally(end), {
      origin: { from: "form", fields: FIELDS, needs: "operator" },
      done: (campaign, here) => {
        onCreated(campaign, here);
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
      setForm((before) => ({ ...before, [name]: event.target.value }));
      setRefusal(null);
      write.clear();
    };
  const under = fieldsOf(write.problem);
  const outlined = (name: (typeof FIELDS)[number]) =>
    (refusal?.outlined.includes(name) ?? false) || under[name] !== undefined;
  const periodSaid = refusal?.under === "period" ? refusal.text : periodMessage(under);
  return (
    <form className={styles.form} onSubmit={create} noValidate>
      <WriteNotice problem={write.problem} />
      <FormField
        label="Name"
        error={refusal?.under === "name" ? refusal.text : under["name"]}
      >
        {(control) => (
          <input
            {...control}
            type="text"
            placeholder="December 2026 · "
            value={form.name}
            readOnly={write.busy}
            onChange={set("name")}
          />
        )}
      </FormField>
      <div className={styles.period}>
        <FormField label="Period start" refused={outlined("period_start")} describedBy="new-period">
          {(control) => (
            <input {...control} type="date" value={form.start} readOnly={write.busy} onChange={set("start")} />
          )}
        </FormField>
        <FormField label="Period end" refused={outlined("period_end")} describedBy="new-period">
          {(control) => (
            <input {...control} type="date" value={form.end} readOnly={write.busy} onChange={set("end")} />
          )}
        </FormField>
      </div>
      {periodSaid !== null ? (
        <div role="alert" id="new-period" className={styles.under}>
          {periodSaid}
        </div>
      ) : null}
      <FormField label="Objective" error={under["objective"]}>
        {(control) => (
          <textarea
            {...control}
            rows={3}
            value={form.objective}
            readOnly={write.busy}
            onChange={set("objective")}
          />
        )}
      </FormField>
      <FormField label="Status" error={under["status"]}>
        {(control) => (
          <select
            {...control}
            value={form.status}
            onChange={(event) => {
              if (write.busy) return;
              setForm((before) => ({ ...before, status: event.target.value as Status }));
              write.clear();
            }}
          >
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        )}
      </FormField>
      <div className={styles.foot}>
        <WriteBeside problem={write.problem} />
        <Button variant="quiet" onClick={onClose}>
          Cancel
        </Button>
        <Sends>
          <Button type="submit" variant="primary" className={styles.go} aria-disabled={busy}>
            Create campaign
          </Button>
        </Sends>
      </div>
    </form>
  );
}

export function NewDialog({
  open,
  onClose,
  ...rest
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (campaign: Campaign, here: boolean) => void;
  once: Once;
  tell: (what: string, placed: Placed) => void;
  unsaved: (when: boolean) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      width={560}
      title="New campaign"
      description="You link reports and behaviors after the campaign is created."
    >
      {open ? <NewForm onClose={onClose} {...rest} /> : null}
    </Dialog>
  );
}
