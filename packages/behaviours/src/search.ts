import { findQuote, type Match, type PageReading } from "pagemark-core";
import type { ViewerMark } from "pagemark-viewer";

import { matchMarks } from "./marks.ts";

export const SEARCH_MARKS = "match";

export type QuoteSearch = {
  matches: Match[];
  marks: ViewerMark[];
  /** NOTE: which match is in focus, counted from 0, or -1 when there is none. */
  focused: number;
  focusedMarkId: string | null;
};

/** NOTE: every place a quote occurs, as marks, with the one in focus held inside the range of what was found. */
export function quoteSearch(pages: ReadonlyArray<PageReading>, quote: string, focusIndex: number): QuoteSearch {
  const matches = findQuote(pages, quote);
  const focused = matches.length === 0 ? -1 : Math.min(Math.max(focusIndex, 0), matches.length - 1);
  return { matches, marks: matchMarks(matches, SEARCH_MARKS), focused, focusedMarkId: focused === -1 ? null : `${SEARCH_MARKS}-${focused}` };
}

/** NOTE: the next or previous match, going round from the last to the first. */
export function stepFocus(current: number, by: number, count: number): number {
  if (count === 0) return 0;
  return (Math.min(Math.max(current, 0), count - 1) + by + count) % count;
}
