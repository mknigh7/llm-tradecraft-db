// A feed's page (the canvas's Feed artboard; design 6.12): how the feed
// is set and read, what it brought in over the last four or thirteen
// weeks, and its articles with what became of each. Address
// `feeds/{id}`; open to every role, the switches, the interval, the
// delete and the articles to operators.
//
// The page reads `GET /feeds/{id}`, `GET /feeds/stats?weeks=13&feed_id=`
// and `GET /feeds` (for the service's settings alone): once, when the
// tab is seen again, and after its own writes. The articles
// (Articles.tsx) are followed, and when one of them changes the feed and
// its counts are read again. Every change of the feed is
// `PATCH /feeds/{id}` with the one field changed; of the answer, which
// is the whole feed, only that field and the read planned are taken, so
// that two changes made one after another cannot undo each other on the
// page.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { useNavigate, useParams } from "react-router";
import {
  feedStats,
  getFeed,
  listFeeds,
  updateFeed,
  type Feed,
  type FeedPatch,
} from "../api/client";
import { useQuery } from "../app/address";
import { useCan, useSession } from "../app/session";
import { Button } from "../components/Button";
import { Chip } from "../components/Chip";
import { Loading, Page } from "../components/Page";
import { BackLink, Cannot } from "../components/parts";
import { UnsavedWarning } from "../components/UnsavedWarning";
import { saidOf, SaidNotice, SaidRefusal, type Said } from "../campaigns/forms";
import type { Placed } from "../errors/place";
import { ReadNotice, ReadProblem, Under, usePlaced } from "../errors/Reading";
import { useRead } from "../follow/useRead";
import { utcMinute } from "../jobs/words";
import { useReloadKept } from "../review/shared";
import { useShown, type Asked } from "../write/shown";
import { fieldsOf, useWriter, WriteBeside, WriteNotice } from "../write/write";
import { Articles } from "./Articles";
import { Chart } from "./Chart";
import { DeleteDialog } from "./DeleteDialog";
import styles from "./feed.module.css";
import { IntakeNotice, PeriodControl, Switch, Told } from "./parts";
import {
  addressOf,
  autoNote,
  backfillWords,
  counted,
  EVERY_HELP,
  EVERY_REFUSED,
  everyWords,
  INTAKE_OFF,
  MAX_MINUTES,
  MIN_MINUTES,
  NOT_FOR_AGGREGATOR,
  readChip,
  readFacts,
  readFailure,
  readGroup,
  readItem,
  readMinutes,
  readPeriod,
  savedWords,
  tilesOf,
  WEEKS,
  weeksOf,
  writePeriod,
} from "./words";

const ALL = { label: "All feeds", to: "/feeds" };
const NOT_DELETED = "The feed was not deleted.";
/** The fields a change of the feed may send, one at a time. */
type Changed = "enabled" | "auto_confirm" | "poll_minutes";

function FeedBody({ id }: { id: number }) {
  const may = useCan("operator");
  const session = useSession();
  const navigate = useNavigate();
  const [params, change] = useQuery();
  const period = useMemo(() => readPeriod(params), [params]);
  const group = useMemo(() => readGroup(params), [params]);
  const named = useMemo(() => readItem(params), [params]);

  // The requests for the feed, counted: an answer says which it is.
  const asks = useRef(0);
  const read = useRead<Asked<Feed>>(
    (signal) => {
      const asked = ++asks.current;
      return getFeed(id, signal).then((value) => ({ value, asked }));
    },
    [id],
  );
  const stats = useRead((signal) => feedStats({ weeks: WEEKS, feed_id: id }, signal), [id]);
  // The service's settings, for what the page says of a read and of
  // automatic confirmation. The page works without them.
  const settings = useRead((signal) => listFeeds(signal), [], { revisit: false });
  const intake = settings.data?.intake ?? null;
  const reload = useReloadKept(read);
  const reloadStats = useReloadKept(stats);
  const { value: feed, amend, guard, withdrawn } = useShown(read, asks, reload);

  // This feed's page was left: an answer that comes afterwards is not
  // for the page shown now.
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);

  const [deleting, setDeleting] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const tell = useCallback((what: string, placed: Placed) => setSaid(saidOf(what, placed)), []);
  // One change of the feed at a time, and where its refusal is said.
  const [acted, setActed] = useState<Changed | null>(null);
  const write = useWriter({ what: "The feed was not changed.", may, stale: reload, tell });
  // The delete is the page's: the dialog can be closed and opened again
  // while it is under way, and sends it once.
  // A feed that is not found any more is read again, and the page says
  // so. Its place is the dialog while that is open: a refusal that comes
  // while it is closed is said on the page (`tell`), and one that was
  // said in the dialog is not said again.
  const removing = useWriter({
    what: NOT_DELETED,
    scope: deleting ? "dialog" : "page",
    may,
    stale: reload,
    tell,
  });
  // Before the page leaves by itself for Feeds: that is not asked about.
  const [leaving, setLeaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [refusedDraft, setRefusedDraft] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const changeButton = useRef<HTMLButtonElement>(null);
  const everyInput = useRef<HTMLInputElement>(null);
  const focusChange = useRef(false);
  useEffect(() => {
    if (editing) everyInput.current?.select();
    else if (focusChange.current) {
      focusChange.current = false;
      changeButton.current?.focus();
    }
  }, [editing]);

  const onArticles = useCallback(() => {
    reload();
    reloadStats();
  }, [reload, reloadStats]);

  /** Sends one changed field; `then` is told when the service has stored it. */
  const send = (field: Changed, body: FeedPatch, then?: () => void) => {
    setActed(field);
    setSaid(null);
    write.run(() => guard(() => updateFeed(id, body)), {
      origin:
        field === "poll_minutes"
          ? { from: "form", fields: ["poll_minutes"], needs: "operator" }
          : { from: "control", needs: "operator" },
      done: (answer) => {
        // Only what was changed, and the read planned: the answer is the
        // whole feed as it was when this request was served.
        amend((before) => ({
          ...before,
          [field]: answer[field],
          next_poll_at: answer.next_poll_at,
        }));
        then?.();
        reload();
      },
    });
  };

  const placed = usePlaced(read, { subject: `Feed ${id}` });
  if (placed?.place === "page") {
    return (
      <Page>
        <ReadProblem read={read} subject={`Feed ${id}`} back={ALL} />
      </Page>
    );
  }
  if (feed === undefined) return <Page>{placed?.place === "key" ? null : <Loading />}</Page>;

  const can = may && !withdrawn;
  const problem = (field: Changed) => (acted === field ? write.problem : null);
  const every = everyWords(feed.poll_minutes);
  const backfill = backfillWords(feed.backfill_limit);
  const reading = readChip(feed);
  const failure = readFailure(feed);
  const facts = readFacts(feed, intake);
  const weeks = stats.data === undefined ? null : weeksOf(stats.data, id);
  const everyError = refusedDraft ?? fieldsOf(problem("poll_minutes"))["poll_minutes"] ?? null;

  const saveEvery = () => {
    if (!can || write.busy) return;
    const minutes = readMinutes(draft);
    if (minutes === null) {
      setRefusedDraft(EVERY_REFUSED);
      return;
    }
    setRefusedDraft(null);
    if (minutes === feed.poll_minutes) {
      focusChange.current = true;
      setEditing(false);
      return;
    }
    send("poll_minutes", { poll_minutes: minutes }, () => {
      focusChange.current = true;
      setEditing(false);
      setSaved(true);
    });
  };
  const cancelEvery = () => {
    focusChange.current = true;
    setEditing(false);
    setRefusedDraft(null);
    write.clear();
  };
  const keyEvery = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault();
      saveEvery();
    } else if (event.key === "Escape") {
      event.preventDefault();
      cancelEvery();
    }
  };

  return (
    <main className={styles.page}>
      {/* An interval that was typed and not saved (design 8.6). */}
      <UnsavedWarning
        when={editing && !leaving && draft.trim() !== String(feed.poll_minutes)}
      />
      <BackLink to="/feeds">Feeds</BackLink>
      <ReadNotice read={read} />
      <ReadNotice read={stats} beside />
      <SaidNotice said={said} />
      {acted !== "poll_minutes" || !editing ? <WriteNotice problem={write.problem} /> : null}
      {intake?.feeds_enabled === false ? <IntakeNotice>{INTAKE_OFF}</IntakeNotice> : null}

      <section aria-labelledby="feed-name" className={styles.top}>
        <div className={styles.about}>
          <div className={styles.nameLine}>
            <h1 id="feed-name" className={styles.title}>
              {feed.name}
            </h1>
            <span className={styles.kind}>{feed.kind}</span>
            <Chip tone={feed.enabled ? "green" : "faint"} light>
              {feed.enabled ? "enabled" : "disabled"}
            </Chip>
          </div>
          <div className={styles.address}>{addressOf(feed, may)}</div>
          {feed.notes !== null && feed.notes.trim() !== "" ? (
            <p className={styles.notes}>{feed.notes}</p>
          ) : null}
        </div>
        {can ? (
          <div className={styles.switchBox}>
            <Switch
              framed
              checked={feed.enabled}
              busy={write.busy}
              onChange={(to) => send("enabled", { enabled: to })}
            >
              {feed.enabled ? "Enabled" : "Disabled"}
            </Switch>
            <WriteBeside problem={problem("enabled")} />
          </div>
        ) : null}
      </section>
      <SaidRefusal said={said} />

      {feed.enabled ? null : (
        <Told>
          This feed is disabled. It is not read until it is enabled again; its articles and reports
          stay.
        </Told>
      )}

      <div className={styles.panels}>
        <section aria-labelledby="feed-settings" className={styles.panel}>
          <h2 id="feed-settings" className={styles.overline}>
            Settings
          </h2>
          <div className={styles.setting}>
            <div className={styles.settingText}>
              <div id="feed-auto" className={styles.settingName}>
                Confirm articles in scope automatically
              </div>
              <div className={styles.settingNote}>
                {feed.kind === "aggregator"
                  ? NOT_FOR_AGGREGATOR
                  : autoNote(feed.auto_confirm, intake)}
              </div>
            </div>
            {feed.kind === "aggregator" || !can ? (
              <span className={styles.word}>{feed.auto_confirm ? "On" : "Off"}</span>
            ) : (
              <Switch
                checked={feed.auto_confirm}
                busy={write.busy}
                labelledBy="feed-auto"
                onChange={(to) => send("auto_confirm", { auto_confirm: to })}
              >
                {feed.auto_confirm ? "On" : "Off"}
              </Switch>
            )}
            <WriteBeside problem={problem("auto_confirm")} />
          </div>
          <dl className={styles.facts}>
            <div className={`${styles.fact} ${styles.every}`}>
              <dt id="feed-every">Read every</dt>
              <dd className={styles.everyValue}>
                {editing ? (
                  <div className={styles.everyForm}>
                    <div className={styles.everyRow}>
                      <input
                        ref={everyInput}
                        type="number"
                        min={MIN_MINUTES}
                        max={MAX_MINUTES}
                        className={
                          everyError !== null
                            ? `${styles.minutes} ${styles.refused}`
                            : styles.minutes
                        }
                        aria-labelledby="feed-every"
                        aria-describedby={
                          everyError !== null
                            ? "feed-every-help feed-every-error"
                            : "feed-every-help"
                        }
                        aria-invalid={everyError !== null ? true : undefined}
                        value={draft}
                        // What is being saved is what was typed when "Save" was pressed.
                        readOnly={write.busy}
                        onChange={(event) => {
                          setDraft(event.target.value);
                          setRefusedDraft(null);
                          write.clear();
                        }}
                        onKeyDown={keyEvery}
                      />
                      <span className={styles.unit}>minutes</span>
                      {can ? (
                        <Button variant="primary" aria-disabled={write.busy} onClick={saveEvery}>
                          Save
                        </Button>
                      ) : null}
                      <Button onClick={cancelEvery}>Cancel</Button>
                      <WriteBeside problem={problem("poll_minutes")} />
                    </div>
                    <div id="feed-every-help" className={styles.settingNote}>
                      {EVERY_HELP}
                    </div>
                    {everyError !== null ? (
                      <Under id="feed-every-error">{everyError}</Under>
                    ) : null}
                    {/* What was typed stays to be read when the key can no longer save it. */}
                    {can ? null : (
                      <Cannot>
                        {session.key === null
                          ? "No key is in use, so the interval cannot be saved."
                          : "This key cannot save the interval: an operator key is needed."}
                      </Cannot>
                    )}
                    <WriteNotice problem={problem("poll_minutes")} />
                  </div>
                ) : (
                  <div className={styles.everyRead}>
                    <span>
                      <span className={styles.mono}>{every.text}</span>
                      <span className={styles.beside}> {every.also}</span>
                    </span>
                    {can ? (
                      <button
                        ref={changeButton}
                        type="button"
                        className={styles.change}
                        aria-label="Change how often the feed is read"
                        onClick={() => {
                          setDraft(String(feed.poll_minutes));
                          setRefusedDraft(null);
                          setSaved(false);
                          write.clear();
                          setEditing(true);
                        }}
                      >
                        Change
                      </button>
                    ) : null}
                  </div>
                )}
                {saved && !editing ? (
                  <div role="status" className={styles.saved}>
                    {savedWords(feed, intake)}
                  </div>
                ) : null}
              </dd>
            </div>
            <div className={styles.fact}>
              <dt>First read judged</dt>
              <dd>
                <span className={styles.mono}>{backfill.value}</span>
                <span className={styles.beside}> {backfill.note}</span>
              </dd>
            </div>
            <div className={`${styles.fact} ${styles.lastFact}`}>
              <dt>Added</dt>
              <dd className={styles.mono}>{utcMinute(feed.created_at)}</dd>
            </div>
          </dl>
          {can ? (
            <div className={styles.remove}>
              <div className={styles.settingText}>
                <div className={styles.settingName}>Delete this feed</div>
                <div className={styles.settingNote}>
                  Removes the feed with its articles and the verdicts on them. Its reports stay.
                </div>
              </div>
              <Button variant="danger" onClick={() => setDeleting(true)}>
                Delete feed
              </Button>
            </div>
          ) : null}
        </section>

        <section aria-labelledby="feed-reading" className={styles.panel}>
          <div className={styles.readingHead}>
            <h2 id="feed-reading" className={styles.overline}>
              Reading
            </h2>
            <Chip tone={reading.tone} light className={styles.small}>
              {reading.chip}
            </Chip>
          </div>
          {failure !== null ? (
            <div className={styles.readFailure}>
              {failure.code !== null ? (
                <div>
                  <Chip tone="redJob" light className={styles.small}>
                    {failure.code}
                  </Chip>
                </div>
              ) : null}
              <p className={styles.failureText}>{failure.text}</p>
              <p className={styles.settingNote}>
                A failed read waits a full interval before the next. Nothing is lost: entries still
                in the feed are picked up when it answers again.
              </p>
            </div>
          ) : null}
          <dl className={styles.facts}>
            {facts.map((fact, index) => (
              <div
                key={fact.key}
                className={
                  index === facts.length - 1 ? `${styles.fact} ${styles.lastFact}` : styles.fact
                }
              >
                <dt>{fact.key}</dt>
                <dd>
                  <span className={styles.mono}>{fact.value}</span>
                  <span className={styles.beside}> {fact.note}</span>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      <section aria-labelledby="feed-counts" className={styles.counts}>
        <div className={styles.countsHead}>
          <h2 id="feed-counts" className={styles.heading}>
            What this feed brought in
          </h2>
          <PeriodControl
            period={period}
            onPick={(next) => change((before) => writePeriod(next, before))}
          />
        </div>
        {weeks === null ? (
          stats.error === null ? (
            <Loading what="Loading the counts…" />
          ) : null
        ) : (
          <>
            <dl className={styles.tiles}>
              {tilesOf(counted(weeks, period), period).map((tile) => (
                <div key={tile.key} className={styles.tile}>
                  <dt>{tile.key}</dt>
                  <dd className={styles.tileValue}>{tile.value}</dd>
                  <dd className={styles.tileNote}>{tile.note}</dd>
                </div>
              ))}
            </dl>
            <Chart weeks={weeks} period={period} />
          </>
        )}
      </section>

      {may ? (
        <Articles
          feedId={id}
          group={group}
          named={named}
          change={change}
          onChanged={onArticles}
          tell={tell}
        />
      ) : (
        <section aria-labelledby="feed-articles" className={styles.articles}>
          <h2 id="feed-articles" className={styles.heading}>
            Articles and their reports
          </h2>
          <p className={styles.articlesLead}>
            The articles of a feed and the verdicts on them are shown to operator keys.
          </p>
        </section>
      )}

      <DeleteDialog
        open={deleting && can}
        feed={feed}
        may={can}
        write={removing}
        changing={write.busy}
        onClose={() => {
          // A refusal that was read here is not kept for the next time.
          removing.clear();
          setDeleting(false);
        }}
        onDisable={() => {
          if (write.busy) return;
          removing.clear();
          setDeleting(false);
          send("enabled", { enabled: false });
        }}
        onDeleted={() => {
          // Only while this feed's page is the one shown.
          if (left.current) return;
          flushSync(() => setLeaving(true));
          void navigate("/feeds", { state: { deletedFeed: { name: feed.name } } });
        }}
      />
    </main>
  );
}

export function FeedPage() {
  const id = Number(useParams()["id"]);
  // A page of its own for each feed: nothing of one feed's page, and no
  // answer to a request it made, reaches another's.
  return <FeedBody key={id} id={id} />;
}
