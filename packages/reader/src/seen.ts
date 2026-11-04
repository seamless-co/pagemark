import type { Word } from "pagemark-core";

import { isSeparatorCode } from "./layer-words.ts";
import type { PdfPageText, PdfRaster } from "./seams.ts";

/**
 * NOTE: how far apart, out of 255, two points inside a word's box must be in red, green or blue for the word to count
 * as seen. Pale grey print on white is about 50 apart; white on white, or nothing painted at all, under 10. Colour
 * counts as well as lightness, since yellow print on white is as light as the page and still plain to see.
 */
const SEEN_CONTRAST = 32;
/** NOTE: a word with a letter or a digit in it and a box lower than this, in page units, is print of about 3 points or less, which nobody reads. */
const TINY_HEIGHT = 2;
/** NOTE: the share of a page's characters that must be marked not to be painted for its text to be an OCR's, laid over a picture of the page. */
const UNPAINTED_SHARE = 0.9;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
/**
 * NOTE: how far past a word's box, in pixels of the drawn page, the look reaches. A letter that fills its whole box,
 * as a plain capital I does, has nothing to tell apart inside it and is seen only against the page around it.
 */
const SURROUND = 1;

/** NOTE: true when the drawn page shows something inside the box: any two points of it differ enough to be told apart. */
function hasInk(raster: PdfRaster, left: number, top: number, right: number, bottom: number): boolean {
  const most = [0, 0, 0];
  const least = [255, 255, 255];
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const at = (y * raster.width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        const value = raster.rgba[at + channel] ?? 0;
        if (value > (most[channel] ?? 0)) most[channel] = value;
        if (value < (least[channel] ?? 255)) least[channel] = value;
        if ((most[channel] ?? 0) - (least[channel] ?? 255) >= SEEN_CONTRAST) return true;
      }
    }
  }
  return false;
}

/**
 * NOTE: for each word of a text layer, why a reader cannot see it, or undefined when they can. It is judged by looking:
 * the page is drawn, and a word with nothing to tell apart inside its box is unseen, whatever made it so (white print,
 * print marked not to be painted, something painted over it, a place off the page).
 * CONSTRAINT: only a word with a letter or a digit in it can be hidden. Real files carry bullets and separators
 * that show nothing, by design or for want of a glyph, and counting those would bury the words that matter.
 * TRADEOFF: a word hidden behind a photograph is taken for seen, since the photograph gives its box something to show.
 */
export function hiddenWords(words: ReadonlyArray<Word>, page: { width: number; height: number }, raster: PdfRaster): Array<Word["hidden"]> {
  const scale = raster.width / page.width;
  return words.map((word) => {
    if (!LETTER_OR_DIGIT.test(word.text)) return undefined;
    if (word.box.height < TINY_HEIGHT) return "tiny";
    const left = Math.floor(word.box.x * scale);
    const top = Math.floor(word.box.y * scale);
    const right = Math.ceil((word.box.x + word.box.width) * scale);
    const bottom = Math.ceil((word.box.y + word.box.height) * scale);
    const isOnPage = right > 0 && bottom > 0 && left < raster.width && top < raster.height;
    const isSeen =
      isOnPage &&
      hasInk(raster, Math.max(0, left - SURROUND), Math.max(0, top - SURROUND), Math.min(raster.width, right + SURROUND), Math.min(raster.height, bottom + SURROUND));
    return isSeen ? undefined : "unseen";
  });
}

/** NOTE: true when nearly all of a page's characters are marked not to be painted, which is how an OCR writes its words over a scan. */
export function isUnpaintedLayer(page: PdfPageText): boolean {
  const chars = page.chars.filter((char) => !isSeparatorCode(char.code));
  return chars.length > 0 && chars.filter((char) => char.isUnpainted).length >= chars.length * UNPAINTED_SHARE;
}
