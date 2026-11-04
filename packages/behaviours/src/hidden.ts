import type { HiddenRun } from "pagemark-core";
import type { ViewerMark } from "pagemark-viewer";

export const HIDDEN_MARKS = "hidden";

/** NOTE: one mark for each stretch of hidden words, named `hidden-<order>`, so a reader is shown where a file says something they cannot see. */
export function hiddenMarks(runs: ReadonlyArray<HiddenRun>): ViewerMark[] {
  return runs.map((run, order) => ({ id: `${HIDDEN_MARKS}-${order}`, page: run.page, rects: run.rects, tone: "hidden" }));
}

/** NOTE: why a stretch of words is hidden, in words a reader can be shown. */
export function hiddenReason(run: Pick<HiddenRun, "hidden">): string {
  return run.hidden === "tiny" ? "too small to read" : "nothing shows where it sits";
}
