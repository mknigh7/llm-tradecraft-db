// The technique panel (the canvas's ReportDetail, `dialog: technique`):
// what the release a mapping records says of its technique (`GET
// /techniques/{id}?version=`), and the reports mapped to it (`GET
// /techniques/{id}/reports`). Opened from a technique of a behavior. It
// only reads.
import { Link } from "react-router";
import { getTechnique, listTechniqueReports } from "../api/client";
import { buttonClass } from "../components/Button";
import { Dialog, DialogClose } from "../components/Dialog";
import { useRead } from "../follow/useRead";
import { InPlace } from "./InPlace";
import { useReport } from "./ReportShell";
import styles from "./report.module.css";
import {
  reportTitle,
  TECHNIQUE_REPORTS,
  techniqueReportMeta,
  techniqueReportsLine,
  techniqueStatus,
  type Mapping,
} from "./words";

function Body({ mapping }: { mapping: Mapping }) {
  const { id } = useReport();
  const technique = useRead(
    (signal) => getTechnique(mapping.attack_id, mapping.attack_version, signal),
    [mapping.attack_id, mapping.attack_version],
  );
  const reports = useRead(
    (signal) => listTechniqueReports(mapping.attack_id, TECHNIQUE_REPORTS + 1, signal),
    [mapping.attack_id],
  );
  return (
    <>
      <InPlace read={technique} what="the technique">
        {(found) => {
          const status = techniqueStatus(found, mapping.review_reason === "left_behind");
          return (
            <>
              <dl className={styles.facts}>
                <dt>Release</dt>
                <dd>ATT&amp;CK {found.attack_version}, as this mapping records it</dd>
                <dt>Tactics</dt>
                <dd>{found.tactics.length > 0 ? found.tactics.join(", ") : "none listed"}</dd>
                <dt>Platforms</dt>
                <dd>{found.platforms.length > 0 ? found.platforms.join(", ") : "none listed"}</dd>
                <dt>Status</dt>
                <dd className={status.warn ? styles.warn : undefined}>{status.text}</dd>
              </dl>
              <p className={styles.description}>
                {found.description ?? "The release stores no description for this technique."}
              </p>
              {found.detection === null && found.data_sources.length === 0 ? (
                <p className={styles.small}>
                  Detection text and data sources are not loaded for releases from 18 on.
                </p>
              ) : null}
            </>
          );
        }}
      </InPlace>
      <div className={styles.mapped}>
        <h3 className={styles.mappedHead}>Reports mapped to this technique</h3>
        <InPlace read={reports} what="the reports">
          {(found) => (
            <>
              {found.slice(0, TECHNIQUE_REPORTS).map((report) => (
                <Link key={report.id} to={`/reports/${report.id}`} className={styles.mappedReport}>
                  <span className={styles.mappedTitle}>{reportTitle(report)}</span>
                  <span className={styles.mappedMeta}>{techniqueReportMeta(report, id)}</span>
                </Link>
              ))}
              <span className={styles.mappedMeta}>
                {techniqueReportsLine(
                  Math.min(found.length, TECHNIQUE_REPORTS),
                  found.length > TECHNIQUE_REPORTS,
                )}
              </span>
            </>
          )}
        </InPlace>
      </div>
    </>
  );
}

export function TechniqueDialog({
  mapping,
  onClose,
}: {
  /** The mapping whose technique is shown, or null for closed. */
  mapping: Mapping | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={mapping !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      width={600}
      mark={<span className={styles.dialogChip}>{mapping?.attack_id}</span>}
      title={mapping?.name ?? ""}
      foot={<DialogClose className={buttonClass("secondary")}>Close</DialogClose>}
    >
      {mapping !== null ? <Body key={mapping.id} mapping={mapping} /> : null}
    </Dialog>
  );
}
