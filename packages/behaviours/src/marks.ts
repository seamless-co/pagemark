import type { Match } from "pagemark-core";
import type { ViewerMark } from "pagemark-viewer";

const NEXT_PAGE = "-next";

/**
 * NOTE: one mark per place a quote occurs, named `<prefix>-<order>` so a press or a hover can be traced back to it.
 * A match that runs over a page break has a second mark on the page after, named `<prefix>-<order>-next`.
 */
export function matchMarks(matches: ReadonlyArray<Match>, prefix: string, tone?: string): ViewerMark[] {
  return matches.flatMap((match, order) => {
    const first = { id: `${prefix}-${order}`, page: match.page, rects: match.rects, tone };
    return match.continued ? [first, { id: `${prefix}-${order}${NEXT_PAGE}`, page: match.continued.page, rects: match.continued.rects, tone }] : [first];
  });
}

/** NOTE: the order of the match a mark from `matchMarks` belongs to, or null when the id is not one of `prefix`'s. */
export function markOrder(id: string, prefix: string): number | null {
  if (!id.startsWith(`${prefix}-`)) return null;
  const rest = id.slice(prefix.length + 1);
  const digits = rest.endsWith(NEXT_PAGE) ? rest.slice(0, -NEXT_PAGE.length) : rest;
  return /^\d+$/.test(digits) ? Number(digits) : null;
}
