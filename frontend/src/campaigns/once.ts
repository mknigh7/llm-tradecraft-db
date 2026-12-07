// One request for each place of a page, also when the place is drawn
// again while its request is under way: a dialog that was closed and
// opened again, a row that was hidden and shown. `useWriter` keeps a
// place's own button from sending twice; this keeps the page from it.
import { useCallback, useRef, useState } from "react";

export type Once = {
  /** The places whose request is under way. */
  pending: ReadonlySet<string>;
  /** Marks a place as sending. Null when it is sending already; otherwise
      what to call when its request has ended. */
  begin: (place: string) => (() => void) | null;
};

export function useOnce(): Once {
  const under = useRef(new Set<string>());
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());
  const begin = useCallback((place: string) => {
    if (under.current.has(place)) return null;
    under.current.add(place);
    setPending(new Set(under.current));
    return () => {
      under.current.delete(place);
      setPending(new Set(under.current));
    };
  }, []);
  return { pending, begin };
}
