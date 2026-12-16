import { createContext, useContext } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { useStrings } from "../strings-context";

/** The line a list item starts on: the task-list checkbox inside carries no position of its own. */
const ItemLine = createContext<number | undefined>(undefined);

/**
 * Notes are Markdown. Raw HTML is shown as text and never rendered (react-markdown escapes it, and no plugin allows it; the tests pin this), links open in a new tab, and a web image becomes a link, so reading a note never makes the browser
 * ask any other site for anything.
 */
export function Notes({
  notes,
  onToggleStep,
}: {
  notes: string;
  /** 1-based line of the step that was ticked or unticked. */
  onToggleStep: (line: number) => void;
}) {
  const t = useStrings();
  const components: Components = {
    a: ({ node: _n, href, children }) => (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ),
    img: ({ node: _n, src, alt }) => {
      const url = typeof src === "string" ? src : "";
      return (
        <a href={url} target="_blank" rel="noopener noreferrer">
          {t.page.webImage(alt || url)}
        </a>
      );
    },
    li: ({ node, className, children }) => (
      <ItemLine.Provider value={node?.position?.start.line}>
        <li className={className}>{children}</li>
      </ItemLine.Provider>
    ),
    input: ({ checked, type }) => <Step checked={checked} type={type} onToggle={onToggleStep} />,
  };
  return (
    <div className="notes">
      <Markdown remarkPlugins={[remarkGfm]} components={components}>
        {notes}
      </Markdown>
    </div>
  );
}

function Step({
  checked,
  type,
  onToggle,
}: {
  checked?: boolean;
  type?: string;
  onToggle: (line: number) => void;
}) {
  const line = useContext(ItemLine);
  if (type !== "checkbox") return null;
  return (
    <span className="-my-3 -ml-1 inline-grid size-11 place-items-center align-middle">
      <input
        type="checkbox"
        checked={checked ?? false}
        onChange={() => line && onToggle(line)}
        className="size-5 cursor-pointer accent-done"
      />
    </span>
  );
}
