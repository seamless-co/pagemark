import type { Word } from "pagemark-core";

import { isSeparatorCode } from "./layer-words.ts";
import type { PdfPageText } from "./pdfium.ts";

export type Trust = { isTrusted: true } | { isTrusted: false; reason: string };

/** CONSTRAINT: every threshold here is a first guess, to be tuned against real files. */
const MIN_LAYER_CHARS = 8;
const BAD_CHAR_SHARE = 0.05;
const MIN_BAD_CHARS = 3;
const MIXED_WORD_SHARE = 0.02;
const MIN_MIXED_WORDS = 2;

const LETTER = /\p{L}/u;
const DIGIT = /\p{N}/u;
const LINK_OR_ADDRESS = /:\/\/|^www\.|@/i;
const EDGE_PUNCTUATION = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;
/** NOTE: symbols a wrong font map prints where a letter belongs, as in "Ma<e" or "Jor=an". */
const LETTER_STAND_INS = /[<>=\\|^~`{}[\]"]/;

function isPrivateOrUnknown(code: number): boolean {
  return code === 0xfffd || (code >= 0xe000 && code <= 0xf8ff);
}

function isMixedWord(text: string): boolean {
  if (!LETTER.test(text) || DIGIT.test(text) || LINK_OR_ADDRESS.test(text)) return false;
  return LETTER_STAND_INS.test(text.replace(EDGE_PUNCTUATION, ""));
}

export function trustLayer(page: PdfPageText, words: ReadonlyArray<Word>): Trust {
  const visible = page.chars.filter((char) => !isSeparatorCode(char.code));
  if (visible.length < MIN_LAYER_CHARS) return { isTrusted: false, reason: "no text layer" };

  const bad = visible.filter((char) => char.hasMapError || isPrivateOrUnknown(char.code)).length;
  if (bad >= MIN_BAD_CHARS && bad >= visible.length * BAD_CHAR_SHARE) return { isTrusted: false, reason: "garbled text layer" };

  const lettered = words.filter((word) => LETTER.test(word.text));
  const mixed = lettered.filter((word) => isMixedWord(word.text)).length;
  if (mixed >= MIN_MIXED_WORDS && mixed >= lettered.length * MIXED_WORD_SHARE) return { isTrusted: false, reason: "garbled text layer" };

  return { isTrusted: true };
}
