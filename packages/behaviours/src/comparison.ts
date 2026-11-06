import type { Box, Change, ParagraphChange } from "pagemark-core";
import type { ViewerMark } from "pagemark-viewer";

export type Side = "before" | "after";

const CHANGE_MARKS = "change";
const PARAGRAPH_MARKS = "paragraph";

export function changeMarkId(change: number, span = 0): string {
  return `${CHANGE_MARKS}-${change}-${span}`;
}

/** NOTE: one mark per run of words a change touches on one side, named by `changeMarkId`. Words that only moved have a tone of their own on both sides. */
export function comparisonMarks(changes: ReadonlyArray<Change>, side: Side): ViewerMark[] {
  return changes.flatMap((change, index) =>
    change[side].map((span, order) => ({
      id: changeMarkId(index, order),
      page: span.page,
      rects: span.rects,
      tone: change.kind === "moved" ? "moved" : side === "before" ? "removed" : "added",
    })),
  );
}

/** NOTE: which change, and which of its runs, a mark id from `comparisonMarks` names. */
export function changeOf(ids: ReadonlyArray<string>): { change: number; span: number } | null {
  const id = ids.find((entry) => entry.startsWith(`${CHANGE_MARKS}-`));
  if (!id) return null;
  const [, change = "0", span = "0"] = id.split("-");
  return { change: Number(change), span: Number(span) };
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

/** NOTE: the id of the mark a paragraph change has on one page, the same on both sides. */
export function paragraphMarkId(change: number, page: number): string {
  return `${PARAGRAPH_MARKS}-${change}-${page}`;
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
 * NOTE: one mark for each page a paragraph change touches on one side, named by `paragraphMarkId`, so a change is
 * lit whole by focusing the ids `paragraphMarkIds` gives. A side where no word differs still has a mark, in the tone
 * `place` or `moved`, since that is where the other side's change belongs.
 */
export function paragraphMarks(changes: ReadonlyArray<ParagraphChange>, side: Side): ViewerMark[] {
  return changes.flatMap((change, index) => placesOf(change, side).map(({ page, rects, tone }) => ({ id: paragraphMarkId(index, page), page, rects, tone })));
}

/** NOTE: every mark one paragraph change has on one side, in page order: what to hand a viewer's focus to light the change whole. */
export function paragraphMarkIds(changes: ReadonlyArray<ParagraphChange>, change: number, side: Side): string[] {
  const found = changes[change];
  return found ? placesOf(found, side).map(({ page }) => paragraphMarkId(change, page)) : [];
}

/** NOTE: which paragraph change a mark id from `paragraphMarks` names. */
export function paragraphChangeOf(ids: ReadonlyArray<string>): number | null {
  const id = ids.find((entry) => entry.startsWith(`${PARAGRAPH_MARKS}-`));
  return id ? Number(id.split("-")[1]) : null;
}

/** NOTE: what to say beside a paragraph change on one side: its wording on the other side, or what became of it. */
export function paragraphNote(change: ParagraphChange, side: Side): string {
  if (change.kind === "moved") return side === "before" ? "Moved from here" : "Moved here";
  if (side === "before") return change.after.text ? `Now: ${change.after.text}` : "Removed";
  return change.before.text ? `Was: ${change.before.text}` : "Added";
}
