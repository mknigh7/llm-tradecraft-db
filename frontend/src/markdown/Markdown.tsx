// The one Markdown renderer of the application (design 8.6, 10.3). The text
// it is given comes from reports and from models, and is not trusted.
//
// It builds elements and never sets HTML from a string. Raw HTML in the
// text is shown as text, images are shown as text, and a link is made only
// for an address `linkTarget` accepts. No property of a parsed node is
// spread onto an element.
import type { ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { linkTarget } from "./links";
import styles from "./Markdown.module.css";

// Outside the component, so the plugin list is the same object every time.
const PLUGINS = [remarkGfm];

const ALLOWED = [
  "p", "br", "hr", "strong", "em", "del", "code", "pre", "blockquote",
  "ul", "ol", "li", "h1", "h2", "h3", "h4", "h5", "h6",
  "table", "thead", "tbody", "tr", "th", "td", "a", "img", "input",
];

const ALIGN: Record<string, string | undefined> = {
  left: styles.left,
  center: styles.center,
  right: styles.right,
};

type CellProps = { style?: { textAlign?: string }; children?: ReactNode };

// The library turns a column's alignment into a style; here it is a class.
function cellClass({ style }: CellProps): string | undefined {
  return style?.textAlign ? ALIGN[style.textAlign] : undefined;
}

const COMPONENTS: Components = {
  a({ href, children }) {
    const target = linkTarget(href);
    if (target === null) {
      return (
        <span className={styles.unlinked}>
          {children}
          {href ? ` (${href})` : null}
        </span>
      );
    }
    return (
      <>
        <a href={target} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
          {children}
        </a>{" "}
        <span className={styles.address}>({target})</span>
      </>
    );
  },
  // No image element is made from the text.
  img({ src, alt }) {
    return <span className={styles.unlinked}>{`![${alt ?? ""}](${src ?? ""})`}</span>;
  },
  // A task list's box is shown and cannot be changed.
  input({ checked }) {
    return <span>{checked ? "[x] " : "[ ] "}</span>;
  },
  th(props) {
    return <th className={cellClass(props as CellProps)}>{props.children}</th>;
  },
  td(props) {
    return <td className={cellClass(props as CellProps)}>{props.children}</td>;
  },
  ol({ start, children }) {
    return <ol start={start}>{children}</ol>;
  },
  ul({ children }) {
    return <ul>{children}</ul>;
  },
  li({ children }) {
    return <li>{children}</li>;
  },
  code({ children }) {
    return <code>{children}</code>;
  },
};

export function Markdown({ text }: { text: string }) {
  return (
    <div className={styles.markdown}>
      <ReactMarkdown
        remarkPlugins={PLUGINS}
        allowedElements={ALLOWED}
        unwrapDisallowed
        // Addresses reach the components as they were written; the rule for
        // them is applied there, where a refused one can be shown as text.
        urlTransform={(address) => address}
        components={COMPONENTS}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
