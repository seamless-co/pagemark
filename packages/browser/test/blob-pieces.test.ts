import assert from "node:assert/strict";
import { test } from "node:test";

import { blobPieces } from "../src/blob-pieces.ts";

const SIZE = 2_500_000;
const BYTES = Uint8Array.from({ length: SIZE }, (_, at) => at % 251);

/** NOTE: reads a Blob's slice as a worker would, keeping how many reads reached the Blob. */
function counted() {
  const reads: Array<[number, number]> = [];
  return {
    reads,
    readSlice: (_blob: Blob, start: number, end: number) => {
      reads.push([start, end]);
      return BYTES.slice(start, end);
    },
  };
}

test("a file is read from its Blob a large piece at a time, and the engine's small asks are served from those", () => {
  const blob = new Blob([BYTES]);
  const source = counted();
  const file = blobPieces(blob, { readSlice: source.readSlice, pieceBytes: 1_000_000, piecesKept: 2 });
  assert.equal(file.size, SIZE);
  assert.deepEqual([...file.read(10, 5)], [...BYTES.subarray(10, 15)]);
  assert.deepEqual([...file.read(400_000, 100)], [...BYTES.subarray(400_000, 400_100)]);
  assert.deepEqual(source.reads, [[0, 1_000_000]], "two asks inside the first piece read it once");

  assert.deepEqual([...file.read(999_990, 20)], [...BYTES.subarray(999_990, 1_000_010)], "an ask across two pieces is joined");
  assert.deepEqual(source.reads.at(-1), [1_000_000, 2_000_000]);
  assert.deepEqual([...file.read(2_400_000, 100_000)], [...BYTES.subarray(2_400_000, 2_500_000)], "the last piece is as long as what is left");
  assert.deepEqual(source.reads.at(-1), [2_000_000, SIZE]);

  file.read(0, 1);
  assert.deepEqual(source.reads.at(-1), [0, 1_000_000], "only two pieces are kept, so the first was let go and is read again");
});

test("an ask past the end of the file gives what there is", () => {
  const file = blobPieces(new Blob([BYTES]), { readSlice: counted().readSlice, pieceBytes: 1_000_000, piecesKept: 2 });
  assert.equal(file.read(SIZE - 10, 50).byteLength, 10);
  assert.equal(file.read(SIZE + 10, 50).byteLength, 0);
});
