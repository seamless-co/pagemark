import { useEffect, useState } from "react";

type Selected = { text: string; firstPage: number; lastPage: number };

/** NOTE: the page whose text holds a node, counted from 0, or null for a node anywhere else on the screen. */
function pageOf(node: Node | null): number | null {
  const page = (node instanceof Element ? node : node?.parentElement)?.closest(".pm-text")?.closest<HTMLElement>(".pm-page")?.dataset.page;
  return page === undefined ? null : Number(page);
}

/** NOTE: what a reader has selected on the pages with the browser's own selection, or null while nothing of the pages is selected. */
function selectedOnPages(): Selected | null {
  const selection = window.document.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  const [firstPage, lastPage] = [pageOf(range.startContainer), pageOf(range.endContainer)];
  const text = selection.toString().replace(/\s+/g, " ").trim();
  return firstPage === null || lastPage === null || text === "" ? null : { text, firstPage, lastPage };
}

/**
 * NOTE: the side panel's account of the text a reader selected, with a button that copies it. It keeps the
 * selection itself, so the rest of the screen is not drawn again each time a drag takes in another word.
 * NOTE: the button asks the browser to copy, which the viewer answers with the selection's words read from the
 * document. A selection over many pages is therefore copied whole, though the pages between are no longer drawn.
 */
export function SelectedText() {
  const [selected, setSelected] = useState<Selected | null>(null);
  const [isCopied, setIsCopied] = useState(false);

  useEffect(() => {
    const onChange = () => {
      const next = selectedOnPages();
      setSelected((known) => (known && next && known.text === next.text && known.firstPage === next.firstPage && known.lastPage === next.lastPage ? known : next));
    };
    window.document.addEventListener("selectionchange", onChange);
    onChange();
    return () => window.document.removeEventListener("selectionchange", onChange);
  }, []);

  if (!selected) return <p className="note">Select words on the page as on any web page, and copy them.</p>;
  return (
    <>
      <p className="read">{selected.text}</p>
      <p className="meta">{selected.firstPage === selected.lastPage ? `Page ${selected.firstPage + 1}` : `Pages ${selected.firstPage + 1} to ${selected.lastPage + 1}`}</p>
      <button
        type="button"
        className="small"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (!window.document.execCommand("copy")) return;
          setIsCopied(true);
          setTimeout(() => setIsCopied(false), 1200);
        }}
      >
        {isCopied ? "Copied" : "Copy text"}
      </button>
    </>
  );
}
