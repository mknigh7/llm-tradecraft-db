// A blob fetched with the key, as an address the page can show or save
// from (design 8.6, "Loading figures": an image element and a download
// cannot send the key, so the file is fetched with it and shown from an
// object URL; nothing comes from a `data:` address). The fetching itself
// is client.ts's; this file owns the object URL: who holds it revokes it,
// once, and an answer that arrives after it was given up makes none.
//
//   const held = await fetchObjectUrl((signal) => figureImage(id, 3, signal), signal);
//   <img src={held.url} />;  held.revoke() when the figure is removed or replaced
//
//   saveBlob(blob, "report-7-original.pdf");   // a download, revoked afterwards

/** The two calls of the browser this file makes, so that a test can stand in for them. */
export type Urls = {
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
};

export type Held = {
  /** The `blob:` address. */
  url: string;
  /** Lets the browser drop the blob. Safe to call twice. */
  revoke(): void;
};

/** An object URL for the blob. Whoever takes it revokes it. */
export function hold(blob: Blob, urls: Urls = URL): Held {
  const url = urls.createObjectURL(blob);
  let revoked = false;
  return {
    url,
    revoke() {
      if (revoked) return;
      revoked = true;
      urls.revokeObjectURL(url);
    },
  };
}

function aborted(): DOMException {
  return new DOMException("The request was given up.", "AbortError");
}

/** Fetches a blob and holds it. When `signal` was aborted by the time the
    answer is there (the figure was removed, the key changed), no object
    URL is made and the call rejects as a cancelled request does. */
export async function fetchObjectUrl(
  fetch: (signal: AbortSignal) => Promise<Blob>,
  signal: AbortSignal,
  urls: Urls = URL,
): Promise<Held> {
  if (signal.aborted) throw aborted();
  const blob = await fetch(signal);
  if (signal.aborted) throw aborted();
  return hold(blob, urls);
}

/** How long a saved file's object URL is kept after the save was started:
    the browser has taken the blob by then. */
const SAVE_REVOKE_MS = 30_000;

/** Saves a blob as a file: a link to its object URL with `download`,
    pressed once and taken away, and the address revoked afterwards. */
export function saveBlob(blob: Blob, filename: string, urls: Urls = URL): void {
  const held = hold(blob, urls);
  const link = document.createElement("a");
  link.href = held.url;
  link.download = filename;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(held.revoke, SAVE_REVOKE_MS);
}
