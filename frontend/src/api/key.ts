// The operator's key, held for the tab only (design 10.1). Nothing else is
// stored in the browser.
const NAME = "ltdb.key";
const listeners = new Set<() => void>();

export function getKey(): string | null {
  return sessionStorage.getItem(NAME);
}

export function setKey(key: string | null): void {
  if (key === null) sessionStorage.removeItem(NAME);
  else sessionStorage.setItem(NAME, key);
  for (const listener of listeners) listener();
}

/** Calls `listener` whenever the key is set or removed. Returns the undo. */
export function onKeyChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const askers = new Set<() => void>();

/** Says that a request was held back because the tab has no key. */
export function keyNeeded(): void {
  for (const asker of askers) asker();
}

/** Calls `listener` whenever a request was held back for want of a key. */
export function onKeyNeeded(listener: () => void): () => void {
  askers.add(listener);
  return () => askers.delete(listener);
}
