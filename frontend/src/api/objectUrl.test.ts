// The object URL of a fetched blob: made once, revoked once, and not made
// for an answer that arrives after the request was given up.
import { expect, test } from "vitest";
import { fetchObjectUrl, hold, type Urls } from "./objectUrl";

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

const blob = () => new Blob(["x"], { type: "image/png" });

test("a held blob is revoked once, however often it is asked", () => {
  const { made, revoked, stand } = urls();
  const held = hold(blob(), stand);
  expect(held.url).toBe("blob:test/1");
  expect(made).toEqual(["blob:test/1"]);
  held.revoke();
  held.revoke();
  expect(revoked).toEqual(["blob:test/1"]);
});

test("a fetched blob is held, and the fetcher is given the signal", async () => {
  const { made, stand } = urls();
  const controller = new AbortController();
  let given: AbortSignal | null = null;
  const held = await fetchObjectUrl(
    async (signal) => {
      given = signal;
      return blob();
    },
    controller.signal,
    stand,
  );
  expect(given).toBe(controller.signal);
  expect(held.url).toBe(made[0]);
});

test("an answer that arrives after the request was given up makes no object URL", async () => {
  const { made, stand } = urls();
  const controller = new AbortController();
  let release!: (value: Blob) => void;
  const pending = fetchObjectUrl(
    () => new Promise<Blob>((resolve) => (release = resolve)),
    controller.signal,
    stand,
  );
  controller.abort();
  release(blob());
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(made).toEqual([]);
});

test("a request given up before it starts is not made", async () => {
  const { made, stand } = urls();
  const controller = new AbortController();
  controller.abort();
  let asked = false;
  await expect(
    fetchObjectUrl(
      async () => {
        asked = true;
        return blob();
      },
      controller.signal,
      stand,
    ),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(asked).toBe(false);
  expect(made).toEqual([]);
});

test("a failed fetch is passed on and holds nothing", async () => {
  const { made, stand } = urls();
  const failure = new Error("refused");
  await expect(
    fetchObjectUrl(() => Promise.reject(failure), new AbortController().signal, stand),
  ).rejects.toBe(failure);
  expect(made).toEqual([]);
});
