// Small shared parts (parts.module.css): the panel, the label over a
// group, the table, the back link, and a field with its label, help and
// error.
import { useId, type ReactNode, type TdHTMLAttributes, type ThHTMLAttributes } from "react";
import { Link } from "react-router";
import { Under } from "../errors/Reading";
import styles from "./parts.module.css";

const join = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");

/** A panel. `padded` gives it the artboards' inner space; a panel that
    holds a table has none and scrolls sideways. */
function Panel({
  children,
  padded = false,
  scroll = false,
  className,
}: {
  children: ReactNode;
  padded?: boolean;
  scroll?: boolean;
  className?: string;
}) {
  return (
    <div className={join(styles.panel, padded && styles.padded, scroll && styles.scroll, className)}>
      {children}
    </div>
  );
}

/** The small upper-case label over a group. */
export function Overline({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h2 id={id} className={styles.overline}>
      {children}
    </h2>
  );
}

/** A table in its panel. `head` is the cells of the heading row (`Th`),
    the children are the rows. */
export function Table({
  head,
  children,
  label,
  className,
}: {
  head: ReactNode;
  children: ReactNode;
  /** What the table lists, for a screen reader. */
  label?: string;
  /** A class for the table, for a least width. */
  className?: string;
}) {
  return (
    <Panel scroll>
      <table className={join(styles.table, className)} aria-label={label}>
        <thead>
          <tr>{head}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </Panel>
  );
}

export function Th({
  right = false,
  ...rest
}: ThHTMLAttributes<HTMLTableCellElement> & { right?: boolean }) {
  return <th scope="col" className={right ? styles.right : undefined} {...rest} />;
}

export function Td({
  right = false,
  mono = false,
  ...rest
}: TdHTMLAttributes<HTMLTableCellElement> & {
  right?: boolean;
  /** A date, a number or an ID. */
  mono?: boolean;
}) {
  return <td className={join(right && styles.right, mono && styles.mono) || undefined} {...rest} />;
}

/** The link to the page above, on a page one level down: "← Campaigns". */
export function BackLink({ to, children }: { to: string; children: string }) {
  return (
    <Link to={to} className={styles.back}>
      ← {children}
    </Link>
  );
}

/** What a field's control needs to be tied to its label, help and error. */
export type Control = {
  id: string;
  "aria-describedby": string | undefined;
  "aria-invalid": true | undefined;
  className: string;
};

/** A field: its label, the control, help text and the service's message
    under it (Errors, place 3). The control is given what ties it to them:
    `<Field label="Name" error={errors.name}>{(control) => <input {...control} />}</Field>` */
export function Field({
  label,
  help,
  error,
  children,
}: {
  label: string;
  help?: ReactNode;
  /** The message under the field, or nothing. */
  error?: string | null;
  children: (control: Control) => ReactNode;
}) {
  const id = useId();
  const refused = error !== undefined && error !== null && error !== "";
  const described = [help !== undefined && `${id}-help`, refused && `${id}-error`]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      {children({
        id,
        "aria-describedby": described === "" ? undefined : described,
        "aria-invalid": refused ? true : undefined,
        className: join(styles.input, refused && styles.invalid),
      })}
      {help !== undefined ? (
        <p id={`${id}-help`} className={styles.help}>
          {help}
        </p>
      ) : null}
      {refused ? <Under id={`${id}-error`}>{error}</Under> : null}
    </div>
  );
}

/** Says why something on the page cannot be done with the key in use:
    text that stays to be read and copied but cannot be saved (design 8.6). */
export function Cannot({ children }: { children: ReactNode }) {
  return (
    <p role="status" className={styles.cannot}>
      {children}
    </p>
  );
}
