import assert from "node:assert/strict";

import type { Page } from "@playwright/test";

import { lineText } from "../packages/core/src/index.ts";
import { test } from "./support/test.ts";
import { reading } from "./support/server.ts";
import { assertMarkOnWords, open, panel, waitForCount } from "./support/demo.ts";
import { assertSameBox, boxesOf, boxOf, isInPane, middleOf, onScreen, restingBoxOf, seenBoxOf } from "./support/geometry.ts";
import { squash } from "./support/text.ts";
import { pageAt, ROOM } from "./support/layout.ts";

/** NOTE: the demo hides what runs past the window, so the window never scrolls, and each region is held to the window and to its own width instead. */
const REGIONS = [".app", ".bar", ".side", ".panel"];

test("a document opens, and each region of the demo ends inside the window with nothing running out past its sides", async ({ page }) => {
  const id = await open(page, "agreement-digital.pdf");
  assert.equal(await page.locator(".pm-page").count(), 4);
  const shown = await page.evaluate(
    (selectors) => ({
      window: { width: innerWidth, height: innerHeight },
      regions: selectors.map((selector) => {
        const region = document.querySelector(selector);
        const bounds = region?.getBoundingClientRect();
        return { selector, isDrawn: bounds !== undefined, right: bounds?.right ?? 0, bottom: bounds?.bottom ?? 0, scrollWidth: region?.scrollWidth ?? 0, clientWidth: region?.clientWidth ?? 0 };
      }),
    }),
    REGIONS,
  );
  for (const region of shown.regions) {
    assert.ok(region.isDrawn, `${region.selector} is drawn`);
    assert.ok(region.right <= shown.window.width && region.bottom <= shown.window.height, `${region.selector} ends inside the window: at ${region.right} by ${region.bottom}, in ${shown.window.width} by ${shown.window.height}`);
    assert.ok(region.scrollWidth <= region.clientWidth + 1, `nothing in ${region.selector} runs out past its sides: ${region.scrollWidth} px of content in ${region.clientWidth}`);
  }
  const first = (await reading(id)).pages[0];
  assert.ok(first);
  const fitted = `${Math.round(((await boxOf(page.locator(pageAt(0)))).width / first.width) * 100)}%`;
  await page.waitForFunction((wanted) => document.querySelector(".readout.zoom")?.textContent?.trim() === wanted, fitted, { timeout: 10_000 });
  assert.match(squash(await page.locator(".readout").first().innerText()), /Page 1 of 4/);
  await page.waitForSelector(".thumbs img[src]", { state: "attached", timeout: 15_000 });
});

test("search marks every place, steps through them and brings each into view", async ({ page }) => {
  const id = await open(page, "agreement-digital.pdf");
  await page.fill('input[type="search"]', "hourly rate");
  await waitForCount(page, "1 of 3");
  assert.equal(await page.locator('[data-mark-id^="match-"]').count(), 3);
  await assertMarkOnWords(page, id, "hourly rate");
  await page.press('input[type="search"]', "Enter");
  await waitForCount(page, "2 of 3");
  await page.waitForTimeout(900);
  assert.match(squash(await page.locator(".readout").first().innerText()), /Page 2 of 4/);
  assert.ok(await isInPane(page.locator(".pm-mark-focused").first()), "the focused mark is in view");
});

/** NOTE: the page under a point of the screen, and where on that page the point is, as a share of the page's width and height. */
async function pagePointAt(page: Page, point: { x: number; y: number }) {
  const found = await page.evaluate(({ x, y }) => {
    const sheet = document.elementFromPoint(x, y)?.closest<HTMLElement>(".pm-page");
    const bounds = sheet?.getBoundingClientRect();
    return sheet && bounds ? { index: Number(sheet.dataset.page), across: (x - bounds.x) / bounds.width, down: (y - bounds.y) / bounds.height } : null;
  }, point);
  assert.ok(found, `a page is under ${point.x}, ${point.y}`);
  return found;
}

test("zooming keeps the point of the page at the middle of the pane there, sharpens the picture and keeps the mark on its words", async ({ page }) => {
  const id = await open(page, "agreement-digital.pdf");
  await page.fill('input[type="search"]', "hourly rate");
  await waitForCount(page, "1 of 3");
  await restingBoxOf(page, '[data-mark-id="match-0"]');
  const before = Number(await page.locator(`${pageAt(0)} .pm-image`).getAttribute("data-scale"));
  const zoomBefore = squash(await page.locator(".readout.zoom").innerText());
  const middle = middleOf(await seenBoxOf(page.locator(".pm-scroll")));
  const held = await pagePointAt(page, middle);
  await page.click('button[aria-label="Zoom in"]');
  await page.click('button[aria-label="Zoom in"]');
  await page.waitForFunction((least) => Number(document.querySelector('.pm-page[data-page="0"] .pm-image')?.getAttribute("data-scale")) > least, before, { timeout: 15_000 });
  assert.notEqual(squash(await page.locator(".readout.zoom").innerText()), zoomBefore);
  const sheet = await boxOf(page.locator(pageAt(held.index)));
  const now = { x: sheet.x + held.across * sheet.width, y: sheet.y + held.down * sheet.height };
  assert.ok(Math.hypot(now.x - middle.x, now.y - middle.y) <= 4, `the point of page ${held.index + 1} that was at the middle of the pane is still there: ${(now.x - middle.x).toFixed(1)}, ${(now.y - middle.y).toFixed(1)} px off`);
  assert.ok(await isInPane(page.locator(".pm-mark-focused").first()), "the focused mark stayed in view");
  await assertMarkOnWords(page, id, "hourly rate");
  await page.click("text=Fit width");
  await page.waitForTimeout(300);
  assert.equal(squash(await page.locator(".readout.zoom").innerText()), zoomBefore);
});

test("the wheel with Ctrl held stretches the pages about the pointer at once, and they are laid out once it rests", async ({ page }) => {
  const id = await open(page, "agreement-digital.pdf");
  await page.fill('input[type="search"]', "hourly rate");
  await waitForCount(page, "1 of 3");
  const before = await restingBoxOf(page, '[data-mark-id="match-0"]');
  const pointer = middleOf(before);
  const laidOutAt = () => page.evaluate(() => document.querySelector<HTMLElement>(".pm-scroll")?.style.getPropertyValue("--pm-zoom") ?? "");
  const zoomBefore = await laidOutAt();

  await page.mouse.move(pointer.x, pointer.y);
  await page.keyboard.down("Control");
  for (let turn = 0; turn < 6; turn += 1) await page.mouse.wheel(0, -30);
  const during = await boxOf(page.locator('[data-mark-id="match-0"]'));
  assert.equal(await laidOutAt(), zoomBefore, "no page is laid out again while the wheel still turns");
  assert.ok(during.width > before.width * 1.3, `the words under the pointer are shown larger at once: ${Math.round(before.width)} to ${Math.round(during.width)} px`);
  const carried = middleOf(during);
  assert.ok(Math.hypot(carried.x - pointer.x, carried.y - pointer.y) <= 6, "and stay under the pointer");
  await page.keyboard.up("Control");

  await page.waitForFunction((was) => document.querySelector<HTMLElement>(".pm-scroll")?.style.getPropertyValue("--pm-zoom") !== was, zoomBefore);
  assert.equal(await page.evaluate(() => document.querySelector<HTMLElement>(".pm-column")?.style.transform ?? ""), "", "once the wheel rests nothing is left stretched");
  const after = middleOf(await restingBoxOf(page, '[data-mark-id="match-0"]'));
  assert.ok(Math.hypot(after.x - pointer.x, after.y - pointer.y) <= 6, "and the words are still under the pointer");
  await assertMarkOnWords(page, id, "hourly rate");
});

/** NOTE: a page's box while the wheel still turns with Ctrl held, the pages stretched, and once the wheel has rested and they are laid out. */
async function zoomedByWheel(page: Page, pointer: { x: number; y: number }, turns: number, delta: number, index: number) {
  const laidOutAt = () => page.evaluate(() => document.querySelector<HTMLElement>(".pm-scroll")?.style.getPropertyValue("--pm-zoom") ?? "");
  const was = await laidOutAt();
  await page.mouse.move(pointer.x, pointer.y);
  await page.keyboard.down("Control");
  for (let turn = 0; turn < turns; turn += 1) await page.mouse.wheel(0, delta);
  const during = await boxOf(page.locator(pageAt(index)));
  assert.equal(await laidOutAt(), was, "the pages were measured while still stretched");
  await page.keyboard.up("Control");
  await page.waitForFunction((zoom) => document.querySelector<HTMLElement>(".pm-scroll")?.style.getPropertyValue("--pm-zoom") !== zoom, was);
  return { during, after: await boxOf(page.locator(pageAt(index))) };
}

test("a zoom the pane cannot keep under the pointer shows the pages where they will be laid out, so nothing jumps when the wheel rests", async ({ page }) => {
  await open(page, "agreement-digital.pdf");
  const pane = await seenBoxOf(page.locator(".pm-scroll"));
  const last = (await page.locator(".pm-page").count()) - 1;

  const atTop = await zoomedByWheel(page, { x: pane.x + pane.width * 0.5, y: pane.y + pane.height * 0.9 }, 1, 10, 0);
  assertSameBox(atTop.during, atTop.after, 2, "zoomed out about a point low in the pane, at the document's top, the first page while the wheel turns");
  assert.ok(Math.abs(atTop.after.y - (pane.y + ROOM / 2)) <= 1, "the pane cannot scroll above the document's top, so the page stays at it");

  const narrow = await zoomedByWheel(page, { x: pane.x + pane.width * 0.25, y: pane.y + pane.height * 0.3 }, 4, 30, 0);
  assertSameBox(narrow.during, narrow.after, 2, "zoomed out about a point at the page's left until it is narrower than the pane, the first page while the wheel turns");
  const whole = await seenBoxOf(page.locator(".pm-scroll"));
  assert.ok(Math.abs(middleOf(narrow.after).x - (whole.x + whole.width / 2)) <= 1, "a page narrower than the pane stands in the middle of it");

  await page.click("text=Fit width");
  await page.evaluate(() => document.querySelector(".pm-scroll")?.scrollTo({ top: 1e6, behavior: "instant" }));
  await page.waitForTimeout(300);
  const atEnd = await zoomedByWheel(page, { x: pane.x + pane.width * 0.5, y: pane.y + pane.height * 0.1 }, 1, 10, last);
  assertSameBox(atEnd.during, atEnd.after, 2, "zoomed out about a point high in the pane, at the document's end, the last page while the wheel turns");
  const below = await seenBoxOf(page.locator(".pm-scroll"));
  assert.ok(Math.abs(atEnd.after.y + atEnd.after.height - (below.y + below.height - ROOM / 2)) <= 1, "the pane cannot scroll past the document's end, so the page stays at it");

  await page.click("text=Fit width");
  await page.click('button[aria-label="Zoom in"]');
  await page.click('button[aria-label="Zoom in"]');
  await page.evaluate(() => document.querySelector(".pm-scroll")?.scrollTo({ left: 1e6, top: 0, behavior: "instant" }));
  await page.waitForTimeout(300);
  const atSide = await zoomedByWheel(page, { x: pane.x + pane.width * 0.1, y: pane.y + pane.height * 0.5 }, 1, 10, 0);
  assertSameBox(atSide.during, atSide.after, 2, "zoomed out about a point at the pane's left, at the pages' right edge, the first page while the wheel turns");
  const leftToScroll = await page.evaluate(() => {
    const scrolled = document.querySelector(".pm-scroll");
    return scrolled ? scrolled.scrollWidth - scrolled.clientWidth - scrolled.scrollLeft : Number.NaN;
  });
  assert.ok(Math.abs(leftToScroll) <= 1, "the pane cannot scroll past the pages' right edge, so it stays at it");

  await page.click("text=Fit width");
  await page.click('.bar button:text-is("Two pages")');
  await page.evaluate(() => document.querySelector(".pm-scroll")?.scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(300);
  // NOTE: the pointer is on the page measured each time: the second zoom starts from the pair the first left small in the middle of the pane.
  for (const [index, across] of [
    [0, 0.2],
    [1, 0.6],
  ] as const) {
    const paired = await zoomedByWheel(page, { x: pane.x + pane.width * across, y: pane.y + pane.height * 0.2 }, 3, 30, index);
    assertSameBox(paired.during, paired.after, 2, `two to a row, zoomed out about a point on page ${index + 1}, that page while the wheel turns`);
  }
});

test("a window made wider sharpens the page it fits, though nothing scrolled and no page came or went", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 700 });
  await open(page, "invoice-digital.pdf");
  // NOTE: the demo loads its thumbnails once the viewer tells it the pages on screen are sharp, so the picture read next is the one this window needs.
  await page.waitForSelector(".thumbs img[src]", { state: "attached", timeout: 15_000 });
  const before = Number(await page.locator(`${pageAt(0)} .pm-image`).getAttribute("data-scale"));
  const widthBefore = (await boxOf(page.locator(pageAt(0)))).width;
  await page.setViewportSize({ width: 1900, height: 1000 });
  await page.waitForFunction(
    (least) => Number(document.querySelector('.pm-page[data-page="0"] .pm-image')?.getAttribute("data-scale")) > least || document.querySelector(".pm-tile") !== null,
    before,
    { timeout: 15_000 },
  );
  assert.ok((await boxOf(page.locator(pageAt(0)))).width > widthBefore * 1.5, "the page grew to fit the wider window");
});

test("hovering a line of a scanned page shows what OCR read there", async ({ page }) => {
  const id = await open(page, "agreement-scan.pdf");
  const read = await reading(id);
  const first = read.pages[0];
  const line = first?.lines[4];
  assert.ok(first && line);
  await page.waitForTimeout(600);
  const at = await onScreen(page, 0, first.width, line.box);
  await page.mouse.move(at.x + at.width / 3, at.y + at.height / 2);
  await page.waitForTimeout(400);
  const shown = await panel(page, "Under the pointer");
  assert.ok(shown.includes(squash(lineText(first, 4))), `the panel shows the line: ${shown}`);
  assert.match(shown, /OCR \(no text layer\)/);
  assert.equal(await page.locator(".pm-mark-hover").count(), 1);
});

test("words a reader cannot see are listed, marked where they sit, and brought into view", async ({ page }) => {
  await open(page, "resume-hidden.pdf");
  await page.waitForSelector(".runs li button");
  assert.equal(await page.locator(".runs li button").count(), 6);
  const listed = await panel(page, "Hidden words");
  assert.match(listed, /19 words a reader cannot see/);
  assert.match(listed, /kubernetes rust golang leadership/);
  assert.match(listed, /too small to read/);
  assert.equal(await page.locator(".pm-mark-hidden").count(), 6);
  assert.equal(await page.locator(".pm-mark-focused").count(), 0, "nothing is in focus until one is asked for");
  await page.click(".runs li:nth-child(4) button");
  await page.waitForTimeout(700);
  const focused = page.locator(".pm-mark-hidden.pm-mark-focused");
  assert.equal(await focused.count(), 1);
  assert.ok(await isInPane(focused.first()), "the hidden words asked for are in view");
});

test("a scan that carries an earlier OCR's words says so under the pointer", async ({ page }) => {
  const id = await open(page, "agreement-scan-layer.pdf");
  const read = await reading(id);
  const first = read.pages[0];
  const line = first?.lines[4];
  assert.ok(first && line);
  assert.equal(first.source, "layer");
  await page.waitForTimeout(600);
  const at = await onScreen(page, 0, first.width, line.box);
  await page.mouse.move(at.x + at.width / 3, at.y + at.height / 2);
  await page.waitForTimeout(400);
  assert.match(await panel(page, "Under the pointer"), /Text layer \(written by an earlier OCR\)/);
  assert.equal(await page.locator(".runs li button").count(), 0, "and none of its words are hidden");
});

test("a quote that runs over a page break is one match, marked on both pages", async ({ page }) => {
  await open(page, "report-page-breaks.pdf");
  await page.fill('input[type="search"]', "recurring contracts grew by eleven percent over the previous quarter");
  await waitForCount(page, "1 of 1");
  assert.ok((await page.locator(`${pageAt(0)} [data-mark-id="match-0"]`).count()) >= 1, "its first part is on the first page");
  assert.ok((await page.locator(`${pageAt(1)} [data-mark-id="match-0-next"]`).count()) >= 1, "and the rest on the second");
  assert.equal(await page.locator('[data-mark-id^="match-1"]').count(), 0, "and it is one match, not two");
  const lit = (id: string) => page.locator(`[data-mark-id="${id}"]`).evaluateAll((nodes) => nodes.length > 0 && nodes.every((node) => node.classList.contains("pm-mark-focused")));
  assert.deepEqual([await lit("match-0"), await lit("match-0-next")], [true, true], "in focus, the match is lit on both pages");
  const [foot, first] = await boxesOf(page, [pageAt(0), `${pageAt(0)} [data-mark-id="match-0"]`]);
  assert.ok(foot && first && first.y + first.height < foot.y + foot.height * 0.5, "the first part is in the page's text, not at its foot");
});

/** NOTE: a page's box and the pane's, read in one step, and whether the page lies whole inside the pane. */
async function pageInPane(page: Page, index: number) {
  const [pane, sheet] = await boxesOf(page, [".pm-scroll", pageAt(index)]);
  assert.ok(pane && sheet);
  const isWhole = sheet.x >= pane.x - 1 && sheet.y >= pane.y - 1 && sheet.x + sheet.width <= pane.x + pane.width + 1 && sheet.y + sheet.height <= pane.y + pane.height + 1;
  return { pane, sheet, isWhole };
}

test("fit to page shows the page in view whole, holds through a change of window, and gives way to a zoom of the reader's", async ({ page }) => {
  await open(page, "agreement-digital.pdf");
  const pressed = async () => [await page.locator('.bar button:text-is("Fit width")').getAttribute("aria-pressed"), await page.locator('.bar button:text-is("Fit page")').getAttribute("aria-pressed")];
  assert.deepEqual(await pressed(), ["true", "false"], "a viewer starts held to the width");
  assert.equal((await pageInPane(page, 0)).isWhole, false, "held to the width, a page is higher than the pane");

  await page.click(".thumbs li:nth-child(3) button");
  await page.waitForFunction(() => /Page 3 of 4/.test(document.querySelector(".readout")?.textContent ?? ""), undefined, { timeout: 10_000 });
  await page.waitForTimeout(700);
  await page.click('.bar button:text-is("Fit page")');
  await page.waitForTimeout(400);
  const fitted = await pageInPane(page, 2);
  assert.ok(fitted.isWhole, "the page that was in view is whole inside the pane");
  assert.ok(Math.abs(fitted.sheet.height - (fitted.pane.height - ROOM)) <= 2, `the page is as high as the pane lets it be: ${fitted.sheet.height} in ${fitted.pane.height}`);
  assert.deepEqual(await pressed(), ["false", "true"]);
  assert.match(squash(await page.locator(".readout").first().innerText()), /Page 3 of 4/, "the bar still names that page");
  assert.equal(await page.locator('.thumbs li:nth-child(3) button[aria-current="true"]').count(), 1, "and so does the list of pages");

  await page.setViewportSize({ width: 1100, height: 640 });
  await page.waitForTimeout(500);
  const smaller = await pageInPane(page, 2);
  assert.ok(smaller.isWhole, "in a smaller window the same page is still whole");
  assert.ok(Math.abs(smaller.sheet.height - (smaller.pane.height - ROOM)) <= 2, `and as high as the smaller pane lets it be: ${smaller.sheet.height} in ${smaller.pane.height}`);

  await page.click('button[aria-label="Zoom in"]');
  await page.waitForTimeout(300);
  assert.deepEqual(await pressed(), ["false", "false"], "a zoom of the reader's ends the hold");
  const chosen = (await pageInPane(page, 2)).sheet.height;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(500);
  assert.ok(Math.abs((await pageInPane(page, 2)).sheet.height - chosen) <= 1, "and the zoom they chose stays through a change of window");
});

test("for a reader who asked for less motion, going to the next page is there at once, with no glide", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "agreement-long.pdf");
  // NOTE: the next page, since the viewer goes to a page more than two panes away at once whatever the reader asked for, and glides only nearer.
  await page.click(".thumbs li:nth-child(2) button");
  const [pane, next] = await boxesOf(page, [".pm-scroll", pageAt(1)]);
  assert.ok(pane && next);
  const below = next.y - pane.y;
  assert.ok(below >= 0 && below <= ROOM / 2, `the moment it is pressed, the next page stands at the top of the pane, where a glide would take a while to bring it: ${below.toFixed(1)} px below its top`);
  await page.waitForFunction(() => /Page 2 of 120/.test(document.querySelector(".readout")?.textContent ?? ""), undefined, { timeout: 10_000 });
});

test("a reader who turns the wheel while the pages glide takes them over, and the wheel is not lost", async ({ page }) => {
  await open(page, "agreement-long.pdf");
  const paneBox = await boxOf(page.locator(".pm-scroll"));
  const top = () => page.evaluate(() => document.querySelector(".pm-scroll")?.scrollTop ?? 0);
  // NOTE: the next page is near enough to glide to; left alone, the glide ends with that page at the top of the pane.
  const whereTheGlideEnds = await page.evaluate(() => (document.querySelector<HTMLElement>('.pm-page[data-page="1"]')?.offsetTop ?? 0) - 12);
  await page.click(".thumbs li:nth-child(2) button");
  // NOTE: the press left the pointer on the thumbnail, and the wheel turns what is under the pointer.
  await page.mouse.move(paneBox.x + paneBox.width / 2, paneBox.y + paneBox.height / 2);
  await page.waitForFunction(() => (document.querySelector(".pm-scroll")?.scrollTop ?? 0) > 40);
  assert.ok((await top()) < whereTheGlideEnds - 300, "the pages are still gliding when the wheel turns");
  await page.mouse.wheel(0, -400);
  let last = -1;
  await page.waitForFunction(
    (previous) => {
      const now = document.querySelector(".pm-scroll")?.scrollTop ?? 0;
      const isAtRest = now === (window as unknown as { seen?: number }).seen;
      (window as unknown as { seen?: number }).seen = now;
      return isAtRest && previous !== now;
    },
    last,
    { polling: 150 },
  );
  last = await top();
  assert.ok(last < whereTheGlideEnds - 200, `the pages rest where the reader's wheel left them, not where the glide was going: at ${Math.round(last)} px, short of ${Math.round(whereTheGlideEnds)}`);
});

test("the pane a keyboard reaches has a role and a name", async ({ page }) => {
  await open(page, "handbook-links.pdf");
  const pane = page.locator(".pm-scroll");
  assert.deepEqual([await pane.getAttribute("role"), await pane.getAttribute("aria-label"), await pane.getAttribute("tabindex")], ["group", "Pages of handbook-links.pdf", "0"]);
});
