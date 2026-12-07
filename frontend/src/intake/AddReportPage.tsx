// Add a report (the canvas's AddReport artboard; design 6.10). Address
// `reports/new`; for submitter and operator keys.
//
// The page reads `GET /reports?limit=5` for "Added recently", followed as
// a page with a list (design 8.6). It writes `POST /reports/url` (a JSON
// body) or `POST /reports/upload` (the file itself as the body, its name
// and the details as query parameters), once for each press of "Add
// report", and never again by itself. What is typed and the file chosen
// are the page's own state: they are in no address, and they stay when
// the key stops working.
import { useEffect, useId, useRef, useState, type DragEvent, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { Link } from "react-router";
import {
  ApiError,
  listReports,
  submitReportUpload,
  submitReportUrl,
  type Submission,
} from "../api/client";
import { useCan, useSession } from "../app/session";
import { Button } from "../components/Button";
import { ReportStateChip } from "../components/Chip";
import { Loading, PageTitle } from "../components/Page";
import { BackLink, Cannot, Overline } from "../components/parts";
import { UnsavedWarning } from "../components/UnsavedWarning";
import { passes } from "../errors/place";
import { ReadNotice, Under } from "../errors/Reading";
import { listMode } from "../follow/schedule";
import { useNow, useRead } from "../follow/useRead";
import { fieldsOf, useWriter, WriteBeside, WriteNotice } from "../write/write";
import {
  addedWords,
  FILE_FIELDS,
  LINK_FIELDS,
  linkBody,
  linkRefusal,
  NO_DETAILS,
  NO_FILE,
  NOT_SUPPORTED,
  RECENT,
  recentMeta,
  sizeRefusal,
  SNIFF_BYTES,
  STEPS,
  supported,
  uploadQuery,
  type Details,
  type Source,
} from "./intake";
import styles from "./intake.module.css";

/** What the form says of a file before it is sent: its size, then its
    kind, read from its first bytes. */
async function fileRefusal(file: File): Promise<string | null> {
  const size = sizeRefusal(file.size);
  if (size !== null) return size;
  const head = new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer());
  return supported(head) ? null : NOT_SUPPORTED;
}

/** A refusal that can only be about the file (its size, the time it
    took to arrive) is given the file's field, so that it is shown under
    it. Decided by the code, as every placement is. */
function aboutTheFile(failure: unknown): unknown {
  if (
    failure instanceof ApiError &&
    (failure.code === "too_large" || failure.code === "timeout") &&
    failure.fields.length === 0
  ) {
    return new ApiError(
      failure.status,
      failure.code,
      failure.message,
      [{ field: "file", message: failure.message }],
      failure.retryAfter,
    );
  }
  return failure;
}

type Added = Submission & { source: Source };

export function AddReportPage() {
  const session = useSession();
  const may = useCan("submitter");
  const operator = useCan("operator");
  const ids = useId();

  const recent = useRead((signal) => listReports({ limit: RECENT }, signal), [], {
    poll: (rows) => listMode(rows.map((row) => row.latest_job?.state)),
  });

  const [source, setSource] = useState<Source>("link");
  const [url, setUrl] = useState("");
  const [details, setDetails] = useState<Details>(NO_DETAILS);
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  // What the form itself refuses, under the field it is about.
  const [own, setOwn] = useState<{ url?: string; file?: string }>({});
  const [added, setAdded] = useState<Added | null>(null);
  // "Add another" starts an empty form: the inputs are made anew.
  const [round, setRound] = useState(0);
  // The file is looked at between the press and the request.
  const looking = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const addedTitle = useRef<HTMLHeadingElement>(null);
  const sourceButtons = useRef<HTMLDivElement>(null);
  const focusForm = useRef(false);
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);

  const write = useWriter({ what: "The report was not added.", may });
  const refused = fieldsOf(write.problem);

  // The list is read again after a report was added, unless it waits to
  // try again after a failure: that wait is kept.
  const waits = useRef(false);
  useEffect(() => {
    waits.current = recent.retryAt !== null;
  });
  const reload = recent.reload;

  useEffect(() => {
    if (added !== null) addedTitle.current?.focus();
  }, [added]);
  useEffect(() => {
    if (!focusForm.current) return;
    focusForm.current = false;
    sourceButtons.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
  }, [round]);

  const typed =
    added === null &&
    (url.trim() !== "" ||
      file !== null ||
      details.title.trim() !== "" ||
      details.publisher.trim() !== "" ||
      details.published_on !== "");
  // "Cancel" leaves without being asked about what was typed.
  const [leaving, setLeaving] = useState(false);

  function changed() {
    write.clear();
  }

  function choose(next: File | null) {
    setFile(next);
    setOwn((before) => ({ ...before, file: undefined }));
    changed();
  }

  function dropped(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setOver(false);
    const first = event.dataTransfer.files[0];
    if (first === undefined) return;
    // The field shows the file as if it had been chosen there.
    const input = fileInput.current;
    if (input !== null) {
      try {
        const one = new DataTransfer();
        one.items.add(first);
        input.files = one.files;
      } catch {
        // A browser that cannot fill the field: the page still has the file.
      }
    }
    choose(first);
  }

  function done(answer: Submission, from: Source) {
    setAdded({ ...answer, source: from });
    setUrl("");
    setDetails(NO_DETAILS);
    setFile(null);
    setOwn({});
    if (!waits.current) reload();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (write.busy || looking.current || !may) return;
    if (source === "link") {
      const refusal = linkRefusal(url);
      if (refusal !== null) {
        setOwn({ url: refusal });
        return;
      }
      setOwn({});
      write.run(() => submitReportUrl(linkBody(url, details)), {
        origin: { from: "form", fields: LINK_FIELDS, needs: "submitter" },
        done: (answer) => done(answer, "link"),
      });
      return;
    }
    if (file === null) {
      setOwn({ file: NO_FILE });
      return;
    }
    looking.current = true;
    let refusal: string | null;
    try {
      refusal = await fileRefusal(file);
    } catch {
      refusal = "The file could not be read.";
    } finally {
      looking.current = false;
    }
    // The page was left while the file was looked at: nothing is sent.
    if (left.current) return;
    if (refusal !== null) {
      setOwn({ file: refusal });
      return;
    }
    setOwn({});
    write.run(
      () =>
        submitReportUpload(uploadQuery(file.name, details), file).catch((failure: unknown) => {
          throw aboutTheFile(failure);
        }),
      {
        origin: { from: "form", fields: FILE_FIELDS, needs: "submitter" },
        done: (answer) => done(answer, "file"),
      },
    );
  }

  const urlError = own.url ?? refused["url"];
  const fileError = own.file ?? refused["file"] ?? refused["filename"];
  const detail = (name: keyof Details) => ({
    value: details[name],
    "aria-invalid": refused[name] !== undefined ? (true as const) : undefined,
    "aria-describedby": refused[name] !== undefined ? `${ids}-${name}-error` : undefined,
    onChange: (event: { target: { value: string } }) => {
      const value = event.target.value;
      setDetails((before) => ({ ...before, [name]: value }));
      changed();
    },
  });
  const detailError = (name: keyof Details) =>
    refused[name] !== undefined ? <Under id={`${ids}-${name}-error`}>{refused[name]}</Under> : null;
  const now = useNow();
  // The report just added, as the list has it now: its state moves on.
  const addedState =
    added === null
      ? null
      : (recent.data?.find((row) => row.id === added.report.id)?.state ?? added.report.state);

  return (
    <main className={styles.page}>
      <UnsavedWarning when={typed && !leaving} />
      <ReadNotice read={recent} beside />
      <WriteNotice problem={write.problem} />
      <BackLink to="/reports">Reports</BackLink>
      <PageTitle lead="Give a link or a file. The text is converted to Markdown and then waits for you to confirm it. No model sees it before that.">
        Add a report
      </PageTitle>

      <div className={styles.columns}>
        <div className={styles.column}>
          {added === null ? (
            <form
              key={round}
              aria-label="New report"
              className={styles.form}
              noValidate
              onSubmit={(event) => void submit(event)}
            >
              <div role="group" aria-label="Source" className={styles.source} ref={sourceButtons}>
                {(
                  [
                    ["link", "From a link"],
                    ["file", "Upload a file"],
                  ] as const
                ).map(([name, label]) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={source === name}
                    className={
                      source === name
                        ? `${styles.sourceButton} ${styles.sourceOn}`
                        : styles.sourceButton
                    }
                    onClick={() => {
                      setSource(name);
                      changed();
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className={styles.field} hidden={source !== "link"}>
                <label htmlFor={`${ids}-url`} className={styles.mainLabel}>
                  Report link
                </label>
                <input
                  id={`${ids}-url`}
                  type="url"
                  placeholder="https://"
                  className={
                    urlError !== undefined ? `${styles.link} ${styles.refused}` : styles.link
                  }
                  aria-invalid={urlError !== undefined ? true : undefined}
                  aria-describedby={
                    urlError !== undefined ? `${ids}-url-help ${ids}-url-error` : `${ids}-url-help`
                  }
                  value={url}
                  onChange={(event) => {
                    setUrl(event.target.value);
                    setOwn((before) => ({ ...before, url: undefined }));
                    changed();
                  }}
                />
                <span id={`${ids}-url-help`} className={styles.help}>
                  The page or file at the link is downloaded once and a snapshot is stored, so the
                  report survives if the link dies.
                </span>
                {urlError !== undefined ? <Under id={`${ids}-url-error`}>{urlError}</Under> : null}
              </div>

              <div className={styles.field} hidden={source !== "file"}>
                <label htmlFor={`${ids}-file`} className={styles.mainLabel}>
                  Report file
                </label>
                <div
                  className={[
                    styles.well,
                    over ? styles.wellOver : "",
                    fileError !== undefined ? styles.refused : "",
                  ]
                    .filter((name) => name !== "")
                    .join(" ")}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setOver(true);
                  }}
                  onDragLeave={() => setOver(false)}
                  onDrop={dropped}
                >
                  <span className={styles.wellLead}>Drop a file here, or choose one</span>
                  <span id={`${ids}-file-help`} className={styles.help}>
                    HTML, PDF, plain text or Markdown, up to 100 MiB. The type is read from the
                    content, not from the file name.
                  </span>
                  <input
                    id={`${ids}-file`}
                    ref={fileInput}
                    type="file"
                    accept=".html,.htm,.pdf,.txt,.md,.markdown"
                    className={styles.file}
                    aria-invalid={fileError !== undefined ? true : undefined}
                    aria-describedby={
                      fileError !== undefined
                        ? `${ids}-file-help ${ids}-file-error`
                        : `${ids}-file-help`
                    }
                    onChange={(event) => choose(event.target.files?.[0] ?? null)}
                  />
                </div>
                <span className={styles.help}>
                  An uploaded file has no source link; the file name is kept with the report.
                </span>
                {fileError !== undefined ? (
                  <Under id={`${ids}-file-error`}>{fileError}</Under>
                ) : null}
              </div>

              <fieldset className={styles.details}>
                <legend className={styles.legend}>
                  Details <span className={styles.legendNote}>· optional, editable later</span>
                </legend>
                <div className={styles.field}>
                  <label htmlFor={`${ids}-title`} className={styles.label}>
                    Title
                  </label>
                  <input
                    id={`${ids}-title`}
                    type="text"
                    className={
                      refused["title"] !== undefined
                        ? `${styles.input} ${styles.refused}`
                        : styles.input
                    }
                    {...detail("title")}
                  />
                  {detailError("title")}
                </div>
                <div className={styles.pair}>
                  <div className={styles.publisher}>
                    <label htmlFor={`${ids}-publisher`} className={styles.label}>
                      Publisher
                    </label>
                    <input
                      id={`${ids}-publisher`}
                      type="text"
                      className={
                        refused["publisher"] !== undefined
                          ? `${styles.input} ${styles.refused}`
                          : styles.input
                      }
                      {...detail("publisher")}
                    />
                    {detailError("publisher")}
                  </div>
                  <div className={styles.published}>
                    <label htmlFor={`${ids}-published`} className={styles.label}>
                      Published on
                    </label>
                    <input
                      id={`${ids}-published`}
                      type="date"
                      className={
                        refused["published_on"] !== undefined
                          ? `${styles.date} ${styles.refused}`
                          : styles.date
                      }
                      {...detail("published_on")}
                    />
                    {detailError("published_on")}
                  </div>
                </div>
              </fieldset>

              <div className={styles.foot}>
                {may ? (
                  <>
                    <WriteBeside problem={write.problem} />
                    <Link to="/reports" className={styles.cancel} onClick={() => {
                        // Before the link is followed, so that it is not asked about.
                        flushSync(() => setLeaving(true));
                      }}>
                      Cancel
                    </Link>
                    <button type="submit" className={styles.add} aria-disabled={write.busy}>
                      Add report
                    </button>
                  </>
                ) : (
                  <>
                    <Cannot>
                      {session.key === null
                        ? "No key is in use, so no report can be added."
                        : "This key cannot add a report: a submitter or operator key is needed."}
                    </Cannot>
                    {session.key === null ? (
                      <Button onClick={session.ask}>Enter a key</Button>
                    ) : null}
                  </>
                )}
              </div>
            </form>
          ) : (
            <section role="status" aria-label="Report added" className={styles.added}>
              <div className={styles.addedHead}>
                <h2 className={styles.addedTitle} tabIndex={-1} ref={addedTitle}>
                  Report added
                </h2>
                {addedState !== null ? <ReportStateChip state={addedState} /> : null}
              </div>
              <p className={styles.addedText}>{addedWords(added.source)}</p>
              <div className={styles.addedActions}>
                {operator ? (
                  <Link to="/review" className={styles.toQueue}>
                    Go to review queue
                  </Link>
                ) : null}
                {may ? (
                  <Button
                    onClick={() => {
                      focusForm.current = true;
                      setAdded(null);
                      setRound((count) => count + 1);
                    }}
                  >
                    Add another
                  </Button>
                ) : null}
                {operator ? (
                  <Link to={`/jobs?job=${added.job.id}`} className={styles.toJob}>
                    Open the job
                  </Link>
                ) : null}
              </div>
            </section>
          )}

          <section aria-labelledby={`${ids}-next`} className={styles.next}>
            <div className={styles.nextHead}>
              <h2 id={`${ids}-next`} className={styles.nextTitle}>
                What happens next
              </h2>
              <span className={styles.help}>
                Steps marked "you" stop and wait in the review queue. Feeds using a submitter API
                key go through the same review.
              </span>
            </div>
            <ol className={styles.steps}>
              {STEPS.map((step, index) => (
                <li
                  key={step.title}
                  className={step.you ? `${styles.step} ${styles.stepYou}` : styles.step}
                >
                  <div className={styles.stepHead}>
                    <span aria-hidden="true" className={styles.stepNumber}>
                      {index + 1}
                    </span>
                    <span className={styles.stepTitle}>{step.title}</span>
                  </div>
                  <div className={styles.stepText}>
                    <span className={styles.who}>{step.you ? "you" : "automatic"}</span> ·{" "}
                    {step.what}
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section aria-labelledby={`${ids}-recent`} className={styles.recent}>
            <div className={styles.recentHead}>
              <Overline id={`${ids}-recent`}>Added recently</Overline>
              <Link to="/reports" className={styles.all}>
                All reports
              </Link>
            </div>
            <div className={styles.rows} aria-busy={recent.busy}>
              {recent.data === undefined ? (
                recent.error !== null &&
                !passes(recent.error) &&
                recent.error.code !== "unauthenticated" ? (
                  <p className={styles.none} role="alert">
                    {recent.error.message}
                  </p>
                ) : recent.error === null && session.key !== null ? (
                  <div className={styles.none}>
                    <Loading />
                  </div>
                ) : (
                  <p className={styles.none}>The reports are not read yet.</p>
                )
              ) : recent.data.length === 0 ? (
                <p className={styles.none}>No reports yet.</p>
              ) : (
                recent.data.map((report) => (
                  <div key={report.id} className={styles.row}>
                    <div className={styles.rowText}>
                      <div className={styles.rowTitle}>{report.title ?? `Report ${report.id}`}</div>
                      <div className={styles.rowMeta}>{recentMeta(report, now)}</div>
                    </div>
                    <ReportStateChip state={report.state} className={styles.rowChip} />
                    {operator && report.state === "awaiting_review" ? (
                      <Link to={`/review/${report.id}/text`} className={styles.review}>
                        Review text
                      </Link>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
