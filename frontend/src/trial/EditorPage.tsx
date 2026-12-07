// Trial page (design 8.6): a plain text area with a preview from the one
// Markdown renderer. No autosave. Its "Save" is there to try what happens
// to unsaved text when the key stops working: it writes the draft of
// report 0, a row no service has, so against a real service it is refused
// and changes nothing.
import { useState } from "react";
import { ApiError, saveDraft } from "../api/client";
import { useCan, useSession } from "../app/session";
import { Button } from "../components/Button";
import { Page, PageTitle } from "../components/Page";
import { Cannot } from "../components/parts";
import { UnsavedWarning } from "../components/UnsavedWarning";
import { Beside, Notice, placeWrite } from "../errors/Reading";
import type { Placed } from "../errors/place";
import { Markdown } from "../markdown/Markdown";
import styles from "./trial.module.css";

const SAMPLE = `# A report

Text with **bold**, a [link](https://example.com/report) and https://example.com/bare.

| Technique | Count |
| :-- | --: |
| T1053.005 | 12 |

<script>document.title = "injected"</script>
<img src="https://example.com/x.png" onerror="document.title = 'injected'">

[click me](javascript:document.title='injected')

![a figure](https://example.com/figure.png)
`;

export function EditorPage() {
  const session = useSession();
  const maySave = useCan("operator");
  const [text, setText] = useState(SAMPLE);
  const [saved, setSaved] = useState(SAMPLE);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<Placed | null>(null);
  const unsaved = text !== saved;

  async function save() {
    const sent = text;
    setSaving(true);
    setProblem(null);
    try {
      await saveDraft(0, sent, 0);
      setSaved(sent);
    } catch (failure) {
      // The text stays as it is. On a 401 the key dialog opens by itself;
      // the write is not sent again (design 8.6).
      if (failure instanceof ApiError) setProblem(placeWrite(failure, { from: "control" }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Page>
      <UnsavedWarning when={unsaved} />
      {problem?.place === "notice" ? <Notice head={problem.head} text={problem.text} /> : null}
      <PageTitle>Editor</PageTitle>
      <div className={styles.toolbar}>
        {maySave ? (
          <Button variant="primary" onClick={save} disabled={saving || !unsaved}>
            Save
          </Button>
        ) : (
          <Cannot>
            {session.key === null
              ? "No key is in use, so the text cannot be saved. It stays here to read and copy."
              : "This key cannot save the text: an operator key is needed. It stays here to read and copy."}
          </Cannot>
        )}
        <span data-testid="saved" role="status">
          {unsaved ? "Not saved." : "Saved."}
        </span>
        {problem?.place === "control" ? <Beside>{problem.text}</Beside> : null}
      </div>
      <div className={styles.split}>
        <textarea
          className={styles.editor}
          aria-label="Report text"
          spellCheck={false}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <div className={styles.preview} data-testid="preview">
          <Markdown text={text} />
        </div>
      </div>
    </Page>
  );
}
