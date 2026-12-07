// The search-as-you-type picker (design 8.6): a combobox over any list
// the service can search. It asks as the operator types, shows that it is
// searching, that it failed or that nothing was found, keeps the chosen
// item while the list changes, cancels a search it no longer needs, and
// never shows an answer that arrives after a newer one. On Base UI's
// combobox, so the keys and focus are the library's.
//
// One item is chosen, or with `multiple` several: `value` is then a list
// and `onChange` gives the list. A picker of several keeps its list open
// and what was typed while items are chosen, so that more than one can be
// taken from one search; it does not show the chosen items in its field
// (the page shows them), and it takes no more than `max`.
import { Combobox } from "@base-ui/react/combobox";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { ApiError } from "../api/error";
import { getKey } from "../api/key";
import { useSession } from "../app/session";
import { afterFailure } from "../follow/schedule";
import parts from "./parts.module.css";
import styles from "./Picker.module.css";

/** Finds the items for what was typed. It rejects with an ApiError, and
    must give up when the signal says so. */
export type PickerSource<T> = (query: string, signal: AbortSignal) => Promise<T[]>;

type Shared<T> = {
  /** The field's label: "Technique". */
  label: string;
  /** What the list holds, for "The techniques could not be read." */
  what: string;
  source: PickerSource<T>;
  /** What makes two items the same one. */
  itemKey: (item: T) => string | number;
  /** The text of the field once the item is chosen. */
  itemLabel: (item: T) => string;
  /** A row of the list. Left out, it is the label. */
  renderItem?: (item: T) => ReactNode;
  placeholder?: string;
  /** What the list says before anything is typed. */
  hint?: string;
  /** A class for the field (its label and input), to place it. */
  className?: string;
  inputRef?: Ref<HTMLInputElement>;
  /** Told what is being searched for: the text typed, "" when none is. */
  onTyped?: (text: string) => void;
  /** Told when the list opens and closes. */
  onListChange?: (open: boolean) => void;
};

type One<T> = Shared<T> & {
  multiple?: false;
  value: T | null;
  onChange: (item: T | null) => void;
};

type Several<T> = Shared<T> & {
  multiple: true;
  value: readonly T[];
  onChange: (items: T[]) => void;
  /** The most items that can be chosen. At that number the others are
      greyed, and choosing one changes nothing and calls `onFull`. */
  max?: number;
  onFull?: () => void;
};

export function Picker<T>(props: One<T> | Several<T>) {
  const {
    label,
    what,
    source,
    itemKey,
    itemLabel,
    renderItem,
    placeholder,
    hint,
    className,
    inputRef,
    onTyped,
    onListChange,
  } = props;
  const several = props.multiple === true;
  // What is chosen, as a list in either form.
  const chosen: readonly T[] = useMemo(
    () => (props.multiple === true ? props.value : props.value === null ? [] : [props.value]),
    [props.multiple, props.value],
  );
  const full = props.multiple === true && props.max !== undefined && chosen.length >= props.max;
  const id = useId();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<T[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The search under way. Starting another, or leaving, cancels it, so an
  // answer that arrives late is never shown over a newer one.
  const search = useRef<AbortController | null>(null);

  // A search that failed for a passing reason is tried again by itself,
  // as a page's reads are (design 8.6, "Following work").
  const again = useRef<number | undefined>(undefined);

  useEffect(
    () => () => {
      search.current?.abort();
      window.clearTimeout(again.current);
    },
    [],
  );

  // A search the service refused for want of a key is made again once
  // another key is accepted, like the page's reads.
  const { epoch } = useSession();
  const latest = useRef({ query, failed: false, look });
  const seen = useRef(epoch);
  // Before the effect below, so that it searches with this render's key.
  useEffect(() => {
    latest.current = { query, failed: error !== null, look };
  });
  useEffect(() => {
    if (seen.current === epoch) return;
    seen.current = epoch;
    if (latest.current.failed) void latest.current.look(latest.current.query);
  }, [epoch]);

  // What is chosen stays in the list while the answers change.
  const items = useMemo(() => {
    const keys = new Set(found.map((item) => itemKey(item)));
    const kept = chosen.filter((item) => !keys.has(itemKey(item)));
    return kept.length > 0 ? [...found, ...kept] : found;
  }, [found, chosen, itemKey]);

  function typed(text: string) {
    setQuery(text);
    onTyped?.(text.trim());
  }

  async function look(text: string, failures = 0) {
    search.current?.abort();
    window.clearTimeout(again.current);
    const controller = new AbortController();
    search.current = controller;
    const wanted = text.trim();
    if (wanted === "") {
      setFound([]);
      setError(null);
      setPending(false);
      return;
    }
    // Without a key nothing is asked: the key dialog is the way on. The
    // tab's key is read as it is now, not as it was when this was drawn.
    if (getKey() === null) {
      setFound([]);
      setPending(false);
      setError(`The ${what} cannot be read without a key.`);
      return;
    }
    setPending(true);
    setError(null);
    try {
      const answer = await source(wanted, controller.signal);
      if (controller.signal.aborted) return;
      setFound(answer);
    } catch (problem) {
      if (controller.signal.aborted) return;
      setFound([]);
      if (problem instanceof ApiError) {
        const next = afterFailure(problem, failures);
        if (next.then === "wait") {
          again.current = window.setTimeout(() => void look(text, next.failures), next.ms);
        }
      }
      // What is wrong with what was typed is the service's to say (design
      // 8.6); anything else is said in the page's own words.
      setError(
        problem instanceof ApiError && problem.code === "invalid_request"
          ? problem.message
          : `The ${what} could not be read. Try again.`,
      );
    }
    setPending(false);
  }

  const trimmed = query.trim();
  let status: string | null = null;
  if (pending) status = "Searching…";
  else if (error !== null) status = error;
  else if (trimmed === "") status = chosen.length > 0 ? null : (hint ?? null);
  else if (found.length === 0) status = `Nothing found for "${trimmed}".`;

  const isSame = (item: T, other: T) => itemKey(item) === itemKey(other);

  // Whether the list is open, for the keys of the field.
  const listOpen = useRef(false);

  function listChanged(open: boolean) {
    listOpen.current = open;
    onListChange?.(open);
    if (open) return;
    // A list that is not shown is not searched for: the search under
    // way and any try still to come end with it.
    search.current?.abort();
    window.clearTimeout(again.current);
    setPending(false);
  }

  function inputChanged(text: string, reason: string) {
    // `query` is what was typed, and nothing else: the status line
    // speaks of a search, and a label put in the field is not one.
    typed(reason === "input-change" ? text : "");
    // Only what the operator types is searched for. The library also
    // changes the field itself: it puts the chosen item's label back
    // when the list closes, and empties it. That text is not a
    // search, and what was under way for the old text ends.
    if (reason === "input-change") void look(text);
    else void look("");
  }

  const body = (
    <>
      <div className={className ? `${parts.field} ${className}` : parts.field}>
        <label htmlFor={id} className={parts.label}>
          {label}
        </label>
        <Combobox.Input
          id={id}
          ref={inputRef}
          // The field's name, said on the field itself as well: while the
          // list is open the library hides everything outside it and the
          // field from assistive technology, the label included, and the
          // field would then have no name.
          aria-label={label}
          className={parts.input}
          placeholder={placeholder}
          onKeyDown={(event) => {
            // Escape closes the list and nothing else. With the list
            // closed the library would take the choice away and keep the
            // key to itself; here it does neither, so that what is chosen
            // stays and the dialog or panel around the picker closes.
            if (event.key === "Escape" && !listOpen.current) event.preventBaseUIHandler();
          }}
        />
      </div>
      <Combobox.Portal>
        <Combobox.Positioner className={styles.positioner} sideOffset={4}>
          <Combobox.Popup className={styles.popup} aria-busy={pending || undefined}>
            <Combobox.Status>
              {status !== null ? <div className={styles.status}>{status}</div> : null}
            </Combobox.Status>
            {/* The library's part for a list with nothing in it. It draws
                nothing here, since the status line above says what there
                is to say; but without it Escape on an empty list would go
                on to the dialog around the picker and close that too. */}
            <Combobox.Empty className={styles.empty} />
            <Combobox.List className={styles.list}>
              {(item: T) => {
                const taken = several && chosen.some((other) => isSame(item, other));
                return (
                  <Combobox.Item
                    key={itemKey(item)}
                    className={full && !taken ? `${styles.item} ${styles.over}` : styles.item}
                    value={item}
                  >
                    {several ? (
                      <span className={styles.mark} aria-hidden="true">
                        {taken ? "✓" : ""}
                      </span>
                    ) : null}
                    {renderItem ? renderItem(item) : itemLabel(item)}
                  </Combobox.Item>
                );
              }}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </>
  );

  if (props.multiple === true) {
    const { onChange, onFull } = props;
    return (
      <Combobox.Root
        multiple
        items={items}
        value={chosen as T[]}
        itemToStringLabel={itemLabel}
        isItemEqualToValue={isSame}
        // The service does the matching.
        filter={null}
        onValueChange={(next: T[]) => {
          // One more than the filter takes: nothing changes, and the
          // page says why.
          if (full && next.length > chosen.length) {
            onFull?.();
            return;
          }
          onChange(next);
          setError(null);
        }}
        onOpenChange={(open, details) => {
          // Choosing an item leaves the list open, with what was typed,
          // so that the next one can be chosen from the same answer.
          if (!open && details.reason === "item-press") {
            details.cancel();
            return;
          }
          listChanged(open);
        }}
        onInputValueChange={(text, { reason }) => inputChanged(text, reason)}
      >
        {body}
      </Combobox.Root>
    );
  }

  const { value, onChange } = props;
  return (
    <Combobox.Root
      items={items}
      value={value}
      itemToStringLabel={itemLabel}
      isItemEqualToValue={isSame}
      // The service does the matching.
      filter={null}
      onValueChange={(next) => {
        onChange(next);
        typed("");
        setError(null);
      }}
      onOpenChange={listChanged}
      onInputValueChange={(text, { reason }) => inputChanged(text, reason)}
    >
      {body}
    </Combobox.Root>
  );
}
