// The application's error for an answer that is not a success (design
// 8.6). It is in a file of its own, with nothing of the browser in it, so
// that what decides by it can be tested without one.

/** An answer from the service that is not a success. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    /** The service's code, or `no_answer` when nothing readable came back. */
    readonly code: string,
    message: string,
    readonly fields: { field: string; message: string }[] = [],
    /** The seconds a `Retry-After` header asked for, or null. */
    readonly retryAfter: number | null = null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** The whole seconds of a `Retry-After` header, or null when it has none
    that can be read. The service sends seconds, never a date. */
export function retryAfterOf(header: string | null): number | null {
  if (header === null || !/^\s*\d+\s*$/.test(header)) return null;
  return Number(header);
}
