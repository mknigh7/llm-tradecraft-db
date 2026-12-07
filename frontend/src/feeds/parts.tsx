// What the three feed pages share (the canvas's Feeds, Feed and AddFeed
// artboards): the switch, the control of the period counted, the filter
// chips with their counts, the legend's swatches and the two notices.
import type { ReactNode } from "react";
import { formatCount } from "../components/formats";
import styles from "./parts.module.css";
import { PERIODS, periodLabel, type Period, type Series } from "./words";

/** A switch as the artboards draw it: a track with its knob, and the
    word for its state beside it. While its write is under way it cannot
    be pressed again. */
export function Switch({
  checked,
  onChange,
  busy = false,
  label,
  labelledBy,
  framed = false,
  children,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  busy?: boolean;
  /** Its accessible name, where no element of the page names it. */
  label?: string;
  labelledBy?: string;
  /** With the border of a secondary button, as a feed's own page draws it. */
  framed?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-labelledby={labelledBy}
      aria-disabled={busy || undefined}
      className={framed ? `${styles.switch} ${styles.framed}` : styles.switch}
      onClick={() => {
        if (!busy) onChange(!checked);
      }}
    >
      <span aria-hidden="true" className={styles.track}>
        <span className={styles.knob} />
      </span>
      {children}
    </button>
  );
}

export function PeriodControl({
  period,
  onPick,
}: {
  period: Period;
  onPick: (period: Period) => void;
}) {
  return (
    <div role="group" aria-label="Period counted" className={styles.periods}>
      {PERIODS.map((one) => (
        <button
          key={one}
          type="button"
          className={styles.period}
          aria-pressed={one === period}
          onClick={() => onPick(one)}
        >
          {periodLabel(one)}
        </button>
      ))}
    </div>
  );
}

export function FilterChips<T extends string>({
  label,
  filters,
  chosen,
  onPick,
}: {
  label: string;
  filters: readonly { key: T | null; label: string; count: number }[];
  chosen: T | null;
  onPick: (key: T | null) => void;
}) {
  return (
    <div role="group" aria-label={label} className={styles.filters}>
      {filters.map((filter) => (
        <button
          key={filter.key ?? "all"}
          type="button"
          className={styles.filter}
          aria-pressed={filter.key === chosen}
          onClick={() => onPick(filter.key)}
        >
          {filter.label}
          <span className={styles.filterCount}>{formatCount(filter.count)}</span>
        </button>
      ))}
    </div>
  );
}

/** One entry of a legend: the colour of a series and what it stands for. */
export function Swatch({ series, children }: { series: Series; children: string }) {
  return (
    <span className={styles.swatch}>
      <span aria-hidden="true" className={`${styles.colour} ${styles[series]}`} />
      {children}
    </span>
  );
}

/** The amber notice: feed intake is switched off in the service's settings. */
export function IntakeNotice({ children }: { children: string }) {
  return (
    <div role="status" className={styles.intake}>
      {children}
    </div>
  );
}

/** The plain notice of something the page did or was told. */
export function Told({ children }: { children: ReactNode }) {
  return (
    <div role="status" className={styles.told}>
      {children}
    </div>
  );
}
