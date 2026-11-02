import { rangeRects } from "./locate.ts";
import type { Match, PageReading } from "./types.ts";

const COMBINING_MARKS = /\p{M}/gu;
const NOT_LETTER_OR_DIGIT = /[^\p{L}\p{N}]/gu;

/** NOTE: case, accents, punctuation and spacing folded away, so only letters and digits are compared. */
export function fold(text: string): string {
  return text.normalize("NFKD").replace(COMBINING_MARKS, "").toLowerCase().replace(NOT_LETTER_OR_DIGIT, "");
}

type FoldedPage = {
  folded: string;
  /** NOTE: for every folded character, the word it came from and the character's place in that word. */
  word: Int32Array;
  char: Int32Array;
};

const foldedPages = new WeakMap<PageReading, FoldedPage>();

function foldedPage(page: PageReading): FoldedPage {
  const known = foldedPages.get(page);
  if (known) return known;
  let folded = "";
  const word: number[] = [];
  const char: number[] = [];
  page.words.forEach((entry, wordIndex) => {
    [...entry.text].forEach((character, charIndex) => {
      for (const piece of fold(character)) {
        folded += piece;
        word.push(wordIndex);
        char.push(charIndex);
      }
    });
  });
  const built = { folded, word: Int32Array.from(word), char: Int32Array.from(char) };
  foldedPages.set(page, built);
  return built;
}

/** NOTE: a folded quote shorter than this would land inside nearly every word. */
export const MIN_FOLDED_QUOTE = 2;

export function findQuoteOnPage(page: PageReading, quote: string): Match[] {
  const needle = fold(quote);
  if (needle.length < MIN_FOLDED_QUOTE) return [];
  const { folded, word, char } = foldedPage(page);
  const matches: Match[] = [];
  let from = 0;
  for (;;) {
    const at = folded.indexOf(needle, from);
    if (at === -1) break;
    const end = at + needle.length - 1;
    const first = { word: word[at] ?? 0, char: char[at] ?? 0 };
    const last = { word: word[end] ?? 0, char: char[end] ?? 0 };
    matches.push({ page: page.index, firstWord: first.word, lastWord: last.word, rects: rangeRects(page, first, last) });
    from = at + needle.length;
  }
  return matches;
}

/** NOTE: every occurrence in reading order, page by page. */
export function findQuote(pages: ReadonlyArray<PageReading>, quote: string): Match[] {
  return pages.flatMap((page) => findQuoteOnPage(page, quote));
}
