// A figure's picture on a page (design 8.6, "Loading figures"): a box of
// the size the page gives it, with the figure's number in it until the
// picture is there. The picture is asked of the loader (loader.ts) when
// the box comes near the viewport, and given up when the box leaves the
// page. It knows nothing of the page it is on:
//
//   <FigureImage
//     id={`${reportId}/${figure.id}`}          // what the loader knows the figure by
//     fetch={(signal) => figureImage(reportId, figure.ordinal, signal)}
//     label="F3" alt="Figure F3: Injection routine"
//     width={figure.width} height={figure.height}
//     className={styles.box}                   // the box: its size is the page's
//   />
//
// `first` asks for it before the figures already waiting (a viewer's
// figure); `again` offers "Try again now" when it failed (not inside a
// button or a link); `labelClassName` is a class for the label.
import { useEffect, useRef, useState } from "react";
import type { Fetcher, Figure, Picture } from "./loader";
import { figures } from "./shared";
import styles from "./figures.module.css";

/** How far from the viewport a figure is fetched already. */
const NEAR = "400px";

// One observer for every box on the page: it tells each, once, that it
// has come near the viewport, in the order the boxes stand in.
const waiting = new Map<Element, () => void>();
let observer: IntersectionObserver | null = null;

/** Calls `near` once, when `element` comes near the viewport. Returns the undo. */
function whenNear(element: Element, near: () => void): () => void {
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const tell = waiting.get(entry.target);
        waiting.delete(entry.target);
        observer?.unobserve(entry.target);
        tell?.();
      }
    },
    { rootMargin: NEAR },
  );
  waiting.set(element, near);
  observer.observe(element);
  return () => {
    waiting.delete(element);
    observer?.unobserve(element);
  };
}

/** True once `target` has come near the viewport, and from then on. */
export function useNear(target: { current: Element | null }): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near || target.current === null) return;
    return whenNear(target.current, () => setNear(true));
  }, [near, target]);
  return near;
}

/** What a failed picture says. The service's message is shown as text. */
function failureWords(picture: Picture): string | null {
  if (picture.state === "retrying") return "The image could not be loaded. It is tried again.";
  if (picture.state !== "failed") return null;
  if (picture.error.code === "forbidden") return "This key may not read the image.";
  return picture.error.message;
}

type Props = {
  id: string;
  fetch: Fetcher;
  /** What stands in the box until the picture is there: "F3". */
  label: string;
  alt: string;
  /** The picture's size from the figure's metadata. */
  width?: number | null;
  height?: number | null;
  first?: boolean;
  again?: boolean;
  className?: string;
  /** A class for the label, for a page that draws it on a ground of its
      own; the label is then an element of its own in the box. */
  labelClassName?: string;
};

function Box({
  id,
  fetch,
  label,
  alt,
  width,
  height,
  first,
  again,
  className,
  labelClassName,
}: Props) {
  const box = useRef<HTMLSpanElement | null>(null);
  const [picture, setPicture] = useState<Picture>({ state: "waiting" });
  const figure = useRef<Figure | null>(null);
  const latest = useRef(fetch);
  useEffect(() => {
    latest.current = fetch;
  });

  useEffect(() => {
    const made = figures.add(id, (signal) => latest.current(signal), setPicture);
    figure.current = made;
    const unwatch = box.current ? whenNear(box.current, () => made.want(first === true)) : () => {};
    return () => {
      unwatch();
      made.remove();
      figure.current = null;
    };
  }, [id, first]);

  const words = failureWords(picture);
  const classes = [styles.box, className ?? ""].join(" ").trim();
  if (picture.state === "shown") {
    return (
      <span ref={box} className={classes} data-picture="shown">
        <img
          className={styles.image}
          src={picture.url}
          alt={alt}
          width={width ?? undefined}
          height={height ?? undefined}
        />
      </span>
    );
  }
  if (words === null) {
    return (
      <span
        ref={box}
        className={classes}
        data-picture={picture.state}
        role="img"
        aria-label={`${alt}, not loaded yet`}
      >
        {labelClassName !== undefined ? <span className={labelClassName}>{label}</span> : label}
      </span>
    );
  }
  return (
    <span ref={box} className={classes} data-picture={picture.state}>
      <span className={labelClassName}>{label}</span>
      <span className={styles.problem} role={again ? "alert" : undefined}>
        {words}
      </span>
      {again ? (
        <button type="button" className={styles.again} onClick={() => figure.current?.retry()}>
          Try again now
        </button>
      ) : null}
    </span>
  );
}

/** See the top of this file. Another `id` is another figure: the box is made anew. */
export function FigureImage(props: Props) {
  return <Box key={props.id} {...props} />;
}
