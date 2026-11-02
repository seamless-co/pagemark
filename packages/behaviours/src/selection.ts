import { nearestWord, type PageReading, wordRangeRects, wordRangeText } from "pagemark-core";
import type { ViewerDrag, ViewerMark } from "pagemark-viewer";

/** NOTE: a run of whole words on one page. */
export type WordSelection = { page: number; first: number; last: number };

/** NOTE: the words from the one nearest where a drag began to the one nearest where it is now, in reading order. */
export function selectionFromDrag(pages: ReadonlyArray<PageReading>, drag: ViewerDrag): WordSelection | null {
  const page = pages[drag.page];
  if (!page) return null;
  const from = nearestWord(page, drag.from.x, drag.from.y);
  const to = nearestWord(page, drag.to.x, drag.to.y);
  if (from === null || to === null) return null;
  return { page: drag.page, first: Math.min(from, to), last: Math.max(from, to) };
}

export function selectionText(pages: ReadonlyArray<PageReading>, selection: WordSelection | null): string {
  const page = selection ? pages[selection.page] : undefined;
  return selection && page ? wordRangeText(page, selection.first, selection.last) : "";
}

export function selectionMarks(pages: ReadonlyArray<PageReading>, selection: WordSelection | null): ViewerMark[] {
  const page = selection ? pages[selection.page] : undefined;
  if (!selection || !page) return [];
  return [{ id: "selection", page: selection.page, rects: wordRangeRects(page, selection.first, selection.last), tone: "selection" }];
}
