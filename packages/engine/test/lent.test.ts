import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";

import { openPdf } from "../src/index.ts";

const OUT = path.resolve(import.meta.dirname, "../../../fixtures/out");

test("a page lent while it is in the engine's memory has the pixels of a drawn page, and only the drawn one is a copy to keep", async () => {
  const pdf = await openPdf(new Uint8Array(await readFile(path.join(OUT, "agreement-digital.pdf"))));
  const part = { x: 72, y: 100, width: 200, height: 40 };
  for (const [scale, asked] of [
    [1, undefined],
    [3, part],
  ] as const) {
    const owned = await pdf.drawPage(0, scale, asked);
    let lentBuffer: ArrayBufferLike | null = null;
    const lent = pdf.withDrawnPage?.(0, scale, asked, (raster) => {
      lentBuffer = raster.rgba.buffer;
      return { width: raster.width, height: raster.height, isSame: Buffer.compare(Buffer.from(raster.rgba), Buffer.from(owned.rgba)) === 0 };
    });
    assert.deepEqual(lent, { width: owned.width, height: owned.height, isSame: true }, `at scale ${scale}${asked ? ", a part" : ""}, the lent pixels are the drawn ones`);
    assert.ok(lentBuffer, "the page was lent");
    assert.notEqual(owned.rgba.buffer, lentBuffer, "a drawn page is a copy of its own, apart from the engine's memory");
  }
  pdf.close();
});
