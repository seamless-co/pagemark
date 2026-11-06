import "pagemark-viewer/viewer.css";
import "./app.css";

import engineUrl from "@hyzyla/pdfium/pdfium.wasm?url";
import { hiddenReason, type ReadingSource } from "pagemark-behaviours";
import { type LocalPdf, localReading, openLocalPdf } from "pagemark-browser";
import type { PageReading } from "pagemark-core";
import { PagemarkViewer, useHiddenWords, useHoverLine, usePageLinks, useQuoteSearch, useReading, useSelectableText } from "pagemark-react";
import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

const NO_WORDS: ReadonlyArray<PageReading> = [];

type Opened = { pdf: LocalPdf; name: string; source: ReadingSource };

/**
 * NOTE: the whole library with no server behind it: the file a reader picks is opened, drawn, read, searched and
 * marked in this browser, and nothing about it is sent anywhere. It is what an application that ships as static
 * files would build, and it is made only of what the packages export.
 */
function LocalApp() {
  const [opened, setOpened] = useState<Opened | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [activeHidden, setActiveHidden] = useState<number | null>(null);

  const open = useCallback(async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setQuery("");
    setActiveHidden(null);
    try {
      const pdf = await openLocalPdf(await file.arrayBuffer(), { wasmUrl: engineUrl });
      setOpened({ pdf, name: file.name, source: localReading(pdf, { id: file.name, name: file.name }) });
    } catch (problem) {
      setOpened(null);
      setError(problem instanceof Error ? problem.message : String(problem));
    }
  }, []);

  useEffect(() => () => opened?.pdf.close(), [opened]);

  const { reading, sizes, isComplete, loadRest } = useReading(opened?.source ?? null);
  const words = reading?.status === "ready" ? reading.pages : NO_WORDS;
  const searching = useQuoteSearch(words, query, opened);
  const hovering = useHoverLine(words, opened);
  const hiding = useHiddenWords(words);
  const selectable = useSelectableText(words);
  const pageLinks = usePageLinks(words);
  const unread = words.filter((page) => page.unread);
  const focusedMarkId = activeHidden === null ? searching.focusedMarkId : `hidden-${activeHidden}`;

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
              if (event.key === "Enter") searching.step(event.shiftKey ? -1 : 1);
            }}
          />
          <span className="count" aria-live="polite">
            {query.trim() === "" ? "" : searching.matches.length === 0 ? (isComplete ? "Not found" : "Reading…") : `${searching.focused + 1} of ${searching.matches.length}${isComplete ? "" : "…"}`}
          </span>
          <span className="spacer" />
          <span className="readout">{opened ? `${sizes.length} ${sizes.length === 1 ? "page" : "pages"}, read here` : ""}</span>
        </div>
        {opened && sizes.length > 0 ? (
          <PagemarkViewer
            key={opened.name}
            className="viewer"
            text={selectable}
            links={pageLinks}
            pages={sizes}
            imageUrl={opened.pdf.imageUrl}
            tileUrl={opened.pdf.tileUrl}
            releaseImage={opened.pdf.releaseImage}
            marks={searching.marks}
            focusedMarkId={focusedMarkId}
            layers={{ hidden: hiding.marks, hover: hovering.marks }}
            onPointer={hovering.onPointer}
            onIdle={loadRest}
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
