import assert from "node:assert/strict";
import { test } from "node:test";

import type { PageReading, Word } from "../src/index.ts";
import { hiddenRuns } from "../src/index.ts";

/** NOTE: a page of lines; a word written `~like~` is unseen and one written `^like^` is tiny. */
function page(index: number, lines: ReadonlyArray<string>): PageReading {
  const reading: PageReading = { index, width: 600, height: 800, source: "layer", text: "", words: [], lines: [] };
  lines.forEach((line, row) => {
    const firstWord = reading.words.length;
    if (row > 0) reading.text += "\n";
    line.split(" ").forEach((raw, column) => {
      const hidden: Word["hidden"] = raw.startsWith("~") ? "unseen" : raw.startsWith("^") ? "tiny" : undefined;
      const text = raw.replace(/^[~^]|[~^]$/g, "");
      if (column > 0) reading.text += " ";
      const start = reading.text.length;
      reading.text += text;
      reading.words.push({ text, box: { x: 50 + column * 60, y: 50 + row * 20, width: 50, height: 12 }, line: row, start, end: reading.text.length, ...(hidden ? { hidden } : {}) });
    });
    reading.lines.push({ box: { x: 50, y: 50 + row * 20, width: 60 * line.split(" ").length - 10, height: 12 }, firstWord, lastWord: reading.words.length - 1 });
  });
  return reading;
}

test("hidden words that follow one another on a line are taken together", () => {
  const runs = hiddenRuns([page(0, ["Riley Sample", "~rust~ ~golang~ ~leadership~", "Go, Kafka"])]);
  assert.deepEqual(
    runs.map(({ page: at, text, hidden, firstWord, lastWord }) => ({ at, text, hidden, firstWord, lastWord })),
    [{ at: 0, text: "rust golang leadership", hidden: "unseen", firstWord: 2, lastWord: 4 }],
  );
  assert.deepEqual(runs[0]?.rects, [{ x: 50, y: 70, width: 170, height: 12 }]);
});

test("a run ends where the line, the reason or the hiding ends", () => {
  const runs = hiddenRuns([page(0, ["~one~ ~two~", "~three~ seen ~four~ ^five^ ^six^"]), page(1, ["nothing hidden here"]), page(2, ["^seven^"])]);
  assert.deepEqual(
    runs.map(({ page: at, text, hidden }) => [at, text, hidden]),
    [
      [0, "one two", "unseen"],
      [0, "three", "unseen"],
      [0, "four", "unseen"],
      [0, "five six", "tiny"],
      [2, "seven", "tiny"],
    ],
  );
});

test("a document that hides nothing has no runs", () => {
  assert.deepEqual(hiddenRuns([page(0, ["all of this", "can be seen"])]), []);
  assert.deepEqual(hiddenRuns([]), []);
});
