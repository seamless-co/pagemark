import { BoxSelection, comparisonMarks, HiddenWords, LineHover, linkViewers, paragraphMarkIds, paragraphMarks, Search, type Side, WordSelection } from "pagemark-behaviours";
import { compareParagraphs, compareReadings, type PageReading } from "pagemark-core";
import { type DocumentSource, type DocumentState, NOT_OPEN, openDocument, type OpenDocumentOptions, type PagemarkDocument, type Readable } from "pagemark-document";
import type { Viewer } from "pagemark-viewer";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

/**
 * NOTE: every hook here only binds a behaviour from `pagemark-behaviours` to React's state. None holds logic of its
 * own, so another framework gets the same behaviour by writing the same few lines of binding.
 * NOTE: a behaviour is made while rendering and never closed. That is safe because a behaviour holds on to nothing
 * until it is listened to, and lets go when the last listener leaves.
 */

const NO_SUBSCRIPTION = () => () => undefined;

/** NOTE: anything that holds a document's pages: a reading, or a document's state. */
type HasPages = { readonly pages: ReadonlyArray<PageReading> };

/**
 * NOTE: follows anything that holds a state and says when it changes: a document, a behaviour, one of your own. With
 * a `fallback` it also takes null, and gives the fallback while there is nothing to follow.
 * NOTE: a server renders what the thing holds at that moment, as a browser's first render does.
 */
export function useReadable<T>(readable: Readable<T>): T;
export function useReadable<T>(readable: Readable<T> | null, fallback: T): T;
export function useReadable<T>(readable: Readable<T> | null, fallback?: T): T {
  const get = readable ? readable.get : () => fallback as T;
  return useSyncExternalStore(readable ? readable.subscribe : NO_SUBSCRIPTION, get, get);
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

/**
 * NOTE: looks for `quote` in a document: the places it occurs, their marks, the one in focus, and the commands that
 * step through them. A new document starts a new search.
 * CONSTRAINT: the state comes from `stateFor(quote)` during the render, and the quote is set after it. Reading the
 * search's own state would show the last quote's matches for one render.
 */
export function useSearch(document: PagemarkDocument | null, quote: string) {
  const search = useMemo(() => new Search(document), [document]);
  const found = useCallback(() => search.stateFor(quote), [search, quote]);
  const state = useSyncExternalStore(search.subscribe, found, found);
  useEffect(() => search.setQuote(quote), [search, quote]);
  return useMemo(() => ({ ...state, next: search.next, previous: search.previous, focus: search.focus }), [state, search]);
}

/** NOTE: the line under the pointer, described, with its mark. Hand `onPointer` to the viewer. */
export function useLineHover(document: PagemarkDocument | null) {
  const hover = useMemo(() => new LineHover(document), [document]);
  const state = useReadable(hover);
  return useMemo(() => ({ ...state, onPointer: hover.onPointer }), [state, hover]);
}

/** NOTE: the words a drag runs over, in reading order, with their text and marks. Hand `onDrag` to the viewer. */
export function useWordSelection(document: PagemarkDocument | null) {
  const selection = useMemo(() => new WordSelection(document), [document]);
  const state = useReadable(selection);
  return useMemo(() => ({ ...state, onDrag: selection.onDrag, clear: selection.clear }), [state, selection]);
}

/** NOTE: a box a reader drags, and the words inside it. Hand `onDrag` to the viewer. */
export function useBoxSelection(document: PagemarkDocument | null) {
  const box = useMemo(() => new BoxSelection(document), [document]);
  const state = useReadable(box);
  return useMemo(() => ({ ...state, onDrag: box.onDrag, clear: box.clear }), [state, box]);
}

/** NOTE: the words a reader cannot see, in runs, with a mark for each and their count. */
export function useHiddenWords(document: PagemarkDocument | null) {
  return useReadable(useMemo(() => new HiddenWords(document), [document]));
}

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
