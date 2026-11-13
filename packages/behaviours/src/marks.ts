import type { Change, HiddenRun, Match, ParagraphChange } from "pagemark-core";
import type { ViewerMark } from "pagemark-viewer";

import type { Side } from "./comparison.ts";
import type { LocatedQuote } from "./quotes.ts";

const NEXT_PAGE = "-next";

/**
 * NOTE: a mark that carries what it stands for, as every mark made here does. A viewer hands a mark back on a press
 * and on a hover, so the match or the change behind it is read from the mark itself.
 * INVARIANT: a mark's id is an identity and nothing more. Nothing builds one to say what a mark is, and nothing reads
 * one to find out.
 */
export type Marked<Of> = ViewerMark<Of> & { of: Of };

/** NOTE: `order` is the match's place among the matches it was made with, and `group` the name they were given. */
export type MatchMark = Marked<{ kind: "match"; group: string; order: number; match: Match }>;
/** NOTE: `quote` is the quote's place in the list, `order` the match's place among that quote's matches. */
export type QuoteMark = Marked<{ kind: "quote"; quote: number; order: number; text: string; match: Match }>;
export type HiddenMark = Marked<{ kind: "hidden"; order: number; run: HiddenRun }>;
/** NOTE: `order` is the change's place among the changes, `span` which of its runs of words on that side. */
export type ChangeMark = Marked<{ kind: "change"; order: number; span: number; side: Side; change: Change }>;
export type ParagraphMark = Marked<{ kind: "paragraph"; order: number; side: Side; change: ParagraphChange }>;

/** NOTE: everything a mark made here can stand for, told apart by `kind`. */
export type MarkOf = (MatchMark | QuoteMark | HiddenMark | ChangeMark | ParagraphMark)["of"];

/**
 * NOTE: one mark for a match, or two for one that runs over a page break, the second on the page after. Both carry
 * the same thing. The first alone carries the label, so a reader stepping through marks stops once at each match.
 */
function marksOf<Of>(match: Match, id: string, tone: string | undefined, of: Of, label: string): Marked<Of>[] {
  const first = { id, page: match.page, rects: match.rects, tone, label, of };
  return match.continued ? [first, { id: `${id}${NEXT_PAGE}`, page: match.continued.page, rects: match.continued.rects, tone, of }] : [first];
}

/** NOTE: the marks of every place a quote occurs. `group` names them apart from other marks in the same viewer. */
export function matchMarks(matches: ReadonlyArray<Match>, group: string, tone?: string): MatchMark[] {
  return matches.flatMap((match, order) => marksOf(match, `${group}-${order}`, tone, { kind: "match" as const, group, order, match }, `Match ${order + 1} of ${matches.length}`));
}

/** NOTE: the marks of a list of quotes, as `locateQuotes` gives it. Each says which quote it is and which of that quote's places. */
export function quoteMarks(located: ReadonlyArray<LocatedQuote>, tone = "quote"): QuoteMark[] {
  return located.flatMap((entry, quote) =>
    entry.matches.flatMap((match, order) =>
      marksOf(match, `quote-${quote}-${order}`, tone, { kind: "quote" as const, quote, order, text: entry.quote, match }, `Quote "${entry.quote}", place ${order + 1} of ${entry.matches.length}`),
    ),
  );
}

/**
 * NOTE: the first of `marks` that stands for a thing of `kind`, or null: how a press or a hover is traced back to a
 * match or a change. A mark that stands for nothing, or for something of an application's own, is passed over.
 */
export function markOfKind<Kind extends MarkOf["kind"]>(marks: ReadonlyArray<ViewerMark>, kind: Kind): Marked<Extract<MarkOf, { kind: Kind }>> | null {
  for (const mark of marks) {
    const of: unknown = mark.of;
    if (typeof of === "object" && of !== null && "kind" in of && of.kind === kind) return mark as Marked<Extract<MarkOf, { kind: Kind }>>;
  }
  return null;
}

/** NOTE: the ids of every mark that stands for the thing at `order`: what to hand a viewer's focus to light the whole of it. */
export function markIds(marks: ReadonlyArray<Marked<{ order: number }>>, order: number): string[] {
  return marks.filter((mark) => mark.of.order === order).map((mark) => mark.id);
}
