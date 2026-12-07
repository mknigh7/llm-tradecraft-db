// The shell every page but the key page sits in: the header as the
// artboards draw it, the gate by role (design 10.1), and what is shown
// while the role is being read. A page draws its own <main>.
import {
  createContext,
  useContext,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Link, Navigate, Outlet, useLocation } from "react-router";
import { Loading, Page, PageState } from "../components/Page";
import { ReadProblem } from "../errors/Reading";
import { useSession } from "./session";
import { admits, navFor, refusal, routeFor, type NavId, type Role } from "./routes";
import styles from "./Shell.module.css";

export function Brand({ link }: { link: boolean }) {
  const name = (
    <>
      tradecraft<span className={styles.mark}>_db</span>
    </>
  );
  // On the key page before any key there is nowhere to go, and the
  // artboard draws the name as text.
  return link ? (
    <Link className={styles.brand} to="/reports" aria-label="tradecraft_db">
      {name}
    </Link>
  ) : (
    <span className={styles.brand}>{name}</span>
  );
}

const SlotContext = createContext<HTMLElement | null>(null);

/** Puts a page's control at the right end of the header. */
export function HeaderSlot({ children }: { children: ReactNode }) {
  const slot = useContext(SlotContext);
  return slot ? createPortal(children, slot) : null;
}

function KeyInUse() {
  const session = useSession();
  if (session.key === null) {
    // The key was refused and the dialog closed: this opens it again.
    return (
      <button
        type="button"
        className={styles.key}
        aria-label="No key in use. Enter a key"
        onClick={session.ask}
      >
        <span className={styles.keyName}>No key</span>
        <span className={styles.noKey}>enter a key</span>
      </button>
    );
  }
  const who = session.who;
  if (who === null) return null;
  return (
    <Link
      className={styles.key}
      to="/key"
      // The name holds the words shown ("e2e-operator operator key"), so
      // that the link can be asked for by what is read on it (WCAG 2.5.3).
      // The space between the two is for the same: it is not drawn.
      aria-label={`Key in use: ${who.name}, ${who.role} key. Open the key page`}
    >
      <span className={styles.keyName}>{who.name}</span>{" "}
      <span className={styles[who.role]}>{who.role} key</span>
    </Link>
  );
}

function Header({
  role,
  current,
  wide,
  slot,
}: {
  role: Role | null;
  current: NavId | null;
  wide: boolean;
  slot: (element: HTMLElement | null) => void;
}) {
  return (
    <header className={styles.header}>
      <div className={wide ? `${styles.bar} ${styles.wide}` : styles.bar}>
        <Brand link />
        <nav aria-label="Main" className={styles.nav}>
          {(role === null ? [] : navFor(role)).map((entry) => (
            <Link
              key={entry.id}
              to={entry.to}
              className={entry.id === current ? `${styles.item} ${styles.current}` : styles.item}
              aria-current={entry.id === current ? "page" : undefined}
            >
              {entry.label}
            </Link>
          ))}
        </nav>
        <KeyInUse />
        <div className={styles.slot} ref={slot} />
      </div>
    </header>
  );
}

export function Shell() {
  const session = useSession();
  const location = useLocation();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const found = routeFor(location.pathname);
  const role = session.who?.role ?? null;
  const allowed = found !== null && role !== null && admits(role, found.route.role, false);
  // The page that was shown at this address stays when the key is
  // replaced by a lesser one (routes.ts, `admits`).
  const [shown, setShown] = useState<string | null>(null);
  if (allowed && shown !== location.pathname) setShown(location.pathname);

  // No key in the tab, and none was lost here: the key page, which
  // remembers the address asked for.
  if (session.key === null && !session.lost) {
    const from = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to="/key" replace state={{ from }} />;
  }
  // /app/ itself is Reports.
  if (location.pathname === "/") return <Navigate to="/reports" replace />;

  let content: ReactNode;
  if (found === null) {
    content = (
      <Page>
        <PageState
          head="Page not found"
          text="Nothing is at this address."
          action={{ label: "All reports", to: "/reports" }}
        />
      </Page>
    );
  } else if (admits(role, found.route.role, shown === location.pathname)) {
    content = <Outlet />;
  } else if (role !== null) {
    content = (
      <Page>
        <PageState
          {...refusal(found.route, role)}
          action={{ label: "All reports", to: "/reports" }}
          second={{ label: "Use a different key", to: "/key", state: { change: true } }}
        />
      </Page>
    );
  } else if (session.key === null) {
    // The key was refused before the service said whose it was. A page
    // open to every role stays under the key dialog; another waits.
    content = found.route.role === "reader" ? <Outlet /> : <Page>{null}</Page>;
  } else if (session.reading.error !== null) {
    content = (
      <Page>
        <ReadProblem read={session.reading} />
      </Page>
    );
  } else {
    content = (
      <Page>
        <Loading />
      </Page>
    );
  }

  return (
    <div className={styles.frame}>
      <Header
        role={role}
        current={found?.route.nav ?? null}
        wide={found?.route.wide === true}
        slot={setSlot}
      />
      <SlotContext.Provider value={slot}>{content}</SlotContext.Provider>
    </div>
  );
}
