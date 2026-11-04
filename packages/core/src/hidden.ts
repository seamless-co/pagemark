import { wordRangeRects, wordRangeText } from "./locate.ts";
import type { Box, PageReading, Word } from "./types.ts";

/** NOTE: hidden words that follow one another on one line and are hidden for the same reason, taken together as a reader would read them. */
export type HiddenRun = {
  page: number;
  firstWord: number;
  lastWord: number;
  hidden: NonNullable<Word["hidden"]>;
  text: string;
  rects: Box[];
};

/** NOTE: everything a document carries that a reader cannot see, in reading order. */
export function hiddenRuns(pages: ReadonlyArray<PageReading>): HiddenRun[] {
  const runs: HiddenRun[] = [];
  for (const page of pages) {
    let open: { firstWord: number; lastWord: number; hidden: NonNullable<Word["hidden"]>; line: number } | null = null;
    const close = () => {
      if (!open) return;
      const { firstWord, lastWord, hidden } = open;
      runs.push({ page: page.index, firstWord, lastWord, hidden, text: wordRangeText(page, firstWord, lastWord), rects: wordRangeRects(page, firstWord, lastWord) });
      open = null;
    };
    page.words.forEach((word, index) => {
      if (open && word.hidden === open.hidden && word.line === open.line) {
        open.lastWord = index;
        return;
      }
      close();
      if (word.hidden) open = { firstWord: index, lastWord: index, hidden: word.hidden, line: word.line };
    });
    close();
  }
  return runs;
}
