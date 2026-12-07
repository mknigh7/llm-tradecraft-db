// A brief's page (the canvas's Brief artboard): one version of a
// campaign's emulation brief, as it was drafted and never changed, with
// the reports it was drafted from and the behaviors its steps refer to as
// they are now. Address `briefs/{id}`; open to every role, the tags'
// writes to operators.
//
// The page reads `GET /briefs/{id}` once (and when the tab is seen again,
// after its own writes and after a new key; it does not poll), and `GET
// /campaigns/{id}/briefs` for the version before this one. It is made
// anew for each brief, so nothing of one brief is shown, asked for or
// written to under another. `tag` in the address is the tag whose list of
// briefs is open (Tags.tsx).
//
// Everything in a brief is a model's or a report's text and is shown as
// text. The brief carries no Markdown: its prose is plain strings, which
// the export (markdown.ts) escapes for the same reason.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { getBrief, listCampaignBriefs } from "../api/client";
import { useQuery } from "../app/address";
import { useCan } from "../app/session";
import { SaidNotice, saidOf, type Said } from "../campaigns/forms";
import { useOnce } from "../campaigns/once";
import { LinkButton } from "../components/Button";
import { Chip } from "../components/Chip";
import { Loading, Page, PageState } from "../components/Page";
import { BackLink } from "../components/parts";
import { UnsavedWarning } from "../components/UnsavedWarning";
import type { Placed } from "../errors/place";
import { Beside, ReadNotice, ReadProblem, usePlaced } from "../errors/Reading";
import { useRead } from "../follow/useRead";
import { rowId } from "../report/address";
import { useReloadKept } from "../review/shared";
import { useShown, type Asked } from "../write/shown";
import styles from "./brief.module.css";
import { Export } from "./Export";
import { Steps } from "./Steps";
import { Tags } from "./Tags";
import {
  deletedCounts,
  deletedNotice,
  draftedLine,
  metaRows,
  outline,
  previousVersion,
  readTag,
  sourceNote,
  sourceTitle,
  supersededCount,
  supersededNotice,
  titleOf,
  writeTag,
  type Brief,
} from "./words";

const ALL = { label: "All campaigns", to: "/campaigns" };

/** A list of names, each in its box, or "None.". */
function Items({ items }: { items: readonly string[] }) {
  if (items.length === 0) return <p className={styles.none}>None.</p>;
  return (
    <div className={styles.items}>
      {items.map((item, index) => (
        <span key={index} className={styles.item}>
          {item}
        </span>
      ))}
    </div>
  );
}

/** Brings a section into view and gives its heading the focus. The
    address stays as it is: its query says what the page has open. */
function go(id: string) {
  const heading = document.getElementById(id);
  heading?.scrollIntoView({ block: "start" });
  heading?.focus({ preventScroll: true });
}

function BriefView({ id }: { id: number }) {
  const may = useCan("operator");
  // The requests for the brief, counted: an answer says which it is.
  const asks = useRef(0);
  const read = useRead<Asked<Brief>>(
    (signal) => {
      const asked = ++asks.current;
      return getBrief(id, signal).then((value) => ({ value, asked }));
    },
    [id],
  );
  const campaignId = read.data?.value.campaign.id ?? null;
  const versions = useRead((signal) => listCampaignBriefs(campaignId ?? 0, signal), [campaignId], {
    enabled: campaignId !== null,
  });
  const reload = useReloadKept(read);

  // The brief with what the page's writes answered since it was read,
  // and a refusal that says the page is out of date: nothing more is
  // sent until a later read has answered (write/shown.ts).
  const { value: brief, amend, guard, withdrawn } = useShown(read, asks, reload);

  const once = useOnce();
  const [said, setSaid] = useState<Said | null>(null);
  const tell = useCallback((what: string, placed: Placed) => setSaid(saidOf(what, placed)), []);
  const [typed, setTyped] = useState(false);

  const [params, change] = useQuery();
  const tagId = readTag(params);
  const show = useCallback(
    (next: number | null) => {
      setSaid(null);
      change((before) => writeTag(next, before), { replace: true });
    },
    [change],
  );

  // A tag of the address that the brief does not carry (it was taken off,
  // or the address was written by hand) opens nothing and leaves the address.
  const stray = brief !== undefined && params.has("tag") && !brief.tags.some((tag) => tag.id === tagId);
  useEffect(() => {
    if (stray) change((before) => writeTag(null, before), { replace: true });
  }, [stray, change]);

  const placed = usePlaced(read, { subject: `Brief ${id}`, name: "this brief" });
  if (placed?.place === "page") {
    return (
      <Page className={styles.page}>
        <ReadProblem read={read} subject={`Brief ${id}`} name="this brief" back={ALL} />
      </Page>
    );
  }
  if (brief === undefined) {
    return <Page className={styles.page}>{placed?.place === "key" ? null : <Loading />}</Page>;
  }

  const { content } = brief;
  const campaign = `/campaigns/${brief.campaign.id}`;
  const previous = previousVersion(versions.data, brief);
  const superseded = supersededCount(brief);
  const deleted = deletedCounts(brief);
  const supersededWords = supersededNotice(superseded);
  const deletedWords = deletedNotice(deleted.sources, deleted.behaviors);
  const open = tagId === null ? null : (brief.tags.find((tag) => tag.id === tagId) ?? null);

  return (
    <Page className={styles.page}>
      <UnsavedWarning when={typed} />
      <ReadNotice read={read} />
      <ReadNotice read={versions} beside />
      <SaidNotice said={said} />
      <BackLink to={campaign}>{brief.campaign.name}</BackLink>

      <section aria-label="Brief" className={styles.head}>
        <div className={styles.about}>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>{titleOf(brief)}</h1>
            <Chip tone={brief.latest ? "green" : "grey"}>{brief.latest ? "latest" : "earlier"}</Chip>
          </div>
          <div className={styles.drafted}>{draftedLine(brief)}</div>
          <Tags
            brief={brief}
            may={may}
            amend={amend}
            reload={reload}
            guard={guard}
            withdrawn={withdrawn}
            once={once}
            tell={tell}
            unsaved={setTyped}
            open={open}
            show={show}
          />
        </div>
        <div className={styles.actions}>
          {previous !== null ? (
            <LinkButton to={`/briefs/${previous.id}`}>← Version {previous.version}</LinkButton>
          ) : null}
          <LinkButton to={campaign}>All versions</LinkButton>
          <Export brief={brief} />
        </div>
      </section>
      {said?.kind === "refused" ? (
        <div className={styles.said}>
          <Beside>{said.text}</Beside>
        </div>
      ) : null}

      <p role="note" className={styles.note}>
        {brief.notice}
      </p>

      {superseded > 0 ? (
        <div role="status" aria-label="Superseded references" className={styles.warning}>
          <div className={styles.warningText}>
            <strong className={styles.warningStrong}>{supersededWords.strong}</strong>
            {supersededWords.rest}
          </div>
          <Link to={campaign} className={styles.relink}>
            Re-link on the campaign
          </Link>
        </div>
      ) : null}

      {deleted.sources > 0 ? (
        <div role="status" aria-label="Deleted source" className={styles.warning}>
          <div className={styles.warningText}>
            <strong className={styles.deletedStrong}>{deletedWords.strong}</strong>
            {deletedWords.rest}
          </div>
        </div>
      ) : null}

      <div className={styles.columns}>
        <article className={styles.article}>
          <section aria-labelledby="bf-obj">
            <h2 id="bf-obj" tabIndex={-1} className={styles.overline}>
              Objective
            </h2>
            {content.objective.trim() === "" ? (
              <p className={styles.none}>None.</p>
            ) : (
              <p className={styles.objective}>{content.objective}</p>
            )}
          </section>

          <section aria-labelledby="bf-scope" className={styles.scope}>
            <h2 id="bf-scope" tabIndex={-1} className={styles.scopeHead}>
              Actors and tools in scope
            </h2>
            <div>
              <div className={styles.groupLabel}>Actors</div>
              <Items items={content.actors} />
            </div>
            <div>
              <div className={styles.groupLabel}>Tools</div>
              <Items items={content.tools} />
            </div>
          </section>

          <section aria-labelledby="bf-beh">
            <h2 id="bf-beh" tabIndex={-1} className={styles.stepsHead}>
              Behaviors, in order
            </h2>
            <Steps brief={brief} />
          </section>

          <section aria-labelledby="bf-plat">
            <h2 id="bf-plat" tabIndex={-1} className={styles.overline}>
              Platforms
            </h2>
            <Items items={content.platforms} />
          </section>

          <section aria-labelledby="bf-unc">
            <h2 id="bf-unc" tabIndex={-1} className={styles.overline}>
              Uncertainties
            </h2>
            {content.uncertainties.length === 0 ? (
              <p className={styles.none}>None.</p>
            ) : (
              <ul className={styles.list}>
                {content.uncertainties.map((uncertainty, index) => (
                  <li key={index}>{uncertainty}</li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="bf-not">
            <h2 id="bf-not" tabIndex={-1} className={styles.overline}>
              Could not be reproduced
            </h2>
            {content.not_reproduced.length === 0 ? (
              <p className={styles.none}>None.</p>
            ) : (
              <div className={styles.notReproduced}>
                {content.not_reproduced.map((item, index) => (
                  <div key={index} className={styles.notCard}>
                    <div className={styles.what}>{item.what}</div>
                    <div className={styles.why}>
                      <span className={styles.whyLabel}>Why · </span>
                      {item.why}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </article>

        <aside className={styles.aside}>
          <nav aria-label="On this page" className={styles.outline}>
            {outline(content).map((entry) => (
              <a
                key={entry.id}
                href={`#${entry.id}`}
                className={styles.outlineLink}
                onClick={(event) => {
                  event.preventDefault();
                  go(entry.id);
                }}
              >
                {entry.label}
              </a>
            ))}
          </nav>

          <section aria-labelledby="bf-src" className={styles.box}>
            <h2 id="bf-src" className={styles.boxHead}>
              Drafted from
            </h2>
            {brief.source_reports.length === 0 ? <p className={styles.none}>None.</p> : null}
            {brief.source_reports.map((source) => {
              const note = sourceNote(source, brief.referenced_behaviors);
              const title = sourceTitle(source, source.report_id);
              return (
                <div key={source.report_id} className={styles.source}>
                  {source.deleted ? (
                    <div className={styles.sourceGone}>{title}</div>
                  ) : (
                    <Link to={`/reports/${source.report_id}`} className={styles.sourceTitle}>
                      {title}
                    </Link>
                  )}
                  <div
                    className={
                      note.tone === "muted" ? styles.sourceNote : `${styles.sourceNote} ${styles[note.tone]}`
                    }
                  >
                    {note.text}
                  </div>
                </div>
              );
            })}
          </section>

          <section aria-labelledby="bf-meta" className={styles.box}>
            <h2 id="bf-meta" className={styles.metaHead}>
              How it was drafted
            </h2>
            <dl className={styles.meta}>
              {metaRows(brief).map((row) => (
                <div key={row.label} className={styles.metaRow}>
                  <dt className={styles.metaLabel}>{row.label}</dt>
                  <dd className={styles.metaValue}>{row.value}</dd>
                </div>
              ))}
            </dl>
            {may && brief.job_id !== null ? (
              <Link to={`/jobs?job=${brief.job_id}`} className={styles.jobLink}>
                Open the drafting job
              </Link>
            ) : null}
          </section>
        </aside>
      </div>
    </Page>
  );
}

export function BriefPage() {
  const id = rowId(useParams()["id"] ?? "");
  if (id === null) {
    return (
      <Page className={styles.page}>
        <PageState head="This brief was not found" text="No brief has that number." action={ALL} />
      </Page>
    );
  }
  return <BriefView key={id} id={id} />;
}
