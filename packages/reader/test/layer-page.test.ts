import assert from "node:assert/strict";
import { test } from "node:test";

import { type OpenPdf, type PdfChar, type PdfRaster, readLayerPage } from "../src/index.ts";

const WIDTH = 200;
const HEIGHT = 100;
const SPACE = 32;

/** NOTE: a page of one line of words, each letter five units wide and eight high, as an engine would report it. */
function chars(text: string, isUnpainted = false): PdfChar[] {
  return [...text].map((letter, at) => {
    const code = letter.codePointAt(0) ?? SPACE;
    const left = 10 + at * 5;
    return code === SPACE ? { code, left: 0, top: 0, right: 0, bottom: 0, hasMapError: false, isUnpainted } : { code, left, top: 20, right: left + 4, bottom: 28, hasMapError: false, isUnpainted };
  });
}

/** NOTE: an engine with one page: what its text layer says, and whether drawing the page shows the letters. */
function engine(page: PdfChar[], showsLetters: boolean): OpenPdf & { draws: number[] } {
  const draws: number[] = [];
  return {
    draws,
    pageCount: 1,
    pageSize: () => ({ width: WIDTH, height: HEIGHT }),
    readPage: () => ({ width: WIDTH, height: HEIGHT, chars: page }),
    drawPage(_index, scale): PdfRaster {
      draws.push(scale);
      const width = WIDTH * scale;
      const height = HEIGHT * scale;
      const rgba = new Uint8Array(width * height * 4).fill(255);
      if (showsLetters) {
        for (const char of page.filter((entry) => entry.right > entry.left)) {
          for (let y = (char.top + 2) * scale; y < (char.bottom - 2) * scale; y += 1) {
            for (let x = (char.left + 1) * scale; x < (char.right - 1) * scale; x += 1) rgba.set([0, 0, 0], (y * width + x) * 4);
          }
        }
      }
      return { rgba, width, height };
    },
    close: () => undefined,
  };
}

test("a page with a text layer to trust is read from it, after one look at the page", async () => {
  const pdf = engine(chars("Total due today"), true);
  const page = await readLayerPage(pdf, 0);
  assert.ok(page.isTrusted);
  assert.equal(page.reading.text, "Total due today");
  assert.deepEqual([page.reading.source, page.reading.sourceReason, page.reading.hiddenWords], ["layer", undefined, undefined]);
  assert.equal(page.isScanLayer, false);
  assert.equal(pdf.draws.length, 1, "the page is drawn once, to look for words nobody can see");
});

test("words the page does not show are flagged, and the page says how many", async () => {
  const page = await readLayerPage(engine(chars("Total due today"), false), 0);
  assert.ok(page.isTrusted);
  assert.deepEqual(
    page.reading.words.map((word) => word.hidden),
    ["unseen", "unseen", "unseen"],
  );
  assert.equal(page.reading.hiddenWords, 3);
});

test("a page with too little text to trust is not drawn, and says why", async () => {
  const pdf = engine(chars("Hi"), true);
  const page = await readLayerPage(pdf, 0);
  assert.ok(!page.isTrusted);
  assert.equal(page.reason, "no text layer");
  assert.deepEqual(page.size, { index: 0, width: WIDTH, height: HEIGHT });
  assert.equal(pdf.draws.length, 0);
});

test("text marked not to be painted is an earlier OCR's when it sits on something to see, and hidden when it does not", async () => {
  const overScan = await readLayerPage(engine(chars("Total due today", true), true), 0);
  assert.ok(overScan.isTrusted);
  assert.equal(overScan.isScanLayer, true);
  assert.equal(overScan.reading.sourceReason, "written by an earlier OCR");
  assert.equal(overScan.reading.hiddenWords, undefined);

  const onNothing = await readLayerPage(engine(chars("Total due today", true), false), 0);
  assert.ok(onNothing.isTrusted);
  assert.equal(onNothing.isScanLayer, false);
  assert.equal(onNothing.reading.hiddenWords, 3);
});
