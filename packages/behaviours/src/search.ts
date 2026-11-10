import { findQuote, type Match, type PageReading } from "pagemark-core";
import type { PagemarkDocument } from "pagemark-document";
import type { ViewerMark } from "pagemark-viewer";

import { Behaviour } from "./behaviour.ts";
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

export type SearchState = QuoteSearch & {
  quote: string;
  /** NOTE: true while the quote is still being looked for in pages whose words have not arrived, so "not found" is not yet the answer. */
  isPartial: boolean;
};

const NO_SEARCH: SearchState = { quote: "", matches: [], marks: [], focused: -1, focusedMarkId: null, isPartial: false };

/**
 * NOTE: looks for a quote in a document and steps through the places it occurs. What is found in the words already
 * here is shown at once; setting a quote fetches the rest, and `isPartial` says while they are on their way.
 */
export class Search extends Behaviour<SearchState> {
  constructor(document: PagemarkDocument | null) {
    super(document, NO_SEARCH);
  }

  readonly setQuote = (quote: string): void => {
    if (quote === this.get().quote) return;
    this.change(this.#found(quote, 0));
    if (quote.trim() !== "") this.document?.whole().catch(() => undefined);
  };

  readonly set = (inputs: { quote: string }): void => this.setQuote(inputs.quote);
  readonly next = (): void => this.focus(stepFocus(this.get().focused, 1, this.get().matches.length));
  readonly previous = (): void => this.focus(stepFocus(this.get().focused, -1, this.get().matches.length));

  /** NOTE: puts one match in focus, held inside the range of what was found. Nothing is looked for again. */
  readonly focus = (index: number): void => {
    const state = this.get();
    const focused = state.matches.length === 0 ? -1 : Math.min(Math.max(index, 0), state.matches.length - 1);
    if (focused !== state.focused) this.change({ ...state, focused, focusedMarkId: focused === -1 ? null : `${SEARCH_MARKS}-${focused}` });
  };

  protected follow(state: SearchState): SearchState {
    return this.#found(state.quote, state.focused);
  }

  #found(quote: string, focus: number): SearchState {
    return { ...quoteSearch(this.pages, quote, focus), quote, isPartial: quote.trim() !== "" && !this.isComplete };
  }
}
