// The details panel of a report (the canvas's ReportDetail, "Report
// details"): quality, entities, techniques, curation (campaigns, cluster,
// tags) and the record. On every tab; `panel=details` in the address.
//
// For an operator it also changes the report: the score override (`PATCH
// /reports/{id}`), the cluster (`PUT /reports/{id}/cluster`), the tags
// (`POST /reports/{id}/tags`, `DELETE /reports/{id}/tags/{tag_id}`), and it
// opens the campaigns dialog and the mapping dialog. Escape closes a form
// of the panel that is open before it closes the panel.
import { useEffect, useId, useState, type FormEvent } from "react";
import { Link } from "react-router";
import {
  addReportTag,
  removeReportTag,
  setReportCluster,
  updateReport,
  type Cluster,
} from "../api/client";
import { Button } from "../components/Button";
import { Drawer, DrawerBody } from "../components/Drawer";
import { countOf, formatQuality } from "../components/formats";
import type { Read } from "../follow/useRead";
import {
  SCORE_REFUSED,
  scoreOf,
  withCluster,
  withOverride,
  withoutTag,
  withTags,
} from "./changes";
import { InPlace } from "./InPlace";
import type { ReportView } from "./ReportShell";
import styles from "./report.module.css";
import { TagForm } from "./TagForm";
import {
  clusterMeta,
  entityChips,
  linkedSummary,
  manageLabel,
  mapState,
  qualityLine,
  qualitySentence,
  recordExtraction,
  recordReport,
  reportTitle,
  tagText,
  TECHNIQUES_SHOWN,
  techniquesHeading,
  unresolvedCount,
  unresolvedWords,
} from "./words";
import {
  fieldsOf,
  useFocusByName,
  useUnsaved,
  useWrite,
  WriteBeside,
  WriteNotice,
  Writes,
} from "./write";

/** A form of the panel: whether it is open, the way to open and close
    it, and the ref of the button that opens it (it gets the focus back). */
type FormProps = {
  open: boolean;
  show: (open: boolean) => void;
  opener: (element: HTMLElement | null) => void;
};

function OverrideForm({ view, close }: { view: ReportView; close: () => void }) {
  const { id, report, amend, reload } = view;
  const [start] = useState(() => formatQuality(report.quality_override ?? report.quality ?? 0));
  const [text, setText] = useState(start);
  const [refused, setRefused] = useState<string | null>(null);
  const write = useWrite("The score was not changed.");
  const field = useId();
  useUnsaved("override", text !== start);

  function send(override: number | null) {
    setRefused(null);
    write.run(() => updateReport(id, { quality_override: override }), {
      origin: { from: "form", fields: ["quality_override"], needs: "operator" },
      done: (_, here) => {
        amend((before) => withOverride(before, override));
        reload("report");
        if (here) close();
      },
    });
  }

  function save(event: FormEvent) {
    event.preventDefault();
    const score = scoreOf(text);
    if (score === null) {
      write.clear();
      setRefused(SCORE_REFUSED);
      return;
    }
    send(score);
  }

  const under = refused ?? fieldsOf(write.problem)["quality_override"] ?? null;
  return (
    <>
      <WriteNotice problem={write.problem} />
      <form className={styles.override} onSubmit={save} noValidate>
        <label className={styles.scoreLabel} htmlFor={field}>
          Score, 0 to 1
          <input
            id={field}
            type="number"
            min="0"
            max="1"
            step="0.01"
            className={under !== null ? `${styles.input} ${styles.invalid}` : styles.input}
            aria-invalid={under !== null ? true : undefined}
            aria-describedby={under !== null ? `${field}-error` : undefined}
            value={text}
            onChange={(event) => setText(event.target.value)}
            autoFocus
          />
        </label>
        <Writes>
          <Button type="submit" aria-disabled={write.busy}>
            Save
          </Button>
          <Button
            aria-disabled={write.busy}
            onClick={() => {
              // Nothing to clear: the form closes, as it does after a save.
              if (report.quality_override === null) close();
              else send(null);
            }}
          >
            Clear override
          </Button>
        </Writes>
        {under !== null ? (
          <span role="alert" id={`${field}-error`} className={styles.formError}>
            {under}
          </span>
        ) : null}
        <WriteBeside problem={write.problem} />
      </form>
    </>
  );
}

function Override({ view, operator, open, show, opener }: FormProps & { view: ReportView; operator: boolean }) {
  // Under a key that may not change the score, a form that is open stays
  // with what was typed; nothing opens one.
  if (!operator && !open) return null;
  return (
    <>
      <button
        type="button"
        ref={opener}
        className={styles.textButton}
        aria-expanded={open}
        onClick={() => show(!open)}
      >
        Override score
      </button>
      {open ? <OverrideForm view={view} close={() => show(false)} /> : null}
    </>
  );
}

function ClusterOptions({
  view,
  clusters,
  close,
}: {
  view: ReportView;
  clusters: Read<Cluster[]>;
  close: () => void;
}) {
  const { id, report, amend, reload } = view;
  const write = useWrite("The cluster was not changed.");
  const current = report.cluster;

  function choose(cluster: { id: number; name: string } | null) {
    if ((cluster?.id ?? null) === (current?.id ?? null)) {
      close();
      return;
    }
    write.run(() => setReportCluster(id, cluster?.id ?? null), {
      origin: { from: "control", needs: "operator" },
      done: (_, here) => {
        amend((before) => withCluster(before, cluster));
        reload("report");
        // The numbers of reports changed; a wait of that read is kept.
        if (clusters.retryAt === null) clusters.reload();
        if (here) close();
      },
    });
  }

  return (
    <div role="group" aria-label="Cluster for this report" className={styles.clusterPick}>
      <WriteNotice problem={write.problem} />
      <span className={styles.small}>
        A report belongs to at most one cluster. Choosing one saves at once.
      </span>
      <InPlace read={clusters} what="the clusters">
        {(found) => {
          // The report's own cluster is offered also when it is not among
          // the newest that were read.
          const rows: { id: number; name: string; reports: number | null }[] = [
            ...(current !== null && !found.some((one) => one.id === current.id)
              ? [{ ...current, reports: null }]
              : []),
            ...found,
          ];
          return (
            <>
              {rows.map((cluster) => {
                const on = cluster.id === current?.id;
                return (
                  <button
                    key={cluster.id}
                    type="button"
                    aria-pressed={on}
                    aria-disabled={write.busy}
                    className={on ? `${styles.option} ${styles.optionOn}` : styles.option}
                    onClick={() => choose({ id: cluster.id, name: cluster.name })}
                  >
                    <span className={styles.optionName}>{cluster.name}</span>
                    <span className={styles.optionMeta}>
                      {cluster.reports !== null ? clusterMeta(cluster.reports, on) : ""}
                    </span>
                  </button>
                );
              })}
            </>
          );
        }}
      </InPlace>
      <button
        type="button"
        aria-pressed={current === null}
        aria-disabled={write.busy}
        className={current === null ? `${styles.option} ${styles.optionOn}` : styles.option}
        onClick={() => choose(null)}
      >
        <span className={styles.optionName}>No cluster</span>
        <span className={styles.optionMeta} />
      </button>
      <WriteBeside problem={write.problem} />
      <Link to="/clusters" className={styles.smallLink}>
        Create a cluster on the Clusters page
      </Link>
    </div>
  );
}

function ClusterPick({
  view,
  clusters,
  open,
  show,
  opener,
}: FormProps & { view: ReportView; clusters: Read<Cluster[]> }) {
  return (
    <>
      <Button ref={opener} className={styles.start} aria-expanded={open} onClick={() => show(!open)}>
        {view.report.cluster !== null ? "Change cluster" : "Add to a cluster"}
      </Button>
      {open ? <ClusterOptions view={view} clusters={clusters} close={() => show(false)} /> : null}
    </>
  );
}

/** "Add tag" on a report: the shared form, with the report's write. */
function ReportTagForm({ view, close }: { view: ReportView; close: () => void }) {
  const { id, report, amend, reload } = view;
  const write = useWrite("The tag was not added.");
  const [typed, setTyped] = useState(false);
  useUnsaved("tag", typed);
  return (
    <TagForm
      on="report"
      applied={report.tags}
      write={write}
      onTyped={setTyped}
      close={close}
      add={(tag) =>
        write.run(() => addReportTag(id, tag), {
          origin: { from: "form", fields: ["key", "value"], needs: "operator" },
          done: (tags, here) => {
            amend((before) => withTags(before, tags));
            reload("report");
            if (here) close();
          },
        })
      }
    />
  );
}

function Tags({
  view,
  operator,
  open,
  show,
  opener,
  onRemoved,
}: FormProps & {
  view: ReportView;
  operator: boolean;
  /** A tag was removed, and its button with it: the focus goes on. */
  onRemoved: () => void;
}) {
  const { id, report, amend, reload } = view;
  const write = useWrite("The tag was not removed.");

  function remove(tagId: number) {
    write.run(() => removeReportTag(id, tagId), {
      origin: { from: "control", needs: "operator" },
      done: (_, here) => {
        amend((before) => withoutTag(before, tagId));
        reload("report");
        if (here) onRemoved();
      },
    });
  }

  return (
    <div className={styles.tags}>
      <span className={styles.small}>{report.tags.length > 0 ? "Tags" : "No tags"}</span>
      {report.tags.length > 0 ? (
        <div className={styles.chips}>
          {report.tags.map((tag) => (
            <span key={tag.id} className={styles.tag}>
              <span className={operator ? `${styles.tagText} ${styles.tagRemovable}` : styles.tagText}>
                {tagText(tag)}
              </span>
              {operator ? (
                <button
                  type="button"
                  className={styles.tagRemove}
                  aria-label={`Remove tag ${tagText(tag)}`}
                  aria-disabled={write.busy}
                  onClick={() => remove(tag.id)}
                >
                  Remove
                </button>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}
      <WriteNotice problem={write.problem} />
      <WriteBeside problem={write.problem} />
      {open ? (
        <ReportTagForm view={view} close={() => show(false)} />
      ) : operator ? (
        <Button ref={opener} className={styles.start} onClick={() => show(true)}>
          Add tag
        </Button>
      ) : null}
    </div>
  );
}

type FormName = "override" | "cluster" | "tag";
const CLOSED: Record<FormName, boolean> = { override: false, cluster: false, tag: false };
// The forms of the panel, innermost first: the one Escape closes.
const INNERMOST: readonly FormName[] = ["tag", "cluster", "override"];

export function DetailsPanel({
  view,
  clusters,
  operator,
  rerunnable,
  onPicking,
}: {
  view: ReportView;
  /** The clusters, read while the panel is open: for the number of
      reports in this one, and for the picker. */
  clusters: Read<Cluster[]>;
  operator: boolean;
  /** The report can be mapped again: it is ready and has evidence. */
  rerunnable: boolean;
  /** Told when the cluster picker opens and closes: it needs the clusters. */
  onPicking: (open: boolean) => void;
}) {
  const { report, current, carried } = view;
  const evidence = view.evidence.data;
  const chips = entityChips(evidence, report.actors);
  const unresolved = unresolvedCount(evidence);
  const state = evidence !== undefined ? mapState(evidence, current) : null;
  const members = clusters.data?.find((one) => one.id === report.cluster?.id)?.reports;
  // The forms of the panel that are open. Escape closes the innermost
  // one before it closes the panel, and the button that opened a form
  // gets the focus back.
  const [forms, setForms] = useState(CLOSED);
  const { register, focus } = useFocusByName();
  // A panel that was closed by its address (Back, a behavior opened)
  // opens again with its forms closed.
  const shown = view.open.details;
  const [was, setWas] = useState(shown);
  if (was !== shown) {
    setWas(shown);
    if (!shown) setForms(CLOSED);
  }
  useEffect(() => {
    if (!shown) onPicking(false);
  }, [shown, onPicking]);
  function show(name: FormName, open: boolean) {
    setForms((before) => ({ ...before, [name]: open }));
    if (name === "cluster") onPicking(open);
    if (!open) focus(name);
  }
  const form = (name: FormName): FormProps => ({
    open: forms[name],
    show: (open) => show(name, open),
    opener: register(name),
  });

  return (
    <Drawer
      open={view.open.details}
      onClose={() => {
        setForms(CLOSED);
        onPicking(false);
        view.change((before) => ({ ...before, details: false }));
      }}
      onEscape={() => {
        const open = INNERMOST.find((name) => forms[name]);
        if (open === undefined) return false;
        show(open, false);
        return true;
      }}
      title="Report details"
    >
      <DrawerBody wide>
        <div className={styles.section}>
          <h2 className={styles.sectionHead}>Quality</h2>
          <span className={styles.score}>
            {report.quality !== null ? formatQuality(report.quality) : "—"}
          </span>
          {evidence !== undefined ? (
            <span className={styles.small}>{qualitySentence(evidence, report.summary)}</span>
          ) : null}
          <span className={styles.small}>{qualityLine(report)}</span>
          <Override view={view} operator={operator} {...form("override")} />
        </div>

        <div className={`${styles.section} ${styles.roomy}`}>
          <h2 className={styles.sectionHead}>Entities</h2>
          {chips.length > 0 ? (
            <div className={styles.chips}>
              {chips.map((chip) => (
                <span key={chip} className={styles.entity}>
                  {chip}
                </span>
              ))}
            </div>
          ) : (
            <span className={styles.plain}>No entity is linked</span>
          )}
          {unresolved > 0 ? (
            operator ? (
              <Link to="/review" className={styles.smallLink}>
                {unresolvedWords(unresolved)}
              </Link>
            ) : (
              <span className={styles.small}>{unresolvedWords(unresolved)}</span>
            )
          ) : null}
        </div>

        <div className={`${styles.section} ${styles.roomy}`}>
          <h2 className={styles.sectionHead}>{techniquesHeading(evidence)}</h2>
          {report.techniques.length > 0 ? (
            <div className={styles.chips}>
              {report.techniques.slice(0, TECHNIQUES_SHOWN).map((technique) => (
                <span key={technique} className={styles.technique}>
                  {technique}
                </span>
              ))}
              {report.techniques.length > TECHNIQUES_SHOWN ? (
                <span className={styles.more}>
                  + {report.techniques.length - TECHNIQUES_SHOWN} more
                </span>
              ) : null}
            </div>
          ) : null}
          {state !== null ? (
            <span className={state.warn ? `${styles.small} ${styles.warn}` : styles.small}>
              {state.text}
            </span>
          ) : report.techniques.length === 0 ? (
            <span className={styles.small}>No technique is mapped.</span>
          ) : null}
          {operator && rerunnable ? (
            <Button className={styles.start} onClick={() => view.ask("mapping")}>
              Re-run technique mapping
            </Button>
          ) : null}
        </div>

        <div className={`${styles.section} ${styles.roomy}`}>
          <h2 className={styles.sectionHead}>Curation</h2>
          {report.campaigns.length === 0 ? (
            <span className={styles.plain}>Not linked to a campaign</span>
          ) : (
            <div className={styles.campaigns}>
              <span className={styles.small}>{linkedSummary(report.campaigns.length)}</span>
              {report.campaigns.map((campaign) => (
                <Link key={campaign.id} to={`/campaigns/${campaign.id}`} className={styles.campaign}>
                  {campaign.name}
                </Link>
              ))}
            </div>
          )}
          {operator ? (
            <Button className={styles.start} onClick={() => view.ask("campaigns")}>
              {manageLabel(report.campaigns.length)}
            </Button>
          ) : null}
          <div className={styles.cluster}>
            {report.cluster !== null ? (
              <span className={styles.small}>
                Cluster: <Link to={`/clusters/${report.cluster.id}`}>{report.cluster.name}</Link>
                {members !== undefined ? ` (${countOf(members, "report")})` : null}
              </span>
            ) : (
              <span className={styles.plain}>Not in a cluster</span>
            )}
            {operator ? (
              <ClusterPick view={view} clusters={clusters} {...form("cluster")} />
            ) : null}
          </div>
          <Tags
            view={view}
            operator={operator}
            {...form("tag")}
            onRemoved={() => focus("tag")}
          />
        </div>

        <div className={styles.record}>
          <h2 className={styles.recordHead}>Record</h2>
          <span>{recordReport(report)}</span>
          {evidence !== undefined ? <span>{recordExtraction(evidence, current)}</span> : null}
          {report.duplicates.map((other) => (
            <span key={other.id}>
              same content as{" "}
              <Link to={`/reports/${other.id}`} state={carried}>
                report {other.id}
              </Link>
              {other.title !== null && other.title.trim() !== ""
                ? `, "${reportTitle(other)}"`
                : null}
            </span>
          ))}
        </div>
      </DrawerBody>
    </Drawer>
  );
}
