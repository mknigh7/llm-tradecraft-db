// ATT&CK releases (the canvas's AttackReleases artboard): the releases
// stored here, which one is current, the mappings that are on other
// releases with the remap to the current one, and the import of a
// release. Address `attack`; for operators.
//
// The page reads `GET /attack/versions`, the import job of each release
// that has one (for its summary: `GET /jobs/{id}`), and `GET
// /reports?needs_review=true`. It follows work as design 8.6 says: an
// import it queued with `GET /jobs/{id}` (Imports.tsx), and a remap,
// which is one job for each report, by asking for one queued and one
// running remap job; the remap is over when both are empty (`followRemap`
// in words.ts has the rule). When followed work ends the releases and
// the reports to check are read again; a read that waits to try again
// after a failure keeps its wait and reads then.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import {
  ApiError,
  findJobs,
  getJob,
  listAttackVersions,
  listReports,
  remapAttackMappings,
  type AttackVersion,
  type Job,
  type Remap,
} from "../api/client";
import { SaidNotice, SaidRefusal, saidOf, useMay, type Said } from "../campaigns/forms";
import { useOnce } from "../campaigns/once";
import { Button } from "../components/Button";
import { Loading, Page } from "../components/Page";
import type { Placed } from "../errors/place";
import { ReadNotice, ReadProblem, usePlaced } from "../errors/Reading";
import { useRead } from "../follow/useRead";
import { useSettled } from "../report/ReportShell";
import { useReloadKept } from "../review/shared";
import { useShown, type Asked } from "../write/shown";
import { useWriter, WriteBeside, WriteNotice } from "../write/write";
import styles from "./attack.module.css";
import { CurrentDialog } from "./CurrentDialog";
import { ImportDialog } from "./ImportDialog";
import { Import } from "./Imports";
import { REMAP, RemapDialog } from "./RemapDialog";
import {
  afterRemap,
  behind,
  CHECK_LIMIT,
  CHECK_TEXT,
  checkFoot,
  checkHead,
  checkMeta,
  checkTitle,
  currentOf,
  detectionLoaded,
  followMode,
  followRemap,
  HOW,
  listLabel,
  NO_DETECTION,
  REMAP_OVER,
  REMAP_UNDER_WAY,
  remapWords,
  rowWords,
  underWay,
  warningsOf,
  willBeCurrent,
  withCurrent,
  type Follow,
  type Followed,
  type ImportJob,
  type Queued,
  type Release,
} from "./words";

type Asking = { what: "import" } | { what: "remap" } | { what: "current"; target: string } | null;

const active = (job: Job) => job.state === "queued" || job.state === "running";

function ReleaseRow({
  release,
  job,
  sends,
  onMake,
}: {
  release: Release;
  job: ImportJob;
  /** "Make current" is offered. */
  sends: boolean;
  onMake: () => void;
}) {
  const words = rowWords(release);
  const warnings = warningsOf(release, job);
  const to = release.import_job_id !== null ? `/jobs?job=${release.import_job_id}` : "";
  return (
    <article
      aria-label={`ATT&CK ${release.version}`}
      className={release.is_current ? `${styles.release} ${styles.current}` : styles.release}
    >
      <div className={styles.version}>
        <h3 className={styles.versionName}>{release.version}</h3>
        {release.is_current ? <span className={styles.currentChip}>current</span> : null}
      </div>
      <dl className={styles.facts}>
        <div className={styles.released}>
          <dt className={styles.key}>Released</dt>
          <dd className={styles.value}>{words.released}</dd>
        </div>
        <div className={styles.techniques}>
          <dt className={styles.key}>Techniques</dt>
          <dd className={styles.value}>{words.techniques}</dd>
        </div>
        <div className={styles.mapped}>
          <dt className={styles.key}>Reports mapped</dt>
          <dd className={styles.value}>{words.reports}</dd>
        </div>
        <div className={styles.imported}>
          <dt className={styles.key}>Imported</dt>
          <dd className={styles.value}>{words.imported}</dd>
        </div>
        <div className={styles.importJob}>
          <dt className={styles.key}>Import job</dt>
          <dd className={styles.plain}>
            {release.import_job_id !== null ? (
              <Link to={to} className={styles.jobLink}>
                #{release.import_job_id}
              </Link>
            ) : (
              <span className={styles.quiet}>none, admin command</span>
            )}
          </dd>
        </div>
        <div className={styles.warnings}>
          <dt className={styles.key}>Import warnings</dt>
          <dd className={styles.plain}>
            {warnings.link ? (
              <Link to={to} className={styles.warnLink}>
                {warnings.text}
              </Link>
            ) : (
              <span className={styles.quietSmall}>{warnings.text}</span>
            )}
          </dd>
        </div>
        <div className={styles.detection}>
          <dt className={styles.key}>Detection text and data sources</dt>
          <dd className={detectionLoaded(release.version) ? styles.loaded : styles.notLoaded}>
            {words.detection}
          </dd>
        </div>
      </dl>
      <div className={styles.rowEnd}>
        {release.is_current ? (
          <span className={styles.inUse}>In use for new mappings</span>
        ) : sends ? (
          <Button onClick={onMake}>Make current</Button>
        ) : null}
      </div>
    </article>
  );
}

export function AttackPage() {
  const { may } = useMay();
  // The requests for the releases, counted: an answer says which it is.
  const asks = useRef(0);
  const versions = useRead<Asked<Release[]>>((signal) => {
    const asked = ++asks.current;
    return listAttackVersions(signal).then((value) => ({ value, asked }));
  }, []);
  const reloadVersions = useReloadKept(versions);
  const { value: releases, amend, guard, withdrawn } = useShown(versions, asks, reloadVersions);
  const current = releases !== undefined ? (currentOf(releases)?.version ?? null) : null;
  const currentNow = useRef(current);
  useEffect(() => {
    currentNow.current = current;
  });

  // The import job of each release that has one, for its summary.
  const jobIds = useMemo(
    () =>
      (releases ?? [])
        .map((one) => one.import_job_id)
        .filter((id): id is number => id !== null),
    [releases],
  );
  const summaries = useRead<ReadonlyMap<number, Job | null>>(
    (signal) =>
      Promise.all(
        jobIds.map((id) =>
          getJob(id, signal).then(
            (job) => [id, job] as const,
            (failure: unknown) => {
              // The job is gone: its release keeps no warnings.
              if (failure instanceof ApiError && failure.code === "not_found") {
                return [id, null] as const;
              }
              throw failure;
            },
          ),
        ),
      ).then((pairs) => new Map(pairs)),
    [jobIds.join(",")],
    { enabled: releases !== undefined && jobIds.length > 0, keep: true },
  );

  const toCheck = useRead(
    (signal) => listReports({ needs_review: true, limit: CHECK_LIMIT }, signal),
    [],
  );

  // How a remap stands. `ended` counts the followed work that has ended.
  const followNow = useRef<Follow>("none");
  const [follow, setFollow] = useState<Follow>("none");
  const [ended, setEnded] = useState(0);
  const advance = useCallback((next: Follow) => {
    if (next === "over" && followNow.current !== "over") setEnded((count) => count + 1);
    followNow.current = next;
    setFollow(next);
  }, []);
  const check = useRead<Follow>(
    (signal) =>
      Promise.all([
        findJobs({ kind: "attack_remap", state: "queued", limit: 1 }, signal),
        findJobs({ kind: "attack_remap", state: "running", limit: 1 }, signal),
      ]).then(([queued, running]) => {
        const next = followRemap(followNow.current, {
          queued: queued.length > 0,
          running: running.length > 0,
        });
        advance(next);
        return next;
      }),
    [],
    { poll: followMode },
  );
  const reloadCheck = useReloadKept(check);
  useSettled(versions, ended);
  useSettled(toCheck, ended);

  const once = useOnce();
  const [asking, setAsking] = useState<Asking>(null);
  const [done, setDone] = useState("");
  const [said, setSaid] = useState<Said | null>(null);
  const tell = useCallback((what: string, placed: Placed) => setSaid(saidOf(what, placed)), []);
  const [imports, setImports] = useState<readonly Followed[]>([]);
  const [remap, setRemap] = useState<Queued | null>(null);
  const againWrite = useWriter({ what: "The remap was not queued again.", may });

  const ask = useCallback(
    (next: Asking) => {
      setDone("");
      setSaid(null);
      // A remap that is over has been read: the next one starts anew.
      if (next?.what === "remap" && followNow.current === "over") {
        advance("none");
        setRemap(null);
      }
      setAsking(next);
    },
    [advance],
  );
  const close = useCallback(() => setAsking(null), []);

  const onImported = useCallback(
    (job: Job, version: string, ticked: boolean, here: boolean) => {
      setImports((before) => [
        ...before,
        { id: job.id, version, current: willBeCurrent(ticked, currentNow.current, before), job },
      ]);
      if (here) close();
    },
    [close],
  );
  const onJob = useCallback((job: Job) => {
    setImports((before) =>
      before.map((one) => (one.id === job.id && one.job !== job ? { ...one, job } : one)),
    );
  }, []);
  const onEnded = useCallback(() => setEnded((count) => count + 1), []);

  const onMade = useCallback(
    (release: AttackVersion, here: boolean) => {
      amend((list) => withCurrent(list, release));
      reloadVersions();
      setDone(`ATT&CK ${release.version} is now the current release.`);
      if (here) close();
    },
    [amend, reloadVersions, close],
  );

  const onRemap = useCallback(
    (answer: Remap) => {
      setRemap((before) => afterRemap(followNow.current === "over" ? null : before, answer));
      // The jobs are there as of this answer, whatever a round asked before it found.
      if (answer.queued.length > 0) advance("under");
      reloadCheck();
    },
    [advance, reloadCheck],
  );

  const placed = usePlaced(versions, { name: "ATT&CK releases" });
  if (placed?.place === "page") {
    return (
      <Page>
        <ReadProblem read={versions} name="ATT&CK releases" />
      </Page>
    );
  }
  // Nothing read yet; under the key dialog the page has nothing to say.
  if (releases === undefined) return <Page>{placed?.place === "key" ? null : <Loading />}</Page>;

  const sends = may && !withdrawn;
  const mappings = behind(releases);
  const shownRemap = remap !== null && follow !== "over";
  const remapBusy = againWrite.busy || once.pending.has(REMAP);
  const offerRemap =
    mappings !== null &&
    mappings.canRemap &&
    sends &&
    !underWay(follow) &&
    !(shownRemap && remap.queued > 0);
  const queuedVersions = imports.filter((one) => active(one.job)).map((one) => one.version);
  const reports = toCheck.data ?? [];

  function again() {
    if (remapBusy || !sends) return;
    const end = once.begin(REMAP);
    if (end === null) return;
    againWrite.run(() => guard(() => remapAttackMappings()).finally(end), {
      origin: { from: "control", needs: "operator" },
      done: onRemap,
    });
  }

  return (
    <Page>
      <ReadNotice read={versions} />
      <ReadNotice read={summaries} beside />
      <ReadNotice read={toCheck} beside />
      <ReadNotice read={check} beside />
      <SaidNotice said={said} />
      <WriteNotice problem={againWrite.problem} />

      <section aria-label="ATT&CK releases" className={styles.top}>
        <div className={styles.about}>
          <h1 className={styles.title}>ATT&amp;CK releases</h1>
          <p className={styles.lead}>
            The Enterprise ATT&amp;CK releases stored here. Techniques are kept per release, and
            every mapping records the release it was made against. Times are UTC.
          </p>
        </div>
        {may ? (
          <Button variant="primary" className={styles.go} onClick={() => ask({ what: "import" })}>
            Import a release
          </Button>
        ) : null}
      </section>
      <SaidRefusal said={said} />

      {done !== "" ? (
        <div role="status" className={styles.doneNotice}>
          {done}
        </div>
      ) : null}

      {imports.map((one) => (
        <Import key={one.id} one={one} onJob={onJob} onEnded={onEnded} />
      ))}

      <section aria-labelledby="ar-cur" className={styles.currentPart}>
        <h2 id="ar-cur" className={styles.overline}>
          Current release
        </h2>
        {current !== null ? (
          <>
            <p className={styles.currentName}>
              ATT&amp;CK <span className={styles.mono}>{current}</span>
            </p>
            <p className={styles.currentText}>
              New technique mappings are made against this release, and technique filters in search
              are read against it. Mappings already made keep the release they were made with until
              they are remapped or mapping is run again.
            </p>
          </>
        ) : (
          <>
            <p className={styles.currentName}>None yet</p>
            <p className={styles.currentText}>
              Technique mapping has no release to map against until one is imported. The first
              release imported becomes the current one.
            </p>
          </>
        )}
      </section>

      {current !== null && mappings !== null ? (
        <section aria-labelledby="ar-remap" className={styles.part}>
          <h2 id="ar-remap" className={styles.overline}>
            Mappings on other releases
          </h2>
          <div className={styles.panel}>
            {shownRemap ? (
              <div role="status" className={`${styles.notice} ${styles.work}`}>
                <span className={styles.noticeText}>{remapWords(remap)}</span>
                <WriteBeside problem={againWrite.problem} />
                {remap.busy > 0 && sends ? (
                  <Button className={styles.again} aria-disabled={remapBusy} onClick={again}>
                    Queue the remap again
                  </Button>
                ) : null}
                {remap.again !== "" ? <span className={styles.againNote}>{remap.again}</span> : null}
                <Link to="/jobs" className={styles.noticeLink}>
                  Open Jobs
                </Link>
              </div>
            ) : underWay(follow) || follow === "over" ? (
              <div
                role="status"
                className={`${styles.notice} ${follow === "over" ? styles.done : styles.work}`}
              >
                <span className={styles.noticeText}>
                  {follow === "over" ? REMAP_OVER : REMAP_UNDER_WAY}
                </span>
                <Link to="/jobs" className={styles.noticeLink}>
                  Open Jobs
                </Link>
              </div>
            ) : null}

            <div className={styles.behind}>
              <div className={styles.behindWords}>
                <p className={styles.behindHead}>{mappings.head}</p>
                <p className={styles.behindText}>{mappings.text}</p>
              </div>
              {offerRemap ? (
                <Button
                  variant="primary"
                  className={styles.go}
                  onClick={() => ask({ what: "remap" })}
                >
                  Remap to {current}
                </Button>
              ) : null}
            </div>

            {reports.length > 0 ? (
              <div className={styles.result}>
                <h3 className={styles.resultHead}>{checkHead(reports.length)}</h3>
                <p className={styles.resultText}>{CHECK_TEXT}</p>
                <div className={styles.checkList}>
                  {reports.map((report) => {
                    const meta = checkMeta(report);
                    return (
                      <div key={report.id} className={styles.checkRow}>
                        <span className={styles.checkNames}>
                          <Link to={`/reports/${report.id}`} className={styles.checkTitle}>
                            {checkTitle(report)}
                          </Link>
                          {meta !== "" ? <span className={styles.checkMeta}>{meta}</span> : null}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <p className={styles.resultFoot}>{checkFoot(reports.length)}</p>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      <section aria-labelledby="ar-list" className={styles.part}>
        <h2 id="ar-list" className={styles.overline}>
          {listLabel(releases.length)}
        </h2>
        <div className={styles.list}>
          {releases.map((release) => (
            <ReleaseRow
              key={release.version}
              release={release}
              job={
                release.import_job_id !== null
                  ? summaries.data?.has(release.import_job_id)
                    ? summaries.data.get(release.import_job_id)
                    : undefined
                  : null
              }
              sends={sends}
              onMake={() => ask({ what: "current", target: release.version })}
            />
          ))}
          {releases.length === 0 ? (
            <div className={styles.empty}>
              <p className={styles.emptyText}>No ATT&amp;CK release is imported.</p>
              {may ? <Button onClick={() => ask({ what: "import" })}>Import a release</Button> : null}
            </div>
          ) : null}
        </div>
        {releases.some((one) => !detectionLoaded(one.version)) ? (
          <p className={styles.listNote}>{NO_DETECTION}</p>
        ) : null}
      </section>

      <section aria-labelledby="ar-how" className={styles.part}>
        <h2 id="ar-how" className={styles.overline}>
          What an import does
        </h2>
        <ul className={styles.how}>
          {HOW.map((line) => (
            <li key={line}>{line}</li>
          ))}
          <li>
            Importing from a local file is done with the admin command,{" "}
            <span className={styles.command}>llm-tradecraft-admin attack import --file</span>.
          </li>
        </ul>
      </section>

      <ImportDialog
        open={asking?.what === "import"}
        releases={releases}
        current={current}
        queued={queuedVersions}
        once={once}
        guard={guard}
        withdrawn={withdrawn}
        tell={tell}
        onClose={close}
        onQueued={onImported}
      />
      <CurrentDialog
        target={asking?.what === "current" ? asking.target : null}
        releases={releases}
        current={current}
        once={once}
        guard={guard}
        withdrawn={withdrawn}
        tell={tell}
        onClose={close}
        onMade={onMade}
      />
      {current !== null && mappings !== null ? (
        <RemapDialog
          open={asking?.what === "remap"}
          current={current}
          older={mappings.older}
          once={once}
          guard={guard}
          withdrawn={withdrawn}
          tell={tell}
          onClose={close}
          onQueued={(answer, here) => {
            onRemap(answer);
            if (here) close();
          }}
        />
      ) : null}
    </Page>
  );
}
