import { wordRangeRects, wordRangeText } from "./locate.ts";
import { type Paragraph, paragraphs } from "./paragraphs.ts";
import type { Box, PageReading } from "./types.ts";

/** NOTE: a run of words on one page, with one box per line it runs over. */
export type Span = { page: number; firstWord: number; lastWord: number; rects: Box[]; text: string };

/**
 * NOTE: one difference between two versions of a document. `added` has no `before`, `removed` has no `after`, and
 * `changed` has both: the words that were replaced and the words that replaced them. `moved` has both too, and they
 * are the same words: taken out of one place and put in another.
 */
export type Change = {
  kind: "added" | "removed" | "changed" | "moved";
  before: Span[];
  after: Span[];
  beforeText: string;
  afterText: string;
};

/** NOTE: one side of a difference told by paragraph: the paragraphs it is about, their whole text, and the words inside them that differ. */
export type ParagraphSide = {
  /** NOTE: where it is: each paragraph's page, its box and a box for each of its lines. None on a side that has no such paragraph. */
  paragraphs: Paragraph[];
  /** NOTE: the paragraphs' whole text, list markers left out, one paragraph to a line. */
  text: string;
  /** NOTE: the words that differ. None on a side where nothing inside the paragraph changed, as when words were only added on the other, or when it only moved. */
  spans: Span[];
};

/**
 * NOTE: a difference between two versions told by paragraph, so a sentence reworded in five places is one difference
 * with its wording before and after, and not five. `moved` is a paragraph in another place with the same words; one
 * that moved and changed is `changed`, with both places.
 */
export type ParagraphChange = {
  kind: "added" | "removed" | "changed" | "moved";
  before: ParagraphSide;
  after: ParagraphSide;
};

type Token = { page: number; word: number; text: string };

/** NOTE: past this many edits the two sides are treated as wholly different, to bound the memory the search keeps. */
const MAX_EDITS = 4000;
/** NOTE: two changes with this few unchanged words between them read better as one. */
const MERGE_GAP = 1;
/** NOTE: the same words taken out and put in elsewhere are a move from this many words up; fewer are too easily a coincidence. */
const MOVED_WORDS = 3;
/**
 * NOTE: a paragraph before and a paragraph after are the same paragraph when they keep this share of the shorter
 * one's words in common, and at least this many, or every word of one too short for that.
 */
const SHARED_SHARE = 0.3;
const SHARED_WORDS = 2;
/** NOTE: a paragraph taken out and one put in elsewhere are one paragraph, moved and changed, when they keep this share of the longer one's words. */
const MOVED_SHARE = 0.6;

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

type Gap = { before: Token[]; after: Token[] };

/** NOTE: the word-level differences inside one stretch of lines that differ, with near neighbours merged, and the words the two sides keep in common. */
function stretchChanges(before: ReadonlyArray<Token>, after: ReadonlyArray<Token>, common: Array<[Token, Token]> = []): Gap[] {
  const pairs = commonPairs(
    before.map((token) => token.text),
    after.map((token) => token.text),
  );
  for (const [x, y] of pairs) {
    const [was, is] = [before[x], after[y]];
    if (was && is) common.push([was, is]);
  }
  const gaps: Array<Gap & { kept: number }> = [];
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
 * NOTE: the two versions set against each other by their words in reading order: every stretch that differs, and
 * every pair of words they keep. Lines that match exactly are skipped first, so a paragraph that only re-wrapped is
 * compared word by word and shows just its real edits.
 */
function align(before: ReadonlyArray<PageReading>, after: ReadonlyArray<PageReading>): { gaps: Gap[]; kept: Array<[Token, Token]> } {
  const a = textLines(before);
  const b = textLines(after);
  const pairs = commonPairs(
    a.map((line) => line.key),
    b.map((line) => line.key),
  );
  const gaps: Gap[] = [];
  const kept: Array<[Token, Token]> = [];
  let i = 0;
  let j = 0;
  for (const [x, y] of [...pairs, [a.length, b.length] as [number, number]]) {
    if (x > i || y > j) {
      const removed = a.slice(i, x).flatMap((line) => line.tokens);
      const added = b.slice(j, y).flatMap((line) => line.tokens);
      gaps.push(...stretchChanges(removed, added, kept));
    }
    const [was, is] = [a[x], b[y]];
    was?.tokens.forEach((token, order) => {
      const same = is?.tokens[order];
      if (same) kept.push([token, same]);
    });
    i = x + 1;
    j = y + 1;
  }
  return { gaps, kept };
}

/** NOTE: the same words removed in one place and added in another are one change, a move, standing where the first of the two stood. */
function withMoves(changes: ReadonlyArray<Change>): Change[] {
  const merged: Array<Change | null> = [...changes];
  const wordCount = (text: string) => text.split(" ").length;
  merged.forEach((change, index) => {
    if (!change || (change.kind !== "removed" && change.kind !== "added")) return;
    const text = change.kind === "removed" ? change.beforeText : change.afterText;
    if (wordCount(text) < MOVED_WORDS) return;
    const other = merged.findIndex(
      (candidate, at) => at > index && candidate !== null && candidate.kind !== change.kind && (candidate.kind === "removed" ? candidate.beforeText : candidate.kind === "added" ? candidate.afterText : null) === text,
    );
    const pair = merged[other];
    if (!pair) return;
    const [removed, added] = change.kind === "removed" ? [change, pair] : [pair, change];
    merged[index] = { kind: "moved", before: removed.before, after: added.after, beforeText: text, afterText: text };
    merged[other] = null;
  });
  return merged.filter((change) => change !== null);
}

/**
 * NOTE: what changed between two versions of a document, compared by their words in reading order: each run of
 * words that was added, removed, replaced, or moved to another place.
 */
export function compareReadings(before: ReadonlyArray<PageReading>, after: ReadonlyArray<PageReading>): Change[] {
  return withMoves(
    align(before, after).gaps.map((gap) => ({
      kind: gap.before.length === 0 ? "added" : gap.after.length === 0 ? "removed" : "changed",
      before: spans(before, gap.before),
      after: spans(after, gap.after),
      beforeText: textOf(gap.before),
      afterText: textOf(gap.after),
    })),
  );
}

/** NOTE: one version's paragraphs, in reading order, and which of them each word belongs to. */
function paragraphIndex(pages: ReadonlyArray<PageReading>) {
  const all: Paragraph[] = [];
  const byWord = new Map<number, Int32Array>();
  for (const page of pages) {
    const owners = new Int32Array(page.words.length).fill(-1);
    for (const paragraph of paragraphs(page)) {
      owners.fill(all.length, paragraph.firstWord, paragraph.lastWord + 1);
      all.push(paragraph);
    }
    byWord.set(page.index, owners);
  }
  const tokensOf = (paragraph: Paragraph): Token[] => {
    const page = pages.find((entry) => entry.index === paragraph.page);
    const tokens: Token[] = [];
    for (let word = paragraph.firstWord + (paragraph.marker === undefined ? 0 : 1); word <= paragraph.lastWord; word += 1) {
      tokens.push({ page: paragraph.page, word, text: page?.words[word]?.text ?? "" });
    }
    return tokens;
  };
  return { all, tokensOf, of: (token: Token): number => byWord.get(token.page)?.[token.word] ?? -1 };
}

type Row = { before: number[]; after: number[]; beforeTokens: Token[]; afterTokens: Token[] };

/**
 * NOTE: what changed between two versions, told by paragraph. A paragraph before and one after are taken for the same
 * when a change replaces words of the one with words of the other, or when they keep enough words in common; every
 * difference inside them is then one `ParagraphChange` carrying both wordings whole. A paragraph taken out in one
 * place and put in another is one difference too: `moved` when its words are the same, `changed` when they are not.
 * CONSTRAINT: paragraphs are found from the layout of each page (`paragraphs`), so a paragraph that runs onto the next
 * page counts as two, and lines with nothing to tell them apart count as one.
 */
export function compareParagraphs(before: ReadonlyArray<PageReading>, after: ReadonlyArray<PageReading>): ParagraphChange[] {
  const { gaps, kept } = align(before, after);
  const was = paragraphIndex(before);
  const is = paragraphIndex(after);

  const group = Array.from({ length: was.all.length + is.all.length }, (_, index) => index);
  const groupOf = (node: number): number => {
    let root = node;
    while (group[root] !== root) root = group[root] ?? root;
    group[node] = root;
    return root;
  };
  const join = (earlier: number, later: number) => {
    group[groupOf(was.all.length + later)] = groupOf(earlier);
  };

  const shared = new Map<number, Map<number, number>>();
  for (const [earlier, later] of kept) {
    const [from, to] = [was.of(earlier), is.of(later)];
    if (from < 0 || to < 0) continue;
    const counts = shared.get(from) ?? new Map<number, number>();
    counts.set(to, (counts.get(to) ?? 0) + 1);
    shared.set(from, counts);
  }
  const wordCount = (paragraph: Paragraph | undefined) => (paragraph ? paragraph.lastWord - paragraph.firstWord + (paragraph.marker === undefined ? 1 : 0) : 0);
  for (const [from, counts] of shared) {
    for (const [to, count] of counts) {
      const shorter = Math.min(wordCount(was.all[from]), wordCount(is.all[to]));
      if (count >= Math.max(Math.min(SHARED_WORDS, shorter), shorter * SHARED_SHARE)) join(from, to);
    }
  }

  const touched = { before: new Set<number>(), after: new Set<number>() };
  for (const gap of gaps) {
    const from = [...new Set(gap.before.map(was.of))].filter((paragraph) => paragraph >= 0);
    const to = [...new Set(gap.after.map(is.of))].filter((paragraph) => paragraph >= 0);
    for (const paragraph of from) touched.before.add(paragraph);
    for (const paragraph of to) touched.after.add(paragraph);
    if (from.length === 1 && to.length === 1 && from[0] !== undefined && to[0] !== undefined) join(from[0], to[0]);
  }

  /** NOTE: rows come in the order their first difference does, which is reading order. */
  const rows = new Map<number, Row>();
  const rowOf = (node: number): Row => {
    const root = groupOf(node);
    const known = rows.get(root);
    if (known) return known;
    const row: Row = { before: [], after: [], beforeTokens: [], afterTokens: [] };
    was.all.forEach((_, paragraph) => {
      if (groupOf(paragraph) === root) row.before.push(paragraph);
    });
    is.all.forEach((_, paragraph) => {
      if (groupOf(was.all.length + paragraph) === root) row.after.push(paragraph);
    });
    rows.set(root, row);
    return row;
  };
  /** NOTE: a list marker is not a word of its paragraph, so it is never among the words that differ. */
  const isMarker = (index: ReturnType<typeof paragraphIndex>, token: Token) => {
    const paragraph = index.all[index.of(token)];
    return paragraph?.marker !== undefined && paragraph.firstWord === token.word;
  };
  for (const gap of gaps) {
    for (const token of gap.before) if (was.of(token) >= 0 && !isMarker(was, token)) rowOf(was.of(token)).beforeTokens.push(token);
    for (const token of gap.after) if (is.of(token) >= 0 && !isMarker(is, token)) rowOf(was.all.length + is.of(token)).afterTokens.push(token);
  }

  const sideOf = (index: ReturnType<typeof paragraphIndex>, pages: ReadonlyArray<PageReading>, members: ReadonlyArray<number>, tokens: ReadonlyArray<Token>): ParagraphSide => {
    const own = members.flatMap((paragraph) => index.all[paragraph] ?? []);
    return { paragraphs: own, text: own.map((paragraph) => paragraph.text).join("\n"), spans: spans(pages, tokens) };
  };
  const told: Array<ParagraphChange | null> = [...rows.values()].map((row) => ({
    kind: row.before.length === 0 ? "added" : row.after.length === 0 ? "removed" : "changed",
    before: sideOf(was, before, row.before, row.beforeTokens),
    after: sideOf(is, after, row.after, row.afterTokens),
  }));

  /** NOTE: a paragraph taken out and one put in are set against each other; the closest pair that keeps enough words is one paragraph that moved. */
  const wordsOf = (index: ReturnType<typeof paragraphIndex>, side: ParagraphSide) => side.paragraphs.flatMap(index.tokensOf);
  told.forEach((change, at) => {
    if (!change || change.kind !== "removed") return;
    const taken = wordsOf(was, change.before);
    let best = -1;
    let most = 0;
    told.forEach((candidate, other) => {
      if (!candidate || candidate.kind !== "added") return;
      const put = wordsOf(is, candidate.after);
      const same = commonPairs(
        taken.map((token) => token.text),
        put.map((token) => token.text),
      ).length;
      const share = same / Math.max(taken.length, put.length, 1);
      if (share >= MOVED_SHARE && share > most) {
        most = share;
        best = other;
      }
    });
    const pair = told[best];
    if (!pair) return;
    const put = wordsOf(is, pair.after);
    const inside = stretchChanges(taken, put);
    const first = Math.min(at, best);
    told[first] = {
      kind: inside.length === 0 ? "moved" : "changed",
      before: { ...change.before, spans: spans(before, inside.flatMap((gap) => gap.before)) },
      after: { ...pair.after, spans: spans(after, inside.flatMap((gap) => gap.after)) },
    };
    told[Math.max(at, best)] = null;
  });
  return told.filter((change) => change !== null);
}
