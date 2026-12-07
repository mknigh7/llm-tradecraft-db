// An import the page queued, followed with `GET /jobs/{id}` (design
// 8.6, "Following work"): every 5 seconds while the job is queued or
// running, until it ends. The notice says how the import stands and,
// once it has ended, what it came to; the page is told when it ends, to
// read the releases again.
import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { getJob, type Job } from "../api/client";
import { ReadNotice } from "../errors/Reading";
import { jobMode } from "../follow/schedule";
import { useRead } from "../follow/useRead";
import styles from "./attack.module.css";
import { importNotice, type Followed } from "./words";

const LOOK = {
  work: styles.work,
  done: styles.done,
  failed: styles.failed,
  ended: styles.ended,
} as const;

export function Import({
  one,
  onJob,
  onEnded,
}: {
  one: Followed;
  /** The job as it was read. */
  onJob: (job: Job) => void;
  /** The job has ended: what it changed is read again. */
  onEnded: () => void;
}) {
  const read = useRead((signal) => getJob(one.id, signal), [one.id], {
    poll: (job) => jobMode(job.state),
  });
  const job = read.data;
  const told = useRef({ onJob, onEnded });
  useEffect(() => {
    told.current = { onJob, onEnded };
  });
  useEffect(() => {
    if (job !== undefined) told.current.onJob(job);
  }, [job]);
  const state = job?.state ?? null;
  const over = state !== null && state !== "queued" && state !== "running";
  useEffect(() => {
    if (over) told.current.onEnded();
  }, [over]);

  const notice = importNotice(
    job !== undefined ? { ...one, job } : one,
    read.error?.code === "not_found",
  );
  // The version stands out, as the artboard draws it: in the monospace face.
  const named = `ATT&CK ${one.version}`;
  const at = notice.text.indexOf(named);
  const found = at !== -1;
  const before = found ? notice.text.slice(0, at + "ATT&CK ".length) : notice.text;
  const after = found ? notice.text.slice(at + named.length) : "";
  return (
    <>
      {/* The job cannot be read for now: said, with how the import stood
          (design 8.6). A job that is gone is said in the notice below. */}
      {read.error !== null && read.error.code !== "not_found" ? <ReadNotice read={read} beside /> : null}
      <div role="status" className={`${styles.notice} ${LOOK[notice.look]}`}>
        <span className={styles.noticeText}>
          {before}
          {found ? <span className={styles.noticeVersion}>{one.version}</span> : null}
          {after}
          {notice.error !== null ? <> {notice.error}</> : null}
        </span>
        <Link to={`/jobs?job=${one.id}`} className={styles.noticeLink}>
          Open the job
        </Link>
      </div>
    </>
  );
}
