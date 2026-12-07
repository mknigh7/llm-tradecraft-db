// The form that takes a key: the key page's, and the key dialog's (the
// canvas's KeyEntry artboard). The key is checked with `GET /keys/current`
// sent with that key, and is stored only once the service has accepted it
// (design 8.6).
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ApiError, checkKey, type CurrentKey } from "../api/client";
import { useSession } from "../app/session";
import { Button } from "../components/Button";
import styles from "./key.module.css";
import { KEPT, problemOf } from "./words";

/** The state of the form, for the page or the dialog around it to lay out. */
export type KeyFormParts = {
  /** The problem box, or null. */
  problem: ReactNode;
  /** The labelled field. */
  field: ReactNode;
  /** "Continue". */
  submit: ReactNode;
  /** The small print about where the key is kept. */
  kept: ReactNode;
};

export function KeyForm({
  focus = false,
  onAccepted,
  children,
}: {
  /** Puts the cursor in the field when the form appears. */
  focus?: boolean;
  onAccepted?: (who: CurrentKey) => void;
  children: (parts: KeyFormParts) => ReactNode;
}) {
  const session = useSession();
  const id = useId();
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const check = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement | null>(null);

  // Leaving the form gives up a check under way: its key is never stored.
  useEffect(() => () => check.current?.abort(), []);
  useEffect(() => {
    if (focus) input.current?.focus();
  }, [focus]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const entered = value.trim();
    if (entered === "" || checking) return;
    const controller = new AbortController();
    check.current = controller;
    setChecking(true);
    setProblem(null);
    try {
      const who = await checkKey(entered, controller.signal);
      if (controller.signal.aborted) return;
      setValue("");
      session.accept(entered, who);
      onAccepted?.(who);
    } catch (failure) {
      if (controller.signal.aborted) return;
      setProblem(
        failure instanceof ApiError
          ? problemOf(failure)
          : "The key could not be checked. Try again.",
      );
    } finally {
      if (check.current === controller) {
        check.current = null;
        setChecking(false);
      }
    }
  }

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      {children({
        problem:
          problem !== null ? (
            <div role="alert" className={styles.problem}>
              {problem}
            </div>
          ) : null,
        field: (
          <label htmlFor={id} className={styles.label}>
            API key
            <input
              ref={input}
              id={id}
              className={styles.input}
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="ltdb_…"
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
          </label>
        ),
        submit: (
          <Button variant="primary" type="submit" disabled={checking}>
            Continue
          </Button>
        ),
        kept: <p className={styles.kept}>{KEPT}</p>,
      })}
    </form>
  );
}
