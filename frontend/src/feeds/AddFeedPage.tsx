// Add a feed (the canvas's AddFeed artboard; design 6.12). Address
// `feeds/new`; for operator keys.
//
// "Check feed" is `POST /feeds/check`, which reads the address once and
// stores nothing; "Add feed" is `POST /feeds`, which adds the feed and
// does not read it. The service adds any address, so the page holds
// "Add feed" back until a check found entries, and sends the address
// that was checked: a check belongs to the address it was sent with, and
// an answer that comes after the address was changed is dropped. Neither
// request is sent again by the page. The page reads `GET /feeds` once,
// for the service's settings alone, so that it promises no read while
// feed intake is off. What is typed is the page's own state and stays
// when the key stops working.
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { Link } from "react-router";
import { checkFeed, createFeed, listFeeds, type Feed, type FeedCheck } from "../api/client";
import { useCan, useSession } from "../app/session";
import { Button, LinkButton } from "../components/Button";
import { Chip } from "../components/Chip";
import { BackLink, Cannot } from "../components/parts";
import { UnsavedWarning } from "../components/UnsavedWarning";
import { Under } from "../errors/Reading";
import { useRead } from "../follow/useRead";
import { fieldsOf, useWriter, WriteBeside, WriteNotice } from "../write/write";
import styles from "./add.module.css";
import { IntakeNotice } from "./parts";
import {
  addedChip,
  addedWords,
  ADDRESS_HELP,
  addressOf,
  autoHelp,
  backfillHelp,
  bare,
  checkWords,
  EMPTY_FORM,
  ENTRIES_SHOWN,
  entriesLabel,
  EVERY_HELP,
  FEED_FIELDS,
  feedBody,
  INTAKE_OFF,
  MAX_BACKFILL,
  MAX_MINUTES,
  MAX_NAME,
  MAX_NOTES,
  MIN_MINUTES,
  NAME_HELP,
  NO_ADDRESS,
  STEPS,
  utcDay,
  type Form,
} from "./words";

/** What is said under the address: the page's own words, or a check's failure. */
type Said = { code: string | null; text: string };
/** A check, with the address it was made of. */
type Checked = { url: string; result: FeedCheck };

export function AddFeedPage() {
  const session = useSession();
  const may = useCan("operator");
  const ids = useId();
  // The service's settings, for what is said of a read. The page works
  // without them.
  const settings = useRead((signal) => listFeeds(signal), [], { revisit: false });
  const intake = settings.data?.intake ?? null;

  const [form, setForm] = useState<Form>(EMPTY_FORM);
  // How often the address was changed: an answer for an earlier one is not for this one.
  const [edit, setEdit] = useState(0);
  const editNow = useRef(0);
  const [asked, setAsked] = useState(-1);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  // What the form refuses itself, under the field it is about.
  const [own, setOwn] = useState<Record<string, string>>({});
  const [added, setAdded] = useState<Feed | null>(null);
  const [leaving, setLeaving] = useState(false);
  const addedTitle = useRef<HTMLHeadingElement>(null);
  const address = useRef<HTMLInputElement>(null);
  const focusAddress = useRef(false);
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);
  useEffect(() => {
    if (added !== null) addedTitle.current?.focus();
    else if (focusAddress.current) {
      focusAddress.current = false;
      address.current?.focus();
    }
  }, [added]);

  const checking = useWriter({ what: "The feed was not checked.", may });
  const adding = useWriter({ what: "The feed was not added.", may });
  // A refusal of a check is of the address it was sent with.
  const checkProblem = asked === edit ? checking.problem : null;
  const refused = { ...fieldsOf(adding.problem), ...own };
  const urlError: Said | null =
    said ??
    (fieldsOf(checkProblem)["url"] !== undefined
      ? { code: null, text: fieldsOf(checkProblem)["url"]! }
      : refused["url"] !== undefined
        ? { code: null, text: refused["url"] }
        : null);

  const set = <K extends keyof Form>(name: K, value: Form[K], field?: string) => {
    // The feed that is being added is the one the form held when it was
    // sent: nothing of it changes until the service has answered.
    if (adding.busy) return;
    setForm((before) => ({ ...before, [name]: value }));
    if (field !== undefined && own[field] !== undefined) {
      setOwn((before) =>
        Object.fromEntries(Object.entries(before).filter(([name]) => name !== field)),
      );
    }
    adding.clear();
  };

  const setUrl = (value: string) => {
    editNow.current += 1;
    setEdit(editNow.current);
    setForm((before) => ({ ...before, url: value }));
    // The check was of another address.
    setChecked(null);
    setSaid(null);
    checking.clear();
    adding.clear();
  };

  function check(event: FormEvent) {
    event.preventDefault();
    // One check at a time, and none while the feed is being added: a
    // press that sends nothing changes nothing of what is shown either.
    if (!may || checking.busy || adding.busy) return;
    const url = form.url.trim();
    if (url === "") {
      setSaid({ code: null, text: NO_ADDRESS });
      return;
    }
    const sent = editNow.current;
    setSaid(null);
    setAsked(sent);
    checking.run(() => checkFeed(url), {
      origin: { from: "form", fields: ["url"], needs: "operator" },
      done: (result, here) => {
        if (!here || sent !== editNow.current) return;
        if (result.failure !== null) {
          setChecked(null);
          setSaid({ code: result.failure.code, text: result.failure.message });
        } else {
          setChecked({ url, result });
        }
      },
    });
  }

  function add(event: FormEvent) {
    event.preventDefault();
    if (!may || checked === null || checked.result.entries === 0) return;
    // The address that was checked, not what the field holds by now.
    const made = feedBody({ ...form, url: checked.url });
    if (made.body === null) {
      setOwn(made.refused);
      return;
    }
    setOwn({});
    const body = made.body;
    adding.run(() => createFeed(body), {
      origin: { from: "form", fields: FEED_FIELDS, needs: "operator" },
      done: (feed) => {
        if (!left.current) setAdded(feed);
      },
    });
  }

  const typed = form.url.trim() !== "" || form.name.trim() !== "" || form.notes.trim() !== "";
  const result = checked?.result ?? null;
  const offered = result !== null && result.entries > 0;
  const words = result === null ? null : checkWords(result);
  const cannot = (
    <>
      <Cannot>
        {session.key === null
          ? "No key is in use, so no feed can be added."
          : "This key cannot add a feed: an operator key is needed."}
      </Cannot>
      {session.key === null ? <Button onClick={session.ask}>Enter a key</Button> : null}
    </>
  );
  const under = (field: string) =>
    refused[field] !== undefined ? <Under id={`${ids}-${field}-error`}>{refused[field]}</Under> : null;
  const invalid = (field: string, help?: string) => ({
    "aria-invalid": refused[field] !== undefined ? (true as const) : undefined,
    "aria-describedby":
      [help, refused[field] !== undefined ? `${ids}-${field}-error` : undefined]
        .filter((id) => id !== undefined)
        .join(" ") || undefined,
  });

  return (
    <main className={styles.page}>
      <UnsavedWarning when={typed && added === null && !leaving} />
      <BackLink to="/feeds">Feeds</BackLink>
      <div>
        <h1 className={styles.title}>Add a feed</h1>
        <p className={styles.lead}>
          Give the address of an RSS or Atom feed and check it. The check reads the feed once and
          stores nothing. A feed can be added only after a check that found entries.
        </p>
      </div>
      {intake?.feeds_enabled === false ? <IntakeNotice>{INTAKE_OFF}</IntakeNotice> : null}
      <WriteNotice problem={checkProblem} />
      <WriteNotice problem={adding.problem} />

      {added === null ? (
        <>
          <section aria-labelledby={`${ids}-s1`} className={styles.step}>
            <h2 id={`${ids}-s1`} className={styles.stepTitle}>
              <span className={styles.stepNumber}>1</span> · Check the address
            </h2>
            <form className={styles.field} noValidate onSubmit={check}>
              <label htmlFor={`${ids}-url`} className={styles.label}>
                Feed address
              </label>
              <div className={styles.addressRow}>
                <input
                  id={`${ids}-url`}
                  ref={address}
                  type="url"
                  placeholder="https://"
                  className={urlError !== null ? `${styles.address} ${styles.refused}` : styles.address}
                  aria-invalid={urlError !== null ? true : undefined}
                  aria-describedby={
                    urlError !== null ? `${ids}-url-help ${ids}-url-error` : `${ids}-url-help`
                  }
                  value={form.url}
                  // The feed that is being added is the one that was checked.
                  readOnly={adding.busy}
                  onChange={(event) => setUrl(event.target.value)}
                />
                {may ? (
                  <button
                    type="submit"
                    className={offered ? styles.again : styles.check}
                    aria-disabled={checking.busy || adding.busy}
                  >
                    {result !== null ? "Check again" : "Check feed"}
                  </button>
                ) : null}
              </div>
              {urlError !== null ? (
                <div role="alert" id={`${ids}-url-error`} className={styles.urlError}>
                  {urlError.code !== null ? (
                    <Chip tone="redJob" light className={styles.code}>
                      {urlError.code}
                    </Chip>
                  ) : null}
                  <span>{urlError.text}</span>
                </div>
              ) : null}
              <span id={`${ids}-url-help`} className={styles.help}>
                {ADDRESS_HELP}
              </span>
              {may ? <WriteBeside problem={checkProblem} /> : cannot}
            </form>

            {result !== null && words !== null ? (
              <div role="status" className={styles.found}>
                <div className={styles.foundHead}>
                  <Chip tone={offered ? "green" : "grey"} light className={styles.code}>
                    {offered ? "a feed" : "an empty feed"}
                  </Chip>
                  <span className={styles.foundTitle}>{words.head}</span>
                </div>
                <p className={styles.foundText}>{words.text}</p>
                {result.newest.length > 0 ? (
                  <div>
                    <h3 className={styles.entriesHead}>{entriesLabel(result)}</h3>
                    <ul className={styles.entries}>
                      {result.newest.slice(0, ENTRIES_SHOWN).map((entry, index) => (
                        // An entry has no ID of its own, and two may share a link.
                        <li key={index} className={styles.entry}>
                          <span className={styles.entryDay}>
                            {utcDay(entry.published_at) || "no date"}
                          </span>
                          <span className={styles.entryText}>
                            <span className={styles.entryTitle}>{entry.title ?? "No title"}</span>
                            <span className={styles.entryLink}>{bare(entry.link)}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>

          {offered && result !== null ? (
            <section aria-labelledby={`${ids}-s2`} className={styles.describe}>
              <h2 id={`${ids}-s2`} className={styles.stepTitle}>
                <span className={styles.stepNumber}>2</span> · Describe the feed
              </h2>
              <form className={styles.form} noValidate onSubmit={add}>
                <div className={styles.field}>
                  <label htmlFor={`${ids}-name`} className={styles.label}>
                    Name
                  </label>
                  <input
                    id={`${ids}-name`}
                    type="text"
                    maxLength={MAX_NAME}
                    className={refused["name"] !== undefined ? `${styles.input} ${styles.refused}` : styles.input}
                    {...invalid("name", `${ids}-name-help`)}
                    value={form.name}
                    readOnly={adding.busy}
                    onChange={(event) => set("name", event.target.value, "name")}
                  />
                  {under("name")}
                  <span id={`${ids}-name-help`} className={styles.help}>
                    {NAME_HELP}
                  </span>
                </div>

                <fieldset className={styles.kinds}>
                  <legend className={styles.legend}>Kind</legend>
                  <div className={styles.cards}>
                    <label className={form.kind === "primary" ? `${styles.card} ${styles.chosen}` : styles.card}>
                      <input
                        type="radio"
                        name={`${ids}-kind`}
                        className={styles.tick}
                        checked={form.kind === "primary"}
                        onChange={() => set("kind", "primary", "kind")}
                      />
                      <span>
                        <span className={styles.cardTitle}>Primary</span>
                        <span className={styles.help}>The publisher's own research.</span>
                      </span>
                    </label>
                    <label className={form.kind === "aggregator" ? `${styles.card} ${styles.chosen}` : styles.card}>
                      <input
                        type="radio"
                        name={`${ids}-kind`}
                        className={styles.tick}
                        checked={form.kind === "aggregator"}
                        onChange={() => {
                          if (adding.busy) return;
                          set("kind", "aggregator", "kind");
                          setForm((before) => ({ ...before, auto: false }));
                        }}
                      />
                      <span>
                        <span className={styles.cardTitle}>Aggregator</span>
                        <span className={styles.help}>
                          News about others' research. Its articles are never confirmed
                          automatically; one in scope waits in review.
                        </span>
                      </span>
                    </label>
                  </div>
                  {under("kind")}
                </fieldset>

                <div>
                  <label
                    className={form.kind === "aggregator" ? `${styles.option} ${styles.notOffered}` : styles.option}
                  >
                    <input
                      type="checkbox"
                      className={styles.tick}
                      checked={form.kind === "primary" && form.auto}
                      disabled={form.kind === "aggregator"}
                      onChange={(event) => set("auto", event.target.checked, "auto_confirm")}
                    />
                    <span>
                      <span className={styles.optionTitle}>Confirm articles in scope automatically</span>
                      <span className={styles.help}>{autoHelp(form.kind)}</span>
                    </span>
                  </label>
                  {under("auto_confirm")}
                </div>

                <div className={styles.pair}>
                  <div className={styles.half}>
                    <label htmlFor={`${ids}-every`} className={styles.label}>
                      Read every
                    </label>
                    <div className={styles.measure}>
                      <input
                        id={`${ids}-every`}
                        type="number"
                        min={MIN_MINUTES}
                        max={MAX_MINUTES}
                        className={
                          refused["poll_minutes"] !== undefined ? `${styles.number} ${styles.refused}` : styles.number
                        }
                        {...invalid("poll_minutes", `${ids}-every-help`)}
                        value={form.every}
                        readOnly={adding.busy}
                        onChange={(event) => set("every", event.target.value, "poll_minutes")}
                      />
                      <span className={styles.unit}>minutes</span>
                    </div>
                    {under("poll_minutes")}
                    <span id={`${ids}-every-help`} className={styles.help}>
                      {EVERY_HELP}
                    </span>
                  </div>
                  <div className={styles.half}>
                    <label htmlFor={`${ids}-back`} className={styles.label}>
                      On the first read, judge the newest
                    </label>
                    <div className={styles.measure}>
                      <input
                        id={`${ids}-back`}
                        type="number"
                        min={0}
                        max={MAX_BACKFILL}
                        className={
                          refused["backfill_limit"] !== undefined ? `${styles.number} ${styles.refused}` : styles.number
                        }
                        {...invalid("backfill_limit", `${ids}-back-help`)}
                        value={form.backfill}
                        readOnly={adding.busy}
                        onChange={(event) => set("backfill", event.target.value, "backfill_limit")}
                      />
                      <span className={styles.unit}>entries</span>
                    </div>
                    {under("backfill_limit")}
                    <span id={`${ids}-back-help`} className={styles.help}>
                      {backfillHelp(form.backfill, result.entries)}
                    </span>
                  </div>
                </div>

                <div className={styles.field}>
                  <label htmlFor={`${ids}-notes`} className={styles.label}>
                    Notes <span className={styles.optional}>· optional</span>
                  </label>
                  <textarea
                    id={`${ids}-notes`}
                    rows={2}
                    maxLength={MAX_NOTES}
                    className={refused["notes"] !== undefined ? `${styles.notes} ${styles.refused}` : styles.notes}
                    {...invalid("notes")}
                    value={form.notes}
                    readOnly={adding.busy}
                    onChange={(event) => set("notes", event.target.value, "notes")}
                  />
                  {under("notes")}
                </div>

                <div>
                  <label className={styles.option}>
                    <input
                      type="checkbox"
                      className={styles.tick}
                      checked={form.enabled}
                      onChange={(event) => set("enabled", event.target.checked, "enabled")}
                    />
                    <span>
                      <span className={styles.optionTitle}>Enabled</span>
                      <span className={styles.help}>
                        Unticked, the feed is added and not read until you enable it on the Feeds
                        page.
                      </span>
                    </span>
                  </label>
                  {under("enabled")}
                </div>

                <div className={styles.foot}>
                  {may ? (
                    <>
                      <WriteBeside problem={adding.problem} />
                      <Link
                        to="/feeds"
                        className={styles.cancel}
                        aria-disabled={adding.busy || undefined}
                        onClick={(event) => {
                          // Not while the feed is being added: the page
                          // that says what came of it would be gone.
                          if (adding.busy) {
                            event.preventDefault();
                            return;
                          }
                          // Before the link is followed, so that it is not asked about.
                          flushSync(() => setLeaving(true));
                        }}
                      >
                        Cancel
                      </Link>
                      <button type="submit" className={styles.add} aria-disabled={adding.busy}>
                        Add feed
                      </button>
                    </>
                  ) : (
                    cannot
                  )}
                </div>
              </form>
            </section>
          ) : null}
        </>
      ) : (
        <section role="status" aria-label="Feed added" className={styles.added}>
          <div className={styles.addedHead}>
            <h2 className={styles.addedTitle} tabIndex={-1} ref={addedTitle}>
              Feed added
            </h2>
            <Chip tone="grey">{addedChip(added)}</Chip>
          </div>
          <div className={styles.addedFeed}>
            <div className={styles.addedName}>{added.name}</div>
            <div className={styles.addedAbout}>
              <span className={styles.kind}>{added.kind}</span>
              <span className={styles.addedAddress}>{addressOf(added, may)}</span>
            </div>
          </div>
          <p className={styles.addedText}>{addedWords(added, intake)}</p>
          <div className={styles.addedActions}>
            <LinkButton variant="primary" to="/feeds" className={styles.toFeeds}>
              Go to feeds
            </LinkButton>
            {may ? (
              <Button
                onClick={() => {
                  focusAddress.current = true;
                  editNow.current += 1;
                  setEdit(editNow.current);
                  setForm(EMPTY_FORM);
                  setChecked(null);
                  setSaid(null);
                  setOwn({});
                  setAdded(null);
                }}
              >
                Add another
              </Button>
            ) : null}
          </div>
        </section>
      )}

      <section aria-labelledby={`${ids}-next`} className={styles.next}>
        <h2 id={`${ids}-next`} className={styles.nextTitle}>
          What happens to its articles
        </h2>
        <ol className={styles.steps}>
          {STEPS.map((step, index) => (
            <li key={step.title} className={styles.nextStep}>
              <div className={styles.nextHead}>
                <span aria-hidden="true" className={styles.nextNumber}>
                  {index + 1}
                </span>
                <span className={styles.nextName}>{step.title}</span>
              </div>
              <div className={styles.help}>{step.what}</div>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
