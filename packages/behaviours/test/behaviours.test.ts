import assert from "node:assert/strict";
import { test } from "node:test";

import type { Change, ParagraphChange, ParagraphSide } from "pagemark-core";

import { changeNote, comparisonMarks, hiddenReason, linkViewers, locateQuotes, markIds, markOfKind, matchMarks, paragraphMarks, paragraphNote, quoteMarks } from "../src/index.ts";
import { hiddenMarks } from "../src/hidden.ts";
import { describeLine, hoverMarks, hoveredLine } from "../src/hover.ts";
import { regionFromDrag, regionMarks, regionReading } from "../src/region.ts";
import { quoteSearch, stepFocus } from "../src/search.ts";
import { selectionFromDrag, selectionMarks, selectionText } from "../src/selection.ts";

import { LINE_GAP, LINE_HEIGHT, MARGIN, middleOf, page, WORD_GAP, WORD_WIDTH } from "./pages.ts";

const PAGES = [page(0, ["Total due today", "Net thirty days"]), page(1, ["Total paid", "Thank you"], 81)];


test("a search marks every place and keeps the focus inside what was found", () => {
  const found = quoteSearch(PAGES, "total", 0);
  assert.equal(found.matches.length, 2);
  assert.deepEqual(
    found.marks.map((mark) => [mark.id, mark.page]),
    [
      ["match-0", 0],
      ["match-1", 1],
    ],
  );
  assert.deepEqual(
    found.marks.map((mark) => [mark.of.kind, mark.of.order, mark.of.match === found.matches[mark.of.order]]),
    [
      ["match", 0, true],
      ["match", 1, true],
    ],
    "each mark carries the match it stands for",
  );
  assert.deepEqual(found.focusedMarkIds, ["match-0"]);

  assert.equal(quoteSearch(PAGES, "total", 9).focused, 1, "a focus past the end is held at the last match");
  const nothing = quoteSearch(PAGES, "absent", 3);
  assert.equal(nothing.focused, -1);
  assert.deepEqual(nothing.focusedMarkIds, []);

  const overBreak = quoteSearch(PAGES, "thirty days total paid", 0);
  assert.deepEqual([overBreak.matches.length, overBreak.matches[0]?.continued?.page], [1, 1], "the quote runs from the first page onto the second");
  assert.deepEqual(overBreak.focusedMarkIds, ["match-0", "match-0-next"], "a match over a page break is in focus on both pages");

  assert.equal(stepFocus(1, 1, 2), 0, "stepping past the last goes to the first");
  assert.equal(stepFocus(0, -1, 2), 1, "stepping before the first goes to the last");
  assert.equal(stepFocus(0, 1, 0), 0);
});

test("a match that runs over a page break is marked on both pages, and either mark leads back to it", () => {
  const rects = [{ x: 50, y: 50, width: 90, height: 12 }];
  const overBreak = { page: 0, firstWord: 4, lastWord: 5, rects, continued: { page: 1, firstWord: 0, lastWord: 1, rects } };
  const onePage = { page: 1, firstWord: 6, lastWord: 7, rects };
  const matches = [overBreak, onePage];
  const marks = matchMarks(matches, "match", "quote");
  assert.deepEqual(
    marks.map(({ id, page: on, tone }) => [id, on, tone]),
    [
      ["match-0", 0, "quote"],
      ["match-0-next", 1, "quote"],
      ["match-1", 1, "quote"],
    ],
  );
  assert.deepEqual(
    marks.map((mark) => [mark.of.kind, mark.of.group, mark.of.order, mark.of.match === matches[mark.of.order]]),
    [
      ["match", "match", 0, true],
      ["match", "match", 0, true],
      ["match", "match", 1, true],
    ],
    "both marks of a match over a page break carry that match",
  );

  const hover = { id: "hover", page: 1, rects };
  const [, onNextPage] = marks;
  assert.ok(onNextPage);
  assert.equal(markOfKind([hover, onNextPage], "match")?.of.match, overBreak, "a press on the part on the next page leads back to the match");
  assert.equal(markOfKind([hover], "match"), null, "a mark that stands for nothing is passed over");
  assert.equal(markOfKind(marks, "hidden"), null, "a mark of one kind is not taken for another");
  assert.equal(markOfKind([{ ...hover, of: "a note of the application's own" }, { ...hover, of: { kind: 7 } }, { ...hover, of: null }], "match"), null, "nor is an application's own");
  assert.deepEqual(markIds(marks, 0), ["match-0", "match-0-next"], "every mark of one match, to light it whole");
  assert.deepEqual(markIds(marks, 5), []);
});

test("the marks of a list of quotes say which quote each is, and which of its places", () => {
  const located = locateQuotes(PAGES, "total\nabsent\nthank you");
  const marks = quoteMarks(located);
  assert.deepEqual(
    marks.map((mark) => [mark.id, mark.page, mark.tone, mark.of.quote, mark.of.order, mark.of.text]),
    [
      ["quote-0-0", 0, "quote", 0, 0, "total"],
      ["quote-0-1", 1, "quote", 0, 1, "total"],
      ["quote-2-0", 1, "quote", 2, 0, "thank you"],
    ],
    "a quote found nowhere has no mark, and the others keep their place in the list",
  );
  assert.equal(markOfKind(marks, "quote")?.of.match, located[0]?.matches[0]);
  assert.equal(quoteMarks(located, "found")[0]?.tone, "found");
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
    { id: "hidden-0", page: 0, rects, tone: "hidden", label: 'Hidden words "Total due": nothing shows where it sits', of: { kind: "hidden", order: 0, run: runs[0] } },
    { id: "hidden-1", page: 1, rects, tone: "hidden", label: 'Hidden words "you": too small to read', of: { kind: "hidden", order: 1, run: runs[1] } },
  ]);
  assert.equal(markOfKind(hiddenMarks(runs).slice(1), "hidden")?.of.run, runs[1]);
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
  const after = comparisonMarks(changes, "after");
  assert.deepEqual(after.map((mark) => mark.label), ["Change 1 of 2. Was: old", undefined, "Change 2 of 2. Added"], "a change of several pieces is named once, on its first");
  assert.deepEqual(
    comparisonMarks(changes, "before").map((mark) => [mark.id, mark.tone, mark.of.side]),
    [["change-0-0", "removed", "before"]],
  );
  assert.deepEqual(
    after.map((mark) => [mark.id, mark.of.order, mark.of.span, mark.of.side, mark.of.change === changes[mark.of.order]]),
    [
      ["change-0-0", 0, 0, "after", true],
      ["change-0-1", 0, 1, "after", true],
      ["change-1-0", 1, 0, "after", true],
    ],
    "each mark carries its change, and which of the change's runs it is",
  );
  const [, , ofAdded] = after;
  assert.ok(ofAdded);
  assert.equal(markOfKind([{ id: "hover", page: 0, rects: [] }, ofAdded], "change")?.of.change, changes[1]);
  assert.equal(markOfKind([{ id: "hover", page: 0, rects: [] }], "change"), null);
  assert.deepEqual(markIds(after, 0), ["change-0-0", "change-0-1"]);

  const [changed, added] = changes;
  assert.ok(changed && added);
  assert.equal(changeNote(changed, "before"), "Now: new words");
  assert.equal(changeNote(changed, "after"), "Was: old");
  assert.equal(changeNote(added, "after"), "Added");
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
  assert.match(before[0]?.label ?? "", new RegExp(`^Change 1 of ${changes.length}\\. `), "a paragraph change says which change it is, and what became of it");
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

  assert.deepEqual(markIds(after, 0), ["paragraph-0-0", "paragraph-0-1"], "every mark of a change, to light it whole");
  assert.deepEqual(markIds(after, 3), []);
  assert.deepEqual(markIds(before, 9), []);
  const [, , , ofMoved] = after;
  assert.ok(ofMoved);
  const pressed = markOfKind([{ id: "hover", page: 1, rects: [] }, ofMoved], "paragraph");
  assert.deepEqual([pressed?.of.order, pressed?.of.side, pressed?.of.change === changes[2]], [2, "after", true], "a mark leads back to its change with no id read");
  assert.equal(markOfKind([{ id: "hover", page: 1, rects: [] }], "paragraph"), null);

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
    on(event: "view", watcher: (move: { zoom: number; x: number; y: number; byReader: boolean }) => void) {
      assert.equal(event, "view");
      watchers.add(watcher);
      return () => {
        watchers.delete(watcher);
      };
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

test("a mark a reader can reach by keyboard says what it is, and a match over a page break is one stop", () => {
  const rects = [{ x: 50, y: 50, width: 90, height: 12 }];
  const overBreak = { page: 0, firstWord: 4, lastWord: 5, rects, continued: { page: 1, firstWord: 0, lastWord: 1, rects } };
  const onePage = { page: 1, firstWord: 6, lastWord: 7, rects };
  assert.deepEqual(matchMarks([overBreak, onePage], "match").map((mark) => mark.label), ["Match 1 of 2", undefined, "Match 2 of 2"]);
  const located = [{ quote: "Total due", matches: [onePage, overBreak] }];
  assert.deepEqual(quoteMarks(located).map((mark) => mark.label), ['Quote "Total due", place 1 of 2', 'Quote "Total due", place 2 of 2', undefined]);
});
