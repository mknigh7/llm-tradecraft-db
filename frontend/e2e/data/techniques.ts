import type { components } from "../../src/api/schema";

export type Technique = components["schemas"]["TechniqueListed"];

export function technique(attack_id: string, name: string, more: Partial<Technique> = {}): Technique {
  return { attack_id, name, tactics: [], deprecated: false, revoked: false, parent: null, ...more };
}
