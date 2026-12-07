// The figure loader's rules (design 8.6, "Loading figures"), with no
// browser: the fetches, the clock and the object URLs are stood in for.
import { expect, test } from "vitest";
import { ApiError } from "../api/error";
import type { Urls } from "../api/objectUrl";
import { FigureLoader, NOT_A_PICTURE, type Clock, type Picture } from "./loader";

function urls() {
  const made: string[] = [];
  const revoked: string[] = [];
  const stand: Urls = {
    createObjectURL: () => {
      const url = `blob:test/${made.length + 1}`;
      made.push(url);
      return url;
    },
    revokeObjectURL: (url) => void revoked.push(url),
  };
  return { made, revoked, stand };
}

function clock() {
  let now = 0;
  let timers: { at: number; run: () => void }[] = [];
  const stand: Clock = {
    now: () => now,
    setTimeout: (run, ms) => {
      const timer = { at: now + ms, run };
      timers.push(timer);
      return timer;
    },
    clearTimeout: (timer) => {
      timers = timers.filter((one) => one !== timer);
    },
  };
  /** Moves the clock on and runs what came due. */
  const pass = (ms: number) => {
    now += ms;
    const due = timers.filter((timer) => timer.at <= now);
    timers = timers.filter((timer) => timer.at > now);
    for (const timer of due) timer.run();
  };
  return { stand, pass, waiting: () => timers.length };
}

const png = () => new Blob(["png"], { type: "image/png" });
/** Lets every promise that is ready run. */
const settle = async () => {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
};

/** A service whose answers the test gives, one request at a time. */
function service() {
  const calls: { id: string; signal: AbortSignal; answer: (blob: Blob) => void; fail: (error: unknown) => void }[] = [];
  const fetch = (id: string) => (signal: AbortSignal) =>
    new Promise<Blob>((resolve, reject) => {
      calls.push({ id, signal, answer: resolve, fail: reject });
      signal.addEventListener("abort", () => reject(new DOMException("given up", "AbortError")));
    });
  return { calls, fetch, ids: () => calls.map((call) => call.id) };
}

function setup(options: { keep?: number } = {}) {
  const u = urls();
  const c = clock();
  const s = service();
  const loader = new FigureLoader({ urls: u.stand, clock: c.stand, keep: options.keep });
  const shown = new Map<string, Picture[]>();
  const add = (id: string, name = id) => {
    shown.set(name, []);
    return loader.add(id, s.fetch(id), (picture) => shown.get(name)!.push(picture));
  };
  const last = (name: string) => shown.get(name)!.at(-1);
  return { ...u, ...c, ...s, loader, add, last, shown };
}

test("nothing is fetched until a figure is wanted", async () => {
  const t = setup();
  const figure = t.add("a");
  await settle();
  expect(t.calls).toHaveLength(0);
  figure.want();
  expect(t.ids()).toEqual(["a"]);
  expect(t.last("a")).toEqual({ state: "loading" });
});

test("four are fetched at a time, in the order asked for, and the next as one ends", async () => {
  const t = setup();
  const ids = Array.from({ length: 10 }, (_, index) => `f${index + 1}`);
  for (const id of ids) t.add(id).want();
  expect(t.ids()).toEqual(["f1", "f2", "f3", "f4"]);
  t.calls[1]!.answer(png());
  await settle();
  expect(t.ids()).toEqual(["f1", "f2", "f3", "f4", "f5"]);
  expect(t.last("f2")).toEqual({ state: "shown", url: "blob:test/1" });
  for (const call of [...t.calls]) call.answer(png());
  await settle();
  expect(t.ids()).toEqual(["f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9"]);
  for (const call of [...t.calls]) call.answer(png());
  await settle();
  for (const call of [...t.calls]) call.answer(png());
  await settle();
  // Every figure once, and never more than four under way.
  expect(t.ids()).toEqual(ids);
  expect(ids.map((id) => t.last(id)?.state)).toEqual(ids.map(() => "shown"));
});

test("a figure wanted first goes before those waiting", () => {
  const t = setup();
  for (const id of ["a", "b", "c", "d", "e", "f"]) t.add(id).want();
  t.add("viewer").want(true);
  t.calls[0]!.answer(png());
  return settle().then(() => expect(t.ids()).toEqual(["a", "b", "c", "d", "viewer"]));
});

test("one figure is fetched once: two places share the request and the blob, each with its own object URL", async () => {
  const t = setup();
  const card = t.add("a", "card");
  card.want();
  const viewer = t.add("a", "viewer");
  viewer.want(true);
  expect(t.ids()).toEqual(["a"]);
  t.calls[0]!.answer(png());
  await settle();
  expect(t.last("card")).toEqual({ state: "shown", url: "blob:test/1" });
  expect(t.last("viewer")).toEqual({ state: "shown", url: "blob:test/2" });
  // A place that comes later is given the blob without a request.
  const again = t.add("a", "again");
  again.want();
  expect(t.last("again")).toEqual({ state: "shown", url: "blob:test/3" });
  expect(t.ids()).toEqual(["a"]);
  // Each revokes its own, once, when it goes.
  viewer.remove();
  viewer.remove();
  expect(t.revoked).toEqual(["blob:test/2"]);
  card.remove();
  again.remove();
  expect(t.revoked).toEqual(["blob:test/2", "blob:test/1", "blob:test/3"]);
});

test("a figure that is removed has its request aborted, and its late answer makes no object URL", async () => {
  const t = setup();
  const figure = t.add("a");
  figure.want();
  t.add("b").want();
  figure.remove();
  expect(t.calls[0]!.signal.aborted).toBe(true);
  expect(t.calls[1]!.signal.aborted).toBe(false);
  t.calls[0]!.answer(png());
  await settle();
  expect(t.made).toEqual([]);
  // Its place in the four is free again.
  for (const id of ["c", "d", "e"]) t.add(id).want();
  expect(t.ids()).toEqual(["a", "b", "c", "d", "e"]);
});

test("a figure removed while it waits in the queue is never fetched", async () => {
  const t = setup();
  for (const id of ["a", "b", "c", "d"]) t.add(id).want();
  const waiting = t.add("e");
  waiting.want();
  waiting.remove();
  for (const call of [...t.calls]) call.answer(png());
  await settle();
  expect(t.ids()).toEqual(["a", "b", "c", "d"]);
});

test("a request is not aborted while another place still waits for the figure", async () => {
  const t = setup();
  const one = t.add("a", "one");
  one.want();
  t.add("a", "two").want();
  one.remove();
  expect(t.calls[0]!.signal.aborted).toBe(false);
  t.calls[0]!.answer(png());
  await settle();
  expect(t.last("two")?.state).toBe("shown");
  expect(t.made).toHaveLength(1);
});

test("a WebP is shown as a PNG is: figures are kept as WebP, and older ones as PNG", async () => {
  const t = setup();
  t.add("a").want();
  t.calls[0]!.answer(new Blob(["webp"], { type: "image/webp" }));
  await settle();
  expect(t.last("a")?.state).toBe("shown");
});

test("an answer that is not a picture of ours is refused, and not asked for again", async () => {
  const t = setup();
  t.add("a").want();
  t.calls[0]!.answer(new Blob(["<html>"], { type: "text/html" }));
  await settle();
  const picture = t.last("a");
  expect(picture?.state).toBe("failed");
  expect(picture?.state === "failed" && picture.error.message).toBe(NOT_A_PICTURE);
  expect(t.made).toEqual([]);
  t.pass(120_000);
  await settle();
  expect(t.calls).toHaveLength(1);
  // Another place for the same figure is told the same without a request.
  t.add("a", "other").want();
  expect(t.last("other")?.state).toBe("failed");
  expect(t.calls).toHaveLength(1);
});

test("a refusal is not tried again by itself; `retry` asks once more", async () => {
  const t = setup();
  const figure = t.add("a");
  figure.want();
  t.calls[0]!.fail(new ApiError(404, "not_found", "Figure not found."));
  await settle();
  expect(t.last("a")).toMatchObject({ state: "failed", error: { message: "Figure not found." } });
  t.pass(120_000);
  expect(t.calls).toHaveLength(1);
  figure.retry();
  expect(t.calls).toHaveLength(2);
  t.calls[1]!.answer(png());
  await settle();
  expect(t.last("a")?.state).toBe("shown");
});

test("after a failure that may pass, nothing is asked until the wait is over; the waits grow and end with a success", async () => {
  const t = setup();
  for (const id of ["a", "b", "c", "d", "e", "f"]) t.add(id).want();
  t.calls[0]!.fail(new ApiError(503, "unavailable", "The service is temporarily unavailable."));
  await settle();
  expect(t.last("a")?.state).toBe("retrying");
  // The three others under way go on; no new one starts.
  expect(t.calls.slice(1).map((call) => call.signal.aborted)).toEqual([false, false, false]);
  expect(t.calls).toHaveLength(4);
  t.pass(4_999);
  expect(t.calls).toHaveLength(4);
  t.pass(1);
  // The failed one first, then the queue.
  expect(t.ids().slice(4)).toEqual(["a"]);
  t.calls[4]!.fail(new ApiError(0, "no_answer", "The service could not be reached."));
  await settle();
  t.pass(9_999);
  expect(t.ids()).toEqual(["a", "b", "c", "d", "a"]);
  t.pass(1);
  expect(t.ids().slice(5)).toEqual(["a"]);
  t.calls[5]!.answer(png());
  await settle();
  expect(t.last("a")?.state).toBe("shown");
  // After one success the queue goes on, and the next failure waits 5 seconds again.
  expect(t.ids().slice(6)).toEqual(["e"]);
  t.calls[6]!.fail(new ApiError(503, "unavailable", "The service is temporarily unavailable."));
  await settle();
  t.pass(5_000);
  expect(t.ids().slice(7)).toEqual(["e"]);
});

test("a wait the service asked for is kept, also when another request fails meanwhile", async () => {
  const t = setup();
  for (const id of ["a", "b", "c"]) t.add(id).want();
  t.calls[0]!.fail(new ApiError(429, "rate_limited", "Too many requests.", [], 60));
  await settle();
  t.calls[1]!.fail(new ApiError(503, "unavailable", "The service is temporarily unavailable."));
  await settle();
  t.pass(59_999);
  expect(t.calls).toHaveLength(3);
  t.pass(1);
  expect(t.ids().slice(3)).toEqual(["b", "a"]);
});

test("`retry` on a figure that waits to be tried again asks now", async () => {
  const t = setup();
  const figure = t.add("a");
  figure.want();
  t.calls[0]!.fail(new ApiError(500, "internal", "Internal error."));
  await settle();
  figure.retry();
  expect(t.calls).toHaveLength(2);
  expect(t.waiting()).toBe(0);
});

test("when the key changes, requests are aborted, an answer that still arrives is thrown away, every object URL is revoked, and the figures are fetched again", async () => {
  const t = setup();
  t.add("a").want();
  t.add("b").want();
  t.calls[0]!.answer(png());
  await settle();
  expect(t.made).toEqual(["blob:test/1"]);
  // The answer for "b" has arrived and is not yet handed on when the key
  // changes: a request given up can no longer be answered, so this is the
  // answer that "still arrives".
  t.calls[1]!.answer(png());
  t.loader.reset(true);
  expect(t.revoked).toEqual(["blob:test/1"]);
  expect(t.calls[1]!.signal.aborted).toBe(true);
  // Both are asked for again, with whatever key the fetcher now sends.
  expect(t.ids()).toEqual(["a", "b", "a", "b"]);
  expect(t.shown.get("a")!.map((picture) => picture.state)).toEqual([
    "loading",
    "shown",
    "waiting",
    "loading",
  ]);
  // The old answer for "b" is handed on now: nothing is made of it.
  await settle();
  expect(t.made).toEqual(["blob:test/1"]);
  expect(t.last("b")).toEqual({ state: "loading" });
  t.calls[3]!.answer(png());
  await settle();
  expect(t.last("b")).toEqual({ state: "shown", url: "blob:test/2" });
});

test("when the key is removed nothing is asked; the next key fetches what was wanted", async () => {
  const t = setup();
  const figure = t.add("a");
  figure.want();
  t.add("unseen");
  t.calls[0]!.answer(png());
  await settle();
  t.loader.reset(false);
  expect(t.last("a")).toEqual({ state: "waiting" });
  expect(t.revoked).toEqual(["blob:test/1"]);
  expect(t.calls).toHaveLength(1);
  t.loader.reset(true);
  // Only what was near the viewport.
  expect(t.ids()).toEqual(["a", "a"]);
});

test("pictures no place shows are kept up to a bound, the oldest dropped first, and all are dropped when the key changes", async () => {
  const t = setup({ keep: 2 });
  for (const id of ["a", "b", "c"]) {
    const figure = t.add(id);
    figure.want();
    t.calls.at(-1)!.answer(png());
    await settle();
    figure.remove();
  }
  expect(t.loader.kept()).toBe(2);
  expect(t.made).toHaveLength(3);
  expect(t.revoked).toHaveLength(3);
  // "b" and "c" are still there; "a" is fetched anew.
  t.add("c").want();
  t.add("b").want();
  expect(t.calls).toHaveLength(3);
  t.add("a").want();
  expect(t.ids()).toEqual(["a", "b", "c", "a"]);
  t.loader.reset(false);
  expect(t.loader.kept()).toBe(0);
  expect(t.made).toHaveLength(5);
  expect(t.revoked).toHaveLength(5);
  // Nothing of the old key is given out afterwards.
  t.loader.reset(true);
  const later = t.add("b", "later");
  later.want();
  expect(t.last("later")).toEqual({ state: "loading" });
});

test("a key the service refuses leaves the figures waiting for the reset that follows", async () => {
  const t = setup();
  t.add("a").want();
  t.calls[0]!.fail(new ApiError(401, "unauthenticated", "A valid API key is required."));
  await settle();
  expect(t.last("a")).toEqual({ state: "waiting" });
  t.pass(120_000);
  expect(t.calls).toHaveLength(1);
});

test("a hundred figures wanted at once are fetched four at a time, each once", async () => {
  const t = setup();
  const ids = Array.from({ length: 100 }, (_, index) => `f${index + 1}`);
  for (const id of ids) t.add(id).want();
  let most = 0;
  let answered = 0;
  while (answered < 100) {
    const open = t.calls.slice(answered);
    most = Math.max(most, open.length);
    for (const call of open) call.answer(png());
    answered += open.length;
    await settle();
  }
  expect(most).toBe(4);
  expect(t.ids()).toEqual(ids);
  expect(t.made).toHaveLength(100);
});
