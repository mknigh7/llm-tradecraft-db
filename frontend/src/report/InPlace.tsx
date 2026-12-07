// A read that is one part of a page or a panel (the lines a behavior
// cites, a technique, the procedures), shown in its own place: loading,
// then its content; a refusal in the service's words where the content
// would be (design 8.6: beside what asked); a failure that may pass with
// its wait and "Try again now". It never blanks the page around it.
import type { ReactNode } from "react";
import { Loading } from "../components/Page";
import { placeError } from "../errors/place";
import { useCountdown, type Read } from "../follow/useRead";
import styles from "./report.module.css";

export function InPlace<T>({
  read,
  what,
  children,
}: {
  read: Read<T>;
  /** What is being read, for "Loading …". */
  what: string;
  children: (data: T) => ReactNode;
}) {
  const seconds = useCountdown(read.retryAt);
  if (read.data !== undefined && read.error === null) return <>{children(read.data)}</>;
  if (read.error === null) return <Loading what={`Loading ${what}…`} />;
  const placed = placeError(
    read.error,
    { from: "read", shown: false, name: what },
    read.busy ? "now" : seconds,
  );
  // The key dialog is open over the page.
  if (placed.place !== "page") return null;
  if (!placed.retries) {
    return (
      <p role="alert" className={styles.refused}>
        {placed.gone || read.error.code !== "forbidden" ? read.error.message : `${placed.head}. ${placed.text}`}
      </p>
    );
  }
  return (
    <div role="status" className={styles.failing}>
      <span className={styles.failingText}>{placed.text}</span>
      <button
        type="button"
        className={styles.failingAction}
        onClick={read.reload}
        disabled={read.busy}
      >
        {read.busy ? "Trying" : "Try again now"}
      </button>
    </div>
  );
}
