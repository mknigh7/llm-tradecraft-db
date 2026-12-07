// What a page shows of the one thing it is about (a campaign, a brief,
// an entity, a cluster) between its reads and its writes.
//
//   const asks = useRef(0);
//   const read = useRead((signal) => {
//     const asked = ++asks.current;
//     return getCluster(id, signal).then((value) => ({ value, asked }));
//   }, [id]);
//   const { value, amend, guard, withdrawn } = useShown(read, asks, reload);
//
// - `amend` puts what a write answered into the thing shown, at once and
//   until it is read again: the answer of a read takes its place.
// - `guard` wraps a write. A refusal that says the page is out of date
//   (something not found, a conflict that names no field) is recorded as
//   it arrives: `withdrawn` is then true until a read asked for after it
//   has answered, and a page offers nothing that sends meanwhile. The
//   thing is read again. A conflict that names a field is the form's to
//   correct; with `conflictReads` it reads again all the same.
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";
import type { Read } from "../follow/useRead";

/** An answer with the number of the request it answers. */
export type Asked<T> = { value: T; asked: number };

export type Shown<T> = {
  /** The thing as the page shows it, or undefined before the first answer. */
  value: T | undefined;
  amend: (change: (value: T) => T) => void;
  guard: <A>(send: () => Promise<A>) => Promise<A>;
  withdrawn: boolean;
};

export function useShown<T>(
  read: Read<Asked<T>>,
  /** The requests for the thing, counted by the read's fetcher. */
  asks: { current: number },
  /** Reads the thing again. */
  reload: () => void,
  options: { conflictReads?: boolean } = {},
): Shown<T> {
  const conflictReads = options.conflictReads === true;
  const [amended, setAmended] = useState<{ base: Asked<T>; value: T } | null>(null);
  const shown = read.data;
  const value =
    shown === undefined
      ? undefined
      : amended !== null && amended.base === shown
        ? amended.value
        : shown.value;
  const latest = useRef(shown);
  useEffect(() => {
    latest.current = shown;
  });
  const amend = useCallback((change: (value: T) => T) => {
    setAmended((before) => {
      const base = latest.current;
      if (base === undefined) return before;
      return {
        base,
        value: change(before !== null && before.base === base ? before.value : base.value),
      };
    });
  }, []);

  // The newest request for the thing when the service last said the page
  // is out of date.
  const [refused, setRefused] = useState<number | null>(null);
  const withdrawn = refused !== null && (shown === undefined || shown.asked <= refused);
  const guard = useCallback(
    <A>(send: () => Promise<A>): Promise<A> =>
      send().catch((failure: unknown) => {
        if (
          failure instanceof ApiError &&
          (failure.code === "conflict" || failure.code === "not_found")
        ) {
          const stale = failure.code === "not_found" || failure.fields.length === 0;
          if (stale) setRefused(asks.current);
          if (stale || conflictReads) reload();
        }
        throw failure;
      }),
    [asks, reload, conflictReads],
  );
  return { value, amend, guard, withdrawn };
}
