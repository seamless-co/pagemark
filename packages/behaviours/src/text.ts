import type { PageReading } from "pagemark-core";
import type { ViewerTextLine } from "pagemark-viewer";

const known = new WeakMap<PageReading, ViewerTextLine[]>();

/**
 * NOTE: every page's words as the lines a viewer lets a reader select, in page order. Words a reader cannot see are
 * left out, since the text stands for what the page shows. A page keeps the same lines while it is the same page, so
 * a viewer draws again only the pages whose words arrived or changed.
 */
export function textLines(pages: ReadonlyArray<PageReading>): ViewerTextLine[][] {
  return pages.map((page) => {
    let lines = known.get(page);
    if (!lines) {
      lines = page.lines
        .map((line) => ({
          box: line.box,
          words: page.words
            .slice(line.firstWord, line.lastWord + 1)
            .filter((word) => !word.hidden)
            .map((word) => ({ text: word.text, box: word.box })),
        }))
        .filter((line) => line.words.length > 0);
      known.set(page, lines);
    }
    return lines;
  });
}
