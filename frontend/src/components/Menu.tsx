// The menu of the artboards ("⋯" on a report), on Base UI's (design 8.6):
// arrow keys, Enter, Escape, and focus back on the button.
import { Menu as Base } from "@base-ui/react/menu";
import type { RefObject } from "react";
import { Link } from "react-router";
import { buttonClass } from "./Button";
import styles from "./Menu.module.css";

export type MenuEntry = {
  label: string;
  /** What choosing it does. */
  onSelect?: () => void;
  /** Or the page of the application it opens. */
  to?: string;
  /** The item that deletes: red, under a rule. */
  danger?: boolean;
};

const DOTS = (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="currentColor">
    <circle cx="3" cy="9" r="1.6" />
    <circle cx="9" cy="9" r="1.6" />
    <circle cx="15" cy="9" r="1.6" />
  </svg>
);

export function Menu({
  label,
  text = false,
  items,
  buttonRef,
}: {
  /** What the button is for: "More actions". */
  label: string;
  /** Shows the label on the button in place of "⋯". */
  text?: boolean;
  items: readonly MenuEntry[];
  /** The button, for a dialog an item opens to give the focus back to. */
  buttonRef?: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <Base.Root>
      <Base.Trigger
        ref={buttonRef}
        className={buttonClass(text ? "secondary" : "icon")}
        aria-label={text ? undefined : label}
      >
        {text ? label : DOTS}
      </Base.Trigger>
      <Base.Portal>
        <Base.Positioner className={styles.positioner} sideOffset={8} align="end">
          <Base.Popup className={styles.popup}>
            {items.map((entry) => {
              const className = entry.danger ? `${styles.item} ${styles.danger}` : styles.item;
              return entry.to !== undefined ? (
                <Base.Item key={entry.label} className={className} render={<Link to={entry.to} />}>
                  {entry.label}
                </Base.Item>
              ) : (
                <Base.Item key={entry.label} className={className} onClick={entry.onSelect}>
                  {entry.label}
                </Base.Item>
              );
            })}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
