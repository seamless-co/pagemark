import assert from "node:assert/strict";
import { test } from "node:test";

import type { PageReading, Reading } from "pagemark-core";

import { type DocumentSource, openDocument } from "../src/index.ts";

const later = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

/** NOTE: a page of one line, each word forty units wide, so a test can say where a word is without measuring. */
function page(index: number, line: string): PageReading {
  const reading: PageReading = { index, width: 600, height: 800, source: "layer", text: line, words: [], lines: [] };
  let at = 0;
  line.split(" ").forEach((text, column) => {
    reading.words.push({ text, box: { x: 50 + column * 50, y: 50, width: 40, height: 12 }, line: 0, start: at, end: at + text.length });
    at += text.length + 1;
  });
  reading.lines.push({ box: { x: 50, y: 50, width: reading.words.length * 50 - 10, height: 12 }, firstWord: 0, lastWord: reading.words.length - 1 });
  return reading;
}

const stub = (reading: PageReading): PageReading => ({ ...reading, text: "", words: [], lines: [] });
const FULL = Array.from({ length: 5 }, (_, index) => page(index, index === 4 ? "the hourly rate applies" : `page ${index}`));
const SUMMARY = { id: "doc", name: "doc.pdf", kind: "pdf" as const, pageCount: 5 };
const READY: Reading = { ...SUMMARY, status: "ready", pagesRead: 5, pages: FULL.map(stub) };

/** NOTE: a source over five made-up pages that keeps what it was asked. */
function source(outlines: Reading[] = [READY]): DocumentSource & { asked: Array<[number, number]>; calls: string[] } {
  const asked: Array<[number, number]> = [];
  const calls: string[] = [];
  return {
    asked,
    calls,
    outline: async () => {
      calls.push("outline");
      return outlines.length > 1 ? (outlines.shift() as Reading) : (outlines[0] as Reading);
    },
    pages: async (from, count) => {
      asked.push([from, count]);
      return FULL.slice(from, from + count);
    },
    pageImage: (index, scale) => `picture/${index}@${scale}`,
    tile: (index, scale, box) => `tile/${index}@${scale}/${box.x},${box.y}`,
    release: (url) => {
      calls.push(`release ${url}`);
    },
    whenIdle: () => {
      calls.push("idle");
    },
    close: () => {
      calls.push("close");
    },
  };
}

test("a document opens with its pages' sizes and its first run of words, and fetches more only for the pages a reader is at", async () => {
  const from = source([{ ...SUMMARY, status: "reading", pagesRead: 2, pages: [] }, READY]);
  const document = openDocument(from, { batch: 2, pollMs: 1 });
  assert.equal(document.get().status, "opening");
  const seen: number[] = [];
  document.subscribe(() => seen.push(document.get().pagesLoaded));

  await later(0);
  assert.equal(document.get().status, "reading", "a source still reading the file is asked again");
  assert.deepEqual([document.get().summary?.pagesRead, document.get().sizes.length], [2, 0]);

  await document.opened;
  await later();
  const first = document.get();
  assert.equal(first.status, "ready");
  assert.equal(first.sizes.length, 5, "every page has a size before its words arrive");
  assert.deepEqual(from.asked, [[0, 2]], "only the first run is fetched at first");
  assert.deepEqual([first.pagesLoaded, first.isComplete], [2, false]);
  assert.equal(first.pages[0]?.text, "page 0");
  assert.equal(first.pages[4]?.text, "", "a page whose words have not arrived is there with none");

  let rested = false;
  document.idle.then(() => (rested = true));
  await later();
  assert.equal(rested, false, "the screen is not idle until the document is told so");
  document.whenIdle();
  document.whenIdle();
  await later();
  assert.equal(rested, true, "and then it is, once");
  assert.deepEqual(from.asked, [[0, 2]], "the screen being idle fetches no more words");
  assert.equal(from.calls.filter((call) => call === "idle").length, 2, "the source is told the screen is idle, for what it keeps for then");

  document.near(4);
  await later();
  const last = document.get();
  assert.deepEqual(from.asked, [
    [0, 2],
    [2, 2],
    [4, 2],
  ]);
  assert.equal(last.isComplete, true);
  assert.equal(last.sizes, first.sizes, "the sizes keep one identity, so a viewer is built once");
  assert.equal(last.pages[4]?.text, "the hourly rate applies");
  assert.ok(seen.includes(5));
  document.close();
});

test("the words of the pages around the ones a reader is near are fetched, and no others", async () => {
  const from = source();
  const document = openDocument(from, { batch: 1 });
  await document.opened;
  await later();
  document.near(3);
  document.near(3);
  await later();
  assert.deepEqual([...from.asked].sort(([first], [second]) => first - second), [[0, 1], [2, 1], [3, 1], [4, 1]], "the page, the one before and the one after, each once");
  assert.deepEqual([document.get().pagesLoaded, document.get().isComplete, document.get().pages[1]?.text], [4, false, ""], "a page away from the reader is not fetched");
  document.near(99);
  document.near(-5);
  await later();
  assert.equal(from.asked.length, 4, "a page the document does not have fetches nothing");
  document.near([0, 1]);
  await later();
  assert.deepEqual([...from.asked].sort(([first], [second]) => first - second), [[0, 1], [1, 1], [2, 1], [3, 1], [4, 1]], "several pages at once, each with the pages around it");
  document.close();
});

test("what a document has read keeps its identity until more words arrive", async () => {
  const document = openDocument(source(), { batch: 2 });
  await document.opened;
  await later();
  const before = document.get();
  assert.equal(document.get(), before);
  assert.equal(document.pages, before.pages, "the pages are there without asking for the whole state");
  await document.page(4);
  assert.notEqual(document.get().pages, before.pages);
  assert.equal(document.get().pages[0], before.pages[0], "a page that did not change is the same page");
  document.close();
});

test("a document that cannot be fetched says why", async () => {
  const broken = { ...source(), outline: () => Promise.reject(new Error("offline")) };
  const document = openDocument(broken);
  await assert.rejects(document.opened, /offline/);
  assert.deepEqual([document.get().status, document.get().error, document.get().summary], ["failed", "offline", null]);
  await assert.rejects(document.find("anything"), /offline/);
  document.close();
});

test("a document its source could not read says why in the source's words", async () => {
  const document = openDocument(source([{ ...SUMMARY, status: "failed", error: "This PDF has 9,000 pages; at most 2,000 can be read.", pagesRead: 0, pages: [] }]));
  await assert.rejects(document.opened, /at most 2,000/);
  assert.equal(document.get().status, "failed");
  assert.equal(document.get().summary?.name, "doc.pdf", "what is known of the file is still there");
  document.close();
});

test("a photograph's pages say they are no sharper than their own pixels", async () => {
  const outline = (kind: Reading["kind"]): Reading => ({ ...READY, kind, pageCount: 1, pagesRead: 1, pages: [stub(FULL[0] as PageReading)] });
  const photo = openDocument(source([outline("image")]));
  const pdf = openDocument(source([outline("pdf")]));
  await Promise.all([photo.opened, pdf.opened]);
  assert.deepEqual(photo.sizes, [{ width: 600, height: 800, sharpest: 1 }], "a photograph's units are its own pixels");
  assert.deepEqual(pdf.sizes, [{ width: 600, height: 800 }], "a PDF can be drawn as sharp as asked");
  photo.close();
  pdf.close();
});

test("every page's words are fetched at once when all are asked for", async () => {
  const from = source();
  const document = openDocument(from, { batch: 2, all: true });
  await later();
  assert.deepEqual([...from.asked].sort(([first], [second]) => first - second), [[0, 2], [2, 2], [4, 2]], "with nobody saying the screen is idle");
  assert.equal(document.get().isComplete, true);
  document.close();
});

test("a page asked for by its number is fetched with its run, once", async () => {
  const from = source();
  const document = openDocument(from, { batch: 2 });
  const [last, again] = await Promise.all([document.page(4), document.page(4)]);
  assert.equal(last.text, "the hourly rate applies");
  assert.equal(again, last);
  assert.deepEqual([...from.asked].sort(([first], [second]) => first - second), [[0, 2], [4, 2]], "the run it is in, and not the pages before it");
  assert.equal((await document.page(0)).text, "page 0");
  assert.equal(from.asked.length, 2, "a page already here is not fetched again");
  await assert.rejects(document.page(9), /no page 10/);
  document.close();
});

test("a quote is found in the whole document, though only its first pages were here", async () => {
  const from = source();
  const document = openDocument(from, { batch: 2 });
  await document.opened;
  await later();
  assert.equal(document.get().pagesLoaded, 2);
  const matches = await document.find("hourly rate");
  assert.deepEqual(matches.map((match) => [match.page, match.firstWord, match.lastWord]), [[4, 1, 2]]);
  assert.equal(document.get().isComplete, true, "finding fetched what it had to look in");
  assert.equal((await document.whole()).length, 5);
  document.close();
});

test("a document hands on its source's pictures, and each member works by itself", async () => {
  const from = source();
  const document = openDocument(from);
  const { pageImage, tile, release, get, subscribe } = document;
  assert.equal(pageImage(1, 2), "picture/1@2");
  assert.equal(tile(1, 8, { x: 64, y: 128, width: 64, height: 64 }), "tile/1@8/64,128");
  release("blob:1");
  assert.equal(get().status, "opening");
  subscribe(() => undefined)();
  await document.opened;
  document.close();
  assert.deepEqual(from.calls.filter((call) => call !== "outline"), ["release blob:1", "close"], "closing the document closes its source");
});

test("a closed document asks its source for nothing more", async () => {
  const from = source([{ ...SUMMARY, status: "reading", pagesRead: 1, pages: [] }]);
  const document = openDocument(from, { pollMs: 1 });
  await later(0);
  document.close();
  const asked = from.calls.filter((call) => call === "outline").length;
  await later();
  assert.equal(from.calls.filter((call) => call === "outline").length, asked, "the outline is not asked for again");
  await assert.rejects(document.opened, /closed/);
  await assert.rejects(document.whole(), /closed/);
  document.whenIdle();
  assert.equal(from.calls.includes("idle"), false);
});
