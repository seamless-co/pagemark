import { locateQuotes, markIds, markOfKind, type QuoteMark, quoteMarks } from "pagemark-behaviours";
import type { DocumentSummary, PageReading, Reading } from "pagemark-core";
import { PagemarkAttachment, PagemarkViewer, useBoxSelection, useDocumentState, useHiddenWords, useLineHover, useSearch } from "pagemark-react";
import type { PagePoint, Viewer, ViewerMark } from "pagemark-viewer";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { listDocuments, uploadDocument } from "./api.ts";
import { CompareView } from "./compare.tsx";
import { type DrawMode, initialDrawMode, useDrawnDocument } from "./drawn-document.ts";
import { BoxRead, HiddenWords, Quotes, UnderPointer } from "./panel.tsx";
import { SelectedText } from "./selected-text.tsx";
import { Sidebar } from "./sidebar.tsx";
import { CompareWith, type DragMode, DragModes, DrawnBy, FindBox, ViewControls } from "./toolbar.tsx";

const NO_MARKS: QuoteMark[] = [];
const NO_WORDS: ReadonlyArray<PageReading> = [];

function idFromAddress(): string | null {
  return window.location.hash.slice(1) || null;
}

function isTyping(): boolean {
  const active = document.activeElement;
  return active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
}

/**
 * NOTE: the demo holds only what is its own: which document is open, what was typed, and how the screen is laid out.
 * Everything a caller could reuse comes from `pagemark-react` hooks, which wrap `pagemark-behaviours`.
 * NOTE: what the screen is made of is in the files beside this one: the list at the side, the bar's controls, and
 * the panel's sections. They are given what to show and say what was done, and hold nothing of the document.
 */
export function App() {
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(idFromAddress);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [zoom, setZoom] = useState(1);
  const [pageInView, setPageInView] = useState(0);
  const [mode, setMode] = useState<DragMode>("text");
  const [quotesText, setQuotesText] = useState("");
  const [activeQuote, setActiveQuote] = useState<{ quote: number; occurrence: number } | null>(null);
  const [lastActed, setLastActed] = useState<"search" | "quote" | "hidden">("search");
  const [activeHidden, setActiveHidden] = useState(0);
  const [copied, setCopied] = useState<string | null>(null);
  const [viewerInstance, setViewerInstance] = useState<Viewer | null>(null);
  const [marksUnder, setMarksUnder] = useState<ReadonlyArray<ViewerMark>>([]);
  const [compareId, setCompareId] = useState<string | null>(null);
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

  const listed = documents.find((entry) => entry.id === activeId);
  const compared = documents.find((entry) => entry.id === compareId);
  const { document, engine, isDrawnHere } = useDrawnDocument(activeId, listed, isListed, drawMode, setError);
  const { summary, pages: read, sizes, error: readingError } = useDocumentState(document);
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

  /** NOTE: once the pages on screen are sharp, the thumbnails may load. The document is told by the viewer, and fetches the rest of its words. */
  const onIdle = useCallback(() => setIsSettled(true), []);

  const searching = useSearch(document, query);
  const hovering = useLineHover(document);
  const boxing = useBoxSelection(document);
  const { matches, marks, focused, next: nextMatch, previous: previousMatch, focus: focusSearch } = searching;
  const { region, read: regionRead, onDrag: dragRegion, clear: clearRegion } = boxing;

  const quotes = useMemo(() => locateQuotes(words, quotesText), [words, quotesText]);
  const everyQuoteMark = useMemo(() => quoteMarks(quotes), [quotes]);
  /** NOTE: one quote's places are marked at a time, the one last chosen from the list. */
  const shownQuoteMarks = useMemo(() => (activeQuote ? everyQuoteMark.filter((mark) => mark.of.quote === activeQuote.quote) : NO_MARKS), [activeQuote, everyQuoteMark]);

  const hiding = useHiddenWords(document);

  const layers = useMemo(
    () => ({ hidden: hiding.marks, quote: shownQuoteMarks, hover: hovering.marks, region: boxing.marks }),
    [hiding.marks, shownQuoteMarks, hovering.marks, boxing.marks],
  );

  const quoteFocus = activeQuote ? markIds(shownQuoteMarks, activeQuote.occurrence) : [];
  const hiddenFocus = markIds(hiding.marks, activeHidden);
  const focusedMarkId = lastActed === "hidden" && hiddenFocus.length > 0 ? hiddenFocus : lastActed === "quote" && quoteFocus.length > 0 ? quoteFocus : searching.focusedMarkIds;

  const showHidden = useCallback((order: number) => {
    setLastActed("hidden");
    setActiveHidden(order);
  }, []);

  const step = useCallback(
    (by: number) => {
      setLastActed("search");
      if (by > 0) nextMatch();
      else previousMatch();
    },
    [nextMatch, previousMatch],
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

  const onPress = useCallback(
    (_point: PagePoint, pressed: ReadonlyArray<ViewerMark>) => {
      clearRegion();
      const quote = markOfKind(pressed, "quote");
      const match = markOfKind(pressed, "match");
      if (quote) {
        showQuote(quote.of.quote, quote.of.order);
      } else if (match) {
        setLastActed("search");
        focusSearch(match.of.order);
      }
    },
    [clearRegion, showQuote, focusSearch],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const isCommand = event.metaKey || event.ctrlKey;
      if (isCommand && event.key.toLowerCase() === "f") {
        event.preventDefault();
        search.current?.focus();
        search.current?.select();
      }
      /** NOTE: a box has no selection of the browser's to copy, so the keys copy what it read. Selected text is left to the browser, and so to the viewer. */
      if (isCommand && event.key.toLowerCase() === "c" && !isTyping() && mode === "region" && region?.isFinal && regionRead?.text) {
        event.preventDefault();
        copy(regionRead.text, "keyboard");
      }
      if (event.key === "Escape" && !isTyping()) {
        window.document.getSelection()?.removeAllRanges();
        clearRegion();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [copy, mode, region, regionRead, clearRegion]);

  const quoteUnder = markOfKind(marksUnder, "quote");
  const tipMark = quoteUnder ?? markOfKind(marksUnder, "match");
  const tipRect = tipMark?.rects[0];
  const tipText = quoteUnder
    ? `"${quoteUnder.of.text}"\nPlace ${quoteUnder.of.order + 1} of ${quotes[quoteUnder.of.quote]?.matches.length ?? 0}`
    : `Match ${(tipMark?.of.order ?? 0) + 1} of ${matches.length}`;

  const others = useMemo(() => documents.filter((entry) => entry.id !== activeId && entry.status === "ready"), [documents, activeId]);
  const count = query.trim() === "" ? "" : matches.length === 0 ? (searching.isPartial ? "Reading…" : "Not found") : `${focused + 1} of ${matches.length}${searching.isPartial ? "…" : ""}`;

  return (
    <div className="app">
      <Sidebar
        documents={documents}
        activeId={activeId}
        error={error}
        ready={ready}
        isSettled={isSettled}
        pageInView={pageInView}
        onUpload={(file) => void upload(file)}
        onOpen={setActiveId}
        onGoToPage={(page) => viewer.current?.goToPage(page)}
      />

      {ready && compared ? (
        <CompareView before={compared} after={ready} onClose={() => setCompareId(null)} />
      ) : (
        <>
          <main className="stage">
            <div className="bar">
              <FindBox
                inputRef={search}
                query={query}
                count={count}
                hasMatches={matches.length > 0}
                disabled={!ready}
                onQuery={(asked) => {
                  setLastActed("search");
                  setQuery(asked);
                }}
                onStep={step}
              />
              <span className="spacer" />
              <CompareWith others={others} value={compareId} disabled={!ready} onChange={setCompareId} />
              <DrawnBy
                value={drawMode}
                title={isDrawnHere ? "This browser is drawing the pages" : engine.second === "opening" ? "Loading the engine…" : "The server is drawing the pages"}
                disabled={!ready}
                onChange={(next) => {
                  window.localStorage.setItem("pagemark-draw", next);
                  setDrawMode(next);
                }}
              />
              <DragModes value={mode} disabled={!ready} onChange={setMode} />
              <ViewControls viewer={viewer} page={ready ? `Page ${pageInView + 1} of ${sizes.length}` : ""} zoom={ready ? `${Math.round(zoom * 100)}%` : ""} disabled={!ready} />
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
                onPointer={hovering.onPointer}
                onDrag={mode === "region" ? dragRegion : undefined}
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
            {shownQuoteMarks.map((mark) => {
              const rect = mark.rects[0];
              return rect ? (
                <PagemarkAttachment key={mark.id} viewer={viewerInstance} page={mark.page} box={rect} placement="left" gap={4}>
                  <button type="button" className="pin" onClick={() => showQuote(mark.of.quote, mark.of.order)}>
                    {mark.of.order + 1}
                  </button>
                </PagemarkAttachment>
              ) : null;
            })}
          </main>

          <aside className="panel">
            <UnderPointer line={hovering.line} ready={ready} />
            <HiddenWords hiding={hiding} active={lastActed === "hidden" ? activeHidden : null} onShow={showHidden} />
            <Quotes text={quotesText} quotes={quotes} active={activeQuote} disabled={!ready} onText={setQuotesText} onShow={showQuote} />
            <section>
              <h2>{mode === "region" ? "Box" : "Selection"}</h2>
              {mode === "region" ? (
                <BoxRead region={region} read={regionRead} isCopied={copied === "box" || copied === "keyboard"} onCopy={(text) => copy(text, "box")} />
              ) : (
                <SelectedText />
              )}
            </section>
          </aside>
        </>
      )}
    </div>
  );
}
