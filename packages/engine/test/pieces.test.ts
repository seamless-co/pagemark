import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";

import { openPdf } from "../src/index.ts";

const OUT = path.resolve(import.meta.dirname, "../../../fixtures/out");

/** NOTE: a file handed over a piece at a time, keeping what was asked of it. */
function pieces(bytes: Uint8Array) {
  const asked: Array<[number, number]> = [];
  return {
    asked,
    size: bytes.byteLength,
    read: (offset: number, length: number) => {
      asked.push([offset, length]);
      return bytes.subarray(offset, offset + length);
    },
  };
}

test("a file read in pieces as the engine asks opens, reads and draws as the same file handed over whole", async () => {
  for (const name of ["agreement-digital.pdf", "agreement-scan.pdf", "handbook-links.pdf"]) {
    const bytes = new Uint8Array(await readFile(path.join(OUT, name)));
    const file = pieces(bytes);
    const [whole, piecemeal] = await Promise.all([openPdf(bytes), openPdf(file)]);
    assert.equal(piecemeal.pageCount, whole.pageCount, `${name}: the same pages`);
    const last = whole.pageCount - 1;
    for (const index of [0, last]) {
      const [read, readInPieces] = [await whole.readPage(index), await piecemeal.readPage(index)];
      assert.deepEqual(readInPieces, read, `${name}, page ${index + 1}: the same characters and links`);
      const [drawn, drawnFromPieces] = [await whole.drawPage(index, 0.5), await piecemeal.drawPage(index, 0.5)];
      assert.equal(Buffer.compare(Buffer.from(drawnFromPieces.rgba), Buffer.from(drawn.rgba)), 0, `${name}, page ${index + 1}: the same pixels`);
    }
    assert.ok(file.asked.length > 0, `${name}: the engine asked for pieces of the file`);
    assert.ok(
      file.asked.every(([offset, length]) => offset >= 0 && length > 0 && offset + length <= bytes.byteLength),
      `${name}: every piece asked for lies inside the file`,
    );
    whole.close();
    piecemeal.close();
  }
});

test("a file whose pieces cannot be read does not open, and says so", async () => {
  const bytes = new Uint8Array(await readFile(path.join(OUT, "agreement-digital.pdf")));
  const broken = {
    size: bytes.byteLength,
    read: () => {
      throw new Error("The file went away.");
    },
  };
  await assert.rejects(openPdf(broken), /could not open the file/);
});
