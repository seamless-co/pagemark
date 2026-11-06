import type { PageReading } from "../src/types.ts";

const WORD_GAP = 3;
const LETTER_WIDTH = 5;

export type Laid = { x: number; y: number; text: string; height?: number };

/** NOTE: a page from lines given by where they start, so a test states a layout and nothing is measured. */
export function pageOf(lines: ReadonlyArray<Laid>): PageReading {
  const page: PageReading = { index: 0, width: 612, height: 792, source: "layer", text: "", words: [], lines: [] };
  lines.forEach((line, row) => {
    const height = line.height ?? 9;
    const firstWord = page.words.length;
    let x = line.x;
    if (row > 0) page.text += "\n";
    line.text.split(" ").forEach((text, column) => {
      if (column > 0) page.text += " ";
      const start = page.text.length;
      page.text += text;
      const width = text.length * LETTER_WIDTH;
      page.words.push({ text, box: { x, y: line.y, width, height }, line: row, start, end: page.text.length });
      x += width + WORD_GAP;
    });
    page.lines.push({ box: { x: line.x, y: line.y, width: x - WORD_GAP - line.x, height }, firstWord, lastWord: page.words.length - 1 });
  });
  return page;
}

/** NOTE: lines one under the other at a steady pitch, each a number of units further in than the left margin. */
export function stacked(texts: ReadonlyArray<string | [indent: number, text: string] | null>, pitch = 14): Laid[] {
  const laid: Laid[] = [];
  let y = 100;
  for (const entry of texts) {
    if (entry === null) {
      y += pitch / 2;
      continue;
    }
    const [indent, text] = typeof entry === "string" ? [0, entry] : entry;
    laid.push({ x: 56 + indent, y, text });
    y += pitch;
  }
  return laid;
}
