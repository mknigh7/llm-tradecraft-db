// The page by Tab alone, for the keyboard tests. `walk`
// presses Tab (or Shift+Tab) from where the focus is to the document's
// last control, and then, when the focus did not start before the first
// control, the other way back to the document's other end; in an open
// dialog, which holds the focus, until the focus is back where the walk
// first stopped. It returns one sentence for each fault; an empty list
// is a pass.
//
// What it holds a page to:
//
// - Every control that is drawn, can be used and takes the focus by Tab
//   (`tabbable`, below) is stopped at, once in a round, in the order of
//   the document: the order drawn. A dialog's content is at the end of
//   the document, and while a dialog is open the page behind it is
//   withdrawn (`inert` or `aria-hidden`), so the round is the dialog's.
// - No link, button or field in use is taken out of the Tab order with
//   `tabindex="-1"`, unless it is a member of a widget whose members
//   the arrows reach (a menu, a list of options).
// - Nothing else is stopped at, with one exception that is measured and
//   not named by browser: a box that only scrolls (some browsers make a
//   scrolling box a Tab stop by themselves).
// - No step leaves the focus where it was (a trap), except inside a
//   date field, whose parts are several stops of one element. (At the
//   end of a dialog the library's guard holds the focus for one frame
//   and hands it to the dialog's first control: the walk waits for it.)
// - No `tabindex` above 0 anywhere.
// - At each stop the focus can be seen: an outline at least a pixel wide
//   that is not transparent, or another box-shadow, border colour or
//   ground than the same element has without the focus (on the control
//   or on one of the two boxes around it: a field drawn by its label).
//   The ring must not be cut away by a box that hides what overflows it,
//   and the control must not lie under something else (a fixed bar).
//
// What it does not measure: whether the ring's colour stands out from
// the ground behind it, and a ring that is cut on some sides only.
import type { Page } from "@playwright/test";
import { CONTROLS } from "./reach";

export type Walked = {
  /** One sentence for each fault. */
  faults: string[];
  /** The controls stopped at, in the order of the walk, as described. */
  stops: string[];
  /** How many controls a round should stop at. */
  expected: number;
};

type Stop = {
  /** The element, by a number of its own: its words may change (a
      figure's label gives way to its picture). 0 for none. */
  id: number;
  /** The place in the round the page should make, -1 for a stranger, -2 for no element. */
  index: number;
  what: string;
  /** A box that scrolls and is no control. */
  scroller: boolean;
  /** Several stops of one element are its own parts (a date field). */
  parts: boolean;
  /** One of the library's guards, which hands the focus on in the next frame. */
  guard: boolean;
  /** Why the focus cannot be seen here, or "". */
  unseen: string;
};

/** Runs in the page: lists the controls a round should stop at, keeps
    them, and measures each as it is without the focus. */
function prepare({ controls, back }: { controls: string; back: boolean }): {
  expected: string[];
  positive: string[];
  taken: string[];
  held: boolean;
} {
  type Kept = { expected: Element[]; plain: Map<Element, string[]> };
  const describe = (element: Element): string => {
    const id = element.id ? `#${element.id}` : "";
    const cls =
      typeof element.className === "string" && element.className !== ""
        ? `.${element.className.split(/\s+/)[0]}`
        : "";
    const label = element.getAttribute("aria-label");
    const text = (label ?? element.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 50);
    return `<${element.tagName.toLowerCase()}${id}${cls}> "${text}"`;
  };
  const signature = (element: Element): string => {
    const style = getComputedStyle(element);
    return [
      style.boxShadow,
      style.borderTopColor,
      style.borderRightColor,
      style.borderBottomColor,
      style.borderLeftColor,
      style.backgroundColor,
      style.outlineStyle === "none" ? "0" : style.outlineWidth,
    ].join("|");
  };
  const around = (element: Element): Element[] => {
    const list = [element];
    for (let up = element.parentElement; up !== null && list.length < 3; up = up.parentElement) {
      if (up === document.body) break;
      list.push(up);
    }
    return list;
  };
  const tabbable = (element: Element): boolean => {
    if (!(element instanceof HTMLElement)) return false;
    if (element.getClientRects().length === 0) return false;
    if (getComputedStyle(element).visibility === "hidden") return false;
    if (element.matches(":disabled")) return false;
    if (element.tabIndex < 0) return false;
    // The library's guards hand the focus on as they get it.
    if (element.hasAttribute("data-base-ui-focus-guard")) return false;
    // A group of radio buttons is one Tab stop, the one that is chosen;
    // the arrows reach the others (Add a feed's "Kind").
    // With none chosen it is the first of the group, or the last when the
    // round is made backwards (the delete dialog of Entities).
    if (
      element instanceof HTMLInputElement &&
      element.type === "radio" &&
      !element.checked &&
      element.name !== ""
    ) {
      const group = [...document.querySelectorAll<HTMLInputElement>("input[type=radio]")].filter(
        (other) => other.name === element.name && other.form === element.form,
      );
      if (group.some((other) => other.checked)) return false;
      if (group.at(back ? -1 : 0) !== element) return false;
    }
    // Behind an open dialog: taken from use by the library.
    if (element.closest('[inert], [aria-hidden="true"]') !== null) return false;
    return true;
  };
  const expected = [...document.body.querySelectorAll(controls)].filter(tabbable);
  const plain = new Map<Element, string[]>();
  for (const element of expected) {
    if (element === document.activeElement) continue;
    plain.set(element, around(element).map(signature));
  }
  (window as unknown as { __walk: Kept }).__walk = { expected, plain };
  const positive = [...document.querySelectorAll("[tabindex]")]
    .filter((element) => element instanceof HTMLElement && element.tabIndex > 0)
    .map(describe);
  // A link, a button or a field that is drawn and in use, and taken out
  // of the Tab order: only a member of a widget whose members the arrows
  // reach (a menu's items, a list's options) may be.
  const taken = [...document.body.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea")]
    .filter(
      (element) =>
        element instanceof HTMLElement &&
        element.tabIndex < 0 &&
        element.getClientRects().length > 0 &&
        getComputedStyle(element).visibility !== "hidden" &&
        !element.matches(":disabled") &&
        element.closest('[inert], [aria-hidden="true"]') === null &&
        element.closest("[role=menu], [role=listbox], [role=tablist], [role=toolbar], [role=radiogroup], [role=grid]") === null,
    )
    .map(describe);
  // A dialog that is open holds the focus: every control in use is in
  // the library's layer, and Tab goes round in it.
  const held = expected.length > 0 && expected.every((one) => one.closest("[data-base-ui-portal]") !== null);
  return { expected: expected.map(describe), positive, taken, held };
}

/** Runs in the page: where the focus is now, and whether it can be seen. */
function stop(controls: string): Stop {
  type Kept = {
    expected: Element[];
    plain: Map<Element, string[]>;
    last?: Element;
    ids?: Map<Element, number>;
  };
  const kept = (window as unknown as { __walk: Kept }).__walk;
  kept.ids ??= new Map();
  const idOf = (element: Element): number => {
    if (!kept.ids!.has(element)) kept.ids!.set(element, kept.ids!.size + 1);
    return kept.ids!.get(element)!;
  };
  const describe = (element: Element): string => {
    const id = element.id ? `#${element.id}` : "";
    const cls =
      typeof element.className === "string" && element.className !== ""
        ? `.${element.className.split(/\s+/)[0]}`
        : "";
    const label = element.getAttribute("aria-label");
    const text = (label ?? element.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 50);
    return `<${element.tagName.toLowerCase()}${id}${cls}> "${text}"`;
  };
  const signature = (element: Element): string => {
    const style = getComputedStyle(element);
    return [
      style.boxShadow,
      style.borderTopColor,
      style.borderRightColor,
      style.borderBottomColor,
      style.borderLeftColor,
      style.backgroundColor,
      style.outlineStyle === "none" ? "0" : style.outlineWidth,
    ].join("|");
  };
  const around = (element: Element): Element[] => {
    const list = [element];
    for (let up = element.parentElement; up !== null && list.length < 3; up = up.parentElement) {
      if (up === document.body) break;
      list.push(up);
    }
    return list;
  };

  const active = document.activeElement;
  // The element the walk has just left is now as it is without the focus.
  if (kept.last !== undefined && kept.last !== active && !kept.plain.has(kept.last)) {
    kept.plain.set(kept.last, around(kept.last).map(signature));
  }
  // Between the last control and the first, the focus may be on the
  // browser's own parts: the document then does not have it, whatever
  // it still names as its active element.
  if (
    !document.hasFocus() ||
    active === null ||
    active === document.body ||
    active === document.documentElement
  ) {
    kept.last = undefined;
    return { id: 0, index: -2, what: "nothing", scroller: false, parts: false, guard: false, unseen: "" };
  }
  if (active.hasAttribute("data-base-ui-focus-guard")) {
    return { id: 0, index: -1, what: "a focus guard", scroller: false, parts: false, guard: true, unseen: "" };
  }
  kept.last = active;
  const id = idOf(active);
  const index = kept.expected.indexOf(active);
  const what = describe(active);
  const style = getComputedStyle(active);
  const scrolls =
    (/auto|scroll/.test(style.overflowX) && active.scrollWidth > active.clientWidth + 1) ||
    (/auto|scroll/.test(style.overflowY) && active.scrollHeight > active.clientHeight + 1);
  const scroller = index < 0 && scrolls && !active.matches(controls);
  const parts =
    active instanceof HTMLInputElement &&
    ["date", "time", "datetime-local", "month", "week"].includes(active.type);
  if (scroller) return { id, index, what, scroller, parts, guard: false, unseen: "" };

  // Can the focus be seen?
  const view = { width: window.innerWidth, height: window.innerHeight };
  const box = active.getBoundingClientRect();
  const width = style.outlineStyle === "none" ? 0 : parseFloat(style.outlineWidth) || 0;
  const clear = /^transparent$|^rgba\(.*,\s*0\)$|\/\s*0\)$/.test(style.outlineColor.trim());
  const ringed = width >= 1 && !clear;
  const plain = kept.plain.get(active);
  const now = around(active).map(signature);
  const changed = plain !== undefined && now.some((one, at) => one !== plain[at]);
  let unseen = "";
  if (!ringed && !changed) {
    unseen =
      plain === undefined
        ? "no outline (it was not seen without the focus, so nothing else could be compared)"
        : `no outline, and its box-shadow, border and ground are as without the focus (outline ${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor})`;
  }
  if (unseen === "" && ringed && !changed) {
    // The ring is all there is: it must not be cut away. It lies around
    // the box, `offset` away; one drawn inside the box is cut only when
    // the box is.
    const offset = Math.max(parseFloat(style.outlineOffset) || 0, 0);
    let sides = 4;
    const cut = { top: false, right: false, bottom: false, left: false };
    const clip = (edge: { top: number; right: number; bottom: number; left: number }) => {
      if (box.top - offset < edge.top) cut.top = true;
      if (box.bottom + offset > edge.bottom) cut.bottom = true;
      if (box.left - offset < edge.left) cut.left = true;
      if (box.right + offset > edge.right) cut.right = true;
    };
    if (parseFloat(style.outlineOffset) >= 0) {
      clip({ top: 0, left: 0, right: view.width, bottom: view.height });
      for (let up = active.parentElement; up !== null; up = up.parentElement) {
        const upStyle = getComputedStyle(up);
        if (upStyle.overflowX === "visible" && upStyle.overflowY === "visible") continue;
        const outer = up.getBoundingClientRect();
        const edge = {
          top: outer.top + up.clientTop,
          left: outer.left + up.clientLeft,
          right: outer.left + up.clientLeft + up.clientWidth,
          bottom: outer.top + up.clientTop + up.clientHeight,
        };
        // A pixel of the ring inside the box is enough to see that side.
        clip({
          top: edge.top + 1 - width,
          left: edge.left + 1 - width,
          right: edge.right - 1 + width,
          bottom: edge.bottom - 1 + width,
        });
      }
      sides = [cut.top, cut.right, cut.bottom, cut.left].filter((one) => !one).length;
    }
    if (sides < 2) {
      unseen = `its ring is cut away on ${4 - sides} of its four sides by a box that hides what overflows it`;
    }
  }
  if (unseen === "" && (box.width > 1 || box.height > 1)) {
    // Not under something else, at one of three points at least.
    let own = false;
    let under: Element | null = null;
    // Of what the window shows of it: its middle, and towards its
    // edges. A box larger than the window is seen where it can be.
    const top = Math.max(box.top, 0);
    const bottom = Math.min(box.bottom, view.height);
    const points: [number, number][] = [];
    for (const down of [0.5, 0.15, 0.85]) {
      for (const share of [0.5, 0.2, 0.8]) {
        points.push([
          Math.min(Math.max(box.left + box.width * share, 0), view.width - 1),
          Math.min(Math.max(top + (bottom - top) * down, 0), view.height - 1),
        ]);
      }
    }
    for (const [x, y] of points) {
      const hit = document.elementFromPoint(x, y);
      const label = hit?.closest("label") ?? null;
      if (
        hit !== null &&
        (active.contains(hit) ||
          hit.contains(active) ||
          (label !== null && (label.control === active || label.contains(active))))
      ) {
        own = true;
        break;
      }
      under ??= hit;
    }
    if (!own) unseen = `it lies under ${under === null ? "nothing" : describe(under)} when it has the focus`;
  }
  return { id, index, what, scroller, parts, guard: false, unseen };
}

type Key = "Tab" | "Shift+Tab";

/** One way through the page with one key, until the focus is back at
    the leg's first stop (a round) or at the end of the document. */
async function leg(
  page: Page,
  key: Key,
  count: number,
  held: boolean,
  faults: string[],
): Promise<{ stops: Stop[]; round: boolean }> {
  const stops: Stop[] = [];
  const bound = count * 4 + 24;
  // The document's end, this way.
  const end = key === "Tab" ? count - 1 : 0;
  let nowhere = 0;
  let same = 0;
  for (let step = 0; step < bound; step += 1) {
    await page.keyboard.press(key);
    let here = await page.evaluate(stop, CONTROLS);
    // At the end of a dialog the focus is on one of the library's guards
    // for a frame, which then hands it to the dialog's first control.
    for (let frame = 0; here.guard && frame < 40; frame += 1) {
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => done(null))));
      here = await page.evaluate(stop, CONTROLS);
    }
    if (here.guard) {
      faults.push(`trap: ${key} left the focus on a focus guard of the library, which did not hand it on`);
      return { stops, round: false };
    }
    if (here.unseen !== "") {
      // A look that changes over a moment (a transition) is given it.
      await page.waitForTimeout(250);
      here = await page.evaluate(stop, CONTROLS);
    }
    if (here.index === -2) {
      // Between the last control and the first the focus may leave the
      // page for the browser's own parts.
      nowhere += 1;
      if (nowhere > 2) {
        faults.push(`lost: ${nowhere} presses of ${key} one after another left the focus on nothing`);
        return { stops, round: false };
      }
      continue;
    }
    nowhere = 0;
    const last = stops[stops.length - 1];
    if (last !== undefined && last.id === here.id) {
      same += 1;
      // A field of several parts shows the focus on the part that has
      // it, inside the field; seen at one of its parts is seen.
      if (here.parts && here.unseen === "") last.unseen = "";
      if (here.parts && same <= 4) continue;
      // At the end of the document a browser hands the focus to its own
      // parts and, from them, to the document's other end. One that has
      // no such parts here leaves the focus where it is. That is told
      // from a trap by where it happens: at the document's last control
      // (its first, backwards), and nowhere else.
      if (here.index === end) return { stops, round: false };
      faults.push(`trap: ${key} on ${here.what} left the focus on it`);
      return { stops, round: false };
    }
    same = 0;
    const first = stops[0];
    if (first !== undefined && first.id === here.id) return { stops, round: true };
    stops.push(here);
    // On a page, the document's last control this way ends the leg:
    // where a browser sends the focus from there (its own parts, the
    // document's other end, a field) is the browser's and differs
    // between them. In an open dialog the library sends it round, and
    // the walk goes on until it is back.
    if (!held && here.index === end) return { stops, round: false };
  }
  faults.push(
    `trap: after ${bound} presses of ${key} the focus had not come back to ${stops[0]?.what ?? "a control"}`,
  );
  return { stops, round: false };
}

/** The faults of the order of one leg: turned so that it starts at the
    document's first control this way, it must be the document's order. */
function order(stops: Stop[], key: Key, expected: string[], faults: string[]): void {
  const visited = stops.filter((one) => one.index >= 0).map((one) => one.index);
  if (visited.length < 2) return;
  const start = visited.indexOf(key === "Tab" ? Math.min(...visited) : Math.max(...visited));
  const turned = [...visited.slice(start), ...visited.slice(0, start)];
  for (let at = 1; at < turned.length; at += 1) {
    const before = turned[at - 1]!;
    const after = turned[at]!;
    if (key === "Tab" ? after <= before : after >= before) {
      faults.push(
        `order: ${key} stops at ${expected[after]} after ${expected[before]}, and it is ${key === "Tab" ? "not after" : "not before"} it in the document`,
      );
    }
  }
}

/** Walks the page as it stands with Tab, or backwards with Shift+Tab. */
export async function walk(page: Page, key: Key = "Tab"): Promise<Walked> {
  const faults: string[] = [];
  const { expected, positive, taken, held } = await page.evaluate(prepare, {
    controls: CONTROLS,
    back: key !== "Tab",
  });
  for (const one of positive) faults.push(`order: ${one} has a tabindex above 0`);
  for (const one of taken) faults.push(`missed: ${one} is taken out of the Tab order (tabindex -1)`);

  const first = await leg(page, key, expected.length, held, faults);
  order(first.stops, key, expected, faults);
  const stops = [...first.stops];
  const reached = () => new Set(stops.filter((one) => one.index >= 0).map((one) => one.index));
  if (faults.length === 0 && !first.round && reached().size < expected.length) {
    // The walk began in the middle of the page (a field that takes the
    // focus as the page opens) and ended at the document's end: the
    // controls before where it began are walked the other way, from
    // the end back to the document's other end.
    const other: Key = key === "Tab" ? "Shift+Tab" : "Tab";
    const second = await leg(page, other, expected.length, held, faults);
    order(second.stops, other, expected, faults);
    const known = new Set(stops.map((one) => one.id));
    for (const one of second.stops) if (!known.has(one.id)) stops.push(one);
  }

  for (const one of stops) {
    if (one.scroller) continue;
    if (one.index === -1) faults.push(`stranger: the walk stopped at ${one.what}, which is no control in use`);
    if (one.unseen !== "") faults.push(`unseen: ${one.what}: ${one.unseen}`);
  }
  const visited = reached();
  expected.forEach((what, index) => {
    if (!visited.has(index)) faults.push(`missed: the walk never reached ${what}`);
  });
  const told = stops.map((one) => one.what);
  if (faults.length > 0) faults.push(`the walk was: ${told.join(" → ")}`);
  return { faults, stops: told, expected: expected.length };
}
