import assert from "node:assert/strict";
import { test } from "node:test";

import type { PageReading } from "pagemark-core";

import { type LocalPdf, localReading } from "../src/local-pdf.ts";

function page(index: number, text: string): PageReading {
  return { index, width: 612, height: 792, source: "layer", text, words: [], lines: [] };
}

function fakePdf(texts: ReadonlyArray<string>): LocalPdf & { reads: number[] } {
  const reads: number[] = [];
  return {
    reads,
    pages: texts.map(() => ({ width: 612, height: 792 })),
    imageUrl: async () => "blob:page",
    tileUrl: async () => "blob:tile",
    releaseImage: () => undefined,
    read: async (index) => {
      reads.push(index);
      return { reading: page(index, texts[index] ?? ""), isTrusted: true };
    },
    close: () => undefined,
  };
}

test("a PDF opened here gives its pages' sizes at once and their words when asked", async () => {
  const pdf = fakePdf(["one", "two", "three"]);
  const reading = localReading(pdf, { id: "letter", name: "letter.pdf" });
  const outline = await reading.outline();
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
  assert.deepEqual((await reading.pages(1, 5)).map((each) => each.text), ["two", "three"]);
  await reading.pages(0, 2);
  assert.deepEqual(pdf.reads, [1, 2, 0], "a page is read once however often it is asked for");
});

test("a PDF opened here needs no id or name", async () => {
  const outline = await localReading(fakePdf(["one"])).outline();
  assert.equal(typeof outline.id, "string");
  assert.ok(outline.id.length > 0 && outline.name.length > 0);
  assert.equal((await localReading(fakePdf(["one"]), { name: "kept.pdf" }).outline()).name, "kept.pdf");
});
