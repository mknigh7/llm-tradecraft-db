// "Campaigns for this report" (the canvas's ReportDetail, `linkDialog`):
// the campaigns the report is linked to, and the ones it can be linked
// to. Each "Link" and "Unlink" is one `PUT /campaigns/{id}/reports/{rid}`
// and is saved as it is made. Unlinking a report that has behaviors
// linked in the campaign asks first, since those links go with it.
//
// The linked campaigns are the report's (`campaigns` of `GET
// /reports/{id}`); the others, and every campaign's period, are read
// from `GET /campaigns` when the dialog opens.
import { useState, type RefObject } from "react";
import { Link } from "react-router";
import { linkCampaignReport, listCampaigns, type Campaign } from "../api/client";
import { Button, buttonClass } from "../components/Button";
import { CampaignStatusChip } from "../components/Chip";
import { Dialog, DialogClose } from "../components/Dialog";
import { useRead } from "../follow/useRead";
import { withCampaign } from "./changes";
import { InPlace } from "./InPlace";
import { useReport } from "./ReportShell";
import styles from "./report.module.css";
import {
  availableEmpty,
  availableLabel,
  behaviorLinks,
  behaviorsLinked,
  isOpen,
  pastLabel,
  periodOf,
  unlinkWarning,
  type CampaignRef,
} from "./words";
import {
  CannotWrite,
  useFocusByName,
  useMayWrite,
  useWrite,
  WriteBeside,
  WriteNotice,
} from "./write";

/** How many campaigns are asked for: the service's most. */
const MOST = 200;

type Named = Pick<CampaignRef, "id" | "name" | "status">;

function Body() {
  const { id, report, amend, reload } = useReport();
  const { may } = useMayWrite();
  const listed = useRead((signal) => listCampaigns({ limit: MOST }, signal), []);
  const write = useWrite("The campaign link was not changed.");
  // What the last change came to, the campaign whose unlinking is asked
  // about, and whether the campaigns that are over are shown.
  const [note, setNote] = useState<{ campaign: Named; linked: boolean } | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [showPast, setShowPast] = useState(false);
  // A row that was linked or unlinked is drawn elsewhere: the focus
  // goes with it, or to "Done".
  const { register, focus } = useFocusByName();

  function set(campaign: Named, linked: boolean) {
    setNote(null);
    write.run(() => linkCampaignReport(campaign.id, id, linked), {
      origin: { from: "control", needs: "operator" },
      done: (answer, here) => {
        amend((before) => withCampaign(before, campaign, answer.linked));
        reload("report");
        if (here) {
          setConfirming(null);
          setNote({ campaign, linked: answer.linked });
          focus(`${answer.linked ? "unlink" : "link"}:${campaign.id}`, "done");
        }
      },
    });
  }

  const linked = report.campaigns;
  const periods = new Map((listed.data ?? []).map((one) => [one.id, periodOf(one)]));
  const isLinked = new Set(linked.map((one) => one.id));
  return (
    <>
      <WriteNotice problem={write.problem} />
      {!may ? (
        <div className={styles.formButtons}>
          <CannotWrite />
        </div>
      ) : null}
      {note !== null ? (
        <div role="status" className={styles.linkNote}>
          <span>
            {note.linked ? "Linked to " : "Unlinked from "}
            {note.campaign.name}.
          </span>
          {note.linked ? (
            <Link to={`/campaigns/${note.campaign.id}`} className={styles.linkNoteLink}>
              Open the campaign to choose behaviors
            </Link>
          ) : null}
        </div>
      ) : null}
      <WriteBeside problem={write.problem} />

      {linked.length > 0 ? (
        <>
          <div className={styles.overline}>Linked · {linked.length}</div>
          <div className={styles.campaignList}>
            {linked.map((campaign) => {
              const asking = confirming === campaign.id;
              const links = behaviorLinks(campaign);
              return (
                <div
                  key={campaign.id}
                  className={asking ? `${styles.linkedRow} ${styles.confirming}` : styles.linkedRow}
                >
                  <div className={styles.campaignRow}>
                    <span className={styles.campaignWords}>
                      <Link to={`/campaigns/${campaign.id}`} className={styles.campaignName}>
                        {campaign.name}
                      </Link>
                      <span className={styles.campaignMeta}>
                        <CampaignStatusChip status={campaign.status} className={styles.statusChip} />
                        {periods.has(campaign.id) ? <span>{periods.get(campaign.id)}</span> : null}
                        <span>{behaviorsLinked(campaign)}</span>
                      </span>
                    </span>
                    {may && !asking ? (
                      <Button
                        className={styles.fixed}
                        ref={register(`unlink:${campaign.id}`)}
                        aria-disabled={write.busy}
                        onClick={() => {
                          if (links > 0) {
                            setNote(null);
                            write.clear();
                            setConfirming(campaign.id);
                            focus(`keep:${campaign.id}`);
                          } else set(campaign, false);
                        }}
                      >
                        Unlink
                      </Button>
                    ) : null}
                  </div>
                  {may && asking ? (
                    <div role="alert" className={styles.confirm}>
                      <span className={styles.confirmText}>{unlinkWarning(links)}</span>
                      <Button
                        variant="quiet"
                        ref={register(`keep:${campaign.id}`)}
                        onClick={() => {
                          setConfirming(null);
                          focus(`unlink:${campaign.id}`);
                        }}
                      >
                        Keep linked
                      </Button>
                      <Button
                        variant="danger"
                        aria-disabled={write.busy}
                        onClick={() => set(campaign, false)}
                      >
                        Unlink report
                      </Button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </>
      ) : null}

      <div className={styles.overline}>{availableLabel(showPast)}</div>
      <div className={styles.campaignList}>
        <InPlace read={listed} what="the campaigns">
          {(found: Campaign[]) => {
            const free = found.filter((one) => !isLinked.has(one.id));
            const past = free.filter((one) => !isOpen(one));
            const offered = free.filter((one) => showPast || isOpen(one));
            return (
              <>
                {offered.map((campaign) => (
                  <div key={campaign.id} className={styles.availableRow}>
                    <span className={styles.campaignWords}>
                      <span className={styles.campaignName}>{campaign.name}</span>
                      <span className={styles.campaignMeta}>
                        <CampaignStatusChip status={campaign.status} className={styles.statusChip} />
                        <span>{periodOf(campaign)}</span>
                      </span>
                    </span>
                    {may ? (
                      <button
                        type="button"
                        className={styles.linkButton}
                        ref={register(`link:${campaign.id}`)}
                        aria-label={`Link to ${campaign.name}`}
                        aria-disabled={write.busy}
                        onClick={() => set(campaign, true)}
                      >
                        Link
                      </button>
                    ) : null}
                  </div>
                ))}
                {offered.length === 0 ? (
                  <p className={styles.noProcedures}>{availableEmpty(showPast)}</p>
                ) : null}
                {past.length > 0 ? (
                  <button
                    type="button"
                    className={styles.pastToggle}
                    aria-pressed={showPast}
                    onClick={() => setShowPast((shown) => !shown)}
                  >
                    {pastLabel(showPast, past.length)}
                  </button>
                ) : null}
              </>
            );
          }}
        </InPlace>
      </div>
      <div className={styles.ruledFoot}>
        <Link to="/campaigns" className={styles.footLink}>
          Create a campaign on the Campaigns page
        </Link>
        <span className={styles.grow} />
        <DialogClose ref={register("done")} className={buttonClass("primary", styles.done)}>
          Done
        </DialogClose>
      </div>
    </>
  );
}

export function CampaignsDialog({
  open,
  onClose,
  returnTo,
}: {
  open: boolean;
  onClose: () => void;
  returnTo?: RefObject<HTMLElement | null>;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      width={640}
      title="Campaigns for this report"
      description="Linking the report does not link its behaviors. You choose those on the campaign page. Each change is saved as you make it."
      returnTo={returnTo}
    >
      {open ? <Body /> : null}
    </Dialog>
  );
}
