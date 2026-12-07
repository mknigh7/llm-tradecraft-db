// One page's read, kept up to date (design 8.6, "Following work"). It makes
// the request, holds what came back, asks again on the schedule of
// schedule.ts, pauses while the tab is hidden, never has two of its own
// requests under way, drops an answer that arrives after a newer request
// was made, and cancels what is under way when the page is left. The clock
// is given to it, so the tests run it without waiting. `useRead`
// (useRead.ts) is this for a React page.
import { ApiError } from "../api/error";
import { afterFailure, afterSuccess, type Mode, type Step, type Stop } from "./schedule";

export type Clock = {
  now(): number;
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
};

export type ReadState<T> = {
  /** The latest answer, kept while a later read fails. */
  data: T | undefined;
  /** The latest failure, until a read succeeds. */
  error: ApiError | null;
  /** Nothing to show yet and nothing failed: the first read is under way. */
  loading: boolean;
  /** A request is under way. */
  busy: boolean;
  /** `data` is shown and the latest read failed, so it may be out of date. */
  stale: boolean;
  /** When the next try after a failure is due, on the clock given; null
      when none is planned. */
  retryAt: number | null;
  /** Why the page stopped asking, when it did. */
  stopped: Stop | null;
};

export function initialState<T>(data?: T): ReadState<T> {
  return {
    data,
    error: null,
    loading: data === undefined,
    busy: false,
    stale: false,
    retryAt: null,
    stopped: null,
  };
}

export type FollowerOptions<T> = {
  fetch: (signal: AbortSignal) => Promise<T>;
  /** What the answer says of work under way. Left out, the page does not poll. */
  poll?: (data: T) => Mode;
  clock: Clock;
  /** Whether the tab can be seen now. */
  visible: boolean;
  onChange: (state: ReadState<T>) => void;
  /** An earlier answer to show while the first read is under way. */
  initial?: T;
  /** False for a read that is not made again when the tab is seen again. */
  revisit?: boolean;
};

function isAbort(problem: unknown): boolean {
  return problem instanceof DOMException && problem.name === "AbortError";
}

export class Follower<T> {
  private current: ReadState<T>;
  private readonly options: FollowerOptions<T>;
  private visible: boolean;
  private timer: unknown = null;
  /** When the planned request is due, and whether the wait follows a failure. */
  private due: { at: number; failed: boolean } | null = null;
  private underWay: AbortController | null = null;
  private failures = 0;
  private ended = false;
  private started = false;

  constructor(options: FollowerOptions<T>) {
    this.options = options;
    this.visible = options.visible;
    this.current = initialState(options.initial);
  }

  get state(): ReadState<T> {
    return this.current;
  }

  /** Makes the first request, seen or not: a page opened in a tab behind
      still loads. */
  start(): void {
    if (this.started || this.ended) return;
    this.started = true;
    this.request();
  }

  /** The page is left: what is under way is cancelled and nothing more is asked. */
  stop(): void {
    this.ended = true;
    this.clearTimer();
    this.underWay?.abort();
    this.underWay = null;
  }

  /** Reads again now: after one of the page's own writes, or "Try again
      now". A request under way is given up, since its answer may be older
      than the write. */
  reload(): void {
    if (this.ended) return;
    this.started = true;
    this.clearTimer();
    this.due = null;
    this.underWay?.abort();
    this.underWay = null;
    this.set({ stopped: null });
    this.request();
  }

  /** The tab was hidden or is seen again. */
  setVisible(visible: boolean): void {
    if (this.ended || visible === this.visible) return;
    this.visible = visible;
    if (!visible) {
      // Paused: nothing is asked from a tab nobody sees.
      this.clearTimer();
      return;
    }
    if (!this.started || this.current.stopped !== null || this.underWay !== null) return;
    const now = this.options.clock.now();
    if (this.due !== null && this.due.failed && this.due.at > now) {
      // A wait the service asked for, or one after a failure, is kept.
      this.arm(this.due.at - now);
      return;
    }
    // A polling page asks at once. A page that does not poll reads again
    // because it was away.
    if (this.due !== null || this.options.revisit !== false) this.request();
  }

  private set(change: Partial<ReadState<T>>): void {
    const next = { ...this.current, ...change };
    next.loading = next.data === undefined && next.error === null && next.stopped === null;
    next.stale = next.data !== undefined && next.error !== null;
    this.current = next;
    this.options.onChange(next);
  }

  private clearTimer(): void {
    if (this.timer !== null) this.options.clock.clearTimeout(this.timer);
    this.timer = null;
  }

  private arm(ms: number): void {
    this.clearTimer();
    this.timer = this.options.clock.setTimeout(() => {
      this.timer = null;
      this.request();
    }, ms);
  }

  private request(): void {
    // Never two of its own at once.
    if (this.ended || this.underWay !== null) return;
    this.clearTimer();
    this.due = null;
    const controller = new AbortController();
    this.underWay = controller;
    this.set({ busy: true, retryAt: null });
    const settle = (after: () => Step) => {
      // An answer for a request that was given up, or that a newer one
      // replaced, changes nothing.
      if (this.ended || this.underWay !== controller) return;
      this.underWay = null;
      this.follow(after());
    };
    this.options.fetch(controller.signal).then(
      (data) =>
        settle(() => {
          this.failures = 0;
          this.set({ data, error: null, busy: false, stopped: null });
          return afterSuccess(this.options.poll?.(data) ?? "off");
        }),
      (problem: unknown) => {
        if (isAbort(problem)) return;
        settle(() => {
          const error =
            problem instanceof ApiError
              ? problem
              : // A fault of the page itself. It is not tried again.
                new ApiError(-1, "client_fault", "The page could not read the answer.");
          const step = afterFailure(error, this.failures);
          this.set({ error, busy: false });
          return step;
        });
      },
    );
  }

  private follow(step: Step): void {
    if (step.then === "stop") {
      this.set({ stopped: step.why, retryAt: null });
      return;
    }
    this.failures = step.failures;
    if (step.then === "rest") return;
    const at = this.options.clock.now() + step.ms;
    this.due = { at, failed: step.failed };
    if (step.failed) this.set({ retryAt: at });
    if (this.visible) this.arm(step.ms);
  }
}
