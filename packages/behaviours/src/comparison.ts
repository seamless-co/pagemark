import type { Change } from "pagemark-core";
import type { ViewerMark } from "pagemark-viewer";

export type Side = "before" | "after";

const CHANGE_MARKS = "change";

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
