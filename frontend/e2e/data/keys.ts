// Keys as `GET /keys/current` gives them, one of each role: the sample
// keys of the canvas's KeyEntry artboard.
import type { components } from "../../src/api/schema";

export type CurrentKey = components["schemas"]["CurrentKey"];
export type Role = CurrentKey["role"];

export const OPERATOR: CurrentKey = {
  name: "Sample operator one",
  prefix: "ltdb_7f3a91c2",
  role: "operator",
  expires_at: "2027-01-31T12:00:00Z",
};
export const SUBMITTER: CurrentKey = {
  name: "Sample feed",
  prefix: "ltdb_02be44a0",
  role: "submitter",
  expires_at: null,
};
export const READER: CurrentKey = {
  name: "Sample reader",
  prefix: "ltdb_c41d0e77",
  role: "reader",
  expires_at: "2026-12-31T12:00:00Z",
};

export const KEYS: Record<Role, CurrentKey> = {
  operator: OPERATOR,
  submitter: SUBMITTER,
  reader: READER,
};
