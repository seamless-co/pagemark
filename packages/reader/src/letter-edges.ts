import type { Box } from "pagemark-core";

/**
 * NOTE: how wide a letter usually is beside an ordinary small one, in coarse groups that hold for serif and sans-serif
 * print alike. Punctuation is its own group, narrower than the slim letters: counted with them, a full stop is given
 * too much room and the boundary before it lands inside the word's last letter.
 */
const PUNCTUATION = new Set(".,;:'!|`\"");
const SLIM = new Set("iljtfI1()[]-");
const WIDE = new Set("mwMW@%&");
const PUNCTUATION_WIDTH = 0.45;
const SLIM_WIDTH = 0.55;
const WIDE_WIDTH = 1.5;
const CAPITAL_WIDTH = 1.3;
const CAPITAL = /\p{Lu}/u;

/** NOTE: how far from the estimate, in average letters of the word, a measured boundary may be and still be believed. */
const BELIEVED_WITHIN = 0.5;

function widthOf(letter: string): number {
  if (PUNCTUATION.has(letter)) return PUNCTUATION_WIDTH;
  if (SLIM.has(letter)) return SLIM_WIDTH;
  if (WIDE.has(letter)) return WIDE_WIDTH;
  return CAPITAL.test(letter) ? CAPITAL_WIDTH : 1;
}

/**
 * NOTE: where each letter of a word starts and ends when only the word's box is known: one boundary more than the
 * word has letters, from the box's left edge to its right, each letter given room by how wide it usually is.
 */
export function estimateEdges(text: string, box: Box): number[] {
  const letters = [...text];
  const total = letters.reduce((sum, letter) => sum + widthOf(letter), 0);
  const edges = [box.x];
  let used = 0;
  for (const letter of letters) {
    used += widthOf(letter);
    edges.push(box.x + (box.width * used) / total);
  }
  if (letters.length > 0) edges[letters.length] = box.x + box.width;
  return edges;
}

/**
 * NOTE: an OCR engine's own letter boundaries, each kept where it is near the estimate and replaced by the estimate
 * where it is not. Measured against the true boundaries of two scanned files, Tesseract's are closer than the
 * estimate on average but more than a letter off about one time in ten, most often between a word's last letter and
 * the punctuation after it; this keeps what it gets right and drops what it gets wrong.
 */
export function settleEdges(text: string, box: Box, measured: ReadonlyArray<number> | undefined): number[] {
  const estimate = estimateEdges(text, box);
  if (!measured || measured.length !== estimate.length) return estimate;
  const last = estimate.length - 1;
  const believed = (BELIEVED_WITHIN * box.width) / Math.max(1, last);
  return estimate.map((guess, index) => {
    const edge = measured[index];
    if (index === 0 || index === last || edge === undefined) return guess;
    return Math.abs(edge - guess) > believed ? guess : edge;
  });
}
