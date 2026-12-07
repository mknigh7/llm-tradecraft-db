import { expect, test } from "vitest";
import {
  addedWords,
  linkBody,
  linkRefusal,
  MAX_FILE_BYTES,
  recentMeta,
  sizeRefusal,
  supported,
  uploadQuery,
} from "./intake";

const NONE = { title: "", publisher: "", published_on: "" };
const bytes = (text: string) => new TextEncoder().encode(text);

test("a link is sent with the details that were filled in, and nothing else", () => {
  expect(linkBody("https://example.invalid/a", NONE)).toEqual({ url: "https://example.invalid/a" });
  expect(
    linkBody("  https://example.invalid/a ", {
      title: " A title ",
      publisher: "",
      published_on: "2026-11-02",
    }),
  ).toEqual({ url: "https://example.invalid/a", title: "A title", published_on: "2026-11-02" });
  expect(
    linkBody("https://example.invalid/a", { title: "   ", publisher: " P ", published_on: "" }),
  ).toEqual({ url: "https://example.invalid/a", publisher: "P" });
});

test("a file is sent with its name as it is, and the details that were filled in", () => {
  expect(uploadQuery("report one.pdf", NONE)).toEqual({ filename: "report one.pdf" });
  expect(
    uploadQuery("a.md", { title: "T", publisher: "P", published_on: "2026-01-31" }),
  ).toEqual({ filename: "a.md", title: "T", publisher: "P", published_on: "2026-01-31" });
});

test("an empty link is refused by the form; anything typed is the service's to judge", () => {
  expect(linkRefusal("")).toBe("Give the link to the report.");
  expect(linkRefusal("   ")).toBe("Give the link to the report.");
  expect(linkRefusal("not a link")).toBeNull();
  expect(linkRefusal("https://example.invalid/")).toBeNull();
});

test("a file is refused by its size when it is empty or over 100 MiB", () => {
  expect(sizeRefusal(0)).toBe("The file is empty.");
  expect(sizeRefusal(1)).toBeNull();
  expect(sizeRefusal(MAX_FILE_BYTES)).toBeNull();
  expect(sizeRefusal(MAX_FILE_BYTES + 1)).toBe("The file is larger than 100 MiB.");
});

test("a file's kind is read from its first bytes, as the service reads it", () => {
  // Text of any kind: no NUL among the first 4,096 bytes.
  expect(supported(bytes("# A report\n\nText."))).toBe(true);
  expect(supported(bytes("<!doctype html><html></html>"))).toBe(true);
  expect(supported(new Uint8Array(0))).toBe(true);
  // A PDF is binary, and is known by its mark within the first 1,024 bytes.
  expect(supported(new Uint8Array([...bytes("%PDF-1.7\n"), 0, 1, 2, 0]))).toBe(true);
  expect(supported(new Uint8Array([0, 0, ...bytes("%PDF-1.7")]))).toBe(true);
  const late = new Uint8Array(2000);
  late.set(bytes("%PDF-"), 1500);
  expect(supported(late)).toBe(false);
  // Text with a byte order mark may hold NULs (UTF-16, UTF-32).
  expect(supported(new Uint8Array([0xff, 0xfe, 0x41, 0x00]))).toBe(true);
  expect(supported(new Uint8Array([0xfe, 0xff, 0x00, 0x41]))).toBe(true);
  expect(supported(new Uint8Array([0xef, 0xbb, 0xbf, 0x41, 0x00]))).toBe(true);
  expect(supported(new Uint8Array([0x00, 0x00, 0xfe, 0xff, 0x00]))).toBe(true);
  // Anything else with a NUL: a picture, an archive.
  expect(supported(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]))).toBe(
    false,
  );
  expect(supported(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00]))).toBe(false);
  // A NUL after the bytes that are looked at is not seen, by the service either.
  const far = new Uint8Array(5000).fill(0x41);
  far[4096] = 0;
  expect(supported(far)).toBe(true);
  far[4095] = 0;
  expect(supported(far)).toBe(false);
});

test("the words of 'Report added' follow how the report was given", () => {
  expect(addedWords("link")).toBe(
    'The ingest job is downloading it, storing a snapshot and converting it to Markdown. You don\'t need to stay on this page. When it finishes, the report appears in the review queue under "Text to confirm".',
  );
  expect(addedWords("file")).toBe(
    'The ingest job is converting it to Markdown. You don\'t need to stay on this page. When it finishes, the report appears in the review queue under "Text to confirm".',
  );
});

test("a recent report's line: the publisher, how long ago, and from what", () => {
  const now = Date.parse("2026-11-13T10:00:00Z");
  expect(
    recentMeta(
      {
        publisher: "Sample Publisher Five",
        ingested_at: "2026-11-13T04:00:00Z",
        source_url: "https://example.invalid/a",
      },
      now,
    ),
  ).toBe("Sample Publisher Five · added 6 h ago from a link");
  expect(
    recentMeta({ publisher: null, ingested_at: "2026-11-13T09:56:00Z", source_url: null }, now),
  ).toBe("added 4 min ago from a file");
  expect(
    recentMeta({ publisher: "", ingested_at: "2026-11-13T10:00:30Z", source_url: null }, now),
  ).toBe("added from a file");
});
