// The shell the three tabs of a report share (the canvas's ReportDetail,
// ReportText and ReportFigures artboards): the back link, the header with
// the report's state, the notice of its newest job, the notice of
// mappings to check, the tabs, the details panel and the "⋯" menu.
// Addresses `reports/{id}`, `reports/{id}/text`, `reports/{id}/figures`;
// open to every role.
//
// It reads `GET /reports/{id}` and follows it while `latest_job` is
// queued or running (design 8.6, "Following work"), `GET
// /reports/{id}/evidence` when the report has published evidence (the
// details panel and the notice of mappings to check need it on every
// tab), and `GET /attack/versions` for the current release. When the job
// it followed ends, the evidence is read again and `settled` counts up,
// for a tab that reads something of its own.
//
// What changes the report is opened from here: the campaigns dialog, "Edit
// report details", the two re-runs and "Delete this report?". A write is
// made with `useWrite` (write.tsx); its answer is put into what the page
// shows (`amend`, `amendEvidence`) and the page then reads again what the
// write changed (`reload`), unless that read is waiting to try again after
// a failure: the wait is kept.
//
// Everything on the page belongs to the report of the address: the page
// is made anew for another report (`key`), so nothing of the one before
// is shown, followed or asked for.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import {
  ApiError,
  getEnriched,
  getEvidence,
  getReport,
  listAttackVersions,
  listClusters,
  reportOriginal,
  type Cluster,
  type Evidence,
  type Report,
} from "../api/client";
import { saveBlob } from "../api/objectUrl";
import { useQuery, type ChangeQuery } from "../app/address";
import { useCan } from "../app/session";
import { Button } from "../components/Button";
import { ReportStateChip } from "../components/Chip";
import { formatQuality } from "../components/formats";
import { Menu, type MenuEntry } from "../components/Menu";
import { Loading, PageState } from "../components/Page";
import { UnsavedWarning } from "../components/UnsavedWarning";
import { passes, type Placed } from "../errors/place";
import { Beside, Notice, placeWrite, ReadNotice, ReadProblem } from "../errors/Reading";
import { jobMode, underWay } from "../follow/schedule";
import { useRead, type Read } from "../follow/useRead";
import {
  readOpen,
  resultsOf,
  rowId,
  tabAddress,
  writeOpen,
  type Open,
  type Tab,
} from "./address";
import { CampaignsDialog } from "./CampaignsDialog";
import { DeleteDialog } from "./DeleteDialog";
import { DetailsPanel } from "./DetailsPanel";
import { EditDialog } from "./EditDialog";
import { ExtractionDialog, MappingDialog } from "./RerunDialogs";
import styles from "./report.module.css";
import { withoutNumbers } from "./text";
import { checkNotice, jobNotice, linkLabel, metaLine, reportTitle } from "./words";

/** The dialogs of the page that change the report. */
export type Asked = "campaigns" | "edit" | "delete" | "extraction" | "mapping";

/** What a tab is given of its report. */
export type ReportView = {
  id: number;
  report: Report;
  /** The evidence of the active extraction; not read for a report without one. */
  evidence: Read<Evidence>;
  /** The current ATT&CK release, or null while it is not known. */
  current: string | null;
  /** What the address has open, and the way to change it. */
  open: Open;
  change: (update: (before: Open) => Open) => void;
  /** Counts the followed jobs that ended: a tab reads its own again when it changes. */
  settled: number;
  /** What a link inside the report carries on: where the report was opened from. */
  carried: unknown;
  /** Reads again now what one of the page's own writes changed: the
      report, its evidence, or both. A read that is waiting to try again
      after a failure keeps its wait. */
  reload: (what?: "report" | "evidence") => void;
  /** Puts a write's answer into the report shown, until it is read again. */
  amend: (change: (report: Report) => Report) => void;
  /** The same for the evidence. */
  amendEvidence: (change: (evidence: Evidence) => Evidence) => void;
  /** Opens one of the page's dialogs. `from` the menu, the focus goes
      back to the menu's button when it closes. */
  ask: (dialog: Asked, from?: "menu") => void;
  /** Says on the page what a write came to whose own place is gone. */
  tell: (what: string, placed: Placed) => void;
  /** Marks typed text as not saved, by the name of its form. */
  unsaved: (name: string, when: boolean) => void;
  /** To Reports, after the report was deleted. */
  leave: () => void;
  /** The page's query parameters and the way to change them, for what a
      tab keeps in the address beside `open` (the lines, the figure). One
      `useQuery` for the page: two would each build on their own. */
  params: URLSearchParams;
  changeParams: ChangeQuery;
  /** The reads of the tab in view (the text, the figures): one that
      fails for a passing reason under what it shows is said in the
      notice at the top of the page, with the shell's own. */
  also: (reads: readonly Read<unknown>[]) => void;
};

const View = createContext<ReportView | null>(null);

/** The report a tab is shown for. */
export function useReport(): ReportView {
  const view = useContext(View);
  if (view === null) throw new Error("useReport is used outside a report's shell");
  return view;
}

/** What a menu item's read came to: said under the header's buttons. */
type Said =
  | { kind: "busy" | "done"; text: string }
  | { kind: "refused"; text: string }
  | { kind: "notice"; head: string; text: string }
  | null;

const TABS: { tab: Tab; label: string }[] = [
  { tab: "evidence", label: "Behaviors" },
  { tab: "text", label: "Full text" },
  { tab: "figures", label: "Figures" },
];

function Shell({ id, tab, children }: { id: number; tab: Tab; children: ReactNode }) {
  const [params, changeQuery] = useQuery();
  const location = useLocation();
  const operator = useCan("operator");
  const carried = location.state as unknown;
  const results = resultsOf(carried);

  const open = useMemo(() => readOpen(params), [params]);
  const change = useCallback(
    (update: (before: Open) => Open) =>
      changeQuery((before) => writeOpen(update(readOpen(before)), before), { replace: true }),
    [changeQuery],
  );

  const report = useRead((signal) => getReport(id, signal), [id], {
    poll: (data) => jobMode(data.latest_job?.state),
  });
  // What a write answered, over the report it was read into: it holds
  // until the report is read again.
  const [amended, setAmended] = useState<{ base: Report; value: Report } | null>(null);
  const data = amended !== null && amended.base === report.data ? amended.value : report.data;
  const extraction = data?.active_extraction_id ?? null;
  // Read for the report, and read again for another extraction of it by
  // the effect below, so that a wait the read is in is kept.
  const evidenceRead = useRead((signal) => getEvidence(id, signal), [id], {
    enabled: extraction !== null,
  });
  const [amendedEvidence, setAmendedEvidence] = useState<{
    base: Evidence;
    value: Evidence;
  } | null>(null);
  const evidence = useMemo<Read<Evidence>>(
    () =>
      amendedEvidence !== null && amendedEvidence.base === evidenceRead.data
        ? { ...evidenceRead, data: amendedEvidence.value }
        : evidenceRead,
    [evidenceRead, amendedEvidence],
  );
  const releases = useRead((signal) => listAttackVersions(signal), []);
  const current = releases.data?.find((one) => one.is_current)?.version ?? null;
  const clusterId = data?.cluster?.id ?? null;
  // The clusters: for the number of reports of this one's, and for the
  // picker that changes it.
  const [picking, setPicking] = useState(false);
  const clusters = useRead((signal) => listClusters({ limit: 200 }, signal), [], {
    enabled: open.details && (clusterId !== null || picking),
  });

  // The reads as they stand, for what is called after an answer.
  const reads = useRef({ report, evidence: evidenceRead });
  useEffect(() => {
    reads.current = { report, evidence: evidenceRead };
  });
  const amend = useCallback((change: (report: Report) => Report) => {
    setAmended((before) => {
      const base = reads.current.report.data;
      if (base === undefined) return before;
      return { base, value: change(before !== null && before.base === base ? before.value : base) };
    });
  }, []);
  const amendEvidence = useCallback((change: (evidence: Evidence) => Evidence) => {
    setAmendedEvidence((before) => {
      const base = reads.current.evidence.data;
      if (base === undefined) return before;
      return { base, value: change(before !== null && before.base === base ? before.value : base) };
    });
  }, []);
  const reload = useCallback((what?: "report" | "evidence") => {
    const now = reads.current;
    // A read that waits to try again after a failure keeps its wait (the
    // service may have asked for it); its own next try reads what changed.
    if (what !== "evidence" && now.report.retryAt === null) now.report.reload();
    if (what !== "report" && now.evidence.retryAt === null) now.evidence.reload();
  }, []);

  // The job that was followed has ended: what it changed is read again
  // (design 8.6). The report's own answer is what said so.
  const [settled, setSettled] = useState(0);
  const followed = useRef(false);
  const job = data?.latest_job ?? null;
  const active = underWay(job?.state);
  // The evidence's read as it stands, for the effect below.
  const reading = useRef(evidenceRead);
  useEffect(() => {
    reading.current = evidenceRead;
  });
  useEffect(() => {
    if (followed.current && !active) {
      // A read that waits to try again after a failure keeps its wait (the
      // service may have asked for it); its own next try reads what changed.
      if (reading.current.retryAt === null) reading.current.reload();
      setSettled((count) => count + 1);
    }
    followed.current = active;
  }, [active, job?.id]);

  // Another extraction is the report's, whether or not its job was
  // followed here: its evidence is read, with the same care for a wait.
  const extracted = useRef(extraction);
  useEffect(() => {
    const before = extracted.current;
    extracted.current = extraction;
    if (before !== null && extraction !== null && before !== extraction) {
      if (reading.current.retryAt === null) reading.current.reload();
    }
  }, [extraction]);

  // "Copy enriched Markdown" and "Download original": one at a time, given
  // up when the page is left.
  const [said, setSaid] = useState<Said>(null);
  const action = useRef<AbortController | null>(null);
  useEffect(() => () => action.current?.abort(), []);

  function start(text: string): AbortSignal {
    action.current?.abort();
    const controller = new AbortController();
    action.current = controller;
    setSaid({ kind: "busy", text });
    return controller.signal;
  }

  function failed(problem: unknown, signal: AbortSignal, otherwise: string) {
    if (signal.aborted) return;
    if (problem instanceof ApiError) {
      const placed = placeWrite(problem, { from: "control", needs: "operator" });
      if (placed.place === "control") setSaid({ kind: "refused", text: placed.text });
      else if (placed.place === "notice")
        setSaid({ kind: "notice", head: placed.head, text: placed.text });
      else setSaid(null);
      return;
    }
    setSaid({ kind: "refused", text: otherwise });
  }

  async function copy() {
    const signal = start("Reading the enriched Markdown…");
    try {
      const text = await getEnriched(id, signal);
      if (signal.aborted) return;
      await navigator.clipboard.writeText(withoutNumbers(text.text));
      if (!signal.aborted) setSaid({ kind: "done", text: "Enriched Markdown copied." });
    } catch (problem) {
      failed(
        problem,
        signal,
        "The browser did not allow the copy. Choose “Copy enriched Markdown” again.",
      );
    }
  }

  async function download() {
    const signal = start("Reading the original file…");
    try {
      const { blob, filename } = await reportOriginal(id, signal);
      if (signal.aborted) return;
      saveBlob(blob, filename);
      setSaid({ kind: "done", text: `The original file was saved as ${filename}.` });
    } catch (problem) {
      failed(problem, signal, "The original file could not be saved.");
    }
  }

  // The dialogs that change the report, and where the focus goes back to.
  const [asked, setAsked] = useState<{ dialog: Asked; from: "menu" | null } | null>(null);
  const ask = (dialog: Asked, from?: "menu") => setAsked({ dialog, from: from ?? null });
  const menuButton = useRef<HTMLButtonElement | null>(null);

  // What a write came to after the place it was made from was closed.
  const tell = useCallback((what: string, placed: Placed) => {
    if (placed.place === "notice") setSaid({ kind: "notice", head: placed.head, text: placed.text });
    else if (placed.place === "control") setSaid({ kind: "refused", text: `${what} ${placed.text}` });
    else if (placed.place === "fields") {
      const said = [what, ...Object.values(placed.fields), placed.beside ?? ""];
      setSaid({ kind: "refused", text: said.filter((part) => part !== "").join(" ") });
    }
  }, []);

  // Forms with typed text that is not saved: asked about before the page is left.
  const [unsavedForms, setUnsavedForms] = useState<readonly string[]>([]);
  const unsaved = useCallback((name: string, when: boolean) => {
    setUnsavedForms((before) =>
      when
        ? before.includes(name)
          ? before
          : [...before, name]
        : before.filter((one) => one !== name),
    );
  }, []);

  // After the report was deleted. A page that was left goes nowhere.
  const navigate = useNavigate();
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const leave = useCallback(() => {
    if (here.current) void navigate("/reports", { replace: true });
  }, [navigate]);

  // The reads of the tab in view, for the notice at the top.
  const [tabReads, also] = useState<readonly Read<unknown>[]>([]);

  // The whole page: the report refused or gone, or failing before there
  // is anything to show.
  const stuck =
    report.error !== null &&
    report.error.code !== "unauthenticated" &&
    (!passes(report.error) || data === undefined);
  if (stuck || data === undefined) {
    return (
      <main className={styles.page}>
        {stuck ? (
          <ReadProblem read={report} subject={`Report ${id}`} name="this report" />
        ) : report.error?.code === "unauthenticated" || !report.loading ? null : (
          <Loading />
        )}
      </main>
    );
  }

  const view: ReportView = {
    id,
    report: data,
    evidence,
    current,
    open,
    change,
    settled,
    carried,
    reload,
    amend,
    amendEvidence,
    ask,
    tell,
    unsaved,
    leave,
    params,
    changeParams: changeQuery,
    also,
  };
  // A read that fails for a passing reason beside what is shown.
  // The evidence that failed with nothing to show says so in its own place.
  const failing = [
    report,
    evidence.data !== undefined ? evidence : null,
    releases,
    clusters,
    ...tabReads,
  ].find(
    (read) => read !== null && read.error !== null && passes(read.error),
  );
  const notice = jobNotice(data);
  const check =
    evidence.data !== undefined && !active ? checkNotice(evidence.data, current) : null;
  const meta = metaLine(data);
  const pdf = data.mime_type === "application/pdf";
  // A re-run is of what is published: the service takes one for a ready
  // report with evidence, and the dialogs speak of the behaviors shown.
  const rerunnable = data.state === "ready" && data.active_extraction_id !== null;
  const returnTo = asked?.from === "menu" ? menuButton : undefined;
  const close = () => setAsked(null);

  const items: MenuEntry[] = [
    { label: "Copy enriched Markdown", onSelect: () => void copy() },
    ...(operator
      ? [
          { label: "Edit metadata", onSelect: () => ask("edit", "menu") },
          {
            label: pdf ? "Download original PDF" : "Download original",
            onSelect: () => void download(),
          },
          { label: "Jobs for this report", to: `/jobs?report=${id}` },
          ...(rerunnable
            ? [
                { label: "Re-run technique mapping", onSelect: () => ask("mapping", "menu") },
                { label: "Re-run extraction", onSelect: () => ask("extraction", "menu") },
              ]
            : []),
          { label: "Delete report", onSelect: () => ask("delete", "menu"), danger: true },
        ]
      : []),
  ];

  return (
    <View.Provider value={view}>
      <main
        className={
          tab === "evidence"
            ? styles.page
            : tab === "text"
              ? `${styles.page} ${styles.wide} ${styles.tall}`
              : `${styles.page} ${styles.wide}`
        }
      >
        <Link to={results ?? "/reports"} className={styles.back}>
          {results !== null ? "← Back to results" : "← Reports"}
        </Link>

        <UnsavedWarning when={unsavedForms.length > 0} />
        {failing ? <ReadNotice read={failing} beside={failing !== report && failing !== evidence} /> : null}
        {said?.kind === "notice" ? <Notice head={said.head} text={said.text} /> : null}

        <div className={styles.header}>
          <h1 className={styles.title}>{reportTitle(data)}</h1>
          {meta !== "" ? <p className={styles.meta}>{meta}</p> : null}
          <div className={styles.headRow}>
            <ReportStateChip state={data.state} className={styles.state} />
            {data.quality !== null ? (
              <span className={styles.quality}>quality {formatQuality(data.quality)}</span>
            ) : null}
            <span className={styles.grow} />
            <Button
              aria-expanded={open.details}
              onClick={() => change((before) => ({ ...before, behavior: null, details: true }))}
              data-opens="details"
            >
              Report details
            </Button>
            {operator ? (
              <Button variant="primary" className={styles.link} onClick={() => ask("campaigns")}>
                {linkLabel(data.campaigns.length)}
              </Button>
            ) : null}
            <Menu label="More actions" items={items} buttonRef={menuButton} />
          </div>
          {said !== null && said.kind !== "notice" ? (
            <div className={styles.said}>
              {said.kind === "refused" ? (
                <Beside>{said.text}</Beside>
              ) : (
                <span role="status" className={styles.saidText}>
                  {said.text}
                </span>
              )}
            </div>
          ) : null}
        </div>

        {notice !== null ? (
          <div role="status" className={`${styles.job} ${styles[notice.look]}`}>
            <span className={styles.jobText}>
              {notice.text}
              {notice.error !== null ? <span className={styles.jobError}> {notice.error}</span> : null}
            </span>
            {operator ? (
              <Link to={`/jobs?job=${notice.jobId}`} className={styles.jobLink}>
                Open the job
              </Link>
            ) : null}
          </div>
        ) : null}
        {check !== null ? (
          <div role="status" className={styles.check}>
            <span className={styles.checkText}>{check.text}</span>
            <Link
              to={`${tabAddress(id, "evidence")}?show=check`}
              replace={tab === "evidence"}
              state={carried}
              className={styles.checkShow}
            >
              {check.show}
            </Link>
            {operator && rerunnable ? (
              <button type="button" className={styles.checkRerun} onClick={() => ask("mapping")}>
                Re-run technique mapping
              </button>
            ) : null}
          </div>
        ) : null}

        <nav aria-label="Report sections" className={styles.tabs}>
          {TABS.map((entry) => {
            const count =
              entry.tab === "evidence"
                ? data.summary?.behaviors
                : entry.tab === "figures"
                  ? data.summary?.figures
                  : undefined;
            return (
              <Link
                key={entry.tab}
                to={tabAddress(id, entry.tab)}
                state={carried}
                className={entry.tab === tab ? `${styles.tab} ${styles.currentTab}` : styles.tab}
                aria-current={entry.tab === tab ? "page" : undefined}
              >
                {entry.label}
                {count !== undefined ? (
                  <>
                    {" "}
                    <span className={styles.tabCount}>{count}</span>
                  </>
                ) : null}
              </Link>
            );
          })}
        </nav>

        {children}
      </main>
      <DetailsPanel
        view={view}
        clusters={clusters as Read<Cluster[]>}
        operator={operator}
        rerunnable={rerunnable}
        onPicking={setPicking}
      />
      <CampaignsDialog open={asked?.dialog === "campaigns"} onClose={close} returnTo={returnTo} />
      <EditDialog open={asked?.dialog === "edit"} onClose={close} returnTo={returnTo} />
      <MappingDialog open={asked?.dialog === "mapping"} onClose={close} returnTo={returnTo} />
      <ExtractionDialog open={asked?.dialog === "extraction"} onClose={close} returnTo={returnTo} />
      <DeleteDialog open={asked?.dialog === "delete"} onClose={close} returnTo={returnTo} />
    </View.Provider>
  );
}

/** A report's page: the shell around the content of one of its three
    tabs. The shell is made anew for another report, and stays as it is
    from one tab of a report to the next. */
export function ReportShell({ tab, children }: { tab: Tab; children: ReactNode }) {
  const text = useParams()["id"] ?? "";
  const id = rowId(text);
  if (id === null) {
    // A number the route takes and no report can have.
    return (
      <main className={styles.page}>
        <PageState
          head={`Report ${text} was not found`}
          text="No report has that number."
          action={{ label: "All reports", to: "/reports" }}
        />
      </main>
    );
  }
  return (
    <Shell key={id} id={id} tab={tab}>
      {children}
    </Shell>
  );
}

/** Reads a tab's `read` again when a job of the report has ended
    (`settled` of `useReport()` counted up). A read that waits to try
    again after a failure keeps its wait, which the service may have asked
    for; its own next try reads what changed. */
export function useSettled(read: Read<unknown>, settled: number): void {
  const now = useRef(read);
  useEffect(() => {
    now.current = read;
  });
  const seen = useRef(settled);
  useEffect(() => {
    if (seen.current === settled) return;
    seen.current = settled;
    if (now.current.retryAt === null) now.current.reload();
  }, [settled]);
}
