// "Copy as Markdown" and "Download .md" on a brief's page (design 8.6,
// "A brief as Markdown"). Both are made here, from the brief the page
// holds: no request is made. The text is markdown.ts's.
//
// The copy is written with the Clipboard API from the press itself, which
// needs no permission the page does not have; the line under the buttons
// says whether the browser took it. The download is a Blob saved from an
// object URL (api/objectUrl.ts), which the Content Security Policy allows
// and a `data:` address would not be.
import { useEffect, useRef, useState } from "react";
import { saveBlob } from "../api/objectUrl";
import { Button } from "../components/Button";
import styles from "./brief.module.css";
import { briefFileName, briefMarkdown, type Brief } from "./markdown";
import { COPIED, NOT_COPIED, NOT_SAVED, savedWords } from "./words";

type Note = { failed: boolean; text: string };

export function Export({ brief }: { brief: Brief }) {
  const [note, setNote] = useState<Note | null>(null);
  // The presses, counted: only the last one's outcome is said. A page
  // that was left says nothing.
  const presses = useRef(0);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  function say(press: number, next: Note) {
    if (!gone.current && presses.current === press) setNote(next);
  }

  function copy() {
    const press = ++presses.current;
    let written: Promise<void>;
    try {
      written = navigator.clipboard.writeText(briefMarkdown(brief));
    } catch (failure) {
      // No clipboard at all: a page that is not served securely.
      written = Promise.reject(failure instanceof Error ? failure : new Error("no clipboard"));
    }
    written.then(
      () => say(press, { failed: false, text: COPIED }),
      () => say(press, { failed: true, text: NOT_COPIED }),
    );
  }

  function download() {
    const press = ++presses.current;
    const name = briefFileName(brief);
    try {
      saveBlob(new Blob([briefMarkdown(brief)], { type: "text/markdown;charset=utf-8" }), name);
      say(press, { failed: false, text: savedWords(name) });
    } catch {
      say(press, { failed: true, text: NOT_SAVED });
    }
  }

  return (
    <>
      <Button onClick={copy}>Copy as Markdown</Button>
      <Button onClick={download}>Download .md</Button>
      {note === null ? null : note.failed ? (
        <span role="alert" className={styles.exportFailed}>
          {note.text}
        </span>
      ) : (
        <span role="status" className={styles.exportNote}>
          {note.text}
        </span>
      )}
    </>
  );
}
