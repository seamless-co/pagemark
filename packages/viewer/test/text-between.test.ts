import assert from "node:assert/strict";
import { test } from "node:test";

import { textBetween } from "../src/text-between.ts";
import type { ViewerTextLine } from "../src/types.ts";

const BOX = { x: 0, y: 0, width: 10, height: 10 };
const line = (...words: string[]): ViewerTextLine => ({ box: BOX, words: words.map((text) => ({ text, box: BOX })) });

const TEXT: ViewerTextLine[][] = [
  [line("The", "hourly", "rate"), line("is", "fixed.")],
  [line("Schedule", "B")],
  [line("lists", "it", "in", "full.")],
];

const at = (page: number, lineIndex: number, word: number, offset: number) => ({ page, line: lineIndex, word, offset });

test("part of one word is copied as those letters", () => {
  assert.equal(textBetween(TEXT, at(0, 0, 1, 1), at(0, 0, 1, 4)), "our");
});

test("words on one line are copied with a space between them", () => {
  assert.equal(textBetween(TEXT, at(0, 0, 0, 0), at(0, 0, 2, 4)), "The hourly rate");
  assert.equal(textBetween(TEXT, at(0, 0, 0, 1), at(0, 0, 2, 2)), "he hourly ra");
});

test("a selection over a line break is copied with the break", () => {
  assert.equal(textBetween(TEXT, at(0, 0, 1, 0), at(0, 1, 0, 2)), "hourly rate\nis");
});

test("a selection over pages is copied whole, including a page in between", () => {
  assert.equal(textBetween(TEXT, at(0, 1, 1, 0), at(2, 0, 1, 2)), "fixed.\nSchedule B\nlists it");
});

test("a selection that starts after a word's last letter starts with the space that follows it", () => {
  assert.equal(textBetween(TEXT, at(0, 0, 0, 3), at(0, 0, 1, 6)), " hourly");
});

test("a page with no text adds nothing", () => {
  const sparse = [TEXT[0], undefined, TEXT[2]] as ReadonlyArray<ReadonlyArray<ViewerTextLine> | undefined>;
  assert.equal(textBetween(sparse, at(0, 1, 1, 0), at(2, 0, 0, 5)), "fixed.\nlists");
});
