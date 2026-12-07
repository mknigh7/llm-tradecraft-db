// What the real-API tests know of the test stack (deploy/e2e/stack.sh):
// the three keys the seed made and what it seeded. Both files are written
// by the seed into e2e/.stack/, which git ignores.
//
// A key is never printed. It goes to three places: the tab's storage
// (`withKey`), the key field (`typeKey`) and the header of a request made
// beside the page (`send`). Playwright's message for a call that fails
// lists what the call was given, so a key typed or sent by a test's own
// call to Playwright would be printed with the failure: the two helpers
// say the failure again without it, and every test uses them.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { APIResponse, Locator, Page } from "@playwright/test";
import { expect } from "../fixtures";

export type Role = "reader" | "submitter" | "operator";

const directory = join(dirname(fileURLToPath(import.meta.url)), "..", ".stack");

function read<T>(name: string): T {
  return JSON.parse(readFileSync(join(directory, name), "utf8")) as T;
}

/** The key of a role. Read when asked for, since each seeding makes new keys. */
export function keyOf(role: Role): string {
  const key = read<Record<Role, string>>("keys.json")[role];
  if (!key) throw new Error(`the test stack has no ${role} key; run deploy/e2e/stack.sh seed`);
  return key;
}

/** Puts the role's key in the tab before the page loads, as a key already
    accepted in this session would be. */
export async function withKey(page: Page, role: Role): Promise<void> {
  await page.addInitScript((key) => sessionStorage.setItem("ltdb.key", key), keyOf(role));
}

/** Whose key a helper uses: a role's, or one the test holds already
    (`{ key: await tabKey(page) }`, the key the page itself uses). */
export type By<Key = string> = Role | { key: Key };

const keyBy = <Key>(by: By<Key>) => (typeof by === "string" ? keyOf(by) : by.key);

/** What stands where a key was in the words of a failure. */
const NO_KEY = "(the key)";

function words(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

function without(key: string | null, text: string): string {
  return key ? text.split(key).join(NO_KEY) : text;
}

/** The key the tab holds, or null. */
export function tabKey(page: Page): Promise<string | null> {
  return page.evaluate(() => sessionStorage.getItem("ltdb.key"));
}

/** Makes a request with a key beside the page, as another client makes
    it: to the service through the proxy, or to any address. The answer
    is the caller's to read, whatever its status.

    A request that gets no answer (no connection, or none in time) fails
    with its method, its address and the first line of Playwright's
    message. The rest of that message is the log of the call, and the log
    lists the request's headers, the key among them. */
export async function send(
  page: Page,
  by: By<string | null>,
  method: string,
  path: string,
  data?: unknown,
): Promise<APIResponse> {
  const key = keyBy(by);
  try {
    return await page.request.fetch(path, {
      method,
      headers: { Authorization: `Bearer ${key}` },
      ...(data === undefined ? {} : { data }),
    });
  } catch (failure) {
    const first = words(failure).split("\n")[0]!;
    // Not kept as the cause: a reporter prints a cause too, with its log.
    // eslint-disable-next-line preserve-caught-error
    throw new Error(`${method} ${path} got no answer: ${without(key, first)}`);
  }
}

/** Types a key into a field. A failure is said in Playwright's words,
    the log of the call with them, but for the key: the log has what was
    typed. */
export async function typeKey(field: Locator, by: By): Promise<void> {
  const key = keyBy(by);
  try {
    await field.fill(key);
  } catch (failure) {
    // Not kept as the cause, as in `send`.
    // eslint-disable-next-line preserve-caught-error
    throw new Error(without(key, words(failure)));
  }
}

/** Makes a request to the service itself with the role's key, through the
    proxy, for a test to compare the page with what the service says. */
export async function ask<T>(page: Page, role: Role, path: string): Promise<T> {
  const response = await send(page, role, "GET", path);
  expect(response.status(), `GET ${path}`).toBe(200);
  return (await response.json()) as T;
}

/** What the seed wrote, by name (src/llm_tradecraft_db/testing/seed.py). */
export function manifest<T = Record<string, unknown>>(): T {
  return read<T>("manifest.json");
}

export type Answered = { status: number; type: string; json: unknown };

/** Makes a request from inside the page, as the application's own
    requests are made: same origin, under the page's policy, with the key
    the tab holds. */
export async function fromPage(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<Answered> {
  return page.evaluate(
    async ([method, path, body]) => {
      const key = sessionStorage.getItem("ltdb.key");
      const response = await fetch(path as string, {
        method: method as string,
        headers: {
          ...(key ? { Authorization: `Bearer ${key}` } : {}),
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
      });
      const type = response.headers.get("content-type") ?? "";
      return {
        status: response.status,
        type,
        json: type.includes("json") ? await response.json() : null,
      };
    },
    [method, path, body] as const,
  );
}

const STANDIN = process.env.LTDB_STANDIN ?? "http://127.0.0.1:8082";

/** Makes the stand-in for the embedding model fail, or answer again. */
export async function standInFails(page: Page, fail: boolean): Promise<void> {
  const response = await page.request.post(`${STANDIN}/_control`, { data: { fail } });
  expect(response.ok()).toBe(true);
}
