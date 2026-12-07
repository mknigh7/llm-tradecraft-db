// "Linked reports and behaviors" on a campaign's page: the notice of
// superseded links, and a card for each linked report with the behaviors
// chosen from it. "Unlink" on a behavior is sent at once (`PUT
// /campaigns/{id}/behaviors/{bid}`); everything else opens a dialog.
import { useState } from "react";
import { Link } from "react-router";
import { linkCampaignBehavior } from "../api/client";
import { Button } from "../components/Button";
import { Beside } from "../errors/Reading";
import { besideOf, useWriter, WriteNotice } from "../write/write";
import styles from "./campaign.module.css";
import { useCampaign } from "./CampaignPage";
import {
  linesWords,
  linkCounts,
  linkedLine,
  linkMoreLabel,
  reportMeta,
  reportTitle,
  supersededOf,
  supersededWords,
  techniqueChips,
  withoutBehavior,
  type Linked as Entry,
  type LinkedBehavior,
} from "./words";

function BehaviorRow({ entry, behavior }: { entry: Entry; behavior: LinkedBehavior }) {
  const { id, may, amend, reload, guard, withdrawn, once, tell, ask, focus } = useCampaign();
  const place = `unlink:${behavior.id}`;
  const write = useWriter({ what: "The behavior was not unlinked.", may, scope: behavior.id, tell });
  const busy = write.busy || once.pending.has(place);
  const chips = techniqueChips(behavior);
  const lines = linesWords(behavior.sources);
  const reportId = entry.report.id;

  function unlink() {
    // Nothing more is sent while the service has said the page is out of date.
    if (busy || !may || withdrawn) return;
    const end = once.begin(place);
    if (end === null) return;
    write.run(() => guard(() => linkCampaignBehavior(id, behavior.id, false)).finally(end), {
      origin: { from: "control", needs: "operator" },
      done: (_, here) => {
        // The row goes, and its button with it.
        if (here) focus(`more:${reportId}`, "link");
        amend((campaign) => withoutBehavior(campaign, behavior.id));
        reload();
      },
    });
  }

  const refusal = besideOf(write.problem);
  return (
    <li className={behavior.superseded ? `${styles.behavior} ${styles.old}` : styles.behavior}>
      <div className={styles.behaviorAbout}>
        <div className={styles.statement}>{behavior.statement}</div>
        <div className={styles.behaviorMeta}>
          {chips.map((chip) => (
            <span key={chip} className={styles.technique}>
              {chip}
            </span>
          ))}
          {lines !== "" ? <span>{lines}</span> : null}
          {behavior.superseded ? <span className={styles.supersededChip}>superseded</span> : null}
        </div>
      </div>
      {may ? (
        <div className={styles.behaviorButtons}>
          {behavior.superseded ? (
            <button
              type="button"
              className={styles.amberButton}
              onClick={() => ask({ kind: "replace", reportId, behaviorId: behavior.id })}
            >
              Choose replacement
            </button>
          ) : null}
          <button
            type="button"
            className={styles.quietButton}
            aria-disabled={busy || withdrawn}
            onClick={unlink}
          >
            Unlink
          </button>
        </div>
      ) : null}
      {write.problem?.place === "notice" ? (
        <div className={styles.rowSaid}>
          <WriteNotice problem={write.problem} />
        </div>
      ) : null}
      {refusal !== null ? (
        <div className={styles.rowSaid}>
          <Beside>{refusal}</Beside>
        </div>
      ) : null}
    </li>
  );
}

function Card({ entry, onlySuperseded }: { entry: Entry; onlySuperseded: boolean }) {
  const { may, ask, mark } = useCampaign();
  const [closed, setClosed] = useState(false);
  // With only the superseded ones shown, every card that has one is open.
  const open = onlySuperseded || !closed;
  const shown = onlySuperseded ? supersededOf(entry) : entry.behaviors;
  const reportId = entry.report.id;
  const meta = reportMeta(entry.report);
  return (
    <article className={styles.card}>
      <div className={styles.cardHead}>
        <div className={styles.cardAbout}>
          <Link to={`/reports/${reportId}`} className={styles.reportTitle}>
            {reportTitle(entry.report)}
          </Link>
          {meta !== "" ? <div className={styles.cardMeta}>{meta}</div> : null}
          <div className={styles.cardMeta}>{linkedLine(entry)}</div>
        </div>
        <button
          type="button"
          className={styles.textButton}
          aria-expanded={open}
          onClick={() => setClosed((before) => !before)}
        >
          {open ? "Hide behaviors" : "Show behaviors"}
        </button>
      </div>
      {open ? (
        <>
          <ul className={styles.behaviors}>
            {shown.map((behavior) => (
              <BehaviorRow key={behavior.id} entry={entry} behavior={behavior} />
            ))}
          </ul>
          {shown.length === 0 ? (
            <p className={styles.none}>No behaviors linked from this report yet.</p>
          ) : null}
          {may ? (
            <div className={styles.cardFoot}>
              <button
                type="button"
                className={styles.textButton}
                ref={mark(`more:${reportId}`)}
                onClick={() => ask({ kind: "behaviors", reportId })}
              >
                {linkMoreLabel(entry)}
              </button>
              <button
                type="button"
                className={styles.quietButton}
                onClick={() => ask({ kind: "unlink", reportId })}
              >
                Unlink report and its behaviors
              </button>
            </div>
          ) : null}
        </>
      ) : null}
    </article>
  );
}

export function Linked({
  onlySuperseded,
  toggleSuperseded,
}: {
  onlySuperseded: boolean;
  toggleSuperseded: () => void;
}) {
  const { campaign, may, ask, mark } = useCampaign();
  const counts = linkCounts(campaign.linked);
  const cards = onlySuperseded
    ? campaign.linked.filter((entry) => supersededOf(entry).length > 0)
    : campaign.linked;
  return (
    <section aria-labelledby="campaign-linked" className={styles.linked}>
      <div className={styles.sectionHead}>
        <h2 id="campaign-linked" className={styles.sectionTitle}>
          Linked reports and behaviors
        </h2>
        {may ? (
          <Button ref={mark("link")} onClick={() => ask({ kind: "report" })}>
            Link a report
          </Button>
        ) : null}
      </div>

      {counts.superseded > 0 ? (
        <div role="status" className={styles.superseded}>
          <div className={styles.supersededText}>
            <strong>{supersededWords(counts.superseded)}</strong> The report was extracted again, so
            these links point at the earlier extraction. Re-link them, then draft a new brief.
          </div>
          <button
            type="button"
            className={styles.amberButton}
            aria-pressed={onlySuperseded}
            onClick={toggleSuperseded}
          >
            {onlySuperseded ? "Show all behaviors" : "Show only superseded"}
          </button>
        </div>
      ) : null}

      {campaign.linked.length === 0 ? (
        <p className={styles.nothing}>No report is linked yet.</p>
      ) : null}
      {cards.map((entry) => (
        <Card key={entry.report.id} entry={entry} onlySuperseded={onlySuperseded} />
      ))}
    </section>
  );
}
