// The figure loader (design 8.6, "Loading figures"). A figure's PNG needs
// the key in a header, which an image element cannot send: the picture
// is fetched with the key and shown from an object URL. This file is the
// part with no browser and no page in it: which figure is fetched when.
//
//   const loader = new FigureLoader();
//   const figure = loader.add("7/3", (signal) => figureImage(7, 3, signal), (picture) => …);
//   figure.want();     // it came near the viewport
//   figure.remove();   // it left the page
//   loader.reset(true) // the key changed
//
// The rules, each from 8.6:
//   - a figure is fetched when it is wanted (near the viewport), `parallel`
//     at a time (four), in the order asked for;
//   - one figure is fetched once: every place that shows it shares the
//     fetch and the blob, and a blob no place shows any more is kept, up
//     to `keep` of them, the oldest dropped first;
//   - a figure on the page owns its object URL, which is revoked when the
//     figure is removed, not when the image has loaded; a request still
//     under way for a figure nobody shows any more is aborted;
//   - the answer must be a PNG; anything else is refused;
//   - when the key changes or is removed everything is given up: requests
//     aborted, an answer that still arrives thrown away, every object URL
//     revoked and the memory emptied. With a new key the figures on the
//     page are fetched again.
// After a failure that may pass (no answer, 500, 503, 429) nothing more is
// asked until the wait of "Following work" is over (5, 10, 20, 40, 60
// seconds; `Retry-After` after a 429); then the figure is tried again. A
// refusal (404, 403, not a PNG) is not tried again.
import { ApiError } from "../api/error";
import { isFigureType } from "../api/figureType";
import { hold, type Held, type Urls } from "../api/objectUrl";
import { afterFailure } from "../follow/schedule";

/** What a place that shows a figure has to draw. */
export type Picture =
  /** Not asked for yet: the figure is not near the viewport, or there is no key. */
  | { state: "waiting" }
  /** Asked for: in the queue or under way. */
  | { state: "loading" }
  /** The picture, at an object URL this place owns. */
  | { state: "shown"; url: string }
  /** Failed for a reason that may pass; it is tried again by itself. */
  | { state: "retrying"; error: ApiError }
  /** Refused; not tried again unless `retry` is called. */
  | { state: "failed"; error: ApiError };

export type Clock = {
  now(): number;
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
};

export type Fetcher = (signal: AbortSignal) => Promise<Blob>;

/** One place on a page that shows a figure. */
export type Figure = {
  /** The figure came near the viewport: fetch it. `first` puts it at the
      head of the queue (the figure a viewer was opened on). */
  want(first?: boolean): void;
  /** Tries now what failed: a refusal again, a wait cut short by the reader. */
  retry(): void;
  /** The place is gone: its object URL is revoked, and a request nobody
      else waits for is aborted. */
  remove(): void;
};

type Use = {
  entry: Entry;
  change: (picture: Picture) => void;
  wanted: boolean;
  held: Held | null;
};

type Entry = {
  id: string;
  fetch: Fetcher;
  uses: Set<Use>;
  blob: Blob | null;
  /** The request under way. */
  controller: AbortController | null;
  /** A refusal: not asked for again. */
  refused: ApiError | null;
};

const BROWSER: Clock = {
  now: () => Date.now(),
  setTimeout: (run, ms) => globalThis.setTimeout(run, ms),
  clearTimeout: (timer) => globalThis.clearTimeout(timer as number),
};

export const NOT_A_PICTURE = "The service did not answer with a picture.";

export class FigureLoader {
  private readonly parallel: number;
  private readonly keep: number;
  private readonly urls: Urls;
  private readonly clock: Clock;
  private entries = new Map<string, Entry>();
  /** The figures to fetch, in order. */
  private queue: string[] = [];
  /** The figures no place shows, oldest first: the bounded memory. */
  private idle: string[] = [];
  private running = 0;
  /** Counts the resets: an answer for an older one is thrown away. */
  private epoch = 0;
  private failures = 0;
  private resumeAt = 0;
  private timer: unknown = null;

  constructor(options: { parallel?: number; keep?: number; urls?: Urls; clock?: Clock } = {}) {
    this.parallel = options.parallel ?? 4;
    this.keep = options.keep ?? 24;
    this.urls = options.urls ?? URL;
    this.clock = options.clock ?? BROWSER;
  }

  /** A place that shows the figure `id`. `change` is told what to draw,
      from now until `remove()`. */
  add(id: string, fetch: Fetcher, change: (picture: Picture) => void): Figure {
    let entry = this.entries.get(id);
    if (entry === undefined) {
      entry = { id, fetch, uses: new Set(), blob: null, controller: null, refused: null };
      this.entries.set(id, entry);
    } else {
      entry.fetch = fetch;
      this.idle = this.idle.filter((one) => one !== id);
    }
    const use: Use = { entry, change, wanted: false, held: null };
    entry.uses.add(use);
    let removed = false;
    return {
      want: (first = false) => {
        if (removed) return;
        use.wanted = true;
        this.ask(use, first);
      },
      retry: () => {
        if (removed || !use.wanted) return;
        if (entry.refused !== null) {
          entry.refused = null;
          for (const other of entry.uses) if (other.wanted) this.ask(other, other === use);
          return;
        }
        // The reader's own request: the wait is not kept for it.
        this.resume();
      },
      remove: () => {
        if (removed) return;
        removed = true;
        this.drop(use);
      },
    };
  }

  /** The key changed or was removed: everything fetched with the old one
      is given up. With `again`, the figures on the page that were wanted
      are fetched with the new key. */
  reset(again: boolean): void {
    this.epoch += 1;
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    this.resumeAt = 0;
    this.failures = 0;
    this.running = 0;
    this.queue = [];
    for (const id of this.idle) this.entries.delete(id);
    this.idle = [];
    for (const entry of this.entries.values()) {
      entry.controller?.abort();
      entry.controller = null;
      entry.blob = null;
      entry.refused = null;
      for (const use of entry.uses) {
        use.held?.revoke();
        use.held = null;
        use.change({ state: "waiting" });
      }
    }
    if (!again) return;
    for (const entry of this.entries.values())
      for (const use of entry.uses) if (use.wanted) this.ask(use, false);
  }

  /** How many figures are kept that no place shows (for a test). */
  kept(): number {
    return this.idle.length;
  }

  private ask(use: Use, first: boolean): void {
    const entry = use.entry;
    if (entry.blob !== null) {
      this.give(use, entry.blob);
      return;
    }
    if (entry.refused !== null) {
      use.change({ state: "failed", error: entry.refused });
      return;
    }
    use.change({ state: "loading" });
    if (entry.controller !== null) return;
    const at = this.queue.indexOf(entry.id);
    if (at !== -1 && !first) return;
    if (at !== -1) this.queue.splice(at, 1);
    if (first) this.queue.unshift(entry.id);
    else this.queue.push(entry.id);
    this.pump();
  }

  private give(use: Use, blob: Blob): void {
    if (use.held === null) use.held = hold(blob, this.urls);
    use.change({ state: "shown", url: use.held.url });
  }

  private drop(use: Use): void {
    const entry = use.entry;
    use.held?.revoke();
    use.held = null;
    entry.uses.delete(use);
    if ([...entry.uses].some((other) => other.wanted)) return;
    // Nobody waits for it any more.
    this.queue = this.queue.filter((id) => id !== entry.id);
    entry.controller?.abort();
    if (entry.uses.size > 0) return;
    if (entry.blob === null) {
      this.entries.delete(entry.id);
      return;
    }
    this.idle.push(entry.id);
    while (this.idle.length > this.keep) this.entries.delete(this.idle.shift()!);
  }

  private resume(): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    this.resumeAt = 0;
    this.pump();
  }

  private pause(ms: number): void {
    const until = this.clock.now() + ms;
    // A wait the service asked for is not cut short by a shorter one.
    if (until <= this.resumeAt) return;
    this.resumeAt = until;
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      this.resumeAt = 0;
      this.pump();
    }, ms);
  }

  private pump(): void {
    if (this.timer !== null) return;
    while (this.running < this.parallel && this.queue.length > 0) {
      const entry = this.entries.get(this.queue.shift()!);
      if (entry === undefined || entry.blob !== null || entry.controller !== null) continue;
      if (![...entry.uses].some((use) => use.wanted)) continue;
      this.start(entry);
    }
  }

  private start(entry: Entry): void {
    const controller = new AbortController();
    const epoch = this.epoch;
    entry.controller = controller;
    this.running += 1;
    const current = () => epoch === this.epoch && !controller.signal.aborted;
    entry
      .fetch(controller.signal)
      .then((blob) => {
        // After the key changed, or the figure left: thrown away.
        if (!current()) return;
        if (!isFigureType(blob.type)) throw new ApiError(200, "no_answer", NOT_A_PICTURE);
        entry.blob = blob;
        this.failures = 0;
        for (const use of entry.uses) if (use.wanted) this.give(use, blob);
      })
      .catch((problem: unknown) => {
        if (!current()) return;
        const error =
          problem instanceof ApiError
            ? problem
            : new ApiError(0, "no_answer", "The service could not be reached.");
        // An answer that is no PNG is the service's answer: asking again gives the same.
        const step =
          error.status === 200
            ? ({ then: "stop" } as const)
            : afterFailure(error, this.failures);
        if (step.then === "wait") {
          this.failures = step.failures;
          for (const use of entry.uses) if (use.wanted) use.change({ state: "retrying", error });
          this.queue.unshift(entry.id);
          this.pause(step.ms);
          return;
        }
        if (error.code === "unauthenticated") {
          // The key is dropped by the client, and the reset follows.
          for (const use of entry.uses) use.change({ state: "waiting" });
          return;
        }
        entry.refused = error;
        for (const use of entry.uses) if (use.wanted) use.change({ state: "failed", error });
      })
      .finally(() => {
        if (epoch !== this.epoch) return;
        if (entry.controller === controller) entry.controller = null;
        this.running -= 1;
        this.pump();
      });
  }
}
