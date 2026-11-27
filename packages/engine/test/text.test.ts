import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "vitest";

import { openPdf } from "../src/index.ts";
import { isolatedEngine } from "../src/isolated.ts";

const OUT = path.resolve(import.meta.dirname, "../../../fixtures/out");
const MB = 1_000_000;

/** NOTE: what a page's characters spell, one after another, as PDFium writes a page's text down. */
const spelled = (chars: readonly { code: number }[]) => chars.map((char) => String.fromCodePoint(char.code)).join("");

test("a page's text alone is what its characters spell, on every page of every file", async () => {
  const names = (await readdir(OUT)).filter((name) => name.endsWith(".pdf"));
  assert.ok(names.length > 10, "the files are made before the tests run");
  let pages = 0;
  for (const name of names) {
    const pdf = await openPdf(await readFile(path.join(OUT, name)));
    try {
      for (let index = 0; index < pdf.pageCount; index += 1) {
        const [alone, whole] = [await pdf.readText(index), await pdf.readPage(index)];
        assert.equal(alone.text, spelled(whole.chars), `${name}, page ${index + 1}`);
        assert.equal(alone.isCut, undefined);
        pages += 1;
      }
    } finally {
      await pdf.close();
    }
  }
  assert.ok(pages > 20);
});

test("an engine apart gives a page's text as the engine in this thread does, in a thread and in a process", async () => {
  const bytes = await readFile(path.join(OUT, "agreement-long.pdf"));
  const here = await openPdf(bytes);
  const thread = await isolatedEngine()(bytes);
  const process = await isolatedEngine({ memoryLimit: 500 * MB })(bytes);
  try {
    for (let index = 0; index < here.pageCount; index += 1) {
      const text = await here.readText(index);
      assert.ok(index > 0 || text.text.length > 100, "the page prints words");
      assert.deepEqual(await thread.readText(index), text);
      assert.deepEqual(await process.readText(index), text);
    }
  } finally {
    for (const pdf of [here, thread, process]) await pdf.close();
  }
});

test("an engine told how many characters a page may give cuts its text there and says so", async () => {
  const bytes = await readFile(path.join(OUT, "agreement-digital.pdf"));
  const whole = await openPdf(bytes);
  const here = await openPdf(bytes, { maxPageChars: 100 });
  const there = await isolatedEngine({ memoryLimit: 500 * MB, maxPageChars: 100 })(bytes);
  try {
    const all = await whole.readText(0);
    assert.ok(all.text.length > 100);
    for (const pdf of [here, there]) assert.deepEqual(await pdf.readText(0), { text: all.text.slice(0, 100), isCut: true });
  } finally {
    for (const pdf of [whole, here, there]) await pdf.close();
  }
});

test("a page that prints nothing has no text", async () => {
  const pdf = await openPdf(await readFile(path.join(OUT, "agreement-scan.pdf")));
  try {
    assert.deepEqual(await pdf.readText(0), { text: "" });
  } finally {
    await pdf.close();
  }
});
