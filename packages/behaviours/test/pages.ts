import assert from "node:assert/strict";

import type { PageReading } from "pagemark-core";

export const WORD_WIDTH = 40;
export const WORD_GAP = 10;
export const LINE_HEIGHT = 12;
export const LINE_GAP = 8;
export const MARGIN = 50;

/** NOTE: a page laid out on a grid, so a test can say where a word is without measuring anything. */
export function page(index: number, lines: ReadonlyArray<string>, confidence?: number): PageReading {
  const reading: PageReading = { index, width: 600, height: 800, source: confidence === undefined ? "layer" : "ocr", text: "", words: [], lines: [] };
  lines.forEach((line, row) => {
    const y = MARGIN + row * (LINE_HEIGHT + LINE_GAP);
    const texts = line.split(" ");
    const firstWord = reading.words.length;
    if (row > 0) reading.text += "\n";
    texts.forEach((text, column) => {
      if (column > 0) reading.text += " ";
      const start = reading.text.length;
      reading.text += text;
      reading.words.push({
        text,
        box: { x: MARGIN + column * (WORD_WIDTH + WORD_GAP), y, width: WORD_WIDTH, height: LINE_HEIGHT },
        line: row,
        start,
        end: reading.text.length,
        confidence,
      });
    });
    reading.lines.push({
      box: { x: MARGIN, y, width: texts.length * (WORD_WIDTH + WORD_GAP) - WORD_GAP, height: LINE_HEIGHT },
      firstWord,
      lastWord: reading.words.length - 1,
    });
  });
  return reading;
}

export function middleOf(reading: PageReading, word: number): { x: number; y: number } {
  const box = reading.words[word]?.box;
  assert.ok(box, `word ${word} exists`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
