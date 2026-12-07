// What the two review pages (Confirm text and Select figures; the
// canvas's ReviewText and ReviewFigures artboards) have in common: the
// row with the way back to the queue and the report's place in it, the
// title row, the bar at the foot of the window in its green state after
// a confirmation, the line that stands for controls that can no longer
// send, and a read made again without cutting short a wait it is in.
// place.ts has what they work out the same way.
import { useCallback, useEffect, useRef, type ReactNode, type Ref } from "react";
import { Link } from "react-router";
import type { ReportState } from "../api/client";
import { useSession } from "../app/session";
import { Button } from "../components/Button";
import { ReportStateChip } from "../components/Chip";
import { Page, PageState } from "../components/Page";
import { Cannot } from "../components/parts";
import type { Read } from "../follow/useRead";
import styles from "./review.module.css";

/** Where a review page that has nothing to show sends the operator. */
export const QUEUE = { label: "Back to queue", to: "/review" };

/** Reads again unless the read waits to try again after a failure: the
    wait is kept, and that try reads what changed. */
export function useReloadKept(read: Read<unknown>): () => void {
  const waits = useRef(false);
  useEffect(() => {
    waits.current = read.retryAt !== null;
  });
  const reload = read.reload;
  return useCallback(() => {
    if (!waits.current) reload();
  }, [reload]);
}

/** The address names no report: a number no row can have. */
export function NoSuchReport() {
  return (
    <Page>
      <PageState head="This report was not found" text="No report has that number." action={QUEUE} />
    </Page>
  );
}

/** "← Review queue", the report's place among those that wait, and the
    way to the next one. */
export function ReviewTop({
  place,
  skip,
}: {
  place: string;
  skip: { to: string; label: string } | null;
}) {
  return (
    <div className={styles.top}>
      <Link to="/review" className={styles.back}>
        ← Review queue
      </Link>
      <span className={styles.place}>{place}</span>
      {skip !== null ? (
        <Link to={skip.to} className={styles.skip}>
          {skip.label}
        </Link>
      ) : null}
    </div>
  );
}

/** The report's title, its state and the line under them. */
export function ReviewHead({
  title,
  state,
  meta,
}: {
  title: string;
  state: ReportState;
  meta: string | null;
}) {
  return (
    <div className={styles.head}>
      <h1 className={styles.title}>{title}</h1>
      <ReportStateChip state={state} />
      {meta !== null ? <span className={styles.meta}>{meta}</span> : null}
    </div>
  );
}

/** The bar at the foot of the window. `wide` is Confirm text's width. */
export function Bar({ wide = false, children }: { wide?: boolean; children: ReactNode }) {
  return (
    <div className={styles.bar}>
      <div className={wide ? styles.innerWide : styles.inner}>{children}</div>
    </div>
  );
}

/** The bar after the page's own confirmation: what was confirmed, the
    way back to the queue, and the next report that waits. */
export function ConfirmedBar({
  wide = false,
  head,
  text,
  next,
  queueRef,
}: {
  wide?: boolean;
  head: string;
  text: string;
  next: { to: string; label: string } | null;
  queueRef?: Ref<HTMLAnchorElement>;
}) {
  return (
    <div role="status" className={`${styles.bar} ${styles.confirmed}`}>
      <div className={wide ? styles.innerWide : styles.inner}>
        <span className={styles.done}>
          <strong className={styles.strong}>{head}</strong> {text}
        </span>
        <Link ref={queueRef} to="/review" className={styles.toQueue}>
          Back to queue
        </Link>
        {next !== null ? (
          <Link to={next.to} className={styles.next}>
            {next.label}
          </Link>
        ) : null}
      </div>
    </div>
  );
}

/** In the bar, in place of the controls that send: why nothing can be
    sent, and the way to the key dialog when there is no key. */
export function CannotSend({ words, enterKey }: { words: string; enterKey: boolean }) {
  const session = useSession();
  return (
    <>
      <div className={styles.cannot}>
        <Cannot>{words}</Cannot>
      </div>
      {enterKey ? <Button onClick={session.ask}>Enter a key</Button> : null}
    </>
  );
}
