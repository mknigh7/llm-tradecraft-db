// The viewer of the Figures tab (the canvas's ReportFigures artboard): a
// dialog on one figure, with its picture, what the vision model made of
// it (`GET /reports/{id}/figures/{ordinal}`), the behaviors that cite it
// and the way to its line in the full text. On Base UI's dialog (design
// 8.6): it holds the focus, closes on Escape and gives the focus back.
import { Dialog as Base } from "@base-ui/react/dialog";
import { useRef, type RefObject } from "react";
import { Link } from "react-router";
import { figureImage, getFigure } from "../api/client";
import { isTopmost } from "../components/Dialog";
import { FigureImage } from "../figures/FigureImage";
import { useRead } from "../follow/useRead";
import { behaviorAddress } from "./address";
import { InPlace } from "./InPlace";
import { useReport, useSettled } from "./ReportShell";
import styles from "./tabs.module.css";
import {
  captionOf,
  citing,
  figureAlt,
  figureLabel,
  NOT_DESCRIBED,
  relevanceLine,
  viewerTitle,
  type FigureRow,
} from "./tabs";

const CROSS = (
  <svg
    aria-hidden="true"
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
  >
    <path d="M3 3l10 10M13 3L3 13" />
  </svg>
);

function Body({ figure }: { figure: FigureRow }) {
  const { id, evidence, carried, settled } = useReport();
  // Of the figure now shown: an answer for the one before is dropped.
  const detail = useRead(
    (signal) => getFigure(id, figure.ordinal, signal),
    [id, figure.ordinal, figure.id],
  );
  useSettled(detail, settled);
  const label = figureLabel(figure);
  const by = evidence.data !== undefined ? citing(evidence.data.behaviors, figure.ordinal) : null;
  return (
    <div className={styles.viewerBody}>
      <FigureImage
        id={`${id}/${figure.id}`}
        fetch={(signal) => figureImage(id, figure.ordinal, signal)}
        label={`${label} · normalized PNG`}
        alt={figureAlt(figure)}
        width={figure.width}
        height={figure.height}
        first
        again
        className={styles.viewerImage}
      />
      <div className={styles.viewerWords}>
        <p className={styles.viewerCaption}>{captionOf(figure)}</p>
        <InPlace read={detail} what="the figure's description">
          {(found) =>
            found.relevance === "relevant" && found.description !== null ? (
              <>
                <div className={styles.viewerPart}>
                  <h2 className={styles.viewerHead}>Description</h2>
                  <p className={styles.viewerText}>{found.description}</p>
                </div>
                <div className={styles.viewerPart}>
                  <h2 className={styles.viewerHead}>Transcribed text</h2>
                  {found.ocr_text !== null && found.ocr_text !== "" ? (
                    <code className={styles.viewerCode}>{found.ocr_text}</code>
                  ) : (
                    <span className={styles.viewerNone}>No text was read from the figure.</span>
                  )}
                </div>
                {by !== null ? (
                  <div className={styles.viewerPart}>
                    <h2 className={styles.viewerHead}>Cited by</h2>
                    {by.map((behavior) => (
                      <Link
                        key={behavior.id}
                        to={behaviorAddress(id, behavior.id)}
                        state={carried}
                        className={styles.citer}
                      >
                        <span className={styles.citerId}>B{behavior.ordinal}</span>
                        <span className={styles.citerText}>{behavior.statement}</span>
                      </Link>
                    ))}
                    {by.length === 0 ? (
                      <span className={styles.viewerNone}>No behavior cites this figure.</span>
                    ) : null}
                  </div>
                ) : null}
              </>
            ) : (
              <p className={styles.viewerSkipped}>{NOT_DESCRIBED[found.relevance]}</p>
            )
          }
        </InPlace>
        <span className={styles.viewerMeta}>{relevanceLine(figure)}</span>
      </div>
    </div>
  );
}

export function FigureViewer({
  figure,
  onClose,
  onStep,
  first,
  last,
  returnTo,
}: {
  /** The figure shown, or null when the viewer is closed. */
  figure: FigureRow | null;
  onClose: () => void;
  /** To the figure before (-1) or after (1). */
  onStep: (by: number) => void;
  /** The figure is the first, or the last, of the report's. */
  first: boolean;
  last: boolean;
  returnTo: RefObject<HTMLElement | null>;
}) {
  const { id, carried } = useReport();
  const popup = useRef<HTMLDivElement | null>(null);
  return (
    <Base.Root
      open={figure !== null}
      onOpenChange={(next, details) => {
        if (next) return;
        // Escape closes the innermost thing first.
        if (details.reason === "escape-key" && !isTopmost(popup.current)) {
          details.allowPropagation();
          return;
        }
        onClose();
      }}
    >
      <Base.Portal>
        <Base.Backdrop className={styles.viewerBackdrop} forceRender />
        <Base.Popup ref={popup} className={styles.viewer} finalFocus={returnTo}>
          {figure !== null ? (
            <>
              <div className={styles.viewerTop}>
                <Base.Title className={styles.viewerTitle} render={<span />}>
                  {viewerTitle(figure)}
                </Base.Title>
                <div className={styles.viewerSteps}>
                  <button
                    type="button"
                    aria-label="Previous figure"
                    aria-disabled={first}
                    className={styles.viewerStep}
                    onClick={() => onStep(-1)}
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    aria-label="Next figure"
                    aria-disabled={last}
                    className={styles.viewerStep}
                    onClick={() => onStep(1)}
                  >
                    →
                  </button>
                  <Base.Close className={styles.viewerStep} aria-label="Close">
                    {CROSS}
                  </Base.Close>
                </div>
              </div>
              <Body figure={figure} />
              {figure.anchor_line !== null ? (
                <div className={styles.viewerFoot}>
                  <Link
                    to={`/reports/${id}/text?lines=${figure.anchor_line}`}
                    state={carried}
                    className={styles.viewerLink}
                  >
                    Show in full text
                  </Link>
                </div>
              ) : null}
            </>
          ) : null}
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  );
}
