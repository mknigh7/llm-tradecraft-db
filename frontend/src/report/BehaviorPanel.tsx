// The panel of one behavior (the canvas's ReportDetail, the drawer):
// its statement, what the model was unsure of, its technical details,
// the techniques it is mapped to with what a remap says of each, its
// procedures, the cited lines of the report with a line around them, and
// the figure it cites. It reads the lines (`GET /reports/{id}/source`)
// and the figure (`GET /reports/{id}/figures/{ordinal}`) when it opens.
//
// For an operator it also changes the behavior: the verified mark (`PATCH
// /behaviors/{id}`), the check of a flagged mapping (`PATCH
// /mappings/{id}`), and the procedures linked to it (ProceduresDialog.tsx).
import { Fragment, useRef, useState, type RefObject } from "react";
import { Link } from "react-router";
import {
  clearMappingCheck,
  figureImage,
  getFigure,
  getSourceLines,
  updateBehavior,
  type FigureDetail,
  type NumberedText,
} from "../api/client";
import { useCan } from "../app/session";
import { Button } from "../components/Button";
import { Drawer, DrawerBody, DrawerFoot } from "../components/Drawer";
import { useRead } from "../follow/useRead";
import { withBehavior, withMapping } from "./changes";
import { FigureImage } from "../figures/FigureImage";
import { InPlace } from "./InPlace";
import { figureAlt } from "./tabs";
import { ProceduresDialog } from "./ProceduresDialog";
import { useReport } from "./ReportShell";
import styles from "./report.module.css";
import { TechniqueDialog } from "./TechniqueDialog";
import { around, numberedLines } from "./text";
import {
  behaviorNames,
  behaviorTitle,
  citeLabel,
  citeParts,
  mappingNote,
  whyFlagged,
  type Behavior,
  type Evidence,
  type Mapping,
} from "./words";
import { useWrite, WriteBeside, WriteNotice } from "./write";

type Range = { start: number; end: number };

function Lines({ text, range }: { text: NumberedText; range: Range }) {
  return (
    <div className={styles.source}>
      <div className={styles.sourceLines}>
        {numberedLines(text.text).map((line) => {
          const cited = line.n >= range.start && line.n <= range.end;
          return (
            <div key={line.n} className={cited ? `${styles.line} ${styles.cited}` : styles.line}>
              <span className={styles.lineNumber}>{line.n}</span>
              <span className={styles.lineText}>{line.text === "" ? " " : line.text}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** The box that says why a mapping is to be checked, with what an
    operator can do about it: say that it was checked, or map again. */
function Flagged({
  mapping,
  onChecked,
}: {
  mapping: Mapping;
  /** The flag was cleared: the box goes, and the focus with it. */
  onChecked: () => void;
}) {
  const { report, current, amendEvidence, reload, ask } = useReport();
  const operator = useCan("operator");
  const write = useWrite("The mapping was not marked as checked.", mapping.id);
  const rerunnable = report.state === "ready" && report.active_extraction_id !== null;

  function check() {
    write.run(() => clearMappingCheck(mapping.id), {
      origin: { from: "control", needs: "operator" },
      done: (answer, here) => {
        amendEvidence((before) => withMapping(before, answer));
        reload("evidence");
        if (here) onChecked();
      },
    });
  }

  return (
    <>
      <WriteNotice problem={write.problem} />
      <div role="note" className={styles.why}>
      <span className={styles.whyText}>{whyFlagged(mapping, current)}</span>
      {operator ? (
        <>
          <Button
            variant="primary"
            className={styles.narrow}
            aria-disabled={write.busy}
            onClick={check}
          >
            Mark as checked
          </Button>
          {rerunnable ? (
            <Button onClick={() => ask("mapping")}>Re-run technique mapping</Button>
          ) : null}
        </>
      ) : null}
      <WriteBeside problem={write.problem} />
      </div>
    </>
  );
}

function Content({ evidence, behavior }: { evidence: Evidence; behavior: Behavior }) {
  const { id, current, carried } = useReport();
  // The buttons of the mapped techniques: one gets the focus when the
  // box of its mapping goes.
  const techniques = useRef(new Map<number, HTMLButtonElement>());
  const [technique, setTechnique] = useState<Mapping | null>(null);
  const details = evidence.technical_details.filter((detail) => detail.behavior_id === behavior.id);
  const ranges: Range[] = behavior.sources.flatMap((source) =>
    source.start_line === null
      ? []
      : [
          {
            start: source.start_line,
            end:
              source.end_line === null || source.end_line < source.start_line
                ? source.start_line
                : source.end_line,
          },
        ],
  );
  const figures = [
    ...new Set(
      behavior.sources.flatMap((source) =>
        source.figure_ordinal === null ? [] : [source.figure_ordinal],
      ),
    ),
  ];
  const asked = ranges.map((range) => around(range.start, range.end));
  const lines = useRead(
    (signal) => Promise.all(asked.map((range) => getSourceLines(id, range, signal))),
    [id, behavior.id, asked.join(",")],
    { enabled: asked.length > 0 },
  );
  const cited = useRead(
    (signal) => Promise.all(figures.map((ordinal) => getFigure(id, ordinal, signal))),
    [id, behavior.id, figures.join(",")],
    { enabled: figures.length > 0 },
  );
  const parts = citeParts(id, behavior.sources);
  const flagged = behavior.mappings.filter((mapping) => mapping.needs_review);

  return (
    <>
      <p className={styles.panelStatement}>{behavior.statement}</p>

      {behavior.uncertainties.length > 0 ? (
        <p className={styles.uncertainty}>Uncertainty: {behavior.uncertainties.join("; ")}</p>
      ) : null}

      {details.length > 0 ? (
        <div className={styles.block}>
          <h2 className={styles.sectionHead}>Technical detail</h2>
          {details.map((detail) => (
            <code key={detail.id} className={styles.detail}>
              {detail.value}
            </code>
          ))}
        </div>
      ) : null}

      <div className={styles.block}>
        <h2 className={styles.sectionHead}>Mapped techniques</h2>
        {behavior.mappings.length === 0 ? (
          <p className={styles.rationale}>No technique is mapped to this behavior.</p>
        ) : null}
        {behavior.mappings.map((mapping) => {
          const note = mappingNote(mapping, current);
          return (
            <Fragment key={mapping.id}>
              <div className={styles.mappingRow}>
                <button
                  type="button"
                  ref={(element) => {
                    if (element) techniques.current.set(mapping.id, element);
                    else techniques.current.delete(mapping.id);
                  }}
                  className={styles.mappingButton}
                  aria-label={`About ${mapping.attack_id} ${mapping.name}`}
                  onClick={() => setTechnique(mapping)}
                >
                  {/* The space is not drawn (the button is a flex box): it
                      parts the two words for what reads the button's text. */}
                  <span className={styles.techniqueChip}>{mapping.attack_id}</span>{" "}
                  <span className={styles.mappingName}>{mapping.name}</span>
                </button>
                {note.text !== "" ? (
                  <span className={note.check ? styles.toCheck : undefined}>{note.text}</span>
                ) : null}
              </div>
              {mapping.rationale !== null && mapping.rationale !== "" ? (
                <p className={styles.rationale}>Mapping rationale: {mapping.rationale}</p>
              ) : null}
            </Fragment>
          );
        })}
        <p className={styles.procedures}>
          {behavior.procedures.length > 0
            ? `Procedures: ${behavior.procedures.map((procedure) => procedure.name).join(", ")}`
            : "No procedure linked."}
        </p>
        {behaviorNames(behavior) !== "" ? (
          <p className={styles.procedures}>{behaviorNames(behavior)}</p>
        ) : null}
        {flagged.map((mapping) => (
          <Flagged
            key={mapping.id}
            mapping={mapping}
            onChecked={() => techniques.current.get(mapping.id)?.focus()}
          />
        ))}
      </div>

      {parts.length > 0 ? (
        <div className={styles.block}>
          <h2 className={styles.sectionHead}>Source text · {citeLabel(behavior.sources)}</h2>
          {ranges.length > 0 ? (
            <InPlace read={lines} what="the cited lines">
              {(texts) =>
                ranges.map((range, index) => {
                  const part = citeParts(id, [
                    { start_line: range.start, end_line: range.end, figure_id: null, figure_ordinal: null },
                  ])[0]!;
                  return (
                    <Fragment key={part.to}>
                      {texts[index] ? <Lines text={texts[index]} range={range} /> : null}
                      <Link to={part.to} state={carried} className={styles.fullText}>
                        {ranges.length > 1 ? `Open ${part.label} in full text` : "Open in full text"}
                      </Link>
                    </Fragment>
                  );
                })
              }
            </InPlace>
          ) : null}
        </div>
      ) : null}

      {figures.length > 0 ? (
        <InPlace read={cited} what="the cited figure">
          {(found: FigureDetail[]) =>
            found.map((figure) => (
              <figure key={figure.ordinal} className={styles.figure}>
                <Link
                  to={`/reports/${id}/figures?figure=${figure.ordinal}`}
                  state={carried}
                  className={styles.figureBox}
                  aria-label={`Open figure F${figure.ordinal}`}
                >
                  <FigureImage
                    id={`${id}/${figure.id}`}
                    fetch={(signal) => figureImage(id, figure.ordinal, signal)}
                    label={`F${figure.ordinal}`}
                    alt={figureAlt(figure)}
                    width={figure.width}
                    height={figure.height}
                    className={styles.figureFill}
                  />
                </Link>
                <figcaption className={styles.figureCaption}>
                  <span className={styles.figureLabel}>F{figure.ordinal} · cited figure</span>
                  <span className={styles.figureText}>
                    {figure.description ?? figure.caption ?? "The figure has no description."}
                  </span>
                </figcaption>
              </figure>
            ))
          }
        </InPlace>
      ) : null}

      <TechniqueDialog mapping={technique} onClose={() => setTechnique(null)} />
    </>
  );
}

function Opened({
  evidence,
  behavior,
  onStep,
}: {
  evidence: Evidence;
  behavior: Behavior;
  onStep: (by: number) => void;
}) {
  // The behavior whose procedures are listed: another behavior's list
  // starts closed. The foot stays as it is from one behavior to the next,
  // so that "↑" and "↓" keep the focus.
  const [procedures, setProcedures] = useState<number | null>(null);
  const { amendEvidence, reload } = useReport();
  const operator = useCan("operator");
  // What the mark's write came to is this behavior's: it is not shown
  // under the next one.
  const write = useWrite("The verified mark was not changed.", behavior.id);

  function verify() {
    write.run(() => updateBehavior(behavior.id, { verified: !behavior.verified }), {
      origin: { from: "control", needs: "operator" },
      done: (answer) => {
        amendEvidence((before) => withBehavior(before, answer));
        reload("evidence");
      },
    });
  }

  return (
    <>
      <DrawerBody>
        <WriteNotice problem={write.problem} />
        <Content key={behavior.id} evidence={evidence} behavior={behavior} />
      </DrawerBody>
      <DrawerFoot>
        {write.problem?.place === "control" ? (
          <div className={styles.footSaid}>
            <WriteBeside problem={write.problem} />
          </div>
        ) : null}
        {operator ? (
          <Button
            variant="primary"
            className={styles.narrow}
            aria-disabled={write.busy}
            onClick={verify}
          >
            {behavior.verified ? "Remove verified mark" : "Mark verified"}
          </Button>
        ) : null}
        <Button onClick={() => setProcedures(behavior.id)}>
          {operator ? "Link procedure" : "Procedures"}
        </Button>
        <span className={styles.grow} />
        <Button variant="icon" aria-label="Previous behavior" onClick={() => onStep(-1)}>
          ↑
        </Button>
        <Button variant="icon" aria-label="Next behavior" onClick={() => onStep(1)}>
          ↓
        </Button>
      </DrawerFoot>
      <ProceduresDialog
        behavior={behavior}
        open={procedures === behavior.id}
        onClose={() => setProcedures(null)}
      />
    </>
  );
}

export function BehaviorPanel({
  evidence,
  behavior,
  returnTo,
  onClose,
  onStep,
}: {
  evidence: Evidence;
  /** The behavior whose panel is open, or null. */
  behavior: Behavior | null;
  /** The behavior's card, which gets the focus when the panel closes. */
  returnTo: RefObject<HTMLElement | null>;
  onClose: () => void;
  /** To the behavior before (-1) or after (1) among those shown. */
  onStep: (by: number) => void;
}) {
  return (
    <Drawer
      open={behavior !== null}
      onClose={onClose}
      title={behavior !== null ? behaviorTitle(behavior) : ""}
      returnTo={returnTo}
    >
      {behavior !== null ? (
        <Opened evidence={evidence} behavior={behavior} onStep={onStep} />
      ) : null}
    </Drawer>
  );
}
