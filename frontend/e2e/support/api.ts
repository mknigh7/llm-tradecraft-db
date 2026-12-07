// Answers the API's requests in a browser test and records each one, so
// that a test asserts the method, path, query and body of what the page
// sent and not only that something was sent.
//
//   api.answer("get", "/reports/{report_id}", report);        // 200 with JSON
//   api.answer("post", "/campaigns", () => refuse(409, "conflict", "..."));
//   expect(api.calls("post", "/campaigns")[0]!.body).toEqual({ name: "x" });
//
// A request to the API that no answer was registered for fails the test.
import type { Page, Route } from "@playwright/test";
import type { components, paths } from "../../src/api/schema";

export type Method = "get" | "post" | "put" | "patch" | "delete";
type ErrorBody = components["schemas"]["ErrorResponse"];

type JsonOf<R> = R extends { content: { "application/json": infer T } } ? T : never;
type Responses<P extends keyof paths, M extends Method> = paths[P] extends Record<
  M,
  { responses: infer R }
>
  ? R
  : never;
/** What the API document says a success of this request carries. */
export type Success<P extends keyof paths, M extends Method> =
  Responses<P, M> extends infer R
    ?
        | (R extends { 200: infer A } ? JsonOf<A> : never)
        | (R extends { 201: infer A } ? JsonOf<A> : never)
        | (R extends { 202: infer A } ? JsonOf<A> : never)
    : never;

/** One request the page made. */
export type Call = {
  method: Method;
  /** The path as sent, without the query. */
  path: string;
  /** The values of `{name}` parts of the pattern that matched. */
  params: Record<string, string>;
  /** Every value of every query parameter, in the order sent. */
  query: Record<string, string[]>;
  /** The JSON body, the text of another body, or null. */
  body: unknown;
  /** The body's bytes as they were sent, or null: for a file. */
  bytes: Buffer | null;
  /** The bearer key sent, or null. */
  key: string | null;
  headers: Record<string, string>;
  /** True once the page has given the request up. */
  aborted: boolean;
};

export type Reply<T = unknown> = {
  status?: number;
  json?: T | ErrorBody;
  headers?: Record<string, string>;
  /** A body that is not JSON, with its type. */
  body?: Buffer | string;
  contentType?: string;
  /** No answer at all: the connection fails. */
  drop?: boolean;
};

export type Answer<T> = T | ((call: Call) => Reply<T> | T | Promise<Reply<T> | T>);

const REPLY = Symbol("reply");

function mark<T>(reply: Reply<T>): Reply<T> {
  return Object.assign(reply, { [REPLY]: true });
}

/** A success with a status other than 200, or with headers. */
export function reply<T>(json: T, status = 200, headers?: Record<string, string>): Reply<T> {
  return mark({ status, json, headers });
}

/** An error answer in the service's form. */
export function refuse(
  status: number,
  code: string,
  message: string,
  fields?: { field: string; message: string }[],
  headers?: Record<string, string>,
): Reply<never> {
  const body: ErrorBody = { error: { code, message, fields: fields ?? null } };
  return mark<never>({ status, json: body, headers });
}

/** An answer with no body. */
export function empty(status = 204): Reply<never> {
  return mark({ status });
}

/** An answer that is not JSON: a PNG, a file, Markdown text. */
export function raw(body: Buffer | string, contentType: string, headers?: Record<string, string>): Reply<never> {
  return mark({ status: 200, body, contentType, headers });
}

/** No answer: the request fails as it does when the service is down. */
export function noAnswer(): Reply<never> {
  return mark({ drop: true });
}

/** A promise a test settles when it wants a held answer to go out. */
export function held<T = void>(): { promise: Promise<T>; release: (value: T) => void } {
  let release!: (value: T) => void;
  const promise = new Promise<T>((resolve) => (release = resolve));
  return { promise, release };
}

type Handler = {
  method: Method;
  pattern: string;
  match: RegExp;
  names: string[];
  answer: Answer<unknown>;
};

function compile(pattern: string): { match: RegExp; names: string[] } {
  const names: string[] = [];
  const source = pattern
    .split("/")
    .map((part) => {
      const name = /^\{(.+)\}$/.exec(part)?.[1];
      if (name === undefined) return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      names.push(name);
      return "([^/]+)";
    })
    .join("/");
  return { match: new RegExp(`^${source}$`), names };
}

export class Api {
  private handlers: Handler[] = [];
  private made: (Call & { pattern: string | null })[] = [];

  constructor(private readonly page: Page) {}

  /** Starts answering. Everything on the origin outside /app/ is the API's. */
  async start(): Promise<void> {
    await this.page.route(
      (url) => !url.pathname.startsWith("/app/") && url.pathname !== "/app",
      (route) => this.handle(route),
    );
  }

  /** Registers the answer to a request. A later registration for the same
      method and pattern replaces an earlier one. */
  answer<P extends keyof paths & string, M extends Method>(
    method: M,
    pattern: P,
    answer: Answer<Success<P, M>>,
  ): this {
    this.handlers = this.handlers.filter(
      (handler) => !(handler.method === method && handler.pattern === pattern),
    );
    this.handlers.unshift({ method, pattern, ...compile(pattern), answer: answer as Answer<unknown> });
    return this;
  }

  /** The requests made that matched this method and pattern, oldest first. */
  calls(method: Method, pattern: keyof paths & string): Call[] {
    return this.made.filter((call) => call.method === method && call.pattern === pattern);
  }

  /** Every request made, oldest first, as "GET /path?query". */
  log(): string[] {
    return this.made.map((call) => {
      const query = new URLSearchParams(
        Object.entries(call.query).flatMap(([name, values]) => values.map((value) => [name, value])),
      ).toString();
      return `${call.method.toUpperCase()} ${call.path}${query ? `?${query}` : ""}`;
    });
  }

  /** Requests that nothing was registered for. The fixture fails on any. */
  unanswered(): string[] {
    return this.made
      .filter((call) => call.pattern === null)
      .map((call) => `${call.method.toUpperCase()} ${call.path}`);
  }

  private async handle(route: Route): Promise<void> {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method().toLowerCase() as Method;
    const query: Record<string, string[]> = {};
    for (const [name, value] of url.searchParams) (query[name] ??= []).push(value);
    const headers = request.headers();
    let body: unknown = request.postData();
    if (typeof body === "string" && (headers["content-type"] ?? "").includes("json")) {
      try {
        body = JSON.parse(body);
      } catch {
        // Left as the text that was sent.
      }
    }
    const handler = this.handlers.find(
      (candidate) => candidate.method === method && candidate.match.test(url.pathname),
    );
    const params: Record<string, string> = {};
    if (handler) {
      const found = handler.match.exec(url.pathname)!;
      handler.names.forEach((name, index) => (params[name] = decodeURIComponent(found[index + 1]!)));
    }
    const authorization = headers["authorization"];
    const call: Call & { pattern: string | null } = {
      method,
      path: url.pathname,
      params,
      query,
      body,
      bytes: request.postDataBuffer(),
      key: authorization?.startsWith("Bearer ") ? authorization.slice(7) : null,
      headers,
      aborted: false,
      pattern: handler?.pattern ?? null,
    };
    this.made.push(call);
    const gone = (failed: { url(): string }) => {
      if (failed === request) call.aborted = true;
    };
    this.page.on("requestfailed", gone);
    try {
      if (!handler) {
        await route.fulfill({
          status: 500,
          json: { error: { code: "internal", message: "The test registered no answer.", fields: null } },
        });
        return;
      }
      const given =
        typeof handler.answer === "function"
          ? await (handler.answer as (call: Call) => unknown)(call)
          : handler.answer;
      const answer: Reply =
        given !== null && typeof given === "object" && REPLY in given
          ? (given as Reply)
          : { status: 200, json: given };
      // The page may have given the request up while the answer was held.
      if (answer.drop) await route.abort("connectionfailed").catch(() => {});
      else if (answer.body !== undefined)
        await route
          .fulfill({
            status: answer.status ?? 200,
            body: answer.body,
            contentType: answer.contentType,
            headers: answer.headers,
          })
          .catch(() => {});
      else if (answer.json === undefined)
        await route.fulfill({ status: answer.status ?? 204, headers: answer.headers }).catch(() => {});
      else
        await route
          .fulfill({ status: answer.status ?? 200, json: answer.json, headers: answer.headers })
          .catch(() => {});
    } finally {
      this.page.off("requestfailed", gone);
    }
  }
}
