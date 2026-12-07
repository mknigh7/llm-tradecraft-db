// The key dialog: the fifth place an error is shown (the canvas's Errors
// sheet; design 8.6, "Unsaved text when the key stops working"). A 401
// opens it over the page, which stays as it was underneath. It holds the
// key page's form in its "key stopped working" state. It can be closed,
// so that unsaved text can be read and copied; the header then says "No
// key" and opens it again.
import { Dialog, DialogClose } from "../components/Dialog";
import { buttonClass } from "../components/Button";
import { KeyForm } from "./KeyForm";
import styles from "./key.module.css";
import { HEADING, LEAD } from "./words";

export function KeyDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} width={520} title={HEADING.again}>
      <p className={styles.lead}>{LEAD.again}</p>
      <KeyForm>
        {({ problem, field, submit, kept }) => (
          <>
            {problem}
            {field}
            {kept}
            <div className={styles.foot}>
              <DialogClose className={buttonClass("quiet")}>Close</DialogClose>
              {submit}
            </div>
          </>
        )}
      </KeyForm>
    </Dialog>
  );
}
