// A report's evidence (the canvas's ReportDetail artboard; address
// `reports/{id}`), inside the report's shell (ReportPage.tsx): the filter, the line on what the service checks, the
// behaviors with their techniques, and the panel of the behavior that is
// open. The shell (ReportShell.tsx) reads the report and its evidence;
// this tab shows them. `behavior` in the address is the behavior whose
// panel is open: a search passage's "B17" links to it.
import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { useCan } from "../app/session";
import { SHOWS, type Show } from "./address";
import { BehaviorPanel } from "./BehaviorPanel";
import { InPlace } from "./InPlace";
import { useReport } from "./ReportShell";
import styles from "./report.module.css";
import {
  CLASSIFICATION,
  countLabel,
  needsCheck,
  NO_EVIDENCE,
  offersCheck,
  reviewLink,
  type Behavior,
  type Evidence,
} from "./words";

const SHOW_LABEL: Record<Show, string> = {
  all: "All",
  unverified: "Not verified",
  inferred: "Inferred",
  check: "Mapping to check",
};

/** The behaviors a filter shows, in report order. */
function shownBy(show: Show, behaviors: Behavior[]): Behavior[] {
  return behaviors.filter(
    (behavior) =>
      show === "all" ||
      (show === "unverified" && !behavior.verified) ||
      (show === "inferred" && behavior.classification === "inferred") ||
      (show === "check" && needsCheck(behavior)),
  );
}

function Behaviors({ evidence }: { evidence: Evidence }) {
  const { open, change } = useReport();
  const cards = useRef(new Map<number, HTMLButtonElement>());
  const returnTo = useRef<HTMLElement | null>(null);
  const filters = SHOWS.filter((one) => one !== "check" || offersCheck(evidence));
  // "Mapping to check" from an address, on mappings no remap touched: all.
  const show = filters.includes(open.show) ? open.show : "all";
  const shown = shownBy(show, evidence.behaviors);
  const current = evidence.behaviors.find((behavior) => behavior.id === open.behavior) ?? null;
  const missing = open.behavior !== null && current === null;

  // The behavior of the address is brought into view, once for each.
  const seen = useRef<number | null>(null);
  useEffect(() => {
    if (current === null) {
      seen.current = null;
      return;
    }
    const card = cards.current.get(current.id) ?? null;
    returnTo.current = card;
    if (seen.current === current.id) return;
    seen.current = current.id;
    card?.scrollIntoView({ block: "nearest" });
  }, [current]);

  function step(by: number) {
    const index = shown.findIndex((behavior) => behavior.id === open.behavior);
    const next = shown[index + by];
    if (next) change((before) => ({ ...before, behavior: next.id, details: false }));
  }

  return (
    <>
      <div role="group" aria-label="Filter behaviors" className={styles.filters}>
        {filters.map((one) => (
          <button
            key={one}
            type="button"
            aria-pressed={show === one}
            className={show === one ? `${styles.filter} ${styles.filterOn}` : styles.filter}
            onClick={() => change((before) => ({ ...before, show: one }))}
          >
            {SHOW_LABEL[one]}
          </button>
        ))}
      </div>

      <p className={styles.caveat}>
        {evidence.notice}
        {evidence.limitations.length > 0
          ? ` Limits noted by the extraction: ${evidence.limitations.join("; ")}`
          : null}
      </p>

      {missing ? (
        <p role="status" className={styles.missing}>
          Behavior {open.behavior} is not in this report's published evidence. It may belong to an
          earlier extraction of the report.
        </p>
      ) : null}

      <section aria-label="Behaviors" className={styles.behaviors}>
        {shown.map((behavior) => (
          <button
            key={behavior.id}
            type="button"
            ref={(element) => {
              if (element) cards.current.set(behavior.id, element);
              else cards.current.delete(behavior.id);
            }}
            className={
              behavior.id === open.behavior ? `${styles.card} ${styles.cardOpen}` : styles.card
            }
            aria-expanded={behavior.id === open.behavior}
            onClick={() =>
              change((before) => ({ ...before, behavior: behavior.id, details: false }))
            }
          >
            <span className={styles.statement}>{behavior.statement}</span>
            <span className={styles.cardLine}>
              {behavior.mappings.map((mapping) => (
                <span key={mapping.id} className={styles.techniqueChip}>
                  {mapping.attack_id}
                </span>
              ))}
              <span>{CLASSIFICATION[behavior.classification]}</span>
              <span className={behavior.verified ? styles.verified : undefined}>
                {behavior.verified ? "verified" : "not verified"}
              </span>
              {needsCheck(behavior) ? <span className={styles.toCheck}>check mapping</span> : null}
              <span className={styles.grow} />
              <span className={styles.evidenceLink}>evidence →</span>
            </span>
          </button>
        ))}
        <p className={styles.count}>{countLabel(shown.length, evidence.behaviors.length)}</p>
      </section>

      <BehaviorPanel
        evidence={evidence}
        behavior={current}
        returnTo={returnTo}
        onClose={() => change((before) => ({ ...before, behavior: null }))}
        onStep={step}
      />
    </>
  );
}

/** The content of the evidence tab. */
export function EvidenceTab() {
  const { report, evidence } = useReport();
  const operator = useCan("operator");
  if (report.active_extraction_id === null) {
    const review = operator ? reviewLink(report) : null;
    return (
      <div className={styles.none}>
        <strong className={styles.noneHead}>No evidence yet</strong>
        <span className={styles.noneText}>{NO_EVIDENCE[report.state]}</span>
        {review !== null ? (
          <Link to={review.to} className={styles.noneLink}>
            {review.label}
          </Link>
        ) : null}
      </div>
    );
  }
  // What is on the page stays while a later read of it fails: the notice
  // at the top says so.
  if (evidence.data !== undefined) return <Behaviors evidence={evidence.data} />;
  return <InPlace read={evidence} what="the evidence">{() => null}</InPlace>;
}
