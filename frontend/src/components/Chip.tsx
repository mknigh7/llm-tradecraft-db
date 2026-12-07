// The state chip (chips.ts has the colour pair and the words of each state).
import styles from "./chips.module.css";
import {
  campaignChip,
  jobChip,
  reportChip,
  roleChip,
  type CampaignStatus,
  type ChipLook,
  type JobState,
  type ReportState,
  type Role,
  type Tone,
} from "./chips";

export function Chip({
  tone,
  light = false,
  className,
  children,
}: {
  tone: Tone;
  /** A class for a chip an artboard draws with other measures. */
  className?: string;
  /** The regular weight, as the key page draws its chip. */
  light?: boolean;
  children: string;
}) {
  return (
    <span
      className={`${styles.chip} ${styles[tone]}${light ? ` ${styles.light}` : ""}${className ? ` ${className}` : ""}`}
    >
      {children}
    </span>
  );
}

const of = (look: ChipLook, light = false, className?: string) => (
  <Chip tone={look.tone} light={light} className={className}>
    {look.label}
  </Chip>
);

export function ReportStateChip({ state, className }: { state: ReportState; className?: string }) {
  return of(reportChip(state), false, className);
}

export function JobStateChip({ state, error = null }: { state: JobState; error?: string | null }) {
  return of(jobChip(state, error));
}

export function CampaignStatusChip({
  status,
  className,
}: {
  status: CampaignStatus;
  className?: string;
}) {
  return of(campaignChip(status), false, className);
}

export function RoleChip({ role }: { role: Role }) {
  return of(roleChip(role), true);
}
