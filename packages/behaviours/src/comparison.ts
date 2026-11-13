import { type Box, type Change, compareParagraphs, compareReadings, type PageReading, type ParagraphChange } from "pagemark-core";
import type { PagemarkDocument } from "pagemark-document";

import { Behaviour } from "./behaviour.ts";
import { type ChangeMark, type Marked, markIds, type ParagraphMark } from "./marks.ts";
import { stepFocus } from "./search.ts";

export type Side = "before" | "after";

/** NOTE: one mark per run of words a change touches on one side, carrying the change. Words that only moved have a tone of their own on both sides. */
export function comparisonMarks(changes: ReadonlyArray<Change>, side: Side): ChangeMark[] {
  return changes.flatMap((change, order) =>
    change[side].map((run, span) => ({
      id: `change-${order}-${span}`,
      page: run.page,
      rects: run.rects,
      tone: change.kind === "moved" ? "moved" : side === "before" ? "removed" : "added",
      ...(span === 0 ? { label: `Change ${order + 1} of ${changes.length}. ${changeNote(change, side)}` } : {}),
      of: { kind: "change", order, span, side, change },
    })),
  );
}

/** NOTE: what to say beside a change on one side: what it became, or what it was. */
export function changeNote(change: Change, side: Side): string {
  if (change.kind === "moved") return side === "before" ? "Moved from here" : "Moved here";
  if (side === "before") return change.afterText ? `Now: ${change.afterText}` : "Removed";
  return change.beforeText ? `Was: ${change.beforeText}` : "Added";
}

export function changeSummary(change: Change): string {
  if (change.kind === "moved") return `↕ ${change.afterText}`;
  if (change.kind === "added") return `+ ${change.afterText}`;
  if (change.kind === "removed") return `− ${change.beforeText}`;
  return `${change.beforeText} → ${change.afterText}`;
}

/**
 * NOTE: where a paragraph change shows on one side, page by page: the words that differ, or, on a side where none do
 * (words were only added on the other side, or the paragraph only moved), the paragraph itself.
 */
function placesOf(change: ParagraphChange, side: Side): Array<{ page: number; rects: Box[]; tone: string }> {
  const { spans, paragraphs } = change[side];
  const tone = change.kind === "moved" ? "moved" : spans.length === 0 ? "place" : side === "before" ? "removed" : "added";
  const pages = new Map<number, Box[]>();
  for (const { page, rects } of spans.length > 0 ? spans : paragraphs) pages.set(page, [...(pages.get(page) ?? []), ...rects]);
  return [...pages].map(([page, rects]) => ({ page, rects, tone }));
}

/**
 * NOTE: one mark for each page a paragraph change touches on one side, carrying the change, so a change is lit whole
 * by focusing every mark of its order. A side where no word differs still has a mark, in the tone `place` or
 * `moved`, since that is where the other side's change belongs.
 */
export function paragraphMarks(changes: ReadonlyArray<ParagraphChange>, side: Side): ParagraphMark[] {
  return changes.flatMap((change, order) =>
    placesOf(change, side).map(({ page, rects, tone }, place) => ({
      id: `paragraph-${order}-${page}`,
      page,
      rects,
      tone,
      ...(place === 0 ? { label: `Change ${order + 1} of ${changes.length}. ${paragraphNote(change, side)}` } : {}),
      of: { kind: "paragraph", order, side, change },
    })),
  );
}

/** NOTE: what to say beside a paragraph change on one side: its wording on the other side, or what became of it. */
export function paragraphNote(change: ParagraphChange, side: Side): string {
  if (change.kind === "moved") return side === "before" ? "Moved from here" : "Moved here";
  if (side === "before") return change.after.text ? `Now: ${change.after.text}` : "Removed";
  return change.before.text ? `Was: ${change.before.text}` : "Added";
}

export type ComparisonState<Changed, Mark> = {
  changes: Changed[];
  marksBefore: Mark[];
  marksAfter: Mark[];
  /** NOTE: which change is in hand, counted from 0, or -1 when there is none. */
  focused: number;
  /** NOTE: the ids of the marks the change in hand has on each side: what to hand that side's viewer as its focus. */
  focusedBefore: string[];
  focusedAfter: string[];
  /** NOTE: true while either version's words have not all arrived, so "no differences" is not yet the answer. */
  isPartial: boolean;
};

const NOTHING: ComparisonState<never, never> = { changes: [], marksBefore: [], marksAfter: [], focused: -1, focusedBefore: [], focusedAfter: [], isPartial: false };
const WAITING: ComparisonState<never, never> = { ...NOTHING, isPartial: true };

/**
 * NOTE: what changed between two versions of a document, as one object made from the two: the changes, each side's
 * marks, and the change in hand, with the commands that step through them.
 * NOTE: it tells of no change until every word of both versions is here, since a page still to come would be told as
 * a page taken out. It fetches what is missing once someone listens, and `isPartial` says while it waits.
 * NOTE: how changes are told is left to the comparison made for it: `WordComparison` by runs of words,
 * `ParagraphComparison` by paragraph.
 */
export abstract class Comparison<Changed, Mark extends Marked<{ order: number }>> extends Behaviour<ComparisonState<Changed, Mark>> {
  constructor(before: PagemarkDocument | null, after: PagemarkDocument | null) {
    super([before, after], NOTHING);
  }

  readonly next = (): void => this.focus(stepFocus(this.get().focused, 1, this.get().changes.length));
  readonly previous = (): void => this.focus(stepFocus(this.get().focused, -1, this.get().changes.length));

  /** NOTE: takes one change in hand, held inside the range of what changed. Nothing is compared again. */
  readonly focus = (index: number): void => {
    const state = this.get();
    const focused = state.changes.length === 0 ? -1 : Math.min(Math.max(index, 0), state.changes.length - 1);
    if (focused !== state.focused) this.change(this.#inHand(state, focused));
  };

  protected abstract compare(before: ReadonlyArray<PageReading>, after: ReadonlyArray<PageReading>): Changed[];
  protected abstract marks(changes: ReadonlyArray<Changed>, side: Side): Mark[];

  protected override watched(): void {
    const [before, after] = this.documents;
    if (!before || !after) return;
    for (const version of [before, after]) version.whole().catch(() => undefined);
  }

  protected follow(state: ComparisonState<Changed, Mark>): ComparisonState<Changed, Mark> {
    const [before, after] = this.documents;
    if (!before || !after) return NOTHING;
    if (!this.isComplete) return WAITING;
    const changes = this.compare(before.pages, after.pages);
    const compared = { ...NOTHING, changes, marksBefore: this.marks(changes, "before"), marksAfter: this.marks(changes, "after") };
    return this.#inHand(compared, changes.length === 0 ? -1 : Math.min(Math.max(state.focused, 0), changes.length - 1));
  }

  #inHand(state: ComparisonState<Changed, Mark>, focused: number): ComparisonState<Changed, Mark> {
    return { ...state, focused, focusedBefore: markIds(state.marksBefore, focused), focusedAfter: markIds(state.marksAfter, focused) };
  }
}

/** NOTE: tells each run of words that differs as its own change. */
export class WordComparison extends Comparison<Change, ChangeMark> {
  protected compare(before: ReadonlyArray<PageReading>, after: ReadonlyArray<PageReading>): Change[] {
    return compareReadings(before, after);
  }

  protected marks(changes: ReadonlyArray<Change>, side: Side): ChangeMark[] {
    return comparisonMarks(changes, side);
  }
}

/** NOTE: tells changes by paragraph, which reads best as a list. */
export class ParagraphComparison extends Comparison<ParagraphChange, ParagraphMark> {
  protected compare(before: ReadonlyArray<PageReading>, after: ReadonlyArray<PageReading>): ParagraphChange[] {
    return compareParagraphs(before, after);
  }

  protected marks(changes: ReadonlyArray<ParagraphChange>, side: Side): ParagraphMark[] {
    return paragraphMarks(changes, side);
  }
}
