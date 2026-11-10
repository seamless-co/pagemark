import { nearestWord, type PageReading, wordRangeRects, wordRangeText } from "pagemark-core";
import type { PagemarkDocument } from "pagemark-document";
import type { ViewerDrag, ViewerMark } from "pagemark-viewer";

import { Behaviour } from "./behaviour.ts";

/** NOTE: a run of whole words on one page. */
export type WordRange = { page: number; first: number; last: number };

/** NOTE: the words from the one nearest where a drag began to the one nearest where it is now, in reading order. */
export function selectionFromDrag(pages: ReadonlyArray<PageReading>, drag: ViewerDrag): WordRange | null {
  const page = pages[drag.page];
  if (!page) return null;
  const from = nearestWord(page, drag.from.x, drag.from.y);
  const to = nearestWord(page, drag.to.x, drag.to.y);
  if (from === null || to === null) return null;
  return { page: drag.page, first: Math.min(from, to), last: Math.max(from, to) };
}

export function selectionText(pages: ReadonlyArray<PageReading>, selection: WordRange | null): string {
  const page = selection ? pages[selection.page] : undefined;
  return selection && page ? wordRangeText(page, selection.first, selection.last) : "";
}

export function selectionMarks(pages: ReadonlyArray<PageReading>, selection: WordRange | null): ViewerMark[] {
  const page = selection ? pages[selection.page] : undefined;
  if (!selection || !page) return [];
  return [{ id: "selection", page: selection.page, rects: wordRangeRects(page, selection.first, selection.last), tone: "selection" }];
}

export type WordSelectionState = { range: WordRange | null; text: string; marks: ViewerMark[] };

const NO_SELECTION: WordSelectionState = { range: null, text: "", marks: [] };

/**
 * NOTE: the words a reader drags across, kept as a mark with their text, for an application that does something
 * with them. Hand `onDrag` to the viewer. It is the application's own selection; the browser's is the viewer's text.
 */
export class WordSelection extends Behaviour<WordSelectionState> {
  constructor(document: PagemarkDocument | null) {
    super(document, NO_SELECTION);
  }

  readonly onDrag = (drag: ViewerDrag): void => this.change(this.#of(selectionFromDrag(this.pages, drag)));
  readonly clear = (): void => this.change(NO_SELECTION);

  protected follow(state: WordSelectionState): WordSelectionState {
    return this.#of(state.range);
  }

  #of(range: WordRange | null): WordSelectionState {
    return range ? { range, text: selectionText(this.pages, range), marks: selectionMarks(this.pages, range) } : NO_SELECTION;
  }
}
