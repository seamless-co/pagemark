import { type HiddenRun, hiddenRuns } from "pagemark-core";
import type { PagemarkDocument } from "pagemark-document";

import { Behaviour } from "./behaviour.ts";
import type { HiddenMark } from "./marks.ts";

/** NOTE: one mark for each stretch of hidden words, carrying the stretch, so a reader is shown where a file says something they cannot see. */
export function hiddenMarks(runs: ReadonlyArray<HiddenRun>): HiddenMark[] {
  return runs.map((run, order) => ({
    id: `hidden-${order}`,
    page: run.page,
    rects: run.rects,
    tone: "hidden",
    label: `Hidden words "${run.text}": ${hiddenReason(run)}`,
    of: { kind: "hidden", order, run },
  }));
}

/** NOTE: why a stretch of words is hidden, in words a reader can be shown. */
export function hiddenReason(run: Pick<HiddenRun, "hidden">): string {
  return run.hidden === "tiny" ? "too small to read" : "nothing shows where it sits";
}

export type HiddenWordsState = {
  runs: HiddenRun[];
  marks: HiddenMark[];
  /** NOTE: how many words the runs hold between them. */
  count: number;
};

const NONE_HIDDEN: HiddenWordsState = { runs: [], marks: [], count: 0 };

/**
 * NOTE: the words a document carries that a reader cannot see, gathered from every page as its words arrive. Hidden
 * words may be on any page, so once someone listens it asks for the whole document, as soon as the screen is idle:
 * a list shown beside a document should not hold up its first pictures.
 */
export class HiddenWords extends Behaviour<HiddenWordsState> {
  constructor(document: PagemarkDocument | null) {
    super(document, NONE_HIDDEN);
  }

  protected override watched(): void {
    const document = this.document;
    document?.idle.then(() => document.whole()).catch(() => undefined);
  }

  protected follow(): HiddenWordsState {
    const runs = hiddenRuns(this.pages);
    if (runs.length === 0) return NONE_HIDDEN;
    return { runs, marks: hiddenMarks(runs), count: runs.reduce((sum, run) => sum + run.lastWord - run.firstWord + 1, 0) };
  }
}
