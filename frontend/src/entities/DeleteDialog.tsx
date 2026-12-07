// "Delete this …?" (the canvas's draft artboard EntitiesDelete): says what
// goes with the entity and asks what becomes of the names that were
// resolved to it, before `DELETE /entities/{kind}/{id}`. Neither answer
// is chosen at first, and nothing is sent until one is.
//
// The delete is the entity panel's, not the dialog's: closed and opened
// again while its request is under way, the dialog still shows it as
// under way and sends no second one.
import { useId, useState } from "react";
import { deleteEntity, type EntityDeleted } from "../api/client";
import forms from "../campaigns/forms.module.css";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { Beside } from "../errors/Reading";
import { WriteBeside, WriteNotice, type Write } from "../write/write";
import styles from "./entities.module.css";
import {
  DELETE_AGAIN,
  DELETE_CHOOSE,
  DELETE_LEGEND,
  deleteIntro,
  deleteQuery,
  deleteReject,
  deleteTitle,
  type DeleteChoice,
  type EntityDetail,
} from "./words";

type Props = {
  entity: EntityDetail;
  may: boolean;
  /** The panel's writer of the delete. */
  write: Write;
  onClose: () => void;
  onDeleted: (choice: DeleteChoice, answer: EntityDeleted) => void;
};

function Body({ entity, may, write, onClose, onDeleted }: Props) {
  const ids = useId();
  const [choice, setChoice] = useState<DeleteChoice | null>(null);
  const [unchosen, setUnchosen] = useState(false);
  const reject = deleteReject(entity.kind);
  const options: { value: DeleteChoice; label: string; text: string }[] = [
    { value: "again", ...DELETE_AGAIN },
    { value: "reject", ...reject },
  ];

  function remove() {
    if (write.busy) return;
    if (choice === null) {
      setUnchosen(true);
      return;
    }
    write.run(() => deleteEntity(entity.kind, entity.id, deleteQuery(choice)), {
      origin: { from: "control", needs: "operator" },
      // The page decides whether it is still this entity's.
      done: (answer) => onDeleted(choice, answer),
    });
  }

  return (
    <>
      <WriteNotice problem={write.problem} />
      <p className={styles.dialogText}>{deleteIntro(entity)}</p>
      <fieldset className={styles.fates}>
        <legend className={styles.fatesLegend}>{DELETE_LEGEND}</legend>
        {options.map((option) => (
          <label
            key={option.value}
            htmlFor={`${ids}-${option.value}`}
            className={choice === option.value ? `${styles.fate} ${styles.fateOn}` : styles.fate}
          >
            <input
              id={`${ids}-${option.value}`}
              type="radio"
              name={`${ids}-fate`}
              checked={choice === option.value}
              aria-describedby={`${ids}-${option.value}-text`}
              onChange={() => {
                // What is chosen while the request is under way would not
                // be what was sent.
                if (write.busy) return;
                setChoice(option.value);
                setUnchosen(false);
                write.clear();
              }}
            />
            <span>
              <span className={styles.fateLabel}>{option.label}</span>
              <span id={`${ids}-${option.value}-text`} className={styles.fateText}>
                {option.text}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className={forms.foot}>
        {unchosen && choice === null ? <Beside>{DELETE_CHOOSE}</Beside> : null}
        <WriteBeside problem={write.problem} />
        {/* Not while the delete is under way: the entity may be gone already.
            Escape still closes the dialog, and the page says what came of it. */}
        <Button
          aria-disabled={write.busy}
          onClick={() => {
            if (!write.busy) onClose();
          }}
        >
          Keep the entity
        </Button>
        {may ? (
          <Button variant="danger" aria-disabled={write.busy} onClick={remove}>
            Delete
          </Button>
        ) : null}
      </div>
    </>
  );
}

export function DeleteDialog({ open, ...body }: Props & { open: boolean }) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) body.onClose();
      }}
      width={600}
      title={deleteTitle(body.entity.kind)}
    >
      {open ? <Body {...body} /> : null}
    </Dialog>
  );
}
