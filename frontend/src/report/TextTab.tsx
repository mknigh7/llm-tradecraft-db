// A report's full text (the canvas's ReportText artboard; address
// `reports/{id}/text`), inside the report's shell: the confirmed text as
// the service numbers it (`GET /reports/{id}/source`, design 7.4), its
// outline, the lines the behaviors cite, the figures where they stand,
// and the card of the behavior whose lines are chosen.
//
// A citation is an address of this tab (design 8.6): `lines=96-117` is
// marked and brought into view, also after Back and Forward, since the
// range is read from the address each time. `cited` names the behavior
// whose card is open; without it the card is of the first behavior that
// cites exactly that range. Every line of the text is rendered as text.
import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link } from "react-router";
import { figureImage, getFigure, getSource, listFigures, type NumberedText } from "../api/client";
import { useCan } from "../app/session";
import { Loading } from "../components/Page";
import { FigureImage, useNear } from "../figures/FigureImage";
import { useRead } from "../follow/useRead";
import { behaviorAddress } from "./address";
import { InPlace } from "./InPlace";
import { useReport, useSettled } from "./ReportShell";
import shared from "./report.module.css";
import styles from "./tabs.module.css";
import {
  chosen,
  citedLines,
  figureAlt,
  figureLabel,
  figuresAfter,
  FIRST_LINES,
  headingLines,
  lineLabel,
  linesParam,
  NO_TEXT,
  outline,
  outsideWords,
  pressed,
  rangeAt,
  rangesOf,
  readCited,
  readLines,
  remainingWords,
  textMeta,
  within,
  type Cited,
  type FigureRow,
} from "./tabs";
import { numberedLines, type Line } from "./text";
import { CLASSIFICATION, citeLabel, reviewLink, type Behavior } from "./words";

const NONE: Behavior[] = [];
const NO_FIGURES: FigureRow[] = [];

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

/** A relevant figure where it stands in the text: its picture, which
    opens it on the Figures tab, and its description. */
function InlineFigure({ figure }: { figure: FigureRow }) {
  const { id, carried, settled } = useReport();
  const block = useRef<HTMLDivElement | null>(null);
  const near = useNear(block);
  // Read when the block comes near the viewport, as its picture is. Not
  // read again with every return to the tab: a text can have a hundred.
  const detail = useRead(
    (signal) => getFigure(id, figure.ordinal, signal),
    [id, figure.ordinal, figure.id],
    { enabled: near, keep: true, revisit: false },
  );
  useSettled(detail, settled);
  const label = figureLabel(figure);
  return (
    <div ref={block} className={styles.inFigure}>
      <Link
        to={`/reports/${id}/figures?figure=${figure.ordinal}`}
        state={carried}
        className={styles.inFigureLink}
        aria-label={`Open figure ${label}`}
      >
        <FigureImage
          id={`${id}/${figure.id}`}
          fetch={(signal) => figureImage(id, figure.ordinal, signal)}
          label={label}
          alt={figureAlt(figure)}
          width={figure.width}
          height={figure.height}
          className={styles.inFigureBox}
        />
      </Link>
      <span className={styles.inFigureWords}>
        <span className={styles.inFigureLabel}>{label} · figure description, inlined</span>
        {near ? (
          <InPlace read={detail} what="the description">
            {(found) => (
              <span className={styles.inFigureText}>
                {found.description ?? found.caption ?? "The figure has no description."}
              </span>
            )}
          </InPlace>
        ) : null}
      </span>
    </div>
  );
}

function Row({
  line,
  heading,
  cited,
  on,
  badge,
  onPress,
}: {
  line: Line;
  heading: boolean;
  cited: Cited | undefined;
  on: boolean;
  badge: string;
  onPress: () => void;
}) {
  const text = (
    <>
      <span className={styles.number}>{line.n}</span>{" "}
      <span className={heading ? `${styles.text} ${styles.heading}` : styles.text}>
        {line.text === "" ? " " : line.text}
      </span>
    </>
  );
  if (cited === undefined) {
    return (
      <div
        id={`L${line.n}`}
        tabIndex={-1}
        className={on ? `${styles.line} ${styles.on}` : styles.line}
        data-marked={on ? "" : undefined}
      >
        {text}
      </div>
    );
  }
  return (
    <button
      type="button"
      id={`L${line.n}`}
      className={on ? `${styles.line} ${styles.citedLine} ${styles.on}` : `${styles.line} ${styles.citedLine}`}
      data-marked={on ? "" : undefined}
      aria-label={lineLabel(line.n, line.text, badge, cited.by)}
      aria-pressed={on}
      onClick={onPress}
    >
      {text}{" "}
      <span className={styles.badge}>{badge}</span>
    </button>
  );
}

function Text({ text, figures }: { text: NumberedText; figures: FigureRow[] }) {
  const { id, report, evidence, carried, params, changeParams } = useReport();
  const lines = useMemo(() => numberedLines(text.text), [text.text]);
  const total = text.line_count;
  const behaviors = evidence.data?.behaviors ?? NONE;
  const [cites, setCites] = useState(true);
  const [all, setAll] = useState(false);

  // What the address names, now: also after Back and Forward.
  const asked = useMemo(() => readLines(params.get("lines")), [params]);
  const range = within(asked, total);
  const current = cites ? chosen(behaviors, range, readCited(params.get("cited"))) : null;
  const marks = range !== null ? [range] : current !== null ? rangesOf(current) : [];
  const marked = (n: number) => cites && marks.some((one) => n >= one.start && n <= one.end);

  const cited = useMemo(() => citedLines(behaviors, total), [behaviors, total]);
  const heads = useMemo(() => headingLines(lines), [lines]);
  const entries = useMemo(() => outline(lines), [lines]);
  const after = useMemo(() => figuresAfter(figures, total), [figures, total]);

  // The first lines are shown, and all of them once something beyond is asked for.
  const reach = Math.max(0, ...marks.map((one) => one.end));
  if (!all && reach > FIRST_LINES) setAll(true);
  const shown = all || reach > FIRST_LINES ? lines : lines.slice(0, FIRST_LINES);
  const rest = lines.length - shown.length;

  // The range of the address is brought into view, unless it was chosen
  // here by a press on a line that is in view already.
  const own = useRef(false);
  const start = range?.start ?? null;
  const end = range?.end ?? null;
  useEffect(() => {
    if (own.current) {
      own.current = false;
      return;
    }
    if (start === null) return;
    document.getElementById(`L${start}`)?.scrollIntoView({ block: "center" });
  }, [start, end]);

  // The line whose press opened the card: it gets the focus back.
  const opener = useRef<number | null>(null);

  function press(n: number, by: Behavior[]) {
    const next = pressed(by, current);
    const part = rangeAt(next, n);
    if (part === null) return;
    opener.current = n;
    own.current = !(range !== null && range.start === part.start && range.end === Math.min(part.end, total));
    changeParams(
      (before) => {
        const params = new URLSearchParams(before);
        params.set("lines", linesParam(part));
        params.set("cited", String(next.id));
        return params;
      },
      { replace: true },
    );
  }

  const close = () => {
    const back = opener.current ?? start;
    opener.current = null;
    flushSync(() =>
      changeParams(
        (before) => {
          const params = new URLSearchParams(before);
          params.delete("lines");
          params.delete("cited");
          return params;
        },
        { replace: true },
      ),
    );
    if (back !== null) document.getElementById(`L${back}`)?.focus({ preventScroll: true });
  };
  // Escape closes the card, when nothing is open over the page that the key is for.
  const closing = useRef(close);
  useEffect(() => {
    closing.current = close;
  });
  const open = current !== null;
  useEffect(() => {
    if (!open) return;
    const pressedKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]') !== null) return;
      closing.current();
    };
    document.addEventListener("keydown", pressedKey);
    return () => document.removeEventListener("keydown", pressedKey);
  }, [open]);

  /** Brings a line into view and gives it the focus; shows the rest of
      the text first when the line is in it. */
  function go(n: number, block: ScrollLogicalPosition = "start") {
    if (!all) flushSync(() => setAll(true));
    const line = document.getElementById(`L${n}`);
    line?.scrollIntoView({ block });
    line?.focus({ preventScroll: true });
  }

  return (
    <>
      <div className={styles.toolbar}>
        <button
          type="button"
          aria-pressed={cites}
          className={cites ? `${styles.toggle} ${styles.toggleOn}` : styles.toggle}
          onClick={() => setCites(!cites)}
        >
          {cites ? "Citations shown" : "Citations hidden"}
        </button>
        <span className={styles.meta}>{textMeta(total, report.confirmed_at)}</span>
      </div>

      {asked !== null && range === null ? (
        <p role="status" className={styles.outside}>
          {outsideWords(asked, total)}
        </p>
      ) : null}

      <div className={styles.columns}>
        <nav aria-label="Outline" className={styles.outline}>
          <h2 className={styles.outlineHead}>Outline</h2>
          {entries.length === 0 ? <span className={styles.noOutline}>The text has no headings.</span> : null}
          {entries.map((entry) => (
            <a
              key={entry.line}
              href={`#L${entry.line}`}
              className={entry.deep ? `${styles.entry} ${styles.deep}` : styles.entry}
              onClick={(event) => {
                event.preventDefault();
                go(entry.line);
              }}
            >
              <span className={styles.entryLabel}>{entry.label}</span>
              <span className={styles.entryLine}>L{entry.line}</span>
            </a>
          ))}
        </nav>

        <section aria-label="Confirmed text" className={styles.textSection}>
          <div className={styles.textPanel}>
            <div className={styles.lines}>
              {shown.map((line) => {
                const by = cites ? cited.get(line.n) : undefined;
                const starts = by?.starts ?? [];
                const first = current !== null && starts.includes(current) ? current : starts[0];
                return (
                  <div key={line.n} className={styles.row}>
                    <Row
                      line={line}
                      heading={heads.has(line.n)}
                      cited={by}
                      on={marked(line.n)}
                      badge={
                        first === undefined ? "" : `B${first.ordinal}${starts.length > 1 ? "+" : ""}`
                      }
                      onPress={() => by && press(line.n, by.by)}
                    />
                    {after.get(line.n)?.map((figure) => <InlineFigure key={figure.id} figure={figure} />)}
                  </div>
                );
              })}
            </div>
          </div>
          {rest > 0 ? (
            <button type="button" className={styles.remaining} onClick={() => go(FIRST_LINES + 1, "nearest")}>
              {remainingWords(rest)}
            </button>
          ) : null}
        </section>
      </div>

      {current !== null ? (
        <aside aria-label="Behavior citing these lines" className={styles.card}>
          <div className={styles.cardHead}>
            <span className={styles.cardMeta}>
              B{current.ordinal} · {CLASSIFICATION[current.classification]} · cited{" "}
              {citeLabel(current.sources)}
            </span>
            <button type="button" aria-label="Close" className={styles.cardClose} onClick={close}>
              {CROSS}
            </button>
          </div>
          <p className={styles.cardStatement}>{current.statement}</p>
          <div className={styles.cardLine}>
            {current.mappings.map((mapping) => (
              <span key={mapping.id} className={shared.techniqueChip}>
                {mapping.attack_id}
              </span>
            ))}
            <span className={current.verified ? shared.verified : styles.unverified}>
              {current.verified ? "verified" : "not verified"}
            </span>
          </div>
          <Link to={behaviorAddress(id, current.id)} state={carried} className={styles.cardLink}>
            Open evidence →
          </Link>
        </aside>
      ) : null}
    </>
  );
}

/** The content of the Full text tab. */
export function TextTab() {
  const { id, report, settled, also } = useReport();
  const operator = useCan("operator");
  // The service has the text from confirmation on; before, it is not asked for.
  const confirmed = report.confirmed_at !== null;
  const source = useRead((signal) => getSource(id, signal), [id], {
    enabled: confirmed,
    keep: true,
  });
  const list = useRead((signal) => listFigures(id, signal), [id], {
    enabled: confirmed,
    keep: true,
  });
  // Read again when a job of the report ends, unless waiting to try again.
  useSettled(source, settled);
  useSettled(list, settled);
  const shows = source.data !== undefined;
  useEffect(() => {
    also(shows ? [source, list] : []);
    return () => also([]);
  }, [also, shows, source, list]);

  if (!confirmed) {
    const review = operator ? reviewLink(report) : null;
    return (
      <div className={shared.none}>
        <strong className={shared.noneHead}>No confirmed text yet</strong>
        <span className={shared.noneText}>{NO_TEXT[report.state]}</span>
        {review !== null && report.state === "awaiting_review" ? (
          <Link to={review.to} className={shared.noneLink}>
            {review.label}
          </Link>
        ) : null}
      </div>
    );
  }
  if (source.data === undefined) return <InPlace read={source} what="the text">{() => null}</InPlace>;
  // The text is drawn once it is known where its figures stand (or that
  // they cannot be read: the notice at the top says so), so that the
  // lines of the address are not moved after they were brought into view.
  if (list.data === undefined && list.error === null) return <Loading what="Loading the text…" />;
  return <Text text={source.data} figures={list.data?.figures ?? NO_FIGURES} />;
}
