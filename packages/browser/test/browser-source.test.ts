import assert from "node:assert/strict";
import { test } from "node:test";

import type { PageReading } from "pagemark-core";

import { sourceFrom } from "../src/browser-source.ts";
import type { LocalPdf } from "../src/local-pdf.ts";

const BOX = { x: 0, y: 0, width: 64, height: 64 };

function page(index: number, text: string): PageReading {
  return { index, width: 612, height: 792, source: "layer", text, words: [], lines: [] };
}

function fakePdf(pageCount = 2): LocalPdf & { calls: string[]; reads: number[] } {
  const calls: string[] = [];
  const reads: number[] = [];
  return {
    calls,
    reads,
    pages: Array.from({ length: pageCount }, () => ({ width: 612, height: 792 })),
    imageUrl: async (index, scale) => `blob:page-${index}@${scale}`,
    tileUrl: async (index, scale, box) => `blob:tile-${index}@${scale}/${box.x},${box.y}`,
    releaseImage: (url) => {
      calls.push(`release ${url}`);
    },
    read: async (index) => {
      reads.push(index);
      return { reading: page(index, `page ${index}`), isTrusted: true };
    },
    close: () => {
      calls.push("close");
    },
  };
}

test("a browser source opens its file only when first asked, and only once", async () => {
  const pdf = fakePdf();
  let opened = 0;
  const source = sourceFrom(async () => {
    opened += 1;
    return pdf;
  }, { name: "letter.pdf" });
  assert.equal(opened, 0, "making the source costs nothing, so it can be made before it is needed");
  source.release("blob:early");
  const [outline, words, picture, tile] = await Promise.all([source.outline(), source.pages(1, 5), source.pageImage(0, 2), source.tile(1, 8, BOX)]);
  assert.equal(opened, 1);
  assert.deepEqual([outline.name, outline.status, outline.pageCount], ["letter.pdf", "ready", 2]);
  assert.deepEqual(words.map((entry) => entry.text), ["page 1"]);
  assert.deepEqual([picture, tile], ["blob:page-0@2", "blob:tile-1@8/0,0"]);
  source.release(picture);
  source.close();
  assert.deepEqual(pdf.calls, ["release blob:page-0@2", "close"], "what was let go before the file was open had nothing to free");
});

test("a file that cannot be opened says why to whoever asks, and is not tried again", async () => {
  let tried = 0;
  const source = sourceFrom(() => {
    tried += 1;
    return Promise.reject(new Error("This PDF needs a password."));
  }, {});
  await assert.rejects(source.outline(), /needs a password/);
  await assert.rejects(Promise.resolve(source.pageImage(0, 1)), /needs a password/);
  assert.equal(tried, 1);
  source.close();
});

test("a source closed while its file opens closes the file once it has opened", async () => {
  const pdf = fakePdf();
  let open: (opened: LocalPdf) => void = () => undefined;
  const source = sourceFrom(() => new Promise<LocalPdf>((resolve) => (open = resolve)), {});
  const asked = source.outline();
  source.close();
  open(pdf);
  await asked;
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(pdf.calls, ["close"]);
});

test("a browser source gives its pages' sizes at once, and reads a page only for its words", async () => {
  const pdf = fakePdf(3);
  const source = sourceFrom(async () => pdf, { id: "letter", name: "letter.pdf" });
  const outline = await source.outline();
  assert.deepEqual([outline.id, outline.name, outline.kind, outline.status, outline.pageCount], ["letter", "letter.pdf", "pdf", "ready", 3]);
  assert.deepEqual(
    outline.pages.map(({ index, width, height, text }) => [index, width, height, text]),
    [
      [0, 612, 792, ""],
      [1, 612, 792, ""],
      [2, 612, 792, ""],
    ],
  );
  assert.deepEqual(pdf.reads, [], "no page is read for its size");
  assert.deepEqual((await source.pages(1, 5)).map((each) => each.text), ["page 1", "page 2"]);
  assert.deepEqual(pdf.reads, [1, 2], "the pages asked for are read, and none past the last");
  assert.deepEqual(await source.pages(3, 2), [], "past the last page there is nothing to read");
});

test("a browser source needs no id or name", async () => {
  const outline = await sourceFrom(async () => fakePdf(1)).outline();
  assert.ok(outline.id.length > 0 && outline.name.length > 0);
  assert.equal((await sourceFrom(async () => fakePdf(1), { name: "kept.pdf" }).outline()).name, "kept.pdf");
});
