import {
  comparisonMarks,
  describeLine,
  hiddenMarks,
  hoveredLine,
  type HoveredLine,
  hoverMarks,
  linkViewers,
  paragraphMarkIds,
  paragraphMarks,
  quoteSearch,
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
import { compareParagraphs, compareReadings, hiddenRuns, type PageReading } from "pagemark-core";
import { type DocumentSource, type DocumentState, NOT_OPEN, openDocument, type OpenDocumentOptions, type PagemarkDocument, type Readable } from "pagemark-document";
import type { PagePoint, Viewer, ViewerDrag } from "pagemark-viewer";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

/**
 * NOTE: every hook here only binds a behaviour from `pagemark-behaviours` to React's state. None holds logic of its
 * own, so another framework gets the same behaviour by writing the same few lines of binding.
 */

const NO_SUBSCRIPTION = () => () => undefined;

/** NOTE: anything that holds a document's pages: a reading, or a document's state. */
type HasPages = { readonly pages: ReadonlyArray<PageReading> };

/** NOTE: follows a behaviour that changes over time, or gives `fallback` while there is none. */
export function useReadable<T>(readable: Readable<T> | null, fallback: T): T {
  return useSyncExternalStore(readable ? readable.subscribe : NO_SUBSCRIPTION, readable ? readable.get : () => fallback);
}

/**
 * NOTE: an open document made for `key` and closed, with its source, when the key changes or the component goes. The
 * key names what is open, as a document's id does, so a caller keeps no identity of its own. The document is null
 * until it is made, and for a null key.
 */
export function useDocument(key: string | null, source: () => DocumentSource, options: OpenDocumentOptions = {}): PagemarkDocument | null {
  const { all, batch, pollMs } = options;
  const [document, setDocument] = useState<PagemarkDocument | null>(null);
  const make = useRef(source);
  make.current = source;
  useEffect(() => {
    if (key === null) return undefined;
    const opened = openDocument(make.current(), { all, batch, pollMs });
    setDocument(opened);
    return () => {
      opened.close();
      setDocument(null);
    };
  }, [key, all, batch, pollMs]);
  return document;
}

/** NOTE: how far a document has come: its status, its pages' sizes, and the pages with whatever words have arrived. */
export function useDocumentState(document: PagemarkDocument | null): DocumentState {
  return useReadable(document, NOT_OPEN);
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
export function useComparison(before: HasPages | null, after: HasPages | null) {
  const changes = useMemo(() => (before && after ? compareReadings(before.pages, after.pages) : []), [before, after]);
  const marksBefore = useMemo(() => comparisonMarks(changes, "before"), [changes]);
  const marksAfter = useMemo(() => comparisonMarks(changes, "after"), [changes]);
  return { changes, marksBefore, marksAfter };
}

/**
 * NOTE: what changed between two versions of a document, by paragraph, and each side's marks. `focusOf(change, side)`
 * gives the ids to hand that side's viewer as `focusedMarkId`, so the change is lit whole and brought into view.
 */
export function useParagraphComparison(before: HasPages | null, after: HasPages | null) {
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
