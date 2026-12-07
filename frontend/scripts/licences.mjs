// Whether a package's licence expression is one the project takes.

export const ALLOWED = new Set([
  "MIT",
  "MIT-0",
  "ISC",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "0BSD",
  "BlueOak-1.0.0",
  "CC0-1.0",
  "CC-BY-4.0",
  "Python-2.0",
  "MPL-2.0",
  "Unlicense",
]);

// Font files only (design 8.6): the SIL Open Font License covers the two
// typefaces served from the origin, and nothing that is code.
export const FONT_LICENCES = new Set(["OFL-1.1"]);

/** True for a package that holds font files and nothing else. */
export function isFontPackage(path) {
  return /(^|\/)node_modules\/@fontsource\/[^/]+$/.test(String(path));
}

/**
 * True when the expression can be satisfied with allowed licences only:
 * every side of an AND, and at least one side of an OR, with brackets
 * heeded. Anything that cannot be read is refused. With `fonts`, the
 * licences for font files count as allowed too.
 */
export function accepted(expression, { fonts = false } = {}) {
  const tokens = String(expression ?? "").match(/\(|\)|[^\s()]+/g) ?? [];
  let at = 0;

  function either() {
    let result = both();
    while (tokens[at] === "OR") {
      at += 1;
      // Both sides are read whatever the first one gave.
      const next = both();
      result = result || next;
    }
    return result;
  }

  function both() {
    let result = one();
    while (tokens[at] === "AND") {
      at += 1;
      const next = one();
      result = result && next;
    }
    return result;
  }

  function one() {
    const token = tokens[at];
    if (token === undefined || token === ")" || token === "OR" || token === "AND") {
      throw new Error("not a licence expression");
    }
    at += 1;
    if (token === "(") {
      const inner = either();
      if (tokens[at] !== ")") throw new Error("not a licence expression");
      at += 1;
      return inner;
    }
    // A licence with an exception is not on the list.
    if (tokens[at] === "WITH") {
      at += 2;
      return false;
    }
    return ALLOWED.has(token) || (fonts && FONT_LICENCES.has(token));
  }

  try {
    const result = either();
    return at === tokens.length && result;
  } catch {
    return false;
  }
}
