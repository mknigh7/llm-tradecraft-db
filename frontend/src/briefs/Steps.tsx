// "Behaviors, in order" on a brief's page: a card for each step the model
// wrote (its title, its procedure, the actions suggested for it), and
// under it each behavior the step emulates as it is now: its number and
// statement, its techniques, whether it is verified or superseded, and
// the lines it cites, read from the report's text when they are asked
// for (`GET /reports/{id}/source`). Everything here is text from a model
// or a report and is shown as text.
import { useState } from "react";
import { Link } from "react-router";
import { getSourceLines } from "../api/client";
import { useRead } from "../follow/useRead";
import { behaviorAddress } from "../report/address";
import { InPlace } from "../report/InPlace";
import { numberedLines } from "../report/text";
import styles from "./brief.module.css";
import {
  actionChip,
  citedFigures,
  citedRanges,
  elsewhereWords,
  citeLabel,
  emulatedBy,
  linesWords,
  lostWords,
  QUOTES,
  QUOTES_NOTHING,
  quotedBy,
  sourceTitle,
  stepNumber,
  stepSuperseded,
  techniqueChips,
  unsourcedWords,
  type Brief,
  type Emulated,
  type Reference,
  type Step,
} from "./words";

type Behavior = NonNullable<Reference["behavior"]>;

/** "Show cited lines · {report} · lines 30–44", and the lines once asked for. */
function Cited({ reportId, report, behavior }: { reportId: number; report: string; behavior: Behavior }) {
  const [open, setOpen] = useState(false);
  // Asked for once, the first time they are shown: the text is frozen.
  const [asked, setAsked] = useState(false);
  const ranges = citedRanges(reportId, behavior.sources);
  const figures = citedFigures(reportId, behavior.sources);
  const lines = useRead(
    (signal) => Promise.all(ranges.map((range) => getSourceLines(reportId, range.lines, signal))),
    [reportId, behavior.id, ranges.map((range) => range.lines).join(",")],
    { enabled: asked && ranges.length > 0, revisit: false },
  );
  if (linesWords(behavior.sources) === "") return null;
  return (
    <>
      <button
        type="button"
        className={styles.cite}
        aria-expanded={open}
        onClick={() => {
          setAsked(true);
          setOpen(!open);
        }}
      >
        {citeLabel(open, report, behavior.sources)}
      </button>
      {open ? (
        <div className={styles.quote}>
          {ranges.length > 0 ? (
            <InPlace read={lines} what="the cited lines">
              {(texts) => (
                <>
                  {ranges.map((range, index) => (
                    <div key={range.lines}>
                      <div className={styles.quoteText}>
                        {numberedLines(texts[index]?.text ?? "")
                          .map((line) => line.text)
                          .join("\n")}
                      </div>
                      <Link to={range.to} className={styles.quoteLink}>
                        {ranges.length === 1
                          ? "Open in the report text"
                          : `Open ${linesWords([{ start_line: range.start, end_line: range.end, figure_id: null, figure_ordinal: null }])} in the report text`}
                      </Link>
                    </div>
                  ))}
                </>
              )}
            </InPlace>
          ) : null}
          {figures.length > 0 ? (
            <div className={styles.figureLinks}>
              {figures.map((figure) => (
                <Link key={figure.ordinal} to={figure.to} className={styles.quoteLink}>
                  {figure.label}
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/** "This step quotes lines 30–31, its statement": what of the behavior the
    step was checked against when the brief was drafted. */
function Quotes({ step, behaviorId, reportId }: { step: Step; behaviorId: number; reportId: number }) {
  const quoted = quotedBy(step, behaviorId, reportId);
  if (quoted === null) return null;
  if (quoted.lines.length === 0 && quoted.parts.length === 0) {
    return <div className={styles.unquoted}>{QUOTES_NOTHING}</div>;
  }
  return (
    <div className={styles.quotes}>
      {QUOTES}
      {quoted.lines.map((line, index) => (
        <span key={line.to}>
          {index > 0 ? ", " : ""}
          <Link to={line.to}>{line.label}</Link>
        </span>
      ))}
      {quoted.lines.length > 0 && quoted.parts.length > 0 ? ", " : ""}
      {quoted.parts.join(", ")}
    </div>
  );
}

/** One behavior a step emulates. */
function Emulates({ emulated, brief, step }: { emulated: Emulated; brief: Brief; step: Step }) {
  const reference = emulated.reference;
  const behavior = reference?.behavior ?? null;
  if (reference === null || reference.deleted || behavior === null) {
    return <div className={styles.lost}>{lostWords(emulated)}</div>;
  }
  const report = sourceTitle(
    brief.source_reports.find((source) => source.report_id === reference.report_id),
    reference.report_id,
  );
  const chips = techniqueChips(behavior);
  const number = `B${behavior.ordinal}`;
  return (
    <div className={styles.behavior}>
      <div className={styles.statement}>
        {reference.superseded ? (
          <span className={styles.ordinalPlain}>{number}</span>
        ) : (
          // The behavior on its report's evidence, by its ID (design 8.5a).
          <Link
            to={behaviorAddress(reference.report_id, behavior.id)}
            className={styles.ordinal}
            aria-label={`Behavior ${number} of ${report}`}
          >
            {number}
          </Link>
        )}
        {" · "}
        {behavior.statement}
      </div>
      {chips.length > 0 || behavior.verified || reference.superseded ? (
        <div className={styles.chips}>
          {chips.map((chip, index) => (
            <span key={index} className={styles.technique}>
              {chip}
            </span>
          ))}
          {behavior.verified ? <span className={styles.verified}>verified</span> : null}
          {reference.superseded ? <span className={styles.superseded}>superseded</span> : null}
        </div>
      ) : null}
      <Quotes step={step} behaviorId={behavior.id} reportId={reference.report_id} />
      <Cited reportId={reference.report_id} report={report} behavior={behavior} />
    </div>
  );
}

export function Steps({ brief }: { brief: Brief }) {
  const steps = brief.content.steps;
  if (steps.length === 0) return <p className={styles.none}>None.</p>;
  return (
    <ol className={styles.steps}>
      {steps.map((step, index) => {
        const emulated = emulatedBy(step, brief);
        return (
          <li key={index} className={stepSuperseded(emulated) ? styles.stepSuperseded : styles.step}>
            <span aria-hidden="true" className={styles.stepNumber}>
              {stepNumber(index)}
            </span>
            <div className={styles.stepBody}>
              <div className={styles.stepTitle}>{step.title}</div>
              <div className={styles.procedure}>{step.procedure}</div>
              {unsourcedWords(step) !== "" ? (
                <div className={styles.unsourced}>{unsourcedWords(step)}</div>
              ) : null}
              {elsewhereWords(step, brief.content.steps) !== "" ? (
                <div className={styles.elsewhere}>{elsewhereWords(step, brief.content.steps)}</div>
              ) : null}
              {step.actions.length > 0 ? (
                <div className={styles.chips}>
                  {step.actions.map((action, at) => (
                    <span key={at} className={styles.action}>
                      {actionChip(action)}
                    </span>
                  ))}
                </div>
              ) : null}
              {emulated.map((one) => (
                <Emulates key={one.id} emulated={one} brief={brief} step={step} />
              ))}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
