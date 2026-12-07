// How a report's page makes a write (design 8.6). The way itself is
// src/write/write.tsx, shared with the other pages that write; this file
// adds what is the report's: the read again and the place a failure is said
// once its own is gone.
//
//   const write = useWrite("The tag was not added.");
//   write.run(() => addReportTag(id, tag), {
//     origin: { from: "form", fields: ["key", "value"], needs: "operator" },
//     done: (tags) => { amend((report) => withTags(report, tags)); reload("report"); },
//   });
//   write.busy, write.problem
//
// - One request at a time: `run` does nothing while its last one is
//   under way, so a second press or Enter sends nothing. A write is never
//   sent again by the page. Nothing is sent under a key that may not
//   write, or under none.
// - A failure is placed by its `code` (errors/place.ts) and shown where
//   the control is: `problem`. On a 401 nothing is shown; the key dialog
//   opens by itself and what was typed stays.
// - What a write came to is shown only in the place it was made from.
//   Once that place is gone (the dialog or the panel was closed, another
//   behavior is shown), its success still
//   reaches the page (`done` is called with `here` false) and its failure
//   is said on the page, under the header's buttons or as the notice. A
//   page that was left shows nothing of it: the shell of another report
//   is another shell.
// - A refusal that says the page is out of date (a conflict, something
//   not found) reads the report and its evidence again.
import { useEffect, type ReactNode } from "react";
import { useCan, useSession } from "../app/session";
import { Button } from "../components/Button";
import { Cannot } from "../components/parts";
import type { Dep } from "../follow/useRead";
import { useWriter, type Write } from "../write/write";
import { useReport } from "./ReportShell";

export { besideOf, fieldsOf, useFocusByName, WriteBeside, WriteNotice } from "../write/write";
export type { Write } from "../write/write";

/** A place that writes. `what` says what did not happen, for a failure
    that has to be said elsewhere. `scope` is what the place is of (a
    behavior, a procedure): a failure of one is not shown under another. */
export function useWrite(what: string, scope: Dep = null): Write {
  const { reload, tell } = useReport();
  // Every write of the page is the operator's. Enter in a field submits
  // its form also where the button is hidden: nothing is sent then.
  const may = useCan("operator");
  return useWriter({ what, scope, may, stale: reload, tell });
}

/** Whether the key in use may change a report, and the line that says
    why not (design 8.6: a page that stays open under a lesser key or none
    hides what writes and says why). */
export function useMayWrite(): { may: boolean; why: string } {
  const session = useSession();
  const may = useCan("operator");
  return {
    may,
    why:
      session.key === null
        ? "No key is in use, so nothing can be changed here."
        : "This key cannot change anything here: an operator key is needed.",
  };
}

/** The line that says why the key in use cannot change anything here.
    With no key in use it offers the key dialog: the header's way to it
    is behind the dialog or panel this stands in. */
export function CannotWrite() {
  const session = useSession();
  const { why } = useMayWrite();
  return (
    <>
      <Cannot>{why}</Cannot>
      {session.key === null ? <Button onClick={session.ask}>Enter a key</Button> : null}
    </>
  );
}

/** The buttons of a form that writes, or the line that says why the key
    in use cannot. What was typed stays to be read and copied. */
export function Writes({ children }: { children: ReactNode }) {
  const { may } = useMayWrite();
  return may ? <>{children}</> : <CannotWrite />;
}

/** Marks the page as holding typed text that is not saved, while `when`
    is true: the browser and the application ask before it is left. */
export function useUnsaved(name: string, when: boolean): void {
  const { unsaved } = useReport();
  useEffect(() => {
    if (!when) return;
    unsaved(name, true);
    return () => unsaved(name, false);
  }, [name, when, unsaved]);
}

