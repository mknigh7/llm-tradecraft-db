// "Edit report details" (the canvas's ReportDetail, `dialog: edit
// details`): the title, the publisher and the publication date, saved
// with `PATCH /reports/{id}`. Only what was changed is sent: the route
// leaves alone a field that is left out and clears one given as null.
import { useState, type FormEvent, type RefObject } from "react";
import { updateReport } from "../api/client";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { Field } from "../components/parts";
import { detailsOf, detailsPatch, unchanged, withDetails, type Details } from "./changes";
import { useReport } from "./ReportShell";
import styles from "./report.module.css";
import { fieldsOf, useUnsaved, useWrite, WriteBeside, WriteNotice, Writes } from "./write";

const FIELDS = ["title", "publisher", "published_on"] as const;

function Form({ onClose }: { onClose: () => void }) {
  const { id, report, amend, reload } = useReport();
  // The details as they were when the dialog opened: a poll does not
  // replace what is being typed (design 8.6).
  const [before] = useState<Details>(() => detailsOf(report));
  const [now, setNow] = useState<Details>(before);
  const write = useWrite("The details were not saved.");
  const patch = detailsPatch(before, now);
  useUnsaved("details", !unchanged(patch));

  function save(event: FormEvent) {
    event.preventDefault();
    if (unchanged(patch)) {
      onClose();
      return;
    }
    write.run(() => updateReport(id, patch), {
      origin: { from: "form", fields: FIELDS, needs: "operator" },
      done: (answer, here) => {
        amend((shown) => withDetails(shown, answer));
        reload("report");
        if (here) onClose();
      },
    });
  }

  const under = fieldsOf(write.problem);
  const set = (name: keyof Details) => (event: { target: { value: string } }) =>
    setNow((typed) => ({ ...typed, [name]: event.target.value }));
  return (
    <form className={styles.dialogForm} onSubmit={save} noValidate>
      <WriteNotice problem={write.problem} />
      <p className={styles.dialogText}>
        These are the details shown with the report. The text, its line numbers and the evidence
        are not changed.
      </p>
      <Field label="Title" error={under["title"]}>
        {(control) => <input {...control} type="text" value={now.title} onChange={set("title")} />}
      </Field>
      <Field label="Publisher" error={under["publisher"]}>
        {(control) => (
          <input {...control} type="text" value={now.publisher} onChange={set("publisher")} />
        )}
      </Field>
      <div className={styles.short}>
        <Field label="Published on" error={under["published_on"]}>
          {(control) => (
            <input
              {...control}
              type="date"
              value={now.published_on}
              onChange={set("published_on")}
            />
          )}
        </Field>
      </div>
      <div className={styles.dialogFoot}>
        <WriteBeside problem={write.problem} />
        <Button onClick={onClose}>Cancel</Button>
        <Writes>
          <Button type="submit" variant="primary" aria-disabled={write.busy}>
            Save
          </Button>
        </Writes>
      </div>
    </form>
  );
}

export function EditDialog({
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
      title="Edit report details"
      returnTo={returnTo}
    >
      {open ? <Form onClose={onClose} /> : null}
    </Dialog>
  );
}
