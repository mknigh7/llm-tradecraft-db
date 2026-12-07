// Campaigns (the canvas's Campaigns artboard): our emulation campaigns
// with what is linked to each, a filter by status, and "New campaign".
// Address `campaigns`; open to every role, "New campaign" to operators.
//
// The page reads `GET /campaigns` once, when the tab is seen again and
// after a campaign was created; it does not poll (design 8.6). The
// status filter is in the address and is the page's own: it asks for
// nothing. The rows are shown newest period first, which is the page's
// order; the service lists by creation.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { listCampaigns, type Campaign } from "../api/client";
import { useQuery } from "../app/address";
import { useCan } from "../app/session";
import { Button } from "../components/Button";
import { CampaignStatusChip } from "../components/Chip";
import { formatCount, formatDate } from "../components/formats";
import { Loading, Page } from "../components/Page";
import { UnsavedWarning } from "../components/UnsavedWarning";
import type { Placed } from "../errors/place";
import { ReadNotice, ReadProblem, usePlaced } from "../errors/Reading";
import { useRead } from "../follow/useRead";
import { useReloadKept } from "../review/shared";
import styles from "./campaigns.module.css";
import { SaidNotice, SaidRefusal, saidOf, type Said } from "./forms";
import { NewDialog } from "./NewDialog";
import { useOnce } from "./once";
import {
  briefsWords,
  emptyWords,
  filterCount,
  filterLabel,
  newestPeriodFirst,
  objectiveOf,
  readStatus,
  STATUSES,
  writeStatus,
  type Status,
} from "./words";

/** How many campaigns are asked for: the service's most for one request. */
const LIST_LIMIT = 200;

const FILTERS: readonly (Status | null)[] = [null, ...STATUSES];

function Rows({ rows, all }: { rows: Campaign[]; all: number }) {
  return (
    // A box that scrolls is a Tab stop of its own in Firefox; the links
    // inside it are the stops.
    <div className={styles.panel} tabIndex={-1}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">Campaign</th>
            <th scope="col">Period</th>
            <th scope="col">Status</th>
            <th scope="col" className={styles.right}>
              Reports
            </th>
            <th scope="col" className={styles.right}>
              Behaviors
            </th>
            <th scope="col">Briefs</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((campaign) => (
            <tr key={campaign.id}>
              <td className={styles.campaign}>
                <Link to={`/campaigns/${campaign.id}`} className={styles.name}>
                  {campaign.name}
                </Link>
                <div className={styles.objective}>{objectiveOf(campaign)}</div>
              </td>
              <td className={styles.period}>
                {formatDate(campaign.period_start)}
                <br />
                to {formatDate(campaign.period_end)}
              </td>
              <td className={styles.status}>
                <CampaignStatusChip status={campaign.status} />
              </td>
              <td className={styles.number}>{formatCount(campaign.reports)}</td>
              <td className={styles.number}>{formatCount(campaign.behaviors)}</td>
              <td
                className={
                  campaign.briefs === 0 ? `${styles.briefs} ${styles.none}` : styles.briefs
                }
              >
                {briefsWords(campaign.briefs)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 ? <p className={styles.empty}>{emptyWords(all)}</p> : null}
    </div>
  );
}

export function CampaignsPage() {
  const operator = useCan("operator");
  const [params, change] = useQuery();
  const status = useMemo(() => readStatus(params), [params]);
  const list = useRead((signal) => listCampaigns({ limit: LIST_LIMIT }, signal), []);
  const reload = useReloadKept(list);
  // A campaign the service answered with, over the list it was read
  // into: it is on the page at once, and until the list is read again.
  const [made, setMade] = useState<{ base: Campaign[] | undefined; rows: Campaign[] }>({
    base: undefined,
    rows: [],
  });
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const [unsavedText, setUnsavedText] = useState(false);
  const once = useOnce();

  const pick = useCallback(
    (next: Status | null) => change((before) => writeStatus(next, before)),
    [change],
  );
  const tell = useCallback((what: string, placed: Placed) => setSaid(saidOf(what, placed)), []);
  const base = list.data;
  // The page was left: an answer that comes afterwards is not for the
  // page shown now, whose address and reads are its own.
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);
  const created = useCallback(
    (campaign: Campaign) => {
      if (left.current) return;
      setMade((before) => ({
        base,
        rows: [campaign, ...(before.base === base ? before.rows : [])],
      }));
      // The new campaign is shown whatever the filter was, as drawn.
      change((before) => writeStatus(null, before), { replace: true });
      reload();
    },
    [base, change, reload],
  );

  const placed = usePlaced(list, { name: "Campaigns" });
  if (placed?.place === "page") {
    return (
      <Page>
        <ReadProblem read={list} name="Campaigns" />
      </Page>
    );
  }
  // Nothing read yet; under the key dialog the page has nothing to say.
  if (list.data === undefined) return <Page>{placed?.place === "key" ? null : <Loading />}</Page>;

  const data = list.data;
  const extra = made.base === data ? made.rows : [];
  const have = new Set(data.map((row) => row.id));
  const all = [...extra.filter((row) => !have.has(row.id)), ...data];
  const shown = newestPeriodFirst(
    status === null ? all : all.filter((row) => row.status === status),
  );
  return (
    <Page>
      <UnsavedWarning when={unsavedText} />
      <ReadNotice read={list} />
      <SaidNotice said={said} />
      <section aria-label="Campaigns" className={styles.top}>
        <div>
          <h1 className={styles.title}>Campaigns</h1>
          <p className={styles.lead}>
            Our emulation campaigns. Each one records the reports and behaviors it drew on, and owns
            the briefs drafted from them.
          </p>
        </div>
        {operator ? (
          <Button
            variant="primary"
            className={styles.new}
            onClick={() => {
              setSaid(null);
              setOpen(true);
            }}
          >
            New campaign
          </Button>
        ) : null}
      </section>
      <SaidRefusal said={said} />
      <div role="group" aria-label="Filter by status" className={styles.filters}>
        {FILTERS.map((filter) => (
          <button
            key={filter ?? "all"}
            type="button"
            className={styles.filter}
            aria-pressed={status === filter}
            onClick={() => pick(filter)}
          >
            {filterLabel(filter)}
            <span className={styles.filterCount}>{formatCount(filterCount(all, filter))}</span>
          </button>
        ))}
      </div>
      <Rows rows={shown} all={all.length} />
      <p className={styles.note}>
        Newest period first. A campaign cannot be deleted; set its status to cancelled instead.
      </p>
      <NewDialog
        open={open}
        onClose={() => setOpen(false)}
        onCreated={created}
        once={once}
        tell={tell}
        unsaved={setUnsavedText}
      />
    </Page>
  );
}
