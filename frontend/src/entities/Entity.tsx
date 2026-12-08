// One entity (the right column of the canvas's Entities artboard): its
// name, kind and source, the names it is known by with "Add alias", the
// notes (and a tool's kind) with "Edit", and the reports linked to it
// with the names that link each.
//
// It reads `GET /entities/{kind}/{id}` and is made anew for each entity,
// so nothing of one entity is shown, asked for or written to under
// another: a write answered after the page went on changes nothing
// there. What a write answers is the entity itself, and is put on the
// page at once; the entity is then read again, unless its read waits to
// try again after a failure.
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { addEntityAlias, getEntity } from "../api/client";
import { useCan } from "../app/session";
import { saidOf, SaidNotice, SaidRefusal, Sends, type Said } from "../campaigns/forms";
import type { Placed } from "../errors/place";
import { useOnce } from "../campaigns/once";
import { Button } from "../components/Button";
import { formatCount } from "../components/formats";
import { PageState } from "../components/Page";
import { ReadNotice } from "../errors/Reading";
import { useRead } from "../follow/useRead";
import { InPlace } from "../report/InPlace";
import { useReloadKept } from "../review/shared";
import { useShown, type Asked } from "../write/shown";
import { fieldsOf, useWriter, WriteBeside, WriteNotice } from "../write/write";
import styles from "./entities.module.css";
import { DeleteDialog } from "./DeleteDialog";
import { NotesDialog } from "./NotesDialog";
import {
  aliasHelp,
  aliasSource,
  attackLine,
  checkAlias,
  deletable,
  deletedWords,
  isName,
  kindPlural,
  kindWord,
  anyByModel,
  behaviorsLine,
  linkedHelp,
  listAddress,
  MAX_NAME,
  mentionLine,
  moreReports,
  notesHead,
  notesWords,
  reportMeta,
  reportTitle,
  sourceChip,
  sourceNote,
  toolKindWord,
  type EntityDetail,
  type EntityKind,
} from "./words";

const ALIAS = "alias";

/** The entity's address names nothing the service has. */
export function NoEntity({ kind, text }: { kind: EntityKind; text: string }) {
  return (
    <article aria-label="Entity" className={styles.entity}>
      <div className={styles.inEntity}>
        <PageState
          level={2}
          head={`This ${kindWord(kind)} was not found`}
          text={text}
          action={{ label: `All ${kindPlural(kind).toLowerCase()}`, to: listAddress(kind) }}
        />
      </div>
    </article>
  );
}

export function Entity({
  kind,
  id,
  slot,
  unsaved,
  onDeleted,
}: {
  kind: EntityKind;
  id: number;
  /** Where the page's notices stand: at its top. */
  slot: HTMLElement | null;
  /** Marks text typed here as not saved. */
  unsaved: (name: string, when: boolean) => void;
  /** The service deleted the entity: what the page says of it. */
  onDeleted: (id: number, said: string) => void;
}) {
  const may = useCan("operator");
  // The requests for the entity, counted: an answer says which it is.
  const asks = useRef(0);
  const read = useRead<Asked<EntityDetail>>(
    (signal) => {
      const asked = ++asks.current;
      return getEntity(kind, id, signal).then((value) => ({ value, asked }));
    },
    [kind, id],
  );
  const reload = useReloadKept(read);
  const { value: entity, amend, guard, withdrawn } = useShown(read, asks, reload);
  const once = useOnce();

  const [alias, setAlias] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const write = useWriter({ what: "The alias was not added.", may });
  // The delete is the panel's: its dialog can be closed and opened again
  // while it is under way, and sends it once. A refusal is said in the
  // dialog while that is open.
  // A refusal that comes after the dialog was closed is said on the page.
  const [said, setSaid] = useState<Said | null>(null);
  const tell = useCallback((what: string, placed: Placed) => setSaid(saidOf(what, placed)), []);
  const removing = useWriter({
    what: "The entity was not deleted.",
    scope: deleting ? "dialog" : "page",
    may,
    stale: reload,
    tell,
  });
  const busy = write.busy || once.pending.has(ALIAS);
  const typedAlias = alias.trim() !== "";
  useEffect(() => {
    unsaved(ALIAS, typedAlias);
    return () => unsaved(ALIAS, false);
  }, [typedAlias, unsaved]);

  function add(event: FormEvent) {
    event.preventDefault();
    // Enter submits also where the button is not shown: nothing is sent then.
    if (busy || !may || withdrawn) return;
    const checked = checkAlias(alias);
    write.clear();
    if ("refusal" in checked) {
      setRefusal(checked.refusal);
      return;
    }
    setRefusal(null);
    const end = once.begin(ALIAS);
    if (end === null) return;
    write.run(() => guard(() => addEntityAlias(kind, id, checked.alias)).finally(end), {
      origin: { from: "form", fields: ["alias"], needs: "operator" },
      done: (answer, here) => {
        amend(() => answer);
        reload();
        if (here) setAlias("");
      },
    });
  }

  // The entity is gone, or was never there.
  if (read.error?.code === "not_found") return <NoEntity kind={kind} text={read.error.message} />;
  if (entity === undefined) {
    return (
      <article aria-label="Entity" className={styles.entity}>
        <div className={styles.inEntity}>
          <InPlace read={read} what="the entity">
            {() => null}
          </InPlace>
        </div>
      </article>
    );
  }

  const under = refusal ?? fieldsOf(write.problem)["alias"] ?? null;
  const more = moreReports(entity.linked_reports.length, entity.reports);
  const sends = may && !withdrawn;
  return (
    <article aria-labelledby="en-name" className={styles.entity}>
      {slot !== null
        ? createPortal(
            <>
              <ReadNotice read={read} />
              <WriteNotice problem={write.problem} />
              {deleting ? null : <WriteNotice problem={removing.problem} />}
              <SaidNotice said={said} />
              <SaidRefusal said={said} />
            </>,
            slot,
          )
        : null}

      <div className={styles.head}>
        <div className={styles.nameRow}>
          <h2 id="en-name" className={styles.name}>
            {entity.name}
          </h2>
          <span className={styles.chip}>{kindWord(entity.kind)}</span>
          <span className={entity.source === "attack" ? styles.fromAttack : styles.ours}>
            {sourceChip(entity.source)}
          </span>
          {sends && deletable(entity) ? (
            <Button
              variant="danger"
              className={styles.delete}
              onClick={() => {
                setSaid(null);
                setDeleting(true);
              }}
            >
              Delete
            </Button>
          ) : null}
        </div>
        <div className={styles.attackLine}>{attackLine(entity)}</div>
        {entity.description !== null && entity.description !== "" ? (
          <p className={styles.description}>{entity.description}</p>
        ) : null}
        <p className={styles.sourceNote}>{sourceNote(entity.source)}</p>
      </div>

      <section aria-labelledby="en-al" className={styles.aliases}>
        <h3 id="en-al" className={styles.label}>
          Names and aliases · {formatCount(entity.aliases.length)}
        </h3>
        <ul className={styles.aliasList}>
          {entity.aliases.map((one) => (
            <li
              key={one.id}
              className={
                isName(entity, one.alias) ? `${styles.alias} ${styles.isName}` : styles.alias
              }
            >
              {one.alias}
              <span
                className={
                  one.source === "attack"
                    ? `${styles.aliasFrom} ${styles.attack}`
                    : styles.aliasFrom
                }
              >
                {aliasSource(one.source)}
              </span>
            </li>
          ))}
        </ul>
        {/* For an operator; under a lesser key, only while a name typed
            before stays to be read. */}
        {sends || typedAlias ? (
          <form className={styles.aliasForm} onSubmit={add} noValidate>
            <input
              type="text"
              aria-label="New alias"
              placeholder="Add a name this is also known by"
              className={styles.aliasInput}
              maxLength={MAX_NAME}
              value={alias}
              readOnly={write.busy || !sends}
              aria-invalid={under !== null ? true : undefined}
              aria-describedby={under !== null ? "en-alias-error" : undefined}
              onChange={(event) => {
                if (write.busy) return;
                setAlias(event.target.value);
                setRefusal(null);
                write.clear();
              }}
            />
            {withdrawn ? null : (
              <Sends>
                <Button type="submit" aria-disabled={busy}>
                  Add alias
                </Button>
              </Sends>
            )}
            <WriteBeside problem={write.problem} />
          </form>
        ) : null}
        {under !== null ? (
          <div role="alert" id="en-alias-error" className={styles.alert}>
            {under}
          </div>
        ) : null}
        <p className={styles.note}>{aliasHelp(entity.kind)}</p>
      </section>

      <section aria-labelledby="en-tool" className={styles.notes}>
        <div className={styles.notesHead}>
          <h3 id="en-tool" className={styles.label}>
            {notesHead(entity.kind)}
          </h3>
          {sends ? (
            <button type="button" className={styles.edit} onClick={() => setEditing(true)}>
              Edit
            </button>
          ) : null}
        </div>
        {entity.kind === "tool" ? (
          <div className={styles.toolKind}>
            <span className={styles.muted}>Tool kind</span>
            <span className={styles.toolKindChip}>{toolKindWord(entity.tool_kind)}</span>
          </div>
        ) : null}
        <p className={styles.notesText}>
          <span className={styles.muted}>Reproducibility notes · </span>
          {notesWords(entity)}
        </p>
      </section>

      <section aria-labelledby="en-rep" className={styles.reports}>
        <h3 id="en-rep" className={styles.label}>
          Linked reports · {formatCount(entity.reports)}
        </h3>
        <p className={styles.note}>
          {linkedHelp(entity.kind, anyByModel(entity.linked_reports))}
        </p>
        <ul className={styles.reportList}>
          {entity.linked_reports.map((report) => {
            const meta = reportMeta(report);
            return (
              <li key={report.id} className={styles.report}>
                <Link to={`/reports/${report.id}`} className={styles.reportTitle}>
                  {reportTitle(report)}
                </Link>
                {meta !== "" ? <div className={styles.reportMeta}>{meta}</div> : null}
                {behaviorsLine(report, entity.kind) !== "" ? (
                  <div className={styles.how}>{behaviorsLine(report, entity.kind)}</div>
                ) : null}
                {report.mentions.map((mention) => (
                  <div key={mention.id} className={styles.how}>
                    {mentionLine(mention)}
                  </div>
                ))}
              </li>
            );
          })}
        </ul>
        {entity.reports === 0 ? (
          <p className={styles.noReports}>No report is linked to this entity yet.</p>
        ) : null}
        {more !== "" ? <p className={styles.more}>{more}</p> : null}
      </section>

      <NotesDialog
        open={editing}
        entity={entity}
        onClose={() => setEditing(false)}
        once={once}
        guard={guard}
        withdrawn={withdrawn}
        amend={amend}
        reload={reload}
        unsaved={unsaved}
      />
      <DeleteDialog
        open={deleting && may}
        entity={entity}
        may={may}
        write={removing}
        onClose={() => {
          // A refusal that was read here is not kept for the next time.
          removing.clear();
          setDeleting(false);
        }}
        onDeleted={(choice, answer) => {
          setDeleting(false);
          onDeleted(entity.id, deletedWords(entity.name, choice, answer));
        }}
      />
    </article>
  );
}
