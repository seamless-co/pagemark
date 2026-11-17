import assert from "node:assert/strict";

import type { CDPSession, Page } from "@playwright/test";

import { lineText } from "../packages/core/src/index.ts";
import { test } from "./support/test.ts";
import { reading } from "./support/server.ts";
import { open, panel, waitForCount } from "./support/demo.ts";
import { boxesOf, boxOf, middleOf, onScreen, placeTurned } from "./support/geometry.ts";
import { squash } from "./support/text.ts";
import { pageAt } from "./support/layout.ts";

test.use({ hasTouch: true });
test.skip(({ browserName }) => browserName !== "chromium", "the checks send touches through Chromium\'s own protocol");

const touchSessions = new WeakMap<Page, Promise<CDPSession>>();

/**
 * NOTE: fingers on the screen, sent the way a touch screen sends them; each entry of `fingers` is one finger's place.
 * CONSTRAINT: a gesture has to stay on one session from its first touch to its last.
 */
async function touch(page: Page, type: "touchStart" | "touchMove" | "touchEnd", fingers: ReadonlyArray<{ x: number; y: number }>): Promise<void> {
  const session = touchSessions.get(page) ?? page.context().newCDPSession(page);
  touchSessions.set(page, session);
  await (await session).send("Input.dispatchTouchEvent", { type, touchPoints: fingers.map((finger, id) => ({ x: Math.round(finger.x), y: Math.round(finger.y), id })) });
}

async function scrollTop(page: Page): Promise<number> {
  return page.evaluate(() => document.querySelector(".pm-scroll")?.scrollTop ?? 0);
}

test(
  "on a touch screen, a tap shows what was read there and presses the mark under it",
  async ({ page }) => {
    const id = await open(page, "agreement-scan.pdf");
    const read = await reading(id);
    const first = read.pages[0];
    const line = first?.lines[4];
    assert.ok(first && line);
    await page.waitForTimeout(600);
    const at = await onScreen(page, 0, first.width, line.box);
    await page.touchscreen.tap(at.x + at.width / 3, at.y + at.height / 2);
    await page.waitForTimeout(400);
    assert.ok((await panel(page, "Under the pointer")).includes(squash(lineText(first, 4))), "the tapped line is read back");
    assert.equal(await page.locator(".pm-mark-hover").count(), 1);

    await page.fill(".panel textarea", "twelve months");
    await page.hover(".quotes li:nth-child(1) button");
    await page.waitForTimeout(900);
    const second = await boxOf(page.locator('[data-mark-id="quote-0-1"]').first());
    await page.touchscreen.tap(second.x + second.width / 2, second.y + second.height / 2);
    await page.waitForTimeout(400);
    assert.match(squash(await page.locator(".quotes li:nth-child(1) button").innerText()), /2 of 4/, "tapping a quote's second place makes it the one in hand");
  },
);

test(
  "on a touch screen, two fingers zoom about the place between them and one finger scrolls without selecting",
  async ({ page }) => {
    await open(page, "agreement-digital.pdf");
    await page.fill('input[type="search"]', "hourly rate");
    await waitForCount(page, "1 of 3");
    await page.waitForTimeout(900);
    const [before] = await boxesOf(page, ['[data-mark-id="match-0"]']);
    assert.ok(before);
    const centre = { x: before.x + before.width / 2, y: before.y + before.height / 2 };
    const zoomBefore = Number.parseInt(squash(await page.locator(".readout.zoom").innerText()), 10);

    const spread = (by: number) => [
      { x: centre.x - 40 - by, y: centre.y },
      { x: centre.x + 40 + by, y: centre.y },
    ];
    await touch(page, "touchStart", spread(0));
    for (let step = 1; step <= 8; step += 1) await touch(page, "touchMove", spread(step * 5));
    await touch(page, "touchEnd", []);
    await page.waitForTimeout(600);
    const zoomAfter = Number.parseInt(squash(await page.locator(".readout.zoom").innerText()), 10);
    assert.ok(zoomAfter > zoomBefore * 1.7 && zoomAfter < zoomBefore * 2.3, `fingers twice as far apart double the zoom: ${zoomBefore}% to ${zoomAfter}%`);
    const [after] = await boxesOf(page, ['[data-mark-id="match-0"]']);
    assert.ok(after);
    const moved = Math.hypot(after.x + after.width / 2 - centre.x, after.y + after.height / 2 - centre.y);
    assert.ok(moved <= 12, `the words between the fingers stayed between them: moved ${Math.round(moved)} px`);

    const top = await scrollTop(page);
    await touch(page, "touchStart", [{ x: 700, y: 650 }]);
    for (let step = 1; step <= 10; step += 1) await touch(page, "touchMove", [{ x: 700, y: 650 - step * 30 }]);
    await touch(page, "touchEnd", []);
    await page.waitForTimeout(500);
    assert.ok((await scrollTop(page)) > top + 150, "one finger moved the pages");
    assert.equal(await page.locator(".pm-mark-selection").count(), 0, "and selected nothing");
    assert.equal(Number.parseInt(squash(await page.locator(".readout.zoom").innerText()), 10), zoomAfter, "nor zoomed");
  },
);

/** NOTE: two fingers that start 80 pixels apart about a place and end twice as far apart, which doubles the zoom. */
async function pinchOut(page: Page, centre: { x: number; y: number }): Promise<void> {
  const fingers = (by: number) => [
    { x: centre.x - 40 - by, y: centre.y },
    { x: centre.x + 40 + by, y: centre.y },
  ];
  await touch(page, "touchStart", fingers(0));
  for (let step = 1; step <= 8; step += 1) await touch(page, "touchMove", fingers(step * 5));
  await touch(page, "touchEnd", []);
  await page.waitForTimeout(600);
}

const zoomShown = async (page: Page) => Number.parseInt(squash(await page.locator(".readout.zoom").innerText()), 10);

test(
  "on a touch screen, turned pages are read where a finger taps, press their marks, and zoom about two fingers",
  async ({ page }) => {
    const id = await open(page, "agreement-digital.pdf");
    const first = (await reading(id)).pages[0];
    const line = first?.lines[4];
    assert.ok(first && line);
    await page.tap('button[aria-label="Turn the pages right"]');
    await page.waitForFunction(() => document.querySelector<HTMLElement>(".pm-scroll")?.dataset.rotation === "90");
    await page.waitForTimeout(600);

    const at = middleOf(placeTurned(90)(await boxOf(page.locator(pageAt(0))), first, line.box));
    await page.touchscreen.tap(at.x, at.y);
    await page.waitForTimeout(400);
    const shown = await panel(page, "Under the pointer");
    assert.ok(shown.includes(squash(lineText(first, 4))), `the line tapped on a turned page is read back: ${shown}`);

    await page.fill(".panel textarea", "twelve months");
    await page.hover(".quotes li:nth-child(1) button");
    await page.waitForTimeout(900);
    const second = middleOf(await boxOf(page.locator('[data-mark-id="quote-0-1"]').first()));
    await page.touchscreen.tap(second.x, second.y);
    await page.waitForTimeout(400);
    assert.match(squash(await page.locator(".quotes li:nth-child(1) button").innerText()), /2 of 4/, "a tap on a quote's second place, on a turned page, makes it the one in hand");

    await page.fill('input[type="search"]', "hourly rate");
    await waitForCount(page, "1 of 3");
    await page.waitForTimeout(900);
    const centre = middleOf(await boxOf(page.locator('[data-mark-id="match-0"]')));
    const zoomBefore = await zoomShown(page);
    await pinchOut(page, centre);
    const zoomAfter = await zoomShown(page);
    assert.ok(zoomAfter > zoomBefore * 1.7 && zoomAfter < zoomBefore * 2.3, `fingers twice as far apart double the zoom of turned pages: ${zoomBefore}% to ${zoomAfter}%`);
    const after = middleOf(await boxOf(page.locator('[data-mark-id="match-0"]')));
    const moved = Math.hypot(after.x - centre.x, after.y - centre.y);
    assert.ok(moved <= 12, `the turned words between the fingers stayed between them: moved ${Math.round(moved)} px`);

    const top = await scrollTop(page);
    await touch(page, "touchStart", [{ x: 700, y: 650 }]);
    for (let step = 1; step <= 10; step += 1) await touch(page, "touchMove", [{ x: 700, y: 650 - step * 30 }]);
    await touch(page, "touchEnd", []);
    await page.waitForTimeout(500);
    assert.ok((await scrollTop(page)) > top + 150, "one finger moved the turned pages");
    assert.equal(await page.locator('.pm-scroll[data-rotation="90"]').count(), 1, "and they stayed turned");
  },
);

test(
  "on a touch screen, two pages to a row are read where a finger taps and zoom about two fingers on the right-hand page",
  async ({ page }) => {
    const id = await open(page, "letter-page-breaks.pdf");
    const second = (await reading(id)).pages[1];
    const line = second?.lines[1];
    assert.ok(second && line);
    await page.tap('.bar button:text-is("Two pages")');
    await page.waitForFunction(() => document.querySelector<HTMLElement>(".pm-scroll")?.dataset.spread === "double");
    await page.waitForTimeout(600);

    const at = await onScreen(page, 1, second.width, line.box);
    await page.touchscreen.tap(at.x + at.width / 3, at.y + at.height / 2);
    await page.waitForTimeout(400);
    const shown = await panel(page, "Under the pointer");
    assert.ok(shown.includes(squash(lineText(second, 1))) && shown.includes("Page 2"), `the line tapped on the right-hand page is read back: ${shown}`);

    await page.fill('input[type="search"]', lineText(second, 1));
    await page.waitForFunction(() => /^1 of \d+$/.test(document.querySelector(".count")?.textContent?.trim() ?? ""), undefined, { timeout: 15_000 });
    await page.waitForTimeout(900);
    const mark = page.locator(`${pageAt(1)} [data-mark-id="match-0"]`).first();
    const centre = middleOf(await boxOf(mark));
    const zoomBefore = await zoomShown(page);
    await pinchOut(page, centre);
    const zoomAfter = await zoomShown(page);
    assert.ok(zoomAfter > zoomBefore * 1.7 && zoomAfter < zoomBefore * 2.3, `fingers twice as far apart double the zoom of a pair: ${zoomBefore}% to ${zoomAfter}%`);
    const after = middleOf(await boxOf(mark));
    const moved = Math.hypot(after.x - centre.x, after.y - centre.y);
    assert.ok(moved <= 12, `the right-hand page's words between the fingers stayed between them: moved ${Math.round(moved)} px`);
    assert.equal(await page.locator('.bar button:text-is("Two pages")').getAttribute("aria-pressed"), "true", "and the pages still stand two to a row");
    assert.equal(await page.locator('.bar button:text-is("Fit width")').getAttribute("aria-pressed"), "false", "a zoom with two fingers ends the fit, as any zoom of the reader's does");
  },
);
