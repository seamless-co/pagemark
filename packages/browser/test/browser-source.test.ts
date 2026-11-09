import assert from "node:assert/strict";
import { test } from "node:test";

import type { PageReading } from "pagemark-core";

import { sourceFrom } from "../src/browser-source.ts";
import type { LocalPdf } from "../src/local-pdf.ts";

const BOX = { x: 0, y: 0, width: 64, height: 64 };

function page(index: number, text: string): PageReading {
  return { index, width: 612, height: 792, source: "layer", text, words: [], lines: [] };
}

function fakePdf(): LocalPdf & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    pages: [{ width: 612, height: 792 }, { width: 612, height: 792 }],
    imageUrl: async (index, scale) => `blob:page-${index}@${scale}`,
    tileUrl: async (index, scale, box) => `blob:tile-${index}@${scale}/${box.x},${box.y}`,
    releaseImage: (url) => {
      calls.push(`release ${url}`);
    },
    read: async (index) => ({ reading: page(index, `page ${index}`), isTrusted: true }),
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
