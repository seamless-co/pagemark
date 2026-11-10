import { type Behaviour, comparisonMarks, linkViewers, paragraphMarkIds, paragraphMarks, type Side } from "pagemark-behaviours";
import { compareParagraphs, compareReadings, type PageReading } from "pagemark-core";
import { type DocumentSource, type DocumentState, NOT_OPEN, openDocument, type OpenDocumentOptions, type PagemarkDocument, type Readable } from "pagemark-document";
import type { Viewer } from "pagemark-viewer";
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

type StateOf<B> = B extends Readable<infer State> ? State : never;
type InputsOf<B> = B extends { set(inputs: infer Inputs): void } ? [inputs: Inputs] : [];

/**
 * NOTE: binds any behaviour to a component: `[found, search] = useBehaviour(Search, document, { quote })`. The first
 * is the behaviour's state, followed as it changes; the second is the behaviour, for its commands. A behaviour that
 * takes inputs, as a search takes its quote, is given them here and told when they change.
 * NOTE: the behaviour is made anew for a new document, which is how its state starts over, and for none it has
 * nothing. It is safe to make while rendering, since a behaviour holds on to nothing until it is listened to.
 */
export function useBehaviour<B extends Behaviour<unknown>>(Type: new (document: PagemarkDocument | null) => B, document: PagemarkDocument | null, ...inputs: InputsOf<B>): [StateOf<B>, B] {
  const behaviour = useMemo(() => new Type(document), [Type, document]);
  const given = (inputs as ReadonlyArray<unknown>)[0];
  useEffect(() => {
    if (given !== undefined) (behaviour as unknown as { set(inputs: unknown): void }).set(given);
  });
  return [useSyncExternalStore(behaviour.subscribe, behaviour.get) as StateOf<B>, behaviour];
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
