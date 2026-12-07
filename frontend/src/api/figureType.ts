/** What a figure is served as: a WebP, or a PNG when it was captured before
 * figures were kept as WebP. */
export function isFigureType(type: string): boolean {
  return type === "image/webp" || type === "image/png";
}
