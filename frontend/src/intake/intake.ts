// Adding a report (the canvas's AddReport artboard; design 6.10): the
// two requests' contents from the form, what the form refuses before
// anything is sent, and the page's words. Pure.
import type { ReportRow, UploadQuery, UrlSubmission } from "../api/client";
import { formatSpan } from "../components/formats";

/** How the report is given. */
export type Source = "link" | "file";

/** The optional details, as typed. */
export type Details = { title: string; publisher: string; published_on: string };

export const NO_DETAILS: Details = { title: "", publisher: "", published_on: "" };

/** The fields of the form a refusal of the service can name. `filename`
    and `file` both stand under the file field. */
export const LINK_FIELDS = ["url", "title", "publisher", "published_on"] as const;
export const FILE_FIELDS = ["filename", "file", "title", "publisher", "published_on"] as const;

/** The details that were filled in, without the spaces around a text.
    One left empty is not sent: the service takes a missing field as
    none, and refuses an empty text. */
function filled(details: Details): Partial<Details> {
  const sent: Partial<Details> = {};
  const title = details.title.trim();
  const publisher = details.publisher.trim();
  if (title !== "") sent.title = title;
  if (publisher !== "") sent.publisher = publisher;
  if (details.published_on !== "") sent.published_on = details.published_on;
  return sent;
}

/** The body of `POST /reports/url`. */
export function linkBody(url: string, details: Details): UrlSubmission {
  return { url: url.trim(), ...filled(details) };
}

/** The query of `POST /reports/upload`; its body is the file. */
export function uploadQuery(filename: string, details: Details): UploadQuery {
  return { filename, ...filled(details) };
}

/** What the form says of a link it does not send. What is wrong with a
    link that was typed is the service's to say. */
export function linkRefusal(url: string): string | null {
  return url.trim() === "" ? "Give the link to the report." : null;
}

/** The most a file may weigh: 100 MiB, as the artboard says and the
    service's default is (design 4.4, 6.10). */
export const MAX_FILE_BYTES = 100 * 1024 * 1024;

/** How much of a file is looked at to tell its kind, as the service does. */
export const SNIFF_BYTES = 4096;

const BOMS: readonly (readonly number[])[] = [
  [0xef, 0xbb, 0xbf],
  [0xff, 0xfe, 0x00, 0x00],
  [0x00, 0x00, 0xfe, 0xff],
  [0xff, 0xfe],
  [0xfe, 0xff],
];

const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-

function holds(bytes: Uint8Array, part: readonly number[], within: number): boolean {
  const end = Math.min(bytes.length, within) - part.length;
  for (let at = 0; at <= end; at++) {
    if (part.every((byte, index) => bytes[at + index] === byte)) return true;
  }
  return false;
}

/** Whether a file's first bytes are of a kind the service converts: a
    PDF, or text (HTML, plain text, Markdown). The service decides this
    from the content when its ingest job runs, and that job fails for
    anything else (`ingest/detect.py`: a NUL among the first 4,096 bytes
    of a file that is no PDF and starts with no byte order mark). The
    page reads the same bytes by the same rule, so that such a file is
    refused before it is sent. */
export function supported(head: Uint8Array): boolean {
  if (holds(head, PDF, 1024)) return true;
  if (BOMS.some((bom) => bom.every((byte, index) => head[index] === byte))) return true;
  return !head.subarray(0, SNIFF_BYTES).includes(0);
}

/** What the form says of a file it does not send, from its size alone. */
export function sizeRefusal(size: number): string | null {
  if (size === 0) return "The file is empty.";
  if (size > MAX_FILE_BYTES) return "The file is larger than 100 MiB.";
  return null;
}

export const NO_FILE = "Choose a file.";
export const NOT_SUPPORTED = "The file is not HTML, PDF, plain text or Markdown.";

/** The five steps of "What happens next". */
export const STEPS: readonly { title: string; you: boolean; what: string }[] = [
  { title: "Ingest", you: false, what: "download, snapshot, convert to Markdown" },
  { title: "Confirm the text", you: true, what: "edit the draft, then freeze it" },
  { title: "Capture figures", you: false, what: "find and download the images" },
  { title: "Select figures", you: true, what: "keep the ones worth describing" },
  {
    title: "Enrich",
    you: false,
    what: "behaviors, techniques, entities, quality score, search index; then ready",
  },
];

/** The paragraph of "Report added". A file was stored when it was sent;
    only a link is downloaded by the job. */
export function addedWords(source: Source): string {
  const does =
    source === "link"
      ? "The ingest job is downloading it, storing a snapshot and converting it to Markdown."
      : "The ingest job is converting it to Markdown.";
  return `${does} You don't need to stay on this page. When it finishes, the report appears in the review queue under "Text to confirm".`;
}

/** The line under a recent report's title: "Sample Publisher Five ·
    added 6 h ago from a link". */
export function recentMeta(
  report: Pick<ReportRow, "publisher" | "ingested_at" | "source_url">,
  now: number,
): string {
  const span = formatSpan(report.ingested_at, now);
  const added = `added ${span === "" ? "" : `${span} ago `}from a ${report.source_url !== null ? "link" : "file"}`;
  return report.publisher !== null && report.publisher !== ""
    ? `${report.publisher} · ${added}`
    : added;
}

/** How many reports "Added recently" lists. */
export const RECENT = 5;
