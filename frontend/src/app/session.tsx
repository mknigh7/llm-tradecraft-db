// The key in use and whose it is (design 8.6, 10.1, and section 12, "The
// key and failing reads in the frontend"). One provider at the root holds:
// the key of the tab, the answer of `GET /keys/current` for it (the role
// decides what is shown), whether the key was lost to a 401 in this tab,
// and whether the key dialog is open.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { currentKey, type CurrentKey } from "../api/client";
import { getKey, onKeyChange, onKeyNeeded, setKey } from "../api/key";
import { useFollowed, type Read } from "../follow/useRead";
import { allows, type Role } from "./routes";

export type Session = {
  /** The key of the tab, or null. */
  key: string | null;
  /** Whose key it is. Kept after the key is lost, so that the page under
      the key dialog stays as it was. Null until the service has said. */
  who: CurrentKey | null;
  /** The read of `who` for a key that was in the tab when it was opened. */
  reading: Read<CurrentKey>;
  /** The key was refused in this tab and none has replaced it. */
  lost: boolean;
  /** The key dialog is open. */
  asking: boolean;
  ask: () => void;
  dismiss: () => void;
  /** Takes a key the service has just accepted, with its answer. */
  accept: (key: string, who: CurrentKey) => void;
  /** Counts the keys accepted: a page reads again when it changes. */
  epoch: number;
  /** Whether the key in use may do what needs `role`. False without a key. */
  can: (role: Role) => boolean;
};

const Context = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(Context);
  if (session === null) throw new Error("useSession is used outside the session");
  return session;
}

/** Whether the key in use may do what needs `role`: a page hides the
    controls it may not use and says why text cannot be saved. */
export function useCan(role: Role): boolean {
  return useSession().can(role);
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const key = useSyncExternalStore(onKeyChange, getKey);
  // The answer for a key, with the key it is for.
  const [known, setKnown] = useState<{ key: string; who: CurrentKey } | null>(null);
  const [lost, setLost] = useState(false);
  const [asking, setAsking] = useState(false);
  const [epoch, setEpoch] = useState(0);

  // A key that leaves the tab was refused by the service (the client
  // drops it on a 401, and nothing else removes one): the key dialog
  // opens over the page, which stays (design 8.6).
  useEffect(
    () =>
      onKeyChange(() => {
        if (getKey() !== null) return;
        setLost(true);
        setAsking(true);
      }),
    [],
  );

  // Something on the page tried a request after the key was lost and the
  // dialog was closed: the request was held back, and the dialog opens
  // again, since nothing can be read or written until a key is entered.
  useEffect(
    () =>
      onKeyNeeded(() => {
        setLost((was) => {
          if (was) setAsking(true);
          return was;
        });
      }),
    [],
  );

  // A key that was in the tab already: whose it is. A key typed into the
  // form arrives with its answer and is not asked about again.
  const unknown = key !== null && known?.key !== key;
  const reading = useFollowed((signal) => currentKey(signal), [key], {
    enabled: unknown,
    revisit: false,
  });
  const current =
    key === null ? null : known?.key === key ? known.who : (reading.data ?? null);
  // The last answer, whatever became of its key.
  const [last, setLast] = useState<CurrentKey | null>(null);
  if (current !== null && current !== last) setLast(current);

  const accept = useCallback((accepted: string, who: CurrentKey) => {
    setKnown({ key: accepted, who });
    setLost(false);
    setAsking(false);
    setEpoch((count) => count + 1);
    setKey(accepted);
  }, []);
  const ask = useCallback(() => setAsking(true), []);
  const dismiss = useCallback(() => setAsking(false), []);

  const who = key !== null ? current : last;
  const session = useMemo<Session>(
    () => ({
      key,
      who,
      reading,
      lost,
      asking,
      ask,
      dismiss,
      accept,
      epoch,
      can: (role) => key !== null && who !== null && allows(who.role, role),
    }),
    [key, who, reading, lost, asking, ask, dismiss, accept, epoch],
  );
  return <Context.Provider value={session}>{children}</Context.Provider>;
}
