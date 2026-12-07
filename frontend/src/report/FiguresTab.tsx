// A report's figures (the canvas's ReportFigures artboard; address
// `reports/{id}/figures`), inside the report's shell: the figures of
// `GET /reports/{id}/figures` in their groups, each with its picture
// (the figure loader, src/figures/), and the viewer of the one the
// address names (`figure=3`: what a citation "F3" links to). Relevance is
// read only here: it is decided on the review page.
import { useEffect, useRef } from "react";
import { figureImage, listFigures, type FigureList } from "../api/client";
import { FigureImage } from "../figures/FigureImage";
import { useRead } from "../follow/useRead";
import { FigureViewer } from "./FigureViewer";
import { InPlace } from "./InPlace";
import { useReport, useSettled } from "./ReportShell";
import shared from "./report.module.css";
import styles from "./tabs.module.css";
import {
  anchorLabel,
  captionOf,
  citedByLabel,
  citing,
  figureAlt,
  figureLabel,
  GROUPS,
  readFigure,
  RELEVANCE,
  type FigureRow,
} from "./tabs";

function Figures({ list }: { list: FigureList }) {
  const { id, evidence, params, changeParams } = useReport();
  const all = list.figures;
  const ordinal = readFigure(params.get("figure"));
  const at = all.findIndex((figure) => figure.ordinal === ordinal);
  const current = all[at] ?? null;
  const cards = useRef(new Map<number, HTMLButtonElement>());
  const returnTo = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (current !== null) returnTo.current = cards.current.get(current.ordinal) ?? null;
  }, [current]);

  const show = (next: number | null) =>
    changeParams(
      (before) => {
        const params = new URLSearchParams(before);
        if (next === null) params.delete("figure");
        else params.set("figure", String(next));
        return params;
      },
      { replace: true },
    );

  if (all.length === 0) {
    return (
      <div className={shared.none}>
        <strong className={shared.noneHead}>No figures</strong>
        <span className={shared.noneText}>
          {list.capture === null
            ? "The figures of this report have not been captured."
            : "No figure was captured from this report."}
        </span>
      </div>
    );
  }

  const picture = (figure: FigureRow, className: string | undefined) => (
    <FigureImage
      id={`${id}/${figure.id}`}
      fetch={(signal) => figureImage(id, figure.ordinal, signal)}
      label={figureLabel(figure)}
      alt={figureAlt(figure)}
      width={figure.width}
      height={figure.height}
      className={className}
    />
  );
  const card = (figure: FigureRow) => ({
    type: "button" as const,
    ref: (element: HTMLButtonElement | null) => {
      if (element) cards.current.set(figure.ordinal, element);
      else cards.current.delete(figure.ordinal);
    },
    "aria-haspopup": "dialog" as const,
    "data-figure": figure.ordinal,
    onClick: () => show(figure.ordinal),
  });

  return (
    <>
      {ordinal !== null && current === null ? (
        <p role="status" className={styles.outside}>
          Figure F{ordinal} is not among this report's figures.
        </p>
      ) : null}

      {GROUPS.map((group) => {
        const figures = all.filter((figure) => figure.relevance === group.relevance);
        if (figures.length === 0) return null;
        return (
          <section key={group.relevance} aria-label={group.label} className={styles.group}>
            <h2 className={styles.groupHead}>{group.head}</h2>
            <div className={styles.grid}>
              {figures.map((figure) => {
                const edge = figure === current ? ` ${styles.figureOpen}` : "";
                if (group.relevance === "relevant") {
                  return (
                    <button key={figure.id} {...card(figure)} className={`${styles.figureCard}${edge}`}>
                      {picture(figure, styles.cardImage)}
                      <span className={styles.figureCaption}>{captionOf(figure)}</span>
                      <span className={styles.figureMeta}>
                        {figureLabel(figure)} · {anchorLabel(figure)}
                        {evidence.data !== undefined
                          ? ` · ${citedByLabel(citing(evidence.data.behaviors, figure.ordinal))}`
                          : ""}
                      </span>
                    </button>
                  );
                }
                return (
                  <button key={figure.id} {...card(figure)} className={`${styles.figureRow}${edge}`}>
                    {picture(figure, styles.rowImage)}
                    <span className={styles.rowWords}>
                      <span className={styles.rowCaption}>{captionOf(figure)}</span>
                      <span className={styles.figureMeta}>
                        {anchorLabel(figure)} ·{" "}
                        {figure.relevance === "undecided"
                          ? RELEVANCE.undecided
                          : (figure.relevance_source ?? RELEVANCE[figure.relevance])}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}

      <FigureViewer
        figure={current}
        onClose={() => show(null)}
        onStep={(by) => {
          const next = all[at + by];
          if (next) show(next.ordinal);
        }}
        first={at <= 0}
        last={at === all.length - 1}
        returnTo={returnTo}
      />
    </>
  );
}

/** The content of the Figures tab. */
export function FiguresTab() {
  const { id, settled, also } = useReport();
  const list = useRead((signal) => listFigures(id, signal), [id], { keep: true });
  // Read again when a job of the report ends, unless waiting to try again.
  useSettled(list, settled);
  const shows = list.data !== undefined;
  useEffect(() => {
    also(shows ? [list] : []);
    return () => also([]);
  }, [also, shows, list]);
  if (list.data === undefined) return <InPlace read={list} what="the figures">{() => null}</InPlace>;
  return <Figures list={list.data} />;
}
