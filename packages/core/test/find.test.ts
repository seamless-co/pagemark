import assert from "node:assert/strict";
import { test } from "node:test";

import type { PageReading } from "../src/index.ts";
import { findQuote } from "../src/index.ts";

const WORD_WIDTH = 50;
const WORD_GAP = 10;
const LINE_PITCH = 20;

/** NOTE: a page of lines, every word the same size, so a test can say where a word is by counting. */
function page(index: number, lines: ReadonlyArray<string>): PageReading {
  const reading: PageReading = { index, width: 600, height: 800, source: "layer", text: "", words: [], lines: [] };
  lines.forEach((line, row) => {
    const firstWord = reading.words.length;
    const texts = line.split(" ");
    if (row > 0) reading.text += "\n";
    texts.forEach((text, column) => {
      if (column > 0) reading.text += " ";
      const start = reading.text.length;
      reading.text += text;
      reading.words.push({ text, box: { x: 50 + column * (WORD_WIDTH + WORD_GAP), y: 50 + row * LINE_PITCH, width: WORD_WIDTH, height: 12 }, line: row, start, end: reading.text.length });
    });
    reading.lines.push({ box: { x: 50, y: 50 + row * LINE_PITCH, width: texts.length * (WORD_WIDTH + WORD_GAP) - WORD_GAP, height: 12 }, firstWord, lastWord: reading.words.length - 1 });
  });
  return reading;
}

function wordsOf(reading: PageReading | undefined, part: { firstWord: number; lastWord: number } | undefined): string {
  assert.ok(reading && part);
  return reading.words
    .slice(part.firstWord, part.lastWord + 1)
    .map((word) => word.text)
    .join(" ");
}

test("a quote that runs over a page break is one match, with a part on each page", () => {
  const pages = [page(0, ["The pilot should", "continue through the"]), page(1, ["winter season before", "any decision"])];
  const matches = findQuote(pages, "continue through the winter season");
  assert.equal(matches.length, 1);
  const [match] = matches;
  assert.ok(match?.continued);
  assert.equal(match.page, 0);
  assert.equal(wordsOf(pages[0], match), "continue through the");
  assert.deepEqual(match.rects, [{ x: 50, y: 70, width: 170, height: 12 }]);
  assert.equal(match.continued.page, 1);
  assert.equal(wordsOf(pages[1], match.continued), "winter season");
  assert.deepEqual(match.continued.rects, [{ x: 50, y: 50, width: 110, height: 12 }]);
});

test("a quote wholly on one page has no second part, even at the page's very end or start", () => {
  const pages = [page(0, ["The pilot should", "continue through the"]), page(1, ["winter season before", "any decision"])];
  for (const [quote, on] of [
    ["through the", 0],
    ["winter season", 1],
    ["pilot should continue", 0],
  ] as const) {
    const matches = findQuote(pages, quote);
    assert.equal(matches.length, 1, quote);
    assert.equal(matches[0]?.page, on, quote);
    assert.equal(matches[0]?.continued, undefined, quote);
  }
});

test("a heading and a foot that repeat from page to page are stepped over between the two halves", () => {
  const pages = [
    page(0, ["Acme Quarterly Report", "Revenue from contracts", "grew by", "Page 1 of 3"]),
    page(1, ["Acme Quarterly Report", "eleven percent over", "the year and depends on", "Page 2 of 3"]),
    page(2, ["Acme Quarterly Report", "whether the module ships", "Page 3 of 3"]),
  ];
  const [first, ...others] = findQuote(pages, "contracts grew by eleven percent");
  assert.equal(others.length, 0);
  assert.equal(wordsOf(pages[0], first), "contracts grew by");
  assert.equal(wordsOf(pages[1], first?.continued), "eleven percent");

  const [second] = findQuote(pages, "depends on whether the module");
  assert.equal(second?.page, 1);
  assert.equal(wordsOf(pages[1], second), "depends on");
  assert.equal(wordsOf(pages[2], second?.continued), "whether the module");
});

test("a foot of three lines is stepped over whole", () => {
  const foot = (number: number) => ["Juniper Ledger LLC", "48 Tidewater Row", `Page ${number}`];
  const pages = [page(0, ["Revenue grew by", ...foot(1)]), page(1, ["eleven percent", "over the year", ...foot(2)])];
  const [match] = findQuote(pages, "grew by eleven percent");
  assert.equal(wordsOf(pages[0], match), "grew by");
  assert.equal(wordsOf(pages[1], match?.continued), "eleven percent");
});

test("a lone page number between the two halves is stepped over", () => {
  const pages = [page(0, ["should continue through the"]), page(1, ["2", "winter season before any"]), page(2, ["decision is taken", "- 3 -"])];
  const [match] = findQuote(pages, "through the winter season");
  assert.equal(wordsOf(pages[0], match), "through the");
  assert.equal(wordsOf(pages[1], match?.continued), "winter season");
});

test("a line that ends one page and begins the next is stepped over, or kept once when the quote has it", () => {
  const pages = [page(0, ["Revenue from contracts", "grew by", "Experience continued"]), page(1, ["Experience continued", "eleven percent over", "the year"])];
  const [stepped] = findQuote(pages, "contracts grew by eleven percent");
  assert.equal(wordsOf(pages[0], stepped), "contracts grew by");
  assert.equal(wordsOf(pages[1], stepped?.continued), "eleven percent");

  const [once] = findQuote(pages, "grew by Experience continued eleven percent");
  assert.ok(once?.continued, "the repeated line is read once, on whichever page");
  assert.equal(`${wordsOf(pages[0], once)} ${wordsOf(pages[1], once.continued)}`, "grew by Experience continued eleven percent");
});

test("a line of the page's own text is never stepped over", () => {
  const pages = [page(0, ["should continue through the", "Signed in Port Example"]), page(1, ["winter season before any"])];
  assert.deepEqual(findQuote(pages, "through the winter season"), []);
  assert.deepEqual(findQuote([page(0, ["through the", "one", "two", "three", "4"]), page(1, ["5", "six", "seven", "eight", "winter season"])], "through the winter season"), [], "nor a page number that is not at the page's edge");
});

test("what stands between the halves is still found when the quote asks for it", () => {
  const pages = [page(0, ["Acme Report", "grew by", "Page 1 of 2"]), page(1, ["Acme Report", "eleven percent", "Page 2 of 2"])];
  const [match] = findQuote(pages, "grew by Page 1 of 2 Acme Report eleven");
  assert.equal(wordsOf(pages[0], match), "grew by Page 1 of 2");
  assert.equal(wordsOf(pages[1], match?.continued), "Acme Report eleven");
});

test("matches come in reading order, and one over a break is counted once", () => {
  const pages = [page(0, ["net thirty days", "and then net"]), page(1, ["thirty days again", "net thirty days"])];
  const matches = findQuote(pages, "net thirty");
  assert.deepEqual(
    matches.map((match) => [match.page, match.firstWord, match.continued?.page ?? null]),
    [
      [0, 0, null],
      [0, 5, 1],
      [1, 3, null],
    ],
  );
});

test("pages that do not follow one another, or whose words have not arrived, are not joined", () => {
  const first = page(0, ["should continue through the"]);
  assert.deepEqual(findQuote([first, page(2, ["winter season"])], "through the winter"), []);
  assert.deepEqual(findQuote([first, page(1, []), page(2, ["winter season"])], "through the winter"), []);
  assert.deepEqual(findQuote([first], "through the winter"), []);
});
