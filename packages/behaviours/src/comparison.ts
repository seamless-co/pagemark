import type { Box, Change, ParagraphChange } from "pagemark-core";

import type { ChangeMark, ParagraphMark } from "./marks.ts";

export type Side = "before" | "after";

/** NOTE: one mark per run of words a change touches on one side, carrying the change. Words that only moved have a tone of their own on both sides. */
export function comparisonMarks(changes: ReadonlyArray<Change>, side: Side): ChangeMark[] {
  return changes.flatMap((change, order) =>
    change[side].map((run, span) => ({
      id: `change-${order}-${span}`,
      page: run.page,
      rects: run.rects,
      tone: change.kind === "moved" ? "moved" : side === "before" ? "removed" : "added",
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
    placesOf(change, side).map(({ page, rects, tone }) => ({ id: `paragraph-${order}-${page}`, page, rects, tone, of: { kind: "paragraph", order, side, change } })),
  );
}

/** NOTE: what to say beside a paragraph change on one side: its wording on the other side, or what became of it. */
export function paragraphNote(change: ParagraphChange, side: Side): string {
  if (change.kind === "moved") return side === "before" ? "Moved from here" : "Moved here";
  if (side === "before") return change.after.text ? `Now: ${change.after.text}` : "Removed";
  return change.before.text ? `Was: ${change.before.text}` : "Added";
}
