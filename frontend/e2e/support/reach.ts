// What a page cuts off or puts out of reach, for the zoom tests.
// `unreachable(page)` measures the page as it stands, inside the page, and
// returns one sentence for each fault; an empty list is a pass. It scrolls
// the page and its boxes to measure them and puts each back.
//
// A fault is content that cannot be brought into view:
//
// - the document larger than the window, and not scrolled to its end;
// - a box that hides what overflows it (`overflow: hidden` or `clip`);
// - a box that scrolls on purpose and cannot be scrolled to its end;
// - a control that cannot be brought into the window, or that is covered
//   by something else once it is there (the header, a bar, a layer);
// - a fixed part that reaches beyond the window, where nothing scrolls it.
//
// A page wider than the window is not a fault: it is scrolled sideways.
import type { Page } from "@playwright/test";

export type Allowance = {
  /** What is allowed: the kind of the fault, as its sentence starts. */
  fault: "clipped" | "covered" | "outside" | "fixed" | "document" | "scroller";
  /** The one element, by a pattern its description (`describe`) matches. */
  element: RegExp;
  why: string;
};

/** The controls of a page: everything that is pressed, typed in or chosen. */
export const CONTROLS = [
  "a[href]",
  "button",
  "input:not([type=hidden])",
  "select",
  "textarea",
  "summary",
  '[tabindex]:not([tabindex="-1"])',
  "[role=button]",
  "[role=link]",
  "[role=tab]",
  "[role=menuitem]",
  "[role=option]",
  "[role=checkbox]",
  "[role=radio]",
  "[role=switch]",
  "[role=combobox]",
].join(", ");

/** The faults of the page as it stands, each one sentence that names its
    element and says by how much. `allow` takes single elements out. */
export async function unreachable(page: Page, allow: Allowance[] = []): Promise<string[]> {
  const found = await page.evaluate(measure, CONTROLS);
  return found.filter(
    (fault) => !allow.some((one) => fault.startsWith(`${one.fault}:`) && one.element.test(fault)),
  );
}

/** Runs in the page. Kept in one function: it is sent to the browser as text. */
function measure(controls: string): string[] {
  const faults: string[] = [];
  const view = { width: window.innerWidth, height: window.innerHeight };
  const root = document.documentElement;
  // A pixel of slack: boxes are measured in fractions and scrolls in whole pixels.
  const SLACK = 1;

  function describe(element: Element): string {
    const id = element.id ? `#${element.id}` : "";
    const cls =
      typeof element.className === "string" && element.className !== ""
        ? `.${element.className.split(/\s+/)[0]}`
        : "";
    const label = element.getAttribute("aria-label");
    const text = (label ?? element.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 50);
    return `<${element.tagName.toLowerCase()}${id}${cls}> "${text}"`;
  }

  function rendered(element: Element): boolean {
    if (element.getClientRects().length === 0) return false;
    const style = getComputedStyle(element);
    return style.visibility !== "hidden";
  }

  /** Behind an open dialog or list: the library takes it from use. */
  function withdrawn(element: Element): boolean {
    return element.closest('[inert], [aria-hidden="true"]') !== null;
  }

  // A modal part is open (a dialog, a panel, a menu) when the library
  // has laid its own layer over the page, or has taken the page's scroll
  // away under a dialog. The page behind is then not used, on purpose:
  // what is used is the part that is open, and it must lie in the window
  // or scroll in itself.
  const layers = [...document.querySelectorAll("[data-base-ui-portal]")].filter(
    (one) => one.querySelector("[role=dialog], [role=alertdialog], [role=menu], [role=listbox]") !== null,
  );
  // The window takes its way of scrolling from the root element, or from
  // the body when the root says nothing.
  function windowHides(axis: "x" | "y"): boolean {
    const pick = (one: Element) => {
      const style = getComputedStyle(one);
      return axis === "x" ? style.overflowX : style.overflowY;
    };
    const overflow = pick(root) === "visible" ? pick(document.body) : pick(root);
    return overflow === "hidden" || overflow === "clip";
  }
  const locked = windowHides("x") || windowHides("y");
  const modal =
    layers.length > 0 &&
    (locked ||
      [...document.querySelectorAll("[data-base-ui-inert]")].some(
        (one) => rendered(one) && getComputedStyle(one).position === "fixed",
      ));

  // 1. The document: larger than the window, it scrolls to its end, both
  // ways. (A script scrolls a window whose scroll was taken away, so that
  // is looked at first.)
  if (!modal) {
    const before = { x: window.scrollX, y: window.scrollY };
    const most = { x: root.scrollWidth - root.clientWidth, y: root.scrollHeight - root.clientHeight };
    window.scrollTo(most.x, most.y);
    const reached = { x: window.scrollX, y: window.scrollY };
    window.scrollTo(before.x, before.y);
    for (const axis of ["x", "y"] as const) {
      if (most[axis] <= SLACK) continue;
      const size = axis === "x" ? "wider" : "higher";
      if (windowHides(axis)) {
        faults.push(`document: ${most[axis]}px ${size} than the window, which does not scroll that way`);
      } else if (reached[axis] < most[axis] - SLACK) {
        faults.push(
          `document: ${most[axis]}px ${size} than the window and scrolled only ${reached[axis]}px`,
        );
      }
    }
  }

  // 2 and 3. Boxes that hide what overflows them, and boxes that scroll.
  for (const element of document.body.querySelectorAll("*")) {
    if (!(element instanceof HTMLElement) || !rendered(element)) continue;
    // A field scrolls its own text under the caret.
    if (element instanceof HTMLInputElement || element instanceof HTMLSelectElement) continue;
    const style = getComputedStyle(element);
    const over = {
      x: element.scrollWidth - element.clientWidth,
      y: element.scrollHeight - element.clientHeight,
    };
    if (over.x <= SLACK && over.y <= SLACK) continue;
    // A helper of one pixel, for screen readers only, and the library's
    // focus guards, hide their content on purpose.
    if (element.clientWidth <= 1 && element.clientHeight <= 1) continue;
    if (element.hasAttribute("data-base-ui-focus-guard")) continue;
    for (const axis of ["x", "y"] as const) {
      const excess = over[axis];
      if (excess <= SLACK) continue;
      const overflow = axis === "x" ? style.overflowX : style.overflowY;
      const way = axis === "x" ? "sideways" : "down";
      if (overflow === "hidden" || overflow === "clip") {
        // One line shortened with an ellipsis, as drawn.
        if (axis === "x" && style.textOverflow === "ellipsis" && style.whiteSpace === "nowrap") {
          continue;
        }
        faults.push(`clipped: ${describe(element)} hides ${excess}px of its content ${way}`);
      } else if (overflow === "auto" || overflow === "scroll") {
        const before = axis === "x" ? element.scrollLeft : element.scrollTop;
        if (axis === "x") element.scrollLeft = excess;
        else element.scrollTop = excess;
        const reached = Math.abs(axis === "x" ? element.scrollLeft : element.scrollTop);
        if (reached < excess - SLACK) {
          faults.push(
            `scroller: ${describe(element)} has ${excess}px more ${way} and scrolls only ${reached}px`,
          );
        }
        if (axis === "x") element.scrollLeft = before;
        else element.scrollTop = before;
      }
    }
  }

  // 4. Fixed parts: each lies in the window. (What is in one that is too
  // large for its box is a box that scrolls or hides, above.)
  for (const element of document.body.querySelectorAll("*")) {
    if (!rendered(element) || withdrawn(element)) continue;
    if (getComputedStyle(element).position !== "fixed") continue;
    const box = element.getBoundingClientRect();
    if (box.width <= 1 && box.height <= 1) continue;
    const beyond = Math.max(
      -box.left,
      -box.top,
      box.right - view.width,
      box.bottom - view.height,
    );
    if (beyond > SLACK) {
      faults.push(
        `fixed: ${describe(element)} reaches ${Math.round(beyond)}px beyond the window (${Math.round(box.width)} by ${Math.round(box.height)} in ${view.width} by ${view.height})`,
      );
    }
  }

  // 5. Controls: each can be brought into the window by scrolling what a
  // person can scroll, and is then not under something else.
  const before = { x: window.scrollX, y: window.scrollY };
  /** A box that a script can scroll and a person cannot. */
  function fixedScroll(element: Element, axis: "x" | "y"): boolean {
    const style = getComputedStyle(element);
    const overflow = axis === "x" ? style.overflowX : style.overflowY;
    if (element === root || element === document.body) return windowHides(axis);
    return overflow === "hidden" || overflow === "clip";
  }
  for (const element of document.body.querySelectorAll(controls)) {
    if (!(element instanceof HTMLElement) || !rendered(element) || withdrawn(element)) continue;
    const first = element.getBoundingClientRect();
    // A helper of one pixel (a file field drawn as its button, a guard).
    if (first.width <= 1 && first.height <= 1) continue;
    if (element.hasAttribute("data-base-ui-focus-guard")) continue;
    // With a modal part open, the controls are those of the open parts.
    if (modal && !layers.some((layer) => layer.contains(element))) continue;
    const ups: Element[] = [];
    for (let up = element.parentElement; up !== null; up = up.parentElement) ups.push(up);
    const scrolls = ups.map((up) => [up.scrollLeft, up.scrollTop] as const);
    const restore = () => {
      ups.forEach((up, index) => {
        up.scrollLeft = scrolls[index]![0];
        up.scrollTop = scrolls[index]![1];
      });
      window.scrollTo(before.x, before.y);
    };

    // Tried in the middle of the window, at its top and at its foot: a
    // part that floats over the page (a citation's card) covers one place
    // and not the others.
    let fault = "";
    for (const block of ["center", "start", "end"] as const) {
      restore();
      element.scrollIntoView({ block, inline: "center", behavior: "instant" });
      // A script scrolls boxes that a person cannot; such a scroll does
      // not count as reaching the control.
      const forced = ups.find(
        (up, index) =>
          (Math.abs(up.scrollLeft - scrolls[index]![0]) > SLACK && fixedScroll(up, "x")) ||
          (Math.abs(up.scrollTop - scrolls[index]![1]) > SLACK && fixedScroll(up, "y")),
      );
      if (forced !== undefined) {
        // Where it lies without that scroll.
        restore();
      }
      const box = element.getBoundingClientRect();
      const centre = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      const small = box.width <= view.width && box.height <= view.height;
      const outside = small
        ? Math.max(-box.left, -box.top, box.right - view.width, box.bottom - view.height)
        : Math.max(-centre.x, -centre.y, centre.x - view.width, centre.y - view.height);
      if (outside > SLACK) {
        fault = `outside: ${describe(element)} cannot be brought into the window: ${Math.round(outside)}px of it stay outside${forced === undefined ? "" : ` (${describe(forced)} hides it and does not scroll)`}`;
        continue;
      }
      // Its middle, and the middles of its left and right halves: a
      // control that can be pressed at one of them is in reach.
      let under: Element | null = null;
      let own = false;
      for (const share of [0.5, 0.2, 0.8]) {
        const x = Math.min(Math.max(box.left + box.width * share, 0), view.width - 1);
        const y = Math.min(Math.max(centre.y, 0), view.height - 1);
        const hit = document.elementFromPoint(x, y);
        const label = hit?.closest("label") ?? null;
        if (
          hit !== null &&
          (element.contains(hit) ||
            hit.contains(element) ||
            (label !== null && (label.control === element || label.contains(element))))
        ) {
          own = true;
          break;
        }
        under ??= hit;
      }
      if (own) {
        fault = "";
        break;
      }
      fault = `covered: ${describe(element)} is under ${under === null ? "nothing" : describe(under)} wherever it is scrolled to`;
    }
    if (fault !== "") faults.push(fault);
    restore();
  }

  return faults;
}
