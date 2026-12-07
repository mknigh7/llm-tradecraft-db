// "Draft brief version N" (the canvas's Campaign artboard, `openOnLoad:
// draft`): the linked reports to draft from, all included unless some
// are left out, sent as `POST /campaigns/{id}/briefs` with the included
// reports named. The service answers with the queued job, which the page
// then follows as `latest_draft_job`.
import { useState, type RefObject } from "react";
import { draftBrief } from "../api/client";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { underWay } from "../follow/schedule";
import { useWriter, WriteBeside, WriteNotice } from "../write/write";
import styles from "./campaign.module.css";
import { useCampaign } from "./CampaignPage";
import { Sends } from "./forms";
import form from "./forms.module.css";
import { draftChoice, reportTitle, scopeWords, sourceCount, withJob } from "./words";

const PLACE = "draft";

function DraftBody({ onClose }: { onClose: () => void }) {
  const { id, campaign, may, amend, reload, guard, withdrawn, once, tell, started } = useCampaign();
  const [left, setLeft] = useState<ReadonlySet<number>>(() => new Set());
  const write = useWriter({ what: "The brief was not drafted.", may, tell });
  const busy = write.busy || once.pending.has(PLACE);
  const choice = draftChoice(campaign.linked, left);
  // Learned while the dialog is open: a draft was started elsewhere.
  const drafting = underWay(campaign.latest_draft_job?.state);

  function draft() {
    if (busy || !may || withdrawn || drafting || !choice.can) return;
    const end = once.begin(PLACE);
    if (end === null) return;
    const scope = scopeWords(choice.reportIds.length, choice.behaviors);
    write.run(() => guard(() => draftBrief(id, choice.reportIds)).finally(end), {
      origin: { from: "control", needs: "operator" },
      done: (job, here) => {
        started({ jobId: job.id, scope, retried: false });
        amend((shown) => withJob(shown, job));
        reload();
        if (here) onClose();
      },
    });
  }

  return (
    <>
      <WriteNotice problem={write.problem} />
      <div role="group" aria-label="Source reports" className={styles.pickList}>
        {campaign.linked.map((entry) => {
          const included = !left.has(entry.report.id);
          return (
            <button
              key={entry.report.id}
              type="button"
              className={`${styles.pick} ${styles.source}`}
              aria-pressed={included}
              aria-disabled={write.busy}
              onClick={() => {
                // What is sent is what was chosen when it was sent.
                if (write.busy) return;
                write.clear();
                setLeft((before) => {
                  const next = new Set(before);
                  if (included) next.add(entry.report.id);
                  else next.delete(entry.report.id);
                  return next;
                });
              }}
            >
              <span className={styles.pickWords}>
                {reportTitle(entry.report)}
                <span className={styles.pickMeta}>{sourceCount(entry)}</span>
              </span>
              <span className={styles.sourceTag}>{included ? "included" : "left out"}</span>
            </button>
          );
        })}
      </div>
      <ul className={styles.notes}>
        <li>
          Only behaviors linked to this campaign are shown to the model, 200 at most. The model
          writes no citations: each step names its behaviors, and their statements and cited lines
          are read from the reports.
        </li>
        <li>
          The brief will not contain domains, IP addresses, URLs or email addresses; the model is
          asked for placeholders. Command lines, file paths and registry keys are kept.
        </li>
        <li>
          Superseded behaviors are left out. Choose their replacements first if the brief should
          cover them.
        </li>
        <li>
          A draft with a domain, IP address, URL or email address in it is not kept; the job tries
          up to three times.
        </li>
      </ul>
      {drafting ? (
        <p role="status" className={styles.small}>
          A draft is queued or running for this campaign. Another can be started when it has ended.
        </p>
      ) : null}
      <div className={form.foot}>
        <WriteBeside problem={write.problem} />
        <Button variant="quiet" onClick={onClose}>
          Cancel
        </Button>
        <Sends>
          {withdrawn || drafting ? null : (
            <Button
              variant="primary"
              className={form.go}
              aria-disabled={busy || !choice.can}
              onClick={draft}
            >
              {choice.label}
            </Button>
          )}
        </Sends>
      </div>
    </>
  );
}

export function DraftDialog({
  open,
  next,
  onClose,
  returnTo,
}: {
  open: boolean;
  /** The number the new version will have. */
  next: number;
  onClose: () => void;
  returnTo: RefObject<HTMLElement | null>;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(to) => {
        if (!to) onClose();
      }}
      width={560}
      title={`Draft brief version ${next}`}
      description="Choose which linked reports to draft from. All are included unless you leave some out."
      returnTo={returnTo}
    >
      {open ? <DraftBody onClose={onClose} /> : null}
    </Dialog>
  );
}
