import type { Box, PageReading, Word } from "./types.ts";

type WordEnd = { word: number; char: number };

function charLeft(word: Word, char: number): number {
  return word.edges?.[char] ?? word.box.x;
}

function charRight(word: Word, char: number): number {
  return word.edges?.[char + 1] ?? word.box.x + word.box.width;
}

/**
 * NOTE: a line that slopes, as on a photographed page, has a box far taller than its words, so its words' own heights
 * are used instead. A word more than twice as tall as the line's middle word, such as a stamp OCR read into the line,
 * is left out of the comparison: counted, it would make the line look level and every mark on it as tall as the stamp.
 */
function isLevelLine(page: PageReading, lineIndex: number): boolean {
  const line = page.lines[lineIndex];
  if (!line) return false;
  const heights = page.words
    .slice(line.firstWord, line.lastWord + 1)
    .map((word) => word.box.height)
    .sort((a, b) => a - b);
  const middle = heights[Math.floor(heights.length / 2)] ?? 0;
  const tallest = Math.max(0, ...heights.filter((height) => height <= middle * 2));
  return line.box.height <= tallest * 1.5;
}

/** NOTE: one box per line the words run over, from a character of the first word to a character of the last. */
export function rangeRects(page: PageReading, first: WordEnd, last: WordEnd): Box[] {
  const rects: Box[] = [];
  let current: { line: number; left: number; right: number; top: number; bottom: number } | null = null;
  const flush = () => {
    if (!current) return;
    const line = page.lines[current.line];
    const top = line && isLevelLine(page, current.line) ? line.box.y : current.top;
    const bottom = line && isLevelLine(page, current.line) ? line.box.y + line.box.height : current.bottom;
    rects.push({ x: current.left, y: top, width: current.right - current.left, height: bottom - top });
    current = null;
  };
  for (let index = first.word; index <= last.word; index += 1) {
    const word = page.words[index];
    if (!word) continue;
    const left = index === first.word ? charLeft(word, first.char) : word.box.x;
    const right = index === last.word ? charRight(word, last.char) : word.box.x + word.box.width;
    if (current && current.line === word.line) {
      current.left = Math.min(current.left, left);
      current.right = Math.max(current.right, right);
      current.top = Math.min(current.top, word.box.y);
      current.bottom = Math.max(current.bottom, word.box.y + word.box.height);
    } else {
      flush();
      current = { line: word.line, left, right, top: word.box.y, bottom: word.box.y + word.box.height };
    }
  }
  flush();
  return rects;
}

export function wordRangeRects(page: PageReading, firstWord: number, lastWord: number): Box[] {
  const last = page.words[lastWord];
  return rangeRects(page, { word: firstWord, char: 0 }, { word: lastWord, char: last ? [...last.text].length - 1 : 0 });
}

export function wordRangeText(page: PageReading, firstWord: number, lastWord: number): string {
  const first = page.words[firstWord];
  const last = page.words[lastWord];
  return first && last ? page.text.slice(first.start, last.end) : "";
}

export function lineText(page: PageReading, lineIndex: number): string {
  const line = page.lines[lineIndex];
  return line ? wordRangeText(page, line.firstWord, line.lastWord) : "";
}

function contains(box: Box, x: number, y: number, slack = 0): boolean {
  return x >= box.x - slack && x <= box.x + box.width + slack && y >= box.y - slack && y <= box.y + box.height + slack;
}

function distance(box: Box, x: number, y: number): number {
  const dx = Math.max(box.x - x, 0, x - (box.x + box.width));
  const dy = Math.max(box.y - y, 0, y - (box.y + box.height));
  return Math.hypot(dx, dy);
}

/** NOTE: the line under a point, preferring the shortest when boxes overlap, as a stamp over a paragraph does. */
export function lineAt(page: PageReading, x: number, y: number): number | null {
  let found: number | null = null;
  let smallest = Number.POSITIVE_INFINITY;
  page.lines.forEach((line, index) => {
    if (!contains(line.box, x, y, 1.5)) return;
    const hasWordNear = page.words.slice(line.firstWord, line.lastWord + 1).some((word) => distance(word.box, x, y) <= word.box.height * 2);
    if (!hasWordNear) return;
    const area = line.box.width * line.box.height;
    if (area < smallest) {
      smallest = area;
      found = index;
    }
  });
  return found;
}

export function nearestWord(page: PageReading, x: number, y: number): number | null {
  let found: number | null = null;
  let nearest = Number.POSITIVE_INFINITY;
  page.words.forEach((word, index) => {
    const away = distance(word.box, x, y);
    if (away < nearest) {
      nearest = away;
      found = index;
    }
  });
  return found;
}

export type RegionReading = { text: string; rects: Box[]; wordCount: number };

/** NOTE: the words whose centre lies inside the box, in reading order, with a line break wherever the page has one. */
export function readRegion(page: PageReading, box: Box): RegionReading {
  const rects: Box[] = [];
  let text = "";
  let wordCount = 0;
  let run: { first: number; last: number } | null = null;
  let previousLine = -1;
  const flush = () => {
    if (run) rects.push(...wordRangeRects(page, run.first, run.last));
    run = null;
  };
  page.words.forEach((word, index) => {
    const isInside = contains(box, word.box.x + word.box.width / 2, word.box.y + word.box.height / 2);
    if (!isInside) {
      flush();
      return;
    }
    if (wordCount > 0) text += word.line === previousLine ? " " : "\n";
    text += word.text;
    wordCount += 1;
    previousLine = word.line;
    if (run && word.line === page.words[run.last]?.line) run.last = index;
    else {
      flush();
      run = { first: index, last: index };
    }
  });
  flush();
  return { text, rects, wordCount };
}
