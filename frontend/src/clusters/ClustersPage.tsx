// Clusters (the canvas's Clusters artboard): the groups of reports that
// describe the same activity, kept by hand, and beside the list the
// cluster shown. Addresses `clusters` and `clusters/{id}`; open to every
// role, everything that writes to operators.
//
// The two addresses are one component, so that the list stays as it is
// while its rows are opened. `clusters` leads on to the first cluster's
// address, as the artboard shows the first: a cluster that is shown is
// always the one its address names, so that a list read again never puts
// another cluster under what is being typed. The page reads `GET /clusters`
// once, when the tab is seen again and after each of its writes; it does
// not poll (design 8.6).
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Link, useNavigate, useParams } from "react-router";
import { createCluster, listClusters, type Cluster as Row } from "../api/client";
import { SaidNotice, SaidRefusal, saidOf, Sends, useMay, type Said } from "../campaigns/forms";
import { useOnce, type Once } from "../campaigns/once";
import { Button } from "../components/Button";
import { Loading, Page } from "../components/Page";
import { UnsavedWarning } from "../components/UnsavedWarning";
import type { Placed } from "../errors/place";
import { ReadNotice, ReadProblem, usePlaced } from "../errors/Reading";
import { useRead } from "../follow/useRead";
import { rowId } from "../report/address";
import { useReloadKept } from "../review/shared";
import { useShown, type Asked } from "../write/shown";
import { fieldsOf, useWriter, WriteBeside, WriteNotice } from "../write/write";
import { Cluster, NoCluster } from "./Cluster";
import styles from "./clusters.module.css";
import {
  checkName,
  clusterAddress,
  LIST_LIMIT,
  listNote,
  MAX_NAME,
  reportsCount,
  withRow,
} from "./words";

const CREATE = "create";

/** "Name of the new cluster": the form "New cluster" opens. It is made
    anew each time it opens. */
function NewForm({
  onClose,
  onCreated,
  once,
  tell,
  unsaved,
}: {
  onClose: () => void;
  onCreated: (row: Row, here: boolean) => void;
  once: Once;
  tell: (what: string, placed: Placed) => void;
  unsaved: (name: string, when: boolean) => void;
}) {
  const { may } = useMay();
  const [name, setName] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);
  const write = useWriter({ what: "The cluster was not created.", may, tell });
  // A request of this form that an earlier opening of it sent.
  const busy = write.busy || once.pending.has(CREATE);
  const typed = name.trim() !== "";
  useEffect(() => {
    unsaved(CREATE, typed);
    return () => unsaved(CREATE, false);
  }, [typed, unsaved]);

  function create(event: FormEvent) {
    event.preventDefault();
    // Enter submits also where the button is not shown: nothing is sent then.
    if (busy || !may) return;
    const checked = checkName(name);
    write.clear();
    if ("refusal" in checked) {
      setRefusal(checked.refusal);
      return;
    }
    setRefusal(null);
    const end = once.begin(CREATE);
    if (end === null) return;
    write.run(() => createCluster(checked.name).finally(end), {
      origin: { from: "form", fields: ["name"], needs: "operator" },
      done: onCreated,
    });
  }

  // Escape closes the form, as "Cancel" does.
  function keys(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    onClose();
  }

  const under = refusal ?? fieldsOf(write.problem)["name"] ?? null;
  return (
    <form className={styles.newForm} onSubmit={create} onKeyDown={keys} noValidate>
      {write.problem?.place === "notice" ? (
        <div className={styles.newNotice}>
          <WriteNotice problem={write.problem} />
        </div>
      ) : null}
      <label htmlFor="cl-new" className={styles.newLabel}>
        Name of the new cluster
        <input
          id="cl-new"
          type="text"
          className={styles.input}
          maxLength={MAX_NAME}
          // The form was asked for: what is typed next is its name.
          autoFocus
          value={name}
          readOnly={write.busy}
          aria-invalid={under !== null ? true : undefined}
          aria-describedby={under !== null ? "cl-new-error" : undefined}
          onChange={(event) => {
            // What is typed while the request is under way would not be
            // what was sent.
            if (write.busy) return;
            setName(event.target.value);
            setRefusal(null);
            write.clear();
          }}
        />
      </label>
      <Sends>
        <Button type="submit" variant="primary" aria-disabled={busy}>
          Create cluster
        </Button>
      </Sends>
      <Button onClick={onClose}>Cancel</Button>
      <WriteBeside problem={write.problem} />
      {under !== null ? (
        <div role="alert" id="cl-new-error" className={styles.newAlert}>
          {under}
        </div>
      ) : null}
    </form>
  );
}

export function ClustersPage() {
  const route = useParams();
  const navigate = useNavigate();
  const { may } = useMay();
  // A cluster's address: its number, or null when it is not one.
  const addressed = route["id"] !== undefined;
  const addressedId = addressed ? rowId(route["id"] ?? "") : null;

  // The requests for the list, counted: an answer says which it is.
  const asks = useRef(0);
  const list = useRead<Asked<Row[]>>((signal) => {
    const asked = ++asks.current;
    return listClusters({ limit: LIST_LIMIT }, signal).then((value) => ({ value, asked }));
  }, []);
  const reloadList = useReloadKept(list);
  // The list with what the page's writes answered since it was read.
  const { value: rows, amend: amendList } = useShown(list, asks, reloadList);

  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const once = useOnce();
  const newButton = useRef<HTMLButtonElement | null>(null);
  const tell = useCallback((what: string, placed: Placed) => setSaid(saidOf(what, placed)), []);

  // Text typed on the page that would be lost, by its place.
  const [unsavedText, setUnsavedText] = useState<readonly string[]>([]);
  const unsaved = useCallback((name: string, when: boolean) => {
    setUnsavedText((before) => {
      const without = before.filter((one) => one !== name);
      return when ? [...without, name] : without.length === before.length ? before : without;
    });
  }, []);
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  // The page was left: an answer that comes afterwards is not for the
  // page shown now, whose address and reads are its own.
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);
  // The cluster shown: the address's, or the first of the list, whose
  // address then takes the list's place. Not while text typed on the
  // page would be asked about.
  const firstId = rows?.[0]?.id ?? null;
  const shown = addressed ? addressedId : firstId;
  const onward =
    !addressed && firstId !== null && unsavedText.length === 0 ? clusterAddress(firstId) : null;
  useEffect(() => {
    if (onward !== null) void navigate(onward, { replace: true });
  }, [onward, navigate]);
  const shownNow = useRef(shown);
  // The cluster shown when the form was opened: the new cluster is
  // opened only while that one is still shown.
  const openedOn = useRef(shown);
  useEffect(() => {
    shownNow.current = shown;
  });

  const close = useCallback(() => {
    setOpen(false);
    newButton.current?.focus();
  }, []);
  // A cluster just made, to be opened once its form is gone: the name
  // typed in it is then no longer text that leaving would lose.
  const [made, setMade] = useState<number | null>(null);
  const typing = unsavedText.includes(CREATE);
  const opened = useRef<number | null>(null);
  useEffect(() => {
    if (made === null || opened.current === made || open || typing) return;
    opened.current = made;
    // From a list with no cluster in it, the new one takes its place.
    void navigate(clusterAddress(made), { replace: !addressed });
  }, [made, open, typing, addressed, navigate]);
  const created = useCallback(
    (row: Row, here: boolean) => {
      if (left.current) return;
      amendList((before) => withRow(before, row));
      reloadList();
      if (!here) return;
      close();
      if (shownNow.current === openedOn.current) setMade(row.id);
    },
    [amendList, reloadList, close],
  );

  const placed = usePlaced(list, { name: "Clusters" });
  if (placed?.place === "page") {
    return (
      <Page>
        <ReadProblem read={list} name="Clusters" />
      </Page>
    );
  }
  // Nothing read yet; under the key dialog the page has nothing to say.
  if (rows === undefined) return <Page>{placed?.place === "key" ? null : <Loading />}</Page>;

  return (
    <Page>
      <UnsavedWarning when={unsavedText.length > 0} />
      <ReadNotice read={list} />
      <SaidNotice said={said} />
      <div ref={setSlot} className={styles.slot} data-notices />

      <div className={styles.top}>
        <div className={styles.about}>
          <h1 className={styles.title}>Clusters</h1>
          <p className={styles.lead}>
            Groups of reports that describe the same activity, kept by hand. A report belongs to
            one cluster at most. Nothing is grouped automatically, and nothing is merged.
          </p>
        </div>
        {may ? (
          <Button
            ref={newButton}
            aria-expanded={open}
            onClick={() => {
              setSaid(null);
              openedOn.current = shownNow.current;
              setOpen((now) => !now);
            }}
          >
            New cluster
          </Button>
        ) : null}
      </div>
      <SaidRefusal said={said} />

      {open ? (
        <NewForm onClose={close} onCreated={created} once={once} tell={tell} unsaved={unsaved} />
      ) : null}

      <div className={styles.columns}>
        <nav aria-label="Clusters" className={styles.list}>
          {rows.map((row) => (
            <Link
              key={row.id}
              to={clusterAddress(row.id)}
              className={styles.row}
              aria-current={row.id === shown ? "true" : undefined}
            >
              <span className={styles.rowName}>{row.name}</span>
              <span className={styles.rowCount}>{reportsCount(row.reports)}</span>
            </Link>
          ))}
          <span className={styles.listNote}>{listNote(rows.length)}</span>
        </nav>

        {addressed && addressedId === null ? (
          <NoCluster text="No cluster has that number." />
        ) : shown !== null ? (
          <Cluster
            key={shown}
            id={shown}
            clusters={rows}
            slot={slot}
            unsaved={unsaved}
            amendList={amendList}
            reloadList={reloadList}
          />
        ) : (
          <section aria-label="Cluster" className={styles.cluster}>
            <p className={styles.none}>No cluster has been made yet.</p>
          </section>
        )}
      </div>
    </Page>
  );
}
