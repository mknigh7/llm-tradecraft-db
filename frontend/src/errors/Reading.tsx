// The components that show an error in its place (the canvas's Errors
// sheet; place.ts decides the place and the words). The fifth place, the
// key dialog, is src/key/KeyDialog.tsx and opens by itself on a 401.
//
// A page's read is shown with <Reading>:
//
//   <Reading read={report} subject={`Report ${id}`}>
//     {(data) => <ReportBody report={data} />}
//   </Reading>
//
// which is "Loading…" until there is an answer, the whole-page state when
// the page cannot load or what it showed is gone, and otherwise the
// content, under the notice while a later read is failing.
import type { ReactNode } from "react";
import type { ApiError } from "../api/error";
import { Loading, PageState, type StateAction } from "../components/Page";
import { useCountdown, type Read } from "../follow/useRead";
import styles from "./errors.module.css";
import { partWait, placeError, type Origin, type Placed, type Wait } from "./place";

/** 1. The notice at the top of the page. */
export function Notice({
  head,
  text,
  action,
  roomy = false,
}: {
  head: string;
  text: string;
  action?: { label: string; onClick: () => void; disabled?: boolean };
  /** The taller notice that Reports draws: 12px above and below, not 8px. */
  roomy?: boolean;
}) {
  // The notice is a live region, so that it is announced when it comes
  // and when its words change. The count of seconds changes every second:
  // it is in a part of its own that is not announced as it changes.
  const [before, counting, after] = partWait(text);
  return (
    <div role="status" className={roomy ? `${styles.notice} ${styles.roomy}` : styles.notice}>
      <span className={styles.noticeText}>
        <strong className={styles.noticeHead}>{head}</strong> {before}
        {counting === "" ? null : <span aria-live="off">{counting}</span>}
        {after}
      </span>
      {action ? (
        <button
          type="button"
          className={styles.noticeAction}
          onClick={action.onClick}
          disabled={action.disabled}
        >
          {action.label}
        </button>
      ) : null}
    </div>
  );
}

/** 2. The message beside the control that was pressed. */
export function Beside({ children }: { children: ReactNode }) {
  return (
    <span role="alert" className={styles.beside}>
      {children}
    </span>
  );
}

/** 3. The message under a field. `Field` (components/Field.tsx) shows it. */
export function Under({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <span role="alert" id={id} className={styles.under}>
      {children}
    </span>
  );
}

type About = { subject?: string; name?: string };

/** Where and how a read's failure is shown now, with the wait counting
    down; null while there is none. */
export function usePlaced(read: Read<unknown>, about: About = {}): Placed | null {
  const seconds = useCountdown(read.retryAt);
  if (read.error === null) return null;
  const wait: Wait = read.busy ? "now" : seconds;
  return placeError(read.error, { from: "read", shown: read.data !== undefined, ...about }, wait);
}

function retryAction(read: Read<unknown>) {
  return {
    label: read.busy ? "Trying" : "Try again now",
    onClick: read.reload,
    disabled: read.busy,
  };
}

const REPORTS: StateAction = { label: "All reports", to: "/reports" };

/** 4. The whole page, for a read that left nothing to show. Nothing when
    the read has no failure of that kind. */
export function ReadProblem({
  read,
  subject,
  name,
  back = REPORTS,
}: About & {
  read: Read<unknown>;
  /** Where "what it was of is gone" sends the operator. */
  back?: StateAction;
}) {
  const placed = usePlaced(read, { subject, name });
  if (placed === null || placed.place !== "page") return null;
  if (placed.retries) {
    return <PageState head={placed.head} text={placed.text} action={retryAction(read)} />;
  }
  if (read.error?.code === "forbidden") {
    return (
      <PageState
        head={placed.head}
        text={placed.text}
        action={REPORTS}
        second={{ label: "Use a different key", to: "/key", state: { change: true } }}
      />
    );
  }
  return <PageState head={placed.head} text={placed.text} action={back} />;
}

/** The notice for a read that fails while its last answer is shown. */
export function ReadNotice({
  read,
  roomy,
  beside,
}: {
  read: Read<unknown>;
  roomy?: boolean;
  /** The read is one of several of a page that is shown: its failure is
      a notice even before it has answered once. */
  beside?: boolean;
}) {
  const seconds = useCountdown(read.retryAt);
  const own = usePlaced(read);
  const placed =
    beside === true && read.error !== null && read.data === undefined
      ? placeError(read.error, { from: "read", shown: true }, read.busy ? "now" : seconds)
      : own;
  if (placed === null || placed.place !== "notice") return null;
  return (
    <Notice head={placed.head} text={placed.text} action={retryAction(read)} roomy={roomy} />
  );
}

/** A page's read: loading, the whole-page state, or the content under
    the notice. */
export function Reading<T>({
  read,
  subject,
  name,
  back,
  children,
}: About & {
  read: Read<T>;
  back?: StateAction;
  children: (data: T) => ReactNode;
}) {
  const placed = usePlaced(read, { subject, name });
  if (placed?.place === "page") {
    return <ReadProblem read={read} subject={subject} name={name} back={back} />;
  }
  // A 401 with nothing loaded: the key dialog is over the page, which has
  // nothing of its own to say.
  if (read.data === undefined) return placed?.place === "key" ? null : <Loading />;
  return (
    <>
      <ReadNotice read={read} />
      {children(read.data)}
    </>
  );
}

/** What a write's failure shows, for a control or a form (place.ts). The
    key dialog opens by itself on a 401, so the page shows nothing then. */
export function placeWrite(error: ApiError, origin: Exclude<Origin, { from: "read" }>): Placed {
  return placeError(error, origin, null);
}
