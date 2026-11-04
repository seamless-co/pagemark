import { rangeRects } from "./locate.ts";
import type { Match, MatchPart, PageReading } from "./types.ts";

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

/** NOTE: how many lines from a page's first and from its last may be a heading, a foot or a page number. */
const EDGE_LINES = 3;
const DIGITS = /\p{N}/gu;

type Edges = {
  /** NOTE: what each of the page's first and last few lines says once folded and stripped of its digits, so "Page 2 of 3" and "Page 3 of 3" are the same. */
  first: string[];
  last: string[];
};

const pageEdges = new WeakMap<PageReading, Edges>();

function edgesOf(page: PageReading): Edges {
  const known = pageEdges.get(page);
  if (known) return known;
  const shape = (lineIndex: number) => {
    const line = page.lines[lineIndex];
    const from = line ? page.words[line.firstWord] : undefined;
    const to = line ? page.words[line.lastWord] : undefined;
    return from && to ? fold(page.text.slice(from.start, to.end)).replace(DIGITS, "") : "";
  };
  const count = Math.min(EDGE_LINES, page.lines.length);
  const built = {
    first: Array.from({ length: count }, (_, order) => shape(order)),
    last: Array.from({ length: count }, (_, order) => shape(page.lines.length - 1 - order)),
  };
  pageEdges.set(page, built);
  return built;
}

const repeated = new WeakMap<ReadonlyArray<PageReading>, { first: Map<string, number>; last: Map<string, number> }>();

/** NOTE: on how many pages each shape stands among the first few lines, and among the last few. */
function repeatedEdges(pages: ReadonlyArray<PageReading>): { first: Map<string, number>; last: Map<string, number> } {
  const known = repeated.get(pages);
  if (known) return known;
  const count = (side: "first" | "last") => {
    const seen = new Map<string, number>();
    for (const page of pages) for (const shape of new Set(edgesOf(page)[side])) seen.set(shape, (seen.get(shape) ?? 0) + 1);
    return seen;
  };
  const built = { first: count("first"), last: count("last") };
  repeated.set(pages, built);
  return built;
}

/**
 * NOTE: where one page's own text ends and the next page's begins, in folded characters, with whatever stands between
 * them left out. A line stands between when it is among the first page's last few lines or the next page's first few
 * and it says nothing but digits, or says the same, digits aside, at the same end of another page, or says what a line
 * at the other side of this very break says, as a "continued" line does.
 * TRADEOFF: a heading that appears on one page only cannot be told from the page's own text, so it is not left out.
 */
function ownText(pages: ReadonlyArray<PageReading>, page: PageReading, next: PageReading): { end: number; start: number } {
  const repeats = repeatedEdges(pages);
  const [here, there] = [edgesOf(page), edgesOf(next)];
  const standsBetween = (shape: string, side: "first" | "last") => shape === "" || (repeats[side].get(shape) ?? 0) >= 2 || (side === "last" ? there.first : here.last).includes(shape);
  let trailing = 0;
  while (trailing < here.last.length && trailing < page.lines.length - 1 && standsBetween(here.last[trailing] ?? "", "last")) trailing += 1;
  let leading = 0;
  while (leading < there.first.length && leading < next.lines.length - 1 && standsBetween(there.first[leading] ?? "", "first")) leading += 1;
  const lastWord = page.lines[page.lines.length - 1 - trailing]?.lastWord ?? -1;
  const firstWord = next.lines[leading]?.firstWord ?? next.words.length;
  const before = foldedPage(page).word;
  const after = foldedPage(next).word;
  let end = before.length;
  while (end > 0 && (before[end - 1] ?? 0) > lastWord) end -= 1;
  let start = 0;
  while (start < after.length && (after[start] ?? 0) < firstWord) start += 1;
  return { end, start };
}

/** NOTE: the one place, if any, where the quote starts before `end` on one page and finishes from `start` on the next. */
function overBreak(page: PageReading, end: number, next: PageReading, start: number, needle: string): Match | null {
  const before = foldedPage(page);
  const after = foldedPage(next);
  const reach = needle.length - 1;
  const tailStart = Math.max(0, end - reach);
  const tail = before.folded.slice(tailStart, end);
  const joined = tail + after.folded.slice(start, start + reach);
  for (let at = joined.indexOf(needle); at !== -1 && at < tail.length; at = joined.indexOf(needle, at + 1)) {
    if (at + needle.length <= tail.length) continue;
    const from = tailStart + at;
    const to = start + at + needle.length - 1 - tail.length;
    const place = (folded: FoldedPage, index: number) => ({ word: folded.word[index] ?? 0, char: folded.char[index] ?? 0 });
    const [first, lastHere, firstThere, last] = [place(before, from), place(before, end - 1), place(after, start), place(after, to)];
    return {
      page: page.index,
      firstWord: first.word,
      lastWord: lastHere.word,
      rects: rangeRects(page, first, lastHere),
      continued: { page: next.index, firstWord: firstThere.word, lastWord: last.word, rects: rangeRects(next, firstThere, last) },
    };
  }
  return null;
}

/**
 * NOTE: every occurrence in reading order. A quote that runs from one page onto the next is found too: first as the
 * two pages stand, then with what stands between their own texts left out on both pages, then on either one, which is
 * how a line printed at the foot of one page and again at the head of the next is read once.
 */
export function findQuote(pages: ReadonlyArray<PageReading>, quote: string): Match[] {
  const needle = fold(quote);
  if (needle.length < MIN_FOLDED_QUOTE) return [];
  return pages.flatMap((page, order) => {
    const matches = findQuoteOnPage(page, quote);
    const next = pages[order + 1];
    if (!next || next.index !== page.index + 1 || page.words.length === 0 || next.words.length === 0) return matches;
    const whole = foldedPage(page).folded.length;
    const own = ownText(pages, page, next);
    const tries: Array<[number, number]> = [
      [whole, 0],
      [own.end, own.start],
      [own.end, 0],
      [whole, own.start],
    ];
    for (const [end, start] of tries) {
      const found = overBreak(page, end, next, start, needle);
      if (found) return [...matches, found];
    }
    return matches;
  });
}

/** NOTE: a match's parts, page by page: one, or two when it runs over a page break. */
export function matchParts(match: Match): MatchPart[] {
  const { continued, ...first } = match;
  return continued ? [first, continued] : [first];
}
