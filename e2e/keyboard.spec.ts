import assert from "node:assert/strict";

import type { Page } from "@playwright/test";

import { test } from "./support/test.ts";
import { openBare } from "./support/bare.ts";
import { open, waitForCount } from "./support/demo.ts";
import { isInPane, restingBoxOf } from "./support/geometry.ts";

/** NOTE: what a screen reader would say of the element that holds the keyboard, or null when that is no mark. */
const held = (page: Page) => page.evaluate(() => (document.activeElement instanceof HTMLElement && document.activeElement.dataset.markId !== undefined ? document.activeElement.getAttribute("aria-label") : null));

const stops = (page: Page) => page.locator('.pm-mark[role="button"]').evaluateAll((marks) => marks.filter((mark) => (mark as HTMLElement).tabIndex === 0).map((mark) => mark.getAttribute("aria-label")));

test("marks are reached with the keyboard: one stop for Tab, arrows between them, a name for each, and Enter presses", async ({ page }) => {
  await open(page, "agreement-digital.pdf");
  await page.fill('input[type="search"]', "hourly rate");
  await waitForCount(page, "1 of 3");
  await page.waitForTimeout(800);

  const names = await page.locator('.pm-mark[role="button"]').evaluateAll((marks) => marks.map((mark) => mark.getAttribute("aria-label")));
  assert.deepEqual(names, ["Match 1 of 3", "Match 2 of 3", "Match 3 of 3"], "each match is a button with a name to say");
  assert.deepEqual(await stops(page), ["Match 1 of 3"], "of all the marks, Tab comes to one: the match in focus");
  await page.click('button[aria-label="Next match"]');
  await waitForCount(page, "2 of 3");
  assert.deepEqual(await stops(page), ["Match 2 of 3"], "when the bar moves the focus to another match, Tab comes to that one");
  await page.click('button[aria-label="Previous match"]');
  await waitForCount(page, "1 of 3");
  await page.waitForTimeout(900);

  await page.focus(".pm-scroll");
  await page.keyboard.press("Tab");
  assert.equal(await held(page), "Match 1 of 3", "Tab from the pages comes to that mark");

  await page.keyboard.press("ArrowDown");
  assert.equal(await held(page), "Match 2 of 3", "an arrow steps to the next mark");
  await restingBoxOf(page, '.pm-mark[aria-label="Match 2 of 3"]');
  assert.ok(await isInPane(page.locator('.pm-mark[aria-label="Match 2 of 3"]')), "and brings it into view");
  await waitForCount(page, "1 of 3");
  assert.deepEqual(await stops(page), ["Match 2 of 3"], "the mark in hand is now the one Tab comes back to");

  await page.keyboard.press("Enter");
  await waitForCount(page, "2 of 3");
  assert.equal(await held(page), "Match 2 of 3", "Enter presses the mark as a pointer would, and the keyboard stays on it");

  await page.keyboard.press("End");
  assert.equal(await held(page), "Match 3 of 3");
  await page.keyboard.press("ArrowRight");
  assert.equal(await held(page), "Match 3 of 3", "past the last mark there is nowhere to step");
  await page.keyboard.press("Home");
  assert.equal(await held(page), "Match 1 of 3");
  await page.keyboard.press("Space");
  await waitForCount(page, "1 of 3");

  await page.keyboard.press("Tab");
  assert.equal(await held(page), null, "one more Tab leaves the marks, however many there are");

  await page.click('button[aria-label="Next match"]');
  await waitForCount(page, "2 of 3");
  assert.deepEqual(await stops(page), ["Match 2 of 3"], "the keyboard was last on the first match, and the bar moving the focus still moves the stop");

  await page.mouse.move(700, 400);
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.pm-mark-hover[role="button"]').count(), 0, "a mark that follows the pointer has no name, and is no stop");
});

test("a mark keeps the keyboard when pressing it sets its layer again", async ({ page }) => {
  await open(page, "agreement-digital.pdf");
  await page.fill(".panel textarea", "hourly rate");
  await page.hover(".quotes li:nth-child(1) button");
  const first = 'Quote "hourly rate", place 1 of 3';
  const second = 'Quote "hourly rate", place 2 of 3';
  await page.waitForSelector(`.pm-mark[aria-label='${first}']`, { state: "attached" });
  await page.mouse.move(700, 400);
  await page.locator(`.pm-mark[aria-label='${first}']`).focus();
  await page.keyboard.press("ArrowDown");
  assert.equal(await held(page), second);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => /2 of 3/.test(document.querySelector(".quotes li:nth-child(1)")?.textContent ?? ""), undefined, { timeout: 10_000 });
  await page.waitForTimeout(300);
  assert.equal(await held(page), second, "the press made the demo set its quote marks again, and the mark pressed still holds the keyboard");
});

test("a mark drawn anew, its boxes having moved, is given back the keyboard it held", async ({ page }) => {
  await openBare(page, "agreement-long.pdf", { width: 900, height: 700, isShown: true });
  const kept = await page.evaluate(() => {
    const { viewer, container } = (window as unknown as { opening: { viewer: { setMarks(marks: ReadonlyArray<object>): void }; container: HTMLElement } }).opening;
    const line = (y: number) => ({ x: 72, y, width: 300, height: 12 });
    const button = () => container.querySelector<HTMLElement>('.pm-mark[data-mark-id="held"]');
    viewer.setMarks([{ id: "held", page: 0, rects: [line(100)], label: "A clause" }, { id: "other", page: 0, rects: [line(200)], label: "Another" }]);
    const before = button();
    before?.focus();
    viewer.setMarks([{ id: "held", page: 0, rects: [line(140)], label: "A clause" }, { id: "other", page: 0, rects: [line(200)], label: "Another" }]);
    return { isAnew: before !== null && !before.isConnected && button() !== before, held: document.activeElement?.getAttribute("aria-label") ?? null, isTheNew: document.activeElement === button() };
  });
  assert.deepEqual(kept, { isAnew: true, held: "A clause", isTheNew: true }, "the mark is another element at its new place, and it holds the keyboard");
});

test("words a reader cannot see are named for a screen reader, and reached the same way", async ({ page }) => {
  await open(page, "resume-hidden.pdf");
  await page.waitForSelector('.pm-mark-hidden[role="button"]', { state: "attached", timeout: 15_000 });
  const names = await page.locator('.pm-mark-hidden[role="button"]').evaluateAll((marks) => marks.map((mark) => mark.getAttribute("aria-label") ?? ""));
  assert.ok(names.length > 0 && names.every((name) => /^Hidden words ".+": (nothing shows where it sits|too small to read)$/.test(name)), `each run says what it hides and why: ${names.join(" | ")}`);
  await page.focus(".pm-scroll");
  await page.keyboard.press("Tab");
  assert.equal(await held(page), names[0]);
});
