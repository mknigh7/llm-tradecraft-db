// Dates and numbers as the artboards write them: `2026-11-02`, `14:31:08`,
// `0.91`, `2,946`. Instants are shown in the browser's own time zone.

const two = (value: number) => String(value).padStart(2, "0");

function instant(value: string | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** `2026-11-02`. A value that is a date already, with no time, is given
    back as it is, so that no time zone moves it. Nothing readable is "". */
export function formatDate(value: string | null | undefined): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = instant(value);
  if (date === null) return "";
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** `14:31:08`. */
export function formatTime(value: string | null | undefined): string {
  const date = instant(value);
  if (date === null) return "";
  return `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
}

/** `2026-11-02 14:31`. */
export function formatDateTime(value: string | null | undefined): string {
  const date = instant(value);
  if (date === null) return "";
  return `${formatDate(value)} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** A quality score or a confidence, `0.91`. Nothing is "". */
export function formatQuality(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "";
  return value.toFixed(2);
}

/** A count, `2,946`. */
export function formatCount(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "";
  const whole = Math.trunc(value);
  return `${whole < 0 ? "-" : ""}${String(Math.abs(whole)).replace(/\B(?=(\d{3})+$)/g, ",")}`;
}

/** `1 report`, `3 reports`, `2,946 techniques`. */
export function countOf(value: number, one: string, many = `${one}s`): string {
  return `${formatCount(value)} ${value === 1 ? one : many}`;
}

/** How long ago `value` was, as the artboards write a wait: `4 min`,
    `6 h`, `4 d`. Under a minute is `under 1 min`. Nothing readable, or a
    time still to come, is "". */
export function formatSpan(value: string | null | undefined, now: number): string {
  const date = instant(value);
  if (date === null) return "";
  const minutes = Math.floor((now - date.getTime()) / 60_000);
  if (minutes < 0) return "";
  if (minutes < 1) return "under 1 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h`;
  return `${formatCount(Math.floor(hours / 24))} d`;
}
