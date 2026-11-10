import "pagemark-viewer/viewer.css";
import "./app.css";

import engineUrl from "@hyzyla/pdfium/pdfium.wasm?url";
import { hiddenReason, HiddenWords, LineHover, Search } from "pagemark-behaviours";
import { browserSource } from "pagemark-browser";
import type { PageReading } from "pagemark-core";
import { PagemarkViewer, useBehaviour, useDocument, useDocumentState } from "pagemark-react";
import { useCallback, useState } from "react";
import { createRoot } from "react-dom/client";

const NO_WORDS: ReadonlyArray<PageReading> = [];

/**
 * NOTE: the whole library with no server behind it: the file a reader picks is opened, drawn, read, searched and
 * marked in this browser, and nothing about it is sent anywhere. It is what an application that ships as static
 * files would build, and it is made only of what the packages export.
 */
function LocalApp() {
  const [opened, setOpened] = useState<File | null>(null);
  const [query, setQuery] = useState("");
  const [activeHidden, setActiveHidden] = useState<number | null>(null);

  const open = useCallback((file: File | undefined) => {
    if (!file) return;
    setQuery("");
    setActiveHidden(null);
    setOpened(file);
  }, []);

  /** NOTE: a file is told from the last one by what a browser knows of it, so choosing the same file again opens nothing new. */
  const document = useDocument(opened ? `${opened.name} ${opened.size} ${opened.lastModified}` : null, () => browserSource(opened ?? new Blob(), { wasmUrl: engineUrl }));

  const { status, pages: read, sizes, error } = useDocumentState(document);
  const words = status === "ready" ? read : NO_WORDS;
  const [found, search] = useBehaviour(Search, document, { quote: query });
  const [hovering, hover] = useBehaviour(LineHover, document);
  const [hiding] = useBehaviour(HiddenWords, document);
  const unread = words.filter((page) => page.unread);
  const focusedMarkId = activeHidden === null ? found.focusedMarkId : `hidden-${activeHidden}`;

  return (
    <div className="app">
      <aside className="side">
        <h1>pagemark</h1>
        <label className="upload">
          <input type="file" accept="application/pdf" hidden onChange={(event) => void open(event.target.files?.[0])} />
          Choose a PDF. It stays in this browser.
        </label>
        {opened ? <p className="note">{opened.name}</p> : null}
        {error ? <p className="error">{error}</p> : null}
      </aside>

      <main className="stage">
        <div className="bar">
          <input
            type="search"
            placeholder="Find a quote on the pages"
            value={query}
            disabled={!opened}
            onChange={(event) => {
              setActiveHidden(null);
              setQuery(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") (event.shiftKey ? search.previous : search.next)();
            }}
          />
          <span className="count" aria-live="polite">
            {query.trim() === "" ? "" : found.matches.length === 0 ? (found.isPartial ? "Reading…" : "Not found") : `${found.focused + 1} of ${found.matches.length}${found.isPartial ? "…" : ""}`}
          </span>
          <span className="spacer" />
          <span className="readout">{opened ? `${sizes.length} ${sizes.length === 1 ? "page" : "pages"}, read here` : ""}</span>
        </div>
        {opened && document && sizes.length > 0 ? (
          <PagemarkViewer
            key={opened.name}
            className="viewer"
            document={document}
            marks={found.marks}
            focusedMarkId={focusedMarkId}
            layers={{ hidden: hiding.marks, hover: hovering.marks }}
            onPointer={hover.onPointer}
          />
        ) : (
          <p className="note">Nothing is uploaded: the file is opened, read and drawn by this page alone.</p>
        )}
      </main>

      <aside className="panel">
        <section>
          <h2>Under the pointer</h2>
          {hovering.line ? <p className="read">{hovering.line.text}</p> : <p className="note">Move the pointer over a line to see what was read there.</p>}
        </section>
        {hiding.runs.length > 0 ? (
          <section>
            <h2>Hidden words</h2>
            <p className="note">
              This file carries {hiding.count} {hiding.count === 1 ? "word" : "words"} a reader cannot see.
            </p>
            <ul className="runs">
              {hiding.runs.map((run, order) => (
                <li key={`${run.page}-${run.firstWord}`}>
                  <button type="button" aria-current={activeHidden === order} onClick={() => setActiveHidden(order)}>
                    <span className="name">{run.text}</span>
                    <span className="meta">
                      Page {run.page + 1} · {hiddenReason(run)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {unread.length > 0 ? (
          <section>
            <h2>Not read</h2>
            <p className="note unread">
              {unread.length} of {words.length} {words.length === 1 ? "page" : "pages"} could not be read here ({[...new Set(unread.map((page) => page.unread))].join(", ")}). Reading a scan takes OCR,
              which this page does not have.
            </p>
          </section>
        ) : null}
      </aside>
    </div>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<LocalApp />);
