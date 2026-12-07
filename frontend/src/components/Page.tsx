// The page under the header, and the two things a page shows in place of
// its content: that it is loading, and the whole-page state of the Errors
// sheet (place 4).
import type { ReactNode } from "react";
import { Button, LinkButton } from "./Button";
import styles from "./Page.module.css";

/** `<main>` at the artboards' usual width and spacing. A page that is
    drawn otherwise gives its own class. */
export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return <main className={className ?? styles.page}>{children}</main>;
}

/** A page's heading and the line under it. */
export function PageTitle({ children, lead }: { children: ReactNode; lead?: ReactNode }) {
  return (
    <div>
      <h1 className={styles.title}>{children}</h1>
      {lead !== undefined ? <p className={styles.lead}>{lead}</p> : null}
    </div>
  );
}

export function Loading({ what = "Loading…" }: { what?: string }) {
  return (
    <p className={styles.loading} role="status">
      {what}
    </p>
  );
}

export type StateAction =
  | { label: string; to: string; state?: unknown }
  | { label: string; onClick: () => void; disabled?: boolean };

function Action({ action, primary }: { action: StateAction; primary: boolean }) {
  const variant = primary ? "primary" : "secondary";
  if ("to" in action) {
    return (
      <LinkButton variant={variant} to={action.to} state={action.state}>
        {action.label}
      </LinkButton>
    );
  }
  return (
    <Button variant={variant} onClick={action.onClick} disabled={action.disabled}>
      {action.label}
    </Button>
  );
}

/** The page has nothing to show: a heading, a sentence, and where to go. */
export function PageState({
  head,
  text,
  action,
  second,
  level = 1,
}: {
  head: string;
  text: string;
  action: StateAction;
  second?: StateAction;
  /** The heading's level: 2 where the state stands for one part of a
      page that has its own first heading. */
  level?: 1 | 2;
}) {
  const Head = level === 1 ? "h1" : "h2";
  return (
    <div className={styles.state}>
      <Head className={styles.stateHead}>{head}</Head>
      <p className={styles.stateText}>{text}</p>
      <div className={styles.stateActions}>
        <Action action={action} primary />
        {second ? <Action action={second} primary={false} /> : null}
      </div>
    </div>
  );
}
