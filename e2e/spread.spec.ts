import assert from "node:assert/strict";

import type { Page } from "@playwright/test";

import { lineText } from "../packages/core/src/index.ts";
import { test } from "./support/test.ts";
import { reading } from "./support/server.ts";
import { assertMarkOnWords, open, panel } from "./support/demo.ts";
import { boxesOf, boxOf, onScreen, seenBoxOf } from "./support/geometry.ts";
import { squash } from "./support/text.ts";
import { GAP, pageAt, ROOM } from "./support/layout.ts";

async function twoPages(page: Page, wanted: "double" | "single"): Promise<void> {
  await page.click('.bar button:text-is("Two pages")');
  await page.waitForFunction((spread) => document.querySelector<HTMLElement>(".pm-scroll")?.dataset.spread === spread, wanted);
  await page.waitForTimeout(400);
}

test("two pages to a row stand as an open book, fitted to the pane, and each is read and marked where it stands", async ({ page }) => {
  const id = await open(page, "letter-page-breaks.pdf");
  const read = await reading(id);
  const second = read.pages[1];
  /** NOTE: the page's first line is its number, so the line under it is the first of its words. */
  const line = second?.lines[1];
  assert.ok(second && line);
  const pane = await seenBoxOf(page.locator(".pm-scroll"));

  await twoPages(page, "double");
  const [left, right, last] = await boxesOf(page, [pageAt(0), pageAt(1), pageAt(2)]);
  assert.ok(left && right && last);
  assert.ok(Math.abs(left.y - right.y) <= 1, "the first two pages stand side by side");
  assert.ok(Math.abs(right.x - (left.x + left.width + GAP)) <= 1, "with the space between two pages between them");
  assert.ok(Math.abs(left.width + GAP + right.width - (pane.width - ROOM)) <= 2, `held to the width, the pair is as wide as the pane lets it be: ${left.width} and ${right.width} in ${pane.width}`);
  assert.ok(last.y >= left.y + left.height + GAP - 1, "the third page starts the next row");
  assert.ok(Math.abs(last.x - left.x) <= 1, "and stands alone on the left, as the last page of a book does");
  assert.match(squash(await page.locator(".readout").first().innerText()), /Pages 1 and 2 of 3/, "the bar names the pair in view");

  const at = await onScreen(page, 1, second.width, line.box);
  await page.mouse.move(at.x + at.width / 3, at.y + at.height / 2);
  await page.waitForTimeout(300);
  const shown = await panel(page, "Under the pointer");
  assert.ok(shown.includes(squash(lineText(second, 1))) && shown.includes("Page 2"), `the line under the pointer is the right-hand page's: ${shown}`);

  const quote = lineText(second, 1);
  await page.fill('input[type="search"]', quote);
  await page.waitForFunction(() => /^1 of \d+$/.test(document.querySelector(".count")?.textContent?.trim() ?? ""), undefined, { timeout: 15_000 });
  await page.waitForTimeout(600);
  await assertMarkOnWords(page, id, quote);

  await page.click('.bar button:text-is("Fit page")');
  await page.waitForTimeout(400);
  const [whole, beside] = await boxesOf(page, [pageAt(0), pageAt(1)]);
  assert.ok(whole && beside);
  for (const sheet of [whole, beside]) {
    assert.ok(sheet.x >= pane.x - 1 && sheet.y >= pane.y - 1 && sheet.x + sheet.width <= pane.x + pane.width + 1 && sheet.y + sheet.height <= pane.y + pane.height + 1, "fitted to the page, both pages of the pair are whole in the pane");
  }

  await page.click(".thumbs li:nth-child(3) button");
  await page.waitForFunction(() => /Page 3 of 3/.test(document.querySelector(".readout")?.textContent ?? ""), undefined, { timeout: 10_000 });

  await twoPages(page, "single");
  const [above, below] = await boxesOf(page, [pageAt(0), pageAt(1)]);
  assert.ok(above && below);
  assert.ok(Math.abs(above.x - below.x) <= 1 && below.y >= above.y + above.height, "one page to a row again, the second stands under the first");
  assert.match(squash(await page.locator(".readout").first().innerText()), /Page 3 of 3/, "and the page that was in view still is");
});

test("two to a row, pages of two shapes meet in the middle of their row, and the page in view is the left of its pair", async ({ page }) => {
  const id = await open(page, "brochure-two-shapes.pdf");
  const read = await reading(id);
  const [first, last] = [read.pages[0], read.pages[5]];
  const [line, lastLine] = [first?.lines[0], last?.lines[0]];
  assert.ok(first && last && line && lastLine);
  const pane = await seenBoxOf(page.locator(".pm-scroll"));
  const readout = () => page.locator(".readout").first().innerText().then(squash);

  await page.click(".thumbs li:nth-child(2) button");
  await page.waitForFunction(() => /Page 2 of 6/.test(document.querySelector(".readout")?.textContent ?? ""), undefined, { timeout: 10_000 });
  await page.waitForTimeout(600);
  await twoPages(page, "double");
  assert.match(await readout(), /Pages 1 and 2 of 6/, "the second page was in view, and of its pair the left one now is");

  const [wide, tall, tallLeft, wideRight] = await boxesOf(page, [pageAt(0), pageAt(1), pageAt(2), pageAt(3)]);
  assert.ok(wide && tall && tallLeft && wideRight);
  assert.ok(Math.abs(tall.x - (wide.x + wide.width + GAP)) <= 1, "a tall page on the right stands against the wide page on its left");
  assert.ok(Math.abs(wideRight.x - (tallLeft.x + tallLeft.width + GAP)) <= 1, "and a tall page on the left stands against the wide page on its right");
  assert.ok(Math.abs(wide.y + wide.height / 2 - (tall.y + tall.height / 2)) <= 1, "the two of a row share a middle line");
  for (const sheet of [wide, tall, tallLeft, wideRight]) {
    assert.ok(sheet.x >= pane.x + ROOM / 2 - 1 && sheet.x + sheet.width <= pane.x + pane.width - ROOM / 2 + 1, `held to the width, no page runs past the pane: ${sheet.x} to ${sheet.x + sheet.width} in ${pane.x} to ${pane.x + pane.width}`);
  }
  assert.ok(Math.abs(wide.width + GAP + wideRight.width - (pane.width - ROOM)) <= 2, `the widest left page and the widest right page fill the pane between them: ${wide.width} and ${wideRight.width} in ${pane.width}`);

  const at = await onScreen(page, 0, first.width, line.box);
  await page.mouse.move(at.x + at.width / 3, at.y + at.height / 2);
  await page.waitForTimeout(300);
  const shown = await panel(page, "Under the pointer");
  assert.ok(shown.includes(squash(lineText(first, 0))) && shown.includes("Page 1"), `the wide page starts lower than its row, and is still read where it stands: ${shown}`);

  await page.mouse.move(pane.x + 5, pane.y + 5);
  await page.evaluate(() => document.querySelector(".pm-scroll")?.scrollTo({ top: 100_000 }));
  await page.waitForFunction(() => /Pages 5 and 6 of 6/.test(document.querySelector(".readout")?.textContent ?? ""), undefined, { timeout: 10_000 });
  await page.waitForTimeout(300);
  const [lowLeft, highRight] = await boxesOf(page, [pageAt(4), pageAt(5)]);
  assert.ok(lowLeft && highRight);
  const over = await onScreen(page, 5, last.width, lastLine.box);
  assert.ok(over.y + over.height < lowLeft.y, "the last page's first line is higher than the top of the wide page beside it");
  await page.mouse.move(over.x + over.width / 3, over.y + over.height / 2);
  await page.waitForTimeout(300);
  const lastShown = await panel(page, "Under the pointer");
  assert.ok(lastShown.includes(squash(lineText(last, 0))) && lastShown.includes("Page 6"), `a row starts where its higher page does, so that line is read too: ${lastShown}`);

  await twoPages(page, "single");
  await page.mouse.move(pane.x + 5, pane.y + 5);
  await page.evaluate(() => document.querySelector(".pm-scroll")?.scrollTo({ top: 0 }));
  for (let press = 0; press < 5; press += 1) await page.click('button[aria-label="Zoom out"]');
  await page.waitForFunction(() => /Page 2 of 6/.test(document.querySelector(".readout")?.textContent ?? ""), undefined, { timeout: 5000 }).catch(() => undefined);
  assert.match(await readout(), /Page 2 of 6/, "zoomed far out at the top, the middle of the pane is over the second page, though the pane never scrolled");
  await twoPages(page, "double");
  assert.match(await readout(), /Pages 3 and 4 of 6/, "two to a row, the middle of the pane is over the second pair, though again the pane never scrolled");
});
