import assert from "node:assert/strict";
import { test } from "node:test";

import type { Word } from "pagemark-core";

import { hiddenWords, isUnpaintedLayer, type PdfChar, type PdfRaster } from "../src/index.ts";

const PAGE = { width: 100, height: 50 };
const SCALE = 2;

type Colour = [number, number, number];
const WHITE: Colour = [255, 255, 255];
const BLACK: Colour = [0, 0, 0];

/** NOTE: a white page, drawn at twice its size, with a patch of colour for each place something is printed. */
function drawn(patches: ReadonlyArray<{ x: number; y: number; width: number; height: number; colour: Colour }>): PdfRaster {
  const width = PAGE.width * SCALE;
  const height = PAGE.height * SCALE;
  const rgba = new Uint8Array(width * height * 4).fill(255);
  for (const patch of patches) {
    for (let y = patch.y * SCALE; y < (patch.y + patch.height) * SCALE; y += 1) {
      for (let x = patch.x * SCALE; x < (patch.x + patch.width) * SCALE; x += 1) {
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        rgba.set(patch.colour, (y * width + x) * 4);
      }
    }
  }
  return { rgba, width, height };
}

function word(text: string, x: number, y: number, width = 20, height = 8): Word {
  return { text, box: { x, y, width, height }, line: 0, start: 0, end: text.length };
}

/** NOTE: print inside a word's box: a patch narrower and lower than the box, as letters are. */
function printed(at: Word, colour: Colour) {
  return { x: at.box.x + 2, y: at.box.y + 2, width: at.box.width - 4, height: at.box.height - 4, colour };
}

test("a word with something to see inside its box is seen, and one with nothing is not", () => {
  const black = word("black", 5, 5);
  const blank = word("blank", 5, 20);
  const white = word("white", 5, 35);
  assert.deepEqual(hiddenWords([black, blank, white], PAGE, drawn([printed(black, BLACK), printed(white, WHITE)])), [undefined, "unseen", "unseen"]);
});

test("a letter that fills its whole box is seen against the page around it", () => {
  const stem = word("I", 10, 10, 1, 8);
  assert.deepEqual(hiddenWords([stem], PAGE, drawn([{ ...stem.box, colour: BLACK }])), [undefined]);
});

test("pale print is seen once it can be told from the page, and colour counts as much as lightness", () => {
  const faint = word("faint", 5, 5);
  const pale = word("pale", 40, 5);
  const yellow = word("yellow", 5, 20);
  const raster = drawn([printed(faint, [230, 230, 230]), printed(pale, [205, 205, 205]), printed(yellow, [255, 255, 0])]);
  assert.deepEqual(hiddenWords([faint, pale, yellow], PAGE, raster), ["unseen", undefined, undefined]);
});

test("a word off the page is unseen, and one partly on it is judged by the part that is on it", () => {
  const off = word("off", -60, 5);
  const below = word("below", 5, 80);
  const partly = word("partly", -10, 20);
  const raster = drawn([printed(off, BLACK), printed(below, BLACK), printed(partly, BLACK)]);
  assert.deepEqual(hiddenWords([off, below, partly], PAGE, raster), ["unseen", "unseen", undefined]);
});

test("print too small to read is tiny, however black", () => {
  const speck = word("speck", 5, 5, 4, 1.2);
  const small = word("small", 5, 20, 12, 2.5);
  assert.deepEqual(hiddenWords([speck, small], PAGE, drawn([printed(speck, BLACK), { x: 5, y: 20, width: 12, height: 2.5, colour: BLACK }])), ["tiny", undefined]);
});

test("a bullet, a rule or a full stop is never hidden, since only words with a letter or digit can be", () => {
  const bullet = word("•", 5, 5, 3, 3);
  const dots = word("....", 20, 5, 10, 1);
  const dash = word("—", 40, 5, 8, 0.6);
  const digit = word("7", 60, 5, 4, 8);
  assert.deepEqual(hiddenWords([bullet, dots, dash, digit], PAGE, drawn([])), [undefined, undefined, undefined, "unseen"]);
});

test("a page whose characters are nearly all marked not to be painted is an OCR's layer", () => {
  const char = (code: number, isUnpainted?: boolean): PdfChar => ({ code, left: 0, top: 0, right: 1, bottom: 1, hasMapError: false, isUnpainted });
  const letters = (painted: number, unpainted: number) => [...Array.from({ length: painted }, () => char(97, false)), ...Array.from({ length: unpainted }, () => char(97, true))];
  assert.equal(isUnpaintedLayer({ width: 1, height: 1, chars: letters(1, 9) }), true);
  assert.equal(isUnpaintedLayer({ width: 1, height: 1, chars: letters(2, 8) }), false);
  assert.equal(isUnpaintedLayer({ width: 1, height: 1, chars: [...letters(0, 9), char(32, false), char(32, false), char(10, false)] }), true, "spaces and line breaks are not counted");
  assert.equal(isUnpaintedLayer({ width: 1, height: 1, chars: letters(10, 0).map(({ isUnpainted: _, ...rest }) => rest) }), false, "an engine that cannot tell says nothing");
  assert.equal(isUnpaintedLayer({ width: 1, height: 1, chars: [] }), false);
});
