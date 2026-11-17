import assert from "node:assert/strict";
import { test } from "node:test";

import { pictureWriter, type WritableCanvas } from "../src/picture-format.ts";

/** NOTE: a canvas that writes the formats it is given and PNG for any other, as a browser does with a type it cannot write. */
function canvasWriting(formats: ReadonlyArray<string>): WritableCanvas & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    convertToBlob: async ({ type }) => {
      asked.push(type);
      return new Blob(["pixels"], { type: formats.includes(type) ? type : "image/png" });
    },
  };
}

test("a browser that writes WebP is given WebP", async () => {
  const write = pictureWriter();
  const canvas = canvasWriting(["image/webp", "image/jpeg"]);
  assert.equal((await write(canvas)).type, "image/webp");
  assert.equal((await write(canvas)).type, "image/webp");
  assert.deepEqual(canvas.asked, ["image/webp", "image/webp"]);
});

test("a browser that cannot write WebP is given JPEG, not PNG, and is asked for JPEG at once after the first", async () => {
  const write = pictureWriter();
  const canvas = canvasWriting(["image/jpeg"]);
  assert.equal((await write(canvas)).type, "image/jpeg");
  assert.equal((await write(canvas)).type, "image/jpeg");
  assert.deepEqual(canvas.asked, ["image/webp", "image/jpeg", "image/jpeg"], "WebP is tried once, on the first picture alone");
});
