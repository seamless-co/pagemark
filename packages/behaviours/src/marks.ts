import type { Match } from "pagemark-core";
import type { ViewerMark } from "pagemark-viewer";

/** NOTE: one mark per place a quote occurs, named `<prefix>-<order>` so a press or a hover can be traced back to it. */
export function matchMarks(matches: ReadonlyArray<Match>, prefix: string, tone?: string): ViewerMark[] {
  return matches.map((match, order) => ({ id: `${prefix}-${order}`, page: match.page, rects: match.rects, tone }));
}

/** NOTE: the order a mark was given by `matchMarks`, or null when the id is not one of `prefix`'s. */
export function markOrder(id: string, prefix: string): number | null {
  if (!id.startsWith(`${prefix}-`)) return null;
  const order = Number(id.slice(prefix.length + 1));
  return Number.isInteger(order) ? order : null;
}
