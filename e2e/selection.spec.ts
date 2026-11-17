import assert from "node:assert/strict";

import type { Page } from "@playwright/test";

import { findQuote, type Reading, wordRangeText } from "../packages/core/src/index.ts";
import { test, DRAGS_TO_SELECT } from "./support/test.ts";
import { idOf, reading } from "./support/server.ts";
import { open, panel, panelWith, waitForCount } from "./support/demo.ts";
import { type Box, boxesOf, boxOf, onScreen, placeOnScreen, wordInside } from "./support/geometry.ts";
import { drag } from "./support/input.ts";
import { copiedText, selectedText, squash } from "./support/text.ts";
import { BEHAVIOURS_SOURCE, DOCUMENT_SOURCE, openBare, openBlank, VIEWER_SOURCE, VIEWER_STYLES } from "./support/bare.ts";
import { pageAt, wordAt } from "./support/layout.ts";

/** NOTE: the agreement's first page, open, with a word on its second line where a drag starts and one on its fifth where it ends. */
async function fromSecondLineToFifth(page: Page) {
  const id = await open(page, "agreement-digital.pdf");
  const first = (await reading(id)).pages[0];
  const startIndex = (first?.lines[1]?.firstWord ?? 0) + 3;
  const endIndex = (first?.lines[4]?.firstWord ?? 0) + 1;
  const start = first?.words[startIndex];
  const end = first?.words[endIndex];
  assert.ok(first && start && end);
  await page.waitForSelector(".pm-word");
  return { first, start, startIndex, endIndex, a: await onScreen(page, 0, first.width, start.box), b: await onScreen(page, 0, first.width, end.box) };
}

test("a reader selects text as on any web page, and copies exactly those words", { tag: DRAGS_TO_SELECT }, async ({ page }) => {
  const { first, start, startIndex, endIndex, a, b } = await fromSecondLineToFifth(page);
  const along = first.words[startIndex + 3];
  assert.ok(along && along.line === start.line, "the fourth word on is on the same line");
  const c = await onScreen(page, 0, first.width, along.box);
  await drag(page, { x: a.x + 0.5, y: a.y + a.height / 2 }, { x: c.x + c.width - 0.5, y: c.y + c.height / 2 });
  assert.equal(squash(await selectedText(page)), squash(wordRangeText(first, startIndex, startIndex + 3)), "a drag along one line selects the words it passes");
  await drag(page, { x: a.x + 0.5, y: a.y + a.height / 2 }, { x: b.x + b.width - 0.5, y: b.y + b.height / 2 });
  const wanted = wordRangeText(first, startIndex, endIndex);
  assert.equal(squash(await selectedText(page)), squash(wanted), "the browser's own selection runs from the first word to the last");
  assert.equal(await copiedText(page), wanted, "the copy has the words, with a line break where the page has one");

  const margin = await boxOf(page.locator(pageAt(0)));
  await page.mouse.click(margin.x + 12, margin.y + 12);
  assert.equal(await selectedText(page), "", "a press beside the text puts the selection down");
});

test("a selection dragged past a line into the page's margin stops at the words it passed", { tag: DRAGS_TO_SELECT }, async ({ page, browserName }) => {
  test.fail(browserName !== "chromium", "Firefox and WebKit jump the selection back to the page's first word");
  const { first, startIndex, endIndex, a, b } = await fromSecondLineToFifth(page);
  const margin = await boxOf(page.locator(pageAt(0)));
  await page.mouse.move(a.x + 0.5, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(margin.x + margin.width - 6, b.y + b.height / 2, { steps: 12 });
  const held = squash(await selectedText(page));
  await page.mouse.up();
  const upTo = squash(wordRangeText(first, startIndex, first.lines[4]?.lastWord ?? endIndex));
  assert.ok(held.length > 0 && upTo.startsWith(held), `dragged out into the margin, the selection stops at the words it passed: ${held.slice(-50)}`);
});

test("the words a reader selects on a scan are shown beside the page, copied by its button, and put down by Escape", { tag: DRAGS_TO_SELECT }, async ({ page }) => {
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

test("the text a reader selects sits on its words at any zoom, over the tiles", { tag: DRAGS_TO_SELECT }, async ({ page }) => {
  const id = await open(page, "agreement-digital.pdf");
  const read = await reading(id);
  const first = read.pages[0];
  const line = first?.lines[2];
  const word = first?.words[(line?.firstWord ?? 0) + 2];
  const next = first?.words[(line?.firstWord ?? 0) + 4];
  assert.ok(first && line && word && next);
  const wanted = { x: word.box.x, y: line.box.y, width: word.box.width, height: line.box.height };
  const assertOnWord = async (when: string) => {
    const [bounds, drawn] = await boxesOf(page, [pageAt(0), wordAt(0, 2, 2)]);
    assert.ok(bounds && drawn);
    const place = placeOnScreen(bounds, first.width, wanted);
    for (const [label, a, b] of [["left", drawn.x, place.x], ["top", drawn.y, place.y], ["right", drawn.x + drawn.width, place.x + place.width], ["bottom", drawn.y + drawn.height, place.y + place.height]] as const) {
      assert.ok(Math.abs(a - b) <= 1, `${when}, the word's ${label} edge is ${a.toFixed(1)} and its text's is ${b.toFixed(1)}`);
    }
  };
  await page.waitForSelector(wordAt(0, 2, 2));
  await assertOnWord("fitted to the pane");
  for (let press = 0; press < 10; press += 1) await page.click('button[aria-label="Zoom in"]');
  await page.waitForSelector(".pm-tile", { timeout: 20_000 });
  await page.evaluate((selector) => document.querySelector(selector)?.scrollIntoView({ block: "center", inline: "center" }), wordAt(0, 2, 3));
  await page.waitForTimeout(500);
  await assertOnWord("zoomed all the way in");
  const order = await page.evaluate(() => [...(document.querySelector('.pm-page[data-page="0"] > .pm-sheet')?.children ?? [])].map((node) => node.className.split(" ")[0]));
  assert.ok(order.indexOf("pm-text") > order.indexOf("pm-tiles"), `the text lies over the tiles: ${order.join(", ")}`);
  const a = await boxOf(page.locator(wordAt(0, 2, 2)));
  const b = await boxOf(page.locator(wordAt(0, 2, 4)));
  const pane = await boxOf(page.locator(".pm-scroll"));
  assert.ok(a.x > pane.x && b.x + b.width < pane.x + pane.width, "the three words are inside the pane, so the drag stays on the page");
  await drag(page, { x: a.x + 1, y: a.y + a.height / 2 }, { x: b.x + b.width - 1, y: b.y + b.height / 2 });
  assert.equal(squash(await selectedText(page)), squash(wordRangeText(first, line.firstWord + 2, line.firstWord + 4)), "three words are selected while zoomed in");
});

test("a selection over several pages copies the pages between, though they are no longer drawn", async ({ page }) => {
  const id = await open(page, "agreement-long.pdf");
  const read = await reading(id);
  const [first, between, last] = [read.pages[0], read.pages[3], read.pages[6]];
  assert.ok(first && between && last);
  const longLine = (lines: Reading["pages"][number]["lines"]) => lines.findIndex((line) => line.lastWord - line.firstWord >= 5);
  const [startLine, endLine] = [longLine(first.lines), longLine(last.lines)];
  assert.ok(startLine >= 0 && endLine >= 0, "both pages have a line of six words");
  const startIndex = (first.lines[startLine]?.firstWord ?? 0) + 1;
  const endIndex = (last.lines[endLine]?.firstWord ?? 0) + 3;
  await page.waitForSelector(wordAt(0, startLine, 1));
  await page.click(wordAt(0, startLine, 1), { position: { x: 1, y: 2 } });
  await page.evaluate(() => document.querySelector('.pm-page[data-page="6"]')?.scrollIntoView({ block: "start" }));
  await page.waitForSelector(wordAt(6, endLine, 3), { timeout: 30_000 });
  const end = await boxOf(page.locator(wordAt(6, endLine, 3)));
  await page.keyboard.down("Shift");
  await page.mouse.click(end.x + end.width - 1, end.y + end.height / 2);
  await page.keyboard.up("Shift");
  await page.waitForTimeout(300);
  assert.equal(await page.locator(`${pageAt(3)} .pm-word`).count(), 0, "a page between the two ends is not drawn");
  assert.ok((await page.locator(`${pageAt(0)} .pm-word`).count()) > 0, "the page the selection starts on keeps its words");
  const copied = await copiedText(page);
  assert.ok(copied.startsWith(wordRangeText(first, startIndex, startIndex + 3)), `the copy starts at the first word: ${copied.slice(0, 60)}`);
  assert.ok(copied.endsWith(wordRangeText(last, endIndex - 2, endIndex)), `the copy ends at the last word: ${copied.slice(-60)}`);
  assert.ok(copied.includes(between.text), "the copy holds every word of a page that is not drawn");
});

test("where text can be selected, a press on a marked word still acts on its mark", async ({ page }) => {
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
  await page.waitForSelector(`${pageAt(second.page)} .pm-word`);
  const place = await onScreen(page, second.page, on.width, rect);
  const under = await page.evaluate(([x, y]) => document.elementFromPoint(x ?? 0, y ?? 0)?.className ?? "", [place.x + 4, place.y + place.height / 2]);
  assert.equal(under, "pm-word", "the press lands on a word of the page's text");
  await page.mouse.click(place.x + 4, place.y + place.height / 2);
  await waitForCount(page, "2 of 3");
});

test("with Space held over the pages, a drag moves them and selects or presses nothing, and a tap of Space still scrolls", async ({ page }) => {
  const id = await open(page, "agreement-digital.pdf");
  await page.fill('input[type="search"]', "hourly rate");
  await waitForCount(page, "1 of 3");
  await page.waitForSelector(".pm-word");
  await page.click('button[aria-label="Zoom in"]');
  await page.click('button[aria-label="Zoom in"]');
  await page.waitForTimeout(600);
  const read = await reading(id);
  const second = findQuote(read.pages, "hourly rate")[1];
  const rect = second?.rects[0];
  const on = read.pages[second?.page ?? 0];
  assert.ok(second && rect && on);
  const pane = page.locator(".pm-scroll");
  const at = () => pane.evaluate((scroll) => ({ left: scroll.scrollLeft, top: scroll.scrollTop, maxLeft: scroll.scrollWidth - scroll.clientWidth, maxTop: scroll.scrollHeight - scroll.clientHeight, height: scroll.clientHeight, cursor: getComputedStyle(scroll).cursor }));
  const paneBox = await boxOf(pane);
  const far = await onScreen(page, second.page, on.width, rect);
  await pane.evaluate((scroll, by) => scroll.scrollBy({ left: by.x, top: by.y, behavior: "instant" }), { x: far.x + 4 - (paneBox.x + paneBox.width / 2), y: far.y + far.height / 2 - (paneBox.y + paneBox.height / 2) });
  await page.waitForSelector(`${pageAt(second.page)} .pm-word`);
  const place = await onScreen(page, second.page, on.width, rect);
  const x = place.x + 4;
  const y = place.y + place.height / 2;
  const cursorAt = (cx: number, cy: number) => page.evaluate(([px, py]) => { const under = document.elementFromPoint(px ?? 0, py ?? 0); return under ? getComputedStyle(under).cursor : ""; }, [cx, cy]);
  assert.equal(await cursorAt(x, y), "text", "over a word, the pointer is the text cursor");

  await page.focus(".pm-scroll");
  await page.mouse.move(x, y);
  const before = await at();
  await page.keyboard.down("Space");
  await page.waitForTimeout(400);
  assert.equal((await at()).top, before.top, "holding Space over the pages scrolls nothing");
  assert.equal(await cursorAt(x, y), "grab", "the pointer is a hand while Space is held");
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(300);
  assert.equal(squash(await page.locator(".count").innerText()), "1 of 3", "a press on a mark with Space held does not act on it");

  const dx = before.left + 80 <= before.maxLeft ? -80 : 80;
  const dy = before.top + 120 <= before.maxTop ? -120 : 120;
  assert.ok(before.maxLeft >= 80 && before.maxTop >= 120, `zoomed in, the pages run past the pane both ways: ${JSON.stringify(before)}`);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  assert.equal((await at()).cursor, "grabbing", "the hand closes while it moves the pages");
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  const moved = await at();
  await page.mouse.up();
  await page.keyboard.up("Space");
  await page.waitForTimeout(600);
  assert.ok(Math.abs(moved.left - before.left + dx) <= 2 && Math.abs(moved.top - before.top + dy) <= 2, `the pages follow the pointer both ways: ${JSON.stringify({ before, moved, dx, dy })}`);
  assert.equal(await selectedText(page), "", "and nothing is selected");
  const after = await at();
  assert.ok(Math.abs(after.top - moved.top) <= 1, `letting Space go after moving the pages scrolls nothing: ${after.top} after ${moved.top}`);
  assert.notEqual(await cursorAt(x + dx, y + dy), "grab", "and the hand is gone once Space is let go");

  await page.keyboard.press("Space");
  await page.waitForTimeout(900);
  const tapped = await at();
  const wanted = Math.min(after.maxTop, after.top + after.height * 0.875);
  assert.ok(Math.abs(tapped.top - wanted) <= 3, `a tap of Space scrolls a screen on: ${tapped.top}, wanted ${wanted}`);
});

test("with the pointer away from the pages, the viewer leaves Space to the browser", async ({ page }) => {
  await open(page, "agreement-digital.pdf");
  const pane = await boxOf(page.locator(".pm-scroll"));
  assert.ok(pane.y > 20, "there is room above the pane for the pointer");
  await page.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2);
  await page.mouse.move(pane.x + pane.width / 2, pane.y - 20);
  await page.focus(".pm-scroll");
  await page.evaluate(() => window.addEventListener("keydown", (event) => Object.assign(window, { spaceLeft: !event.defaultPrevented }), { once: true }));
  await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  assert.equal(await page.evaluate(() => (window as unknown as { spaceLeft?: boolean }).spaceLeft), true, "Space is not taken for the hand, so it scrolls as on any page");
  assert.equal(await page.locator(".pm-scroll[data-hand]").count(), 0, "and no hand shows");
});

/** NOTE: a drag from a word's first letter to its last, which selects that word wherever a drag selects. */
const dragAcross = (page: Page, word: Box) => drag(page, { x: word.x + 1, y: word.y + word.height / 2 }, { x: word.x + word.width - 1, y: word.y + word.height / 2 });

test("once Space is let go after moving the pages, a drag on words selects them again", { tag: DRAGS_TO_SELECT }, async ({ page }) => {
  await open(page, "agreement-long.pdf");
  await page.waitForSelector(".pm-word");
  const pane = page.locator(".pm-scroll");
  const held = await wordInside(pane);
  await page.focus(".pm-scroll");
  await page.mouse.move(held.x + 1, held.y + held.height / 2);
  await page.keyboard.down("Space");
  await drag(page, { x: held.x + 1, y: held.y + held.height / 2 }, { x: held.x + 1, y: held.y + held.height / 2 - 120 });
  await page.keyboard.up("Space");
  assert.equal(await selectedText(page), "", "the hand selected nothing");
  await dragAcross(page, await wordInside(pane));
  assert.notEqual(await selectedText(page), "", "and a drag without it selects");
});

test("after a text field has had the keyboard, a drag over a page still selects its words", { tag: DRAGS_TO_SELECT }, async ({ page, browserName }) => {
  test.fail(browserName === "firefox", "Firefox stops extending a selection inside a pane that cannot itself be selected, once a text field has had the keyboard");
  await open(page, "agreement-digital.pdf");
  await page.waitForSelector(".pm-word");
  await page.focus('input[type="search"]');
  await page.locator('input[type="search"]').blur();
  await dragAcross(page, await wordInside(page.locator(".pm-scroll")));
  assert.notEqual(await selectedText(page), "", "the drag selected the word");
});

test("a viewer tells no press and no drag for a hand, and tells them again once Space is let go", async ({ page }) => {
  await openBare(page, "agreement-long.pdf", { width: 900, height: 700, isShown: true });
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    const { viewer } = (window as unknown as { opening: { viewer: { on: (name: string, listener: (drag: { phase: string }) => void) => void } } }).opening;
    const heard: string[] = [];
    viewer.on("press", () => heard.push("press"));
    viewer.on("drag", (drag) => heard.push(`drag ${drag.phase}`));
    Object.assign(window, { heard });
  });
  const top = () => page.evaluate(() => document.querySelector<HTMLElement>(".pm-scroll")?.scrollTop ?? 0);
  await page.focus(".pm-scroll");
  await page.mouse.move(450, 400);
  const before = await top();
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.move(450, 300, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up("Space");
  assert.ok(Math.abs((await top()) - before - 100) <= 2, `the hand moved the pages: ${await top()} from ${before}`);
  await page.mouse.move(480, 340, { steps: 5 });
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(200);
  assert.deepEqual(await page.evaluate(() => (window as unknown as { heard: string[] }).heard), ["press"], "only the press made after Space was let go is told");
});

test("a document shown as the reader goes fetches the words of the pages near the pane, and no others", async ({ page }) => {
  const id = (await idOf("agreement-long.pdf"));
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
  await page.waitForSelector(`${pageAt(59)} .pm-word`, { timeout: 15_000 });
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
