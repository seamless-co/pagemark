import type { ViewerTextLine } from "./types.ts";

/** NOTE: a place in a document's text: a word of a line of a page, and how many of its characters come before the place. */
export type TextPoint = { page: number; line: number; word: number; offset: number };

/**
 * NOTE: the text from one place to another, as a reader copies it: words apart by a space, lines and pages by a line
 * break. It reads the lines the viewer was given, so it is whole even where a page between the two places is not drawn.
 */
export function textBetween(text: ReadonlyArray<ReadonlyArray<ViewerTextLine> | undefined>, from: TextPoint, to: TextPoint): string {
  const lines: string[] = [];
  for (let page = from.page; page <= to.page; page += 1) {
    const pageLines = text[page] ?? [];
    const firstLine = page === from.page ? from.line : 0;
    const lastLine = page === to.page ? to.line : pageLines.length - 1;
    for (let line = firstLine; line <= lastLine; line += 1) {
      const words = pageLines[line]?.words ?? [];
      const isFirst = page === from.page && line === from.line;
      const isLast = page === to.page && line === to.line;
      const firstWord = isFirst ? from.word : 0;
      const lastWord = isLast ? to.word : words.length - 1;
      const parts: string[] = [];
      for (let word = firstWord; word <= lastWord; word += 1) {
        const whole = words[word]?.text ?? "";
        const start = isFirst && word === from.word ? from.offset : 0;
        const end = isLast && word === to.word ? to.offset : whole.length;
        parts.push(whole.slice(start, end));
      }
      lines.push(parts.join(" "));
    }
  }
  return lines.join("\n");
}
