// The key page, /app/key (the canvas's KeyEntry artboard; design, section
// 12, "The key and failing reads in the frontend"). Its seven states: first
// visit; key refused; too many attempts; key stopped working; and "Key
// accepted" for an operator, a submitter and a reader.
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import type { CurrentKey } from "../api/client";
import { useSession } from "../app/session";
import { Brand } from "../app/Shell";
import shell from "../app/Shell.module.css";
import { Button, buttonClass } from "../components/Button";
import { RoleChip } from "../components/Chip";
import { formatDate } from "../components/formats";
import { placeError } from "../errors/place";
import { useCountdown } from "../follow/useRead";
import { KeyForm } from "./KeyForm";
import styles from "./key.module.css";
import { CAN, destination, HEADING, LEAD, ROLES } from "./words";

type Asked = { from?: unknown; change?: unknown } | null;

function Accepted({
  who,
  asked,
  focus,
  onChange,
}: {
  who: CurrentKey;
  asked: unknown;
  focus: boolean;
  onChange: () => void;
}) {
  const next = destination(asked);
  const link = useRef<HTMLAnchorElement | null>(null);
  // After a key is typed and accepted, Enter goes on.
  useEffect(() => {
    if (focus) link.current?.focus();
  }, [focus]);
  return (
    <section aria-labelledby="ke-ok" className={styles.panel}>
      <h1 id="ke-ok" className={styles.heading}>
        Key accepted
      </h1>
      <dl className={styles.facts}>
        <dt>Name</dt>
        <dd>{who.name}</dd>
        <dt>Prefix</dt>
        <dd className={styles.prefix}>{who.prefix}</dd>
        <dt>Role</dt>
        <dd>
          <RoleChip role={who.role} />
        </dd>
        <dt>Expires</dt>
        <dd>{who.expires_at === null ? "no expiry" : formatDate(who.expires_at)}</dd>
      </dl>
      <p className={styles.lead}>{CAN[who.role]}</p>
      <div className={styles.actions}>
        <Link ref={link} to={next.to} className={buttonClass("primary")}>
          {next.label}
        </Link>
        <Button onClick={onChange}>Use a different key</Button>
      </div>
    </section>
  );
}

/** The key that was in the tab is being asked about, or could not be. */
function Checking() {
  const { reading } = useSession();
  const seconds = useCountdown(reading.retryAt);
  const placed =
    reading.error === null
      ? null
      : placeError(reading.error, { from: "read", shown: false }, reading.busy ? "now" : seconds);
  return (
    <section aria-labelledby="ke-wait" className={styles.panel}>
      <h1 id="ke-wait" className={styles.heading}>
        Checking the key
      </h1>
      {placed !== null && placed.place === "page" ? (
        <>
          <div role="alert" className={styles.problem}>
            {placed.text}
          </div>
          {placed.retries ? (
            <div className={styles.actions}>
              <Button onClick={reading.reload} disabled={reading.busy}>
                {reading.busy ? "Trying" : "Try again now"}
              </Button>
            </div>
          ) : null}
        </>
      ) : (
        <p role="status" className={styles.checking}>
          Asking the service whose key this is.
        </p>
      )}
    </section>
  );
}

export function KeyPage() {
  const session = useSession();
  const asked = useLocation().state as Asked;
  // "Use a different key": the form shows, and the key in use stays until
  // another is accepted.
  const [changing, setChanging] = useState(asked?.change === true);
  // A key was accepted by this form, not found in the tab.
  const [typed, setTyped] = useState(false);
  const entering = session.key === null || changing;

  return (
    <div className={shell.frame}>
      <header className={shell.header}>
        <div className={shell.bar}>
          <Brand link={session.key !== null && session.who !== null} />
        </div>
      </header>
      <main className={styles.main}>
        <div className={styles.column}>
          {entering ? (
            <section aria-labelledby="ke-h" className={styles.panel}>
              <h1 id="ke-h" className={styles.heading}>
                {session.lost ? HEADING.again : HEADING.first}
              </h1>
              <p className={styles.lead}>{session.lost ? LEAD.again : LEAD.first}</p>
              <KeyForm
                focus
                onAccepted={() => {
                  setChanging(false);
                  setTyped(true);
                }}
              >
                {({ problem, field, submit, kept }) => (
                  <>
                    {problem}
                    {field}
                    {submit}
                    {kept}
                  </>
                )}
              </KeyForm>
            </section>
          ) : session.who !== null ? (
            <Accepted
              who={session.who}
              asked={asked?.from}
              focus={typed}
              onChange={() => setChanging(true)}
            />
          ) : (
            <Checking />
          )}

          <section aria-labelledby="ke-roles" className={styles.roles}>
            <h2 id="ke-roles" className={styles.rolesHead}>
              What each role sees
            </h2>
            {ROLES.map((entry) => (
              <div key={entry.role} className={styles.role}>
                <span className={styles.roleName}>{entry.role}</span>
                <span className={styles.roleText}>{entry.text}</span>
              </div>
            ))}
          </section>
        </div>
      </main>
    </div>
  );
}
