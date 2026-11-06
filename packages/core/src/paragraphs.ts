import type { Box, Line, PageReading } from "./types.ts";

/**
 * NOTE: a run of lines on one page that belong together: a paragraph of prose, one item of a list, a heading.
 * It is worked out from where the lines sit and how they begin, since a reading carries no such thing itself.
 */
export type Paragraph = {
  page: number;
  firstLine: number;
  lastLine: number;
  /** NOTE: its words, the list marker among them when it has one. */
  firstWord: number;
  lastWord: number;
  /** NOTE: the box around all of it. */
  box: Box;
  /** NOTE: one box for each of its lines. */
  rects: Box[];
  /** NOTE: its words in reading order with one space between, without the list marker. */
  text: string;
  /** NOTE: what a list item begins with, such as a bullet or "2.", when it begins with one. */
  marker?: string;
};

/** NOTE: a bullet, a dash, a number or a letter set off as a list's does, standing as a word of its own. */
const MARKER = /^(?:[•◦▪▫‣⁃∙·●○■□▸▹►*+–—-]|\(?\d{1,3}[.)]|\([a-z]\)|[a-z]\))$/;
/** NOTE: a line this many times further below the last than lines usually are starts a paragraph. */
const WIDER_GAP = 1.25;
/** NOTE: a line this many times as tall as its neighbour is in other print, as a heading is. */
const OTHER_PRINT = 1.6;
/**
 * CONSTRAINT: a line's height is that of the letters it happens to hold, so two lines in the same print differ by up
 * to a third. Heights within this of each other are taken for the same print when the usual pitch is worked out.
 */
const SAME_PRINT = 1.5;
/** NOTE: the share of a line's height by which a left edge may wander and still be the same edge. */
const EDGE_SLACK = 0.35;
/** NOTE: a label ends within this many words of the start of its line. */
const LABEL_WORDS = 5;
/** NOTE: with too few lines to tell the usual pitch from, it is taken as this many times a line's height. */
const UNKNOWN_PITCH = 1.6;
const FEWEST_PITCHES = 2;

const apart = (first: number, second: number) => Math.max(first, second) / Math.max(Math.min(first, second), Number.EPSILON);

/**
 * NOTE: how far below one another lines of this print usually start on the page: the lower quarter of the distances
 * between neighbouring lines of that print, so the gaps between paragraphs, which are the larger ones, do not count.
 */
function usualPitch(lines: ReadonlyArray<Line>, height: number): number {
  const pitches: number[] = [];
  for (let index = 1; index < lines.length; index += 1) {
    const [above, below] = [lines[index - 1], lines[index]];
    if (!above || !below) continue;
    const pitch = below.box.y - above.box.y;
    const tallest = Math.max(above.box.height, below.box.height);
    if (pitch > 0 && apart(above.box.height, below.box.height) <= SAME_PRINT && apart(tallest, height) <= SAME_PRINT) pitches.push(pitch);
  }
  if (pitches.length < FEWEST_PITCHES) return height * UNKNOWN_PITCH;
  pitches.sort((first, second) => first - second);
  return pitches[Math.floor(pitches.length / 4)] ?? height * UNKNOWN_PITCH;
}

/**
 * NOTE: the paragraphs of a page, in reading order. A line starts a paragraph when it is not below the last one (a
 * new column), is in other print, begins with a list marker or with a label ending in a colon, sits further below
 * than lines usually do, or leaves the left edge the paragraph keeps. That edge is where a list item's words begin,
 * or its marker; for prose it is the edge of the last line, and a first line may be set in from it.
 * CONSTRAINT: a paragraph ends with its page, so one that runs onto the next page is two.
 */
export function paragraphs(page: PageReading): Paragraph[] {
  const { lines, words } = page;
  const wordsOf = (line: Line) => words.slice(line.firstWord, line.lastWord + 1);
  const markerOf = (line: Line): string | undefined => {
    const first = words[line.firstWord]?.text ?? "";
    return line.lastWord > line.firstWord && MARKER.test(first) ? first : undefined;
  };
  const hasLabel = (line: Line): boolean => {
    const texts = wordsOf(line).map((word) => word.text);
    if (!/^[\p{Lu}\p{Nd}]/u.test(texts[0] ?? "")) return false;
    const end = texts.slice(0, LABEL_WORDS).findIndex((text) => text.endsWith(":"));
    return end !== -1 && end < texts.length - 1;
  };

  type Open = { firstLine: number; lastLine: number; marker?: string; edge: number; wordsEdge: number };
  const found: Open[] = [];
  let open: Open | null = null;

  const startsParagraph = (line: Line, above: Line, current: Open): boolean => {
    if (line.box.y < above.box.y + above.box.height / 2) return true;
    if (apart(line.box.height, above.box.height) > OTHER_PRINT) return true;
    if (markerOf(line) !== undefined || hasLabel(line)) return true;
    const tallest = Math.max(line.box.height, above.box.height);
    if (line.box.y - above.box.y > usualPitch(lines, tallest) * WIDER_GAP) return true;
    const slack = tallest * EDGE_SLACK;
    if (current.marker !== undefined) return line.box.x < current.edge - slack || line.box.x > current.wordsEdge + slack;
    if (line.box.x > above.box.x + slack) return true;
    return line.box.x < above.box.x - slack && current.lastLine > current.firstLine;
  };

  lines.forEach((line, index) => {
    const above = lines[index - 1];
    if (open && above && !startsParagraph(line, above, open)) {
      open.lastLine = index;
      return;
    }
    const marker = markerOf(line);
    open = { firstLine: index, lastLine: index, marker, edge: line.box.x, wordsEdge: marker === undefined ? line.box.x : (words[line.firstWord + 1]?.box.x ?? line.box.x) };
    found.push(open);
  });

  return found.flatMap(({ firstLine, lastLine, marker }) => {
    const [first, last] = [lines[firstLine], lines[lastLine]];
    if (!first || !last) return [];
    const rects = lines.slice(firstLine, lastLine + 1).map((line) => ({ ...line.box }));
    const left = Math.min(...rects.map((rect) => rect.x));
    const top = Math.min(...rects.map((rect) => rect.y));
    const box = { x: left, y: top, width: Math.max(...rects.map((rect) => rect.x + rect.width)) - left, height: Math.max(...rects.map((rect) => rect.y + rect.height)) - top };
    const text = words
      .slice(first.firstWord + (marker === undefined ? 0 : 1), last.lastWord + 1)
      .map((word) => word.text)
      .join(" ");
    return [{ page: page.index, firstLine, lastLine, firstWord: first.firstWord, lastWord: last.lastWord, box, rects, text, ...(marker === undefined ? {} : { marker }) }];
  });
}
