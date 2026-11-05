import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";

import type { PdfRaster } from "pagemark-reader";

import { openPdf } from "../src/index.ts";
import { isolatedEngine } from "../src/isolated.ts";

const OUT = path.resolve(import.meta.dirname, "../../../fixtures/out");
const PAPER = 255;
const LEVELS_APART = 8;
/** NOTE: how many times better a part must match the whole page where it belongs than one pixel to any side. */
const TIMES_BETTER = 4;
const ONE_PIXEL_OVER = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** NOTE: the pixels of a drawn page inside a rectangle given in its own pixels. */
function cut(whole: PdfRaster, left: number, top: number, width: number, height: number): Buffer {
  const pixels = Buffer.alloc(width * height * 4);
  for (let row = 0; row < height; row += 1) {
    const from = ((top + row) * whole.width + left) * 4;
    pixels.set(whole.rgba.subarray(from, from + width * 4), row * width * 4);
  }
  return pixels;
}

function pixelsDiffering(first: Uint8Array, second: Uint8Array): number {
  assert.equal(first.length, second.length);
  let differing = 0;
  for (let at = 0; at < first.length; at += 4) {
    const apart = Math.max(Math.abs((first[at] ?? 0) - (second[at] ?? 0)), Math.abs((first[at + 1] ?? 0) - (second[at + 1] ?? 0)), Math.abs((first[at + 2] ?? 0) - (second[at + 2] ?? 0)));
    if (apart > LEVELS_APART) differing += 1;
  }
  return differing;
}

function hasInkAndPaper(rgba: Uint8Array): boolean {
  let hasInk = false;
  let hasPaper = false;
  for (let at = 0; at < rgba.length; at += 4) {
    if (rgba[at] === PAPER && rgba[at + 1] === PAPER && rgba[at + 2] === PAPER) hasPaper = true;
    else hasInk = true;
  }
  return hasInk && hasPaper;
}

/**
 * NOTE: holds a drawing of part of a page to the whole page's pixels at that place.
 * CONSTRAINT: the two are not the same to the last pixel. PDFium sets each letter on a whole pixel, and which one can
 * change with where the drawing starts, so now and then one letter sits one pixel over. What is asked instead is that
 * the part matches the whole page where it belongs several times better than it does one pixel to any side, which a
 * part drawn one pixel off cannot do.
 */
function assertSamePlace(part: Uint8Array, whole: PdfRaster, left: number, top: number, width: number, height: number, what: string): void {
  assert.ok(hasInkAndPaper(part), `${what}: there are words in what was drawn`);
  const here = pixelsDiffering(part, cut(whole, left, top, width, height));
  for (const [right, down] of ONE_PIXEL_OVER) {
    const over = pixelsDiffering(part, cut(whole, left + right, top + down, width, height));
    assert.ok(here * TIMES_BETTER < over, `${what}: ${here} pixels differ where it belongs and ${over} one pixel over (${right}, ${down})`);
  }
}

test("a part of a page is drawn as those pixels of the whole page", async () => {
  const pdf = await openPdf(await readFile(path.join(OUT, "agreement-digital.pdf")));
  try {
    for (let index = 0; index < pdf.pageCount; index += 1) {
      for (const scale of [1, 2, 3, 6]) {
        const whole = await pdf.drawPage(index, scale);
        const part = await pdf.drawPage(index, scale, { x: 48, y: 64, width: 256, height: 128 });
        assert.equal(part.width, 256 * scale);
        assert.equal(part.height, 128 * scale);
        assertSamePlace(part.rgba, whole, 48 * scale, 64 * scale, 256 * scale, 128 * scale, `page ${index + 1} at ${scale}`);
      }
    }
  } finally {
    await pdf.close();
  }
});

test("parts side by side meet with no pixel missing or drawn twice", async () => {
  const pdf = await openPdf(await readFile(path.join(OUT, "agreement-digital.pdf")));
  try {
    const scale = 2.5;
    const pixels = 96;
    const side = pixels / scale;
    const whole = await pdf.drawPage(0, scale);
    const { chars } = await pdf.readPage(0);
    const letter = chars.find((char) => char.right - char.left > 3);
    assert.ok(letter);
    const column = Math.floor(letter.left / side);
    const row = Math.floor(letter.top / side);
    const joined = Buffer.alloc(pixels * 2 * pixels * 2 * 4);
    for (const [across, down] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ] as const) {
      const part = await pdf.drawPage(0, scale, { x: (column + across) * side, y: (row + down) * side, width: side, height: side });
      assert.equal(part.width, pixels);
      assert.equal(part.height, pixels);
      for (let line = 0; line < pixels; line += 1) {
        joined.set(part.rgba.subarray(line * pixels * 4, (line + 1) * pixels * 4), ((down * pixels + line) * pixels * 2 + across * pixels) * 4);
      }
    }
    assertSamePlace(joined, whole, column * pixels, row * pixels, pixels * 2, pixels * 2, "four parts joined");
  } finally {
    await pdf.close();
  }
});

test("a part is drawn far sharper than a whole page could be held", async () => {
  const pdf = await openPdf(await readFile(path.join(OUT, "agreement-digital.pdf")));
  try {
    const { chars } = await pdf.readPage(0);
    const letter = chars.find((char) => char.right - char.left > 3);
    assert.ok(letter);
    const part = await pdf.drawPage(0, 32, { x: letter.left - 4, y: letter.top - 4, width: 16, height: 16 });
    assert.equal(part.width, 512);
    assert.equal(part.height, 512);
    assert.ok(hasInkAndPaper(part.rgba), "the letter is in the picture");
  } finally {
    await pdf.close();
  }
});

test("an engine in its own thread draws the same part", async () => {
  const bytes = await readFile(path.join(OUT, "agreement-digital.pdf"));
  const here = await openPdf(bytes);
  const there = await isolatedEngine()(bytes);
  try {
    const box = { x: 48, y: 64, width: 256, height: 128 };
    const [expected, drawn] = [await here.drawPage(1, 2, box), await there.drawPage(1, 2, box)];
    assert.equal(drawn.width, 512);
    assert.equal(drawn.height, 256);
    assert.equal(Buffer.compare(Buffer.from(drawn.rgba), Buffer.from(expected.rgba)), 0);
  } finally {
    await here.close();
    await there.close();
  }
});
