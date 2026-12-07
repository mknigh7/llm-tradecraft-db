// The follower against a clock the test moves: the rules of "Following
// work" (design 8.6) about the tab, overlap, late answers and leaving.
import { expect, test } from "vitest";
import { ApiError } from "../api/error";
import { Follower, type Clock, type ReadState } from "./follower";
import type { Mode } from "./schedule";

class TestClock implements Clock {
  time = 0;
  private timers: { id: number; at: number; run: () => void }[] = [];
  private next = 1;
  now() {
    return this.time;
  }
  setTimeout(run: () => void, ms: number) {
    const id = this.next++;
    this.timers.push({ id, at: this.time + ms, run });
    return id;
  }
  clearTimeout(id: unknown) {
    this.timers = this.timers.filter((timer) => timer.id !== id);
  }
  get waiting() {
    return this.timers.length;
  }
  /** Moves the clock, running what falls due, and lets answers settle. */
  async advance(ms: number) {
    const end = this.time + ms;
    for (;;) {
      const due = this.timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.timers = this.timers.filter((timer) => timer !== due);
      this.time = due.at;
      due.run();
      await settle();
    }
    this.time = end;
    await settle();
  }
}

const settle = async () => {
  for (let turn = 0; turn < 5; turn++) await Promise.resolve();
};

type Pending<T> = { resolve: (value: T) => void; reject: (problem: unknown) => void; signal: AbortSignal };

/** A fetcher whose answers the test gives, one request at a time. */
function service<T>() {
  const requests: Pending<T>[] = [];
  const fetch = (signal: AbortSignal) =>
    new Promise<T>((resolve, reject) => {
      requests.push({ resolve, reject, signal });
      signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    });
  return { requests, fetch };
}

function follow<T>(
  options: { poll?: (data: T) => Mode; visible?: boolean; initial?: T; revisit?: boolean } = {},
) {
  const clock = new TestClock();
  const api = service<T>();
  const states: ReadState<T>[] = [];
  const follower = new Follower<T>({
    fetch: api.fetch,
    poll: options.poll,
    clock,
    visible: options.visible ?? true,
    initial: options.initial,
    revisit: options.revisit,
    onChange: (state) => states.push(state),
  });
  return { clock, api, follower, states };
}

const failure = (status: number, code: string, retryAfter: number | null = null) =>
  new ApiError(status, code, "said", [], retryAfter);

type Jobs = { job: string };
const byJob = (data: Jobs): Mode => (data.job === "running" ? "active" : "idle");

test("loading, then data", async () => {
  const { api, follower } = follow<string>();
  expect(follower.state).toMatchObject({ loading: true, busy: false, data: undefined });
  follower.start();
  expect(follower.state).toMatchObject({ loading: true, busy: true });
  api.requests[0]!.resolve("first");
  await settle();
  expect(follower.state).toEqual({
    data: "first",
    error: null,
    loading: false,
    busy: false,
    stale: false,
    retryAt: null,
    stopped: null,
  });
});

test("a page with a list asks again after 5 seconds while work is under way, 30 otherwise", async () => {
  const { api, clock, follower } = follow<Jobs>({ poll: byJob });
  follower.start();
  api.requests[0]!.resolve({ job: "running" });
  await settle();
  await clock.advance(4999);
  expect(api.requests).toHaveLength(1);
  await clock.advance(1);
  expect(api.requests).toHaveLength(2);
  api.requests[1]!.resolve({ job: "succeeded" });
  await settle();
  await clock.advance(29999);
  expect(api.requests).toHaveLength(2);
  await clock.advance(1);
  expect(api.requests).toHaveLength(3);
});

test("a page that follows one job stops at a final state", async () => {
  const { api, clock, follower } = follow<Jobs>({
    poll: (data) => (data.job === "running" ? "active" : "off"),
  });
  follower.start();
  api.requests[0]!.resolve({ job: "running" });
  await settle();
  await clock.advance(5000);
  expect(api.requests).toHaveLength(2);
  api.requests[1]!.resolve({ job: "succeeded" });
  await settle();
  expect(clock.waiting).toBe(0);
  await clock.advance(600_000);
  expect(api.requests).toHaveLength(2);
  expect(follower.state).toMatchObject({ data: { job: "succeeded" }, stopped: null });
});

test("a page that does not poll makes one request", async () => {
  const { api, clock, follower } = follow<string>();
  follower.start();
  api.requests[0]!.resolve("only");
  await settle();
  await clock.advance(600_000);
  expect(api.requests).toHaveLength(1);
});

test("it never overlaps its own previous request", async () => {
  const { api, clock, follower } = follow<Jobs>({ poll: byJob });
  follower.start();
  api.requests[0]!.resolve({ job: "running" });
  await settle();
  await clock.advance(5000);
  expect(api.requests).toHaveLength(2);
  // The second is slow: no third is made however long it takes.
  await clock.advance(120_000);
  expect(api.requests).toHaveLength(2);
  // Seeing the tab again does not make one either.
  follower.setVisible(false);
  follower.setVisible(true);
  expect(api.requests).toHaveLength(2);
  api.requests[1]!.resolve({ job: "running" });
  await settle();
  await clock.advance(5000);
  expect(api.requests).toHaveLength(3);
});

test("it pauses in a hidden tab and asks at once when seen again", async () => {
  const { api, clock, follower } = follow<Jobs>({ poll: byJob });
  follower.start();
  api.requests[0]!.resolve({ job: "running" });
  await settle();
  follower.setVisible(false);
  await clock.advance(600_000);
  expect(api.requests).toHaveLength(1);
  follower.setVisible(true);
  expect(api.requests).toHaveLength(2);
});

test("an answer that arrives while the tab is hidden plans nothing until it is seen", async () => {
  const { api, clock, follower } = follow<Jobs>({ poll: byJob });
  follower.start();
  follower.setVisible(false);
  api.requests[0]!.resolve({ job: "running" });
  await settle();
  expect(follower.state.data).toEqual({ job: "running" });
  expect(clock.waiting).toBe(0);
  await clock.advance(60_000);
  expect(api.requests).toHaveLength(1);
  follower.setVisible(true);
  expect(api.requests).toHaveLength(2);
});

test("a page opened in a hidden tab still makes its first request", async () => {
  const { api, follower } = follow<string>({ visible: false });
  follower.start();
  expect(api.requests).toHaveLength(1);
});

test("a page that is not polling reads again when its tab is seen after being hidden", async () => {
  const { api, follower } = follow<string>();
  follower.start();
  api.requests[0]!.resolve("first");
  await settle();
  follower.setVisible(false);
  follower.setVisible(true);
  expect(api.requests).toHaveLength(2);
  api.requests[1]!.resolve("second");
  await settle();
  expect(follower.state.data).toBe("second");
});

test("a read that is not to be made again on a visit is not", async () => {
  const { api, follower } = follow<string>({ revisit: false });
  follower.start();
  api.requests[0]!.resolve("first");
  await settle();
  follower.setVisible(false);
  follower.setVisible(true);
  expect(api.requests).toHaveLength(1);
});

test("it reads again after the page's own write, giving up what was under way", async () => {
  const { api, follower } = follow<string>();
  follower.start();
  // The first read is still under way when the page writes and reads again.
  follower.reload();
  expect(api.requests).toHaveLength(2);
  expect(api.requests[0]!.signal.aborted).toBe(true);
  api.requests[1]!.resolve("after the write");
  await settle();
  expect(follower.state.data).toBe("after the write");
});

test("a late answer never replaces a newer one", async () => {
  const clock = new TestClock();
  const answers: ((value: string) => void)[] = [];
  const states: ReadState<string>[] = [];
  // A fetcher that ignores the signal, so the old answer does arrive.
  const follower = new Follower<string>({
    fetch: () => new Promise<string>((resolve) => answers.push(resolve)),
    clock,
    visible: true,
    onChange: (state) => states.push(state),
  });
  follower.start();
  follower.reload();
  answers[1]!("newer");
  await settle();
  answers[0]!("older, arriving late");
  await settle();
  expect(follower.state.data).toBe("newer");
  expect(states.every((state) => state.data !== "older, arriving late")).toBe(true);
});

test("leaving cancels what is under way and nothing more is asked or shown", async () => {
  const { api, clock, follower, states } = follow<Jobs>({ poll: byJob });
  follower.start();
  api.requests[0]!.resolve({ job: "running" });
  await settle();
  await clock.advance(5000);
  expect(api.requests).toHaveLength(2);
  const seen = states.length;
  follower.stop();
  expect(api.requests[1]!.signal.aborted).toBe(true);
  expect(clock.waiting).toBe(0);
  await clock.advance(600_000);
  follower.setVisible(false);
  follower.setVisible(true);
  follower.reload();
  expect(api.requests).toHaveLength(2);
  expect(states).toHaveLength(seen);
});

test("after a 429 it waits as Retry-After says, and says when it will try", async () => {
  const { api, clock, follower } = follow<Jobs>({ poll: byJob });
  follower.start();
  api.requests[0]!.resolve({ job: "running" });
  await settle();
  await clock.advance(5000);
  api.requests[1]!.reject(failure(429, "rate_limited", 20));
  await settle();
  expect(follower.state).toMatchObject({
    data: { job: "running" },
    stale: true,
    retryAt: clock.now() + 20_000,
    stopped: null,
  });
  expect(follower.state.error!.code).toBe("rate_limited");
  await clock.advance(19_999);
  expect(api.requests).toHaveLength(2);
  await clock.advance(1);
  expect(api.requests).toHaveLength(3);
});

test("the wait after a 429 is kept when the tab is hidden and seen again", async () => {
  const { api, clock, follower } = follow<string>();
  follower.start();
  api.requests[0]!.reject(failure(429, "rate_limited", 20));
  await settle();
  follower.setVisible(false);
  await clock.advance(5000);
  follower.setVisible(true);
  expect(api.requests).toHaveLength(1);
  await clock.advance(14_999);
  expect(api.requests).toHaveLength(1);
  await clock.advance(1);
  expect(api.requests).toHaveLength(2);
});

test("a wait that ran out while the tab was hidden is made up for at once", async () => {
  const { api, clock, follower } = follow<string>();
  follower.start();
  api.requests[0]!.reject(failure(503, "unavailable"));
  await settle();
  follower.setVisible(false);
  await clock.advance(60_000);
  expect(api.requests).toHaveLength(1);
  follower.setVisible(true);
  expect(api.requests).toHaveLength(2);
});

test("after a 503, a 500 or no answer it waits 5, 10, 20, 40, then 60 seconds, and one success puts it back", async () => {
  const { api, clock, follower } = follow<Jobs>({ poll: byJob });
  follower.start();
  const problems = [
    failure(503, "unavailable"),
    failure(500, "internal"),
    failure(0, "no_answer"),
    failure(503, "unavailable"),
    failure(503, "unavailable"),
    failure(503, "unavailable"),
  ];
  const waits = [5000, 10_000, 20_000, 40_000, 60_000, 60_000];
  for (const [turn, problem] of problems.entries()) {
    api.requests[turn]!.reject(problem);
    await settle();
    expect(follower.state).toMatchObject({ loading: false, retryAt: clock.now() + waits[turn]! });
    await clock.advance(waits[turn]! - 1);
    expect(api.requests, `during wait ${turn}`).toHaveLength(turn + 1);
    await clock.advance(1);
    expect(api.requests, `after wait ${turn}`).toHaveLength(turn + 2);
  }
  // One success: the error goes and the page is back to its own rate.
  api.requests[6]!.resolve({ job: "succeeded" });
  await settle();
  expect(follower.state).toMatchObject({ error: null, stale: false, retryAt: null });
  await clock.advance(30_000);
  expect(api.requests).toHaveLength(8);
  // And the next failure starts from 5 seconds again.
  api.requests[7]!.reject(failure(503, "unavailable"));
  await settle();
  await clock.advance(5000);
  expect(api.requests).toHaveLength(9);
});

test("what was loaded stays while a later read fails", async () => {
  const { api, clock, follower } = follow<Jobs>({ poll: byJob });
  follower.start();
  api.requests[0]!.resolve({ job: "running" });
  await settle();
  await clock.advance(5000);
  api.requests[1]!.reject(failure(503, "unavailable"));
  await settle();
  expect(follower.state).toMatchObject({ data: { job: "running" }, stale: true, loading: false });
});

test("a 401 stops everything", async () => {
  const { api, clock, follower } = follow<Jobs>({ poll: byJob });
  follower.start();
  api.requests[0]!.resolve({ job: "running" });
  await settle();
  await clock.advance(5000);
  api.requests[1]!.reject(failure(401, "unauthenticated"));
  await settle();
  expect(follower.state).toMatchObject({ stopped: "unauthenticated", retryAt: null });
  expect(clock.waiting).toBe(0);
  await clock.advance(600_000);
  follower.setVisible(false);
  follower.setVisible(true);
  expect(api.requests).toHaveLength(2);
  // What was on the page stays there.
  expect(follower.state.data).toEqual({ job: "running" });
});

test("a 404 for the thing followed stops and says it is gone", async () => {
  const { api, clock, follower } = follow<Jobs>({ poll: byJob });
  follower.start();
  api.requests[0]!.resolve({ job: "running" });
  await settle();
  await clock.advance(5000);
  api.requests[1]!.reject(failure(404, "not_found"));
  await settle();
  expect(follower.state).toMatchObject({ stopped: "gone" });
  await clock.advance(600_000);
  follower.setVisible(false);
  follower.setVisible(true);
  expect(api.requests).toHaveLength(2);
});

test("a 403 or a 422 is not tried again", async () => {
  for (const problem of [failure(403, "forbidden"), failure(422, "invalid_request")]) {
    const { api, clock, follower } = follow<string>();
    follower.start();
    api.requests[0]!.reject(problem);
    await settle();
    expect(follower.state).toMatchObject({ stopped: "refused", loading: false, error: problem });
    await clock.advance(600_000);
    expect(api.requests).toHaveLength(1);
  }
});

test("reading again by hand starts a stopped page again", async () => {
  const { api, follower } = follow<string>();
  follower.start();
  api.requests[0]!.reject(failure(404, "not_found"));
  await settle();
  follower.reload();
  expect(follower.state).toMatchObject({ stopped: null, busy: true });
  api.requests[1]!.resolve("back");
  await settle();
  expect(follower.state).toMatchObject({ data: "back", error: null, stopped: null });
});

test("an earlier answer is shown while the first read is under way", async () => {
  const { follower } = follow<string>({ initial: "from before" });
  expect(follower.state).toMatchObject({ data: "from before", loading: false });
  follower.start();
  expect(follower.state).toMatchObject({ data: "from before", loading: false, busy: true });
});

test("a fault of the page itself is shown and not tried again", async () => {
  const { api, clock, follower } = follow<string>();
  follower.start();
  api.requests[0]!.reject(new TypeError("undefined is not a function"));
  await settle();
  expect(follower.state).toMatchObject({ stopped: "refused" });
  expect(follower.state.error!.code).toBe("client_fault");
  await clock.advance(600_000);
  expect(api.requests).toHaveLength(1);
});
