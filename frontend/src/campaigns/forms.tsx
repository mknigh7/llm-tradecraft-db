// What the campaign forms and dialogs share: a field as the artboards
// draw it, the line that stands for a form's buttons under a key that
// cannot write, and the words of a failure that has to be said on the
// page because the dialog it was made from is closed.
import { useId, type ReactNode } from "react";
import { useCan, useSession } from "../app/session";
import { Button } from "../components/Button";
import { Cannot } from "../components/parts";
import type { Placed } from "../errors/place";
import { Beside, Notice } from "../errors/Reading";
import styles from "./forms.module.css";

export type Control = {
  id: string;
  className: string;
  "aria-invalid": true | undefined;
  "aria-describedby": string | undefined;
};

/** A label over its control. `refused` outlines the control in red;
    `error` is the message that stands under it. */
export function FormField({
  label,
  help,
  refused = false,
  error,
  describedBy,
  children,
}: {
  label: string;
  help?: string;
  refused?: boolean;
  error?: string | null;
  /** The ID of a message that stands elsewhere and is about this field. */
  describedBy?: string;
  children: (control: Control) => ReactNode;
}) {
  const id = useId();
  const said = error !== undefined && error !== null && error !== "";
  const invalid = refused || said;
  return (
    <>
      <label htmlFor={id} className={styles.field}>
        {label}
        {help !== undefined ? <span className={styles.help}>{help}</span> : null}
        {children({
          id,
          className: invalid ? `${styles.input} ${styles.refused}` : `${styles.input}`,
          "aria-invalid": invalid ? true : undefined,
          "aria-describedby": said ? `${id}-error` : describedBy,
        })}
      </label>
      {said ? (
        <div role="alert" id={`${id}-error`} className={styles.under}>
          {error}
        </div>
      ) : null}
    </>
  );
}

/** Why the key in use cannot change a campaign. */
export function useMay(): { may: boolean; why: string; noKey: boolean } {
  const session = useSession();
  const may = useCan("operator");
  return {
    may,
    noKey: session.key === null,
    why:
      session.key === null
        ? "No key is in use, so nothing can be changed here."
        : "This key cannot change anything here: an operator key is needed.",
  };
}

/** The buttons of a form that writes, or the line that says why the key
    in use cannot, with the way to the key dialog when there is no key:
    the header's way to it is behind the dialog. What was typed stays. */
export function Sends({ children }: { children: ReactNode }) {
  const session = useSession();
  const { may, why, noKey } = useMay();
  if (may) return <>{children}</>;
  return (
    <>
      <Cannot>{why}</Cannot>
      {noKey ? <Button onClick={session.ask}>Enter a key</Button> : null}
    </>
  );
}

/** What a write came to after the place it was made from was closed. */
export type Said = { kind: "notice"; head: string; text: string } | { kind: "refused"; text: string };

export function saidOf(what: string, placed: Placed): Said | null {
  if (placed.place === "notice") return { kind: "notice", head: placed.head, text: placed.text };
  if (placed.place === "control") return { kind: "refused", text: `${what} ${placed.text}` };
  if (placed.place === "fields") {
    const parts = [what, ...Object.values(placed.fields), placed.beside ?? ""];
    return { kind: "refused", text: parts.filter((part) => part !== "").join(" ") };
  }
  return null;
}

export function SaidNotice({ said }: { said: Said | null }) {
  return said?.kind === "notice" ? <Notice head={said.head} text={said.text} /> : null;
}

export function SaidRefusal({ said }: { said: Said | null }) {
  return said?.kind === "refused" ? (
    <div className={styles.said}>
      <Beside>{said.text}</Beside>
    </div>
  ) : null;
}
