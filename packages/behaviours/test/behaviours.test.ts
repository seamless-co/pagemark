import assert from "node:assert/strict";
import { test } from "node:test";

import type { Change, PageReading, ParagraphChange, ParagraphSide, Reading } from "pagemark-core";

import {
  changeMarkId,
  changeNote,
  changeOf,
  comparisonMarks,
  createPageSource,
  describeLine,
  hiddenMarks,
  hiddenReason,
  hoveredLine,
  hoverMarks,
  linkViewers,
  loadReading,
  locateQuotes,
  type LocalDrawer,
  markOrder,
  matchMarks,
  paragraphChangeOf,
  paragraphMarkIds,
  paragraphMarks,
  paragraphNote,
  quoteSearch,
  regionFromDrag,
  regionMarks,
  regionReading,
  SEARCH_MARKS,
  selectionFromDrag,
  selectionMarks,
  selectionText,
  stepFocus,
} from "../src/index.ts";

const WORD_WIDTH = 40;
const WORD_GAP = 10;
const LINE_HEIGHT = 12;
const LINE_GAP = 8;
const MARGIN = 50;

/** NOTE: a page laid out on a grid, so a test can say where a word is without measuring anything. */
function page(index: number, lines: ReadonlyArray<string>, confidence?: number): PageReading {
  const reading: PageReading = { index, width: 600, height: 800, source: confidence === undefined ? "layer" : "ocr", text: "", words: [], lines: [] };
  lines.forEach((line, row) => {
    const y = MARGIN + row * (LINE_HEIGHT + LINE_GAP);
    const texts = line.split(" ");
    const firstWord = reading.words.length;
    if (row > 0) reading.text += "\n";
    texts.forEach((text, column) => {
      if (column > 0) reading.text += " ";
      const start = reading.text.length;
      reading.text += text;
      reading.words.push({
        text,
        box: { x: MARGIN + column * (WORD_WIDTH + WORD_GAP), y, width: WORD_WIDTH, height: LINE_HEIGHT },
        line: row,
        start,
        end: reading.text.length,
        confidence,
      });
    });
    reading.lines.push({
      box: { x: MARGIN, y, width: texts.length * (WORD_WIDTH + WORD_GAP) - WORD_GAP, height: LINE_HEIGHT },
      firstWord,
      lastWord: reading.words.length - 1,
    });
  });
  return reading;
}

function middleOf(reading: PageReading, word: number): { x: number; y: number } {
  const box = reading.words[word]?.box;
  assert.ok(box, `word ${word} exists`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const PAGES = [page(0, ["Total due today", "Net thirty days"]), page(1, ["Total paid", "Thank you"], 81)];

function settled(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

test("a search marks every place and keeps the focus inside what was found", () => {
  const found = quoteSearch(PAGES, "total", 0);
  assert.equal(found.matches.length, 2);
  assert.deepEqual(
    found.marks.map((mark) => [mark.id, mark.page]),
    [
      [`${SEARCH_MARKS}-0`, 0],
      [`${SEARCH_MARKS}-1`, 1],
    ],
  );
  assert.equal(found.focusedMarkId, `${SEARCH_MARKS}-0`);

  assert.equal(quoteSearch(PAGES, "total", 9).focused, 1, "a focus past the end is held at the last match");
  const nothing = quoteSearch(PAGES, "absent", 3);
  assert.equal(nothing.focused, -1);
  assert.equal(nothing.focusedMarkId, null);

  assert.equal(stepFocus(1, 1, 2), 0, "stepping past the last goes to the first");
  assert.equal(stepFocus(0, -1, 2), 1, "stepping before the first goes to the last");
  assert.equal(stepFocus(0, 1, 0), 0);

  assert.equal(markOrder(`${SEARCH_MARKS}-1`, SEARCH_MARKS), 1);
  assert.equal(markOrder("quote-1", SEARCH_MARKS), null);
});

test("a match that runs over a page break is marked on both pages, and either mark leads back to it", () => {
  const rects = [{ x: 50, y: 50, width: 90, height: 12 }];
  const overBreak = { page: 0, firstWord: 4, lastWord: 5, rects, continued: { page: 1, firstWord: 0, lastWord: 1, rects } };
  const onePage = { page: 1, firstWord: 6, lastWord: 7, rects };
  assert.deepEqual(matchMarks([overBreak, onePage], "match", "quote"), [
    { id: "match-0", page: 0, rects, tone: "quote" },
    { id: "match-0-next", page: 1, rects, tone: "quote" },
    { id: "match-1", page: 1, rects, tone: "quote" },
  ]);
  assert.equal(markOrder("match-0-next", "match"), 0);
  assert.equal(markOrder("match-12-next", "match"), 12);
  assert.equal(markOrder("match-next", "match"), null);
});

test("a list of quotes is found line by line, and a missing one has no place", () => {
  const located = locateQuotes(PAGES, "thank you\n\n  net THIRTY \nnot there");
  assert.deepEqual(
    located.map(({ quote, matches }) => [quote, matches.length]),
    [
      ["thank you", 1],
      ["net THIRTY", 1],
      ["not there", 0],
    ],
  );
});

test("the line under the pointer is marked and described", () => {
  const first = PAGES[0];
  const second = PAGES[1];
  assert.ok(first && second);

  const over = hoveredLine(PAGES, { page: 0, ...middleOf(first, 4) }, null);
  assert.deepEqual(over, { page: 0, line: 1 });
  assert.equal(hoveredLine(PAGES, { page: 0, ...middleOf(first, 5) }, over), over, "the same line gives the same object back");
  assert.equal(hoveredLine(PAGES, { page: 0, x: 5, y: 700 }, over), null);
  assert.equal(hoveredLine(PAGES, null, over), null);

  assert.deepEqual(hoverMarks(PAGES, over), [{ id: "hover", page: 0, rects: [first.lines[1]?.box], tone: "hover" }]);
  assert.deepEqual(hoverMarks(PAGES, null), []);

  assert.deepEqual(describeLine(PAGES, over), { page: 0, text: "Net thirty days", source: "layer", sourceReason: undefined, leastSure: null, hiddenWords: 0 });
  assert.equal(describeLine(PAGES, { page: 1, line: 0 })?.leastSure, 81, "an OCR line says how sure its least sure word was");
  assert.equal(describeLine(PAGES, { page: 7, line: 0 }), null);
});

test("what a reader cannot see is marked where it sits, and a line says how much of it is hidden", () => {
  const rects = [{ x: 50, y: 50, width: 90, height: 12 }];
  const runs = [
    { page: 0, firstWord: 0, lastWord: 1, hidden: "unseen" as const, text: "Total due", rects },
    { page: 1, firstWord: 3, lastWord: 3, hidden: "tiny" as const, text: "you", rects },
  ];
  assert.deepEqual(hiddenMarks(runs), [
    { id: "hidden-0", page: 0, rects, tone: "hidden" },
    { id: "hidden-1", page: 1, rects, tone: "hidden" },
  ]);
  assert.deepEqual(runs.map(hiddenReason), ["nothing shows where it sits", "too small to read"]);

  const first = PAGES[0];
  assert.ok(first);
  const withHidden = [{ ...first, words: first.words.map((word, index) => (index < 2 ? { ...word, hidden: "unseen" as const } : word)) }];
  assert.equal(describeLine(withHidden, { page: 0, line: 0 })?.hiddenWords, 2);
  assert.equal(describeLine(withHidden, { page: 0, line: 1 })?.hiddenWords, 0);
});

test("a drag across words selects them in reading order, whichever way it went", () => {
  const first = PAGES[0];
  assert.ok(first);
  const forwards = selectionFromDrag(PAGES, { phase: "end", page: 0, from: middleOf(first, 1), to: middleOf(first, 4) });
  const backwards = selectionFromDrag(PAGES, { phase: "end", page: 0, from: middleOf(first, 4), to: middleOf(first, 1) });
  assert.deepEqual(forwards, { page: 0, first: 1, last: 4 });
  assert.deepEqual(backwards, forwards);
  assert.equal(selectionText(PAGES, forwards), "due today\nNet thirty");

  const marks = selectionMarks(PAGES, forwards);
  assert.equal(marks.length, 1);
  assert.equal(marks[0]?.rects.length, 2, "one box per line the selection runs over");
  assert.equal(selectionText(PAGES, null), "");
  assert.deepEqual(selectionMarks(PAGES, null), []);
  assert.equal(selectionFromDrag(PAGES, { phase: "end", page: 9, from: { x: 0, y: 0 }, to: { x: 1, y: 1 } }), null);
});

test("a dragged box reads the words inside it", () => {
  const first = PAGES[0];
  assert.ok(first);
  const from = { x: MARGIN + WORD_WIDTH + WORD_GAP / 2, y: MARGIN - 2 };
  const to = { x: 590, y: MARGIN + 2 * LINE_HEIGHT + LINE_GAP + 2 };
  const region = regionFromDrag({ phase: "move", page: 0, from: to, to: from });
  assert.equal(region.isFinal, false);
  assert.deepEqual(region.box, { x: from.x, y: from.y, width: to.x - from.x, height: to.y - from.y });
  assert.equal(regionFromDrag({ phase: "end", page: 0, from, to }).isFinal, true);

  const read = regionReading(PAGES, region);
  assert.equal(read?.text, "due today\nthirty days");
  assert.deepEqual(
    regionMarks(region, read).map((mark) => mark.id),
    ["region", "region-words"],
  );
  assert.deepEqual(regionMarks(null, null), []);
});

test("a change is marked on each side and traced back from its mark", () => {
  const span = (word: number) => ({ page: 0, firstWord: word, lastWord: word, text: "", rects: [{ x: word, y: 0, width: 1, height: 1 }] });
  const changes: Change[] = [
    { kind: "changed", before: [span(1)], after: [span(1), span(2)], beforeText: "old", afterText: "new words" },
    { kind: "added", before: [], after: [span(5)], beforeText: "", afterText: "extra" },
  ];
  assert.deepEqual(
    comparisonMarks(changes, "before").map((mark) => [mark.id, mark.tone]),
    [[changeMarkId(0), "removed"]],
  );
  assert.deepEqual(
    comparisonMarks(changes, "after").map((mark) => mark.id),
    [changeMarkId(0, 0), changeMarkId(0, 1), changeMarkId(1, 0)],
  );
  assert.deepEqual(changeOf(["hover", changeMarkId(1, 0)]), { change: 1, span: 0 });
  assert.equal(changeOf(["hover"]), null);

  const [changed, added] = changes;
  assert.ok(changed && added);
  assert.equal(changeNote(changed, "before"), "Now: new words");
  assert.equal(changeNote(changed, "after"), "Was: old");
  assert.equal(changeNote(added, "after"), "Added");
});

test("words arrive a run at a time, and the rest only when asked", async () => {
  const full = Array.from({ length: 5 }, (_, index) => page(index, [`page ${index}`]));
  const stub = (reading: PageReading): PageReading => ({ ...reading, text: "", words: [], lines: [] });
  const summary = { id: "doc", name: "doc.pdf", kind: "pdf" as const, pageCount: 5 };
  const outlines: Reading[] = [
    { ...summary, status: "reading", pagesRead: 2, pages: [] },
    { ...summary, status: "ready", pagesRead: 5, pages: full.map(stub) },
  ];
  const asked: Array<[number, number]> = [];
  const loader = loadReading(
    {
      outline: async () => outlines.shift() ?? assert.fail("the outline was asked for after it was ready"),
      pages: async (from, count) => {
        asked.push([from, count]);
        return full.slice(from, from + count);
      },
    },
    { batch: 2, pollMs: 1 },
  );
  const seen: number[] = [];
  loader.subscribe(() => seen.push(loader.get().pagesLoaded));

  await settled();
  assert.equal(loader.get().reading?.status, "reading");
  assert.equal(loader.get().sizes.length, 0);

  await new Promise((resolve) => setTimeout(resolve, 20));
  const first = loader.get();
  assert.equal(first.reading?.status, "ready");
  assert.equal(first.sizes.length, 5, "every page has a size before its words arrive");
  assert.deepEqual(asked, [[0, 2]], "only the first run is fetched until the rest is asked for");
  assert.equal(first.pagesLoaded, 2);
  assert.equal(first.isComplete, false);
  assert.equal(first.reading?.pages[0]?.text, "page 0");
  assert.equal(first.reading?.pages[4]?.text, "", "a page whose words have not arrived is there with none");

  loader.loadRest();
  loader.loadRest();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const last = loader.get();
  assert.deepEqual(asked, [
    [0, 2],
    [2, 2],
    [4, 2],
  ]);
  assert.equal(last.isComplete, true);
  assert.equal(last.sizes, first.sizes, "the sizes keep one identity, so a viewer is built once");
  assert.equal(last.reading?.pages[4]?.text, "page 4");
  assert.ok(seen.includes(5));
  loader.stop();
});

test("a reading that cannot be fetched says why", async () => {
  const loader = loadReading({ outline: () => Promise.reject(new Error("offline")), pages: async () => [] });
  await settled();
  assert.equal(loader.get().error, "offline");
  assert.equal(loader.get().reading, null);
  loader.stop();
});

test("pages are drawn by whoever the mode names", async () => {
  const signal = new AbortController().signal;
  const serverUrl = (pageIndex: number, scale: number) => `server/${pageIndex}@${scale}`;
  const released: string[] = [];
  let isClosed = false;
  const drawer: LocalDrawer = {
    imageUrl: async (pageIndex, scale) => `local/${pageIndex}@${scale}`,
    releaseImage: (url) => released.push(url),
    close: () => {
      isClosed = true;
    },
  };
  let opened = 0;
  const openLocal = async () => {
    opened += 1;
    return drawer;
  };

  const server = createPageSource({ mode: "server", serverUrl, openLocal });
  server.startLocal();
  await settled();
  assert.equal(opened, 0, "server mode never loads the engine");
  assert.equal(server.imageUrl(0, 1, signal), "server/0@1");
  assert.equal(server.get().engine, "off");

  const auto = createPageSource({ mode: "auto", serverUrl, openLocal });
  assert.equal(auto.imageUrl(0, 1, signal), "server/0@1", "the server draws until the engine is asked for");
  assert.equal(opened, 0);
  auto.startLocal();
  auto.startLocal();
  assert.equal(auto.get().engine, "loading");
  assert.equal(auto.imageUrl(1, 1, signal), "server/1@1", "the server still draws while the engine loads");
  await settled();
  assert.equal(opened, 1, "the engine is opened once");
  assert.equal(auto.get().engine, "ready");
  assert.equal(await auto.imageUrl(2, 1, signal), "local/2@1");
  auto.releaseImage("local/2@1");
  assert.deepEqual(released, ["local/2@1"]);
  auto.stop();
  assert.equal(isClosed, true);

  const browser = createPageSource({ mode: "browser", serverUrl, openLocal });
  assert.equal(browser.get().engine, "loading", "browser mode loads the engine at once");
  assert.equal(await browser.imageUrl(3, 2, signal), "local/3@2", "and waits for it instead of asking the server");
  browser.stop();

  const broken = createPageSource({ mode: "browser", serverUrl, openLocal: () => Promise.reject(new Error("no wasm")) });
  await settled();
  assert.deepEqual(broken.get(), { engine: "failed", error: "no wasm" });

  const without = createPageSource({ mode: "browser", serverUrl });
  assert.equal(without.imageUrl(0, 1, signal), "server/0@1", "with nothing to draw locally, every mode draws on the server");
});

test("a photograph's pages say they are no sharper than their own pixels", async () => {
  const outline = (kind: Reading["kind"]): Reading => ({ id: kind, name: kind, kind, status: "ready", pageCount: 1, pagesRead: 1, pages: [page(0, ["a line"])] });
  const photo = loadReading({ outline: async () => outline("image"), pages: async () => [] }, { pollMs: 1 });
  const pdf = loadReading({ outline: async () => outline("pdf"), pages: async () => [] }, { pollMs: 1 });
  await settled();
  assert.deepEqual(photo.get().sizes, [{ width: 600, height: 800, sharpest: 1 }], "a photograph's units are its own pixels");
  assert.deepEqual(pdf.get().sizes, [{ width: 600, height: 800 }], "a PDF can be drawn as sharp as asked");
  photo.stop();
  pdf.stop();
});

test("tiles are drawn by whoever draws the pages", async () => {
  const signal = new AbortController().signal;
  const box = { x: 64, y: 128, width: 64, height: 64 };
  const serverUrl = (pageIndex: number, scale: number) => `server/${pageIndex}@${scale}`;
  const serverTileUrl = (pageIndex: number, scale: number, part: { x: number; y: number }) => `server/${pageIndex}@${scale}/${part.x},${part.y}`;
  const whole: LocalDrawer = { imageUrl: async (pageIndex, scale) => `local/${pageIndex}@${scale}`, releaseImage: () => undefined, close: () => undefined };
  const drawer: LocalDrawer = { ...whole, tileUrl: async (pageIndex, scale, part) => `local/${pageIndex}@${scale}/${part.x},${part.y}` };
  const openLocal = async () => drawer;

  const server = createPageSource({ mode: "server", serverUrl, serverTileUrl, openLocal });
  assert.equal(server.tileUrl?.(0, 8, box, signal), "server/0@8/64,128");

  const auto = createPageSource({ mode: "auto", serverUrl, serverTileUrl, openLocal });
  assert.equal(auto.tileUrl?.(0, 8, box, signal), "server/0@8/64,128", "the server draws tiles until the engine has loaded");
  auto.startLocal();
  await settled();
  assert.equal(await auto.tileUrl?.(0, 8, box, signal), "local/0@8/64,128");
  auto.stop();

  const browser = createPageSource({ mode: "browser", serverUrl, openLocal });
  assert.equal(await browser.tileUrl?.(1, 16, box, signal), "local/1@16/64,128", "browser mode waits for the engine instead of asking the server");
  browser.stop();

  const mixed = createPageSource({ mode: "auto", serverUrl, serverTileUrl, openLocal: async () => whole });
  mixed.startLocal();
  await settled();
  assert.equal(await mixed.imageUrl(0, 1, signal), "local/0@1");
  assert.equal(mixed.tileUrl?.(0, 8, box, signal), "server/0@8/64,128", "a drawer that cannot draw a part leaves tiles to the server");
  mixed.stop();

  const alone = createPageSource({ mode: "browser", serverUrl, openLocal: async () => whole });
  await assert.rejects(Promise.resolve(alone.tileUrl?.(0, 8, box, signal)), /cannot draw part of a page/);
  alone.stop();

  assert.equal(createPageSource({ mode: "server", serverUrl }).tileUrl, undefined, "with no one to draw a part there are no tiles to ask for");
  assert.equal(createPageSource({ mode: "auto", serverUrl, openLocal }).tileUrl, undefined, "nor when the server, which draws first, cannot");
  assert.equal(createPageSource({ mode: "browser", serverUrl }).tileUrl, undefined);
});

test("every page's words are fetched at once when all are asked for", async () => {
  const full = Array.from({ length: 5 }, (_, index) => page(index, [`page ${index}`]));
  const outline: Reading = { id: "doc", name: "doc.pdf", kind: "pdf", status: "ready", pageCount: 5, pagesRead: 5, pages: full.map((each) => ({ ...each, text: "", words: [], lines: [] })) };
  const asked: Array<[number, number]> = [];
  const loader = loadReading(
    {
      outline: async () => outline,
      pages: async (from, count) => {
        asked.push([from, count]);
        return full.slice(from, from + count);
      },
    },
    { batch: 2, pollMs: 1, all: true },
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(
    asked.sort(([first], [second]) => first - second),
    [
      [0, 2],
      [2, 2],
      [4, 2],
    ],
    "with nobody calling `loadRest`",
  );
  assert.equal(loader.get().isComplete, true);
  assert.equal(loader.get().reading?.pages[4]?.text, "page 4");
  loader.stop();
});

test("a paragraph change is one mark on each page it touches, and is lit and named as a whole", () => {
  const rect = (y: number) => ({ x: 50, y, width: 100, height: 12 });
  const span = (pageIndex: number, y: number, text: string) => ({ page: pageIndex, firstWord: 0, lastWord: 0, rects: [rect(y)], text });
  const paragraph = (pageIndex: number, y: number, text: string) => ({ page: pageIndex, firstLine: 0, lastLine: 1, firstWord: 0, lastWord: 5, box: rect(y), rects: [rect(y), rect(y + 14)], text });
  const side = (paragraphs: ParagraphSide["paragraphs"], spans: ParagraphSide["spans"]): ParagraphSide => ({ paragraphs, text: paragraphs.map((each) => each.text).join("\n"), spans });
  const nothing = side([], []);
  const changes: ParagraphChange[] = [
    { kind: "changed", before: side([paragraph(0, 100, "Raised accuracy by checking rules")], [span(0, 100, "Raised"), span(0, 114, "by checking")]), after: side([paragraph(0, 100, "Reached accuracy with typed rules")], [span(0, 100, "Reached"), span(1, 60, "with typed")]) },
    { kind: "changed", before: side([paragraph(0, 200, "Practices: pairing")], []), after: side([paragraph(0, 200, "Practices: pairing, reviews")], [span(0, 200, "reviews")]) },
    { kind: "moved", before: side([paragraph(0, 300, "Messaging: Kafka")], []), after: side([paragraph(1, 80, "Messaging: Kafka")], []) },
    { kind: "removed", before: side([paragraph(0, 400, "Wrote the runbook")], [span(0, 400, "Wrote the runbook")]), after: nothing },
  ];

  const before = paragraphMarks(changes, "before");
  const after = paragraphMarks(changes, "after");
  assert.deepEqual(
    before.map((mark) => [mark.id, mark.page, mark.tone, mark.rects.length]),
    [
      ["paragraph-0-0", 0, "removed", 2],
      ["paragraph-1-0", 0, "place", 2],
      ["paragraph-2-0", 0, "moved", 2],
      ["paragraph-3-0", 0, "removed", 1],
    ],
    "words that differ on one page are one mark; a side where none differ marks the paragraph's own place",
  );
  assert.deepEqual(
    after.map((mark) => [mark.id, mark.page, mark.tone, mark.rects.length]),
    [
      ["paragraph-0-0", 0, "added", 1],
      ["paragraph-0-1", 1, "added", 1],
      ["paragraph-1-0", 0, "added", 1],
      ["paragraph-2-1", 1, "moved", 2],
    ],
    "a change that runs onto a second page has a mark there, and a side with nothing has none",
  );

  assert.deepEqual(paragraphMarkIds(changes, 0, "after"), ["paragraph-0-0", "paragraph-0-1"], "every mark of a change, to light it whole");
  assert.deepEqual(paragraphMarkIds(changes, 3, "after"), []);
  assert.deepEqual(paragraphMarkIds(changes, 9, "before"), []);
  assert.equal(paragraphChangeOf(["hover", "paragraph-2-1"]), 2);
  assert.equal(paragraphChangeOf(["hover"]), null);

  const [reworded, , moved, removed] = changes;
  assert.ok(reworded && moved && removed);
  assert.equal(paragraphNote(reworded, "after"), "Was: Raised accuracy by checking rules");
  assert.equal(paragraphNote(reworded, "before"), "Now: Reached accuracy with typed rules");
  assert.equal(paragraphNote(moved, "before"), "Moved from here");
  assert.equal(paragraphNote(moved, "after"), "Moved here");
  assert.equal(paragraphNote(removed, "before"), "Removed");
});

/** NOTE: a stand-in for a viewer: it keeps a zoom and a place, tells its watchers of each change as a viewer does, and notes what it was told to do. */
function fakeViewer() {
  const watchers = new Set<(move: { zoom: number; x: number; y: number; byReader: boolean }) => void>();
  const viewer = {
    zoom: 1,
    place: { x: 0, y: 0 },
    told: [] as string[],
    zoomTo(zoom: number) {
      viewer.told.push(`zoom ${zoom}`);
      viewer.zoom = zoom;
      for (const watcher of watchers) watcher({ zoom, x: 0, y: 0, byReader: true });
    },
    moveBy(x: number, y: number) {
      viewer.told.push(`move ${x},${y}`);
      viewer.place = { x: viewer.place.x + x, y: viewer.place.y + y };
      for (const watcher of watchers) watcher({ zoom: viewer.zoom, x, y, byReader: false });
    },
    watchView(watcher: (move: { zoom: number; x: number; y: number; byReader: boolean }) => void) {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
    /** NOTE: what a reader does with the wheel, the scroll bar or two fingers. */
    readerScrolls(x: number, y: number) {
      viewer.place = { x: viewer.place.x + x, y: viewer.place.y + y };
      for (const watcher of watchers) watcher({ zoom: viewer.zoom, x, y, byReader: true });
    },
    readerZooms(zoom: number) {
      viewer.zoom = zoom;
      for (const watcher of watchers) watcher({ zoom, x: 0, y: 0, byReader: true });
    },
    /** NOTE: what a viewer does itself when a mark is brought into view. */
    glides(x: number, y: number) {
      viewer.place = { x: viewer.place.x + x, y: viewer.place.y + y };
      for (const watcher of watchers) watcher({ zoom: viewer.zoom, x, y, byReader: false });
    },
    watching: () => watchers.size,
  };
  return viewer;
}

test("linked viewers zoom together and move together, each keeping its own place", () => {
  const [before, after, third] = [fakeViewer(), fakeViewer(), fakeViewer()];
  after.place = { x: 0, y: 40 };
  const unlink = linkViewers([before, after, third]);

  before.readerScrolls(0, 120);
  assert.deepEqual([after.told, third.told, before.told], [["move 0,120"], ["move 0,120"], []], "a reader's scroll in one is the same distance in the others, and is not sent back");
  assert.deepEqual(after.place, { x: 0, y: 160 }, "the others keep the distance they were apart");

  after.readerZooms(2.5);
  assert.deepEqual([before.zoom, third.zoom], [2.5, 2.5]);
  assert.deepEqual(after.told, ["move 0,120"], "the one that zoomed is not told to zoom again by the others following it");
  assert.deepEqual(before.told, ["zoom 2.5"]);

  before.glides(0, -300);
  assert.deepEqual(after.told, ["move 0,120"], "a viewer bringing its own mark into view takes nobody with it");

  unlink();
  assert.deepEqual([before.watching(), after.watching(), third.watching()], [0, 0, 0]);
  before.readerScrolls(0, 10);
  assert.deepEqual(after.told, ["move 0,120"], "once unlinked, each goes its own way");
});

test("viewers linked for zoom alone do not scroll together", () => {
  const [before, after] = [fakeViewer(), fakeViewer()];
  linkViewers([before, after], { scroll: false });
  before.readerScrolls(0, 120);
  before.readerZooms(3);
  assert.deepEqual(after.told, ["zoom 3"]);
});
