import { type HiddenRun, hiddenRuns } from "pagemark-core";
import type { PagemarkDocument } from "pagemark-document";
import type { ViewerMark } from "pagemark-viewer";

import { Behaviour } from "./behaviour.ts";

export const HIDDEN_MARKS = "hidden";

/** NOTE: one mark for each stretch of hidden words, named `hidden-<order>`, so a reader is shown where a file says something they cannot see. */
export function hiddenMarks(runs: ReadonlyArray<HiddenRun>): ViewerMark[] {
  return runs.map((run, order) => ({ id: `${HIDDEN_MARKS}-${order}`, page: run.page, rects: run.rects, tone: "hidden" }));
}

/** NOTE: why a stretch of words is hidden, in words a reader can be shown. */
export function hiddenReason(run: Pick<HiddenRun, "hidden">): string {
  return run.hidden === "tiny" ? "too small to read" : "nothing shows where it sits";
}

export type HiddenWordsState = {
  runs: HiddenRun[];
  marks: ViewerMark[];
  /** NOTE: how many words the runs hold between them. */
  count: number;
};

const NONE_HIDDEN: HiddenWordsState = { runs: [], marks: [], count: 0 };

/** NOTE: the words a document carries that a reader cannot see, gathered from every page as its words arrive. */
export class HiddenWords extends Behaviour<HiddenWordsState> {
  constructor(document: PagemarkDocument | null) {
    super(document, NONE_HIDDEN);
  }

  protected follow(): HiddenWordsState {
    const runs = hiddenRuns(this.pages);
    if (runs.length === 0) return NONE_HIDDEN;
    return { runs, marks: hiddenMarks(runs), count: runs.reduce((sum, run) => sum + run.lastWord - run.firstWord + 1, 0) };
  }
}
