// The one rule for an address found in report text or model output
// (design 8.6, 10.3).

/**
 * The address to link to, or null when it must be shown as text.
 *
 * Only an absolute http or https address without a user name or password
 * is linked. Relative addresses, mailto:, javascript:, data: and the rest
 * are not.
 */
export function linkTarget(address: string | undefined): string | null {
  if (!address) return null;
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username !== "" || url.password !== "") return null;
  return url.href;
}
