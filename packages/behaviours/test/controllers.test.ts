import assert from "node:assert/strict";
import { test } from "node:test";

import type { PageReading } from "pagemark-core";
import { openDocument, type PagemarkDocument, readingSource } from "pagemark-document";

import { Behaviour, BoxSelection, HiddenWords, LineHover, ParagraphComparison, Search, WordComparison, WordSelection } from "../src/index.ts";
import { middleOf, page } from "./pages.ts";

const later = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

/** NOTE: a document over made-up pages, opened, with the words of its first run here. */
async function opened(pages: PageReading[], batch = 10): Promise<PagemarkDocument> {
  const document = openDocument(readingSource({ id: "doc", name: "doc.pdf", kind: "pdf", status: "ready", pageCount: pages.length, pagesRead: pages.length, pages }), { batch });
  await document.opened;
  await later(0);
  return document;
}

const FIVE = [page(0, ["The hourly rate applies", "from the first day"]), page(1, ["Nothing here"]), page(2, ["Nor here"]), page(3, ["An hourly rate again"]), page(4, ["The last hourly rate"])];

test("a search looks in the words that have arrived, says it is not done, and ends with the whole document", async () => {
  const document = await opened(FIVE, 2);
  const search = new Search(document);
  const seen: Array<[number, boolean]> = [];
  search.subscribe(() => seen.push([search.get().matches.length, search.get().isPartial]));

  assert.deepEqual([search.get().matches.length, search.get().focused, search.get().isPartial], [0, -1, false], "with no quote there is nothing to find or to wait for");
  search.set("hourly rate");
  assert.deepEqual([search.get().matches.length, search.get().isPartial], [1, true], "what is found so far is shown at once, and said to be part of it");
  assert.equal(document.get().pagesLoaded, 2);

  await later();
  assert.deepEqual([search.get().matches.map((match) => match.page), search.get().isPartial], [[0, 3, 4], false], "searching fetched the pages it had to look in");
  assert.deepEqual(seen.at(-1), [3, false]);
  assert.equal(search.get().marks.length, 3);
  assert.deepEqual(search.get().focusedMarkIds, ["match-0"]);
  document.close();
});

test("stepping through a search goes round, and a new quote starts at its first place", async () => {
  const document = await opened(FIVE);
  const search = new Search(document);
  search.set("hourly rate");
  await later();
  assert.equal(search.get().focused, 0);
  search.next();
  search.next();
  assert.equal(search.get().focused, 2);
  search.next();
  assert.equal(search.get().focused, 0, "after the last comes the first");
  search.previous();
  assert.deepEqual([search.get().focused, search.get().focusedMarkIds], [2, ["match-2"]]);
  search.focus(1);
  assert.equal(search.get().focused, 1);

  const before = search.get();
  search.set("hourly rate");
  assert.equal(search.get(), before, "the same quote again changes nothing, and tells nobody");
  search.set("first day");
  assert.deepEqual([search.get().matches.length, search.get().focused], [1, 0]);
  const { next } = search;
  next();
  assert.equal(search.get().focused, 0, "a command works when handed on by itself");
  document.close();
});

test("stepping onto a match that runs over a page break puts both its parts in focus", async () => {
  const document = await opened([page(0, ["alpha beta", "gamma alpha"]), page(1, ["beta delta"])]);
  const search = new Search(document);
  search.set("alpha beta");
  assert.deepEqual([search.get().matches.map((match) => match.continued?.page ?? null), search.get().focusedMarkIds], [[null, 1], ["match-0"]]);
  search.next();
  assert.deepEqual(search.get().focusedMarkIds, ["match-1", "match-1-next"]);
  search.previous();
  assert.deepEqual(search.get().focusedMarkIds, ["match-0"]);
  document.close();
});

test("a search says what a quote would find, and changes nothing until it is given the quote", async () => {
  const document = await opened(FIVE);
  const search = new Search(document);
  let told = 0;
  search.subscribe(() => told++);

  const foretold = search.stateFor("hourly rate");
  assert.deepEqual([foretold.quote, foretold.matches.length, foretold.focused], ["hourly rate", 3, 0]);
  assert.deepEqual([search.get().quote, told], ["", 0], "asking changed nothing and told nobody");
  assert.equal(search.stateFor("hourly rate"), foretold, "asked again it is the same state, so a screen that draws it does not draw twice");

  search.set("hourly rate");
  assert.equal(search.get(), foretold, "given the quote, the search takes the state it foretold");
  assert.equal(told, 1);
  search.next();
  assert.equal(search.stateFor("hourly rate"), search.get(), "for the quote it has, it says its own state");
  assert.equal(search.stateFor("hourly rate").focused, 1);
  document.close();
});

test("what a search would find follows the words as they arrive", async () => {
  const document = await opened(FIVE, 2);
  const search = new Search(document);
  const early = search.stateFor("hourly rate");
  assert.deepEqual([early.matches.length, early.isPartial], [1, true]);
  await document.whole();
  const whole = search.stateFor("hourly rate");
  assert.deepEqual([whole.matches.length, whole.isPartial], [3, false]);
  document.close();
});

test("a search with no quote tells nobody as a document's words arrive", async () => {
  const document = await opened(FIVE, 2);
  const search = new Search(document);
  let told = 0;
  search.subscribe(() => told++);
  const empty = search.get();
  await document.whole();
  assert.deepEqual([search.get() === empty, told], [true, 0]);
  document.close();
});

test("a behaviour that takes no inputs says its own state for any, and setting them changes nothing", async () => {
  const document = await opened(FIVE);
  const hover = new LineHover(document);
  let told = 0;
  hover.subscribe(() => told++);
  hover.onPointer({ page: 0, ...middleOf(FIVE[0] as PageReading, 1) });
  const state = hover.get();
  assert.equal(hover.stateFor(), state);
  hover.set();
  assert.deepEqual([hover.get() === state, told], [true, 1]);
  document.close();
});

test("with no document a behaviour has nothing, and takes every command", () => {
  const search = new Search(null);
  search.set("anything");
  search.next();
  assert.deepEqual([search.get().matches, search.get().focused, search.get().isPartial], [[], -1, false]);
  const hover = new LineHover(null);
  hover.onPointer({ page: 0, x: 60, y: 60 });
  assert.equal(hover.get().hovered, null);
});

/** NOTE: a behaviour that only counts the pages whose words are here, and fetches nothing, so a test sees what the base does alone. */
class PagesHere extends Behaviour<{ count: number }> {
  protected follow(): { count: number } {
    return { count: this.pages.filter((page) => page.words.length > 0).length };
  }
}

test("a behaviour follows its document while someone listens, and catches up when asked", async () => {
  const document = await opened(FIVE, 2);
  let watching = 0;
  /** NOTE: the same document, counting who is listening to it. */
  const counted = new Proxy(document, {
    get(target, key) {
      if (key !== "subscribe") return Reflect.get(target, key, target);
      return (listener: () => void) => {
        watching += 1;
        const stop = target.subscribe(listener);
        return () => {
          watching -= 1;
          stop();
        };
      };
    },
  });
  const here = new PagesHere(counted, { count: 0 });
  const first = here.get();
  assert.equal(watching, 0, "a behaviour nobody listens to does not listen to its document");
  assert.equal(first.count, 2, "it knows the pages that are here");
  assert.equal(here.get(), first, "what it knows keeps its identity until something changes");

  const told: number[] = [];
  const stop = here.subscribe(() => told.push(here.get().count));
  const stopSecond = here.subscribe(() => undefined);
  assert.equal(watching, 1, "however many listen to it, it listens to its document once");
  await document.page(4);
  assert.deepEqual(told, [3], "it says so when words arrive that change what it knows");
  stop();
  assert.equal(watching, 1, "while one still listens, so does it");
  stopSecond();
  assert.equal(watching, 0, "once nobody does, it lets its document go, so it never needs closing");
  await document.whole();
  assert.deepEqual(told, [3], "it tells nobody who stopped listening");
  assert.equal(here.get().count, 5, "and still has the latest when asked");
  document.close();
});

test("the line under the pointer is marked and described, and the same line again changes nothing", async () => {
  const pages = [page(0, ["Total due today", "Net thirty days"]), page(1, ["Total paid", "Thank you"], 81)];
  const document = await opened(pages);
  const hover = new LineHover(document);
  let told = 0;
  hover.subscribe(() => {
    told += 1;
  });
  hover.onPointer({ page: 1, ...middleOf(pages[1] as PageReading, 0) });
  assert.deepEqual(hover.get().hovered, { page: 1, line: 0 });
  assert.deepEqual(hover.get().marks.map((mark) => [mark.id, mark.page, mark.tone]), [["hover", 1, "hover"]]);
  assert.deepEqual([hover.get().line?.text, hover.get().line?.source, hover.get().line?.leastSure], ["Total paid", "ocr", 81]);
  hover.onPointer({ page: 1, ...middleOf(pages[1] as PageReading, 1) });
  assert.equal(told, 1, "another word of the same line is the same line");
  hover.onPointer(null);
  assert.deepEqual([hover.get().hovered, hover.get().marks, hover.get().line], [null, [], null]);
  document.close();
});

test("a drag across words selects them in reading order, whichever way it went, until it is cleared", async () => {
  const pages = [page(0, ["Total due today", "Net thirty days"])];
  const document = await opened(pages);
  const selection = new WordSelection(document);
  const [from, to] = [middleOf(pages[0] as PageReading, 4), middleOf(pages[0] as PageReading, 1)];
  selection.onDrag({ phase: "move", page: 0, from, to });
  assert.deepEqual(selection.get().range, { page: 0, first: 1, last: 4 });
  assert.equal(selection.get().text, "due today\nNet thirty");
  assert.deepEqual(selection.get().marks.map((mark) => [mark.id, mark.tone, mark.rects.length]), [["selection", "selection", 2]]);
  selection.clear();
  assert.deepEqual([selection.get().range, selection.get().text, selection.get().marks], [null, "", []]);
  document.close();
});

test("a dragged box reads the words inside it, and is final once the drag ends", async () => {
  const pages = [page(0, ["Total due today", "Net thirty days"])];
  const document = await opened(pages);
  const box = new BoxSelection(document);
  const corner = (word: number, dx: number, dy: number) => {
    const middle = middleOf(pages[0] as PageReading, word);
    return { x: middle.x + dx, y: middle.y + dy };
  };
  box.onDrag({ phase: "move", page: 0, from: corner(0, -30, -10), to: corner(1, 30, 10) });
  assert.deepEqual([box.get().region?.isFinal, box.get().read?.text, box.get().read?.wordCount], [false, "Total due", 2]);
  box.onDrag({ phase: "end", page: 0, from: corner(0, -30, -10), to: corner(4, 30, 10) });
  assert.deepEqual([box.get().region?.isFinal, box.get().read?.wordCount], [true, 4]);
  assert.deepEqual(box.get().marks.map((mark) => mark.id), ["region", "region-words"]);
  box.clear();
  assert.deepEqual([box.get().region, box.get().read, box.get().marks], [null, null, []]);
  document.close();
});

test("words a reader cannot see are gathered from every page, which listening fetches once the screen is idle", async () => {
  const hide = (reading: PageReading, ...words: number[]): PageReading => ({ ...reading, hiddenWords: words.length, words: reading.words.map((word, order) => (words.includes(order) ? { ...word, hidden: "unseen" } : word)) });
  const pages = [page(0, ["All seen"]), page(1, ["Seen too"]), hide(page(2, ["tiny print here"]), 0)];
  const document = await opened(pages, 1);
  const hidden = new HiddenWords(document);
  assert.deepEqual([hidden.get().count, document.get().pagesLoaded], [0, 1], "asking for its state fetched nothing");
  hidden.subscribe(() => undefined);
  await later();
  assert.deepEqual([hidden.get().count, document.get().pagesLoaded], [0, 1], "listening fetches nothing while the first pictures are drawn");
  document.whenIdle();
  await later();
  assert.deepEqual([hidden.get().count, document.get().pagesLoaded], [1, 3], "once the screen is idle it fetched every page, and the hidden word on the last");
  document.close();
});

test("words a reader cannot see are gathered from every page as its words arrive", async () => {
  const hide = (reading: PageReading, ...words: number[]): PageReading => ({ ...reading, hiddenWords: words.length, words: reading.words.map((word, order) => (words.includes(order) ? { ...word, hidden: "unseen" } : word)) });
  const pages = [hide(page(0, ["Seen words and unseen ones"]), 3, 4), page(1, ["All seen"]), hide(page(2, ["tiny print here"]), 0)];
  const document = await opened(pages, 2);
  const hidden = new HiddenWords(document);
  assert.deepEqual([hidden.get().runs.length, hidden.get().count], [1, 2], "from the pages that are here");
  await document.whole();
  assert.deepEqual([hidden.get().runs.map((run) => run.page), hidden.get().count], [[0, 2], 3]);
  assert.deepEqual(hidden.get().marks.map((mark) => [mark.id, mark.tone]), [["hidden-0", "hidden"], ["hidden-1", "hidden"]]);
  document.close();
});

const EARLIER = [page(0, ["Alpha beta gamma", "Delta epsilon"]), page(1, ["Second page stays"]), page(2, ["Third page old words"])];
const LATER = [page(0, ["Alpha beta gamma", "Delta zeta"]), page(1, ["Second page stays"]), page(2, ["Third page new words here"])];

test("a comparison waits for every word of both documents, and fetches them once someone listens", async () => {
  const [before, after] = [await opened(EARLIER, 1), await opened(LATER, 1)];
  const comparison = new WordComparison(before, after);
  assert.deepEqual([comparison.get().changes.length, comparison.get().isPartial], [0, true], "no difference is told while words are still to come");
  assert.deepEqual([before.get().pagesLoaded, after.get().pagesLoaded], [1, 1], "asking for its state fetched nothing");

  const seen: Array<[number, boolean]> = [];
  comparison.subscribe(() => seen.push([comparison.get().changes.length, comparison.get().isPartial]));
  await later();
  assert.deepEqual([before.get().pagesLoaded, after.get().pagesLoaded], [3, 3], "listening fetched the rest of both");
  assert.deepEqual(seen.at(-1), [2, false]);
  assert.ok(seen.every(([changes, isPartial]) => isPartial === (changes === 0)), "it never told of changes it could not yet be sure of");

  const state = comparison.get();
  assert.deepEqual(
    state.changes.map((change) => [change.kind, change.beforeText, change.afterText]),
    [
      ["changed", "epsilon", "zeta"],
      ["changed", "old words", "new words here"],
    ],
  );
  assert.deepEqual(
    [state.marksBefore.map((mark) => [mark.id, mark.page, mark.tone]), state.marksAfter.map((mark) => [mark.id, mark.page, mark.tone])],
    [
      [
        ["change-0-0", 0, "removed"],
        ["change-1-0", 2, "removed"],
      ],
      [
        ["change-0-0", 0, "added"],
        ["change-1-0", 2, "added"],
      ],
    ],
  );
  assert.equal(state.marksAfter[1]?.of.change, state.changes[1], "each mark carries its change");
  assert.deepEqual([state.focused, state.focusedBefore, state.focusedAfter], [0, ["change-0-0"], ["change-0-0"]], "the first change is the one in hand");
  before.close();
  after.close();
});

test("stepping through the changes goes round, and the change in hand is named on both sides", async () => {
  const [before, after] = [await opened(EARLIER), await opened(LATER)];
  const comparison = new WordComparison(before, after);
  let told = 0;
  comparison.subscribe(() => told++);
  assert.equal(comparison.get().changes.length, 2, "with every word already here there is nothing to wait for");

  comparison.next();
  assert.deepEqual([comparison.get().focused, comparison.get().focusedBefore, comparison.get().focusedAfter], [1, ["change-1-0"], ["change-1-0"]]);
  comparison.next();
  assert.equal(comparison.get().focused, 0, "after the last comes the first");
  comparison.previous();
  assert.equal(comparison.get().focused, 1);
  comparison.focus(9);
  assert.equal(comparison.get().focused, 1, "a change past the end is held at the last");
  const before4 = told;
  const same = comparison.get();
  comparison.focus(1);
  assert.deepEqual([comparison.get() === same, told], [true, before4], "the same change again changes nothing and tells nobody");
  const { changes, marksAfter } = comparison.get();
  comparison.focus(0);
  assert.deepEqual([comparison.get().changes === changes, comparison.get().marksAfter === marksAfter], [true, true], "taking another change in hand compares nothing again");
  before.close();
  after.close();
});

test("changes are told by paragraph by the comparison made for it", async () => {
  const [before, after] = [await opened(EARLIER), await opened(LATER)];
  const comparison = new ParagraphComparison(before, after);
  const state = comparison.get();
  assert.deepEqual(
    state.changes.map((change) => [change.kind, change.before.text, change.after.text]),
    [
      ["changed", "Alpha beta gamma Delta epsilon", "Alpha beta gamma Delta zeta"],
      ["changed", "Third page old words", "Third page new words here"],
    ],
  );
  assert.deepEqual(
    state.marksAfter.map((mark) => [mark.id, mark.of.kind, mark.of.order, mark.of.side]),
    [
      ["paragraph-0-0", "paragraph", 0, "after"],
      ["paragraph-1-2", "paragraph", 1, "after"],
    ],
  );
  comparison.next();
  assert.deepEqual([comparison.get().focusedBefore, comparison.get().focusedAfter], [["paragraph-1-2"], ["paragraph-1-2"]]);
  before.close();
  after.close();
});

test("a comparison waits for whichever version is still arriving, the earlier or the later", async () => {
  for (const [earlierBatch, laterBatch] of [
    [10, 1],
    [1, 10],
  ] as const) {
    const [before, after] = [await opened(EARLIER, earlierBatch), await opened(LATER, laterBatch)];
    assert.deepEqual([before.isComplete, after.isComplete], [earlierBatch === 10, laterBatch === 10]);
    const state = new WordComparison(before, after).get();
    assert.deepEqual([state.changes, state.isPartial], [[], true], "a page still to come is not told as a page taken out");
    before.close();
    after.close();
  }
});

test("a change that only one version has is named on that side alone", async () => {
  const [before, after] = [await opened([page(0, ["Kept line"])]), await opened([page(0, ["Kept line", "Added line"])])];
  const state = new WordComparison(before, after).get();
  assert.deepEqual([state.changes.map((change) => change.kind), state.marksBefore, state.focusedBefore, state.focusedAfter], [["added"], [], [], ["change-0-0"]]);
  before.close();
  after.close();
});

test("with a version missing, a comparison has nothing, waits for nothing, and takes every command", async () => {
  const only = await opened(LATER, 1);
  for (const comparison of [new WordComparison(null, only), new ParagraphComparison(only, null), new WordComparison(null, null)]) {
    comparison.subscribe(() => undefined);
    comparison.next();
    comparison.previous();
    comparison.focus(3);
    assert.deepEqual([comparison.get().changes, comparison.get().marksBefore, comparison.get().focused, comparison.get().focusedAfter, comparison.get().isPartial], [[], [], -1, [], false]);
  }
  await later();
  assert.equal(only.get().pagesLoaded, 1, "a comparison that cannot be made fetches nothing");
  only.close();
});

test("two versions that read the same have no change, and say so once every word is here", async () => {
  const [before, after] = [await opened(LATER, 1), await opened(LATER, 1)];
  const comparison = new WordComparison(before, after);
  comparison.subscribe(() => undefined);
  assert.equal(comparison.get().isPartial, true);
  await later();
  assert.deepEqual([comparison.get().changes, comparison.get().focused, comparison.get().isPartial], [[], -1, false]);
  before.close();
  after.close();
});
