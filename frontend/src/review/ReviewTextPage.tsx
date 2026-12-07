// Confirm text (the canvas's ReviewText artboard). Address
// `review/{id}/text`, for operator keys.
//
// The page reads `GET /reports/{id}` (followed: text.ts, `followMode`),
// `GET /reports?state=awaiting_review` for the report's place among the
// drafts, and, once each, `GET /reports/{id}/draft` and
// `GET /reports/{id}/converted`. It writes `PUT /reports/{id}/draft`
// ("Save draft"), `POST /reports/{id}/confirm` ("Confirm and freeze") and
// `DELETE /reports/{id}` ("Reject report…", which asks first and then
// goes to the queue), each once for a press and never again by itself.
// There is no autosave (design 8.6, "The editor").
//
// The text in the text area is the operator's (design 8.6, "Editing").
// It is put there once, when the draft is first read, and afterwards
// only by a control the operator pressed: "Load the saved draft" and
// "Restore conversion", each of which asks first when the text has
// changes that are not saved. No poll, no read after a write, no read
// after a new key and no late answer replaces it: the draft's read is
// switched off once it has answered. When the report is confirmed or
// deleted elsewhere the text stays, and the controls that send go.
//
// The page opens on the Preview alone: most reports come from feeds and
// are confirmed as they were converted. "Edit text" opens the editor
// beside it, and the Preview then shares its place with the converter's
// output; "Close editor" goes back. The text is the same in both, with
// its changes: closing the editor neither saves nor drops them.
//
// The page is made anew for each report (`key`), so nothing of one
// report is shown or saved under another.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate, useParams } from "react-router";
import {
  ApiError,
  confirmReport,
  deleteReport,
  getConverted,
  getDraft,
  getReport,
  listReports,
  reportOriginal,
  saveDraft,
  type Draft,
  type Submission,
} from "../api/client";
import { saveBlob } from "../api/objectUrl";
import { useCan, useSession } from "../app/session";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { Loading, Page, PageState } from "../components/Page";
import { UnsavedWarning } from "../components/UnsavedWarning";
import { Beside, Notice, placeWrite, ReadNotice, ReadProblem } from "../errors/Reading";
import { useRead } from "../follow/useRead";
import { Markdown } from "../markdown/Markdown";
import { rowId } from "../report/address";
import { InPlace } from "../report/InPlace";
import { besideOf, useWriter, WriteNotice } from "../write/write";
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
import {
  confirmedWords,
  downloadWords,
  DRAFTS_QUERY,
  draftWords,
  findAll,
  followMode,
  freezeWords,
  gutter,
  lineCount,
  matchFrom,
  matchWords,
  metaWords,
  nextWords,
  notWaiting,
  placeOf,
  placeWords,
  PREVIEW_WAIT_MS,
  rejectLines,
  step,
  barWords,
  previewWords,
  sideWords,
  textIs,
  withdrawnWords,
  type Place,
} from "./text";
import styles from "./text.module.css";

/** The height of a line of the two texts, as the stylesheet sets it. */
const LINE = 22;

/** The text in the text area, the text the service holds, and the
    revision that text has. */
type Editor = { text: string; saved: string; revision: number };

/** What was last refused: which request, and whether the service said
    that the state had changed (a conflict that names no field). */
type Refused = { what: "save" | "confirm"; state: boolean };

const HEADS: Record<Refused["what"] | "load" | "reject", string> = {
  save: "Not saved.",
  confirm: "Not confirmed.",
  load: "Not loaded.",
  reject: "Not deleted.",
};

export function ReviewTextPage() {
  const id = rowId(useParams()["id"] ?? "");
  if (id === null) return <NoSuchReport />;
  return <ReviewText key={id} id={id} />;
}

/** The numbers beside a text, with the line Find is on marked. */
function Gutter({ lines, found }: { lines: number; found: number | null }) {
  const parts = useMemo(() => {
    if (found === null || found < 1 || found > lines) return [gutter(1, lines), null, ""] as const;
    return [
      found > 1 ? `${gutter(1, found - 1)}\n` : "",
      String(found),
      found < lines ? `\n${gutter(found + 1, lines)}` : "",
    ] as const;
  }, [lines, found]);
  return (
    <div aria-hidden="true" className={styles.gutter}>
      {parts[0]}
      {parts[1] !== null ? <span className={styles.found}>{parts[1]}</span> : null}
      {parts[2]}
    </div>
  );
}

/** The draft as the renderer shows it, drawn again only when its text
    changes. */
function Preview({ text }: { text: string }) {
  return useMemo(() => <Markdown text={text} />, [text]);
}

function ReviewText({ id }: { id: number }) {
  const session = useSession();
  const operator = useCan("operator");

  const report = useRead((signal) => getReport(id, signal), [id], { poll: followMode });
  const queue = useRead((signal) => listReports(DRAFTS_QUERY, signal), []);
  const reloadReport = useReloadKept(report);

  const [editor, setEditor] = useState<Editor | null>(null);
  const [conversion, setConversion] = useState<string | null>(null);
  // What the preview shows: the text a moment after the last key.
  const [previewed, setPreviewed] = useState("");
  const [done, setDone] = useState<{ answer: Submission; place: Place | null } | null>(null);
  const [asked, setAsked] = useState<"confirm" | "replace" | "reject" | null>(null);
  // The report was deleted from here ("Reject report…"): the page goes
  // to the queue, and asks nothing about text that went with the report.
  const [rejected, setRejected] = useState(false);
  const navigate = useNavigate();
  useEffect(() => {
    if (rejected) void navigate("/review", { replace: true });
  }, [rejected, navigate]);
  // What the question before unsaved text is replaced is about.
  const [replacing, setReplacing] = useState<"restore" | "load">("restore");
  // The editor is open beside the Preview, and what stands next to it.
  const [editing, setEditing] = useState(false);
  const [side, setSide] = useState<"preview" | "converted">("preview");
  const [refused, setRefused] = useState<Refused | null>(null);
  // The draft was saved or the report moved on elsewhere: "Load the saved draft".
  const [changed, setChanged] = useState(false);
  // Something the page says in the alert that no request failed with.
  const [note, setNote] = useState<{ head: string; text: string } | null>(null);

  const awaiting = report.data?.state === "awaiting_review";
  // The two texts are read once. The draft's read is off from its first
  // answer on, so that nothing but a control puts text in the text area.
  const draft = useRead((signal) => getDraft(id, signal), [id], {
    enabled: editor === null && awaiting,
    revisit: false,
  });
  const converted = useRead((signal) => getConverted(id, signal), [id], {
    enabled: conversion === null && (awaiting || editor !== null),
    revisit: false,
  });
  if (editor === null && draft.data !== undefined) {
    setEditor({ text: draft.data.markdown, saved: draft.data.markdown, revision: draft.data.revision });
    setPreviewed(draft.data.markdown);
  }
  if (conversion === null && converted.data !== undefined) setConversion(converted.data.markdown);

  const text = editor?.text ?? "";
  const unsaved = editor !== null && editor.text !== editor.saved;
  // The editor as it is when an answer arrives.
  const latest = useRef(editor);
  useEffect(() => {
    latest.current = editor;
  });
  useEffect(() => {
    const timer = window.setTimeout(() => setPreviewed(text), PREVIEW_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [text]);

  // Whether the text can still be sent: the report is there and awaits
  // review, and the key in use is an operator's.
  const deleted = report.error?.code === "not_found";
  const write = useWriter({ what: "The draft was not saved.", may: operator, stale: reloadReport });
  const loader = useWriter({
    what: "The saved draft was not loaded.",
    may: operator,
    scope: "load",
    stale: reloadReport,
  });
  const rejecter = useWriter({
    what: "The report was not deleted.",
    may: operator,
    scope: "reject",
    stale: reloadReport,
  });
  const busy = write.busy || loader.busy || rejecter.busy;
  const moved = !deleted && done === null && report.data !== undefined && !awaiting && !write.busy;
  const live = !deleted && !moved;
  // A confirmation freezes the text it was sent with: while one is under
  // way the text is not changed, with its dialog open or closed.
  const [confirming, setConfirming] = useState(false);
  const frozen = done !== null || !live;
  const held = confirming && write.busy;

  /** Records what a request was refused with, as it fails. */
  function watched<T>(
    what: () => Refused["what"] | "load",
    send: () => Promise<T>,
    failed?: () => void,
  ): () => Promise<T> {
    return () =>
      send().catch((failure: unknown) => {
        failed?.();
        const state =
          failure instanceof ApiError && failure.code === "conflict" && failure.fields.length === 0;
        const of = what();
        if (of !== "load") {
          setRefused({ what: of, state });
          // A conflict that names no field says the state changed: the
          // draft was saved elsewhere, or the report is no longer awaiting
          // review. A text the service read and refused was of the
          // revision it holds.
          if (state) setChanged(true);
          else if (failure instanceof ApiError && failure.code === "invalid_request")
            setChanged(false);
        }
        throw failure;
      });
  }

  /** Takes off what the last request came to, as another is sent. A
      load leaves what a save was refused with in place while it is under
      way: its button stands there. */
  function begin(what: "write" | "load") {
    setNote(null);
    loader.clear();
    rejecter.clear();
    if (what === "write") {
      setRefused(null);
      write.clear();
    }
  }

  function save() {
    if (editor === null || !unsaved || !live || done !== null || busy) return;
    const sent = editor.text;
    const base = editor.revision;
    setConfirming(false);
    begin("write");
    write.run(
      watched(
        () => "save",
        () => saveDraft(id, sent, base),
      ),
      {
        origin: { from: "control", needs: "operator" },
        done: (answer) => {
          setChanged(false);
          setEditor((before) =>
            before === null ? before : { ...before, saved: sent, revision: answer.revision },
          );
        },
      },
    );
  }

  function confirm() {
    if (editor === null || !live || done !== null || busy) return;
    const sent = editor.text;
    const base = editor.revision;
    const save = sent !== editor.saved;
    const place = queue.data !== undefined ? placeOf(queue.data, id) : null;
    let phase: Refused["what"] = save ? "save" : "confirm";
    setConfirming(true);
    begin("write");
    write.run(
      watched(
        () => phase,
        async () => {
          let revision = base;
          if (save) {
            // The service confirms the draft it holds: text that is not
            // saved is saved first.
            const answer = await saveDraft(id, sent, base);
            revision = answer.revision;
            setEditor((before) => (before === null ? before : { ...before, saved: sent, revision }));
            phase = "confirm";
          }
          return confirmReport(id, revision);
        },
        // A confirmation that failed leaves its dialog: what it came to
        // is in the bar, or in the notice at the top of the page.
        () => setAsked(null),
      ),
      {
        origin: { from: "control", needs: "operator" },
        done: (answer) => {
          setChanged(false);
          setDone({ answer, place });
          setAsked(null);
          reloadReport();
        },
      },
    );
  }

  function load() {
    if (editor === null || !live || busy) return;
    const at = editor.text;
    begin("load");
    loader.run(
      watched(
        () => "load",
        () => getDraft(id),
      ),
      {
        origin: { from: "control", needs: "operator" },
        done: (answer: Draft) => {
          // What was typed since the press is the operator's: the answer
          // does not replace it.
          if (latest.current?.text !== at) {
            setNote({
              head: HEADS.load,
              text: "The text was changed while the saved draft was read, so it was left as it is. Load the saved draft again to replace it.",
            });
            return;
          }
          setChanged(false);
          setRefused(null);
          write.clear();
          setEditor({ text: answer.markdown, saved: answer.markdown, revision: answer.revision });
          setPreviewed(answer.markdown);
        },
      },
    );
  }

  function reject() {
    if (!live || done !== null || busy) return;
    setNote(null);
    rejecter.run(
      () =>
        deleteReport(id).catch((failure: unknown) => {
          // As a confirmation that failed: the dialog is left, and what it
          // came to is in the bar, or in the notice at the top of the page.
          setAsked(null);
          throw failure;
        }),
      {
        origin: { from: "control", needs: "operator" },
        // A page that was left goes nowhere: the state is the page's.
        done: () => setRejected(true),
      },
    );
  }

  function restore() {
    if (editor === null || conversion === null || frozen || held) return;
    setEditor({ ...editor, text: conversion });
    setPreviewed(conversion);
  }

  // "Download original": one at a time, given up when the page is left.
  const [saving, setSaving] = useState<
    | { kind: "busy" | "done" | "refused"; text: string }
    | { kind: "notice"; head: string; text: string }
    | null
  >(null);
  const download = useRef<AbortController | null>(null);
  useEffect(() => () => download.current?.abort(), []);
  async function saveOriginal() {
    if (saving?.kind === "busy") return;
    const controller = new AbortController();
    download.current = controller;
    setSaving({ kind: "busy", text: "Reading the original file…" });
    try {
      const { blob, filename } = await reportOriginal(id, controller.signal);
      if (controller.signal.aborted) return;
      saveBlob(blob, filename);
      setSaving({ kind: "done", text: `The original file was saved as ${filename}.` });
    } catch (problem) {
      if (controller.signal.aborted) return;
      if (problem instanceof ApiError) {
        const placed = placeWrite(problem, { from: "control", needs: "operator" });
        if (placed.place === "control") setSaving({ kind: "refused", text: placed.text });
        else if (placed.place === "notice")
          setSaving({ kind: "notice", head: placed.head, text: placed.text });
        else setSaving(null);
        return;
      }
      setSaving({ kind: "refused", text: "The original file could not be saved." });
    }
  }

  // Find in the draft.
  const [find, setFind] = useState<{ query: string; at: number | null } | null>(null);
  const area = useRef<HTMLTextAreaElement | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const findButton = useRef<HTMLButtonElement | null>(null);
  const findField = useRef<HTMLInputElement | null>(null);
  const query = find?.query ?? "";
  const matches = useMemo(() => findAll(text, query), [text, query]);
  const at = find !== null && find.at !== null && find.at < matches.length ? find.at : null;
  const match = at !== null ? matches[at]! : null;

  const go = useCallback(
    (by: 1 | -1) => {
      const field = area.current;
      const next =
        at === null && by === 1 && field !== null
          ? matchFrom(matches, field.selectionStart)
          : step(matches.length, at, by);
      setFind((before) => (before === null ? before : { ...before, at: next }));
      const found = next !== null ? matches[next] : undefined;
      if (found === undefined || field === null) return;
      field.setSelectionRange(found.start, found.end);
      const scroller = box.current;
      if (scroller !== null) {
        const top = (found.line - 1) * LINE;
        if (top < scroller.scrollTop || top > scroller.scrollTop + scroller.clientHeight - 3 * LINE)
          scroller.scrollTop = Math.max(0, top - Math.floor(scroller.clientHeight / 2));
      }
    },
    [at, matches],
  );

  // "Edit text" and "Close editor" each take the other's place: the
  // focus goes to the text area, and back to the button.
  const editButton = useRef<HTMLButtonElement | null>(null);
  const focusNext = useRef<"area" | "button" | null>(null);
  useEffect(() => {
    if (focusNext.current === "area") area.current?.focus({ preventScroll: true });
    else if (focusNext.current === "button") editButton.current?.focus();
    focusNext.current = null;
  }, [editing]);

  function openEditor() {
    focusNext.current = "area";
    setEditing(true);
  }

  function closeEditor() {
    focusNext.current = "button";
    setFind(null);
    setEditing(false);
  }

  function closeFind() {
    setFind(null);
    findButton.current?.focus();
  }

  function findKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      go(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeFind();
    }
  }

  // A question that is open when the text can no longer be sent (the key
  // was lost, the report moved on) is closed, and stays closed.
  if (asked !== null && (frozen || !operator)) setAsked(null);

  const lines = useMemo(() => lineCount(text), [text]);
  const convertedLines = useMemo(
    () => (conversion === null ? null : lineCount(conversion)),
    [conversion],
  );

  // Before there is a text to edit: loading, or why there is none.
  if (editor === null) {
    const shown = report.data;
    return (
      <Page>
        {shown === undefined || report.error?.code === "not_found" ? (
          report.error !== null ? (
            <ReadProblem read={report} subject={`Report ${id}`} back={QUEUE} />
          ) : (
            <Loading />
          )
        ) : !awaiting ? (
          <PageState
            head={notWaiting(shown).head}
            text={notWaiting(shown).text}
            action={QUEUE}
            second={{ label: "Open the report", to: notWaiting(shown).to }}
          />
        ) : draft.error !== null ? (
          <>
            <ReadNotice read={report} />
            <ReadProblem read={draft} subject={`The draft of report ${id}`} back={QUEUE} />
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

  const shown = report.data;
  const state =
    done !== null && (shown === undefined || shown.state === "awaiting_review")
      ? done.answer.report.state
      : (shown?.state ?? "awaiting_review");
  const place = done !== null ? done.place : queue.data !== undefined ? placeOf(queue.data, id) : null;
  const next = place?.next ?? null;
  const said = note ?? saidOf();
  const why = deleted ? "deleted" : moved ? "moved" : session.key === null ? "no key" : "role";
  const maySend = operator && live;
  const is = textIs(editor.text, editor.saved, conversion);
  const textState = done !== null ? "confirmed" : live ? "editable" : "read only";
  const beside = editing ? side : "preview";

  function saidOf(): { head: string; text: string } | null {
    const rejecting = besideOf(rejecter.problem);
    if (rejecting !== null) return { head: HEADS.reject, text: rejecting };
    const loading = besideOf(loader.problem);
    if (loading !== null) return { head: HEADS.load, text: loading };
    const beside = besideOf(write.problem);
    if (beside === null) return null;
    return { head: HEADS[refused?.what ?? "save"], text: beside };
  }

  return (
    <>
      <UnsavedWarning when={unsaved && done === null && !rejected} />
      <main className={styles.page}>
        <ReadNotice read={report} />
        <ReadNotice read={queue} beside />
        <WriteNotice problem={write.problem} />
        <WriteNotice problem={loader.problem} />
        <WriteNotice problem={rejecter.problem} />
        {saving?.kind === "notice" ? <Notice head={saving.head} text={saving.text} /> : null}

        <ReviewTop
          place={placeWords(place)}
          skip={
            next !== null ? { to: `/review/${next.id}/text`, label: "Skip to next draft →" } : null
          }
        />

        <ReviewHead
          title={reportTitle(shown ?? { id, title: null })}
          state={state}
          meta={
            shown !== undefined ? metaWords(shown, convertedLines, shown.intake?.feed_name ?? null) : null
          }
        />

        <div className={editing ? styles.panes : styles.alone}>
          {/* Kept while the Preview stands alone, so that the text area keeps
              what Undo goes back through. Put away, not `hidden`: Firefox
              forgets a text area's changes when its box is made anew, as
              `display` and `position` make it (text.module.css). */}
          {
            <section
              aria-label="Draft Markdown"
              className={`${styles.pane} ${editing ? styles.editor : styles.away}`}
            >
              <div className={styles.paneHead}>
                <h2 className={styles.paneTitle}>
                  <label htmlFor="rt-draft">Draft Markdown</label>{" "}
                  <span className={styles.paneNote}>{draftWords(lines, textState)}</span>
                </h2>
                <button
                  type="button"
                  ref={findButton}
                  className={styles.quiet}
                  aria-expanded={find !== null}
                  onClick={() => {
                    if (find === null) setFind({ query: "", at: null });
                    else findField.current?.focus();
                  }}
                >
                  Find
                </button>
                {!frozen && conversion !== null ? (
                  <button
                    type="button"
                    className={styles.quiet}
                    onClick={() => {
                      if (editor.text === conversion) return;
                      if (unsaved) {
                        setReplacing("restore");
                        setAsked("replace");
                      } else restore();
                    }}
                  >
                    Restore conversion
                  </button>
                ) : null}
                <button type="button" className={styles.close} onClick={closeEditor}>
                  Close editor
                </button>
              </div>
              {find !== null ? (
                <div role="search" aria-label="Find in the draft" className={styles.find}>
                  <input
                    ref={findField}
                    type="text"
                    className={styles.findField}
                    aria-label="Find in the draft"
                    autoFocus
                    autoComplete="off"
                    spellCheck={false}
                    value={find.query}
                    onChange={(event) => setFind({ query: event.target.value, at: null })}
                    onKeyDown={findKey}
                  />
                  <span role="status" className={styles.findCount}>
                    {find.query === ""
                      ? ""
                      : match !== null
                        ? `${matchWords(matches.length, at)} · line ${match.line}`
                        : matchWords(matches.length, null)}
                  </span>
                  <button type="button" className={styles.quiet} onClick={() => go(-1)}>
                    Previous
                  </button>
                  <button type="button" className={styles.quiet} onClick={() => go(1)}>
                    Next
                  </button>
                  <button type="button" className={styles.quiet} onClick={closeFind}>
                    Close
                  </button>
                </div>
              ) : null}
              {/* Not a stop of its own for Tab (Firefox makes a box that scrolls
                  one): the text area inside it is, and scrolls the box. */}
              <div ref={box} className={`${styles.box} ${styles.draft}`} tabIndex={-1}>
                <Gutter lines={lines} found={match?.line ?? null} />
                <textarea
                  id="rt-draft"
                  ref={area}
                  className={styles.area}
                  wrap="off"
                  spellCheck={false}
                  rows={lines}
                  readOnly={frozen || held}
                  value={editor.text}
                  onChange={(event) => {
                    const value = event.target.value;
                    setEditor((before) => (before === null ? before : { ...before, text: value }));
                  }}
                />
              </div>
            </section>
          }

          <section
            aria-label={beside === "converted" ? "Converter output" : "Preview"}
            className={styles.pane}
          >
            <div className={styles.paneHead}>
              {editing ? (
                <div role="group" aria-label="Beside the draft" className={styles.sides}>
                  <button
                    type="button"
                    className={side === "preview" ? styles.sideOn : styles.side}
                    aria-pressed={side === "preview"}
                    onClick={() => setSide("preview")}
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    className={side === "converted" ? styles.sideOn : styles.side}
                    aria-pressed={side === "converted"}
                    onClick={() => setSide("converted")}
                  >
                    Converter output
                  </button>
                  <span className={styles.sideNote}>{sideWords(side)}</span>
                </div>
              ) : (
                <h2 className={styles.paneTitle}>
                  Preview <span className={styles.paneNote}>{previewWords(is, textState)}</span>
                </h2>
              )}
              {operator ? (
                <button type="button" className={styles.download} onClick={saveOriginal}>
                  {downloadWords(shown?.mime_type)}
                </button>
              ) : null}
              {!editing ? (
                <Button ref={editButton} className={styles.edit} onClick={openEditor}>
                  <svg
                    aria-hidden="true"
                    width="16"
                    height="16"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M11 2.5l2.5 2.5L5.5 13H3v-2.5z" />
                    <path d="M9.5 4l2.5 2.5" />
                  </svg>
                  {frozen ? "Show Markdown" : "Edit text"}
                </Button>
              ) : null}
            </div>
            {beside === "converted" || (saving !== null && saving.kind !== "notice") ? (
              <p className={styles.note}>
                {beside === "converted"
                  ? "The original is a download and is never shown in the browser. Open it in your own viewer to compare."
                  : null}
                {saving !== null && saving.kind !== "notice" ? (
                  saving.kind === "refused" ? (
                    <span className={beside === "converted" ? styles.said : styles.saidAlone}>
                      <Beside>{saving.text}</Beside>
                    </span>
                  ) : (
                    <span
                      role="status"
                      className={beside === "converted" ? styles.said : styles.saidAlone}
                    >
                      {saving.text}
                    </span>
                  )
                ) : null}
              </p>
            ) : null}
            {beside === "converted" ? (
              <div className={`${styles.box} ${styles.converted}`} tabIndex={0}>
                {conversion !== null ? (
                  <>
                    <Gutter lines={convertedLines ?? 1} found={null} />
                    <pre className={styles.text}>{conversion}</pre>
                  </>
                ) : (
                  <div className={styles.inPlace}>
                    <InPlace read={converted} what="the converter's output">
                      {() => null}
                    </InPlace>
                  </div>
                )}
              </div>
            ) : editing ? (
              <div
                className={styles.preview}
                data-testid="preview"
                aria-busy={previewed !== editor.text}
                tabIndex={0}
              >
                <Preview text={previewed} />
              </div>
            ) : (
              // Alone, the Preview is as long as its text and the page scrolls it.
              <div
                className={styles.reading}
                data-testid="preview"
                aria-busy={previewed !== editor.text}
              >
                <Preview text={previewed} />
              </div>
            )}
          </section>
        </div>
      </main>

      {done === null ? (
        <Bar wide>
          {said !== null ? (
            <div role="alert" className={styles.problem}>
              <span className={styles.problemText}>
                <strong className={styles.strong}>{said.head}</strong> {said.text}
              </span>
              {changed && maySend ? (
                <button
                  type="button"
                  className={styles.load}
                  aria-disabled={busy}
                  onClick={() => {
                    if (busy) return;
                    if (unsaved) {
                      setReplacing("load");
                      setAsked("replace");
                    } else load();
                  }}
                >
                  Load the saved draft
                </button>
              ) : null}
            </div>
          ) : maySend ? (
            <span role="status" className={styles.state}>
              {barWords(is)}
            </span>
          ) : null}
          {maySend ? (
            <>
              <Button
                variant="danger"
                aria-disabled={busy}
                onClick={() => {
                  if (!busy) setAsked("reject");
                }}
              >
                Reject report…
              </Button>
              {editing || unsaved ? (
                <Button aria-disabled={busy} onClick={save}>
                  Save draft
                </Button>
              ) : null}
              <Button
                variant="primary"
                aria-disabled={busy}
                onClick={() => {
                  if (!busy) setAsked("confirm");
                }}
              >
                Confirm text…
              </Button>
            </>
          ) : (
            <CannotSend words={withdrawnWords(why)} enterKey={live && session.key === null} />
          )}
        </Bar>
      ) : (
        <ConfirmedBar
          wide
          head="Text confirmed."
          text={confirmedWords(done.answer.report.line_count)}
          next={
            next !== null && place !== null
              ? { to: `/review/${next.id}/text`, label: nextWords(next, place.of) }
              : null
          }
        />
      )}

      <Dialog
        open={asked === "confirm"}
        onOpenChange={(open) => {
          if (!open) setAsked(null);
        }}
        width={520}
        className={styles.dialog}
        title="Confirm and freeze this text?"
      >
        <p className={styles.dialogText}>{freezeWords(lines)}</p>
        <ul className={styles.dialogList}>
          <li>Figure capture starts straight away.</li>
          <li>The report comes back to this queue once, for figure selection.</li>
        </ul>
        <div className={styles.dialogFoot}>
          <Button onClick={() => setAsked(null)}>{editing ? "Keep editing" : "Keep reading"}</Button>
          <Button variant="primary" aria-disabled={busy} onClick={confirm}>
            Confirm and freeze
          </Button>
        </div>
      </Dialog>

      <Dialog
        open={asked === "reject"}
        onOpenChange={(open) => {
          // A deletion under way cannot be taken back: its dialog stays,
          // over the text, until the service has answered.
          if (!open && !rejecter.busy) setAsked(null);
        }}
        width={560}
        className={styles.dialog}
        title="Reject this report?"
      >
        <p className={styles.dialogText}>
          "{reportTitle(shown ?? { id, title: null })}" is removed for good. This cannot be undone.
        </p>
        {shown !== undefined ? (
          <ul className={styles.dialogList}>
            {rejectLines(shown, unsaved).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : null}
        <div className={styles.dialogFoot}>
          <Button
            aria-disabled={rejecter.busy}
            onClick={() => {
              if (!rejecter.busy) setAsked(null);
            }}
          >
            Keep the report
          </Button>
          <Button variant="danger" aria-disabled={busy} onClick={reject}>
            Delete report
          </Button>
        </div>
      </Dialog>

      <Dialog
        open={asked === "replace"}
        onOpenChange={(open) => {
          if (!open) setAsked(null);
        }}
        width={520}
        title="Replace your text?"
        description={
          replacing === "load"
            ? "The text you changed is not saved. Loading the saved draft replaces it with the draft as the service holds it."
            : "The text you changed is not saved. Restoring the conversion replaces it with the converter's output."
        }
        foot={
          <>
            <Button variant="quiet" onClick={() => setAsked(null)}>
              Keep my text
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setAsked(null);
                if (replacing === "load") load();
                else restore();
              }}
            >
              Replace the text
            </Button>
          </>
        }
      />
    </>
  );
}
