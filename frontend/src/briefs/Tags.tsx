// The tags of a brief, under its title: each tag is a button that opens
// the list of the briefs that carry it (`GET /tags/{tag_id}/briefs`;
// `tag` in the address), "Add tag" opens the form a report's details
// panel uses (`POST /briefs/{id}/tags`), and the open tag's panel has
// "Remove this tag from the brief" (`DELETE /briefs/{id}/tags/{tag_id}`).
// The two writes are an operator's.
//
// A write is sent once: its button cannot be pressed while it is under
// way, and a form that was closed and opened again meanwhile cannot send
// a second one (`once`). What it answers is put into the brief shown
// (`amend`), and the brief and the open list are read again. After a
// refusal that says the page is out of date nothing more is sent until
// the brief has been read again (`withdrawn`).
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { Link } from "react-router";
import { addBriefTag, listTagBriefs, removeBriefTag } from "../api/client";
import type { Once } from "../campaigns/once";
import { Button } from "../components/Button";
import type { Placed } from "../errors/place";
import { useRead } from "../follow/useRead";
import { InPlace } from "../report/InPlace";
import { TagForm } from "../report/TagForm";
import { useReloadKept } from "../review/shared";
import { useFocusByName, useWriter, WriteBeside, WriteNotice } from "../write/write";
import styles from "./brief.module.css";
import {
  NO_TAGGED,
  TAGGED_LIMIT,
  taggedFoot,
  taggedRow,
  taggedTitle,
  tagText,
  withoutTag,
  withTags,
  type Brief,
  type Tag,
} from "./words";

export type TagsProps = {
  brief: Brief;
  /** Whether the key in use may change the brief's tags. */
  may: boolean;
  amend: (change: (brief: Brief) => Brief) => void;
  /** Reads the brief again, unless its read waits to try again. */
  reload: () => void;
  /** Makes a write, and records a refusal that says the page is out of date. */
  guard: <T>(send: () => Promise<T>) => Promise<T>;
  withdrawn: boolean;
  once: Once;
  /** A failure whose place is gone: it is said on the page. */
  tell: (what: string, placed: Placed) => void;
  /** Told whether the form holds typed text that is not saved. */
  unsaved: (typed: boolean) => void;
  /** The tag whose list is open, by the address. */
  open: Tag | null;
  show: (tagId: number | null) => void;
};

const ADD = "tag:add";

/** The form of "Add tag", with the brief's write. It is made anew each
    time it opens, so what an earlier one came to is not shown in it. */
function AddForm({
  props,
  close,
  added,
}: {
  props: TagsProps;
  close: () => void;
  added: () => void;
}) {
  const { brief, may, amend, reload, guard, withdrawn, once, tell, unsaved } = props;
  const write = useWriter({ what: "The tag was not added.", may, tell });
  const busy = write.busy || once.pending.has(ADD) || withdrawn;
  return (
    <div className={styles.tagPanel}>
      <TagForm
        on="brief"
        applied={brief.tags}
        write={{ ...write, busy }}
        onTyped={unsaved}
        close={close}
        add={(tag) => {
          if (busy || !may) return;
          const end = once.begin(ADD);
          if (end === null) return;
          write.run(() => guard(() => addBriefTag(brief.id, tag)).finally(end), {
            origin: { from: "form", fields: ["key", "value"], needs: "operator" },
            done: (tags, here) => {
              amend((before) => withTags(before, tags));
              reload();
              added();
              if (here) close();
            },
          });
        }}
      />
    </div>
  );
}

/** The briefs that carry the open tag, and the way to take it off this one. */
function Tagged({
  tag,
  props,
  reloaderRef,
  removed,
}: {
  tag: Tag;
  props: TagsProps;
  /** Where the list's "read again" is put, for the page's other writes. */
  reloaderRef: RefObject<(() => void) | null>;
  removed: () => void;
}) {
  const { brief, may, amend, reload, guard, withdrawn, once, tell } = props;
  const list = useRead((signal) => listTagBriefs(tag.id, { limit: TAGGED_LIMIT }, signal), [tag.id]);
  const again = useReloadKept(list);
  useEffect(() => {
    reloaderRef.current = again;
    return () => {
      if (reloaderRef.current === again) reloaderRef.current = null;
    };
  }, [reloaderRef, again]);

  const place = `tag:remove:${tag.id}`;
  const write = useWriter({ what: "The tag was not removed.", may, scope: tag.id, tell });
  const busy = write.busy || once.pending.has(place);
  function remove() {
    if (busy || !may || withdrawn) return;
    const end = once.begin(place);
    if (end === null) return;
    write.run(() => guard(() => removeBriefTag(brief.id, tag.id)).finally(end), {
      origin: { from: "control", needs: "operator" },
      done: (_, here) => {
        amend((before) => withoutTag(before, tag.id));
        reload();
        if (here) removed();
      },
    });
  }

  return (
    <div className={styles.tagPanel}>
      <h2 className={styles.tagTitle}>{taggedTitle(tag)}</h2>
      <InPlace read={list} what="the briefs">
        {(rows) => (
          <>
            {rows.map((row) => {
              const words = taggedRow(row, brief.id);
              return (
                <Link
                  key={row.id}
                  // The list stays open on the brief the row leads to.
                  to={`/briefs/${row.id}?tag=${tag.id}`}
                  className={styles.tagged}
                  aria-current={row.id === brief.id ? "page" : undefined}
                >
                  <span className={styles.taggedName}>{words.name}</span>
                  <span className={styles.small}>{words.meta}</span>
                </Link>
              );
            })}
            {rows.length === 0 ? <span className={styles.small}>{NO_TAGGED}</span> : null}
            <span className={styles.small}>{taggedFoot(rows.length)}</span>
          </>
        )}
      </InPlace>
      <WriteNotice problem={write.problem} />
      {may ? (
        <div className={styles.removeRow}>
          <Button aria-disabled={busy || withdrawn} onClick={remove}>
            Remove this tag from the brief
          </Button>
          <WriteBeside problem={write.problem} />
        </div>
      ) : (
        <WriteBeside problem={write.problem} />
      )}
    </div>
  );
}

export function Tags(props: TagsProps) {
  const { brief, may, open, show } = props;
  const [form, setForm] = useState(false);
  const reloaderRef = useRef<(() => void) | null>(null);
  // The focus goes to "Add tag" once it is drawn again: the form's
  // button, or the open tag's, is gone.
  const { register, focus } = useFocusByName();
  const closeForm = useCallback(() => {
    setForm(false);
    focus("add");
  }, [focus]);
  const readList = useCallback(() => reloaderRef.current?.(), []);

  return (
    <>
      <div className={styles.tags}>
        {brief.tags.map((tag) => {
          const pressed = open?.id === tag.id;
          return (
            <button
              key={tag.id}
              type="button"
              className={styles.tagButton}
              aria-expanded={pressed}
              aria-label={taggedTitle(tag)}
              onClick={() => show(pressed ? null : tag.id)}
            >
              <span className={pressed ? styles.tagOpen : styles.tagChip}>{tagText(tag)}</span>
            </button>
          );
        })}
        {may && !form ? (
          <button ref={register("add")} type="button" className={styles.addTag} onClick={() => setForm(true)}>
            Add tag
          </button>
        ) : null}
      </div>
      {form ? <AddForm props={props} close={closeForm} added={readList} /> : null}
      {open !== null ? (
        <Tagged
          key={open.id}
          tag={open}
          props={props}
          reloaderRef={reloaderRef}
          removed={() => {
            show(null);
            focus("add");
          }}
        />
      ) : null}
    </>
  );
}
