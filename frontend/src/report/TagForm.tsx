// "Add tag": the form of a key and an optional value, as the report's
// details panel draws it. A report's panel and a brief's page use it;
// each gives it its own write (`add`), and it refuses what the artboard's
// form refuses before anything is sent.
//
// One line under the two fields says what is wrong, as drawn; the field
// at fault is outlined. What was typed stays while the request is under
// way and after a refusal.
import { useEffect, useId, useState, type FormEvent } from "react";
import type { Tag, TagIn } from "../api/client";
import { Button } from "../components/Button";
import { tagBody, tagHelp, tagRefusal, type Tagged } from "./changes";
import styles from "./report.module.css";
import { besideOf, fieldsOf, WriteNotice, Writes, type Write } from "./write";

export function TagForm({
  on,
  applied,
  write,
  add,
  onTyped,
  close,
}: {
  /** What the tag is put on, for the words. */
  on: Tagged;
  /** The tags it has: one of them is not sent again. */
  applied: readonly Tag[];
  /** The place's write: its failure is shown here. */
  write: Write;
  /** Sends the tag. */
  add: (tag: TagIn) => void;
  /** Told whether the form holds typed text that is not saved. */
  onTyped: (typed: boolean) => void;
  close: () => void;
}) {
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [refused, setRefused] = useState<string | null>(null);
  const help = useId();
  const typed = key.trim() !== "" || value.trim() !== "";
  useEffect(() => {
    onTyped(typed);
    return () => onTyped(false);
  }, [typed, onTyped]);

  function submit(event: FormEvent) {
    event.preventDefault();
    write.clear();
    const refusal = tagRefusal(key, value, applied, on);
    setRefused(refusal);
    if (refusal !== null) return;
    add(tagBody(key, value));
  }

  const named = fieldsOf(write.problem);
  const said =
    refused ??
    [named["key"], named["value"], besideOf(write.problem)]
      .filter((part) => part !== undefined && part !== null)
      .join(" ");
  const keyRefused = refused !== null || named["key"] !== undefined;
  const valueRefused = named["value"] !== undefined;
  return (
    <form className={styles.tagForm} onSubmit={submit} noValidate>
      <WriteNotice problem={write.problem} />
      <div className={styles.tagFields}>
        <label className={styles.tagLabel}>
          Key
          <input
            type="text"
            className={`${styles.tagInput} ${styles.tagKey}${keyRefused ? ` ${styles.invalid}` : ""}`}
            aria-invalid={keyRefused}
            aria-describedby={help}
            autoCapitalize="none"
            spellCheck={false}
            maxLength={100}
            value={key}
            onChange={(event) => setKey(event.target.value)}
            autoFocus
          />
        </label>
        <label className={styles.tagLabel}>
          Value (optional)
          <input
            type="text"
            className={valueRefused ? `${styles.tagInput} ${styles.invalid}` : styles.tagInput}
            aria-invalid={valueRefused ? true : undefined}
            maxLength={200}
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
      </div>
      <span id={help} className={styles.small}>
        {tagHelp(on)}
      </span>
      {said !== "" ? (
        <span role="alert" className={styles.formError}>
          {said}
        </span>
      ) : null}
      <div className={styles.formButtons}>
        <Writes>
          <Button type="submit" variant="primary" className={styles.narrow} aria-disabled={write.busy}>
            Add tag
          </Button>
        </Writes>
        <Button onClick={close}>Cancel</Button>
      </div>
    </form>
  );
}
