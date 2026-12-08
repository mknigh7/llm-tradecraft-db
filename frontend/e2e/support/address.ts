// Addresses in the tests' expectations.

/** A pattern for an address that ends with this text, taken literally:
    every character that means something in a pattern is escaped, the
    backslash among them. */
export function endsWith(text: string): RegExp {
  return new RegExp(`${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
}
