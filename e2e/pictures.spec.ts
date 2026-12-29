import assert from "node:assert/strict";

import type { Page } from "@playwright/test";

import { settledSharpness } from "../scripts/sharpness.ts";
import { test } from "./support/test.ts";
import { assertMarkOnWords, open, openLocal, waitForCount } from "./support/demo.ts";
import { boxOf, isInPane } from "./support/geometry.ts";
import { openBare } from "./support/bare.ts";
import { pageAt } from "./support/layout.ts";
import { until } from "./support/wait.ts";

test("pages drawn by this browser carry the same marks", async ({ page }) => {
  const id = await open(page, "agreement-digital.pdf", "browser");
  assert.ok((await page.locator(".pm-page .pm-image[data-scale]").first().getAttribute("src"))?.startsWith("blob:"), "the picture was made here");
  await page.fill('input[type="search"]', "hourly rate");
  await waitForCount(page, "1 of 3");
  await assertMarkOnWords(page, id, "hourly rate");
});

test("server first, then this browser: the first picture is the server's, later ones are local", async ({ page }) => {
  await open(page, "agreement-digital.pdf", "auto");
  assert.ok(!(await page.locator(".pm-page .pm-image[data-scale]").first().getAttribute("src"))?.startsWith("blob:"), "the first picture came from the server");
  await page.waitForFunction(() => document.querySelector('select[aria-label="Who draws the pages"]')?.getAttribute("title") === "This browser is drawing the pages", undefined, { timeout: 30_000 });
  await page.click('button[aria-label="Zoom in"]');
  await page.click('button[aria-label="Zoom in"]');
  await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>(".pm-page .pm-image[data-scale]")].some((image) => image.src.startsWith("blob:")), undefined, { timeout: 15_000 });
});

test("a page on screen keeps a picture that is ready before the browser has told what is near", async ({ page }) => {
  // NOTE: Safari tells in this order when the picture is already in its cache, as on the second opening of a file.
  await page.addInitScript(() => {
    const Real = window.IntersectionObserver;
    window.IntersectionObserver = class extends Real {
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        const isWide = options?.rootMargin !== "0px";
        super((entries, observer) => (isWide ? void setTimeout(() => callback(entries, observer), 1500) : callback(entries, observer)), options);
      }
    };
  });
  await openBare(page, "agreement-digital.pdf", { width: 900, height: 700, isShown: true });
  await page.waitForSelector(`${pageAt(0)} .pm-image[data-scale]`, { timeout: 1200 });
  await page.waitForTimeout(1800);
  assert.equal(await page.locator(`${pageAt(0)} .pm-image[data-scale]`).count(), 1, "and it stays once the rest is told");
});

test("pages far from view give their pictures back, and get them again on return", async ({ page }) => {
  await open(page, "agreement-long.pdf");
  await page.evaluate(() => {
    const scroll = document.querySelector(".pm-scroll");
    scroll?.scrollTo({ top: scroll.scrollHeight });
  });
  await page.waitForFunction(() => document.querySelector('.pm-page[data-page="119"] .pm-image[data-scale]') !== null, undefined, { timeout: 15_000 });
  await page.waitForTimeout(500);
  assert.ok((await page.locator(".pm-page .pm-image[data-scale]").count()) <= 8, "only pages near the end hold a picture");
  assert.equal(await page.locator(`${pageAt(0)} .pm-image[data-scale]`).count(), 0);
  await page.evaluate(() => document.querySelector(".pm-scroll")?.scrollTo({ top: 0 }));
  await page.waitForSelector(`${pageAt(0)} .pm-image[data-scale]`, { timeout: 15_000 });
});

/** NOTE: the most tiles a pane this size needs at once: those that cover it, and one more row and column for each side it may have kept. */
const MOST_TILES = 48;
/** NOTE: the largest whole page the viewer holds once tiles can be had, with room for rounding. */
const MOST_WHOLE_MEGAPIXELS = 6.1;
const QUIET_MS = 1200;

/**
 * NOTE: holds each tile to the page's whole picture underneath it: both are shrunk to a coarse grid and compared, at
 * the tile's own place and at the place of the tile beside it. A tile laid in the wrong place shows other words, so
 * it is no closer to its own place than to its neighbour's.
 */
async function tilesAgainstThePage(page: Page): Promise<Array<{ here: number; beside: number }>> {
  return page.evaluate(() => {
    const GRID = 32;
    const shrunk = (image: HTMLImageElement, from: { x: number; y: number; width: number; height: number }) => {
      const canvas = document.createElement("canvas");
      canvas.width = GRID;
      canvas.height = GRID;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("No canvas to compare pictures on.");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, GRID, GRID);
      context.imageSmoothingQuality = "high";
      context.drawImage(image, from.x, from.y, from.width, from.height, 0, 0, GRID, GRID);
      return context.getImageData(0, 0, GRID, GRID).data;
    };
    const apart = (first: Uint8ClampedArray, second: Uint8ClampedArray) => {
      let total = 0;
      for (let at = 0; at < first.length; at += 4) total += Math.abs((first[at] ?? 0) - (second[at] ?? 0));
      return total / (first.length / 4);
    };
    const results: Array<{ here: number; beside: number }> = [];
    for (const tile of document.querySelectorAll<HTMLImageElement>(".pm-tile")) {
      const whole = tile.closest(".pm-page")?.querySelector<HTMLImageElement>(".pm-image[data-scale]");
      if (!whole) continue;
      const pageBox = whole.getBoundingClientRect();
      const box = tile.getBoundingClientRect();
      const perPixel = whole.naturalWidth / pageBox.width;
      const place = { x: (box.left - pageBox.left) * perPixel, y: (box.top - pageBox.top) * perPixel, width: box.width * perPixel, height: box.height * perPixel };
      const neighbour = { ...place, x: place.x >= place.width ? place.x - place.width : place.x + place.width };
      const shown = shrunk(tile, { x: 0, y: 0, width: tile.naturalWidth, height: tile.naturalHeight });
      results.push({ here: apart(shown, shrunk(whole, place)), beside: apart(shown, shrunk(whole, neighbour)) });
    }
    return results;
  });
}

/** NOTE: presses Zoom in until the bar stands it down, which it does at the viewer's own end and nowhere sooner. */
async function zoomAllTheWayIn(page: Page): Promise<void> {
  const zoomIn = page.locator('button[aria-label="Zoom in"]');
  for (let press = 0; press < 20 && (await zoomIn.isEnabled()); press += 1) await zoomIn.click();
  assert.ok(await zoomIn.isDisabled(), "all the way in, the bar's Zoom in stands down");
  assert.equal(await page.locator(".readout.zoom").textContent(), "800%", "and only once the viewer is as far in as it goes");
  await page.waitForFunction(() => document.querySelectorAll(".pm-tile").length > 0, undefined, { timeout: 20_000 });
}

test("zoomed all the way in, the page is as sharp as the screen, holds little, and its marks stay on their words", async ({ page }) => {
  const id = await open(page, "agreement-digital.pdf");
  await page.fill('input[type="search"]', "hourly rate");
  await waitForCount(page, "1 of 3");
  await page.waitForTimeout(900);
  const asked: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).searchParams.has("width")) asked.push(request.url());
  });
  await zoomAllTheWayIn(page);
  /** NOTE: the buttons zoom about the middle of the pane, which carries the mark off to one side, so the search is stepped on and back to bring it into view again. */
  await page.press('input[type="search"]', "Enter");
  await waitForCount(page, "2 of 3");
  await page.press('input[type="search"]', "Shift+Enter");
  await waitForCount(page, "1 of 3");
  await page.waitForTimeout(900);
  const far = await settledSharpness(page, QUIET_MS);
  assert.equal(far.sharpShare, 1, "every part of the page on screen has the screen's own pixels");
  assert.ok(far.tiles > 0 && far.tiles <= MOST_TILES, `${far.tiles} tiles are held`);
  assert.ok(far.largestPictureMegapixels <= MOST_WHOLE_MEGAPIXELS, `the largest whole page held is ${far.largestPictureMegapixels} megapixels`);
  /** NOTE: a zoom that rests between presses, as under load, rightly asks for tiles at that zoom on the way in, so only what is asked once the viewer is all the way in is held to its scale. */
  const allTheWayIn = asked.findIndex((url) => url.includes("/image?scale=16&"));
  assert.ok(allTheWayIn >= 0 && asked.slice(allTheWayIn).every((url) => url.includes("/image?scale=16&")), "the tiles came from the server, at the scale this zoom needs");
  const compared = await tilesAgainstThePage(page);
  const withWords = compared.filter(({ beside }) => beside > 4);
  assert.ok(withWords.length >= 3, `${withWords.length} of the tiles on screen have words to tell them apart by`);
  for (const { here, beside } of withWords) assert.ok(here * 2 < beside, `a tile shows what the page has at its place: ${here.toFixed(1)} apart there, ${beside.toFixed(1)} beside it`);
  assert.ok(await isInPane(page.locator(".pm-mark-focused").first()), "the focused mark is in view");
  await assertMarkOnWords(page, id, "hourly rate");
  assert.ok(
    await page.evaluate(() => {
      const mark = document.querySelector(".pm-mark-focused");
      const tiles = document.querySelector(".pm-tiles");
      return mark !== null && tiles !== null && Boolean(tiles.compareDocumentPosition(mark) & Node.DOCUMENT_POSITION_FOLLOWING);
    }),
    "marks are drawn over the tiles",
  );

  const held = new Set(await page.locator(".pm-tile").evaluateAll((tiles) => tiles.map((tile) => (tile as HTMLImageElement).src)));
  await page.evaluate(() => document.querySelector(".pm-scroll")?.scrollBy({ top: 3000, left: 900 }));
  await page.waitForTimeout(400);
  const moved = await settledSharpness(page, QUIET_MS);
  assert.equal(moved.sharpShare, 1, "and after moving across the page");
  assert.ok(moved.tiles <= MOST_TILES, `${moved.tiles} tiles are held after moving`);
  const now = await page.locator(".pm-tile").evaluateAll((tiles) => tiles.map((tile) => (tile as HTMLImageElement).src));
  assert.ok(now.filter((src) => held.has(src)).length < held.size / 2, "tiles left behind were given back");

  await page.click("text=Fit width");
  const fitted = await settledSharpness(page, QUIET_MS);
  assert.equal(fitted.tiles, 0, "a page that fits needs no tiles");
  assert.ok(fitted.sharpShare >= 0.95, "and is sharp from its whole picture");
});

test("zoomed all the way in, a page drawn by this browser is as sharp, from tiles made here", async ({ page }) => {
  await open(page, "agreement-digital.pdf", "browser");
  const asked: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).searchParams.has("width")) asked.push(request.url());
  });
  await zoomAllTheWayIn(page);
  const far = await settledSharpness(page, QUIET_MS);
  assert.equal(far.sharpShare, 1);
  assert.ok(far.tiles > 0 && far.tiles <= MOST_TILES, `${far.tiles} tiles are held`);
  assert.ok(far.largestPictureMegapixels <= MOST_WHOLE_MEGAPIXELS, `the largest whole page held is ${far.largestPictureMegapixels} megapixels`);
  assert.ok(await page.locator(".pm-tile").evaluateAll((tiles) => tiles.every((tile) => (tile as HTMLImageElement).src.startsWith("blob:"))), "every tile was made here");
  assert.deepEqual(asked, [], "the server was asked for no part of a page");
});

test("with no server, turning the wheel far in keeps the page sharp", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    const address = new URL(request.url());
    if (address.pathname.startsWith("/api/")) asked.push(address.pathname);
  });
  await openLocal(page, "agreement-digital.pdf");
  const pane = await boxOf(page.locator(".pm-scroll"));
  await page.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2);
  await page.keyboard.down("Control");
  for (let turn = 0; turn < 8; turn += 1) {
    await page.mouse.wheel(0, -40);
    await page.waitForTimeout(40);
  }
  await page.keyboard.up("Control");
  await page.waitForFunction(() => document.querySelectorAll(".pm-tile").length > 0, undefined, { timeout: 20_000 });
  const far = await settledSharpness(page, QUIET_MS);
  assert.equal(far.sharpShare, 1);
  assert.ok(far.tiles <= MOST_TILES, `${far.tiles} tiles are held`);
  assert.deepEqual(asked, [], "the page asked the server for nothing");
});

test("a page whose picture cannot be had is told of and marked, and a retry draws it once it can be", async ({ page }) => {
  await openBare(page, "agreement-long.pdf", { width: 900, height: 700, isShown: true }, { failing: [0] });
  const failed = await until(
    () =>
      page.evaluate(() => {
        const { viewer, container, failures } = (window as unknown as { opening: { viewer: { failedPages: number[] }; container: HTMLElement; failures: number[][] } }).opening;
        return { failedPages: [...viewer.failedPages], failures: [...failures], marked: [...container.querySelectorAll("[data-failed]")].map((node) => node.closest(".pm-page")?.getAttribute("data-page")), drawn: container.querySelectorAll('.pm-page[data-page="1"] .pm-image[data-scale]').length };
      }),
    (now) => now.failures.length > 0 && now.drawn > 0,
  );
  assert.deepEqual(failed.failedPages, [0], "the first page is the one that failed");
  assert.deepEqual(failed.failures, [[0]], "and it was told of once");
  assert.deepEqual(failed.marked, ["0"], "its element says so, for a stylesheet");
  assert.equal(failed.drawn, 1, "the page after it was drawn as usual");

  const retriedInVain = await page.evaluate(async () => {
    const { viewer, failures } = (window as unknown as { opening: { viewer: { retry: () => void; failedPages: number[] }; failures: number[][] } }).opening;
    viewer.retry();
    const atOnce = [...viewer.failedPages];
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return { atOnce, after: [...viewer.failedPages], failures: [...failures] };
  });
  assert.deepEqual(retriedInVain, { atOnce: [0], after: [0], failures: [[0]] }, "a retry that fails again leaves the page failed throughout, with nothing told in between");

  await page.evaluate(() => {
    const { viewer, broken } = (window as unknown as { opening: { viewer: { retry: () => void }; broken: { failing: number[] } } }).opening;
    broken.failing = [];
    viewer.retry();
  });
  await page.waitForSelector(`${pageAt(0)} .pm-image[data-scale]`, { timeout: 10_000 });
  const retried = await page.evaluate(() => {
    const { viewer, container, failures } = (window as unknown as { opening: { viewer: { failedPages: number[] }; container: HTMLElement; failures: number[][] } }).opening;
    return { failedPages: [...viewer.failedPages], failures: [...failures], marked: container.querySelectorAll("[data-failed]").length };
  });
  assert.deepEqual(retried, { failedPages: [], failures: [[0], []], marked: 0 }, "drawn after the retry, it is no longer failed, and that is told too");
});
