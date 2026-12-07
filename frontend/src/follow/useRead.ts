// A page's read as a React hook: the follower of follower.ts on the
// browser's clock and the tab's visibility.
//
//   const report = useRead((signal) => getReport(id, signal), [id], {
//     poll: (data) => jobMode(data.latest_job?.state),
//   });
//   report.data, report.error, report.loading, report.stale, report.reload()
//
// The request is cancelled when the page is left or `deps` change, a late
// answer never replaces a newer one, and the read is made again when the
// tab is seen after being hidden, after `reload()` (call it after each of
// the page's own writes), on the schedule `poll` asks for, and after a
// failure that may pass (design 8.6, "Following work"). A 401 stops it; it
// starts again when another key is accepted. Nothing is asked while the tab
// has no key.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useSession } from "../app/session";
import { Follower, initialState, type Clock, type ReadState } from "./follower";
import type { Mode } from "./schedule";

export type Read<T> = ReadState<T> & {
  /** Reads again now. */
  reload: () => void;
};

/** What `deps` may hold: values whose text says whether they changed. */
export type Dep = string | number | boolean | null | undefined;

export type ReadOptions<T> = {
  /** What the answer says of work under way: "active" asks again in 5
      seconds, "idle" in 30, "off" not at all. Left out, the page does not poll. */
  poll?: (data: T) => Mode;
  /** False holds the read back. */
  enabled?: boolean;
  /** Keep showing the answer for the old `deps` until the new one arrives
      (a list whose filters changed). */
  keep?: boolean;
  /** False for a read that is not made again when the tab is seen again. */
  revisit?: boolean;
};

const BROWSER: Clock = {
  now: () => Date.now(),
  setTimeout: (run, ms) => window.setTimeout(run, ms),
  clearTimeout: (timer) => window.clearTimeout(timer as number),
};

/** The hook without the session: `restart` makes the read anew when it changes. */
export function useFollowed<T>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  deps: readonly Dep[],
  options: ReadOptions<T> & { restart?: Dep } = {},
): Read<T> {
  const id = JSON.stringify(deps);
  const [held, setHeld] = useState<{ id: string; state: ReadState<T> }>(() => ({
    id,
    state: initialState<T>(),
  }));
  // The follower calls the fetcher and `poll` of the latest render.
  const latest = useRef({ fetcher, poll: options.poll, held });
  useEffect(() => {
    latest.current = { fetcher, poll: options.poll, held };
  });
  const follower = useRef<Follower<T> | null>(null);
  const enabled = options.enabled !== false;
  const keep = options.keep === true;
  const revisit = options.revisit !== false;
  const restart = options.restart;

  useEffect(() => {
    if (!enabled) return;
    const before = latest.current.held;
    const made = new Follower<T>({
      fetch: (signal) => latest.current.fetcher(signal),
      poll: (data) => latest.current.poll?.(data) ?? "off",
      clock: BROWSER,
      visible: document.visibilityState === "visible",
      // What is on the page stays while it is read again: for the same
      // thing after a new key, or for a list whose filters changed.
      initial: before.id === id || keep ? before.state.data : undefined,
      revisit,
      onChange: (state) => setHeld({ id, state }),
    });
    follower.current = made;
    const seen = () => made.setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", seen);
    made.start();
    return () => {
      document.removeEventListener("visibilitychange", seen);
      made.stop();
      if (follower.current === made) follower.current = null;
    };
  }, [id, enabled, keep, revisit, restart]);

  const reload = useCallback(() => follower.current?.reload(), []);
  const state = useMemo(
    () => (held.id === id ? held.state : initialState<T>(keep ? held.state.data : undefined)),
    [held, id, keep],
  );
  return useMemo(() => ({ ...state, reload }), [state, reload]);
}

/** A page's read. See the top of this file. */
export function useRead<T>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  deps: readonly Dep[],
  options: ReadOptions<T> = {},
): Read<T> {
  const session = useSession();
  return useFollowed(fetcher, deps, {
    ...options,
    enabled: options.enabled !== false && session.key !== null,
    // A key was accepted: the page reads its state again (design 8.6).
    restart: session.epoch,
  });
}

/** The whole seconds until `until` (a time of `Date.now()`), counting
    down as they pass; null when there is nothing to wait for. */
export function useCountdown(until: number | null): number | null {
  const subscribe = useCallback(
    (notify: () => void) => {
      if (until === null) return () => {};
      const timer = window.setInterval(notify, 250);
      return () => window.clearInterval(timer);
    },
    [until],
  );
  return useSyncExternalStore(subscribe, () =>
    until === null ? null : Math.max(0, Math.ceil((until - Date.now()) / 1000)),
  );
}

/** The time now, for a page that writes how long ago something was
    ("waiting 4 d"): whole seconds, read as the page is drawn and again
    every half minute. */
export function useNow(): number {
  const subscribe = useCallback((notify: () => void) => {
    const timer = window.setInterval(notify, 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return useSyncExternalStore(subscribe, () => Math.floor(Date.now() / 1000) * 1000);
}
