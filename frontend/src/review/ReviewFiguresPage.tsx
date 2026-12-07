// Select figures (the canvas's ReviewFigures artboard). Address
// `review/{id}/figures`, for operator keys.
//
// The page reads `GET /reports/{id}` (followed: figures.ts,
// `followMode`), `GET /reports?state=awaiting_figure_selection` for the
// report's place among those that wait, and `GET /reports/{id}/figures`.
// The pictures come from the figure loader (src/figures/). It writes
// `PUT /reports/{id}/figures/{ordinal}` ("Keep", "Drop": one request for
// a figure at a time, each figure by itself) and
// `POST /reports/{id}/figures/confirm` ("Confirm selection"), each once
// for a press and never again by itself.
//
// What a card shows as decided is what the service stored. A decision's
// own answer is put on the page at once and the list is read again; a
// list that was asked for before the decision was stored does not take
// the decision away when it arrives (figures.ts, `withStored`).
//
// While the confirmation is under way no figure can be decided, and it
// cannot be sent while a decision is under way: what is confirmed is
// what the page shows. When the report no longer awaits figure
// selection (confirmed here or elsewhere, deleted, or the service says
// so in a refusal) the figures stay and the controls that send go.
//
// A decision made in the viewer takes it on to the next figure, once
// the service has stored it and while the viewer still shows that
// figure. It stops at the last figure (figures.ts, `following`); "←" and
// "→" go round the ends. A press on the choice the figure already has
// sends nothing and goes on too. The focus goes with it, to the same
// choice of the next figure when it was on the figure's buttons. So
// that one press decides one figure, a press within `MOVED_ON_MS` of
// the viewer going on is not taken (the second press of a quick double
// click), and neither is Enter repeating while it is held down.
//
// The page is made anew for each report (`key`), so nothing of one
// report is shown or decided under another.
import { Dialog as Base } from "@base-ui/react/dialog";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { useParams } from "react-router";
import {
  ApiError,
  confirmFigures,
  figureImage,
  getReport,
  listFigures,
  listReports,
  setFigureRelevance,
  type FigureDecision,
  type FigureRow,
  type Submission,
} from "../api/client";
import { useCan, useSession } from "../app/session";
import { Button } from "../components/Button";
import { isTopmost } from "../components/Dialog";
import { Loading, Page, PageState } from "../components/Page";
import type { Placed } from "../errors/place";
import { Beside, Notice, ReadNotice, ReadProblem } from "../errors/Reading";
import { FigureImage } from "../figures/FigureImage";
import { useRead } from "../follow/useRead";
import { rowId } from "../report/address";
import { captionOf, figureAlt } from "../report/tabs";
import { besideOf, useWriter, WriteNotice } from "../write/write";
import {
  anchorWords,
  blockedWords,
  confirmedWords,
  confirmWords,
  countsOf,
  DECISION,
  DROP,
  figureLabel,
  FIGURES_QUERY,
  following,
  followMode,
  KEEP,
  metaLine,
  metaWords,
  MOVED_ON_MS,
  nextWords,
  noteOf,
  notWaiting,
  placeWords,
  SKIP_WORDS,
  step,
  viewerLabel,
  viewerTitle,
  withdrawnWords,
  withStored,
  type Seen,
  type Stored,
} from "./figures";
import styles from "./figures.module.css";
import { placeOf, type Place } from "./place";
import { reportTitle } from "./queue";
import {
  Bar,
  CannotSend,
  ConfirmedBar,
  NoSuchReport,
  QUEUE,
  ReviewHead,
  ReviewTop,
  useReloadKept,
} from "./shared";

export function ReviewFiguresPage() {
  const id = rowId(useParams()["id"] ?? "");
  if (id === null) return <NoSuchReport />;
  return <ReviewFigures key={id} id={id} />;
}

/** A refusal that says the page is not what the service has: a conflict
    that names no field (the report is not awaiting figure selection, or
    has a job in progress, or has undecided figures the page does not
    show), or something that is not there. */
function outOfDate(failure: unknown): failure is ApiError {
  return (
    failure instanceof ApiError &&
    ((failure.code === "conflict" && failure.fields.length === 0) || failure.code === "not_found")
  );
}

/** Enter held down repeats, and each repeat would press the button the
    focus is on: after a decision in the viewer that is the next figure's.
    A held key is one press. */
function oncePerPress(event: KeyboardEvent<HTMLButtonElement>) {
  if (event.key === "Enter" && event.repeat) event.preventDefault();
}

/** "Keep" and "Drop", or what stands for them once nothing can be sent. */
function Decision({
  figure,
  sendable,
  disabled,
  busy,
  onDecide,
  className,
}: {
  figure: FigureRow;
  /** The key in use may decide and the report still takes decisions. */
  sendable: boolean;
  /** Not to be pressed now: this decision or the confirmation is under way. */
  disabled: boolean;
  busy: boolean;
  onDecide: (choice: FigureDecision) => void;
  className: string | undefined;
}) {
  return (
    <div
      role="group"
      aria-label={`Decision for ${figureLabel(figure)}`}
      aria-busy={busy}
      className={className}
    >
      {sendable ? (
        <>
          <button
            type="button"
            className={`${styles.choice} ${styles.keep}`}
            data-choice="keep"
            aria-pressed={figure.relevance === KEEP}
            aria-disabled={disabled}
            onKeyDown={oncePerPress}
            onClick={() => onDecide(KEEP)}
          >
            Keep
          </button>
          <button
            type="button"
            className={`${styles.choice} ${styles.drop}`}
            data-choice="drop"
            aria-pressed={figure.relevance === DROP}
            aria-disabled={disabled}
            onKeyDown={oncePerPress}
            onClick={() => onDecide(DROP)}
          >
            Drop
          </button>
        </>
      ) : (
        <span className={styles.decided}>{DECISION[figure.relevance]}</span>
      )}
    </div>
  );
}

/** What the page gives a card to decide with. */
type Deciding = {
  /** Asks whether a decision may be sent now, and counts it as under way. */
  begin: (figure: number) => boolean;
  /** The decision failed. */
  failed: (figure: number, failure: unknown) => void;
  /** The service stored it. */
  stored: (figure: number, answer: FigureRow) => void;
  /** The service said the page is out of date. */
  stale: () => void;
  /** A failure that may pass is the notice at the top of the page. */
  notice: (figure: number, problem: Placed | null) => void;
  /** The figure was decided in the viewer: it goes on to the next one. */
  next: (figure: number, choice: FigureDecision) => void;
  /** The viewer has only just gone on: a press in it is not taken. */
  justMoved: () => boolean;
};

/** One figure: its picture, what is known of it, and its decision. The
    decision is the card's own write, so decisions under way for several
    figures each end on their own figure; the viewer shows the same one. */
function Card({
  reportId,
  figure,
  note,
  sendable,
  held,
  deciding,
  viewer,
  onView,
  boxRef,
}: {
  reportId: number;
  figure: FigureRow;
  note: { text: string; decided: boolean };
  sendable: boolean;
  /** The confirmation is under way: nothing can be decided. */
  held: boolean;
  deciding: Deciding;
  /** Where the viewer has this figure's decision and notice, while it shows it. */
  viewer: { foot: HTMLElement; top: HTMLElement } | null;
  onView: () => void;
  boxRef: (element: HTMLButtonElement | null) => void;
}) {
  const write = useWriter({
    what: "The decision was not stored.",
    may: sendable,
    scope: figure.id,
    stale: deciding.stale,
  });
  const label = figureLabel(figure);
  const { notice } = deciding;
  const failing = write.problem?.place === "notice" ? write.problem : null;
  useEffect(() => {
    notice(figure.id, failing);
    return () => notice(figure.id, null);
  }, [failing, notice, figure.id]);

  function decide(choice: FigureDecision, inViewer: boolean) {
    if (!sendable || held || write.busy) return;
    if (inViewer && deciding.justMoved()) return;
    const { id, ordinal } = figure;
    if (figure.relevance === choice) {
      // Nothing to store; in the viewer the press still goes on.
      if (inViewer) deciding.next(id, choice);
      return;
    }
    if (!deciding.begin(id)) return;
    write.run(
      () =>
        setFigureRelevance(reportId, ordinal, choice).catch((failure: unknown) => {
          deciding.failed(id, failure);
          throw failure;
        }),
      {
        origin: { from: "control", needs: "operator" },
        done: (answer) => {
          deciding.stored(id, answer);
          if (inViewer) deciding.next(id, choice);
        },
      },
    );
  }

  const refused = besideOf(write.problem);
  const disabled = held || write.busy;
  return (
    <article className={styles.card} data-figure={figure.ordinal} data-decision={figure.relevance}>
      <button
        type="button"
        ref={boxRef}
        className={styles.view}
        aria-label={`View ${label} larger`}
        aria-haspopup="dialog"
        onClick={onView}
      >
        <FigureImage
          id={`${reportId}/${figure.id}`}
          fetch={(signal) => figureImage(reportId, figure.ordinal, signal)}
          label={label}
          alt={figureAlt(figure)}
          width={figure.width}
          height={figure.height}
          className={styles.picture}
          labelClassName={styles.shot}
        />
      </button>
      <div className={styles.words}>
        <span className={styles.caption}>{captionOf(figure)}</span>
        <span className={styles.numbers}>{metaLine(figure)}</span>
        <span className={styles.note} data-undecided={note.decided ? undefined : ""}>
          {note.text}
        </span>
      </div>
      <Decision
        figure={figure}
        sendable={sendable}
        disabled={disabled}
        busy={write.busy}
        onDecide={(choice) => decide(choice, false)}
        className={styles.decision}
      />
      {refused !== null ? (
        <span className={styles.refused}>
          <Beside>{refused}</Beside>
        </span>
      ) : null}
      {viewer !== null
        ? createPortal(
            <>
              {refused !== null ? (
                <span className={styles.viewerRefused}>
                  <Beside>{refused}</Beside>
                </span>
              ) : null}
              <Decision
                figure={figure}
                sendable={sendable}
                disabled={disabled}
                busy={write.busy}
                onDecide={(choice) => decide(choice, true)}
                className={styles.viewerDecision}
              />
            </>,
            viewer.foot,
          )
        : null}
      {/* Behind the viewer the page cannot be seen: the notice is in it too. */}
      {viewer !== null ? createPortal(<WriteNotice problem={write.problem} />, viewer.top) : null}
    </article>
  );
}

/** An answer with the page's count when it was asked for. */
type Asked<T> = { data: T; asked: number };

function ReviewFigures({ id }: { id: number }) {
  const session = useSession();
  const operator = useCan("operator");
  // Counts the page's requests as they are made and its writes as they
  // are answered, to tell which of two came first.
  const clock = useRef(0);

  const report = useRead(
    async (signal): Promise<Asked<Awaited<ReturnType<typeof getReport>>>> => {
      const asked = ++clock.current;
      return { data: await getReport(id, signal), asked };
    },
    [id],
    { poll: (answer) => followMode(answer.data) },
  );
  const queue = useRead((signal) => listReports(FIGURES_QUERY, signal), []);
  const shown = report.data?.data;
  const awaiting = shown?.state === "awaiting_figure_selection";
  // The figures are read once the report is known to await their
  // selection, and stay on the page whatever becomes of it.
  const [began, setBegan] = useState(false);
  if (!began && awaiting) setBegan(true);
  const list = useRead(
    async (signal): Promise<Asked<Awaited<ReturnType<typeof listFigures>>>> => {
      const asked = ++clock.current;
      return { data: await listFigures(id, signal), asked };
    },
    [id],
    { enabled: began },
  );
  const reloadReport = useReloadKept(report);
  const reloadList = useReloadKept(list);

  // The decisions the service stored, each with when its answer came.
  const [stored, setStored] = useState<ReadonlyMap<number, Stored>>(() => new Map());
  // The figures decided on this page, and what the page first saw of each.
  const [mine, setMine] = useState<ReadonlySet<number>>(() => new Set());
  const [seen, setSeen] = useState<ReadonlyMap<number, Seen>>(() => new Map());
  // The decisions under way. The ref is what a press is checked against.
  const [sending, setSending] = useState<ReadonlySet<number>>(() => new Set());
  const under = useRef({ sending: new Set<number>(), confirming: false });
  const [done, setDone] = useState<{ answer: Submission; place: Place | null } | null>(null);
  // A refusal that says the page is out of date, with when it came.
  const [refusal, setRefusal] = useState<{ head: string; text: string; at: number } | null>(null);
  const [failing, setFailing] = useState<Readonly<Record<number, Placed>>>({});
  // The figure the viewer shows, by its row.
  const [view, setView] = useState<number | null>(null);
  const [foot, setFoot] = useState<HTMLElement | null>(null);
  const [top, setTop] = useState<HTMLElement | null>(null);
  // The viewer as it is when a decision's answer arrives, the choice to
  // put the focus on once it has gone on, and when it last went on.
  const viewed = useRef<{ view: number | null; figures: readonly FigureRow[]; foot: HTMLElement | null }>({
    view: null,
    figures: [],
    foot: null,
  });
  const refocus = useRef<"keep" | "drop" | null>(null);
  const movedAt = useRef(-Infinity);

  const read = list.data;
  const figures = useMemo(
    () => (read === undefined ? [] : withStored(read.data.figures, read.asked, stored)),
    [read, stored],
  );
  if (read !== undefined && read.data.figures.some((figure) => !seen.has(figure.id))) {
    const next = new Map(seen);
    for (const figure of read.data.figures) {
      if (!next.has(figure.id)) {
        next.set(figure.id, {
          relevance: figure.relevance,
          relevance_source: figure.relevance_source,
        });
      }
    }
    setSeen(next);
  }

  const deleted = report.error?.code === "not_found";
  const stale = useCallback(() => {
    reloadReport();
    reloadList();
  }, [reloadReport, reloadList]);
  const confirm = useWriter({
    what: "The selection was not confirmed.",
    may: operator,
    scope: "confirm",
    stale,
  });
  const clearConfirm = confirm.clear;
  const moved = !deleted && done === null && shown !== undefined && !awaiting && !confirm.busy;
  // A refusal that said the page is out of date stands until the report
  // has been asked for again and still awaits figure selection.
  const refused =
    refusal !== null &&
    !(report.data !== undefined && report.data.asked > refusal.at && awaiting && !deleted);
  const live = done === null && !deleted && !moved && !refused;
  const sendable = operator && live;
  const counts = countsOf(figures);

  const refuse = useCallback((head: string, failure: unknown) => {
    if (outOfDate(failure)) setRefusal({ head, text: failure.message, at: ++clock.current });
  }, []);

  const deciding = useMemo<Deciding>(
    () => ({
      begin: (figure) => {
        if (under.current.confirming) return false;
        under.current.sending.add(figure);
        setSending(new Set(under.current.sending));
        // What the last request was refused with is said until another is sent.
        setRefusal(null);
        clearConfirm();
        return true;
      },
      failed: (figure, failure) => {
        under.current.sending.delete(figure);
        setSending(new Set(under.current.sending));
        refuse("Not stored.", failure);
      },
      stored: (figure, answer) => {
        under.current.sending.delete(figure);
        setSending(new Set(under.current.sending));
        const at = ++clock.current;
        setStored((before) => new Map(before).set(answer.id, { figure: answer, at }));
        setMine((before) => new Set(before).add(answer.id));
        // Read again what the write changed, unless that read waits.
        reloadList();
      },
      stale,
      notice: (figure, problem) =>
        setFailing((before) => {
          if (problem === null) {
            if (!(figure in before)) return before;
            const rest = { ...before };
            delete rest[figure];
            return rest;
          }
          return before[figure] === problem ? before : { ...before, [figure]: problem };
        }),
      next: (figure, choice) => {
        const now = viewed.current;
        // Only while the viewer still shows the figure that was decided.
        if (now.view !== figure) return;
        const to = following(
          now.figures.length,
          now.figures.findIndex((one) => one.id === figure),
        );
        if (to === null) return;
        // The pressed button goes with its figure: the focus it had goes
        // to the same choice of the next one.
        if (now.foot !== null && now.foot.contains(document.activeElement)) {
          refocus.current = choice === KEEP ? "keep" : "drop";
        }
        movedAt.current = performance.now();
        setView(now.figures[to]!.id);
      },
      justMoved: () => performance.now() - movedAt.current < MOVED_ON_MS,
    }),
    [refuse, reloadList, stale, clearConfirm],
  );

  function confirmNow() {
    if (!sendable || confirm.busy || counts.undecided > 0) return;
    if (under.current.confirming || under.current.sending.size > 0) return;
    const place = queue.data !== undefined ? placeOf(queue.data, id) : null;
    under.current.confirming = true;
    setRefusal(null);
    confirm.run(
      () =>
        confirmFigures(id).catch((failure: unknown) => {
          under.current.confirming = false;
          refuse("Not confirmed.", failure);
          throw failure;
        }),
      {
        origin: { from: "control", needs: "operator" },
        done: (answer) => {
          under.current.confirming = false;
          setDone({ answer, place });
          reloadReport();
          reloadList();
        },
      },
    );
  }

  // The viewer: its figure, and what gets the focus when it closes.
  const boxes = useRef(new Map<number, HTMLButtonElement>());
  const returnTo = useRef<HTMLElement | null>(null);
  const popup = useRef<HTMLDivElement | null>(null);
  const at = view === null ? -1 : figures.findIndex((figure) => figure.id === view);
  const current = at === -1 ? null : figures[at]!;
  // A figure the list no longer has is not shown, and not decided.
  if (view !== null && read !== undefined && current === null) setView(null);
  useEffect(() => {
    if (view !== null) returnTo.current = boxes.current.get(view) ?? null;
  }, [view]);
  useLayoutEffect(() => {
    viewed.current = { view, figures, foot };
  });
  useLayoutEffect(() => {
    const choice = refocus.current;
    if (choice === null) return;
    refocus.current = null;
    foot?.querySelector<HTMLElement>(`[data-choice="${choice}"]`)?.focus();
  }, [view, foot]);

  // After the confirmation the bar's buttons are gone: the focus goes to
  // the way back to the queue.
  const toQueue = useRef<HTMLAnchorElement | null>(null);
  const confirmed = done !== null;
  useEffect(() => {
    if (confirmed) toQueue.current?.focus();
  }, [confirmed]);

  // Before there are figures to show: loading, or why there are none.
  if (read === undefined) {
    return (
      <Page>
        {shown === undefined || deleted ? (
          report.error !== null ? (
            <ReadProblem read={report} subject={`Report ${id}`} back={QUEUE} />
          ) : (
            <Loading />
          )
        ) : !began ? (
          <PageState
            head={notWaiting(shown).head}
            text={notWaiting(shown).text}
            action={QUEUE}
            second={{ label: "Open the report", to: notWaiting(shown).to }}
          />
        ) : list.error !== null ? (
          <>
            <ReadNotice read={report} />
            <ReadProblem read={list} subject={`The figure list of report ${id}`} back={QUEUE} />
          </>
        ) : (
          <>
            <ReadNotice read={report} />
            <Loading />
          </>
        )}
      </Page>
    );
  }

  const state =
    done !== null && (shown === undefined || shown.state === "awaiting_figure_selection")
      ? done.answer.report.state
      : (shown?.state ?? "awaiting_figure_selection");
  const place = done !== null ? done.place : queue.data !== undefined ? placeOf(queue.data, id) : null;
  const next = place?.next ?? null;
  const why = deleted
    ? "deleted"
    : moved
      ? "moved"
      : refused
        ? "refused"
        : session.key === null
          ? "no key"
          : "role";
  const beside = besideOf(confirm.problem);
  const said =
    refusal !== null
      ? { head: refusal.head, text: refusal.text }
      : beside !== null
        ? { head: "Not confirmed.", text: beside }
        : null;
  // One notice for failures that say the same.
  const noticed = Object.values(failing).filter(
    (problem, index, all) =>
      problem.place === "notice" &&
      all.findIndex(
        (other) => other.place === "notice" && other.head === problem.head && other.text === problem.text,
      ) === index,
  );
  const held = confirm.busy;

  return (
    <>
      <main className={styles.page}>
        <ReadNotice read={report} />
        <ReadNotice read={list} />
        <ReadNotice read={queue} beside />
        <WriteNotice problem={confirm.problem} />
        {noticed.map((problem, index) =>
          problem.place === "notice" ? (
            <Notice key={index} head={problem.head} text={problem.text} />
          ) : null,
        )}

        <ReviewTop
          place={placeWords(place)}
          skip={next !== null ? { to: `/review/${next.id}/figures`, label: SKIP_WORDS } : null}
        />

        <ReviewHead
          title={reportTitle(shown ?? { id, title: null })}
          state={state}
          meta={metaWords(shown?.publisher, read.data.capture)}
        />

        {figures.length === 0 ? (
          <div className={styles.none}>
            <strong className={styles.noneHead}>No figures</strong>
            <span className={styles.noneText}>
              No figure was captured from this report. Confirm the selection to go on to
              extraction.
            </span>
          </div>
        ) : (
          <div className={styles.grid}>
            {figures.map((figure) => (
              <Card
                key={figure.id}
                reportId={id}
                figure={figure}
                note={noteOf(figure, seen.get(figure.id), mine.has(figure.id))}
                sendable={sendable}
                held={held}
                deciding={deciding}
                viewer={
                  figure.id === view && foot !== null && top !== null ? { foot, top } : null
                }
                onView={() => setView(figure.id)}
                boxRef={(element) => {
                  if (element) boxes.current.set(figure.id, element);
                  else boxes.current.delete(figure.id);
                }}
              />
            ))}
          </div>
        )}
      </main>

      {done === null ? (
        <Bar>
          {said !== null ? (
            <div role="alert" className={styles.problem}>
              <strong className={styles.strong}>{said.head}</strong> {said.text}
            </div>
          ) : null}
          <span className={styles.counts}>
            {counts.kept} kept · {counts.dropped} dropped ·{" "}
            <span className={counts.undecided > 0 ? styles.undecided : undefined}>
              {counts.undecided} undecided
            </span>
          </span>
          {!sendable ? (
            <CannotSend words={withdrawnWords(why)} enterKey={live && session.key === null} />
          ) : counts.undecided > 0 ? (
            <span className={styles.blocked}>{blockedWords(counts.undecided)}</span>
          ) : (
            <Button
              variant="primary"
              className={styles.confirm}
              aria-disabled={held || sending.size > 0}
              onClick={confirmNow}
            >
              {confirmWords(counts.kept)}
            </Button>
          )}
        </Bar>
      ) : (
        <ConfirmedBar
          head="Selection confirmed."
          text={confirmedWords(counts.kept)}
          next={
            next !== null && place !== null
              ? { to: `/review/${next.id}/figures`, label: nextWords(next, place.of) }
              : null
          }
          queueRef={toQueue}
        />
      )}

      <Base.Root
        open={current !== null}
        onOpenChange={(open, details) => {
          if (open) return;
          // Escape closes the innermost thing first.
          if (details.reason === "escape-key" && !isTopmost(popup.current)) {
            details.allowPropagation();
            return;
          }
          setView(null);
        }}
      >
        <Base.Portal>
          <Base.Backdrop className={styles.backdrop} forceRender />
          <Base.Popup ref={popup} className={styles.viewer} finalFocus={returnTo}>
            {current !== null ? (
              <>
                <div className={styles.viewerTop}>
                  <Base.Title className={styles.viewerTitle} render={<span />}>
                    {viewerTitle(at + 1, figures.length)}
                  </Base.Title>
                  <div className={styles.viewerSteps}>
                    {([-1, 1] as const).map((by) => (
                      <button
                        key={by}
                        type="button"
                        aria-label={by === -1 ? "Previous figure" : "Next figure"}
                        aria-disabled={figures.length < 2}
                        className={styles.viewerStep}
                        onClick={() => setView(figures[step(figures.length, at, by)]!.id)}
                      >
                        {by === -1 ? "←" : "→"}
                      </button>
                    ))}
                    <Base.Close className={styles.viewerClose}>Close</Base.Close>
                  </div>
                </div>
                {/* It scrolls in a low window: a stop for Tab in every browser. */}
                <div className={styles.viewerBody} tabIndex={0}>
                  <div ref={setTop} className={styles.viewerNotice} />
                  <FigureImage
                    id={`${id}/${current.id}`}
                    fetch={(signal) => figureImage(id, current.ordinal, signal)}
                    label={viewerLabel(current)}
                    alt={figureAlt(current)}
                    width={current.width}
                    height={current.height}
                    first
                    again
                    className={styles.viewerBox}
                    labelClassName={styles.viewerShot}
                  />
                  <div className={styles.viewerWords}>
                    <span className={styles.caption}>{captionOf(current)}</span>
                    <span className={styles.numbers}>{anchorWords(current)}</span>
                    <ViewerNote
                      note={noteOf(current, seen.get(current.id), mine.has(current.id))}
                    />
                  </div>
                </div>
                <div ref={setFoot} className={styles.viewerFoot} />
              </>
            ) : null}
          </Base.Popup>
        </Base.Portal>
      </Base.Root>
    </>
  );
}

function ViewerNote({ note }: { note: { text: string; decided: boolean } }) {
  return (
    <span className={styles.note} data-undecided={note.decided ? undefined : ""}>
      {note.text}
    </span>
  );
}
