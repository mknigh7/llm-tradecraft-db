import type { components } from "../../src/api/schema";

export type Job = components["schemas"]["JobOut"];

export function job(id: number, state: Job["state"], more: Partial<Job> = {}): Job {
  return {
    id,
    kind: "extraction",
    state,
    report_id: 1,
    campaign_id: null,
    attack_version: null,
    attempts: 1,
    error: null,
    import_summary: null,
    feed_item_id: null,
    created_at: "2026-11-02T14:31:08Z",
    run_after: "2026-11-02T14:31:08Z",
    started_at: state === "queued" ? null : "2026-11-02T14:31:10Z",
    heartbeat_at: null,
    finished_at: null,
    ...more,
  };
}
