// The dialog of the artboards, on Base UI's (design 8.6): it holds focus,
// closes on Escape and gives focus back, and stops the page scrolling
// under it.
import { Dialog as Base } from "@base-ui/react/dialog";
import { useRef, type ReactNode, type RefObject } from "react";
import styles from "./Dialog.module.css";

export type DialogWidth = 520 | 560 | 600 | 640 | 680;

/** True when `popup` is the dialog or panel opened last of those that
    are open: the one Escape is for. Escape closes the innermost thing
    first, also in the moment before the focus has gone into a dialog
    that has just opened over another. */
export function isTopmost(popup: HTMLElement | null): boolean {
  const open = document.querySelectorAll('[role="dialog"][data-open]');
  return open.length === 0 || open[open.length - 1] === popup;
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  mark,
  width = 560,
  children,
  foot,
  returnTo,
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  /** The line under the title. */
  description?: ReactNode;
  /** What stands before the title on its line: a technique's ID chip. */
  mark?: ReactNode;
  /** The artboards' widths. */
  width?: DialogWidth;
  children?: ReactNode;
  /** The buttons at the foot, the primary one last. */
  foot?: ReactNode;
  /** What gets the focus when the dialog closes; left out, what had it
      before. For a dialog opened from a menu, whose item is gone by then. */
  returnTo?: RefObject<HTMLElement | null>;
  /** A class for a dialog an artboard draws with other measures. */
  className?: string;
}) {
  const popup = useRef<HTMLDivElement | null>(null);
  return (
    <Base.Root
      open={open}
      onOpenChange={(next, details) => {
        if (!next && details.reason === "escape-key" && !isTopmost(popup.current)) {
          // Another dialog is open over this one: the key is that one's.
          details.allowPropagation();
          return;
        }
        onOpenChange(next);
      }}
    >
      <Base.Portal>
        {/* Drawn also for a dialog opened from inside another or from a
            drawer, which the library would leave without one. */}
        <Base.Backdrop className={styles.backdrop} forceRender />
        <Base.Popup
          ref={popup}
          className={`${styles.dialog} ${styles[`w${width}`]}${className ? ` ${className}` : ""}`}
          finalFocus={returnTo}
        >
          <div>
            {mark !== undefined ? (
              <div className={styles.marked}>
                {mark}
                <Base.Title className={styles.title}>{title}</Base.Title>
              </div>
            ) : (
              <Base.Title className={styles.title}>{title}</Base.Title>
            )}
            {description !== undefined ? (
              <Base.Description className={styles.description}>{description}</Base.Description>
            ) : null}
          </div>
          {children}
          {foot !== undefined ? <div className={styles.foot}>{foot}</div> : null}
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  );
}

/** Closes the dialog it is in: "Cancel". */
export const DialogClose = Base.Close;
