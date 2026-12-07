// The four dialogs of a campaign's links (the canvas's Campaign artboard,
// `openOnLoad: linkReport`, `linkBehaviors`, `replace`, and the question
// before a report is unlinked).
//
// - "Link a report": the reports the campaign does not have, found by
//   title or publisher (`GET /reports?q=`); "Link N reports" is one `PUT
//   /campaigns/{id}/reports/{rid}` for each, one after another.
// - "Link behaviors": the behaviors of the report's published evidence
//   that are not linked (`GET /reports/{rid}/evidence`); one `PUT
//   /campaigns/{id}/behaviors/{bid}` for each chosen one.
// - "Choose a replacement": the same list, one to choose; the chosen
//   behavior is linked and then the superseded one unlinked, so that a
//   failure between the two leaves the campaign with both.
// - "Unlink this report?": `PUT …/reports/{rid}` with `linked: false`,
//   which takes the report's behavior links with it.
//
// When a request of several fails, what was stored before it is on the
// page at once and the campaign is read again.
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import {
  getEvidence,
  linkCampaignBehavior,
  linkCampaignReport,
  listReports,
  type BehaviorOut,
  type ReportRow,
} from "../api/client";
import { Button } from "../components/Button";
import { ReportStateChip } from "../components/Chip";
import { Dialog } from "../components/Dialog";
import { useRead } from "../follow/useRead";
import { InPlace } from "../report/InPlace";
import { useReloadKept } from "../review/shared";
import { useWriter, WriteBeside, WriteNotice } from "../write/write";
import styles from "./campaign.module.css";
import { useCampaign } from "./CampaignPage";
import { Sends } from "./forms";
import form from "./forms.module.css";
import {
  ALL_LINKED,
  ALL_LINKED_REPLACE,
  available,
  behaviorMeta,
  linesWords,
  linkBehaviorsLabel,
  linkReportsLabel,
  notReadyWords,
  PICK_LIMIT,
  pickCount,
  pickEmpty,
  pickLabel,
  reportMeta,
  reportTitle,
  techniqueChips,
  unlinkBody,
  unlinked,
  withBehaviors,
  withoutBehavior,
  withoutReport,
  withReports,
  type Linked,
  type LinkedBehavior,
} from "./words";

type Shared = { onClose: () => void; returnTo: RefObject<HTMLElement | null> };

/** The foot of a dialog that sends: what was refused, "Cancel", and the
    button, which is withdrawn while the page is out of date. */
function Foot({
  problem,
  onClose,
  children,
}: {
  problem: Parameters<typeof WriteBeside>[0]["problem"];
  onClose: () => void;
  children: ReactNode;
}) {
  const { withdrawn } = useCampaign();
  return (
    <div className={form.foot}>
      <WriteBeside problem={problem} />
      <Button variant="quiet" onClick={onClose}>
        Cancel
      </Button>
      <Sends>{withdrawn ? null : children}</Sends>
    </div>
  );
}

// Link a report.

function ReportPicker({ onClose }: { onClose: () => void }) {
  const { id, campaign, may, amend, reload, guard, withdrawn, once, tell } = useCampaign();
  const place = "link-reports";
  const [text, setText] = useState("");
  const [searched, setSearched] = useState("");
  const found = useRead(
    (signal) =>
      listReports(
        searched === "" ? { limit: PICK_LIMIT } : { q: searched, limit: PICK_LIMIT },
        signal,
      ),
    [searched],
  );
  const again = useReloadKept(found);
  // The reports chosen, in the order they were chosen: a search for
  // another text does not take a choice away.
  const [chosen, setChosen] = useState<readonly ReportRow[]>([]);
  const write = useWriter({ what: "The reports were not linked.", may, tell });
  const busy = write.busy || once.pending.has(place);
  // The service said the page is out of date: the list is read again too.
  const refused = useRef(withdrawn);
  useEffect(() => {
    if (withdrawn && !refused.current) again();
    refused.current = withdrawn;
  }, [withdrawn, again]);

  const picked = unlinked(chosen, campaign.linked);
  const isChosen = (row: ReportRow) => picked.some((one) => one.id === row.id);

  function search(event: FormEvent) {
    event.preventDefault();
    setSearched(text.trim());
  }

  function link() {
    if (busy || !may || withdrawn || picked.length === 0) return;
    const end = once.begin(place);
    if (end === null) return;
    const rows = picked;
    write.run(
      () =>
        guard(async () => {
          const stored: ReportRow[] = [];
          try {
            for (const row of rows) {
              await linkCampaignReport(id, row.id, true);
              stored.push(row);
            }
          } catch (failure) {
            if (stored.length > 0) {
              amend((shown) => withReports(shown, stored, new Date().toISOString()));
              reload();
            }
            throw failure;
          }
          return stored;
        }).finally(end),
      {
        origin: { from: "control", needs: "operator" },
        done: (stored, here) => {
          amend((shown) => withReports(shown, stored, new Date().toISOString()));
          reload();
          if (here) onClose();
        },
      },
    );
  }

  return (
    <>
      <WriteNotice problem={write.problem} />
      <form role="search" className={styles.searchRow} onSubmit={search} noValidate>
        <input
          type="search"
          aria-label="Search reports"
          placeholder="Search reports by title or publisher"
          className={styles.searchInput}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <Button type="submit">Search</Button>
      </form>
      <div className={styles.listLabel}>{pickLabel(searched)}</div>
      <div role="group" aria-label="Reports" className={`${styles.pickList} ${styles.labelled}`}>
        <InPlace read={found} what="the reports">
          {(rows: ReportRow[]) => {
            const pool = unlinked(rows, campaign.linked);
            return (
              <>
                {pool.map((row) => {
                  const on = isChosen(row);
                  const meta = reportMeta(row);
                  const count = pickCount(row);
                  return (
                    <button
                      key={row.id}
                      type="button"
                      className={styles.pick}
                      aria-pressed={on}
                      aria-disabled={write.busy}
                      onClick={() => {
                        if (write.busy) return;
                        write.clear();
                        setChosen((before) =>
                          before.some((one) => one.id === row.id)
                            ? before.filter((one) => one.id !== row.id)
                            : [...before, row],
                        );
                      }}
                    >
                      <span className={styles.pickWords}>
                        <span className={styles.pickTitle}>{reportTitle(row)}</span>
                        {meta !== "" ? <span className={styles.pickMeta}>{meta}</span> : null}
                        <span className={styles.pickLine}>
                          <ReportStateChip state={row.state} className={styles.pickState} />
                          {count !== null ? <span>{count}</span> : null}
                        </span>
                      </span>
                      <span className={styles.pickTag}>{on ? "selected" : ""}</span>
                    </button>
                  );
                })}
                {pool.length === 0 ? (
                  <p className={styles.pickEmpty}>{pickEmpty(searched, rows.length)}</p>
                ) : null}
              </>
            );
          }}
        </InPlace>
      </div>
      <Foot problem={write.problem} onClose={onClose}>
        <Button
          variant="primary"
          className={form.go}
          aria-disabled={busy || picked.length === 0}
          onClick={link}
        >
          {linkReportsLabel(picked.length)}
        </Button>
      </Foot>
    </>
  );
}

export function LinkReportDialog({ open, onClose, returnTo }: Shared & { open: boolean }) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      width={640}
      title="Link a report"
      description="Linking a report does not link its behaviors. You choose those next, from the report's card."
      returnTo={returnTo}
    >
      {open ? <ReportPicker onClose={onClose} /> : null}
    </Dialog>
  );
}

// Link behaviors, and choose a replacement.

/** A behavior of the published evidence, to be chosen. */
function BehaviorPick({
  behavior,
  on,
  busy,
  toggle,
}: {
  behavior: BehaviorOut;
  on: boolean;
  busy: boolean;
  toggle: () => void;
}) {
  const lines = linesWords(behavior.sources);
  return (
    <button
      type="button"
      className={styles.pick}
      aria-pressed={on}
      aria-disabled={busy}
      onClick={() => {
        if (!busy) toggle();
      }}
    >
      <span className={styles.pickWords}>
        {behavior.statement}
        <span className={styles.pickLine}>
          {techniqueChips(behavior).map((chip) => (
            <span key={chip} className={styles.technique}>
              {chip}
            </span>
          ))}
          {lines !== "" ? <span>{lines}</span> : null}
        </span>
      </span>
      <span className={styles.pickTag}>{on ? "selected" : ""}</span>
    </button>
  );
}

/** The behaviors a report's published evidence has that the campaign
    does not: read when the dialog opens, and again after a refusal that
    says the page is out of date. A report that is not ready has none
    and is not asked. */
function useAvailable(entry: Linked) {
  const { withdrawn } = useCampaign();
  const ready = entry.report.state === "ready";
  const evidence = useRead((signal) => getEvidence(entry.report.id, signal), [entry.report.id], {
    enabled: ready,
  });
  const again = useReloadKept(evidence);
  const refused = useRef(withdrawn);
  useEffect(() => {
    if (withdrawn && !refused.current) again();
    refused.current = withdrawn;
  }, [withdrawn, again]);
  return { ready, evidence };
}

function BehaviorsPicker({ entry, onClose }: { entry: Linked; onClose: () => void }) {
  const { id, may, amend, reload, guard, withdrawn, once, tell } = useCampaign();
  const reportId = entry.report.id;
  const place = `link-behaviors:${reportId}`;
  const { ready, evidence } = useAvailable(entry);
  const [chosen, setChosen] = useState<ReadonlySet<number>>(() => new Set());
  const write = useWriter({ what: "The behaviors were not linked.", may, tell });
  const busy = write.busy || once.pending.has(place);
  const offered = evidence.data !== undefined ? available(evidence.data.behaviors, entry) : [];
  const picked = offered.filter((behavior) => chosen.has(behavior.id));

  function link() {
    if (busy || !may || withdrawn || picked.length === 0) return;
    const end = once.begin(place);
    if (end === null) return;
    const behaviors = picked;
    write.run(
      () =>
        guard(async () => {
          const stored: BehaviorOut[] = [];
          try {
            for (const behavior of behaviors) {
              await linkCampaignBehavior(id, behavior.id, true);
              stored.push(behavior);
            }
          } catch (failure) {
            if (stored.length > 0) {
              amend((shown) => withBehaviors(shown, reportId, stored, new Date().toISOString()));
              reload();
            }
            throw failure;
          }
          return stored;
        }).finally(end),
      {
        origin: { from: "control", needs: "operator" },
        done: (stored, here) => {
          amend((shown) => withBehaviors(shown, reportId, stored, new Date().toISOString()));
          reload();
          if (here) onClose();
        },
      },
    );
  }

  return (
    <>
      <WriteNotice problem={write.problem} />
      <div role="group" aria-label="Behaviors" className={styles.pickList}>
        {!ready ? (
          <p className={styles.pickEmpty}>{notReadyWords(entry.report.state)}</p>
        ) : (
          <InPlace read={evidence} what="the behaviors">
            {() => (
              <>
                {offered.map((behavior) => (
                  <BehaviorPick
                    key={behavior.id}
                    behavior={behavior}
                    on={chosen.has(behavior.id)}
                    busy={write.busy}
                    toggle={() => {
                      write.clear();
                      setChosen((before) => {
                        const next = new Set(before);
                        if (next.has(behavior.id)) next.delete(behavior.id);
                        else next.add(behavior.id);
                        return next;
                      });
                    }}
                  />
                ))}
                {offered.length === 0 ? <p className={styles.pickEmpty}>{ALL_LINKED}</p> : null}
              </>
            )}
          </InPlace>
        )}
      </div>
      <Foot problem={write.problem} onClose={onClose}>
        <Button
          variant="primary"
          className={form.go}
          aria-disabled={busy || picked.length === 0}
          onClick={link}
        >
          {linkBehaviorsLabel(picked.length)}
        </Button>
      </Foot>
    </>
  );
}

export function LinkBehaviorsDialog({
  entry,
  onClose,
  returnTo,
}: Shared & { entry: Linked | null }) {
  return (
    <Dialog
      open={entry !== null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      width={680}
      title="Link behaviors"
      description={
        <>
          From the current extraction of{" "}
          <span className={styles.inText}>{entry !== null ? reportTitle(entry.report) : ""}</span>,
          in report order. Behaviors already linked to this campaign are not listed.
        </>
      }
      returnTo={returnTo}
    >
      {entry !== null ? (
        <BehaviorsPicker key={entry.report.id} entry={entry} onClose={onClose} />
      ) : null}
    </Dialog>
  );
}

function ReplacePicker({
  entry,
  old,
  onClose,
}: {
  entry: Linked;
  old: LinkedBehavior;
  onClose: () => void;
}) {
  const { id, may, amend, reload, guard, withdrawn, once, tell, focus } = useCampaign();
  const reportId = entry.report.id;
  const place = `replace:${old.id}`;
  const { ready, evidence } = useAvailable(entry);
  const [chosen, setChosen] = useState<number | null>(null);
  const write = useWriter({ what: "The link was not replaced.", may, tell });
  const busy = write.busy || once.pending.has(place);
  const offered = evidence.data !== undefined ? available(evidence.data.behaviors, entry) : [];
  const picked = offered.find((behavior) => behavior.id === chosen) ?? null;

  function replace() {
    if (busy || !may || withdrawn || picked === null) return;
    const end = once.begin(place);
    if (end === null) return;
    const next = picked;
    write.run(
      () =>
        guard(async () => {
          await linkCampaignBehavior(id, next.id, true);
          try {
            await linkCampaignBehavior(id, old.id, false);
          } catch (failure) {
            // The new link is stored and the old one is still there.
            amend((shown) => withBehaviors(shown, reportId, [next], new Date().toISOString()));
            reload();
            throw failure;
          }
          return next;
        }).finally(end),
      {
        origin: { from: "control", needs: "operator" },
        done: (stored, here) => {
          // The superseded row goes, and the button that opened this with it.
          if (here) focus(`more:${reportId}`, "link");
          amend((shown) =>
            withoutBehavior(
              withBehaviors(shown, reportId, [stored], new Date().toISOString()),
              old.id,
            ),
          );
          reload();
          if (here) onClose();
        },
      },
    );
  }

  return (
    <>
      <WriteNotice problem={write.problem} />
      <div className={styles.oldBox}>
        <div className={styles.oldLabel}>Superseded link, from the earlier extraction</div>
        <div className={styles.oldText}>{old.statement}</div>
        <div className={styles.oldMeta}>{behaviorMeta(old)}</div>
      </div>
      <p className={styles.muted}>
        Pick the behavior from the current extraction of{" "}
        <span className={styles.inText}>{reportTitle(entry.report)}</span> that takes its place.
        They are listed in report order.
      </p>
      <div role="group" aria-label="Current behaviors" className={styles.pickList}>
        {!ready ? (
          <p className={styles.pickEmpty}>{notReadyWords(entry.report.state)}</p>
        ) : (
          <InPlace read={evidence} what="the behaviors">
            {() => (
              <>
                {offered.map((behavior) => (
                  <BehaviorPick
                    key={behavior.id}
                    behavior={behavior}
                    on={chosen === behavior.id}
                    busy={write.busy}
                    toggle={() => {
                      write.clear();
                      setChosen(behavior.id);
                    }}
                  />
                ))}
                {offered.length === 0 ? (
                  <p className={styles.pickEmpty}>{ALL_LINKED_REPLACE}</p>
                ) : null}
              </>
            )}
          </InPlace>
        )}
      </div>
      <p className={styles.small}>
        The superseded link is removed from the campaign. Brief versions already drafted keep it;
        draft a new version to use the replacement.
      </p>
      <Foot problem={write.problem} onClose={onClose}>
        <Button
          variant="primary"
          className={form.go}
          aria-disabled={busy || picked === null}
          onClick={replace}
        >
          {picked !== null ? "Replace link" : "Select a behavior"}
        </Button>
      </Foot>
    </>
  );
}

export function ReplaceDialog({
  entry,
  old,
  onClose,
  returnTo,
}: Shared & { entry: Linked | null; old: LinkedBehavior | null }) {
  const open = entry !== null && old !== null;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      width={680}
      title="Choose a replacement"
      returnTo={returnTo}
    >
      {open ? <ReplacePicker key={old.id} entry={entry} old={old} onClose={onClose} /> : null}
    </Dialog>
  );
}

// Unlink a report.

function UnlinkBody({ entry, onClose }: { entry: Linked; onClose: () => void }) {
  const { id, may, amend, reload, guard, withdrawn, once, tell, focus } = useCampaign();
  const reportId = entry.report.id;
  const place = `unlink-report:${reportId}`;
  const write = useWriter({ what: "The report was not unlinked.", may, tell });
  const busy = write.busy || once.pending.has(place);

  function unlink() {
    if (busy || !may || withdrawn) return;
    const end = once.begin(place);
    if (end === null) return;
    write.run(() => guard(() => linkCampaignReport(id, reportId, false)).finally(end), {
      origin: { from: "control", needs: "operator" },
      done: (_, here) => {
        // The card goes, and the button that opened this with it.
        if (here) focus("link");
        amend((shown) => withoutReport(shown, reportId));
        reload();
        if (here) onClose();
      },
    });
  }

  return (
    <>
      <WriteNotice problem={write.problem} />
      <p className={styles.unlinkText}>
        <span className={styles.unlinkTitle}>{reportTitle(entry.report)}</span>{" "}
        {unlinkBody(entry.behaviors.length)}
      </p>
      <p className={styles.small}>Brief versions already drafted keep their content.</p>
      <Foot problem={write.problem} onClose={onClose}>
        <Button variant="primary" className={form.go} aria-disabled={busy} onClick={unlink}>
          Unlink report
        </Button>
      </Foot>
    </>
  );
}

export function UnlinkReportDialog({
  entry,
  onClose,
  returnTo,
}: Shared & { entry: Linked | null }) {
  return (
    <Dialog
      open={entry !== null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      width={520}
      title="Unlink this report?"
      returnTo={returnTo}
    >
      {entry !== null ? <UnlinkBody key={entry.report.id} entry={entry} onClose={onClose} /> : null}
    </Dialog>
  );
}
