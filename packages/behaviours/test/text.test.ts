import assert from "node:assert/strict";
import { test } from "node:test";

import type { PageReading, Word } from "pagemark-core";

import { textLines } from "../src/text.ts";

const word = (text: string, x: number, lineIndex: number, hidden?: Word["hidden"]): Word => ({
  text,
  box: { x, y: 100 + lineIndex * 14, width: text.length * 6, height: 9 },
  line: lineIndex,
  start: 0,
  end: text.length,
  ...(hidden ? { hidden } : {}),
});

const page = (words: Word[], lines: Array<[number, number]>): PageReading => ({
  index: 0,
  width: 612,
  height: 792,
  source: "layer",
  text: "",
  words,
  lines: lines.map(([firstWord, lastWord], index) => ({ box: { x: 72, y: 100 + index * 14, width: 300, height: 11 }, firstWord, lastWord })),
});

test("a page's words become its lines in reading order, each word at its own box", () => {
  const reading = page([word("Hourly", 72, 0), word("rate", 114, 0), word("applies.", 72, 1)], [[0, 1], [2, 2]]);
  const [lines] = textLines([reading]);
  assert.deepEqual(lines?.map((entry) => entry.words.map((each) => each.text)), [["Hourly", "rate"], ["applies."]]);
  assert.deepEqual(lines?.[0]?.box, { x: 72, y: 100, width: 300, height: 11 }, "a line keeps its own box, for the height every word on it shares");
  assert.deepEqual(lines?.[0]?.words[1]?.box, { x: 114, y: 100, width: 24, height: 9 });
});

test("words a reader cannot see are left out, and a line of nothing else with them", () => {
  const reading = page([word("Seen", 72, 0), word("unseen", 110, 0, "unseen"), word("tiny", 72, 1, "tiny")], [[0, 1], [2, 2]]);
  const [lines] = textLines([reading]);
  assert.deepEqual(lines?.map((entry) => entry.words.map((each) => each.text)), [["Seen"]]);
});

test("a page keeps the same lines while it is the same page, so a viewer need not draw them again", () => {
  const first = page([word("One", 72, 0)], [[0, 0]]);
  const second = page([word("Two", 72, 0)], [[0, 0]]);
  const before = textLines([first, second]);
  const after = textLines([first, { ...second }]);
  assert.equal(after[0], before[0]);
  assert.notEqual(after[1], before[1]);
});
