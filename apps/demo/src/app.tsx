import {
  type Box,
  type DocumentSummary,
  findQuote,
  lineAt,
  lineText,
  nearestWord,
  type PageReading,
  type Reading,
  readRegion,
  wordRangeRects,
  wordRangeText,
} from "pagemark-core";
import { type LocalPdf, openLocalPdf } from "pagemark-browser";
import type { PagePoint, Viewer, ViewerDrag, ViewerMark } from "pagemark-viewer";
import { PagemarkAttachment, PagemarkViewer } from "pagemark-viewer/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { getOutline, getPageReadings, getReading, listDocuments, pageImageUrl, uploadDocument } from "./api.ts";
import { CompareView } from "./compare.tsx";

const POLL_MS = 300;
const NO_MARKS: ViewerMark[] = [];
const NO_PAGES: ReadonlyMap<number, PageReading> = new Map();
/** NOTE: words arrive this many pages at a time, after the pages themselves are already on screen. */
const PAGE_BATCH = 10;

type DragMode = "select" | "region";
/** NOTE: who turns a PDF's pages into pictures: the server, this browser, or the server until this browser's engine has loaded. */
type DrawMode = "server" | "browser" | "auto";
const DRAW_MODES: ReadonlyArray<DrawMode> = ["server", "browser", "auto"];
const ENGINE_URL = "/api/engine/pdfium.wasm";

function initialDrawMode(): DrawMode {
  const asked = new URLSearchParams(window.location.search).get("draw") ?? window.localStorage.getItem("pagemark-draw");
  return DRAW_MODES.find((mode) => mode === asked) ?? "server";
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
type Hover = { page: number; line: number };
type Selection = { page: number; first: number; last: number };
type Region = { page: number; box: Box; isFinal: boolean };

function idFromAddress(): string | null {
  return window.location.hash.slice(1) || null;
}

function sourceLabel(page: PageReading): string {
  if (page.source === "layer") return "Text layer";
  return page.sourceReason ? `OCR (${page.sourceReason})` : "OCR";
}

function boxBetween(from: { x: number; y: number }, to: { x: number; y: number }): Box {
  return { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y) };
}

function isTyping(): boolean {
  const active = document.activeElement;
  return active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
}

export function App() {
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(idFromAddress);
  const [outline, setOutline] = useState<Reading | null>(null);
  const [loaded, setLoaded] = useState<ReadonlyMap<number, PageReading>>(NO_PAGES);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [focusIndex, setFocusIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pageInView, setPageInView] = useState(0);
  const [isDragOver, setIsDragOver] = useState(false);
  const [mode, setMode] = useState<DragMode>("select");
  const [hover, setHover] = useState<Hover | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [region, setRegion] = useState<Region | null>(null);
  const [quotesText, setQuotesText] = useState("");
  const [activeQuote, setActiveQuote] = useState<{ quote: number; occurrence: number } | null>(null);
  const [lastActed, setLastActed] = useState<"search" | "quote">("search");
  const [copied, setCopied] = useState<string | null>(null);
  const [viewerInstance, setViewerInstance] = useState<Viewer | null>(null);
  const [marksUnder, setMarksUnder] = useState<ReadonlyArray<string>>([]);
  const [compareId, setCompareId] = useState<string | null>(null);
  const [earlier, setEarlier] = useState<Reading | null>(null);
  const [isSettled, setIsSettled] = useState(false);
  const [drawMode, setDrawMode] = useState<DrawMode>(initialDrawMode);
  const [engine, setEngine] = useState<"off" | "loading" | "ready" | "failed">("off");
  const local = useRef<LocalPdf | null>(null);
  const viewer = useRef<Viewer | null>(null);
  const search = useRef<HTMLInputElement>(null);

  const refreshDocuments = useCallback(() => {
    listDocuments().then(setDocuments, (problem: Error) => setError(problem.message));
  }, []);

  useEffect(refreshDocuments, [refreshDocuments]);

  useEffect(() => {
    setHover(null);
    setSelection(null);
    setRegion(null);
    setActiveQuote(null);
    setCompareId(null);
    setLoaded(NO_PAGES);
    setIsSettled(false);
    if (!activeId) {
      setOutline(null);
      return undefined;
    }
    window.history.replaceState(null, "", `#${activeId}`);
    let isCurrent = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      getOutline(activeId).then(
        (next) => {
          if (!isCurrent) return;
          setOutline(next);
          if (next.status === "reading") timer = setTimeout(load, POLL_MS);
          else refreshDocuments();
        },
        (problem: Error) => {
          if (isCurrent) setError(problem.message);
        },
      );
    };
    setOutline(null);
    load();
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [activeId, refreshDocuments]);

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
        refreshDocuments();
        setQuery("");
        setActiveId(added.id);
      } catch (problem) {
        setError(problem instanceof Error ? problem.message : String(problem));
      }
    },
    [refreshDocuments],
  );

  const loadWords = useCallback((from: number, to: number, isCurrent: () => boolean) => {
    if (outline?.status !== "ready") return;
    void (async () => {
      for (let at = from; at < to && at < outline.pages.length && isCurrent(); at += PAGE_BATCH) {
        try {
          const batch = await getPageReadings(outline.id, at, PAGE_BATCH);
          if (!isCurrent()) return;
          setLoaded((known) => {
            const next = new Map(known);
            for (const page of batch) next.set(page.index, page);
            return next;
          });
        } catch (problem) {
          if (isCurrent()) setError(problem instanceof Error ? problem.message : String(problem));
          return;
        }
      }
    })();
  }, [outline]);

  useEffect(() => {
    let isCurrent = true;
    loadWords(0, PAGE_BATCH, () => isCurrent);
    return () => {
      isCurrent = false;
    };
  }, [loadWords]);

  useEffect(() => {
    if (!isSettled) return undefined;
    let isCurrent = true;
    loadWords(PAGE_BATCH, Number.POSITIVE_INFINITY, () => isCurrent);
    return () => {
      isCurrent = false;
    };
  }, [loadWords, isSettled]);

  const reading = useMemo<Reading | null>(
    () => (outline ? { ...outline, pages: outline.pages.map((stub) => loaded.get(stub.index) ?? stub) } : null),
    [outline, loaded],
  );
  const ready = reading?.status === "ready" ? reading : null;
  const isAllRead = ready !== null && loaded.size >= ready.pages.length;
  const readingId = ready?.id;
  const pages = useMemo(() => (outline?.status === "ready" ? outline.pages.map(({ width, height }) => ({ width, height })) : []), [outline]);
  const isPdf = outline?.status === "ready" && outline.kind === "pdf";
  const drawsHere = isPdf && drawMode !== "server";
  const mayOpenHere = drawsHere && (drawMode === "browser" || isSettled);
  const localReady = useMemo(() => deferred<LocalPdf>(), [readingId, drawMode]);

  useEffect(() => {
    local.current = null;
    setEngine("off");
    if (!mayOpenHere || !readingId) return undefined;
    let isCurrent = true;
    let opened: LocalPdf | null = null;
    setEngine("loading");
    fetch(`/api/documents/${readingId}/file`)
      .then((response) => response.arrayBuffer())
      .then((data) => openLocalPdf(data, { wasmUrl: ENGINE_URL }))
      .then(
        (pdf) => {
          if (!isCurrent) {
            pdf.close();
            return;
          }
          opened = pdf;
          local.current = pdf;
          localReady.resolve(pdf);
          setEngine("ready");
        },
        (problem: Error) => {
          if (!isCurrent) return;
          setEngine("failed");
          setError(`This browser could not draw the pages itself: ${problem.message}`);
        },
      );
    return () => {
      isCurrent = false;
      opened?.close();
      local.current = null;
    };
  }, [mayOpenHere, readingId, localReady]);

  const imageUrl = useCallback(
    (page: number, scale: number, signal: AbortSignal) => {
      if (drawsHere && local.current) return local.current.imageUrl(page, scale, signal);
      if (drawsHere && drawMode === "browser") return localReady.promise.then((pdf) => pdf.imageUrl(page, scale, signal));
      return pageImageUrl(readingId ?? "", page, scale);
    },
    [readingId, drawsHere, drawMode, localReady],
  );
  const releaseImage = useCallback((url: string) => local.current?.releaseImage(url), []);

  const matches = useMemo(() => (ready ? findQuote(ready.pages, query) : []), [ready, query]);
  const marks = useMemo<ViewerMark[]>(() => matches.map((match, index) => ({ id: `match-${index}`, page: match.page, rects: match.rects })), [matches]);
  const focused = matches.length === 0 ? -1 : Math.min(focusIndex, matches.length - 1);

  useEffect(() => setFocusIndex(0), [query, readingId]);

  const quotes = useMemo(
    () =>
      quotesText
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "")
        .map((quote) => ({ quote, matches: ready ? findQuote(ready.pages, quote) : [] })),
    [quotesText, ready],
  );

  const quoteMarks = useMemo<ViewerMark[]>(() => {
    const shown = activeQuote ? quotes[activeQuote.quote] : undefined;
    if (!activeQuote || !shown) return NO_MARKS;
    return shown.matches.map((match, index) => ({ id: `quote-${activeQuote.quote}-${index}`, page: match.page, rects: match.rects, tone: "quote" }));
  }, [activeQuote, quotes]);

  const hoverPage = hover && ready ? ready.pages[hover.page] : undefined;
  const hoverLine = hover && hoverPage ? hoverPage.lines[hover.line] : undefined;
  const hoverMarks = useMemo<ViewerMark[]>(
    () => (hover && hoverLine ? [{ id: "hover", page: hover.page, rects: [hoverLine.box], tone: "hover" }] : NO_MARKS),
    [hover, hoverLine],
  );

  const selectionPage = selection && ready ? ready.pages[selection.page] : undefined;
  const selectionText = selection && selectionPage ? wordRangeText(selectionPage, selection.first, selection.last) : "";
  const selectionMarks = useMemo<ViewerMark[]>(
    () =>
      selection && selectionPage
        ? [{ id: "selection", page: selection.page, rects: wordRangeRects(selectionPage, selection.first, selection.last), tone: "selection" }]
        : NO_MARKS,
    [selection, selectionPage],
  );

  const regionPage = region && ready ? ready.pages[region.page] : undefined;
  const regionRead = useMemo(() => (region && regionPage ? readRegion(regionPage, region.box) : null), [region, regionPage]);
  const regionMarks = useMemo<ViewerMark[]>(() => {
    if (!region) return NO_MARKS;
    const box: ViewerMark = { id: "region", page: region.page, rects: [region.box], tone: "region" };
    return regionRead ? [box, { id: "region-words", page: region.page, rects: regionRead.rects, tone: "selection" }] : [box];
  }, [region, regionRead]);

  const layers = useMemo(
    () => ({ quote: quoteMarks, hover: hoverMarks, selection: selectionMarks, region: regionMarks }),
    [quoteMarks, hoverMarks, selectionMarks, regionMarks],
  );

  const searchFocusId = focused === -1 ? null : `match-${focused}`;
  const quoteFocusId = activeQuote ? `quote-${activeQuote.quote}-${activeQuote.occurrence}` : null;
  const focusedMarkId = lastActed === "quote" && quoteFocusId ? quoteFocusId : searchFocusId;

  const step = useCallback(
    (by: number) => {
      if (matches.length === 0) return;
      setLastActed("search");
      setFocusIndex((current) => (Math.min(current, matches.length - 1) + by + matches.length) % matches.length);
    },
    [matches.length],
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

  const onPointer = useCallback(
    (point: PagePoint | null) => {
      const page = point && ready ? ready.pages[point.page] : undefined;
      const line = point && page ? lineAt(page, point.x, point.y) : null;
      setHover((current) => {
        if (!point || line === null) return current === null ? current : null;
        return current && current.page === point.page && current.line === line ? current : { page: point.page, line };
      });
    },
    [ready],
  );

  const onDrag = useCallback(
    (drag: ViewerDrag) => {
      const page = ready?.pages[drag.page];
      if (!page) return;
      if (mode === "region") {
        setSelection(null);
        setRegion({ page: drag.page, box: boxBetween(drag.from, drag.to), isFinal: drag.phase === "end" });
        return;
      }
      const from = nearestWord(page, drag.from.x, drag.from.y);
      const to = nearestWord(page, drag.to.x, drag.to.y);
      if (from === null || to === null) return;
      setRegion(null);
      setSelection({ page: drag.page, first: Math.min(from, to), last: Math.max(from, to) });
    },
    [mode, ready],
  );

  const onPress = useCallback(
    (_point: PagePoint, ids: ReadonlyArray<string>) => {
      setSelection(null);
      setRegion(null);
      const match = ids.find((id) => id.startsWith("match-"));
      const quote = ids.find((id) => id.startsWith("quote-"));
      if (quote) {
        const [, quoteIndex = "0", occurrence = "0"] = quote.split("-");
        showQuote(Number(quoteIndex), Number(occurrence));
      } else if (match) {
        setLastActed("search");
        setFocusIndex(Number(match.slice("match-".length)));
      }
    },
    [showQuote],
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
        setSelection(null);
        setRegion(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [copy, region, regionRead, selectionText]);

  const tipId = marksUnder.find((id) => id.startsWith("quote-") || id.startsWith("match-"));
  const tipMark = tipId ? (quoteMarks.find((mark) => mark.id === tipId) ?? marks.find((mark) => mark.id === tipId)) : undefined;
  const tipRect = tipMark?.rects[0];
  const tipOrder = tipId ? Number(tipId.slice(tipId.lastIndexOf("-") + 1)) + 1 : 0;
  const tipText = tipId?.startsWith("quote-")
    ? `"${activeQuote ? (quotes[activeQuote.quote]?.quote ?? "") : ""}"\nPlace ${tipOrder} of ${quoteMarks.length}`
    : `Match ${tipOrder} of ${matches.length}`;

  const ocrPages = ready ? ready.pages.filter((page) => page.source === "ocr").length : 0;
  const hoverWords = hoverPage && hoverLine ? hoverPage.words.slice(hoverLine.firstWord, hoverLine.lastWord + 1) : [];
  const leastSure = hoverWords.reduce<number | null>(
    (least, word) => (word.confidence === undefined ? least : Math.min(least ?? 100, word.confidence)),
    null,
  );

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
                      src={isSettled ? pageImageUrl(ready.id, page.index, 0.5) : undefined}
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
            {query.trim() === "" ? "" : matches.length === 0 ? (isAllRead ? "Not found" : "Reading…") : `${focused + 1} of ${matches.length}${isAllRead ? "" : "…"}`}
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
            title={engine === "ready" ? "This browser is drawing the pages" : engine === "loading" ? "Loading the engine…" : "The server is drawing the pages"}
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
            <button type="button" aria-pressed={mode === "select"} onClick={() => setMode("select")} disabled={!ready}>
              Select text
            </button>
            <button type="button" aria-pressed={mode === "region"} onClick={() => setMode("region")} disabled={!ready}>
              Drag a box
            </button>
          </div>
          <span className="readout">{ready ? `Page ${pageInView + 1} of ${pages.length}` : ""}</span>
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

        {ready ? (
          <PagemarkViewer
            className={mode === "region" ? "viewer is-region" : "viewer"}
            pages={pages}
            imageUrl={imageUrl}
            releaseImage={releaseImage}
            marks={marks}
            layers={layers}
            focusedMarkId={focusedMarkId}
            onZoom={setZoom}
            onPageInView={setPageInView}
            onPointer={onPointer}
            onDrag={onDrag}
            onPress={onPress}
            onPointerMarks={setMarksUnder}
            onIdle={() => setIsSettled(true)}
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
          {hover && hoverPage && hoverLine ? (
            <>
              <p className="read">{lineText(hoverPage, hover.line)}</p>
              <p className="meta">
                Page {hover.page + 1} · {sourceLabel(hoverPage)}
                {leastSure === null ? "" : ` · least sure word ${leastSure}%`}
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
              {mode === "region" ? "Drag a rectangle on the page to read what is inside it." : "Drag across words on the page to select them."}
            </p>
          )}
        </section>
      </aside>
        </>
      )}
    </div>
  );
}
