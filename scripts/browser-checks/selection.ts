import assert from "node:assert/strict";

import { findQuote, type Reading, wordRangeText } from "../../packages/core/src/index.ts";
import { BEHAVIOURS_SOURCE, boxOf, boxesOf, check, copiedText, DOCUMENT_SOURCE, drag, ids, onScreen, open, openBlank, panel, panelWith, placeOnScreen, reading, selectedText, squash, VIEWER_SOURCE, VIEWER_STYLES, waitForCount } from "./harness.ts";

/** NOTE: the element holding one word of a page's selectable text, named by its line and its place on that line. */
const wordNode = (pageIndex: number, line: number, word: number) => `.pm-page[data-page="${pageIndex}"] .pm-word[data-line="${line}"][data-word="${word}"]`;

check("a reader selects text as on any web page, and copies exactly those words", async (page) => {
  const id = await open(page, "agreement-digital.pdf");
  const read = await reading(id);
  const first = read.pages[0];
  const startIndex = (first?.lines[1]?.firstWord ?? 0) + 3;
  const endIndex = (first?.lines[4]?.firstWord ?? 0) + 1;
  const start = first?.words[startIndex];
  const end = first?.words[endIndex];
  assert.ok(first && start && end);
  await page.waitForSelector(".pm-word");
  const a = await onScreen(page, 0, first.width, start.box);
  const b = await onScreen(page, 0, first.width, end.box);
  const along = first.words[startIndex + 3];
  assert.ok(along && along.line === start.line, "the fourth word on is on the same line");
  const c = await onScreen(page, 0, first.width, along.box);
  await drag(page, { x: a.x + 0.5, y: a.y + a.height / 2 }, { x: c.x + c.width - 0.5, y: c.y + c.height / 2 });
  assert.equal(squash(await selectedText(page)), squash(wordRangeText(first, startIndex, startIndex + 3)), "a drag along one line selects the words it passes");
  await drag(page, { x: a.x + 0.5, y: a.y + a.height / 2 }, { x: b.x + b.width - 0.5, y: b.y + b.height / 2 });
  const wanted = wordRangeText(first, startIndex, endIndex);
  assert.equal(squash(await selectedText(page)), squash(wanted), "the browser's own selection runs from the first word to the last");
  assert.equal(await copiedText(page), wanted, "the copy has the words, with a line break where the page has one");

  const margin = await boxOf(page.locator('.pm-page[data-page="0"]'));
  await page.mouse.click(margin.x + 12, margin.y + 12);
  assert.equal(await selectedText(page), "", "a press beside the text puts the selection down");

  await page.mouse.move(a.x + 0.5, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(margin.x + margin.width - 6, b.y + b.height / 2, { steps: 12 });
  const held = squash(await selectedText(page));
  await page.mouse.up();
  const upTo = squash(wordRangeText(first, startIndex, first.lines[4]?.lastWord ?? endIndex));
  assert.ok(held.length > 0 && upTo.startsWith(held), `dragged out into the margin, the selection stops at the words it passed: ${held.slice(-50)}`);
});

check("the words a reader selects on a scan are shown beside the page, copied by its button, and put down by Escape", async (page) => {
  const id = await open(page, "agreement-scan.pdf");
  const read = await reading(id);
  const first = read.pages[0];
  const startIndex = first?.lines[3]?.firstWord ?? 0;
  const endIndex = (first?.lines[4]?.firstWord ?? 0) + 3;
  const start = first?.words[startIndex];
  const end = first?.words[endIndex];
  assert.ok(first && start && end);
  await page.waitForSelector(".pm-word");
  assert.ok((await panelWith(page, "Selection", "Select words on the page")).includes("Select words on the page"), "with nothing selected, the panel says how to select");
  const a = await onScreen(page, 0, first.width, start.box);
  const b = await onScreen(page, 0, first.width, end.box);
  await drag(page, { x: a.x + 1, y: a.y + a.height / 2 }, { x: b.x + b.width - 1, y: b.y + b.height / 2 });
  const wanted = wordRangeText(first, startIndex, endIndex);
  const shown = await panelWith(page, "Selection", squash(wanted));
  assert.ok(shown.includes(squash(wanted)), `the panel holds the words selected: ${shown}`);
  assert.ok(shown.includes("Page 1"), `the panel names the page: ${shown}`);
  assert.equal(await page.locator(".pm-mark-selection").count(), 0, "the selection is the browser's own, and the page marks nothing over it");

  const copied = await copiedText(page, () => page.click(".panel button:text-is('Copy text')"));
  assert.equal(copied, wanted, "the panel's button copies the words, with a line break where the page has one");
  assert.equal(squash(await selectedText(page)), squash(wanted), "the words stay selected after the button is pressed");
  assert.ok((await panelWith(page, "Selection", "Copied")).includes("Copied"), "the button says the words were copied");

  await page.keyboard.press("Escape");
  assert.equal(await selectedText(page), "", "Escape puts the selection down");
  assert.ok((await panelWith(page, "Selection", "Select words on the page")).includes("Select words on the page"), "and the panel is empty again");

  await page.evaluate(() => document.getSelection()?.selectAllChildren(document.querySelector(".panel h2") as Node));
  await page.waitForTimeout(200);
  assert.ok((await selectedText(page)).length > 0, "words beside the pages are selected");
  assert.ok((await panel(page, "Selection")).includes("Select words on the page"), "words selected beside the pages are not shown as the page's");
});

check("the text a reader selects sits on its words at any zoom, over the tiles", async (page) => {
  const id = await open(page, "agreement-digital.pdf");
  const read = await reading(id);
  const first = read.pages[0];
  const line = first?.lines[2];
  const word = first?.words[(line?.firstWord ?? 0) + 2];
  const next = first?.words[(line?.firstWord ?? 0) + 4];
  assert.ok(first && line && word && next);
  const wanted = { x: word.box.x, y: line.box.y, width: word.box.width, height: line.box.height };
  const assertOnWord = async (when: string) => {
    const [bounds, drawn] = await boxesOf(page, ['.pm-page[data-page="0"]', wordNode(0, 2, 2)]);
    assert.ok(bounds && drawn);
    const place = placeOnScreen(bounds, first.width, wanted);
    for (const [label, a, b] of [["left", drawn.x, place.x], ["top", drawn.y, place.y], ["right", drawn.x + drawn.width, place.x + place.width], ["bottom", drawn.y + drawn.height, place.y + place.height]] as const) {
      assert.ok(Math.abs(a - b) <= 1, `${when}, the word's ${label} edge is ${a.toFixed(1)} and its text's is ${b.toFixed(1)}`);
    }
  };
  await page.waitForSelector(wordNode(0, 2, 2));
  await assertOnWord("fitted to the pane");
  for (let press = 0; press < 10; press += 1) await page.click('button[aria-label="Zoom in"]');
  await page.waitForSelector(".pm-tile", { timeout: 20_000 });
  await page.evaluate((selector) => document.querySelector(selector)?.scrollIntoView({ block: "center", inline: "center" }), wordNode(0, 2, 3));
  await page.waitForTimeout(500);
  await assertOnWord("zoomed all the way in");
  const order = await page.evaluate(() => [...(document.querySelector('.pm-page[data-page="0"] > .pm-sheet')?.children ?? [])].map((node) => node.className.split(" ")[0]));
  assert.ok(order.indexOf("pm-text") > order.indexOf("pm-tiles"), `the text lies over the tiles: ${order.join(", ")}`);
  const a = await boxOf(page.locator(wordNode(0, 2, 2)));
  const b = await boxOf(page.locator(wordNode(0, 2, 4)));
  const pane = await boxOf(page.locator(".pm-scroll"));
  assert.ok(a.x > pane.x && b.x + b.width < pane.x + pane.width, "the three words are inside the pane, so the drag stays on the page");
  await drag(page, { x: a.x + 1, y: a.y + a.height / 2 }, { x: b.x + b.width - 1, y: b.y + b.height / 2 });
  assert.equal(squash(await selectedText(page)), squash(wordRangeText(first, line.firstWord + 2, line.firstWord + 4)), "three words are selected while zoomed in");
});

check("a selection over several pages copies the pages between, though they are no longer drawn", async (page) => {
  const id = await open(page, "agreement-long.pdf");
  const read = await reading(id);
  const [first, between, last] = [read.pages[0], read.pages[3], read.pages[6]];
  assert.ok(first && between && last);
  const longLine = (lines: Reading["pages"][number]["lines"]) => lines.findIndex((line) => line.lastWord - line.firstWord >= 5);
  const [startLine, endLine] = [longLine(first.lines), longLine(last.lines)];
  assert.ok(startLine >= 0 && endLine >= 0, "both pages have a line of six words");
  const startIndex = (first.lines[startLine]?.firstWord ?? 0) + 1;
  const endIndex = (last.lines[endLine]?.firstWord ?? 0) + 3;
  await page.waitForSelector(wordNode(0, startLine, 1));
  await page.click(wordNode(0, startLine, 1), { position: { x: 1, y: 2 } });
  await page.evaluate(() => document.querySelector('.pm-page[data-page="6"]')?.scrollIntoView({ block: "start" }));
  await page.waitForSelector(wordNode(6, endLine, 3), { timeout: 30_000 });
  const end = await boxOf(page.locator(wordNode(6, endLine, 3)));
  await page.keyboard.down("Shift");
  await page.mouse.click(end.x + end.width - 1, end.y + end.height / 2);
  await page.keyboard.up("Shift");
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.pm-page[data-page="3"] .pm-word').count(), 0, "a page between the two ends is not drawn");
  assert.ok((await page.locator('.pm-page[data-page="0"] .pm-word').count()) > 0, "the page the selection starts on keeps its words");
  const copied = await copiedText(page);
  assert.ok(copied.startsWith(wordRangeText(first, startIndex, startIndex + 3)), `the copy starts at the first word: ${copied.slice(0, 60)}`);
  assert.ok(copied.endsWith(wordRangeText(last, endIndex - 2, endIndex)), `the copy ends at the last word: ${copied.slice(-60)}`);
  assert.ok(copied.includes(between.text), "the copy holds every word of a page that is not drawn");
});

check("where text can be selected, a press on a marked word still acts on its mark", async (page) => {
  const id = await open(page, "agreement-digital.pdf");
  await page.fill('input[type="search"]', "hourly rate");
  await waitForCount(page, "1 of 3");
  await page.waitForSelector(".pm-word");
  const read = await reading(id);
  const second = findQuote(read.pages, "hourly rate")[1];
  const rect = second?.rects[0];
  const on = read.pages[second?.page ?? 0];
  assert.ok(second && rect && on);
  await page.evaluate((index) => document.querySelector(`.pm-page[data-page="${index}"]`)?.scrollIntoView({ block: "center" }), second.page);
  await page.waitForSelector(`.pm-page[data-page="${second.page}"] .pm-word`);
  const place = await onScreen(page, second.page, on.width, rect);
  const under = await page.evaluate(([x, y]) => document.elementFromPoint(x ?? 0, y ?? 0)?.className ?? "", [place.x + 4, place.y + place.height / 2]);
  assert.equal(under, "pm-word", "the press lands on a word of the page's text");
  await page.mouse.click(place.x + 4, place.y + place.height / 2);
  await waitForCount(page, "2 of 3");
});

check("a document shown as the reader goes fetches the words of the pages near the pane, and no others", async (page) => {
  const id = ids.get("agreement-long.pdf");
  assert.ok(id, "agreement-long.pdf is uploaded");
  const asked: number[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith("/pages") && url.searchParams.has("from")) asked.push(Number(url.searchParams.get("from")));
  });
  await openBlank(page);
  await page.evaluate(
    async ({ viewerSource, documentSource, behavioursSource, styles, id }) => {
      const [{ createViewer }, { openDocument, serverSource }, { documentViewerOptions, textLines }] = await Promise.all([import(viewerSource), import(documentSource), import(behavioursSource)]);
      const sheet = document.createElement("style");
      sheet.textContent = (await import(styles)).default;
      document.head.append(sheet);
      const container = document.createElement("div");
      container.style.cssText = "position: fixed; left: 0; top: 0; width: 900px; height: 1800px";
      document.body.append(container);
      const opened = openDocument(serverSource(`/api/documents/${id}`));
      await opened.opened;
      const viewer = createViewer(container, documentViewerOptions(opened));
      viewer.on("idle", opened.whenIdle);
      viewer.on("pagesNear", opened.near);
      Object.assign(window, { nearing: { viewer, container } });
      const show = () => viewer.setText(textLines(opened.pages));
      opened.subscribe(show);
      show();
      viewer.goToPage(59);
    },
    { viewerSource: VIEWER_SOURCE, documentSource: DOCUMENT_SOURCE, behavioursSource: BEHAVIOURS_SOURCE, styles: VIEWER_STYLES, id },
  );
  await page.waitForSelector('.pm-page[data-page="59"] .pm-word', { timeout: 15_000 });
  await page.waitForTimeout(2500);
  const runs = [...new Set(asked)].sort((first, second) => first - second);
  assert.ok(runs.includes(50) && runs.includes(60) && runs.length <= 4, `the first run, and the runs around page 60, and nothing far from them: ${JSON.stringify(runs)}`);

  await page.evaluate(() => {
    const { viewer } = (window as unknown as { nearing: { viewer: { setSpread: (spread: string) => void; zoomTo: (zoom: number) => void } } }).nearing;
    viewer.setSpread("double");
    viewer.zoomTo(0.15);
  });
  await page.waitForTimeout(2500);
  const bare = await page.evaluate(() => {
    const { container } = (window as unknown as { nearing: { container: HTMLElement } }).nearing;
    const pane = container.getBoundingClientRect();
    const shown = [...container.querySelectorAll<HTMLElement>(".pm-page")].filter((node) => {
      const box = node.getBoundingClientRect();
      return box.bottom > pane.top && box.top < pane.bottom;
    });
    return { shown: shown.length, withoutWords: shown.filter((node) => node.querySelector(".pm-word") === null).map((node) => node.dataset.page) };
  });
  assert.ok(bare.shown > 20, `zoomed all the way out, two to a row, in a tall pane, many pages are on screen: ${bare.shown}`);
  assert.deepEqual(bare.withoutWords, [], "and every one of them has words to select");
});
