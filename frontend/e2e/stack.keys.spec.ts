// The two helpers the real-API tests give a key to Playwright with
// (real/stack.ts) say a failure without the key. Playwright's own message
// for a call that fails has the log of the call, and the log has the key:
// the request's headers, and what was typed. The key here is made up, and
// nothing listens at the address the failing requests go to. The stack is
// not asked anything.
import { createServer } from "node:http";
import { expect, test } from "./fixtures";
import { send, typeKey } from "./real/stack";

/** Not a key of any service. */
const KEY = "ltdb_00000000_made-up-for-this-test";
/** Port 1 of this machine: nothing listens there. */
const NOWHERE = "http://127.0.0.1:1/reports";
/** A field of a kind that is not typed into: `fill` fails at once, with
    no time to wait out. */
const NOT_TYPED_INTO = '<input type="checkbox" aria-label="API key">';

type Asked = { method: string; path: string; authorization: string | null; body: unknown };

/** A service of the test's own, on a free port of this machine: it
    answers 200 and keeps what it was asked. */
async function listening(): Promise<{ origin: string; asked: Asked[]; close: () => void }> {
  const asked: Asked[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      asked.push({
        method: request.method ?? "",
        path: request.url ?? "",
        authorization: request.headers.authorization ?? null,
        body: body === "" ? null : (JSON.parse(body) as unknown),
      });
      response.writeHead(200, { "Content-Type": "application/json" }).end('{"heard":true}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  return {
    origin: `http://127.0.0.1:${port}`,
    asked,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

function failureOf(call: Promise<unknown>): Promise<Error | null> {
  return call.then(
    () => null,
    (failure: Error) => failure,
  );
}

/** Everything of an error that a reporter prints. It prints a cause too,
    and the cause of that one: the helpers' errors have none. */
function printed(error: Error): string {
  expect(error.cause, "the error has no cause").toBeUndefined();
  return [error.message, error.stack].join("\n");
}

test("Playwright's own message has the key, for a request that gets no answer and for a key that cannot be typed", async ({
  page,
}) => {
  // What the helpers are for. If this fails, Playwright no longer prints
  // what a call was given, and the helpers can be looked at again.
  const request = await failureOf(
    page.request.get(NOWHERE, { headers: { Authorization: `Bearer ${KEY}` } }),
  );
  expect(request?.message).toContain(`Bearer ${KEY}`);

  await page.setContent(NOT_TYPED_INTO);
  const typing = await failureOf(page.locator("input").fill(KEY));
  expect(typing?.message).toContain(`fill("${KEY}")`);
});

test("a request with a key that gets no answer fails with its method, its address and the cause, and no key", async ({
  page,
}) => {
  const failure = await failureOf(send(page, { key: KEY }, "GET", NOWHERE));
  expect(failure?.message).toMatch(
    /^GET http:\/\/127\.0\.0\.1:1\/reports got no answer: apiRequestContext\.fetch: [^\n]*ECONNREFUSED[^\n]*$/,
  );
  expect(printed(failure!)).not.toContain(KEY);
  expect(printed(failure!)).not.toMatch(/bearer|authorization|call log/i);
});

test("a key that cannot be typed fails in Playwright's words, with the key left out of them", async ({
  page,
}) => {
  await page.setContent(NOT_TYPED_INTO);
  const failure = await failureOf(typeKey(page.locator("input"), { key: KEY }));
  // The log is kept: why it could not be typed into, and what the field was.
  expect(failure?.message).toContain('locator.fill: Error: Input of type "checkbox" cannot be filled');
  expect(failure?.message).toContain('locator resolved to <input type="checkbox"');
  expect(failure?.message).toContain('fill("(the key)")');
  expect(printed(failure!)).not.toContain(KEY);
});

test("a key that can be typed is in the field", async ({ page }) => {
  await page.setContent('<label>API key <input type="password"></label>');
  const field = page.getByRole("textbox", { name: "API key" });
  await typeKey(field, { key: KEY });
  await expect(field).toHaveValue(KEY);
});

test("a request that is answered went with the key, its method and its body, and the answer is the caller's to read", async ({
  page,
}) => {
  const service = await listening();
  try {
    const answer = await send(page, { key: KEY }, "POST", `${service.origin}/search`, { query: "x" });
    expect([answer.status(), await answer.json()]).toEqual([200, { heard: true }]);
    // A tab that holds no key: the words go out as they always did.
    await send(page, { key: null }, "GET", `${service.origin}/reports?limit=1`);
    expect(service.asked).toEqual([
      { method: "POST", path: "/search", authorization: `Bearer ${KEY}`, body: { query: "x" } },
      { method: "GET", path: "/reports?limit=1", authorization: "Bearer null", body: null },
    ]);
  } finally {
    service.close();
  }
});
