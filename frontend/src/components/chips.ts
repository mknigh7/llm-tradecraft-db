// The colour pair and the words of every state chip in the artboards, in
// one place: report states (SearchLedger, ReviewText), job states (Jobs),
// campaign statuses (Campaigns, Campaign, ReportDetail), roles (KeyEntry)
// and a brief being drafted (Campaign).
import type { components } from "../api/schema";

type Schemas = components["schemas"];
export type ReportState = Schemas["ReportState"];
export type JobState = Schemas["JobState"];
export type CampaignStatus = Schemas["CampaignStatus"];
export type Role = Schemas["ApiKeyRole"];

/** A pair of text and background colours (chips.module.css). */
export type Tone =
  | "green" // ready, succeeded, active, operator
  | "amber" // waiting for an operator, waiting to retry
  | "blue" // work under way, planned, submitter
  | "grey" // not started, completed, reader
  | "faint" // cancelled
  | "redReport" // a failed report
  | "redJob" // a failed job, an error code
  | "redDraft"; // a brief whose draft failed

export type ChipLook = { tone: Tone; label: string };

const REPORT: Record<ReportState, ChipLook> = {
  ingesting: { tone: "grey", label: "ingesting" },
  awaiting_review: { tone: "amber", label: "awaiting review" },
  capturing_figures: { tone: "blue", label: "capturing figures" },
  awaiting_figure_selection: { tone: "amber", label: "figure selection" },
  enriching: { tone: "blue", label: "enriching" },
  ready: { tone: "green", label: "ready" },
  failed: { tone: "redReport", label: "failed" },
};

export function reportChip(state: ReportState): ChipLook {
  return REPORT[state];
}

/** A queued job that has an error is waiting to be tried again (Jobs). */
export function jobChip(state: JobState, error: string | null = null): ChipLook {
  switch (state) {
    case "queued":
      return error !== null && error !== ""
        ? { tone: "amber", label: "waiting to retry" }
        : { tone: "grey", label: "queued" };
    case "running":
      return { tone: "blue", label: "running" };
    case "succeeded":
      return { tone: "green", label: "succeeded" };
    case "failed":
      return { tone: "redJob", label: "failed" };
    case "cancelled":
      return { tone: "faint", label: "cancelled" };
  }
}

const CAMPAIGN: Record<CampaignStatus, ChipLook> = {
  planned: { tone: "blue", label: "planned" },
  active: { tone: "green", label: "active" },
  completed: { tone: "grey", label: "completed" },
  cancelled: { tone: "faint", label: "cancelled" },
};

export function campaignChip(status: CampaignStatus): ChipLook {
  return CAMPAIGN[status];
}

const ROLE: Record<Role, ChipLook> = {
  operator: { tone: "green", label: "operator" },
  submitter: { tone: "blue", label: "submitter" },
  reader: { tone: "grey", label: "reader" },
};

export function roleChip(role: Role): ChipLook {
  return ROLE[role];
}

/** A brief that is being drafted, or whose draft failed (Campaign). */
export const DRAFTING: ChipLook = { tone: "blue", label: "drafting" };
export const DRAFT_FAILED: ChipLook = { tone: "redDraft", label: "draft failed" };
