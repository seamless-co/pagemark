import {
  comparisonMarks,
  createPageSource,
  describeLine,
  hiddenMarks,
  hoveredLine,
  type HoveredLine,
  hoverMarks,
  linkViewers,
  type LoadedReading,
  loadReading,
  type PageSource,
  type PageSourceOptions,
  type PageSourceState,
  paragraphMarkIds,
  paragraphMarks,
  quoteSearch,
  type Readable,
  type ReadingLoader,
  type ReadingSource,
  type Region,
  regionFromDrag,
  regionMarks,
  regionReading,
  selectionFromDrag,
  selectionMarks,
  selectionText,
  type Side,
  stepFocus,
  textLines,
  viewerLinks,
  type WordSelection,
} from "pagemark-behaviours";
import { compareParagraphs, compareReadings, hiddenRuns, type PageReading, type Reading } from "pagemark-core";
import type { PagePoint, Viewer, ViewerDrag } from "pagemark-viewer";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";

/**
 * NOTE: every hook here only binds a behaviour from `pagemark-behaviours` to React's state. None holds logic of its
 * own, so another framework gets the same behaviour by writing the same few lines of binding.
 */

const NO_SUBSCRIPTION = () => () => undefined;

/** NOTE: follows a behaviour that changes over time, or gives `fallback` while there is none. */
export function useReadable<T>(readable: Readable<T> | null, fallback: T): T {
  return useSyncExternalStore(readable ? readable.subscribe : NO_SUBSCRIPTION, readable ? readable.get : () => fallback);
}

const NOT_LOADED: LoadedReading = { reading: null, sizes: [], pagesLoaded: 0, isComplete: false, error: null };

/**
 * NOTE: a document's reading, words arriving on demand. `loadRest` fetches the words past the first run of pages;
 * `all` fetches every page's words at once, for a caller that needs the whole reading before anything else.
 * CONSTRAINT: `source` must keep its identity while the same document is open, since a new one starts over.
 */
export function useReading(source: ReadingSource | null, options: { all?: boolean } = {}): LoadedReading & { loadRest: () => void } {
  const { all } = options;
  const [loader, setLoader] = useState<ReadingLoader | null>(null);
  useEffect(() => {
    if (!source) return undefined;
    const created = loadReading(source, { all });
    setLoader(created);
    return () => {
      created.stop();
      setLoader(null);
    };
  }, [source, all]);
  const loaded = useReadable(loader, NOT_LOADED);
  const loadRest = useCallback(() => loader?.loadRest(), [loader]);
  return { ...loaded, loadRest };
}

const ENGINE_OFF: PageSourceState = { engine: "off", error: null };

/**
 * NOTE: who draws the pages. The source is null for the first moment after `options` change, so a viewer is shown only
 * once there is one.
 * CONSTRAINT: `options` must keep its identity while nothing about the document or the mode changes.
 */
export function usePageSource(options: PageSourceOptions | null): { source: PageSource | null; engine: PageSourceState } {
  const [source, setSource] = useState<PageSource | null>(null);
  useEffect(() => {
    if (!options) return undefined;
    const created = createPageSource(options);
    setSource(created);
    return () => {
      created.stop();
      setSource(null);
    };
  }, [options]);
  return { source, engine: useReadable(source, ENGINE_OFF) };
}

/** NOTE: every place a quote occurs, the one in focus, and stepping between them. `resetKey` starts over, as for a new document. */
export function useQuoteSearch(pages: ReadonlyArray<PageReading>, quote: string, resetKey?: unknown) {
  const [focusIndex, setFocusIndex] = useState(0);
  useEffect(() => setFocusIndex(0), [quote, resetKey]);
  const search = useMemo(() => quoteSearch(pages, quote, focusIndex), [pages, quote, focusIndex]);
  const count = search.matches.length;
  const step = useCallback((by: number) => setFocusIndex((current) => stepFocus(current, by, count)), [count]);
  return { ...search, step, focus: setFocusIndex };
}

/** NOTE: the line under the pointer. Hand `onPointer` to the viewer. */
export function useHoverLine(pages: ReadonlyArray<PageReading>, resetKey?: unknown) {
  const [hovered, setHovered] = useState<HoveredLine | null>(null);
  useEffect(() => setHovered(null), [resetKey]);
  const onPointer = useCallback((point: PagePoint | null) => setHovered((current) => hoveredLine(pages, point, current)), [pages]);
  const marks = useMemo(() => hoverMarks(pages, hovered), [pages, hovered]);
  const line = useMemo(() => describeLine(pages, hovered), [pages, hovered]);
  return { hovered, marks, line, onPointer };
}

/** NOTE: words selected by dragging across them. Hand `onDrag` to the viewer while selecting is what a drag means. */
export function useSelection(pages: ReadonlyArray<PageReading>, resetKey?: unknown) {
  const [selection, setSelection] = useState<WordSelection | null>(null);
  useEffect(() => setSelection(null), [resetKey]);
  const onDrag = useCallback(
    (drag: ViewerDrag) => {
      const next = selectionFromDrag(pages, drag);
      if (next) setSelection(next);
    },
    [pages],
  );
  const clear = useCallback(() => setSelection(null), []);
  const marks = useMemo(() => selectionMarks(pages, selection), [pages, selection]);
  return { selection, text: selectionText(pages, selection), marks, onDrag, clear };
}

/** NOTE: a box dragged on a page and the words inside it. Hand `onDrag` to the viewer while a drag means a box. */
export function useRegion(pages: ReadonlyArray<PageReading>, resetKey?: unknown) {
  const [region, setRegion] = useState<Region | null>(null);
  useEffect(() => setRegion(null), [resetKey]);
  const onDrag = useCallback((drag: ViewerDrag) => setRegion(regionFromDrag(drag)), []);
  const clear = useCallback(() => setRegion(null), []);
  const read = useMemo(() => regionReading(pages, region), [pages, region]);
  const marks = useMemo(() => regionMarks(region, read), [region, read]);
  return { region, read, marks, onDrag, clear };
}

/** NOTE: everything the document carries that a reader cannot see, and a mark for each stretch of it. */
/** NOTE: every page's words as lines for `PagemarkViewer`'s `text`, so a reader can select and copy them. */
export function useSelectableText(pages: ReadonlyArray<PageReading>) {
  return useMemo(() => textLines(pages), [pages]);
}

/** NOTE: the links the pages' readings carry, for `PagemarkViewer`'s `links`. */
export function usePageLinks(pages: ReadonlyArray<PageReading>) {
  return useMemo(() => viewerLinks(pages), [pages]);
}

export function useHiddenWords(pages: ReadonlyArray<PageReading>) {
  const runs = useMemo(() => hiddenRuns(pages), [pages]);
  const marks = useMemo(() => hiddenMarks(runs), [runs]);
  const count = useMemo(() => runs.reduce((sum, run) => sum + run.lastWord - run.firstWord + 1, 0), [runs]);
  return { runs, marks, count };
}

/** NOTE: what changed between two versions of a document, by words, and each side's marks. */
export function useComparison(before: Reading | null, after: Reading | null) {
  const changes = useMemo(() => (before && after ? compareReadings(before.pages, after.pages) : []), [before, after]);
  const marksBefore = useMemo(() => comparisonMarks(changes, "before"), [changes]);
  const marksAfter = useMemo(() => comparisonMarks(changes, "after"), [changes]);
  return { changes, marksBefore, marksAfter };
}

/**
 * NOTE: what changed between two versions of a document, by paragraph, and each side's marks. `focusOf(change, side)`
 * gives the ids to hand that side's viewer as `focusedMarkId`, so the change is lit whole and brought into view.
 */
export function useParagraphComparison(before: Reading | null, after: Reading | null) {
  const changes = useMemo(() => (before && after ? compareParagraphs(before.pages, after.pages) : []), [before, after]);
  const marksBefore = useMemo(() => paragraphMarks(changes, "before"), [changes]);
  const marksAfter = useMemo(() => paragraphMarks(changes, "after"), [changes]);
  const focusOf = useCallback((change: number, side: Side) => paragraphMarkIds(changes, change, side), [changes]);
  return { changes, marksBefore, marksAfter, focusOf };
}

/**
 * NOTE: keeps viewers side by side in step: a zoom in one is the same zoom in the others, and a reader's scroll in
 * one moves the others as far, each keeping its own place. `scroll: false` links the zoom alone.
 * CONSTRAINT: the list holds the same number of viewers on every render; one that is not built yet is null.
 */
export function useLinkedViewers(viewers: ReadonlyArray<Viewer | null>, options: { scroll?: boolean } = {}): void {
  const { scroll } = options;
  useEffect(() => {
    const built = viewers.filter((viewer) => viewer !== null);
    return built.length > 1 ? linkViewers(built, { scroll }) : undefined;
  }, [...viewers, scroll]);
}
