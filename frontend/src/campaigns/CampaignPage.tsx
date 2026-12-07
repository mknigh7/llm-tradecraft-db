// A campaign's page (the canvas's Campaign artboard): its name, period,
// objective and status; the reports linked to it and, under each, the
// behaviors chosen for emulation; and the versions of its brief. Address
// `campaigns/{id}`; open to every role, everything that writes to
// operators.
//
// The page reads `GET /campaigns/{id}` and follows it every 5 seconds
// while `latest_draft_job` is queued or running (design 8.6); when that
// job has ended it reads `GET /campaigns/{id}/briefs` again. It is made
// anew for each campaign, so nothing of one campaign is shown, followed
// or written to under another.
//
// What a write answers is put into the campaign shown (`amend`) and the
// campaign is read again, unless that read waits to try again after a
// failure. A refusal that says the page is out of date (a conflict that
// names no field, something not found) is recorded as it arrives
// (`refused`): what sends is withdrawn until the campaign, asked for
// after it, has answered.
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
import { useParams } from "react-router";
import { getCampaign, listCampaignBriefs, type CampaignDetail } from "../api/client";
import { useCan } from "../app/session";
import { Button } from "../components/Button";
import { CampaignStatusChip } from "../components/Chip";
import { formatCount } from "../components/formats";
import { Loading, Page, PageState } from "../components/Page";
import { BackLink } from "../components/parts";
import { UnsavedWarning } from "../components/UnsavedWarning";
import type { Placed } from "../errors/place";
import { ReadNotice, ReadProblem, usePlaced } from "../errors/Reading";
import { jobMode, underWay } from "../follow/schedule";
import { useRead } from "../follow/useRead";
import { rowId } from "../report/address";
import { useReloadKept } from "../review/shared";
import { useShown, type Asked } from "../write/shown";
import { Briefs } from "./Briefs";
import styles from "./campaign.module.css";
import { DraftDialog } from "./DraftDialog";
import { EditDialog } from "./EditDialog";
import { SaidNotice, SaidRefusal, saidOf, type Said } from "./forms";
import { Linked } from "./Linked";
import {
  LinkBehaviorsDialog,
  LinkReportDialog,
  ReplaceDialog,
  UnlinkReportDialog,
} from "./LinkDialogs";
import { useOnce, type Once } from "./once";
import { draftRow, linkCounts, nextVersion, periodOf, type Mine } from "./words";

const ALL = { label: "All campaigns", to: "/campaigns" };

/** Which dialog is open, and on what. */
export type Open =
  | { kind: "edit" }
  | { kind: "draft" }
  | { kind: "report" }
  | { kind: "behaviors"; reportId: number }
  | { kind: "replace"; reportId: number; behaviorId: number }
  | { kind: "unlink"; reportId: number }
  | null;

export type CampaignContext = {
  id: number;
  /** The campaign as the page shows it: the service's answer with what
      the page's writes answered since. */
  campaign: CampaignDetail;
  /** Whether the key in use may change the campaign. */
  may: boolean;
  amend: (change: (campaign: CampaignDetail) => CampaignDetail) => void;
  /** Reads the campaign again, unless its read waits to try again. */
  reload: () => void;
  /** Makes a write, and records a refusal that says the page is out of date. */
  guard: <T>(send: () => Promise<T>) => Promise<T>;
  /** The service said the page is out of date, and the campaign has not
      been read again since: nothing more is sent. */
  withdrawn: boolean;
  once: Once;
  /** A failure whose place is gone: it is said on the page. */
  tell: (what: string, placed: Placed) => void;
  unsaved: (name: string, when: boolean) => void;
  /** A draft this page started. */
  started: (mine: Mine) => void;
  /** Opens a dialog; null closes the one that is open. */
  ask: (open: Open) => void;
  /** Names a control, for the focus to be given to it. */
  mark: (name: string) => (element: HTMLElement | null) => void;
  /** Gives the focus to the first of these controls that is on the page;
      with a dialog open, when it has closed. */
  focus: (...names: string[]) => void;
};

const Context = createContext<CampaignContext | null>(null);

export function useCampaign(): CampaignContext {
  const context = useContext(Context);
  if (context === null) throw new Error("useCampaign is used outside a campaign's page");
  return context;
}

function Campaign({ id }: { id: number }) {
  const may = useCan("operator");
  // The requests for the campaign, counted: an answer says which it is.
  const asks = useRef(0);
  const read = useRead<Asked<CampaignDetail>>(
    (signal) => {
      const asked = ++asks.current;
      return getCampaign(id, signal).then((value) => ({ value, asked }));
    },
    [id],
    { poll: (data) => jobMode(data.value.latest_draft_job?.state) },
  );
  const briefs = useRead((signal) => listCampaignBriefs(id, signal), [id]);
  const reload = useReloadKept(read);
  const reloadBriefs = useReloadKept(briefs);

  // The campaign with what the page's writes answered since it was read,
  // and a refusal that says the page is out of date (write/shown.ts). Any
  // conflict reads the campaign again.
  const {
    value: campaign,
    amend,
    guard,
    withdrawn,
  } = useShown(read, asks, reload, { conflictReads: true });

  // The drafting job that was followed has ended: the versions are read
  // again (design 8.6). The campaign's own answer is what said so.
  const job = campaign?.latest_draft_job ?? null;
  const active = underWay(job?.state);
  const followed = useRef(false);
  useEffect(() => {
    if (followed.current && !active) reloadBriefs();
    followed.current = active;
  }, [active, job?.id, reloadBriefs]);

  const [open, setOpen] = useState<Open>(null);
  const [said, setSaid] = useState<Said | null>(null);
  const [saved, setSaved] = useState(false);
  const [mine, setMine] = useState<Mine | null>(null);
  const [onlySuperseded, setOnlySuperseded] = useState(false);
  const [unsavedForms, setUnsavedForms] = useState<readonly string[]>([]);
  const once = useOnce();

  const tell = useCallback((what: string, placed: Placed) => setSaid(saidOf(what, placed)), []);
  const unsaved = useCallback((name: string, when: boolean) => {
    setUnsavedForms((before) => {
      const without = before.filter((one) => one !== name);
      return when ? [...without, name] : without.length === before.length ? before : without;
    });
  }, []);

  // The controls the focus can be given to, by name.
  const controls = useRef(new Map<string, HTMLElement>());
  const back = useRef<HTMLElement | null>(null);
  const mark = useCallback(
    (name: string) => (element: HTMLElement | null) => {
      if (element) controls.current.set(name, element);
      else controls.current.delete(name);
    },
    [],
  );
  const dialogOpen = useRef(false);
  useEffect(() => {
    dialogOpen.current = open !== null;
  });
  const focus = useCallback((...names: string[]) => {
    for (const name of names) {
      const element = controls.current.get(name);
      if (element === undefined) continue;
      // A dialog gives the focus back as it closes: to this control.
      if (dialogOpen.current) back.current = element;
      else element.focus();
      return;
    }
  }, []);
  const ask = useCallback((next: Open) => {
    if (next !== null) {
      const from = document.activeElement;
      back.current = from instanceof HTMLElement ? from : null;
      setSaid(null);
      if (next.kind === "edit") setSaved(false);
    }
    setOpen(next);
  }, []);
  const close = useCallback(() => setOpen(null), []);

  const shared = useMemo(
    () => ({
      id,
      may,
      amend,
      reload,
      guard,
      withdrawn,
      once,
      tell,
      unsaved,
      started: setMine,
      ask,
      mark,
      focus,
    }),
    [id, may, amend, reload, guard, withdrawn, once, tell, unsaved, ask, mark, focus],
  );

  const placed = usePlaced(read, { subject: `Campaign ${id}`, name: "this campaign" });
  if (placed?.place === "page") {
    return (
      <Page className={styles.page}>
        <ReadProblem read={read} subject={`Campaign ${id}`} name="this campaign" back={ALL} />
      </Page>
    );
  }
  if (campaign === undefined) {
    return <Page className={styles.page}>{placed?.place === "key" ? null : <Loading />}</Page>;
  }

  const counts = linkCounts(campaign.linked);
  const row = draftRow(job, mine);
  const versions = briefs.data?.length ?? campaign.briefs;
  const stats: { label: string; value: string; warn?: boolean }[] = [
    { label: "Linked reports", value: formatCount(counts.reports) },
    { label: "Linked behaviors", value: formatCount(counts.behaviors) },
    {
      label: "Superseded links",
      value: formatCount(counts.superseded),
      warn: counts.superseded > 0,
    },
    {
      label: "Brief versions",
      value: row === null ? formatCount(versions) : `${formatCount(versions)} + 1 ${row.chip.label}`,
    },
  ];
  const objective = campaign.objective !== null && campaign.objective !== "";
  const entry = (reportId: number) =>
    campaign.linked.find((one) => one.report.id === reportId) ?? null;
  return (
    <Context.Provider value={{ ...shared, campaign }}>
      <Page className={styles.page}>
        <UnsavedWarning when={unsavedForms.length > 0} />
        <ReadNotice read={read} />
        {briefs.data !== undefined ? <ReadNotice read={briefs} /> : null}
        <SaidNotice said={said} />
        <BackLink to="/campaigns">Campaigns</BackLink>

        <section aria-label="Campaign" className={styles.head}>
          <div className={styles.about}>
            <div className={styles.nameRow}>
              <h1 className={styles.title}>{campaign.name}</h1>
              <CampaignStatusChip status={campaign.status} />
            </div>
            <div className={styles.period}>{periodOf(campaign)}</div>
            {objective ? (
              <p className={styles.objective}>
                <span className={styles.objectiveLabel}>Objective · </span>
                {campaign.objective}
              </p>
            ) : (
              <p className={styles.noObjective}>No objective written yet.</p>
            )}
          </div>
          {may ? (
            <Button ref={mark("edit")} onClick={() => ask({ kind: "edit" })}>
              Edit campaign
            </Button>
          ) : null}
        </section>
        <SaidRefusal said={said} />

        {saved ? (
          <div role="status" className={styles.saved}>
            Campaign saved.
          </div>
        ) : null}

        <dl className={styles.stats}>
          {stats.map((stat) => (
            <div key={stat.label} className={styles.stat}>
              <dt className={styles.statLabel}>{stat.label}</dt>
              <dd className={stat.warn ? `${styles.statValue} ${styles.warn}` : styles.statValue}>
                {stat.value}
              </dd>
            </div>
          ))}
        </dl>

        <div className={styles.columns}>
          <Linked
            onlySuperseded={onlySuperseded && counts.superseded > 0}
            toggleSuperseded={() => setOnlySuperseded((only) => !only)}
          />
          <Briefs briefs={briefs} row={row} />
        </div>

        <Dialogs
          open={open}
          close={close}
          back={back}
          entry={entry}
          next={nextVersion(briefs.data, campaign.briefs)}
          onSaved={setSaved}
        />
      </Page>
    </Context.Provider>
  );
}

/** The six dialogs. One is open at a time; each is made anew when it opens. */
function Dialogs({
  open,
  close,
  back,
  entry,
  next,
  onSaved,
}: {
  open: Open;
  close: () => void;
  back: { current: HTMLElement | null };
  entry: (reportId: number) => CampaignDetail["linked"][number] | null;
  next: number;
  onSaved: (changed: boolean) => void;
}): ReactNode {
  // A dialog on a report that is no longer linked has nothing to be about.
  const on = open !== null && "reportId" in open ? entry(open.reportId) : null;
  const old =
    open?.kind === "replace"
      ? (on?.behaviors.find((one) => one.id === open.behaviorId && one.superseded) ?? null)
      : null;
  useEffect(() => {
    if (open === null) return;
    if ("reportId" in open && on === null) close();
    else if (open.kind === "replace" && old === null) close();
  }, [open, on, old, close]);
  return (
    <>
      <EditDialog open={open?.kind === "edit"} onClose={close} returnTo={back} onSaved={onSaved} />
      <DraftDialog open={open?.kind === "draft"} next={next} onClose={close} returnTo={back} />
      <LinkReportDialog open={open?.kind === "report"} onClose={close} returnTo={back} />
      <LinkBehaviorsDialog
        entry={open?.kind === "behaviors" ? on : null}
        onClose={close}
        returnTo={back}
      />
      <ReplaceDialog
        entry={open?.kind === "replace" ? on : null}
        old={old}
        onClose={close}
        returnTo={back}
      />
      <UnlinkReportDialog
        entry={open?.kind === "unlink" ? on : null}
        onClose={close}
        returnTo={back}
      />
    </>
  );
}

export function CampaignPage() {
  const id = rowId(useParams()["id"] ?? "");
  if (id === null) {
    return (
      <Page className={styles.page}>
        <PageState
          head="This campaign was not found"
          text="No campaign has that number."
          action={ALL}
        />
      </Page>
    );
  }
  return <Campaign key={id} id={id} />;
}
