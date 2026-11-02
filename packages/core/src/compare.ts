import { wordRangeRects, wordRangeText } from "./locate.ts";
import type { Box, PageReading } from "./types.ts";

/** NOTE: a run of words on one page, with one box per line it runs over. */
export type Span = { page: number; firstWord: number; lastWord: number; rects: Box[]; text: string };

/**
 * NOTE: one difference between two versions of a document. `added` has no `before`, `removed` has no `after`, and
 * `changed` has both: the words that were replaced and the words that replaced them.
 */
export type Change = {
  kind: "added" | "removed" | "changed";
  before: Span[];
  after: Span[];
  beforeText: string;
  afterText: string;
};

type Token = { page: number; word: number; text: string };

/** NOTE: past this many edits the two sides are treated as wholly different, to bound the memory the search keeps. */
const MAX_EDITS = 4000;
/** NOTE: two changes with this few unchanged words between them read better as one. */
const MERGE_GAP = 1;

/** NOTE: the pairs of positions that hold the same item in both lists, in order: the longest common subsequence, by Myers' search. */
function commonPairs(a: ReadonlyArray<string>, b: ReadonlyArray<string>): Array<[number, number]> {
  const n = a.length;
  const m = b.length;
  const most = Math.min(n + m, MAX_EDITS);
  const offset = most + 1;
  const reach = new Int32Array(2 * most + 3);
  const trace: Int32Array[] = [];
  let edits = -1;
  search: for (let d = 0; d <= most; d += 1) {
    trace.push(reach.slice());
    for (let k = -d; k <= d; k += 2) {
      const goesDown = k === -d || (k !== d && (reach[offset + k - 1] ?? 0) < (reach[offset + k + 1] ?? 0));
      let x = goesDown ? (reach[offset + k + 1] ?? 0) : (reach[offset + k - 1] ?? 0) + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x += 1;
        y += 1;
      }
      reach[offset + k] = x;
      if (x >= n && y >= m) {
        edits = d;
        break search;
      }
    }
  }
  if (edits === -1) return [];
  const pairs: Array<[number, number]> = [];
  let x = n;
  let y = m;
  for (let d = edits; d > 0; d -= 1) {
    const before = trace[d];
    if (!before) break;
    const k = x - y;
    const cameDown = k === -d || (k !== d && (before[offset + k - 1] ?? 0) < (before[offset + k + 1] ?? 0));
    const previousK = cameDown ? k + 1 : k - 1;
    const previousX = before[offset + previousK] ?? 0;
    const previousY = previousX - previousK;
    while (x > previousX && y > previousY) {
      x -= 1;
      y -= 1;
      pairs.push([x, y]);
    }
    x = previousX;
    y = previousY;
  }
  while (x > 0 && y > 0) {
    x -= 1;
    y -= 1;
    pairs.push([x, y]);
  }
  return pairs.reverse();
}

type TextLine = { key: string; tokens: Token[] };

function textLines(pages: ReadonlyArray<PageReading>): TextLine[] {
  return pages.flatMap((page) =>
    page.lines.map((line) => {
      const tokens: Token[] = [];
      for (let word = line.firstWord; word <= line.lastWord; word += 1) tokens.push({ page: page.index, word, text: page.words[word]?.text ?? "" });
      return { key: tokens.map((token) => token.text).join(" "), tokens };
    }),
  );
}

function spans(pages: ReadonlyArray<PageReading>, tokens: ReadonlyArray<Token>): Span[] {
  const found: Span[] = [];
  let run: { page: number; first: number; last: number } | null = null;
  const flush = () => {
    const page = run ? pages.find((entry) => entry.index === run?.page) : undefined;
    if (run && page) {
      found.push({
        page: run.page,
        firstWord: run.first,
        lastWord: run.last,
        rects: wordRangeRects(page, run.first, run.last),
        text: wordRangeText(page, run.first, run.last),
      });
    }
    run = null;
  };
  for (const token of tokens) {
    if (run && run.page === token.page && token.word === run.last + 1) run.last = token.word;
    else {
      flush();
      run = { page: token.page, first: token.word, last: token.word };
    }
  }
  flush();
  return found;
}

function textOf(tokens: ReadonlyArray<Token>): string {
  return tokens.map((token) => token.text).join(" ");
}

/** NOTE: the word-level differences inside one stretch of lines that differ, with near neighbours merged. */
function stretchChanges(before: ReadonlyArray<Token>, after: ReadonlyArray<Token>): Array<{ before: Token[]; after: Token[] }> {
  const pairs = commonPairs(
    before.map((token) => token.text),
    after.map((token) => token.text),
  );
  const gaps: Array<{ before: Token[]; after: Token[]; kept: number }> = [];
  let i = 0;
  let j = 0;
  let kept = 0;
  for (const [x, y] of [...pairs, [before.length, after.length] as [number, number]]) {
    if (x > i || y > j) {
      const last = gaps[gaps.length - 1];
      if (last && kept <= MERGE_GAP) {
        last.before.push(...before.slice(i - kept, x));
        last.after.push(...after.slice(j - kept, y));
      } else {
        gaps.push({ before: before.slice(i, x), after: after.slice(j, y), kept: 0 });
      }
      kept = 0;
    }
    kept += 1;
    i = x + 1;
    j = y + 1;
  }
  return gaps;
}

/**
 * NOTE: what changed between two versions of a document, compared by their words in reading order. Lines that match
 * exactly are skipped first, so a paragraph that only re-wrapped is compared word by word and shows just its real edits.
 */
export function compareReadings(before: ReadonlyArray<PageReading>, after: ReadonlyArray<PageReading>): Change[] {
  const a = textLines(before);
  const b = textLines(after);
  const pairs = commonPairs(
    a.map((line) => line.key),
    b.map((line) => line.key),
  );
  const changes: Change[] = [];
  let i = 0;
  let j = 0;
  for (const [x, y] of [...pairs, [a.length, b.length] as [number, number]]) {
    if (x > i || y > j) {
      const removed = a.slice(i, x).flatMap((line) => line.tokens);
      const added = b.slice(j, y).flatMap((line) => line.tokens);
      for (const gap of stretchChanges(removed, added)) {
        changes.push({
          kind: gap.before.length === 0 ? "added" : gap.after.length === 0 ? "removed" : "changed",
          before: spans(before, gap.before),
          after: spans(after, gap.after),
          beforeText: textOf(gap.before),
          afterText: textOf(gap.after),
        });
      }
    }
    i = x + 1;
    j = y + 1;
  }
  return changes;
}
