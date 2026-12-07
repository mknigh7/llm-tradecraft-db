// A page's query parameters as state it can change at once (design 8.6,
// "Addresses": filters, a search and what a page has open are in the
// address, so that a page can be linked and reloaded).
//
//   const [params, change] = useQuery();
//   change((before) => writeFilters(next(readFilters(before)), before), { replace: true });
//
// The router changes the address a moment after it is asked to. A page
// that drew itself from the router's address alone would, for that
// moment, show and build on the address before: two filter values chosen
// in quick succession would leave one, and a field bound to the address
// would lose what was typed. So the page is drawn from what it last asked
// for, `change` is given the latest parameters whatever has been drawn,
// and the router follows. A change of address that the page did not make
// (Back, a link) is taken up when it arrives; Back and Forward from the
// browser's own address, as they happen.
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router";

export type ChangeQuery = (
  update: (before: URLSearchParams) => URLSearchParams,
  /** `replace` keeps the browser's history as it is. */
  options?: { replace?: boolean },
) => void;

/** How long a change that a move through the history overtook may still
    be drawn by the router and be passed over. */
const LATE_MS = 2000;

export function useQuery(): [URLSearchParams, ChangeQuery] {
  const [routed, setRouted] = useSearchParams();
  // What the history entry carries (where a report was opened from) stays
  // with it when the page changes its own parameters.
  const location = useLocation();
  const carried = location.state as unknown;
  const state = useRef(carried);
  // The page's own address, as the router last drew it.
  const pathname = useRef(location.pathname);
  useEffect(() => {
    state.current = carried;
    pathname.current = location.pathname;
  });
  const [shown, setShown] = useState(routed);
  // The parameters as last asked for, known before anything is drawn.
  const live = useRef(routed);
  // What this page asked the router for and has not yet seen arrive.
  const asked = useRef<string[]>([]);
  // What it asked for and a move through the history overtook.
  const stale = useRef<{ text: string; until: number }[]>([]);

  const text = routed.toString();
  // Where the router was when this was last looked at.
  const seen = useRef(text);
  // Whenever the router's address or what the page asked for changes:
  // where the router is, against what was asked for.
  useEffect(() => {
    const moved = seen.current !== text;
    seen.current = text;
    if (text === live.current.toString()) {
      // The router has caught up with the page.
      asked.current = [];
      return;
    }
    // The router has not moved: the page's change is on its way to it.
    if (!moved) return;
    // It moved to an earlier change of the page's own; the later ones follow.
    if (asked.current.includes(text)) return;
    // It drew, late, a change of the page's own that a move through the
    // history has taken the place of (below).
    const late = stale.current.findIndex((one) => one.text === text && one.until > Date.now());
    if (late !== -1) {
      stale.current.splice(late, 1);
      return;
    }
    // The address was changed from outside the page (Back, a link).
    asked.current = [];
    const next = new URLSearchParams(text);
    live.current = next;
    setShown(next);
  }, [text, shown]);

  // Back and Forward are the browser's own, and the router draws them a
  // moment later too. When one comes before the router has drawn the
  // page's last change, the router goes from the address it had drawn to
  // that same address, draws nothing, and the effect above never runs:
  // the page would stay on the change it made, under the address before
  // it. So a move through the history is taken up from the browser's
  // address as it happens. One to another page is left to the router,
  // which takes this page away.
  useEffect(() => {
    const moved = () => {
      const here = window.location.pathname.replace(/\/+$/, "");
      if (!here.endsWith(pathname.current.replace(/\/+$/, ""))) return;
      const next = new URLSearchParams(window.location.search);
      if (next.toString() === live.current.toString()) return;
      // The router may still draw the changes it had not drawn yet, on
      // its way to this address: for a moment they are known as late.
      const until = Date.now() + LATE_MS;
      stale.current = asked.current.map((text) => ({ text, until }));
      asked.current = [];
      live.current = next;
      setShown(next);
    };
    window.addEventListener("popstate", moved);
    return () => window.removeEventListener("popstate", moved);
  }, []);

  const change = useCallback<ChangeQuery>(
    (update, options) => {
      const next = update(new URLSearchParams(live.current));
      const wanted = next.toString();
      if (wanted === live.current.toString()) return;
      live.current = next;
      asked.current.push(wanted);
      setShown(next);
      void setRouted(next, { replace: options?.replace === true, state: state.current });
    },
    [setRouted],
  );

  return [shown, change];
}
