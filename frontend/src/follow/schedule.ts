// When a page asks again (design 8.6, "Following work"). Pure: the
// follower (follower.ts) asks this what to do after each answer.
//
//   - a page with a list repeats its request every 5 seconds while a row
//     shown has a queued or running job, and every 30 seconds otherwise;
//   - a report page or a campaign page repeats it every 5 seconds only
//     while its job is queued or running, and stops at a final state;
//   - after a 429 the page waits as `Retry-After` says;
//   - after a 503, a 500 or no answer it waits 5, 10, 20, 40 and then 60
//     seconds between tries, and returns to its rate after one success;
//   - a 401 stops it, and so does a 404 for the thing followed.
import type { ApiError } from "../api/error";
import { kindOf } from "../errors/place";

/** What the page is following: work under way, nothing under way but the
    page still looks now and then, or nothing to follow. */
export type Mode = "active" | "idle" | "off";

const ACTIVE_MS = 5_000;
const IDLE_MS = 30_000;
const BACKOFF_MS: readonly number[] = [5_000, 10_000, 20_000, 40_000, 60_000];

export type Stop = "unauthenticated" | "gone" | "refused";

export type Step =
  /** Ask again after `ms`. `failures` is the count to carry forward. */
  | { then: "wait"; ms: number; failures: number; failed: boolean }
  /** Nothing to follow now: no timer. A visit or a write still reads again. */
  | { then: "rest"; failures: 0 }
  /** Asking again would not help. */
  | { then: "stop"; why: Stop };

/** After an answer: back to the page's own rate. */
export function afterSuccess(mode: Mode): Step {
  if (mode === "active") return { then: "wait", ms: ACTIVE_MS, failures: 0, failed: false };
  if (mode === "idle") return { then: "wait", ms: IDLE_MS, failures: 0, failed: false };
  return { then: "rest", failures: 0 };
}

/** After a failure. `failures` counts the failures in a row before this one. */
export function afterFailure(error: ApiError, failures: number): Step {
  const kind = kindOf(error);
  if (kind === "unauthenticated") return { then: "stop", why: "unauthenticated" };
  if (kind === "passing") {
    if (error.code === "rate_limited" && error.retryAfter !== null) {
      // The service says how long; it is not one of the growing waits.
      return { then: "wait", ms: error.retryAfter * 1000, failures, failed: true };
    }
    const ms = BACKOFF_MS[Math.min(failures, BACKOFF_MS.length - 1)]!;
    return { then: "wait", ms, failures: failures + 1, failed: true };
  }
  if (error.code === "not_found") return { then: "stop", why: "gone" };
  return { then: "stop", why: "refused" };
}

const UNDER_WAY = new Set(["queued", "running"]);

/** True for a job that is queued or running. */
export function underWay(state: string | null | undefined): boolean {
  return state !== null && state !== undefined && UNDER_WAY.has(state);
}

/** For a page with a list: fast while a row shown has work under way,
    slow otherwise. The slow rate is how the page learns of work started
    elsewhere. */
export function listMode(jobStates: Iterable<string | null | undefined>): Mode {
  for (const state of jobStates) if (underWay(state)) return "active";
  return "idle";
}

/** For a report page (`latest_job`) or a campaign page
    (`latest_draft_job`): follow while the job is under way, stop at a
    final state. */
export function jobMode(state: string | null | undefined): Mode {
  return underWay(state) ? "active" : "off";
}
