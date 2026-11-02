import type { Box, PageReading } from "pagemark-core";

import { assemble, type WordDraft } from "./assemble.ts";
import type { PdfChar, PdfPageText } from "./pdfium.ts";

const LINE_FEED = 0x0a;
const CARRIAGE_RETURN = 0x0d;

function isLineBreak(code: number): boolean {
  return code === LINE_FEED || code === CARRIAGE_RETURN;
}

function isSeparator(code: number): boolean {
  return (
    code <= 0x20 ||
    code === 0xa0 ||
    code === 0x3000 ||
    code === 0xfeff ||
    code === 0xfffe ||
    code === 0xffff ||
    (code >= 0x2000 && code <= 0x200b)
  );
}

function hasArea(char: PdfChar): boolean {
  return char.right > char.left && char.bottom > char.top;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function union(a: Box, b: Box): Box {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

function wordBox(chars: ReadonlyArray<PdfChar>): Box | null {
  const drawn = chars.filter(hasArea);
  if (drawn.length === 0) return null;
  const left = Math.min(...drawn.map((char) => char.left));
  const top = Math.min(...drawn.map((char) => char.top));
  const right = Math.max(...drawn.map((char) => char.right));
  const bottom = Math.max(...drawn.map((char) => char.bottom));
  return { x: round(left), y: round(top), width: round(right - left), height: round(bottom - top) };
}

/** NOTE: left out when the characters do not advance left to right, as in turned or right-to-left text. */
function wordEdges(chars: ReadonlyArray<PdfChar>, box: Box): number[] | undefined {
  const edges: number[] = [box.x];
  for (let index = 1; index < chars.length; index += 1) {
    const previous = chars[index - 1];
    const char = chars[index];
    const last = edges[edges.length - 1] ?? box.x;
    if (!previous || !char || !hasArea(char)) {
      edges.push(last);
      continue;
    }
    const edge = hasArea(previous) ? (previous.right + char.left) / 2 : char.left;
    if (edge < last - 0.5) return undefined;
    edges.push(round(Math.max(edge, last)));
  }
  edges.push(round(box.x + box.width));
  return edges;
}

function isOnLine(line: Box, word: Box): boolean {
  const overlap = Math.min(line.y + line.height, word.y + word.height) - Math.max(line.y, word.y);
  const isLevel = overlap > 0.4 * Math.min(line.height, word.height);
  const continues = word.x > line.x + line.width - 2 * line.height;
  return isLevel && continues;
}

export function isSeparatorCode(code: number): boolean {
  return isSeparator(code);
}

export function layerWords(page: PdfPageText): Pick<PageReading, "text" | "words" | "lines"> {
  const groups: WordDraft[][] = [];
  let lineBox: Box | null = null;
  let pending: PdfChar[] = [];
  let breaksLine = false;

  const endWord = () => {
    if (pending.length === 0) return;
    const chars = pending;
    pending = [];
    const box = wordBox(chars);
    if (!box) return;
    const draft: WordDraft = { text: String.fromCodePoint(...chars.map((char) => char.code)), box, edges: wordEdges(chars, box) };
    const current = groups[groups.length - 1];
    if (!current || !lineBox || breaksLine || !isOnLine(lineBox, box)) {
      groups.push([draft]);
      lineBox = box;
    } else {
      current.push(draft);
      lineBox = union(lineBox, box);
    }
    breaksLine = false;
  };

  for (const char of page.chars) {
    if (isSeparator(char.code)) {
      endWord();
      if (isLineBreak(char.code)) breaksLine = true;
    } else {
      pending.push(char);
    }
  }
  endWord();
  return assemble(groups);
}
