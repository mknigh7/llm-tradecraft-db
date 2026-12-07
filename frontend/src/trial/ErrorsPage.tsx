// Trial page: the five places an error is shown (the canvas's Errors
// sheet) and the hook for a page's reads, against requests a test
// answers. For operators. Its writes address row 0, which no service has,
// so against a real service they are refused and change nothing.
import { useState, type FormEvent } from "react";
import { ApiError, getJob, listJobs, retryJob, updateCampaign } from "../api/client";
import { Button } from "../components/Button";
import { JobStateChip } from "../components/Chip";
import { Page, PageTitle } from "../components/Page";
import { Cannot, Field, Overline } from "../components/parts";
import { Beside, Notice, placeWrite, Reading } from "../errors/Reading";
import type { Placed } from "../errors/place";
import { listMode } from "../follow/schedule";
import { useRead } from "../follow/useRead";
import { useCan, useSession } from "../app/session";
import { HeaderSlot } from "../app/Shell";
import { LinkButton } from "../components/Button";
import styles from "./trial.module.css";

export function ErrorsPage() {
  // A page with a list: asked again every 5 seconds while a job shown is
  // queued or running, every 30 otherwise.
  const jobs = useRead((signal) => listJobs(signal), [], {
    poll: (data) => listMode(data.map((job) => job.state)),
  });
  // One thing followed: a 404 for it says that it is gone.
  const [following, setFollowing] = useState(false);
  const job = useRead((signal) => getJob(0, signal), [], { enabled: following });

  // The page stays open under a lesser key or none, so its controls that
  // write are hidden then, as controls a role cannot use are (design 10.1),
  // and nothing more is written (design 8.6).
  const session = useSession();
  const mayWrite = useCan("operator");
  const cannot =
    session.key === null
      ? "No key is in use, so nothing can be changed here."
      : "This key cannot change anything here: an operator key is needed.";

  const [retry, setRetry] = useState<Placed | null>(null);
  const [name, setName] = useState("");
  const [end, setEnd] = useState("");
  const [form, setForm] = useState<Placed | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function retryIt() {
    setRetry(null);
    setDone(null);
    try {
      await retryJob(0);
      setDone("Job 0 was queued again.");
      // After the page's own write it reads again.
      jobs.reload();
    } catch (failure) {
      if (failure instanceof ApiError) setRetry(placeWrite(failure, { from: "control" }));
    }
  }

  async function rename(event: FormEvent) {
    event.preventDefault();
    // Enter in a field submits the form even with its button hidden.
    if (!mayWrite) return;
    setForm(null);
    setDone(null);
    try {
      await updateCampaign(0, { name, period_end: end === "" ? null : end });
      setDone("Campaign 0 was renamed.");
    } catch (failure) {
      if (failure instanceof ApiError) {
        setForm(placeWrite(failure, { from: "form", fields: ["name", "period_end"] }));
      }
    }
  }

  const fields = form?.place === "fields" ? form.fields : {};
  const beside =
    form?.place === "fields" ? form.beside : form?.place === "control" ? form.text : null;
  const notice = [retry, form].find((placed) => placed?.place === "notice");

  return (
    <Page>
      {/* The slot at the right end of the header, where Reports puts "Add report". */}
      <HeaderSlot>
        <LinkButton to="/_trial/pickers">A page's control</LinkButton>
      </HeaderSlot>
      {notice?.place === "notice" ? <Notice head={notice.head} text={notice.text} /> : null}
      <PageTitle lead="The five places an error is shown, and a page's reads.">Errors</PageTitle>

      <section className={styles.section} aria-labelledby="te-list" aria-busy={jobs.busy}>
        <Overline id="te-list">A list that is followed</Overline>
        <Reading read={jobs} name="the trial of errors">
          {(data) => (
            <>
              <ul className={styles.rows} data-testid="jobs">
                {data.map((row) => (
                  <li key={row.id}>
                    #{row.id} {row.kind} <JobStateChip state={row.state} error={row.error} />
                  </li>
                ))}
              </ul>
              {data.length === 0 ? <p className={styles.line}>No jobs.</p> : null}
            </>
          )}
        </Reading>
        <div className={styles.toolbar}>
          <Button onClick={jobs.reload}>Read again</Button>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="te-one">
        <Overline id="te-one">One thing that is followed</Overline>
        {following ? (
          <Reading read={job} subject="Job 0">
            {(data) => (
              <p className={styles.line} data-testid="job">
                #{data.id} {data.kind} <JobStateChip state={data.state} error={data.error} />
              </p>
            )}
          </Reading>
        ) : (
          <div className={styles.toolbar}>
            <Button onClick={() => setFollowing(true)}>Follow job 0</Button>
          </div>
        )}
      </section>

      <section className={styles.section} aria-labelledby="te-control">
        <Overline id="te-control">A control</Overline>
        {mayWrite ? (
          <div className={styles.toolbar}>
            <Button onClick={retryIt}>Retry job 0</Button>
            {retry?.place === "control" ? <Beside>{retry.text}</Beside> : null}
          </div>
        ) : (
          <Cannot>{cannot}</Cannot>
        )}
      </section>

      <section className={styles.section} aria-labelledby="te-form">
        <Overline id="te-form">A form</Overline>
        <form className={styles.form} onSubmit={rename} noValidate>
          <Field label="Name" error={fields["name"]}>
            {(control) => (
              <input
                {...control}
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </Field>
          <Field label="Period end" error={fields["period_end"]} help="A date, as 2026-11-30.">
            {(control) => (
              <input
                {...control}
                type="text"
                value={end}
                onChange={(event) => setEnd(event.target.value)}
              />
            )}
          </Field>
          {mayWrite ? (
            <div className={styles.toolbar}>
              {beside !== null ? <Beside>{beside}</Beside> : null}
              <Button variant="primary" type="submit">
                Rename campaign 0
              </Button>
            </div>
          ) : (
            <Cannot>{cannot}</Cannot>
          )}
        </form>
      </section>

      {done !== null ? (
        <p className={styles.line} role="status" data-testid="done">
          {done}
        </p>
      ) : null}
    </Page>
  );
}
