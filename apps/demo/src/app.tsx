import { BoxSelection, HIDDEN_MARKS, hiddenReason, HiddenWords, LineHover, locateQuotes, markOrder, matchMarks, Search, SEARCH_MARKS, WordSelection } from "pagemark-behaviours";
import { browserSource } from "pagemark-browser";
import type { DocumentSummary, PageReading, Reading } from "pagemark-core";
import { type DocumentSource, type Handover, type HandoverSource, handoverSource, serverSource, splitSource } from "pagemark-document";
import { PagemarkAttachment, PagemarkViewer, useBehaviour, useDocument, useDocumentState, useReadable } from "pagemark-react";
import type { PagePoint, Viewer, ViewerDrag, ViewerMark } from "pagemark-viewer";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { documentUrl, getReading, listDocuments, uploadDocument } from "./api.ts";
import { CompareView } from "./compare.tsx";

const NO_MARKS: ViewerMark[] = [];
const NO_WORDS: ReadonlyArray<PageReading> = [];
const QUOTE_MARKS = "quote";
/** NOTE: who turns the pages into pictures: the server, this browser, or the server until this browser's engine has arrived. */
type DrawMode = "server" | "browser" | "auto";
const DRAW_MODES: ReadonlyArray<DrawMode> = ["server", "browser", "auto"];
const NOT_HANDED_OVER: Handover = { second: "waiting", error: null };

function isHandover(source: DocumentSource): source is HandoverSource {
  return "state" in source;
}
const ENGINE_URL = "/api/engine/pdfium.wasm";

/** NOTE: `text` leaves a drag over words to the browser, which selects them; the other two report the drag to the page's own behaviours. */
type DragMode = "text" | "select" | "region";

function idFromAddress(): string | null {
  return window.location.hash.slice(1) || null;
}

function initialDrawMode(): DrawMode {
  const asked = new URLSearchParams(window.location.search).get("draw") ?? window.localStorage.getItem("pagemark-draw");
  return DRAW_MODES.find((mode) => mode === asked) ?? "server";
}

function sourceLabel(line: { source: PageReading["source"]; sourceReason?: string }): string {
  const source = line.source === "layer" ? "Text layer" : "OCR";
  return line.sourceReason ? `${source} (${line.sourceReason})` : source;
}

function isTyping(): boolean {
  const active = document.activeElement;
  return active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
}

/**
 * NOTE: the demo holds only what is its own: which document is open, what was typed, and how the screen is laid out.
 * Everything a caller could reuse comes from `pagemark-react` hooks, which wrap `pagemark-behaviours`.
 */
export function App() {
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(idFromAddress);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [zoom, setZoom] = useState(1);
  const [pageInView, setPageInView] = useState(0);
  const [isDragOver, setIsDragOver] = useState(false);
  const [mode, setMode] = useState<DragMode>("text");
  const [quotesText, setQuotesText] = useState("");
  const [activeQuote, setActiveQuote] = useState<{ quote: number; occurrence: number } | null>(null);
  const [lastActed, setLastActed] = useState<"search" | "quote" | "hidden">("search");
  const [activeHidden, setActiveHidden] = useState(0);
  const [copied, setCopied] = useState<string | null>(null);
  const [viewerInstance, setViewerInstance] = useState<Viewer | null>(null);
  const [marksUnder, setMarksUnder] = useState<ReadonlyArray<string>>([]);
  const [compareId, setCompareId] = useState<string | null>(null);
  const [earlier, setEarlier] = useState<Reading | null>(null);
  const [isSettled, setIsSettled] = useState(false);
  const [drawMode, setDrawMode] = useState<DrawMode>(initialDrawMode);
  const viewer = useRef<Viewer | null>(null);
  const search = useRef<HTMLInputElement>(null);

  const [isListed, setIsListed] = useState(false);
  const refreshDocuments = useCallback(() => {
    listDocuments().then(
      (list) => {
        setDocuments(list);
        setIsListed(true);
      },
      (problem: Error) => setError(problem.message),
    );
  }, []);

  useEffect(refreshDocuments, [refreshDocuments]);

  /**
   * NOTE: the words always come from the server, which has read the scans; only a PDF's pictures can be this
   * browser's. What kind the file is comes from the list, so the document is opened once, already drawn the right way.
   */
  const listed = documents.find((entry) => entry.id === activeId);
  const drawnBy: DrawMode = listed?.kind === "pdf" ? drawMode : "server";
  const document = useDocument(activeId && (listed || isListed) ? `${activeId} ${drawnBy}` : null, (): DocumentSource => {
    const url = documentUrl(activeId ?? "");
    const server = serverSource(url);
    if (drawnBy === "server") return server;
    const browser = browserSource(async () => (await fetch(`${url}/file`)).blob(), { wasmUrl: ENGINE_URL });
    if (drawnBy === "auto") return handoverSource(server, browser);
    browser.outline().catch((problem: Error) => setError(`This browser could not draw the pages itself: ${problem.message}`));
    return splitSource({ words: server, pictures: browser });
  });
  const { summary, pages: read, sizes, isComplete: isAllRead, error: readingError } = useDocumentState(document);
  const reading = useMemo<Reading | null>(() => (summary ? { ...summary, pages: [...read] } : null), [summary, read]);
  const ready = reading?.status === "ready" ? reading : null;
  const words = ready ? ready.pages : NO_WORDS;
  const status = reading?.status;

  useEffect(() => {
    setActiveQuote(null);
    setActiveHidden(0);
    setLastActed("search");
    setCompareId(null);
    setMarksUnder([]);
    setIsSettled(false);
    if (activeId) window.history.replaceState(null, "", `#${activeId}`);
  }, [activeId]);

  useEffect(() => {
    if (readingError) setError(readingError);
  }, [readingError]);

  useEffect(() => {
    if (status && status !== "reading") refreshDocuments();
  }, [status, refreshDocuments]);

  useEffect(() => {
    setEarlier(null);
    if (!compareId) return undefined;
    let isCurrent = true;
    getReading(compareId).then(
      (found) => {
        if (isCurrent && found.status === "ready") setEarlier(found);
      },
      (problem: Error) => setError(problem.message),
    );
    return () => {
      isCurrent = false;
    };
  }, [compareId]);

  const upload = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      setError(null);
      try {
        const added = await uploadDocument(file);
        setDocuments((list) => [added, ...list.filter((entry) => entry.id !== added.id)]);
        refreshDocuments();
        setQuery("");
        setActiveId(added.id);
      } catch (problem) {
        setError(problem instanceof Error ? problem.message : String(problem));
      }
    },
    [refreshDocuments],
  );

  const handover = document && isHandover(document.source) ? document.source : null;
  const engine = useReadable(handover?.state ?? null, NOT_HANDED_OVER);
  const isDrawnHere = drawnBy !== "server" && (handover === null || engine.second === "ready");

  useEffect(() => {
    if (engine.error) setError(`This browser could not draw the pages itself: ${engine.error}`);
  }, [engine.error]);

  /** NOTE: once the pages on screen are sharp, the thumbnails may load. The document is told by the viewer, and fetches the rest of its words. */
  const onIdle = useCallback(() => setIsSettled(true), []);

  const [found, searching] = useBehaviour(Search, document, { quote: query });
  const [hovering, hover] = useBehaviour(LineHover, document);
  const [selecting, wordSelection] = useBehaviour(WordSelection, document);
  const [boxing, boxSelection] = useBehaviour(BoxSelection, document);
  const { matches, marks, focused } = found;
  const { range: selection, text: selectionText } = selecting;
  const { region, read: regionRead } = boxing;

  const quotes = useMemo(() => locateQuotes(words, quotesText), [words, quotesText]);
  const quoteMarks = useMemo<ViewerMark[]>(() => {
    const shown = activeQuote ? quotes[activeQuote.quote] : undefined;
    return activeQuote && shown ? matchMarks(shown.matches, `${QUOTE_MARKS}-${activeQuote.quote}`, "quote") : NO_MARKS;
  }, [activeQuote, quotes]);

  const [hiding] = useBehaviour(HiddenWords, document);

  const layers = useMemo(
    () => ({ hidden: hiding.marks, quote: quoteMarks, hover: hovering.marks, selection: selecting.marks, region: boxing.marks }),
    [hiding.marks, quoteMarks, hovering.marks, selecting.marks, boxing.marks],
  );

  const quoteFocusId = activeQuote ? `${QUOTE_MARKS}-${activeQuote.quote}-${activeQuote.occurrence}` : null;
  const hiddenFocusId = activeHidden < hiding.runs.length ? `${HIDDEN_MARKS}-${activeHidden}` : null;
  const focusedMarkId = lastActed === "hidden" && hiddenFocusId ? hiddenFocusId : lastActed === "quote" && quoteFocusId ? quoteFocusId : found.focusedMarkId;

  const showHidden = useCallback((order: number) => {
    setLastActed("hidden");
    setActiveHidden(order);
  }, []);

  const step = useCallback(
    (by: number) => {
      setLastActed("search");
      if (by > 0) searching.next();
      else searching.previous();
    },
    [searching],
  );

  const showQuote = useCallback((quote: number, occurrence: number) => {
    setLastActed("quote");
    setActiveQuote({ quote, occurrence });
  }, []);

  const copy = useCallback((text: string, label: string) => {
    void navigator.clipboard.writeText(text).then(
      () => {
        setCopied(label);
        setTimeout(() => setCopied(null), 1200);
      },
      () => setError("The browser refused to copy."),
    );
  }, []);

  const { onDrag: dragSelection, clear: clearSelection } = wordSelection;
  const { onDrag: dragRegion, clear: clearRegion } = boxSelection;
  const onDrag = useCallback(
    (drag: ViewerDrag) => {
      if (mode === "region") {
        clearSelection();
        dragRegion(drag);
      } else {
        clearRegion();
        dragSelection(drag);
      }
    },
    [mode, clearSelection, dragRegion, clearRegion, dragSelection],
  );

  const focusSearch = searching.focus;
  const onPress = useCallback(
    (_point: PagePoint, ids: ReadonlyArray<string>) => {
      clearSelection();
      clearRegion();
      const quote = ids.find((id) => id.startsWith(`${QUOTE_MARKS}-`));
      const match = ids.map((id) => markOrder(id, SEARCH_MARKS)).find((order) => order !== null);
      if (quote) {
        const [, quoteIndex = "0", occurrence = "0"] = quote.split("-");
        showQuote(Number(quoteIndex), Number(occurrence));
      } else if (match !== undefined && match !== null) {
        setLastActed("search");
        focusSearch(match);
      }
    },
    [clearSelection, clearRegion, showQuote, focusSearch],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const isCommand = event.metaKey || event.ctrlKey;
      if (isCommand && event.key.toLowerCase() === "f") {
        event.preventDefault();
        search.current?.focus();
        search.current?.select();
      }
      if (isCommand && event.key.toLowerCase() === "c" && !isTyping()) {
        const text = selectionText || (region?.isFinal ? (regionRead?.text ?? "") : "");
        if (text) {
          event.preventDefault();
          copy(text, "keyboard");
        }
      }
      if (event.key === "Escape" && !isTyping()) {
        clearSelection();
        clearRegion();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [copy, region, regionRead, selectionText, clearSelection, clearRegion]);

  const tipId = marksUnder.find((id) => id.startsWith(`${QUOTE_MARKS}-`) || id.startsWith(`${SEARCH_MARKS}-`));
  const tipMark = tipId ? (quoteMarks.find((mark) => mark.id === tipId) ?? marks.find((mark) => mark.id === tipId)) : undefined;
  const tipRect = tipMark?.rects[0];
  const shownQuote = activeQuote ? quotes[activeQuote.quote] : undefined;
  const isQuoteTip = tipId?.startsWith(`${QUOTE_MARKS}-`) ?? false;
  const tipOrder = (tipId ? (markOrder(tipId, isQuoteTip ? `${QUOTE_MARKS}-${activeQuote?.quote ?? 0}` : SEARCH_MARKS) ?? 0) : 0) + 1;
  const tipText = isQuoteTip ? `"${shownQuote?.quote ?? ""}"\nPlace ${tipOrder} of ${shownQuote?.matches.length ?? 0}` : `Match ${tipOrder} of ${matches.length}`;

  const ocrPages = ready ? ready.pages.filter((page) => page.source === "ocr").length : 0;
  const hoveredLine = hovering.line;

  return (
    <div className="app">
      <aside className="side">
        <h1>pagemark</h1>
        <label
          className={isDragOver ? "upload is-over" : "upload"}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setIsDragOver(false);
            void upload(event.dataTransfer.files[0]);
          }}
        >
          <input
            type="file"
            accept="application/pdf,image/png,image/jpeg"
            onChange={(event) => {
              void upload(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          Drop a PDF or a picture here, or click to choose one
        </label>
        {error ? <p className="error">{error}</p> : null}
        <section>
          <h2>Documents</h2>
          {documents.length === 0 ? <p className="note">Nothing uploaded yet.</p> : null}
          <ul className="documents">
            {documents.map((entry) => (
              <li key={entry.id}>
                <button type="button" aria-current={entry.id === activeId} onClick={() => setActiveId(entry.id)}>
                  <span className="name">{entry.name}</span>
                  <span className="meta">
                    {entry.status === "ready"
                      ? `${entry.pageCount} ${entry.pageCount === 1 ? "page" : "pages"}`
                      : entry.status === "reading"
                        ? `Reading page ${entry.pagesRead + 1} of ${entry.pageCount || "?"}`
                        : `Failed: ${entry.error ?? "unknown error"}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        {ready ? (
          <section>
            <h2>Pages</h2>
            <ul className="thumbs">
              {ready.pages.map((page) => (
                <li key={page.index}>
                  <button type="button" aria-current={page.index === pageInView} onClick={() => viewer.current?.goToPage(page.index)}>
                    <img
                      src={isSettled ? `${documentUrl(ready.id)}/pages/${page.index}/image?scale=0.5` : undefined}
                      alt=""
                      loading="lazy"
                      style={{ aspectRatio: `${page.width} / ${page.height}` }}
                    />
                    <span className="meta">
                      {page.index + 1} · {page.source === "layer" ? "text layer" : "OCR"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </aside>

      {ready && earlier && isAllRead ? (
        <CompareView before={earlier} after={ready} onClose={() => setCompareId(null)} />
      ) : (
        <>
      <main className="stage">
        <div className="bar">
          <input
            ref={search}
            type="search"
            placeholder="Find a quote on the pages"
            value={query}
            disabled={!ready}
            onChange={(event) => {
              setLastActed("search");
              setQuery(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") step(event.shiftKey ? -1 : 1);
            }}
          />
          <span className="count" aria-live="polite">
            {query.trim() === "" ? "" : matches.length === 0 ? (found.isPartial ? "Reading…" : "Not found") : `${focused + 1} of ${matches.length}${found.isPartial ? "…" : ""}`}
          </span>
          <button type="button" onClick={() => step(-1)} disabled={matches.length === 0} aria-label="Previous match">
            ↑
          </button>
          <button type="button" onClick={() => step(1)} disabled={matches.length === 0} aria-label="Next match">
            ↓
          </button>
          <span className="spacer" />
          <select
            aria-label="Compare with an earlier version"
            value={compareId ?? ""}
            disabled={!ready}
            onChange={(event) => setCompareId(event.target.value || null)}
          >
            <option value="">Compare with…</option>
            {documents
              .filter((entry) => entry.id !== activeId && entry.status === "ready")
              .map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
          </select>
          <select
            aria-label="Who draws the pages"
            title={isDrawnHere ? "This browser is drawing the pages" : engine.second === "opening" ? "Loading the engine…" : "The server is drawing the pages"}
            value={drawMode}
            disabled={!ready}
            onChange={(event) => {
              const next = DRAW_MODES.find((mode) => mode === event.target.value) ?? "server";
              window.localStorage.setItem("pagemark-draw", next);
              setDrawMode(next);
            }}
          >
            <option value="server">Drawn by the server</option>
            <option value="browser">Drawn by this browser</option>
            <option value="auto">Server first, then this browser</option>
          </select>
          <div className="modes" role="group" aria-label="What dragging on the page does">
            <button type="button" aria-pressed={mode === "text"} onClick={() => setMode("text")} disabled={!ready}>
              Select text
            </button>
            <button type="button" aria-pressed={mode === "select"} onClick={() => setMode("select")} disabled={!ready}>
              Mark words
            </button>
            <button type="button" aria-pressed={mode === "region"} onClick={() => setMode("region")} disabled={!ready}>
              Drag a box
            </button>
          </div>
          <span className="readout">{ready ? `Page ${pageInView + 1} of ${sizes.length}` : ""}</span>
          <button type="button" onClick={() => viewer.current?.zoomOut()} disabled={!ready} aria-label="Zoom out">
            −
          </button>
          <span className="readout zoom">{ready ? `${Math.round(zoom * 100)}%` : ""}</span>
          <button type="button" onClick={() => viewer.current?.zoomIn()} disabled={!ready} aria-label="Zoom in">
            +
          </button>
          <button type="button" onClick={() => viewer.current?.fitWidth()} disabled={!ready}>
            Fit width
          </button>
        </div>

        {ready && document ? (
          <PagemarkViewer
            className={mode === "region" ? "viewer is-region" : "viewer"}
            document={document}
            marks={marks}
            layers={layers}
            focusedMarkId={focusedMarkId}
            text={mode === "text" ? undefined : null}
            onZoom={setZoom}
            onPageInView={setPageInView}
            onPointer={hover.onPointer}
            onDrag={onDrag}
            onPress={onPress}
            onPointerMarks={setMarksUnder}
            onIdle={onIdle}
            onViewer={(created) => {
              viewer.current = created;
              setViewerInstance(created);
            }}
          />
        ) : (
          <div className="empty">
            {reading?.status === "reading"
              ? `Reading page ${reading.pagesRead + 1} of ${reading.pageCount || "?"}…`
              : reading?.status === "failed"
                ? `This file could not be read: ${reading.error ?? "unknown error"}`
                : "Upload a PDF or a picture to see it here."}
          </div>
        )}
        {tipMark && tipRect ? (
          <PagemarkAttachment viewer={viewerInstance} page={tipMark.page} box={tipRect} placement="above">
            <div className="tip">{tipText}</div>
          </PagemarkAttachment>
        ) : null}
        {activeQuote
          ? quoteMarks.map((mark, index) => {
              const rect = mark.rects[0];
              return rect ? (
                <PagemarkAttachment key={mark.id} viewer={viewerInstance} page={mark.page} box={rect} placement="left" gap={4}>
                  <button type="button" className="pin" onClick={() => showQuote(activeQuote.quote, index)}>
                    {index + 1}
                  </button>
                </PagemarkAttachment>
              ) : null;
            })
          : null}
      </main>

      <aside className="panel">
        <section>
          <h2>Under the pointer</h2>
          {hoveredLine ? (
            <>
              <p className="read">{hoveredLine.text}</p>
              <p className="meta">
                Page {hoveredLine.page + 1} · {sourceLabel(hoveredLine)}
                {hoveredLine.leastSure === null ? "" : ` · least sure word ${hoveredLine.leastSure}%`}
                {hoveredLine.hiddenWords === 0 ? "" : ` · ${hoveredLine.hiddenWords} hidden ${hoveredLine.hiddenWords === 1 ? "word" : "words"}`}
              </p>
            </>
          ) : (
            <p className="note">
              {ready
                ? `Move the pointer over a line to see what was read there. ${ocrPages} of ${ready.pages.length} ${ready.pages.length === 1 ? "page was" : "pages were"} read by OCR.`
                : "Open a document first."}
            </p>
          )}
        </section>

        {hiding.runs.length > 0 ? (
          <section>
            <h2>Hidden words</h2>
            <p className="note">
              This file carries {hiding.count} {hiding.count === 1 ? "word" : "words"} a reader cannot see. Click one to go to its place.
            </p>
            <ul className="runs">
              {hiding.runs.map((run, order) => (
                <li key={`${run.page}-${run.firstWord}`}>
                  <button type="button" aria-current={lastActed === "hidden" && activeHidden === order} onClick={() => showHidden(order)}>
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

        <section>
          <h2>Quotes</h2>
          <textarea
            value={quotesText}
            onChange={(event) => setQuotesText(event.target.value)}
            placeholder={"Paste one quote per line, then point at one to see it on the page"}
            rows={4}
            disabled={!ready}
          />
          <ul className="quotes">
            {quotes.map((entry, index) => {
              const isActive = activeQuote?.quote === index;
              const occurrence = isActive ? activeQuote.occurrence : 0;
              return (
                <li key={`${index}-${entry.quote}`}>
                  <button
                    type="button"
                    aria-current={isActive}
                    className={entry.matches.length === 0 ? "is-missing" : undefined}
                    onMouseEnter={() => {
                      if (entry.matches.length > 0 && !isActive) showQuote(index, 0);
                    }}
                    onClick={() => {
                      if (entry.matches.length > 0) showQuote(index, isActive ? (occurrence + 1) % entry.matches.length : 0);
                    }}
                  >
                    <span className="name">{entry.quote}</span>
                    <span className="meta">
                      {entry.matches.length === 0
                        ? "Not found"
                        : isActive && entry.matches.length > 1
                          ? `${occurrence + 1} of ${entry.matches.length} · click for the next`
                          : `${entry.matches.length} ${entry.matches.length === 1 ? "place" : "places"} · page ${(entry.matches[0]?.page ?? 0) + 1}`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <section>
          <h2>{mode === "region" ? "Box" : "Selection"}</h2>
          {mode === "region" && region && regionRead ? (
            <>
              <p className="read">{regionRead.text || "No words inside the box."}</p>
              <p className="meta">
                Page {region.page + 1} · x {Math.round(region.box.x)}, y {Math.round(region.box.y)}, {Math.round(region.box.width)} ×{" "}
                {Math.round(region.box.height)} · {regionRead.wordCount} {regionRead.wordCount === 1 ? "word" : "words"}
              </p>
              <button type="button" className="small" disabled={!regionRead.text} onClick={() => copy(regionRead.text, "box")}>
                {copied === "box" ? "Copied" : "Copy text"}
              </button>
            </>
          ) : mode === "select" && selection && selectionText ? (
            <>
              <p className="read">{selectionText}</p>
              <p className="meta">Page {selection.page + 1}</p>
              <button type="button" className="small" onClick={() => copy(selectionText, "selection")}>
                {copied === "selection" || copied === "keyboard" ? "Copied" : "Copy text"}
              </button>
            </>
          ) : (
            <p className="note">
              {mode === "region"
                ? "Drag a rectangle on the page to read what is inside it."
                : mode === "select"
                  ? "Drag across words on the page to mark them."
                  : "Select words on the page as on any web page, and copy them."}
            </p>
          )}
        </section>
      </aside>
        </>
      )}
    </div>
  );
}
