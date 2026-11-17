import assert from "node:assert/strict";

import type { Page } from "@playwright/test";

import { lineText } from "../packages/core/src/index.ts";
import { test } from "./support/test.ts";
import { reading } from "./support/server.ts";
import { assertMarkOnWords, open, panel, waitForCount } from "./support/demo.ts";
import { boxesOf, boxOf, isInPane, onScreen } from "./support/geometry.ts";
import { squash } from "./support/text.ts";
import { pageAt, ROOM } from "./support/layout.ts";

test("a document opens, and nothing spills past the window", async ({ page }) => {
  const id = await open(page, "agreement-digital.pdf");
  assert.equal(await page.locator(".pm-page").count(), 4);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no sideways scroll");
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

test("zooming keeps the place, sharpens the picture and keeps the mark on its words", async ({ page }) => {
  const id = await open(page, "agreement-digital.pdf");
  await page.fill('input[type="search"]', "hourly rate");
  await waitForCount(page, "1 of 3");
  await page.waitForTimeout(900);
  const before = Number(await page.locator(`${pageAt(0)} .pm-image`).getAttribute("data-scale"));
  const zoomBefore = squash(await page.locator(".readout.zoom").innerText());
  await page.click('button[aria-label="Zoom in"]');
  await page.click('button[aria-label="Zoom in"]');
  await page.waitForFunction((least) => Number(document.querySelector('.pm-page[data-page="0"] .pm-image')?.getAttribute("data-scale")) > least, before, { timeout: 15_000 });
  assert.notEqual(squash(await page.locator(".readout.zoom").innerText()), zoomBefore);
  assert.ok(await isInPane(page.locator(".pm-mark-focused").first()), "the focused mark stayed in view");
  await assertMarkOnWords(page, id, "hourly rate");
  await page.click("text=Fit width");
  await page.waitForTimeout(300);
  assert.equal(squash(await page.locator(".readout.zoom").innerText()), zoomBefore);
});

test("a window made wider sharpens the page it fits, though nothing scrolled and no page came or went", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 700 });
  await open(page, "invoice-digital.pdf");
  await page.waitForTimeout(1200);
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

test(
  "for a reader who asked for less motion, going to a page is there at once, with no glide",
  async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "agreement-long.pdf");
    const top = () => page.evaluate(() => document.querySelector(".pm-scroll")?.scrollTop ?? 0);
    await page.click(".thumbs li:nth-child(40) button");
    await page.waitForTimeout(120);
    const soon = await top();
    await page.waitForTimeout(700);
    const later = await top();
    assert.ok(soon > 10_000, `the pane is far down the document a moment after the press: ${soon}`);
    assert.equal(soon, later, "and it is not still moving");
    assert.match(squash(await page.locator(".readout").first().innerText()), /Page 40 of 120/);
  },
);

test("the pane a keyboard reaches has a name, and a link out of the document tells the site nothing of where it came from", async ({ page }) => {
  await open(page, "handbook-links.pdf");
  const pane = page.locator(".pm-scroll");
  assert.deepEqual([await pane.getAttribute("role"), await pane.getAttribute("aria-label"), await pane.getAttribute("tabindex")], ["group", "Pages of handbook-links.pdf", "0"]);
  await page.waitForSelector(".pm-link[href^='http']", { state: "attached" });
  assert.equal(await page.locator(".pm-link[href^='http']").first().getAttribute("rel"), "noopener noreferrer nofollow");
});
