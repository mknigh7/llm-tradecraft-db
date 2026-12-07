// How a page makes a write (design 8.6), for every page that writes.
// The report's pages use it through src/report/write.tsx, which adds what
// is the report's own.
//
//   const write = useWriter({ what: "The report was not added.", may });
//   write.run(() => submitReportUrl(body), {
//     origin: { from: "form", fields: ["url", "title"], needs: "submitter" },
//     done: (answer, here) => { … },
//   });
//   write.busy, write.problem
//
// - One request at a time: `run` does nothing while its last one is
//   under way, so a second press or Enter sends nothing. A write is never
//   sent again by the page. Nothing is sent under a key that may not
//   write, or under none (`may`).
// - A failure is placed by its `code` (errors/place.ts) and shown where
//   the control is: `problem`. On a 401 nothing is shown; the key dialog
//   opens by itself and what was typed stays.
// - What a write came to is shown only in the place it was made from.
//   Once that place is gone (a dialog or a row was closed, another thing
//   is shown in it), its success still reaches the page (`done` is called
//   with `here` false) and its failure is handed to `tell`, for the page
//   to say. A page that was left shows nothing of it.
// - A refusal that says the page is out of date (a conflict, something
//   not found) calls `stale`, for the page to read again.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";
import type { Origin, Placed } from "../errors/place";
import { Beside, Notice, placeWrite } from "../errors/Reading";
import type { Dep } from "../follow/useRead";

export type WriteOrigin = Exclude<Origin, { from: "read" }>;

type Held = { scope: Dep; busy: boolean; problem: Placed | null };

export type Write = {
  /** The request is under way: its button cannot be pressed again. */
  busy: boolean;
  /** Where and how the last failure is shown, or null. */
  problem: Placed | null;
  /** Makes the write, unless one of this place is under way. `done` is
      given the answer, and whether the place it was made from is still
      there. */
  run: <T>(
    send: () => Promise<T>,
    options: { origin: WriteOrigin; done: (answer: T, here: boolean) => void },
  ) => void;
  /** Takes the failure off: the form was changed or sent again. */
  clear: () => void;
};

export type Writer = {
  /** What did not happen, for a failure that has to be said elsewhere. */
  what: string;
  /** What the place is of (a behavior, a procedure, a name): a failure of
      one is not shown under another. */
  scope?: Dep;
  /** Whether the key in use may make the write. Enter in a field submits
      its form also where the button is hidden: nothing is sent then. */
  may: boolean;
  /** The service said the page is out of date. */
  stale?: () => void;
  /** A failure whose place is gone. */
  tell?: (what: string, problem: Placed) => void;
};

/** A place that writes. */
export function useWriter({ what, scope = null, may, stale, tell }: Writer): Write {
  const [held, setHeld] = useState<Held>({ scope, busy: false, problem: null });
  const sending = useRef(new Set<string>());
  const gone = useRef(false);
  const shown = useRef(scope);
  // What the page gives to be told with, as it is when the answer arrives.
  const page = useRef({ stale, tell });
  useEffect(() => {
    shown.current = scope;
    page.current = { stale, tell };
  });
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  const run = useCallback<Write["run"]>(
    (send, options) => {
      const name = JSON.stringify(scope);
      if (!may || sending.current.has(name)) return;
      sending.current.add(name);
      const here = () => !gone.current && shown.current === scope;
      setHeld({ scope, busy: true, problem: null });
      // The button can be pressed again; what failed is shown only where
      // the write was made from.
      const settle = (problem: Placed | null) => {
        sending.current.delete(name);
        const show = here();
        setHeld((before) =>
          before.scope === scope
            ? { scope, busy: false, problem: show ? problem : before.problem }
            : before,
        );
        return show;
      };
      send().then(
        (answer) => options.done(answer, settle(null)),
        (failure: unknown) => {
          const error =
            failure instanceof ApiError
              ? failure
              : new ApiError(-1, "client_fault", "The page could not read the answer.");
          const placed = placeWrite(error, options.origin);
          // The page is not what the service has: it is read again.
          if (error.code === "conflict" || error.code === "not_found") page.current.stale?.();
          if (!settle(placed)) page.current.tell?.(what, placed);
        },
      );
    },
    [scope, what, may],
  );

  const clear = useCallback(
    () => setHeld((before) => (before.problem === null ? before : { ...before, problem: null })),
    [],
  );

  const current = held.scope === scope ? held : { scope, busy: false, problem: null };
  return { busy: current.busy, problem: current.problem, run, clear };
}

/** The notice of a write that failed for a reason that may pass, at the
    top of the dialog or panel it was made from: the page behind is not
    reachable while that is open. */
export function WriteNotice({ problem }: { problem: Placed | null }) {
  return problem?.place === "notice" ? <Notice head={problem.head} text={problem.text} /> : null;
}

/** What is said beside the control: a refusal with no field of the form,
    or what is left of one that names fields. */
export function besideOf(problem: Placed | null): string | null {
  if (problem?.place === "control") return problem.text;
  if (problem?.place === "fields") return problem.beside;
  return null;
}

export function WriteBeside({ problem }: { problem: Placed | null }) {
  const text = besideOf(problem);
  return text !== null ? <Beside>{text}</Beside> : null;
}

/** The message under each field the service named. */
export function fieldsOf(problem: Placed | null): Record<string, string> {
  return problem?.place === "fields" ? problem.fields : {};
}

/** Gives the focus to a control by its name once it is on the page: a
    row that a write moved has its button elsewhere, and the button that
    was pressed is gone. `focus` takes the names to try, in order; the
    last should be one that is always there. */
export function useFocusByName(): {
  register: (name: string) => (element: HTMLElement | null) => void;
  focus: (...names: string[]) => void;
} {
  const elements = useRef(new Map<string, HTMLElement>());
  const wanted = useRef<string[] | null>(null);
  // As the page is drawn, not after: the library that holds the focus in
  // a dialog takes it to the dialog itself a moment after the control
  // that had it is gone, unless it is on another control by then.
  useLayoutEffect(() => {
    if (wanted.current === null) return;
    for (const name of wanted.current) {
      const element = elements.current.get(name);
      if (element) {
        wanted.current = null;
        element.focus();
        return;
      }
    }
  });
  const register = useCallback(
    (name: string) => (element: HTMLElement | null) => {
      if (element) elements.current.set(name, element);
      else elements.current.delete(name);
    },
    [],
  );
  const focus = useCallback((...names: string[]) => {
    wanted.current = names;
  }, []);
  return { register, focus };
}
