// The ten pickers of the search filters (the canvas's SearchLedger
// artboard; design 8.5a has the endpoints they read). One
// panel, whose body depends on the filter:
//
//   platform   several values of `GET /search/values`
//   technique  several, found with `GET /techniques?q=`
//   published  a start and an end date
//   actor      several: the newest of `GET /entities?kind=actor`, and
//              those found by name or alias
//   tool       the same over tools and malware, which the filter takes
//              as one
//   publisher  one value of `GET /search/values`
//   tag        several: the tags in use, and those of one key
//   cluster    one of `GET /clusters`
//   quality    one of five steps
//   verified   with or without
//
// A filter of several values takes 20 at most (design 7.3a).
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  findTechniques,
  listEntities,
  listTags,
  searchValues,
  type Cluster,
  type EntityKind,
  type EntityListed,
  type Technique,
} from "../api/client";
import { useSession } from "../app/session";
import { Picker } from "../components/Picker";
import { retrySentence } from "../errors/place";
import { useCountdown, useRead, type Read } from "../follow/useRead";
import {
  MAX_VALUES,
  techniqueId,
  writeTag,
  type Filters,
  type TagFilter,
} from "./address";
import styles from "./filters.module.css";
import {
  END_BEFORE_START,
  entityLabel,
  FULL,
  limitLine,
  note,
  QUALITY_STEPS,
  qualityLabel,
  tagLabel,
  tagOptions,
  techniqueLabel,
  TITLES,
  VERIFIED,
  without,
  type Kind,
} from "./words";

/** How many of the newest are listed before anything is searched for. */
const NEWEST = 20;
/** How many a search lists. */
const FOUND = 50;
/** How many tags are read to list those in use, and those of one key. */
const NEWEST_TAGS = 50;
const TAGS_OF_KEY = 200;

const join = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Changes the filters, from what they are now: a change is given the
    latest filters, whatever the panel was last drawn with. */
export type Change = (update: (before: Filters) => Filters) => void;

type Body = {
  filters: Filters;
  change: Change;
  /** Says why a choice was not taken, or takes the line away. */
  refuse: (why: string | null) => void;
};

/** One value of a filter: pressed when chosen. */
function Value({
  label,
  on,
  over = false,
  onPress,
}: {
  label: string;
  on: boolean;
  /** Not chosen, in a filter that holds all it takes. */
  over?: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      className={join(styles.value, on && styles.valueOn, over && styles.valueOver)}
      aria-pressed={on}
      onClick={onPress}
    >
      {label}
    </button>
  );
}

/** What a list says while it is read, or when it could not be. */
function ListState({ read, what }: { read: Read<unknown>; what: string }) {
  const seconds = useCountdown(read.retryAt);
  const { key } = useSession();
  // Without a key nothing is asked: the key dialog is the way on.
  if (key === null) {
    return read.data === undefined ? (
      <div role="alert" className={styles.refusal}>
        {`The ${what} cannot be read without a key.`}
      </div>
    ) : null;
  }
  if (read.error !== null && read.error.code !== "unauthenticated") {
    return (
      <div role="alert" className={styles.refusal}>
        {`The ${what} could not be read. ${retrySentence(read.busy ? "now" : seconds)}`.trim()}
      </div>
    );
  }
  if (read.data === undefined && read.loading) {
    return (
      <p role="status" className={styles.wait}>
        Loading…
      </p>
    );
  }
  return null;
}

function LimitLine({ chosen }: { chosen: number }) {
  const line = limitLine(chosen);
  return <div className={join(styles.limit, line.full && styles.limitFull)}>{line.text}</div>;
}

/** A filter of several values, as a list and what makes two values one. */
type Several<T> = {
  get: (filters: Filters) => readonly T[];
  set: (filters: Filters, values: T[]) => Filters;
  key: (value: T) => string;
};

const names = (field: "platforms" | "actors" | "tools"): Several<string> => ({
  get: (filters) => filters[field],
  set: (filters, values) => ({ ...filters, [field]: values }),
  // The service compares names without regard to case.
  key: (value) => value.toLowerCase(),
});
const PLATFORMS = names("platforms");
const ACTOR_NAMES = names("actors");
const TOOL_NAMES = names("tools");
const TAGS: Several<TagFilter> = {
  get: (filters) => filters.tags,
  set: (filters, tags) => ({ ...filters, tags }),
  key: writeTag,
};
const TECHNIQUES: Several<string> = {
  get: (filters) => filters.techniques,
  set: (filters, techniques) => ({ ...filters, techniques }),
  key: (id) => id,
};

/** Takes `gone` off a filter of several and adds `added`, against the
    filters as they are now. One more than the filter takes is refused. */
function alter<T>(
  { change, refuse }: Body,
  list: Several<T>,
  added: readonly T[],
  gone: readonly T[] = [],
) {
  change((before) => {
    const leave = new Set(gone.map(list.key));
    const kept = list.get(before).filter((value) => !leave.has(list.key(value)));
    const have = new Set(kept.map(list.key));
    const more = added.filter((value) => !have.has(list.key(value)));
    if (kept.length + more.length > MAX_VALUES) {
      refuse(FULL);
      return before;
    }
    refuse(null);
    return list.set(before, [...kept, ...more]);
  });
}

/** Presses a value of a filter of several: on if it was off, off if on. */
function toggle<T>(body: Body, list: Several<T>, value: T) {
  body.change((before) => {
    const key = list.key(value);
    const now = list.get(before);
    if (now.some((other) => list.key(other) === key)) {
      body.refuse(null);
      return list.set(before, now.filter((other) => list.key(other) !== key));
    }
    if (now.length >= MAX_VALUES) {
      body.refuse(FULL);
      return before;
    }
    body.refuse(null);
    return list.set(before, [...now, value]);
  });
}

/** What a picker of several was given and what it gives back, as what
    was added and what was taken off. */
function differ<T>(list: Several<T>, was: readonly T[], next: readonly T[]) {
  const before = new Set(was.map(list.key));
  const after = new Set(next.map(list.key));
  return {
    added: next.filter((value) => !before.has(list.key(value))),
    gone: was.filter((value) => !after.has(list.key(value))),
  };
}

/** The values of a filter of several: the ones listed and, after them,
    any chosen one that is not listed. */
function Values<T>({
  body,
  list,
  listed,
  label,
}: {
  body: Body;
  list: Several<T>;
  listed: readonly T[];
  label: (value: T) => string;
}) {
  const chosen = list.get(body.filters);
  const shown = new Set(listed.map(list.key));
  const taken = new Set(chosen.map(list.key));
  const extra = chosen.filter((value) => !shown.has(list.key(value)));
  const full = chosen.length >= MAX_VALUES;
  return (
    <>
      {[...listed, ...extra].map((value) => {
        const on = taken.has(list.key(value));
        return (
          <Value
            key={list.key(value)}
            label={label(value)}
            on={on}
            over={!on && full}
            onPress={() => toggle(body, list, value)}
          />
        );
      })}
    </>
  );
}

/** The values of a filter that takes one. Pressing the chosen one takes
    it off. */
function OneOf<T>({
  options,
  onPress,
}: {
  options: readonly { value: T; label: string; key: string; on: boolean }[];
  onPress: (value: T) => void;
}) {
  return (
    <>
      {options.map((option) => (
        <Value
          key={option.key}
          label={option.label}
          on={option.on}
          onPress={() => onPress(option.value)}
        />
      ))}
    </>
  );
}

type Parts = {
  /** Between the note and the values: fields, the limit line. */
  top?: ReactNode;
  /** Above the values: that their list is being read, or could not be. */
  state?: ReactNode;
  /** The values. */
  values?: ReactNode;
};

function platformParts(body: Body, values: Read<{ platforms: string[] }>): Parts {
  return {
    top: <LimitLine chosen={body.filters.platforms.length} />,
    state: <ListState read={values} what="platforms" />,
    values: (
      <Values
        body={body}
        list={PLATFORMS}
        listed={values.data?.platforms ?? []}
        label={(name) => name}
      />
    ),
  };
}

function publisherParts(
  { filters, change }: Body,
  values: Read<{ publishers: string[] }>,
): Parts {
  const listed = values.data?.publishers ?? [];
  const chosen = filters.publisher;
  const all =
    chosen !== "" && !listed.some((name) => same(name, chosen)) ? [...listed, chosen] : listed;
  return {
    state: <ListState read={values} what="publishers" />,
    values: (
      <OneOf
        options={all.map((name) => ({
          value: name,
          label: name,
          key: name.toLowerCase(),
          on: chosen !== "" && same(name, chosen),
        }))}
        onPress={(name) =>
          change((before) => ({ ...before, publisher: same(before.publisher, name) ? "" : name }))
        }
      />
    ),
  };
}

function clusterParts({ filters, change }: Body, clusters: Read<Cluster[]>): Parts {
  const listed = (clusters.data ?? []).map((cluster) => ({ id: cluster.id, name: cluster.name }));
  const chosen = filters.cluster;
  // A cluster of the address that is not among those read keeps its
  // button, under its number.
  const all =
    chosen !== null && clusters.data !== undefined && !listed.some((one) => one.id === chosen)
      ? [...listed, { id: chosen, name: `Cluster ${chosen}` }]
      : listed;
  return {
    state: <ListState read={clusters} what="clusters" />,
    values: (
      <OneOf
        options={all.map((one) => ({
          value: one.id,
          label: one.name,
          key: String(one.id),
          on: one.id === chosen,
        }))}
        onPress={(id) =>
          change((before) => ({ ...before, cluster: before.cluster === id ? null : id }))
        }
      />
    ),
  };
}

function qualityParts({ filters, change }: Body): Parts {
  const chosen = filters.quality;
  const steps =
    chosen !== null && !QUALITY_STEPS.includes(chosen) ? [...QUALITY_STEPS, chosen] : QUALITY_STEPS;
  return {
    values: (
      <OneOf
        options={steps.map((step) => ({
          value: step,
          label: qualityLabel(step),
          key: String(step),
          on: step === chosen,
        }))}
        onPress={(step) =>
          change((before) => ({ ...before, quality: before.quality === step ? null : step }))
        }
      />
    ),
  };
}

function verifiedParts({ filters, change }: Body): Parts {
  return {
    values: (
      <OneOf
        options={[
          { value: true, label: VERIFIED.with, key: "with", on: filters.verified === true },
          { value: false, label: VERIFIED.without, key: "without", on: filters.verified === false },
        ]}
        onPress={(value) =>
          change((before) => ({ ...before, verified: before.verified === value ? null : value }))
        }
      />
    ),
  };
}

/** The Published picker: two dates and "Apply". */
function Dates({ filters, change, refuse }: Body) {
  const [from, setFrom] = useState(filters.from);
  const [to, setTo] = useState(filters.to);
  // The fields follow the filter when it changes from outside them
  // ("Clear this filter", the chip's "✕").
  const [seen, setSeen] = useState({ from: filters.from, to: filters.to });
  if (seen.from !== filters.from || seen.to !== filters.to) {
    setSeen({ from: filters.from, to: filters.to });
    setFrom(filters.from);
    setTo(filters.to);
  }
  return (
    <form
      className={styles.row}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (from !== "" && to !== "" && to < from) {
          refuse(END_BEFORE_START);
          return;
        }
        refuse(null);
        change((before) => ({ ...before, from, to }));
      }}
    >
      <label className={styles.date}>
        From
        <input
          type="date"
          className={styles.dateInput}
          value={from}
          onChange={(event) => setFrom(event.target.value)}
        />
      </label>
      <label className={styles.date}>
        To
        <input
          type="date"
          className={styles.dateInput}
          value={to}
          onChange={(event) => setTo(event.target.value)}
        />
      </label>
      <button type="submit" className={styles.apply}>
        Apply
      </button>
    </form>
  );
}

type Named = Pick<EntityListed, "name" | "matched_alias">;

/** Entities of several kinds as one list, newest first. */
async function entitiesOf(
  kinds: readonly EntityKind[],
  q: string | undefined,
  limit: number,
  signal: AbortSignal,
): Promise<EntityListed[]> {
  const lists = await Promise.all(
    kinds.map((kind) => listEntities(q === undefined ? { kind, limit } : { kind, q, limit }, signal)),
  );
  return lists
    .flat()
    .sort((a, b) => b.id - a.id)
    .slice(0, limit);
}

const ACTORS: readonly EntityKind[] = ["actor"];
// Tools and malware are one list, as the filter takes both.
const TOOLS: readonly EntityKind[] = ["tool", "malware"];

type Listed = Pick<Technique, "attack_id" | "name" | "parent" | "deprecated" | "revoked">;

/** A chosen technique the page knows only by its ID. */
function bare(id: string): Listed {
  return { attack_id: id, name: "", parent: null, deprecated: false, revoked: false };
}

/** The filter's picker: its heading, "Clear this filter", "Close", the
    note, and the body of its kind. */
export function FilterPanel({
  kind,
  filters,
  change,
  onClose,
  release,
  clusters,
}: {
  kind: Kind;
  filters: Filters;
  change: Change;
  onClose: () => void;
  release: string | null;
  clusters: Read<Cluster[]>;
}) {
  const [refusal, setRefusal] = useState<string | null>(null);
  const section = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // Whether the find field's list is open, and whether it was when a key
  // went down: Escape closes the list first and the picker second.
  const list = useRef(false);
  const listWas = useRef(false);

  // The picker takes the focus when it opens: its find field when it has
  // one, the panel otherwise.
  useEffect(() => {
    (input.current ?? section.current)?.focus();
  }, []);

  const body: Body = { filters, change, refuse: setRefusal };
  function onList(open: boolean) {
    list.current = open;
  }

  const fromValues = kind === "platform" || kind === "publisher";
  const values = useRead((signal) => searchValues(signal), [], { enabled: fromValues });
  const newestActors = useRead((signal) => entitiesOf(ACTORS, undefined, NEWEST, signal), [], {
    enabled: kind === "actor",
  });
  const newestTools = useRead((signal) => entitiesOf(TOOLS, undefined, NEWEST, signal), [], {
    enabled: kind === "tool",
  });
  const newestTags = useRead((signal) => listTags({ limit: NEWEST_TAGS }, signal), [], {
    enabled: kind === "tag",
  });
  const [typed, setTyped] = useState("");
  // The techniques seen in this picker, for the names of the chosen ones.
  const [known, setKnown] = useState<ReadonlyMap<string, Listed>>(new Map());

  /** The find field of a filter of several, with the line beside it and
      the limit line under it. */
  function find<T, V>(given: {
    label: string;
    what: string;
    list: Several<V>;
    source: (query: string, signal: AbortSignal) => Promise<T[]>;
    /** What is chosen, as the picker's items. */
    items: T[];
    /** A picker's item as the filter's value. */
    value: (item: T) => V | null;
    itemKey: (item: T) => string;
    itemLabel: (item: T) => string;
    idle: string;
    found: (typed: string) => string;
  }): ReactNode {
    const was = given.list.get(filters);
    return (
      <>
        <div className={styles.row}>
          <Picker<T>
            multiple
            className={styles.find}
            inputRef={input}
            onListChange={onList}
            label={given.label}
            what={given.what}
            source={given.source}
            value={given.items}
            onChange={(next) => {
              const chosen = next
                .map(given.value)
                .filter((value): value is NonNullable<typeof value> => value !== null);
              const { added, gone } = differ(given.list, was, chosen as V[]);
              alter(body, given.list, added, gone);
            }}
            max={MAX_VALUES}
            onFull={() => setRefusal(FULL)}
            itemKey={given.itemKey}
            itemLabel={given.itemLabel}
            onTyped={setTyped}
          />
          <span className={styles.count}>{typed !== "" ? given.found(typed) : given.idle}</span>
        </div>
        <LimitLine chosen={was.length} />
      </>
    );
  }

  const NEWEST_LISTED = "The newest are listed. Find one that is not here by searching.";
  const foundFor = (text: string) => `Found for "${text}"; what is chosen stays listed.`;

  let parts: Parts;
  switch (kind) {
    case "platform":
      parts = platformParts(body, values);
      break;
    case "publisher":
      parts = publisherParts(body, values);
      break;
    case "cluster":
      parts = clusterParts(body, clusters);
      break;
    case "quality":
      parts = qualityParts(body);
      break;
    case "verified":
      parts = verifiedParts(body);
      break;
    case "published":
      parts = { top: <Dates {...body} /> };
      break;
    case "actor":
    case "tool": {
      const actor = kind === "actor";
      const names = actor ? ACTOR_NAMES : TOOL_NAMES;
      const kinds = actor ? ACTORS : TOOLS;
      const newest = actor ? newestActors : newestTools;
      const what = actor ? "actors" : "tools";
      parts = {
        top: find<Named, string>({
          label: actor
            ? "Find an actor by name or alias"
            : "Find a tool or malware by name or alias",
          what,
          list: names,
          source: (query, signal) => entitiesOf(kinds, query, FOUND, signal),
          items: names.get(filters).map((name) => ({ name, matched_alias: null })),
          value: (item) => item.name,
          itemKey: (item) => item.name.toLowerCase(),
          itemLabel: entityLabel,
          idle: NEWEST_LISTED,
          found: foundFor,
        }),
        state: <ListState read={newest} what={what} />,
        values: (
          <Values
            body={body}
            list={names}
            listed={(newest.data ?? []).map((entity) => entity.name)}
            label={(name) => name}
          />
        ),
      };
      break;
    }
    case "tag":
      parts = {
        top: find<TagFilter, TagFilter>({
          label: "Show the tags of one key (the whole key)",
          what: "tags",
          list: TAGS,
          // A key is lower-case; the service matches the whole key.
          source: async (query, signal) =>
            tagOptions(await listTags({ key: query.toLowerCase(), limit: TAGS_OF_KEY }, signal)),
          items: [...filters.tags],
          value: (item) => item,
          itemKey: writeTag,
          itemLabel: tagLabel,
          idle: NEWEST_LISTED,
          found: foundFor,
        }),
        state: <ListState read={newestTags} what="tags" />,
        values: (
          <Values
            body={body}
            list={TAGS}
            listed={tagOptions(newestTags.data ?? [])}
            label={tagLabel}
          />
        ),
      };
      break;
    case "technique": {
      const item = (id: string) => known.get(id) ?? bare(id);
      const label = (technique: Listed) => techniqueLabel(technique, release).trim();
      parts = {
        top: find<Listed, string>({
          label: "Find a technique by ID or name",
          what: "techniques",
          list: TECHNIQUES,
          source: async (query, signal) => {
            const found = await findTechniques(query, signal, FOUND);
            setKnown((before) => {
              const next = new Map(before);
              for (const technique of found) next.set(technique.attack_id, technique);
              return next;
            });
            return found;
          },
          items: filters.techniques.map(item),
          value: (technique) => techniqueId(technique.attack_id),
          itemKey: (technique) => technique.attack_id,
          itemLabel: label,
          idle: "Search to list techniques. What is chosen is shown.",
          found: (text) =>
            `Found for "${text}", in the order of their IDs; what is chosen stays listed.`,
        }),
        // Nothing is listed before a search but what is chosen.
        values: (
          <Values body={body} list={TECHNIQUES} listed={[]} label={(id) => label(item(id))} />
        ),
      };
      break;
    }
  }

  return (
    <section
      ref={section}
      tabIndex={-1}
      aria-label={TITLES[kind]}
      className={styles.panel}
      onKeyDownCapture={() => {
        listWas.current = list.current;
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || listWas.current) return;
        event.stopPropagation();
        onClose();
      }}
    >
      <div className={styles.head}>
        <h2 className={styles.title}>{TITLES[kind]}</h2>
        <button
          type="button"
          className={styles.clear}
          onClick={() => {
            setRefusal(null);
            change((before) => without(kind, before));
          }}
        >
          Clear this filter
        </button>
        <button type="button" className={styles.close} onClick={onClose}>
          Close
        </button>
      </div>
      <p className={styles.note}>{note(kind, release)}</p>
      {parts.top}
      {refusal !== null ? (
        <div role="alert" className={styles.refusal}>
          {refusal}
        </div>
      ) : null}
      {parts.state}
      <div role="group" aria-label={TITLES[kind]} className={styles.values}>
        {parts.values}
      </div>
    </section>
  );
}
