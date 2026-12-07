// The panel at the right edge of a report (the canvas's ReportDetail: the
// evidence of a behavior, the report's details), on Base UI's dialog
// (design 8.6): it holds the focus, closes on Escape or a press beside
// it, and gives the focus back.
import { Dialog as Base } from "@base-ui/react/dialog";
import { useRef, type ReactNode, type RefObject } from "react";
import { isTopmost } from "./Dialog";
import styles from "./Drawer.module.css";

const CROSS = (
  <svg
    aria-hidden="true"
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
  >
    <path d="M3 3l10 10M13 3L3 13" />
  </svg>
);

export function Drawer({
  open,
  onClose,
  title,
  returnTo,
  onEscape,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** The small upper-case title, which is also the panel's name. */
  title: string;
  /** What gets the focus when the panel closes; left out, what had it before. */
  returnTo?: RefObject<HTMLElement | null>;
  /** Asked on Escape before the panel closes: true when something
      inside the panel took it (a form of the panel that was open closed). */
  onEscape?: () => boolean;
  /** The panel's body and foot (`DrawerBody`, `DrawerFoot`). */
  children: ReactNode;
}) {
  const popup = useRef<HTMLDivElement | null>(null);
  return (
    <Base.Root
      open={open}
      onOpenChange={(next, details) => {
        if (next) return;
        // Escape closes the innermost thing first: a dialog open over the
        // panel, then a form of the panel, then the panel.
        if (details.reason === "escape-key") {
          if (!isTopmost(popup.current)) {
            details.allowPropagation();
            return;
          }
          if (onEscape?.() === true) return;
        }
        onClose();
      }}
    >
      <Base.Portal>
        <Base.Backdrop className={styles.backdrop} />
        <Base.Popup ref={popup} className={styles.drawer} finalFocus={returnTo}>
          <div className={styles.head}>
            <Base.Title className={styles.title} render={<span />}>
              {title}
            </Base.Title>
            <Base.Close className={styles.close} aria-label="Close">
              {CROSS}
            </Base.Close>
          </div>
          {children}
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  );
}

/** The part of the panel that scrolls. `wide` sets its sections further apart. */
export function DrawerBody({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return <div className={wide ? `${styles.body} ${styles.wide}` : styles.body}>{children}</div>;
}

/** The buttons at the foot of the panel. */
export function DrawerFoot({ children }: { children: ReactNode }) {
  return <div className={styles.foot}>{children}</div>;
}
