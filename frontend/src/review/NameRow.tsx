// One name of the review queue (the canvas's draft artboards
// ReviewQueueNames and ReviewQueueDecided): the name as the report writes
// it and where, what a model answered about it, and the ways it can be
// decided. Each way is one `POST /mentions/{id}/resolve`, made once and
// never again by the page; "Reopen" is one `POST /mentions/{id}/reopen`.
//
// The row itself has at most two buttons: the choice a model suggests (or,
// with no answer of a model, the first candidate), and one that opens the
// other choices. A name that is decided has "Reopen" in their place.
//
// The row is the place its write is made from. Rows are kept by the
// name's ID, so a form that is open on one name stays that name's when
// the list is read again, and what a write came to is shown in its own
// row or nowhere.
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  listEntities,
  reopenMention,
  resolveMention,
  type EntityKind,
  type EntityListed,
  type QueuedMention,
  type Resolution,
} from "../api/client";
import { Button } from "../components/Button";
import { Chip } from "../components/Chip";
import { Picker } from "../components/Picker";
import type { Placed } from "../errors/place";
import { Beside, Under } from "../errors/Reading";
import { besideOf, fieldsOf, useFocusByName, useWriter } from "../write/write";
import {
  answerOf,
  choiceKey,
  choiceLabel,
  confirmWords,
  createBody,
  foundMeta,
  hasIs,
  hintWords,
  kindsFor,
  nameRefusal,
  neverWords,
  NEVER_BODY,
  offerFor,
  pickLabel,
  pickWhat,
  REJECT_BODY,
  rememberWords,
  resolveBody,
  resultWords,
  stateWords,
  toggleWords,
  whereWords,
  type Choice,
} from "./queue";
import styles from "./queue.module.css";

/** What a name was decided as, for its chip. */
export type Decided = { result: string };

/** The entities a name can be resolved to that match what was typed:
    those of its own kind first, then, for a tool or malware, those of the
    other of the two. */
async function findEntities(
  kind: QueuedMention["entity_kind"],
  q: string,
  signal: AbortSignal,
): Promise<EntityListed[]> {
  const found = await Promise.all(
    kindsFor(kind).map((one) => listEntities({ kind: one, q, limit: 20 }, signal)),
  );
  return found.flat();
}

export function NameRow({
  scope,
  mention,
  listed,
  decided,
  may,
  onDecided,
  onReopened,
  onStale,
  onNotice,
  onTyped,
}: {
  /** The list the row is in. A name reopened in the list of those a
      model decided is in both lists, and each row says its own failures. */
  scope: "waiting" | "decided";
  /** The name as the service last gave it: waiting, or decided by a model. */
  mention: QueuedMention;
  /** The service still has the name as this row shows it. */
  listed: boolean;
  /** What it was decided as on this page, or null. */
  decided: Decided | null;
  /** The key in use may decide names. */
  may: boolean;
  /** The service took the decision. */
  onDecided: (mention: QueuedMention, result: string) => void;
  /** The service put the name back to waiting: the name as it is now. */
  onReopened: (mention: QueuedMention) => void;
  /** The service refused a decision as out of date: the row is kept, and
      the list read again. */
  onStale: (mention: QueuedMention) => void;
  /** A failure that may pass is the notice at the top of the page. */
  onNotice: (place: string, problem: Placed | null) => void;
  /** A name was typed that is not sent yet: the page asks before it is left. */
  onTyped: (id: number, mention: QueuedMention | null) => void;
}) {
  const ids = useId();
  const kind = mention.entity_kind;
  const written = mention.surface_text;
  // The other choices are shown.
  const [more, setMore] = useState(false);
  // Which form is open: creating, picking, or neither.
  const [form, setForm] = useState<"new" | "pick" | null>(null);
  // What a new entity would be: the name's kind, or the other software
  // kind when a model's answer says so.
  const [newKind, setNewKind] = useState<EntityKind>(kind);
  const [name, setName] = useState(written);
  const [own, setOwn] = useState<string | null>(null);
  const [picked, setPicked] = useState<EntityListed | null>(null);
  // Whether a resolution to an existing entity also keeps the written
  // form as its alias. Off unless ticked.
  const [remember, setRemember] = useState(false);
  const write = useWriter({
    what: "The name was not decided.",
    may,
    stale: () => onStale(mention),
  });
  // A refused reopen says why beside the row, and the row stays as it is.
  const reopening = useWriter({ what: "The name was not reopened.", may });
  const { register, focus } = useFocusByName();
  const pickInput = useRef<HTMLInputElement>(null);
  const pickOpen = useRef(false);
  const pickWas = useRef(false);
  // The button that opened the form, for the focus to go back to.
  const opener = useRef("toggle");

  const failing =
    [write.problem, reopening.problem].find((problem) => problem?.place === "notice") ?? null;
  useEffect(() => {
    const place = `name-${scope}-${mention.id}`;
    onNotice(place, failing);
    return () => onNotice(place, null);
  }, [failing, onNotice, scope, mention.id]);

  const byModel = mention.status !== "unresolved";
  const waiting = !byModel && decided === null;
  const typed = form === "new" && waiting && name.trim() !== written;
  const shown = useRef(mention);
  useEffect(() => {
    shown.current = mention;
  });
  useEffect(() => {
    const id = mention.id;
    onTyped(id, typed ? shown.current : null);
    return () => onTyped(id, null);
  }, [typed, onTyped, mention.id]);

  useEffect(() => {
    if (form === "pick") pickInput.current?.focus();
  }, [form]);

  const busy = write.busy || reopening.busy;

  function decide(body: Resolution, entity: string | null) {
    write.run(() => resolveMention(mention.id, body), {
      origin: { from: "form", fields: ["name"], needs: "operator" },
      done: (answer) => {
        setForm(null);
        setMore(false);
        focus("reopen", "row");
        const rejected = body.action === "reject";
        onDecided(
          mention,
          resultWords(
            body.action,
            body.kind ?? kind,
            answer.entity?.name ?? entity,
            rejected ? answer.also_rejected : answer.also_resolved,
            body.remember === true,
          ),
        );
      },
    });
  }

  function choose(choice: Choice, from: string) {
    if (busy) return;
    write.clear();
    reopening.clear();
    setOwn(null);
    opener.current = from;
    switch (choice.kind) {
      case "is":
        // The tick box counts while it is shown: a press on the row's own
        // choice with the others closed keeps no alias.
        decide(resolveBody(choice.entityId, remember && more), choice.name);
        break;
      case "reject":
        decide(REJECT_BODY, null);
        break;
      case "never":
        decide(NEVER_BODY, null);
        break;
      case "new":
        setName(written);
        setNewKind(choice.entityKind ?? kind);
        setForm("new");
        focus("name");
        break;
      case "pick":
        setName(written);
        setPicked(null);
        setForm("pick");
        break;
    }
  }

  function back() {
    const from = form;
    setForm(null);
    setOwn(null);
    setPicked(null);
    write.clear();
    if (from !== null) focus(opener.current, "toggle", "row");
  }

  function toggle() {
    if (more || form !== null) {
      setMore(false);
      setForm(null);
      setOwn(null);
      setPicked(null);
      write.clear();
      focus("toggle");
    } else {
      setMore(true);
    }
  }

  function reopen() {
    if (busy) return;
    write.clear();
    reopening.clear();
    reopening.run(() => reopenMention(mention.id), {
      origin: { from: "form", fields: [], needs: "operator" },
      done: (answer) => {
        setMore(false);
        setForm(null);
        setRemember(false);
        focus("main", "toggle", "row");
        onReopened(answer);
      },
    });
  }

  function create(event: FormEvent) {
    event.preventDefault();
    if (busy || (!listed && waiting)) return;
    const refusal = nameRefusal(name, newKind);
    if (refusal !== null) {
      setOwn(refusal);
      return;
    }
    setOwn(null);
    decide(createBody(written, name, newKind === kind ? undefined : newKind), null);
  }

  /** Escape closes a form that is open, and the focus goes back to the
      button that opened it; with no form open it closes the other
      choices. The picker's list closes first. */
  function escape(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if (form === null) {
      if (!more) return;
      event.stopPropagation();
      setMore(false);
      focus("toggle");
      return;
    }
    if (form === "pick" && pickWas.current) return;
    event.stopPropagation();
    back();
  }

  const refused = fieldsOf(write.problem)["name"];
  const beside = besideOf(write.problem) ?? besideOf(reopening.problem);
  // With no form open, what was refused under its field is said beside the choices.
  const said = beside ?? refused ?? null;
  const nameError = own ?? refused;
  const offer = offerFor(mention);
  const answer = answerOf(mention);
  // A name the service no longer has as the row shows it, and that was
  // not decided here, was decided elsewhere: it has no choices left.
  const offered = may && listed && waiting;
  // An open form of such a name keeps its text, and sends nothing more.
  const stale = !listed && waiting;
  const opened = waiting && (form !== null || (offered && more));
  const state = stateWords(mention);
  const rememberBox = (
    <label className={styles.remember}>
      <input
        type="checkbox"
        checked={remember}
        aria-disabled={busy}
        onChange={(event) => {
          if (!busy) setRemember(event.target.checked);
        }}
      />
      {rememberWords(written)}
    </label>
  );
  const other = (choice: Choice) => {
    const key = choiceKey(choice);
    return (
      <button
        key={key}
        type="button"
        ref={register(key)}
        className={styles.option}
        aria-disabled={busy}
        onClick={() => choose(choice, key)}
      >
        {choiceLabel(choice, kind)}
      </button>
    );
  };

  return (
    <div
      className={styles.nameRow}
      onKeyDownCapture={() => {
        pickWas.current = pickOpen.current;
      }}
      onKeyDown={escape}
    >
      <div className={styles.nameText} tabIndex={-1} ref={register("row")}>
        <div className={styles.nameLine}>
          <span className={styles.name}>{written}</span>
          <span className={styles.kind}>{kind}</span>
        </div>
        <div className={styles.meta}>
          {state === "" ? whereWords(mention) : `${whereWords(mention)} · ${state}`}
        </div>
      </div>

      <div className={styles.answer}>
        {answer === null ? (
          <div className={styles.hint}>{hintWords(mention)}</div>
        ) : (
          <>
            <div className={styles.answerLine}>
              <span className={styles.answerSaid}>{answer.said}</span>
              {answer.sure !== null ? (
                <span className={answer.warn ? `${styles.sure} ${styles.sureWarn}` : styles.sure}>
                  {answer.sure}
                </span>
              ) : null}
            </div>
            {answer.why !== null ? <div className={styles.hint}>{answer.why}</div> : null}
            {answer.reason !== null ? <div className={styles.reason}>{answer.reason}</div> : null}
          </>
        )}
      </div>

      <div className={styles.acts}>
        {offered && form === null && offer.main !== null ? (
          <button
            type="button"
            ref={register("main")}
            className={`${styles.option} ${styles.optionMain}`}
            aria-disabled={busy}
            onClick={() => choose(offer.main!, "main")}
          >
            {choiceLabel(offer.main, kind)}
          </button>
        ) : null}
        {offered ? (
          <button
            type="button"
            ref={register("toggle")}
            className={styles.option}
            aria-expanded={opened}
            onClick={toggle}
          >
            {toggleWords(opened, offer)}
          </button>
        ) : null}
        {decided !== null ? (
          <Chip tone="green" light>
            {decided.result}
          </Chip>
        ) : null}
        {may && (decided !== null || (byModel && listed)) ? (
          <button
            type="button"
            ref={register("reopen")}
            className={styles.option}
            aria-disabled={busy}
            onClick={reopen}
          >
            Reopen
          </button>
        ) : null}
        {/* Beside the buttons: a refusal, also one under a field of a
            form that was closed meanwhile, and what the service said of a
            name it no longer lists. */}
        {form === null && said !== null ? (
          <div className={styles.said}>
            <Beside>{said}</Beside>
          </div>
        ) : null}
      </div>

      {opened ? (
        <div className={styles.others}>
          {form === null ? (
            <>
              {/* The candidates, where the row itself says a model's answer. */}
              {answer !== null ? <div className={styles.hint}>{hintWords(mention)}</div> : null}
              <div className={styles.groups}>
                <div role="group" aria-label="It is an entity" className={styles.group}>
                  <div className={styles.groupLabel}>It is an entity</div>
                  <div className={styles.options}>{offer.entity.map(other)}</div>
                  {hasIs(offer) ? rememberBox : null}
                </div>
                <div role="group" aria-label="It is not an entity" className={styles.group}>
                  <div className={styles.groupLabel}>It is not an entity</div>
                  <div className={styles.options}>{offer.not.map(other)}</div>
                  <div className={styles.note}>{neverWords(kind, offer)}</div>
                </div>
              </div>
            </>
          ) : null}

          {form === "new" ? (
            <form
              role="group"
              aria-label="Confirm"
              className={styles.confirm}
              noValidate
              onSubmit={create}
            >
              <span className={styles.confirmText}>{confirmWords(written, newKind)}</span>
              <label htmlFor={`${ids}-name`} className={styles.fieldLabel}>
                Name
              </label>
              <input
                id={`${ids}-name`}
                ref={register("name")}
                type="text"
                className={
                  nameError !== undefined && nameError !== null
                    ? `${styles.nameInput} ${styles.refused}`
                    : styles.nameInput
                }
                aria-invalid={nameError !== undefined && nameError !== null ? true : undefined}
                aria-describedby={
                  nameError !== undefined && nameError !== null ? `${ids}-name-error` : undefined
                }
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setOwn(null);
                  write.clear();
                }}
              />
              {may && !stale ? (
                <button type="submit" className={styles.create} aria-disabled={busy}>
                  Create {newKind}
                </button>
              ) : null}
              <Button className={styles.option} onClick={back}>
                Back
              </Button>
              {nameError !== undefined && nameError !== null ? (
                <span className={styles.under}>
                  <Under id={`${ids}-name-error`}>{nameError}</Under>
                </span>
              ) : null}
              {beside !== null ? (
                <span className={styles.under}>
                  <Beside>{beside}</Beside>
                </span>
              ) : null}
            </form>
          ) : null}

          {form === "pick" ? (
            <div className={styles.pick}>
              {/* Above the field: a choice in the list settles the name at once. */}
              {may && !stale ? rememberBox : null}
              <div className={styles.pickRow}>
                <Picker<EntityListed>
                  label={pickLabel(kind)}
                  what={pickWhat(kind)}
                  className={styles.pickField}
                  inputRef={pickInput}
                  hint="Type part of a name or an alias."
                  source={(query, signal) => findEntities(kind, query, signal)}
                  itemKey={(entity) => entity.id}
                  itemLabel={(entity) => entity.name}
                  renderItem={(entity) => (
                    <span className={styles.found}>
                      <span className={styles.foundName}>{entity.name}</span>
                      <span className={styles.foundMeta}>{foundMeta(entity)}</span>
                    </span>
                  )}
                  value={picked}
                  onListChange={(isShown) => {
                    pickOpen.current = isShown;
                  }}
                  onChange={(entity) => {
                    if (busy) return;
                    setPicked(entity);
                    // A choice settles the name at once, as a press on "Is …" does.
                    if (entity !== null && may && !stale) {
                      decide(resolveBody(entity.id, remember), entity.name);
                    }
                  }}
                />
                <Button className={styles.option} onClick={back}>
                  Back
                </Button>
              </div>
              {beside !== null ? (
                <div>
                  <Beside>{beside}</Beside>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
