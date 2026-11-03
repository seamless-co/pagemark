import assert from "node:assert/strict";
import { test } from "node:test";

import type { Box, PageReading } from "../src/index.ts";
import { wordRangeRects } from "../src/index.ts";

/** NOTE: one line of words from their boxes, with the line's box around all of them, as a reader builds it. */
function line(boxes: ReadonlyArray<Box>): PageReading {
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  const words = boxes.map((box, index) => ({ text: `w${index}`, box, line: 0, start: index * 3, end: index * 3 + 2 }));
  return {
    index: 0,
    width: 2000,
    height: 2000,
    source: "ocr",
    text: words.map((word) => word.text).join(" "),
    words,
    lines: [{ box: { x: left, y: top, width: right - left, height: bottom - top }, firstWord: 0, lastWord: words.length - 1 }],
  };
}

test("on a level line a mark is as tall as the line, whatever its own words' heights", () => {
  const page = line([
    { x: 100, y: 102, width: 40, height: 6 },
    { x: 150, y: 100, width: 60, height: 11 },
    { x: 220, y: 102, width: 30, height: 6 },
    { x: 260, y: 100, width: 50, height: 9 },
  ]);
  assert.deepEqual(wordRangeRects(page, 0, 0), [{ x: 100, y: 100, width: 40, height: 11 }]);
  assert.deepEqual(wordRangeRects(page, 2, 3), [{ x: 220, y: 100, width: 90, height: 11 }]);
});

test("on a sloping line a mark is as tall as its own words", () => {
  const page = line(Array.from({ length: 12 }, (_, index) => ({ x: 100 + index * 90, y: 400 + index * 4, width: 80, height: 22 })));
  assert.equal(page.lines[0]?.box.height, 66);
  assert.deepEqual(wordRangeRects(page, 5, 6), [{ x: 550, y: 420, width: 170, height: 26 }]);
});

test("one stray tall word does not make every mark on its line as tall as it is", () => {
  const words = Array.from({ length: 12 }, (_, index) => ({ x: 100 + index * 90, y: 400 + index * 3, width: 80, height: 22 }));
  const stamp = { x: 1200, y: 380, width: 60, height: 95 };
  const page = line([...words, stamp]);
  assert.equal(page.lines[0]?.box.height, 95);
  assert.deepEqual(wordRangeRects(page, 5, 5), [{ x: 550, y: 415, width: 80, height: 22 }]);

  const level = line([...words.map((box) => ({ ...box, y: 400 })), { ...stamp, y: 370 }]);
  assert.deepEqual(wordRangeRects(level, 5, 5), [{ x: 550, y: 400, width: 80, height: 22 }], "nor on a line that does not slope");
});
