import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "vitest";

import { readLayerPage } from "pagemark-reader";

import { openPdf } from "../src/index.ts";
import { isolatedEngine } from "../src/isolated.ts";

const OUT = path.resolve(import.meta.dirname, "../../../fixtures/out");
const PAGE_HEIGHT = 792;

test("a page's links are read with where they lie and where they lead", async () => {
  const pdf = await openPdf(new Uint8Array(await readFile(path.join(OUT, "handbook-links.pdf"))));
  try {
    const first = (await pdf.readPage(0)).links ?? [];
    assert.deepEqual(
      first.map((link) => link.url ?? link.page),
      ["https://example.com/terms", "mailto:handbook@example.com", 1, "javascript:alert(document.domain)"],
      "the engine reports every link as the file has it; whether one is safe is not its call",
    );
    const terms = first[0];
    assert.ok(terms);
    assert.ok(Math.abs(terms.left - 72) < 0.5, `the link starts where its words do: ${terms.left}`);
    assert.ok(Math.abs(terms.top - (PAGE_HEIGHT - 671)) < 0.5, `its top is measured from the top of the page: ${terms.top}`);
    assert.ok(Math.abs(terms.bottom - (PAGE_HEIGHT - 657)) < 0.5, `and so is its bottom: ${terms.bottom}`);
    assert.ok(terms.right - terms.left > 100 && terms.right - terms.left < 180, `it is as wide as its words: ${terms.right - terms.left}`);

    const second = (await pdf.readPage(1)).links ?? [];
    assert.deepEqual(second.map((link) => link.url ?? link.page), [0], "a link written as a bare destination leads to its page too");
  } finally {
    await pdf.close();
  }
});

test("a page with no links has none, and an engine in its own thread reads the same links", async () => {
  const plain = await openPdf(new Uint8Array(await readFile(path.join(OUT, "agreement-digital.pdf"))));
  try {
    assert.deepEqual((await plain.readPage(0)).links ?? [], []);
  } finally {
    await plain.close();
  }
  const bytes = await readFile(path.join(OUT, "handbook-links.pdf"));
  const here = await openPdf(new Uint8Array(bytes));
  const isolated = await isolatedEngine()(new Uint8Array(bytes));
  try {
    assert.equal(isolated.pageCount, 2);
    for (const index of [0, 1]) {
      assert.deepEqual((await isolated.readPage(index)).links, (await here.readPage(index)).links, `page ${index + 1}`);
    }
  } finally {
    await here.close();
    await isolated.close();
  }
});

test("a page read from its text layer carries its links, and a page with none carries no list", async () => {
  const pdf = await openPdf(new Uint8Array(await readFile(path.join(OUT, "handbook-links.pdf"))));
  try {
    const first = await readLayerPage(pdf, 0);
    assert.ok(first.isTrusted);
    assert.deepEqual(
      first.reading.links?.map((link) => ("url" in link ? link.url : link.page)),
      ["https://example.com/terms", "mailto:handbook@example.com", 1],
    );
    assert.deepEqual(first.links, first.reading.links, "the links are there for a caller that reads the page some other way");
  } finally {
    await pdf.close();
  }
  const plain = await openPdf(new Uint8Array(await readFile(path.join(OUT, "agreement-digital.pdf"))));
  try {
    const page = await readLayerPage(plain, 0);
    assert.ok(page.isTrusted);
    assert.equal("links" in page.reading, false);
  } finally {
    await plain.close();
  }
});
