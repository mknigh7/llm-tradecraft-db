// The search filter chips and the picker each one opens (the canvas's
// SearchLedger and SearchResults artboards; design 7.3a for what each
// filter means). Reports and the page after a search both show this, with
// the filters of their address.
//
//   <SearchFilters filters={filters} change={changeFilters} release="20.1" />
//
// `change` is given a function of the filters as they are now, not the
// filters to set, so that two choices made at once both count (see
// app/address.ts).
//
// One picker is open at a time, under the chips. A chip that is set shows
// its value and has "✕", which takes the filter off without opening the
// picker. Escape in a picker closes its list first and the picker second,
// and the focus goes back to the chip.
import { useRef, useState } from "react";
import { listClusters, type Cluster } from "../api/client";
import { useRead, type Read } from "../follow/useRead";
import type { Filters } from "./address";
import styles from "./filters.module.css";
import { FilterPanel, type Change } from "./panels";
import { chipLabel, isSet, KINDS, without, type Kind } from "./words";

const join = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");

/** The clusters a picker offers and a chip names: the newest 200. */
const CLUSTER_LIMIT = 200;

export function SearchFilters({
  filters,
  change,
  release,
}: {
  filters: Filters;
  change: Change;
  /** The current ATT&CK release, when the page knows it. */
  release: string | null;
}) {
  const [open, setOpen] = useState<Kind | null>(null);
  const chips = useRef(new Map<Kind, HTMLButtonElement>());

  // The clusters, for the chosen one's name on its chip and for the
  // picker. Read only when either needs them.
  const clusters: Read<Cluster[]> = useRead(
    (signal) => listClusters({ limit: CLUSTER_LIMIT }, signal),
    [],
    { enabled: filters.cluster !== null || open === "cluster" },
  );
  const clusterName =
    clusters.data?.find((cluster) => cluster.id === filters.cluster)?.name ?? null;

  function close(kind: Kind) {
    // The chip that opened the picker gets the focus back.
    chips.current.get(kind)?.focus();
    setOpen(null);
  }

  return (
    <>
      <div role="group" aria-label="Search filters" className={styles.chips}>
        {KINDS.map((kind) => {
          const set = isSet(kind, filters);
          const label = chipLabel(kind, filters, clusterName);
          return (
            <span
              key={kind}
              className={join(styles.chip, open === kind && styles.chipOpen, set && styles.chipSet)}
            >
              <button
                type="button"
                ref={(element) => {
                  if (element) chips.current.set(kind, element);
                  else chips.current.delete(kind);
                }}
                className={styles.chipMain}
                aria-pressed={set}
                aria-expanded={open === kind}
                onClick={() => setOpen(open === kind ? null : kind)}
              >
                {label}
              </button>
              {set ? (
                <button
                  type="button"
                  className={styles.chipRemove}
                  aria-label={`Remove the filter ${label}`}
                  onClick={() => {
                    // "✕" goes with the filter: the chip keeps the focus.
                    chips.current.get(kind)?.focus();
                    if (open === kind) setOpen(null);
                    change((before) => without(kind, before));
                  }}
                >
                  ✕
                </button>
              ) : null}
            </span>
          );
        })}
      </div>
      {open !== null ? (
        <FilterPanel
          // A picker starts afresh when another chip opens it.
          key={open}
          kind={open}
          filters={filters}
          change={change}
          onClose={() => close(open)}
          release={release}
          clusters={clusters}
        />
      ) : null}
    </>
  );
}
