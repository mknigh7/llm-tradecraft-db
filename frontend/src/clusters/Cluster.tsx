// One cluster (the right column of the canvas's Clusters artboard): its
// name with "Rename", its notes with "Save notes", its reports with
// "Remove" and "Add a report, found by title", and the evidence of its
// reports side by side.
//
// It reads `GET /clusters/{id}` and is made anew for each cluster, so
// nothing of one cluster is shown, asked for or written to under
// another: a write answered after the page went on to another cluster
// changes nothing there, and what "Find" listed is gone with the
// cluster it was found for. What a write answers is put on the page at
// once; the cluster and the list are then read again, unless a read
// waits to try again after a failure. A refusal that says the page is
// out of date (a report or the cluster not found) withdraws what sends
// until the cluster, asked for after it, has answered.
//
// The text in the notes' field is the operator's once it is changed: no
// read replaces it, and it is marked as not saved until "Save notes"
// has stored it.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import {
  getCluster,
  listReports,
  setReportCluster,
  updateCluster,
  type Cluster as Row,
  type ClusterDetail,
  type ReportRow,
} from "../api/client";
import { useCan } from "../app/session";
import { Sends } from "../campaigns/forms";
import { useOnce, type Once } from "../campaigns/once";
import { Button } from "../components/Button";
import { formatCount } from "../components/formats";
import { PageState } from "../components/Page";
import { ReadNotice } from "../errors/Reading";
import { useRead } from "../follow/useRead";
import { InPlace } from "../report/InPlace";
import { useReloadKept } from "../review/shared";
import { useShown, type Asked } from "../write/shown";
import {
  fieldsOf,
  useFocusByName,
  useWriter,
  WriteBeside,
  WriteNotice,
} from "../write/write";
import styles from "./clusters.module.css";
import { RenameDialog } from "./RenameDialog";
import {
  evidenceNote,
  evidenceRows,
  FIND_LIMIT,
  FIRST,
  foundWords,
  LIST,
  MAX_QUERY,
  memberMeta,
  NO_EVIDENCE,
  noMembers,
  notesPatch,
  nothingFound,
  offered,
  removeLabel,
  reportTitle,
  showAll,
  withAnswer,
  withMember,
  withMove,
  withoutMember,
  withRow,
} from "./words";

const NOTES = "notes";

/** The cluster's address names nothing the service has. */
export function NoCluster({ text }: { text: string }) {
  return (
    <section aria-label="Cluster" className={styles.cluster}>
      <PageState
        level={2}
        head="This cluster was not found"
        text={text}
        action={{ label: "All clusters", to: LIST }}
      />
    </section>
  );
}

/** What a row needs to write to the cluster. */
type Writes = {
  id: number;
  may: boolean;
  once: Once;
  guard: <T>(send: () => Promise<T>) => Promise<T>;
  slot: HTMLElement | null;
};

function Member({
  report,
  writes,
  sends,
  mark,
  onRemoved,
}: {
  report: ReportRow;
  writes: Writes;
  sends: boolean;
  mark: (element: HTMLElement | null) => void;
  onRemoved: (report: ReportRow, here: boolean) => void;
}) {
  const { may, once, guard, slot } = writes;
  const place = `remove:${report.id}`;
  const write = useWriter({ what: "The report was not removed.", may });
  const busy = write.busy || once.pending.has(place);
  const meta = memberMeta(report);

  function remove() {
    if (busy || !sends) return;
    const end = once.begin(place);
    if (end === null) return;
    write.run(() => guard(() => setReportCluster(report.id, null)).finally(end), {
      origin: { from: "control", needs: "operator" },
      done: (_, here) => onRemoved(report, here),
    });
  }

  return (
    <div className={styles.member}>
      {slot !== null ? createPortal(<WriteNotice problem={write.problem} />, slot) : null}
      <span className={styles.memberNames}>
        <Link to={`/reports/${report.id}`} className={styles.memberTitle}>
          {reportTitle(report)}
        </Link>
        {meta !== "" ? <span className={styles.meta}>{meta}</span> : null}
      </span>
      <WriteBeside problem={write.problem} />
      {sends ? (
        <Button ref={mark} aria-label={removeLabel(report)} aria-disabled={busy} onClick={remove}>
          Remove
        </Button>
      ) : null}
    </div>
  );
}

function Found({
  report,
  clusters,
  writes,
  sends,
  onAdded,
}: {
  report: ReportRow;
  clusters: readonly Row[];
  writes: Writes;
  sends: boolean;
  onAdded: (report: ReportRow, here: boolean) => void;
}) {
  const { id, may, once, guard, slot } = writes;
  const place = `add:${report.id}`;
  const write = useWriter({ what: "The report was not added.", may });
  const busy = write.busy || once.pending.has(place);
  const words = foundWords(report, clusters);

  function add() {
    if (busy || !sends) return;
    const end = once.begin(place);
    if (end === null) return;
    write.run(() => guard(() => setReportCluster(report.id, id)).finally(end), {
      origin: { from: "control", needs: "operator" },
      done: (_, here) => onAdded(report, here),
    });
  }

  return (
    <div className={styles.found}>
      {slot !== null ? createPortal(<WriteNotice problem={write.problem} />, slot) : null}
      <span className={styles.foundNames}>
        <span className={styles.foundTitle}>{reportTitle(report)}</span>
        <span className={words.moves ? styles.moves : styles.meta}>{words.meta}</span>
      </span>
      <WriteBeside problem={write.problem} />
      {sends ? (
        <Button aria-disabled={busy} onClick={add}>
          {words.label}
        </Button>
      ) : null}
    </div>
  );
}

export function Cluster({
  id,
  clusters,
  slot,
  unsaved,
  amendList,
  reloadList,
}: {
  id: number;
  /** The list, for the name of the cluster a found report is in. */
  clusters: readonly Row[];
  /** Where the page's notices stand: at its top. */
  slot: HTMLElement | null;
  /** Marks text typed here as not saved. */
  unsaved: (name: string, when: boolean) => void;
  amendList: (change: (list: Row[]) => Row[]) => void;
  reloadList: () => void;
}) {
  const may = useCan("operator");
  // The requests for the cluster, counted: an answer says which it is.
  const asks = useRef(0);
  const read = useRead<Asked<ClusterDetail>>(
    (signal) => {
      const asked = ++asks.current;
      return getCluster(id, signal).then((value) => ({ value, asked }));
    },
    [id],
  );
  const reload = useReloadKept(read);
  const { value: cluster, amend, guard, withdrawn } = useShown(read, asks, reload);
  const once = useOnce();
  const { register, focus } = useFocusByName();

  // The notes: what was typed since they were read or saved, or null.
  const [typed, setTyped] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const notesWrite = useWriter({ what: "The notes were not saved.", may });
  const stored = cluster?.notes ?? "";
  const dirty = typed !== null && typed !== stored;
  useEffect(() => {
    unsaved(NOTES, dirty);
    return () => unsaved(NOTES, false);
  }, [dirty, unsaved]);

  const [renaming, setRenaming] = useState(false);
  const [all, setAll] = useState(false);

  // "Find": the text asked for, and which press it was.
  const [findText, setFindText] = useState("");
  const [finding, setFinding] = useState<{ q: string; press: number } | null>(null);
  const found = useRead(
    (signal) => {
      const q = finding?.q ?? "";
      return listReports({ ...(q !== "" ? { q } : {}), limit: FIND_LIMIT }, signal);
    },
    [id, finding?.q ?? null, finding?.press ?? 0],
    { enabled: finding !== null && may },
  );

  // The cluster is gone, or was never there.
  if (read.error?.code === "not_found") return <NoCluster text={read.error.message} />;
  if (cluster === undefined) {
    return (
      <section aria-label="Cluster" className={styles.cluster}>
        <InPlace read={read} what="the cluster">
          {() => null}
        </InPlace>
      </section>
    );
  }

  const sends = may && !withdrawn;
  const notesBusy = notesWrite.busy || once.pending.has(NOTES);
  const writes: Writes = { id, may, once, guard, slot };

  function saveNotes(event: FormEvent) {
    event.preventDefault();
    if (notesBusy || !sends || typed === null || !dirty) return;
    const end = once.begin(NOTES);
    if (end === null) return;
    setSaved(false);
    notesWrite.run(() => guard(() => updateCluster(id, notesPatch(typed))).finally(end), {
      origin: { from: "form", fields: ["notes"], needs: "operator" },
      done: (row, here) => {
        amend((shown) => withAnswer(shown, row));
        amendList((list) => withRow(list, row));
        reload();
        reloadList();
        if (here) {
          setTyped(null);
          setSaved(true);
        }
      },
    });
  }

  function find(event: FormEvent) {
    event.preventDefault();
    if (!may) return;
    setFinding((before) => ({ q: findText.trim(), press: (before?.press ?? 0) + 1 }));
  }

  const members = cluster.members;
  const removed = (report: ReportRow, here: boolean) => {
    // The focus goes to the row after the one that is gone, or the one
    // before it, or the field under them.
    const at = members.findIndex((one) => one.id === report.id);
    const next = members[at + 1] ?? members[at - 1];
    if (here) focus(...(next !== undefined ? [`remove:${next.id}`] : []), "find");
    amend((shown) => withoutMember(shown, report.id));
    amendList((list) => withMove(list, id, null));
    reload();
    reloadList();
  };
  const added = (report: ReportRow, here: boolean) => {
    if (here) focus("find");
    amend((shown) => withMember(shown, report));
    amendList((list) => withMove(list, report.cluster_id, id));
    reload();
    reloadList();
  };

  const rows = evidenceRows(cluster);
  const shownRows = all ? rows : rows.slice(0, FIRST);
  const offers = found.data !== undefined ? offered(found.data, cluster) : null;
  const notesError = fieldsOf(notesWrite.problem)["notes"];
  return (
    <section aria-label={cluster.name} className={styles.cluster}>
      {slot !== null
        ? createPortal(
            <>
              <ReadNotice read={read} />
              <WriteNotice problem={notesWrite.problem} />
            </>,
            slot,
          )
        : null}

      <form className={styles.panel} onSubmit={saveNotes} noValidate>
        <div className={styles.nameRow}>
          <h2 className={styles.name}>{cluster.name}</h2>
          {sends ? <Button onClick={() => setRenaming(true)}>Rename</Button> : null}
        </div>
        <label htmlFor="cl-notes" className={styles.notesLabel}>
          Notes, including where the reports disagree
          <textarea
            id="cl-notes"
            rows={4}
            className={styles.notes}
            value={typed ?? stored}
            readOnly={notesWrite.busy || !may}
            aria-invalid={notesError !== undefined ? true : undefined}
            aria-describedby={notesError !== undefined ? "cl-notes-error" : undefined}
            onChange={(event) => {
              // What is typed while the request is under way would not
              // be what was sent.
              if (notesWrite.busy || !may) return;
              setTyped(event.target.value);
              setSaved(false);
              notesWrite.clear();
            }}
          />
        </label>
        {notesError !== undefined ? (
          <div role="alert" id="cl-notes-error" className={styles.newAlert}>
            {notesError}
          </div>
        ) : null}
        {/* For an operator; under a lesser key, only while text typed
            before stays to be read. */}
        {(may || dirty) && !withdrawn ? (
          <div className={styles.saveRow}>
            <Sends>
              <Button type="submit" aria-disabled={notesBusy}>
                Save notes
              </Button>
            </Sends>
            <WriteBeside problem={notesWrite.problem} />
            {saved && !dirty ? (
              <span role="status" className={styles.saved}>
                Notes saved.
              </span>
            ) : null}
          </div>
        ) : null}
      </form>

      <div className={styles.block}>
        <h3 className={styles.label}>Reports in this cluster · {formatCount(members.length)}</h3>
        <div className={styles.box}>
          {members.map((report) => (
            <Member
              key={report.id}
              report={report}
              writes={writes}
              sends={sends}
              mark={register(`remove:${report.id}`)}
              onRemoved={removed}
            />
          ))}
          {members.length === 0 ? <p className={styles.noMembers}>{noMembers(sends)}</p> : null}
          {sends ? (
            <div className={styles.add}>
              <label htmlFor="cl-find" className={styles.addLabel}>
                Add a report, found by title
              </label>
              <form className={styles.find} onSubmit={find} noValidate>
                <input
                  id="cl-find"
                  ref={register("find")}
                  type="search"
                  className={styles.findInput}
                  maxLength={MAX_QUERY}
                  value={findText}
                  onChange={(event) => setFindText(event.target.value)}
                />
                <Button type="submit">Find</Button>
              </form>
              {finding === null ? null : offers === null ? (
                <InPlace read={found} what="the reports">
                  {() => null}
                </InPlace>
              ) : (
                <>
                  {offers.map((report) => (
                    <Found
                      key={report.id}
                      report={report}
                      clusters={clusters}
                      writes={writes}
                      sends={sends}
                      onAdded={added}
                    />
                  ))}
                  {offers.length === 0 ? (
                    <p className={styles.nothing}>{nothingFound(finding.q)}</p>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
        </div>
      </div>

      <div className={styles.block}>
        <div className={styles.evidenceHead}>
          <h3 className={styles.label}>Evidence side by side</h3>
          <span className={styles.evidenceNote}>{evidenceNote(members.length)}</span>
        </div>
        {members.length > 0 ? (
          <div className={styles.box}>
            {shownRows.map((row) => (
              <Link key={row.key} to={row.to} className={styles.evidence}>
                <span className={row.mono ? styles.mono : undefined}>{row.text}</span>
                <span className={styles.source}>{row.source}</span>
              </Link>
            ))}
            {rows.length === 0 ? <p className={styles.noMembers}>{NO_EVIDENCE}</p> : null}
            {rows.length > FIRST ? (
              <button
                type="button"
                className={styles.more}
                aria-expanded={all}
                onClick={() => setAll((now) => !now)}
              >
                {all ? "Show fewer" : showAll(cluster)}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      <RenameDialog
        open={renaming}
        id={id}
        name={cluster.name}
        onClose={() => setRenaming(false)}
        onRenamed={(row) => {
          amend((shown) => withAnswer(shown, row));
          amendList((list) => withRow(list, row));
          reload();
          reloadList();
        }}
        once={once}
        guard={guard}
        withdrawn={withdrawn}
        unsaved={unsaved}
      />
    </section>
  );
}
