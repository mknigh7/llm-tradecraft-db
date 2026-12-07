// "Emulation briefs" on a campaign's page: "Draft a brief", the row of
// the newest drafting job while it is under way or after it failed, and
// the versions that were drafted (`GET /campaigns/{id}/briefs`).
import { Link } from "react-router";
import { retryJob, type BriefListed } from "../api/client";
import { Button } from "../components/Button";
import { Chip } from "../components/Chip";
import { Beside } from "../errors/Reading";
import type { Read } from "../follow/useRead";
import { underWay } from "../follow/schedule";
import { InPlace } from "../report/InPlace";
import { besideOf, useWriter, WriteNotice } from "../write/write";
import styles from "./campaign.module.css";
import { useCampaign } from "./CampaignPage";
import { briefMade, briefWhen, nextVersion, withJob, type DraftRow } from "./words";

/** The newest drafting job that failed or was cancelled. */
function Ended({ row, version }: { row: Extract<DraftRow, { kind: "ended" }>; version: number }) {
  const { may, amend, reload, guard, withdrawn, once, tell, started, focus } = useCampaign();
  const place = `retry:${row.jobId}`;
  const write = useWriter({ what: "The job was not queued again.", may, scope: row.jobId, tell });
  const busy = write.busy || once.pending.has(place);

  function retry() {
    // Nothing more is sent while the service has said the page is out of date.
    if (busy || !may || withdrawn) return;
    const end = once.begin(place);
    if (end === null) return;
    write.run(() => guard(() => retryJob(row.jobId)).finally(end), {
      origin: { from: "control", needs: "operator" },
      done: (job, here) => {
        // The row turns into the new job's, and its button goes.
        if (here) focus("draft");
        started({ jobId: job.id, scope: null, retried: true });
        amend((campaign) => withJob(campaign, job));
        reload();
      },
    });
  }

  const refusal = besideOf(write.problem);
  return (
    <div className={styles.version}>
      <div className={styles.versionTop}>
        <span className={styles.versionName}>Version {version}</span>
        <Chip tone={row.chip.tone}>{row.chip.label}</Chip>
      </div>
      <div className={styles.versionWhen}>{row.when}</div>
      {row.code !== null ? <div className={styles.versionMade}>{row.code}</div> : null}
      <div className={styles.failed}>
        {row.reason !== null ? <div className={styles.reason}>{row.reason}</div> : null}
        {row.advice !== null ? <div className={styles.versionWhen}>{row.advice}</div> : null}
        {may ? (
          <div className={styles.failedActions}>
            <button
              type="button"
              className={styles.retry}
              aria-disabled={busy || withdrawn}
              onClick={retry}
            >
              Retry the job
            </button>
            <Link to={`/jobs?job=${row.jobId}`} className={styles.jobLink}>
              Open the job
            </Link>
          </div>
        ) : null}
        <WriteNotice problem={write.problem} />
        {refusal !== null ? <Beside>{refusal}</Beside> : null}
      </div>
    </div>
  );
}

function Version({ brief, first }: { brief: BriefListed; first: boolean }) {
  return (
    <div className={styles.version}>
      <div className={styles.versionTop}>
        <span className={styles.versionName}>Version {brief.version}</span>
        <Chip tone={first ? "green" : "grey"}>{first ? "latest" : "earlier"}</Chip>
      </div>
      <div className={styles.versionWhen}>{briefWhen(brief)}</div>
      <div className={styles.versionMade}>{briefMade(brief)}</div>
      <Link to={`/briefs/${brief.id}`} className={styles.openBrief}>
        Open brief
      </Link>
    </div>
  );
}

export function Briefs({ briefs, row }: { briefs: Read<BriefListed[]>; row: DraftRow | null }) {
  const { campaign, may, withdrawn, ask, mark } = useCampaign();
  const drafting = underWay(campaign.latest_draft_job?.state);
  const next = nextVersion(briefs.data, campaign.briefs);
  return (
    <aside aria-labelledby="campaign-briefs" className={styles.briefs}>
      <div className={styles.sectionHead}>
        <h2 id="campaign-briefs" className={styles.sectionTitle}>
          Emulation briefs
        </h2>
        {may ? (
          <Button
            variant="primary"
            className={styles.draft}
            ref={mark("draft")}
            aria-disabled={drafting || withdrawn}
            onClick={() => {
              if (!drafting && !withdrawn) ask({ kind: "draft" });
            }}
          >
            Draft a brief
          </Button>
        ) : null}
      </div>
      {drafting ? (
        <p role="status" className={styles.small}>
          A draft is queued or running for this campaign. Another can be started when it has ended.
        </p>
      ) : null}
      <div className={styles.versions}>
        {row?.kind === "drafting" ? (
          <div className={styles.version}>
            <div className={styles.versionTop}>
              <span className={styles.versionName}>Version {next}</span>
              <Chip tone={row.chip.tone}>{row.chip.label}</Chip>
            </div>
            <div className={styles.versionWhen}>{row.when}</div>
            <div className={styles.versionMade}>{row.made}</div>
          </div>
        ) : null}
        {row?.kind === "ended" ? <Ended key={row.jobId} row={row} version={next} /> : null}
        {briefs.data !== undefined ? (
          <>
            {briefs.data.map((brief, index) => (
              <Version key={brief.id} brief={brief} first={index === 0} />
            ))}
            {briefs.data.length === 0 && row === null ? (
              <p className={`${styles.small} ${styles.inPanel}`}>No brief has been drafted yet.</p>
            ) : null}
          </>
        ) : (
          <div className={styles.inPanel}>
            <InPlace read={briefs} what="the briefs">
              {() => null}
            </InPlace>
          </div>
        )}
      </div>
      <p className={styles.small}>
        Briefs are never overwritten. Each draft is a new version, and older versions keep the
        content they were drafted with.
      </p>
    </aside>
  );
}
