import assert from "node:assert/strict";
import { test, vi } from "vitest";

import { BoxSelection, LineHover, ParagraphComparison, Search, WordComparison, WordSelection } from "pagemark-behaviours";
import type { PageReading } from "pagemark-core";
import { openDocument, type PagemarkDocument, readingSource } from "pagemark-document";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

import { useBoxSelection, useComparison, useHiddenWords, useLineHover, useParagraphComparison, useSearch, useViewerControls, useWordSelection } from "../src/hooks.ts";

/**
 * NOTE: every behaviour the hooks make, so a test can hold a hook's commands to be its behaviour's own. Each class is
 * the real one, which also keeps what it makes.
 */
const made = vi.hoisted((): object[] => []);
vi.mock("pagemark-behaviours", async (original) => {
  const behaviours = await original<typeof import("pagemark-behaviours")>();
  // CONSTRAINT: TypeScript lets a class extend a class it is handed only through a constructor of `any[]`.
  const kept = <Made extends new (...args: any[]) => object>(Type: Made) =>
    class extends Type {
      constructor(...args: any[]) {
        super(...args);
        made.push(this);
      }
    };
  return {
    ...behaviours,
    Search: kept(behaviours.Search),
    LineHover: kept(behaviours.LineHover),
    WordSelection: kept(behaviours.WordSelection),
    BoxSelection: kept(behaviours.BoxSelection),
    WordComparison: kept(behaviours.WordComparison),
    ParagraphComparison: kept(behaviours.ParagraphComparison),
  };
});

function lastMade<T>(Type: abstract new (...args: never[]) => T): T {
  const behaviour = made.at(-1);
  assert.ok(behaviour instanceof Type, `the hook made a ${Type.name}`);
  return behaviour;
}

/** NOTE: a page of one line, its words laid side by side. */
function page(index: number, line: string, hidden: ReadonlyArray<number> = []): PageReading {
  const texts = line.split(" ");
  let at = 0;
  const words = texts.map((text, order) => {
    const start = at;
    at += text.length + 1;
    return { text, box: { x: 50 + order * 50, y: 50, width: 40, height: 12 }, line: 0, start, end: start + text.length, ...(hidden.includes(order) ? { hidden: "unseen" as const } : {}) };
  });
  return { index, width: 600, height: 800, source: "layer", text: line, words, lines: [{ box: { x: 50, y: 50, width: texts.length * 50 - 10, height: 12 }, firstWord: 0, lastWord: words.length - 1 }], hiddenWords: hidden.length };
}

async function opened(pages: PageReading[]): Promise<PagemarkDocument> {
  const document = openDocument(readingSource({ id: "doc", name: "doc.pdf", kind: "pdf", status: "ready", pageCount: pages.length, pagesRead: pages.length, pages }));
  await document.whole();
  return document;
}

/**
 * NOTE: what a hook gives in one render with nothing after it. A server renders once and runs no effect, so this is
 * what a screen would show before a hook could set anything late.
 */
function firstRender<T>(use: () => T): T {
  const seen: T[] = [];
  renderToString(
    createElement(() => {
      seen.push(use());
      return null;
    }),
  );
  assert.equal(seen.length, 1);
  return seen[0] as T;
}

const PAGES = [page(0, "The hourly rate applies"), page(1, "Nothing here"), page(2, "An hourly rate again and unseen", [5])];

test("a search has what its quote finds in the very render that gives it the quote", async () => {
  const document = await opened(PAGES);
  const search = firstRender(() => useSearch(document, "hourly rate"));
  assert.deepEqual([search.quote, search.matches.map((match) => match.page), search.focused, search.focusedMarkIds, search.isPartial], ["hourly rate", [0, 2], 0, ["match-0"], false]);
  assert.equal(search.marks.length, 2);
  const behaviour = lastMade(Search);
  assert.deepEqual([search.next, search.previous, search.focus], [behaviour.next, behaviour.previous, behaviour.focus]);
  document.close();
});

test("each behaviour's hook gives its state and its behaviour's own commands as one object", async () => {
  const document = await opened(PAGES);
  const hover = firstRender(() => useLineHover(document));
  assert.deepEqual([hover.line, hover.marks, hover.onPointer], [null, [], lastMade(LineHover).onPointer]);
  const words = firstRender(() => useWordSelection(document));
  const selection = lastMade(WordSelection);
  assert.deepEqual([words.range, words.text, words.marks, words.onDrag, words.clear], [null, "", [], selection.onDrag, selection.clear]);
  const box = firstRender(() => useBoxSelection(document));
  const region = lastMade(BoxSelection);
  assert.deepEqual([box.region, box.read, box.marks, box.onDrag, box.clear], [null, null, [], region.onDrag, region.clear]);
  const hidden = firstRender(() => useHiddenWords(document));
  assert.deepEqual([hidden.count, hidden.runs.map((run) => run.page), hidden.marks.length], [1, [2], 1]);
  document.close();
});

test("with no document every hook has nothing, and its commands can still be called", () => {
  const search = firstRender(() => useSearch(null, "hourly rate"));
  assert.deepEqual([search.matches, search.focused, search.isPartial], [[], -1, false]);
  search.next();
  const hover = firstRender(() => useLineHover(null));
  hover.onPointer({ page: 0, x: 60, y: 55 });
  assert.equal(hover.line, null);
  firstRender(() => useWordSelection(null)).clear();
  firstRender(() => useBoxSelection(null)).clear();
  assert.equal(firstRender(() => useHiddenWords(null)).count, 0);
});

test("a comparison's hooks give the changes, the marks of each side, the change in hand and its commands", async () => {
  const before = await opened([page(0, "The hourly rate applies"), page(1, "Nothing here")]);
  const after = await opened([page(0, "The daily rate applies"), page(1, "Nothing here")]);
  const words = firstRender(() => useComparison(before, after));
  assert.deepEqual([words.changes.map((change) => [change.beforeText, change.afterText]), words.isPartial, words.focused, words.focusedAfter], [[["hourly", "daily"]], false, 0, ["change-0-0"]]);
  const byWords = lastMade(WordComparison);
  assert.deepEqual([words.next, words.previous, words.focus], [byWords.next, byWords.previous, byWords.focus]);
  const paragraphs = firstRender(() => useParagraphComparison(before, after));
  assert.deepEqual([paragraphs.changes.length, paragraphs.marksBefore[0]?.of.kind, paragraphs.focusedBefore], [1, "paragraph", ["paragraph-0-0"]]);
  const byParagraphs = lastMade(ParagraphComparison);
  assert.deepEqual([paragraphs.next, paragraphs.previous, paragraphs.focus], [byParagraphs.next, byParagraphs.previous, byParagraphs.focus]);
  assert.deepEqual(firstRender(() => useParagraphComparison(null, after)).changes, []);
  before.close();
  after.close();
});

test("a viewer's controls give its state and its commands as one object, and each command reaches the viewer", () => {
  const calls: string[] = [];
  const viewer = {
    zoom: 2,
    minZoom: 0.15,
    maxZoom: 2,
    fit: "page" as const,
    rotation: 90 as const,
    spread: "double" as const,
    pageInView: 2,
    pageCount: 5,
    on: () => () => undefined,
    zoomIn: () => void calls.push("in"),
    zoomOut: () => void calls.push("out"),
    zoomTo: (zoom: number) => void calls.push(`to ${zoom}`),
    fitWidth: () => void calls.push("width"),
    fitPage: () => void calls.push("page"),
    rotateLeft: () => void calls.push("left"),
    rotateRight: () => void calls.push("right"),
    setSpread: (spread: string) => void calls.push(`spread ${spread}`),
    goToPage: (page: number) => void calls.push(`go ${page}`),
  };
  const controls = firstRender(() => useViewerControls(viewer));
  assert.deepEqual([controls.zoom, controls.fit, controls.rotation, controls.spread, controls.page, controls.pageCount], [2, "page", 90, "double", 2, 5]);
  assert.deepEqual([controls.canZoomIn, controls.canZoomOut], [false, true], "a viewer as far in as it goes can only zoom out");
  controls.zoomIn();
  controls.zoomOut();
  controls.zoomTo(3);
  controls.fitWidth();
  controls.fitPage();
  controls.rotateLeft();
  controls.rotateRight();
  controls.setSpread("single");
  controls.goToPage(4);
  assert.deepEqual(calls, ["in", "out", "to 3", "width", "page", "left", "right", "spread single", "go 4"]);
});

test("with no viewer the controls are at rest, and their commands can still be called", () => {
  const controls = firstRender(() => useViewerControls(null));
  assert.deepEqual([controls.zoom, controls.fit, controls.rotation, controls.spread, controls.page, controls.pageCount], [1, null, 0, "single", 0, 0]);
  assert.deepEqual([controls.canZoomIn, controls.canZoomOut], [false, false], "with nothing to zoom, neither way is open");
  controls.rotateRight();
  controls.setSpread("double");
  controls.zoomIn();
  controls.fitPage();
  controls.goToPage(2);
});
